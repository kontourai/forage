import type { EgressPolicyErrorCode } from "./egress.js";
import type { EgressPolicy, Snapshot, SnapshotStore } from "./types.js";

export type FetchErrorKind =
  | "invalid-config"
  | "invalid-url"
  | "robots-denied"
  | "timeout"
  | "network"
  | "egress-denied"
  | "http-error"
  | "response-too-large"
  | "too-many-redirects"
  | "no-snapshot"
  | "snapshot-corrupt"
  | "snapshot-store-error";

export interface FetchError {
  /** The rules lookup was inconclusive. No target was requested at this hop. */
  robotsUnavailable?: true;
  kind: FetchErrorKind;
  message: string;
  status?: number;
  /**
   * What happened, for callers that decide by cause: an egress policy code such as
   * `DNS_FAILURE`, or `REDIRECT_CROSS_HOST` / `REDIRECT_DOWNGRADE`.
   */
  code?: EgressPolicyErrorCode | "REDIRECT_CROSS_HOST" | "REDIRECT_DOWNGRADE";
  /** Where a refused redirect pointed, without credentials, query or fragment. It was not requested. */
  location?: string;
}

export interface FetchResult {
  snapshot?: Snapshot;
  error?: FetchError;
  warnings?: string[];
}

export interface SourceConfig {
  id: string;
  url: string;
  minDelayMs?: number;
  timeoutMs?: number;
  retries?: number;
  headers?: Record<string, string>;
  userAgent?: string;
  respectRobots?: boolean;
  /**
   * Other hosts a plain fetch may be redirected to, for services that hand a
   * download to a second address. Each entry is an exact hostname, or `*.` and a
   * domain for its subdomains. Empty by default, so a redirect must stay on the
   * same host. The robots rules, egress policy and delay of the new host apply,
   * `headers` are not sent to it, and a redirect never drops from HTTPS to HTTP.
   */
  redirectHosts?: readonly string[];
  /** Render after plain fetch, always or only when the response is a JS shell. */
  render?: boolean | "on-shell";
  /**
   * Send conditional request headers when a matching prior snapshot is stored.
   * Defaults to `true`.
   *
   * Set `false` when a body is required regardless of freshness. A conditional
   * request can answer `304 Not Modified` with no body, which satisfies the
   * fetch but leaves a render — or anything else that needs the bytes —
   * nothing to work with. Rendering and revalidation are not coupled
   * automatically: a caller that wants both is entitled to ask for both.
   */
  revalidate?: boolean;
  egress: EgressPolicy;
}

export interface RenderResult {
  html: string;
  warnings?: string[];
}

export type RenderImpl = (
  url: string,
  options?: { timeoutMs?: number; maxResponseBytes?: number },
) => Promise<RenderResult>;

export type FetchLike = (
  url: string,
  init: {
    method: "GET";
    headers: Record<string, string>;
    redirect: "manual";
    signal: AbortSignal;
  },
) => Promise<Response>;

export interface RobotsRules {
  rules: Array<{ path: string; allow: boolean }>;
  sitemaps: string[];
  /** Epoch milliseconds of the lookup. Undated entries do not expire unless the caller requires fresh rules. */
  fetchedAt?: number;
}

export interface FetchSourceOptions {
  fetch?: FetchLike;
  now?: () => number;
  clock?: () => string;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  schedule?: (ms: number, cb: () => void) => () => void;
  politenessState?: Map<string, number>;
  /** Skip the target if the rules check could not be resolved. Requires respectRobots. */
  deferOnRobotsFailure?: boolean;
  robotsCache?: Map<string, RobotsRules>;
  store?: SnapshotStore;
  /** Maximum body bytes to retain in any returned source snapshot. */
  maxResponseBytes?: number;
  /** Browser transport injection seam. Omit to load forage's optional renderer lazily. */
  renderImpl?: RenderImpl;
}

export const DEFAULT_MIN_DELAY_MS = 1_000;
export const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_RETRIES = 2;
export const MAX_RETRIES = 5;
export const MAX_REDIRECTS = 5;
export const DEFAULT_USER_AGENT =
  "kontourai-forage-bot/0.x (+https://github.com/kontourai/forage; contact: set-a-real-contact@example.com)";
