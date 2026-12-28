/**
 * Polite, retrying, redirect-aware single-page fetch lifted from
 * traverse/fetch/fetch-source.ts and adapted to forage's Snapshot shape.
 */
import { createHash } from "node:crypto";
import { EgressUrlPolicyError, createGuardedFetch } from "./egress.js";
import { createForageRenderImpl } from "./render.js";
import {
  DEFAULT_MIN_DELAY_MS,
  DEFAULT_RETRIES,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_USER_AGENT,
  MAX_REDIRECTS,
  MAX_RETRIES,
  type FetchError,
  type FetchLike,
  type FetchResult,
  type FetchSourceOptions,
  type RobotsRules,
  type SourceConfig,
} from "./internal-types.js";
import { isPathAllowed, loadRobotsRules, productToken } from "./robots.js";
import { decodeTextBody, parseDeclaredCharset } from "./text-body.js";
import type { Snapshot } from "./types.js";

const GLOBAL_POLITENESS = new Map<string, number>();
const GLOBAL_ROBOTS = new Map<string, RobotsRules>();
const MAX_ROBOTS_RESPONSE_BYTES = 256 * 1024;

export function sha256Hex(body: string): string {
  return createHash("sha256").update(body, "utf8").digest("hex");
}

export function sha256Bytes(body: Uint8Array): string {
  return createHash("sha256").update(body).digest("hex");
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function defaultSchedule(ms: number, callback: () => void): () => void {
  const timer = setTimeout(callback, ms);
  return () => clearTimeout(timer);
}

interface ResolvedOptions {
  fetchImpl: FetchLike;
  now: () => number;
  clock: () => string;
  sleep: (ms: number) => Promise<void>;
  random: () => number;
  schedule: (ms: number, callback: () => void) => () => void;
  politeness: Map<string, number>;
  robotsCache: Map<string, RobotsRules>;
}

const HOST_LABELS = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/;
/** A hostname with at least two labels, so `*.com` or an address cannot be allowed. */
function isRedirectHost(entry: unknown): entry is string {
  if (typeof entry !== "string" || !HOST_LABELS.test(entry)) return false;
  return !entry.startsWith("*.") || entry.slice(2).includes(".");
}

function allowsRedirectTo(url: URL, hosts: readonly string[] | undefined): boolean {
  if (url.port !== "") return false;
  return (hosts ?? []).some((entry) =>
    entry.startsWith("*.") ? url.hostname.endsWith(entry.slice(1)) : url.hostname === entry);
}

function resolveOptions(
  config: SourceConfig,
  options: FetchSourceOptions,
): ResolvedOptions {
  const fetchImpl =
    options.fetch ??
    (config.egress.guarded
      ? createGuardedFetch({
          testOnlyAllowedLoopbackOrigins:
            config.egress.testOnlyAllowedLoopbackOrigins,
        })
      : globalThis.fetch);
  return {
    fetchImpl: fetchImpl as FetchLike,
    now: options.now ?? Date.now,
    clock: options.clock ?? (() => new Date().toISOString()),
    sleep: options.sleep ?? defaultSleep,
    random: options.random ?? Math.random,
    schedule: options.schedule ?? defaultSchedule,
    politeness: options.politenessState ?? GLOBAL_POLITENESS,
    robotsCache: options.robotsCache ?? GLOBAL_ROBOTS,
  };
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

async function readResponseBytes(
  response: Response,
  maxBytes: number | undefined,
  url: string,
): Promise<{ bytes?: Uint8Array; error?: FetchError }> {
  if (maxBytes === undefined) return { bytes: new Uint8Array(await response.arrayBuffer()) };
  const declared = response.headers.get("content-length");
  if (declared !== null && /^(?:0|[1-9]\d*)$/.test(declared) && BigInt(declared) > BigInt(maxBytes)) {
    await response.body?.cancel("declared response byte limit exceeded").catch(() => undefined);
    return { error: { kind: "response-too-large", message: `response from ${url} exceeds ${maxBytes} bytes` } };
  }
  if (response.body === null) return { bytes: new Uint8Array() };
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel("response byte limit exceeded").catch(() => undefined);
        return { error: { kind: "response-too-large", message: `response from ${url} exceeds ${maxBytes} bytes` } };
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { bytes };
}

function backoffMs(attempt: number, random: () => number): number {
  return Math.floor(random() * 250 * 2 ** attempt);
}

async function timedGet(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
  resolved: ResolvedOptions,
): Promise<{ response?: Response; error?: FetchError }> {
  const controller = new AbortController();
  let timedOut = false;
  const cancel = resolved.schedule(timeoutMs, () => {
    timedOut = true;
    controller.abort(new Error("request timed out"));
  });
  try {
    const response = await resolved.fetchImpl(url, {
      method: "GET",
      headers,
      redirect: "manual",
      signal: controller.signal,
    });
    return { response };
  } catch (error) {
    if (
      timedOut ||
      (error instanceof Error && error.name === "AbortError")
    ) {
      return {
        error: {
          kind: "timeout",
          message: `request to ${url} timed out after ${timeoutMs}ms`,
        },
      };
    }
    return {
      error: {
        kind: error instanceof EgressUrlPolicyError ? "egress-denied" : "network",
        ...(error instanceof EgressUrlPolicyError ? { code: error.code } : {}),
        message: error instanceof Error ? error.message : String(error),
      },
    };
  } finally {
    cancel();
  }
}

function loadRobots(
  origin: string,
  userAgent: string,
  timeoutMs: number,
  resolved: ResolvedOptions,
  requireFreshCache: boolean,
): ReturnType<typeof loadRobotsRules> {
  return loadRobotsRules({
    origin, userAgent, cache: resolved.robotsCache, now: resolved.now, requireFreshCache,
    lookup: async (url, headers) => {
      const { response, error } = await timedGet(url, headers, timeoutMs, resolved);
      if (error || !response) return { problem: error?.kind ?? "no response" };
      return {
        status: response.status,
        text: async () => {
          const read = await readResponseBytes(response, MAX_ROBOTS_RESPONSE_BYTES, url);
          if (read.error || read.bytes === undefined) throw new Error(`exceeded ${MAX_ROBOTS_RESPONSE_BYTES} bytes`);
          return new TextDecoder().decode(read.bytes);
        },
      };
    },
  });
}

async function requestWithRetries(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
  retries: number,
  resolved: ResolvedOptions,
  warnings: string[],
): Promise<{ response?: Response; error?: FetchError }> {
  let last: { response?: Response; error?: FetchError } = {};
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) {
      await resolved.sleep(backoffMs(attempt, resolved.random));
    }
    last = await timedGet(url, headers, timeoutMs, resolved);
    const retryable =
      (last.error &&
        (last.error.kind === "timeout" || last.error.kind === "network")) ||
      (last.response !== undefined && isRetryableStatus(last.response.status));
    if (!retryable) return last;
    if (attempt < retries) {
      warnings.push(
        `retry ${attempt + 1}/${retries} for ${url} after ${last.error?.kind ?? `HTTP ${last.response!.status}`}`,
      );
    }
  }
  return last;
}

