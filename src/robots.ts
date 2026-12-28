/** Dependency-free RFC 9309 group selection and path matching. */
import type { RobotsRules } from "./internal-types.js";

/** RFC 9309 section 2.4: do not use a cached copy for more than 24 hours. */
const ROBOTS_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function productToken(userAgent: string): string {
  const first = userAgent.trim().split(/[\s/]+/)[0] ?? "";
  return first.toLowerCase();
}

/** Rules are parsed for one product token, so crawlers sharing a cache need separate entries. */
export function robotsCacheKey(origin: string, userAgent: string): string {
  return `${origin} ${productToken(userAgent)}`;
}

interface RawGroup {
  agents: string[];
  rules: Array<{ path: string; allow: boolean }>;
}

export function parseRobots(text: string, userAgent: string): RobotsRules {
  const groups: RawGroup[] = [];
  const sitemaps: string[] = [];
  let current: RawGroup | null = null;
  let sawRuleForCurrent = false;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const index = line.indexOf(":");
    if (index === -1) continue;
    const field = line.slice(0, index).trim().toLowerCase();
    const value = line.slice(index + 1).trim();
    if (field === "sitemap") {
      if (value) sitemaps.push(value);
    } else if (field === "user-agent") {
      if (!current || sawRuleForCurrent) {
        current = { agents: [], rules: [] };
        groups.push(current);
        sawRuleForCurrent = false;
      }
      if (value) current.agents.push(value.toLowerCase());
    } else if (field === "disallow" || field === "allow") {
      if (!current) continue;
      sawRuleForCurrent = true;
      if (field === "disallow" && value === "") continue;
      current.rules.push({ path: value, allow: field === "allow" });
    }
  }

  // Pick the most specific agent name, then combine every group that names it
  // (RFC 9309 section 2.2.1). A site may split one crawler's rules over several groups.
  const token = productToken(userAgent);
  let best: string | undefined;
  let bestScore = -1;
  for (const agent of new Set(groups.flatMap((group) => group.agents))) {
    let score = -1;
    if (agent === "*") score = 0;
    else if (agent === token) score = Number.MAX_SAFE_INTEGER;
    // "examplebot" speaks for "examplebot-images". The reverse is not true: a
    // group for one specialised crawler says nothing about the general one.
    else if (token.startsWith(agent)) score = agent.length;
    if (score > bestScore) {
      bestScore = score;
      best = agent;
    }
  }
  const rules = best === undefined
    ? []
    : groups.filter((group) => group.agents.includes(best)).flatMap((group) => group.rules);
  return { rules, sitemaps };
}

/** Compare raw UTF-8 and either case of percent escapes alike. */
function normalizeOctets(value: string): string {
  return value
    .replace(/[^\x00-\x7f]+/g, (run) =>
      Array.from(new TextEncoder().encode(run), (byte) => `%${byte.toString(16).padStart(2, "0")}`).join(""))
    .replace(/%[0-9a-f]{2}/gi, (escape) => escape.toUpperCase());
}

/**
 * Whether a rule path matches the start of a target path. `*` stands for any run
 * of characters and a final `$` anchors the end. Each literal part is searched
 * for once, left to right, so a hostile pattern cannot cause backtracking.
 */
function matchesRule(pattern: string, target: string): boolean {
  const anchored = pattern.endsWith("$");
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split("*");
  const first = parts.shift()!;
  if (!target.startsWith(first)) return false;
  if (parts.length === 0) return !anchored || target.length === first.length;
  const last = anchored ? parts.pop()! : "";
  let from = first.length;
  for (const part of parts) {
    const at = target.indexOf(part, from);
    if (at === -1) return false;
    from = at + part.length;
  }
  return !anchored || (target.length - last.length >= from && target.endsWith(last));
}

/** `target` is the path plus any query string. The longest matching rule wins, and allow wins a tie. */
export function isPathAllowed(
  rules: RobotsRules,
  target: string,
): boolean {
  const path = normalizeOctets(target);
  let decision = true;
  let matchLength = -1;
  for (const rule of rules.rules) {
    if (!rule.path) continue;
    const pattern = normalizeOctets(rule.path);
    if (!matchesRule(pattern, path)) continue;
    const length = pattern.length;
    if (length > matchLength || (length === matchLength && rule.allow)) {
      matchLength = length;
      decision = rule.allow;
    }
  }
  return decision;
}

export interface RobotsLookupInput {
  origin: string;
  userAgent: string;
  /** Shared across calls. Entries are kept per origin and product token for 24 hours. */
  cache: Map<string, RobotsRules>;
  /** Refresh undated and future-dated entries before relying on them. */
  requireFreshCache?: boolean;
  /** Epoch milliseconds. */
  now: () => number;
  /** Make one GET with the caller's own transport. Return `problem` when there was no response. */
  lookup: (url: string, headers: Record<string, string>) =>
    Promise<{ status: number; text: () => Promise<string> } | { problem: string }>;
}

/**
 * The rules one crawler must follow at one origin, from the cache or a fresh lookup.
 * Only a complete rules response, a known absence (404/410) or a valid cache hit
 * sets resolved. Callers can defer all other reads without interpreting warnings.
 * Never throws. When the site gives no usable answer, rules read earlier stay in
 * force even if they expired; with none, everything is allowed. Both carry a warning.
 */
export async function loadRobotsRules(input: RobotsLookupInput): Promise<{ rules: RobotsRules; warning?: string; resolved?: true }> {
  const { origin, userAgent, cache, now } = input;
  const key = robotsCacheKey(origin, userAgent);
  const cached = cache.get(key);
  if (cached) {
    const age = cached.fetchedAt === undefined ? undefined : now() - cached.fetchedAt;
    if (age !== undefined && age >= 0 && age < ROBOTS_MAX_AGE_MS) {
      return { rules: cached, resolved: true };
    }
    // Keep the original behavior for callers that provide timeless rules.
    if (!input.requireFreshCache && (age === undefined || age < 0)) return { rules: cached };
  }
  // A failed lookup can be specific to this request's transport or redirect
  // policy, so its fallback is never cached.
  const fallback = (problem: string): { rules: RobotsRules; warning: string } => cached
    ? { rules: cached, warning: `robots.txt for ${origin} ${problem}; using the rules read earlier` }
    : { rules: { rules: [], sitemaps: [] }, warning: `robots.txt for ${origin} ${problem}; proceeding (fail-open)` };
  const remember = (rules: RobotsRules): { rules: RobotsRules; resolved: true } => {
    cache.set(key, { ...rules, fetchedAt: now() });
    return { rules, resolved: true };
  };
  try {
    const answer = await input.lookup(`${origin}/robots.txt`, { "User-Agent": userAgent, Accept: "text/plain,*/*" });
    if ("problem" in answer) return fallback(`unreachable (${answer.problem})`);
    const { status } = answer;
    if (status >= 500 || status === 429) return fallback(`returned ${status}`);
    if (status >= 400) {
      const none: RobotsRules = { rules: [], sitemaps: [] };
      return status === 404 || status === 410 ? remember(none) : { rules: none };
    }
    const rules = parseRobots(await answer.text(), userAgent);
    // A redirect or partial body can guide this request but is not the site's full answer.
    return status === 200 ? remember(rules) : { rules };
  } catch (error) {
    return fallback(`could not be read (${error instanceof Error ? error.message : String(error)})`);
  }
}
