import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fetchSource } from "../src/fetch-index.js";
import type { RobotsRules } from "../src/internal-types.js";
import { isPathAllowed, parseRobots } from "../src/robots.js";

const allowed = (robots: string, target: string, agent = "ExampleBot/1.0") => isPathAllowed(parseRobots(robots, agent), target);

describe("robots path matching", () => {
  it("applies * and $ as RFC 9309 describes", () => {
    const robots = "User-agent: *\nDisallow: /*?\nDisallow: /*/comments/\nDisallow: /*.pdf$\nAllow: /open/*.pdf$";
    assert.equal(allowed(robots, "/events?page=2"), false);
    assert.equal(allowed(robots, "/events"), true);
    assert.equal(allowed(robots, "/post/7/comments/"), false);
    assert.equal(allowed(robots, "/guide.pdf"), false);
    assert.equal(allowed(robots, "/guide.pdf.html"), true);
    assert.equal(allowed(robots, "/open/guide.pdf"), true);
  });
  it("supports an exact root rule", () => {
    const robots = "User-agent: *\nAllow: /$\nDisallow: /";
    assert.equal(allowed(robots, "/"), true);
    assert.equal(allowed(robots, "/calendar"), false);
  });
  it("lets the longest rule win and allow win a tie", () => {
    assert.equal(allowed("User-agent: *\nDisallow: /a\nAllow: /a/b", "/a/b/c"), true);
    assert.equal(allowed("User-agent: *\nDisallow: /same\nAllow: /same", "/same"), true);
  });
  it("compares percent escapes and raw UTF-8 alike", () => {
    assert.equal(allowed("User-agent: *\nDisallow: /caf\u00e9", "/caf%c3%a9/menu"), false);
  });
  it("does not let anchored parts overlap", () => {
    assert.equal(allowed("User-agent: *\nDisallow: /aba*ba$", "/aba"), true);
  });
  it("stays fast on a hostile pattern", () => {
    const started = performance.now();
    assert.equal(allowed(`User-agent: *\nDisallow: /${"*a".repeat(5000)}b$`, `/${"a".repeat(5000)}`), true);
    assert.ok(performance.now() - started < 1000);
  });
});

describe("robots group selection", () => {
  it("combines every group that names the crawler", () => {
    const robots = "User-agent: examplebot\nDisallow: /a\n\nUser-agent: other\nDisallow: /\n\nUser-agent: ExampleBot\nDisallow: /b";
    assert.equal(allowed(robots, "/a"), false);
    assert.equal(allowed(robots, "/b"), false);
    assert.equal(allowed(robots, "/c"), true);
  });
  it("does not apply a group for a more specialised crawler", () => {
    assert.equal(allowed("User-agent: examplebot-images\nDisallow: /\n\nUser-agent: *\nDisallow: /private", "/page"), true);
    assert.equal(allowed("User-agent: examplebot-images\nDisallow: /\n\nUser-agent: *\nDisallow: /private", "/private"), false);
  });
});

describe("robots cache", () => {
  const setup = () => {
    let robotsReads = 0, time = 1_000_000;
    const robotsCache = new Map<string, RobotsRules>();
    const read = (userAgent: string) => fetchSource(
      { id: "page", url: "https://example.test/page", userAgent, minDelayMs: 0, revalidate: false, egress: { guarded: false } },
      {
        robotsCache, politenessState: new Map(), now: () => time,
        fetch: async (url) => url.endsWith("/robots.txt")
          ? (robotsReads++, new Response("User-agent: blockedbot\nDisallow: /", { status: 200 }))
          : new Response("page", { status: 200, headers: { "content-type": "text/plain" } }),
      },
    );
    return { read, reads: () => robotsReads, advance: (ms: number) => { time += ms; } };
  };
  it("keeps one crawler's rules away from another", async () => {
    const { read } = setup();
    assert.equal((await read("OpenBot/1.0")).snapshot?.body, "page");
    assert.equal((await read("BlockedBot/1.0")).error?.kind, "robots-denied");
    assert.equal((await read("OpenBot/1.0")).snapshot?.body, "page");
  });
  it("keeps expired rules while the site cannot answer", async () => {
    let time = 1_000_000, robots = () => new Response("User-agent: *\nDisallow: /", { status: 200 });
    const robotsCache = new Map<string, RobotsRules>();
    const read = () => fetchSource(
      { id: "page", url: "https://example.test/page", minDelayMs: 0, retries: 0, revalidate: false, egress: { guarded: false } },
      { robotsCache, politenessState: new Map(), now: () => time, fetch: async (url) => url.endsWith("/robots.txt") ? robots() : new Response("page") },
    );
    assert.equal((await read()).error?.kind, "robots-denied");
    time += 25 * 3_600_000;
    robots = () => new Response("", { status: 503 });
    const during = await read();
    assert.equal(during.error?.kind, "robots-denied");
    assert.match(during.warnings?.[0] ?? "", /using the rules read earlier/);
    robots = () => new Response("User-agent: *\nAllow: /", { status: 200 });
    assert.equal((await read()).snapshot?.body, "page");
  });
  it("looks again after 24 hours", async () => {
    const { read, reads, advance } = setup();
    await read("OpenBot/1.0");
    advance(23 * 3_600_000);
    await read("OpenBot/1.0");
    assert.equal(reads(), 1);
    advance(2 * 3_600_000);
    await read("OpenBot/1.0");
    assert.equal(reads(), 2);
  });
});