function withoutConditionalHeaders(
  base: Record<string, string>,
): Record<string, string> {
  const headers = { ...base };
  for (const name of Object.keys(headers)) {
    if (
      name.toLowerCase() === "if-none-match" ||
      name.toLowerCase() === "if-modified-since"
    ) {
      delete headers[name];
    }
  }
  return headers;
}

function sameResource(left: string, right: string): boolean {
  try {
    const leftUrl = new URL(left);
    const rightUrl = new URL(right);
    leftUrl.hash = "";
    rightUrl.hash = "";
    return leftUrl.href === rightUrl.href;
  } catch {
    return false;
  }
}

function isTextual(contentType: string | null): boolean {
  const value = (contentType ?? "").toLowerCase();
  return (
    value === "" ||
    value.startsWith("text/") ||
    value.includes("json") ||
    value.includes("xml") ||
    value.includes("javascript") ||
    value.includes("x-www-form-urlencoded")
  );
}

function isHtmlContentType(contentType: string | undefined): boolean {
  return (contentType ?? "").toLowerCase().includes("html");
}

function withWarnings(result: FetchResult, warnings: string[]): FetchResult {
  return warnings.length ? { ...result, warnings } : result;
}

/** Conservative adaptive-render trigger: little visible text plus SPA bootstrap evidence. */
export function looksLikeJavaScriptShell(html: string): boolean {
  const raw = html.trim();
  if (!raw) return true;
  const prepared = raw
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(?:script|style|noscript|svg)\b[\s\S]*?<\/(?:script|style|noscript|svg)>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(?:nbsp|#160);/gi, " ")
    .replace(/&[a-z]+;|&#\d+;|&#x[\da-f]+;/gi, "x")
    .replace(/\s+/g, " ")
    .trim();
  const bootstrapMarker = /<(?:script\b|div\b[^>]*\bid=["']?(?:root|app|__next|__nuxt)|body\b[^>]*\b(?:data-reactroot|ng-app)\b)/i
    .test(raw);
  return prepared.length <= 160 && (
    (raw.length >= 200 && prepared.length / raw.length < 0.08) ||
    (bootstrapMarker && prepared.length <= 80)
  );
}

async function maybeRenderSnapshot(
  config: SourceConfig,
  options: FetchSourceOptions,
  plain: Snapshot,
  requestedUrl: string,
  timeoutMs: number,
  warnings: string[],
): Promise<Snapshot> {
  if (
    !config.render ||
    (config.render === "on-shell" && (
      typeof plain.body !== "string" ||
      !isHtmlContentType(plain.headers?.["content-type"]) ||
      !looksLikeJavaScriptShell(plain.body)
    ))
  ) {
    return plain;
  }
  try {
    const renderImpl = options.renderImpl ?? createForageRenderImpl({
      testOnlyAllowedLoopbackOrigins:
        config.egress.testOnlyAllowedLoopbackOrigins,
    });
    const rendered = await renderImpl(requestedUrl, {
      timeoutMs,
      maxResponseBytes: options.maxResponseBytes,
    });
    warnings.push(...(rendered.warnings ?? []));
    // A serialized DOM has no wire bytes: drop the plain response's bytes and
    // charset, and hash the rendered text's UTF-8 ("decoded-utf8" basis).
    const { bytes: _bytes, declaredCharset: _charset, ...plainFields } = plain;
    return {
      ...plainFields,
      body: rendered.html,
      bodyHash: sha256Hex(rendered.html),
      rendered: true,
    };
  } catch (error) {
    warnings.push(
      `render failed; kept plain-fetch snapshot (${error instanceof Error ? error.message : String(error)})`,
    );
    return plain;
  }
}

function snapshotBodyByteLength(snapshot: Snapshot): number {
  if (snapshot.bytes !== undefined) return snapshot.bytes.byteLength;
  return typeof snapshot.body === "string"
    ? Buffer.byteLength(snapshot.body, "utf8")
    : snapshot.body.byteLength;
}

function snapshotBoundError(
  snapshot: Snapshot,
  maxBytes: number | undefined,
): FetchError | undefined {
  if (maxBytes === undefined || snapshotBodyByteLength(snapshot) <= maxBytes) return undefined;
  return {
    kind: "response-too-large",
    message: `snapshot from ${snapshot.url} exceeds ${maxBytes} bytes`,
  };
}

/** Fetch one source. Operational outcomes are returned, never thrown. */
export async function fetchSource(
  config: SourceConfig,
  options: FetchSourceOptions = {},
): Promise<FetchResult> {
  const warnings: string[] = [];
  try {
    if (!config || typeof config.id !== "string" || !config.id.trim()) {
      return {
        error: { kind: "invalid-config", message: "SourceConfig.id is required" },
      };
    }
    if (
      options.maxResponseBytes !== undefined &&
      (!Number.isSafeInteger(options.maxResponseBytes) || options.maxResponseBytes <= 0)
    ) {
      return { error: { kind: "invalid-config", message: "maxResponseBytes must be a positive safe integer" } };
    }
    let startUrl: URL;
    try {
      startUrl = new URL(config.url);
    } catch {
      return {
        error: {
          kind: "invalid-url",
          message: `SourceConfig.url is not a valid URL: ${String(config.url)}`,
        },
      };
    }
    if (startUrl.protocol !== "http:" && startUrl.protocol !== "https:") {
      return {
        error: {
          kind: "invalid-url",
          message: `unsupported URL protocol: ${startUrl.protocol}`,
        },
      };
    }

    const userAgent = config.userAgent ?? DEFAULT_USER_AGENT;
    const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const minDelayMs = config.minDelayMs ?? DEFAULT_MIN_DELAY_MS;
    const retries = Math.max(
      0,
      Math.min(config.retries ?? DEFAULT_RETRIES, MAX_RETRIES),
    );
    const respectRobots = config.respectRobots ?? true;
    if (options.deferOnRobotsFailure && !respectRobots) {
      return { error: { kind: "invalid-config", message: "Deferral requires robots checks" } };
    }
    const badHost = (config.redirectHosts ?? []).find((entry) => !isRedirectHost(entry));
    if (badHost !== undefined) {
      return {
        error: {
          kind: "invalid-config",
          message: `redirectHosts entry must be a hostname or "*." and a domain: ${JSON.stringify(badHost)}`,
        },
      };
    }
    const resolved = resolveOptions(config, options);
    const baseHeaders: Record<string, string> = {
      Accept: "text/html,application/xhtml+xml,text/plain,*/*",
      ...(config.headers ?? {}),
      "User-Agent": userAgent,
    };

    let prior: Snapshot | undefined;
    if (options.store) {
      try {
        prior = await options.store.latest(config.id);
      } catch (error) {
        warnings.push(
          `revalidate: prior-snapshot lookup failed (${error instanceof Error ? error.message : String(error)}); fetching unconditionally`,
        );
      }
    }

    const redirects: string[] = [];
    let currentUrl = startUrl;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const origin = currentUrl.origin;
      // A browser acquisition checks robots exactly once for the caller's
      // requested path. Browser redirects never trigger robots network I/O.
      if (respectRobots && (!config.render || hop === 0)) {
        const robots = await loadRobots(
          origin,
          userAgent,
          timeoutMs,
          resolved,
          options.deferOnRobotsFailure ?? false,
        );
        if (options.deferOnRobotsFailure && !robots.resolved) {
          return withWarnings(
            { error: { kind: "network", robotsUnavailable: true, message: "Could not confirm robots.txt rules" } },
            warnings,
          );
        }
        if (robots.warning) warnings.push(robots.warning);
        if (
          !isPathAllowed(
            robots.rules,
            currentUrl.pathname + currentUrl.search,
          )
        ) {
          return withWarnings(
            {
              error: {
                kind: "robots-denied",
                message: `robots.txt disallows ${productToken(userAgent)} from ${currentUrl.href}`,
              },
            },
            warnings,
          );
        }
      }

      if (minDelayMs > 0) {
        const last = resolved.politeness.get(origin);
        if (last !== undefined) {
          const wait = minDelayMs - (resolved.now() - last);
          if (wait > 0) await resolved.sleep(wait);
        }
      }

      let headers =
        hop === 0
          ? { ...baseHeaders }
          : withoutConditionalHeaders(
              // The caller's own headers may hold credentials for the first host.
              currentUrl.host === startUrl.host
                ? baseHeaders
                : { Accept: baseHeaders.Accept!, "User-Agent": userAgent },
            );
      const matchesPrior =
        config.revalidate !== false
        && prior !== undefined && sameResource(currentUrl.href, prior.url);
      let sentPriorValidator = false;
      if (prior && matchesPrior) {
        headers = withoutConditionalHeaders(headers);
        const etag = prior.headers?.etag;
        const lastModified = prior.headers?.["last-modified"];
        if (etag) {
          headers["If-None-Match"] = etag;
          sentPriorValidator = true;
        }
        if (lastModified) {
          headers["If-Modified-Since"] = lastModified;
          sentPriorValidator = true;
        }
      }

      const attempt = await requestWithRetries(
        currentUrl.href,
        headers,
        timeoutMs,
        retries,
        resolved,
        warnings,
      );
      if (minDelayMs > 0) resolved.politeness.set(origin, resolved.now());
      if (attempt.error) return withWarnings({ error: attempt.error }, warnings);
      const response = attempt.response!;

      if (response.status === 304) {
        if (!prior || !matchesPrior || !sentPriorValidator) {
          return withWarnings(
            {
              error: {
                kind: "http-error",
                status: 304,
                message: `unexpected 304 Not Modified from ${currentUrl.href} without validators from a matching prior snapshot`,
              },
            },
            warnings,
          );
        }
        const acquired = await maybeRenderSnapshot(
          config,
          options,
          prior,
          startUrl.href,
          timeoutMs,
          warnings,
        );
        const boundError = snapshotBoundError(acquired, options.maxResponseBytes);
        if (boundError) return withWarnings({ error: boundError }, warnings);
        // Flag the RETURNED snapshot transiently — never mutate `prior` (the
        // object read from the store) and never persist this flag ourselves;
        // fetchSource only reads a SnapshotStore, it never writes one. See
        // Snapshot.notModified.
        return withWarnings(
          { snapshot: { ...acquired, notModified: true } },
          warnings,
        );
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) {
          return withWarnings(
            {
              error: {
                kind: "http-error",
                status: response.status,
                message: `redirect ${response.status} with no Location header from ${currentUrl.href}`,
              },
            },
            warnings,
          );
        }
        if (hop === MAX_REDIRECTS) {
          return withWarnings(
            {
              error: {
                kind: "too-many-redirects",
                message: `exceeded ${MAX_REDIRECTS} redirects starting at ${startUrl.href}`,
              },
            },
            warnings,
          );
        }
        let next: URL;
        try {
          next = new URL(location, currentUrl);
        } catch {
          return withWarnings(
            {
              error: {
                kind: "invalid-url",
                message: `redirect to invalid URL from ${currentUrl.href}`,
              },
            },
            warnings,
          );
        }
        if (currentUrl.protocol === "https:" && next.protocol === "http:") {
          return withWarnings(
            {
              error: {
                kind: "network",
                code: "REDIRECT_DOWNGRADE",
                location: next.origin + next.pathname,
                message: `redirect rejected: HTTPS downgrade to ${next.hostname}`,
              },
            },
            warnings,
          );
        }
        if (next.host !== startUrl.host && !allowsRedirectTo(next, config.redirectHosts)) {
          return withWarnings(
            {
              error: {
                kind: "network",
                code: "REDIRECT_CROSS_HOST",
                location: next.origin + next.pathname,
                message: `redirect rejected: cross-host target ${next.hostname}`,
              },
            },
            warnings,
          );
        }
        redirects.push(currentUrl.href);
        currentUrl = next;
        continue;
      }

      if (response.status < 200 || response.status >= 300) {
        return withWarnings(
          {
            error: {
              kind: "http-error",
              status: response.status,
              message: `HTTP ${response.status} from ${currentUrl.href}`,
            },
          },
          warnings,
        );
      }

      let bytes: Uint8Array;
      try {
        const read = await readResponseBytes(response, options.maxResponseBytes, currentUrl.href);
        if (read.error) return withWarnings({ error: read.error }, warnings);
        bytes = read.bytes!;
      } catch (error) {
        return withWarnings(
          {
            error: {
              kind: "network",
              message: `failed to read body from ${currentUrl.href}: ${error instanceof Error ? error.message : String(error)}`,
            },
          },
          warnings,
        );
      }
      const contentType = response.headers.get("content-type");
      const headersRecord = Object.fromEntries(response.headers.entries());
      const snapshot: Snapshot = {
        sourceId: config.id,
        url: currentUrl.href,
        status: response.status,
        fetchedAt: resolved.clock(),
        body: bytes,
        headers: headersRecord,
        // Every body is hashed as the bytes received, textual or not.
        bodyHash: sha256Bytes(bytes),
      };
      if (isTextual(contentType)) {
        const declared = parseDeclaredCharset(contentType);
        const decoded = decodeTextBody(bytes, declared.charset);
        for (const warning of [...declared.warnings, ...decoded.warnings]) {
          warnings.push(`${currentUrl.href}: ${warning}`);
        }
        snapshot.body = decoded.text;
        snapshot.bytes = bytes;
        snapshot.declaredCharset = declared.charset;
      }
      if (redirects.length) snapshot.redirects = redirects;
      const acquired = await maybeRenderSnapshot(
        config,
        options,
        snapshot,
        startUrl.href,
        timeoutMs,
        warnings,
      );
      const boundError = snapshotBoundError(acquired, options.maxResponseBytes);
      if (boundError) return withWarnings({ error: boundError }, warnings);
      return withWarnings({ snapshot: acquired }, warnings);
    }
    return withWarnings(
      {
        error: {
          kind: "too-many-redirects",
          message: `exceeded ${MAX_REDIRECTS} redirects starting at ${startUrl.href}`,
        },
      },
      warnings,
    );
  } catch (error) {
    return withWarnings(
      {
        error: {
          kind: "network",
          message: error instanceof Error ? error.message : String(error),
        },
      },
      warnings,
    );
  }
}
