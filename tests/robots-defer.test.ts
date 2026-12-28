import { it } from "node:test";
import assert from "node:assert/strict";
import { fetchSource } from "../src/fetch-index.js";

const config = { id: "example", url: "https://example.test/events", egress: { guarded: true }, minDelayMs: 0 };
for (const status of [206, 302, 403, 429, 503, 0]) {
  it("defers before plain and rendered reads for unresolved robots status " + status, async () => {
    let pages = 0, renders = 0;
    const robotsCache = new Map();
    const options = {
      robotsCache, deferOnRobotsFailure: true,
      fetch: async (url: string) => {
        if (!url.endsWith("/robots.txt")) pages++;
        if (!status) throw new Error("offline");
        return new Response("", { status });
      },
      renderImpl: async () => { renders++; return { html: "example" }; },
    };
    for (const render of [false, true]) {
      const result = await fetchSource({ ...config, render }, options);
      assert.equal(result.error?.kind, "network");
      assert.equal(result.error?.robotsUnavailable, true);
      assert.equal(result.snapshot, undefined);
      assert.equal(result.warnings?.some(w => w.includes("proceeding")), undefined);
    }
    assert.deepEqual([pages, renders, robotsCache.size], [0, 0, 0]);
  });
}
it("checks again after an expired allow and a temporary outage", async () => {
  let time = 0, pages = 0, reads = 0;
  const options = {
    robotsCache: new Map(), now: () => time, deferOnRobotsFailure: true,
    fetch: async (url: string) => {
      if (url.endsWith("/robots.txt")) {
        reads++;
        if (reads === 2) return new Response("", { status: 503 });
        return new Response("User-agent: *\nDisallow: " + (reads > 2 ? "/" : ""));
      }
      pages++;
      return new Response("example");
    },
  };
  assert.ok((await fetchSource(config, options)).snapshot);
  time += 24 * 3_600_000;
  assert.equal((await fetchSource(config, options)).error?.robotsUnavailable, true);
  assert.equal((await fetchSource(config, options)).error?.kind, "robots-denied");
  assert.deepEqual([reads, pages], [3, 1]);
});
for (const status of [404, 410]) {
  it("accepts a confirmed absence at " + status, async () => {
    const result = await fetchSource(config, { deferOnRobotsFailure: true, robotsCache: new Map(),
      fetch: async url => url.endsWith("/robots.txt") ? new Response("", { status }) : new Response("example") });
    assert.ok(result.snapshot);
  });
}
it("rejects contradictory settings before making a request", async () => {
  let calls = 0;
  const result = await fetchSource({ ...config, respectRobots: false }, { deferOnRobotsFailure: true,
    fetch: async () => { calls++; return new Response(""); } });
  assert.equal(result.error?.kind, "invalid-config");
  assert.equal(calls, 0);
});
it("leaves the page untouched on a rules body read error, then recovers", async () => {
  let calls = 0;
  const options = {
    robotsCache: new Map(), deferOnRobotsFailure: true,
    fetch: async (url: string) => {
      calls++;
      if (calls === 1) return new Response(new ReadableStream({ start(c) { c.error(new Error("read failed")); } }));
      if (url.endsWith("/robots.txt")) return new Response("User-agent: *\nAllow: /");
      return new Response("example");
    },
  };
  assert.equal((await fetchSource(config, options)).error?.robotsUnavailable, true);
  assert.equal(calls, 1);
  assert.ok((await fetchSource(config, options)).snapshot);
  assert.equal(calls, 3);
});

for (const fetchedAt of [undefined, 101]) {
  it(`refreshes a cache entry dated ${fetchedAt} only when confirmation is required`, async () => {
    const source = { ...config, userAgent: "Fixture/1" };
    const requests: string[] = [];
    const options = {
      robotsCache: new Map([["https://example.test fixture", { rules: [], sitemaps: [], fetchedAt }]]),
      now: () => 100,
      fetch: async (url: string) => {
        requests.push(url);
        return url === config.url ? new Response("example") : new Response("", { status: 503 });
      },
    };
    assert.ok((await fetchSource(source, options)).snapshot);
    const result = await fetchSource(source, { ...options, deferOnRobotsFailure: true });
    assert.equal(result.error?.robotsUnavailable, true);
    assert.deepEqual(requests, [source.url, "https://example.test/robots.txt"]);
  });
}

it("uses a fresh decision but defers a redirect to an origin without a decision", async () => {
  const requests: string[] = [];
  const source = { ...config, redirectHosts: ["other.test"] };
  const options = {
    deferOnRobotsFailure: true,
    robotsCache: new Map(),
    fetch: async (url: string) => {
      requests.push(url);
      if (url === "https://example.test/robots.txt") return new Response("User-agent: *\nAllow: /");
      if (url === source.url) return Response.redirect("https://other.test/new");
      return new Response("", { status: 429 });
    },
  };
  for (let i = 0; i < 2; i++) {
    assert.equal((await fetchSource(source, options)).error?.robotsUnavailable, true);
  }
  assert.deepEqual(requests, [
    "https://example.test/robots.txt", source.url, "https://other.test/robots.txt",
    source.url, "https://other.test/robots.txt",
  ]);
});

it("defers on a rules file above the byte limit", async () => {
  const requests: string[] = [];
  const result = await fetchSource(config, {
    deferOnRobotsFailure: true,
    robotsCache: new Map(),
    fetch: async url => {
      requests.push(url);
      return new Response(" ".repeat(256 * 1024 + 1));
    },
  });
  assert.equal(result.error?.robotsUnavailable, true);
  assert.deepEqual(requests, ["https://example.test/robots.txt"]);
});
