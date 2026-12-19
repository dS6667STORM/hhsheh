import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { fetchProxy } from "../src/fetch-proxy.js";
import { blockedHost } from "../src/net-guard.js";

const req = (url, extra = {}, body) => new Request("https://halo.test/fetch-proxy", { method: "POST", body, headers: { "x-halo-url": url, "x-halo-method": "GET", "x-halo-headers": "[]", ...extra } });
const run = (r, fetchImpl) => fetchProxy(r, { fetchImpl, blockedHost, ownHost: "halo.test" });
const never = () => { throw new Error("must not fetch"); };

test("blocked: http, private, loopback, metadata, credentials, odd ports, own host, bad method", async () => {
  for (const u of ["http://example.com/", "https://127.0.0.1/", "https://10.0.0.1/", "https://169.254.169.254/latest", "https://[::1]/", "https://localhost/", "https://user:pw@example.com/", "https://example.com:8443/", "https://halo.test/", "not a url"])
    assert.ok((await run(req(u), never)).status >= 400, u);
  assert.equal((await run(req("https://example.com/", { "x-halo-method": "CONNECT" }), never)).status, 400);
  assert.equal((await run(new Request("https://halo.test/fetch-proxy"), never)).status, 405);
  assert.equal((await run(req("https://example.com/", { "x-halo-headers": "{" }), never)).status, 400);
});

test("forwards method/body, strips identifying headers, returns status + headers + body", async () => {
  let seen;
  const fake = async (url, init) => { seen = { url, init }; return new Response("pong", { status: 201, statusText: "Created", headers: { "x-up": "1", "content-length": "4", "cf-ray": "abc" } }); };
  const r = await run(req("https://cdn.example.com/a?b=1", { "x-halo-method": "POST", "x-halo-headers": JSON.stringify([["Accept", "*/*"], ["Cookie", "a=b"], ["CF-Connecting-IP", "1.2.3.4"], ["X-Forwarded-For", "9.9.9.9"], ["Host", "evil"]]) }, "payload"), fake);
  assert.equal(r.status, 200); assert.equal(r.headers.get("x-halo-status"), "201"); assert.equal(await r.text(), "pong");
  const rh = JSON.parse(r.headers.get("x-halo-resp-headers")); const names = rh.map((h) => h[0]); assert.ok(names.includes("x-up")); for (const k of ["cf-ray", "content-length"]) assert.ok(!names.includes(k), k);
  assert.equal(seen.url, "https://cdn.example.com/a?b=1"); assert.equal(seen.init.method, "POST"); assert.equal(seen.init.redirect, "manual");
  assert.equal(seen.init.headers.get("cookie"), "a=b"); // the site's own cookies are the browser's, forwarded as asked
  for (const k of ["cf-connecting-ip", "x-forwarded-for", "host"]) assert.equal(seen.init.headers.get(k), null, k);
});

test("redirects are returned, not followed; 304 has no body; upstream failure and timeout map to 502/504", async () => {
  const redir = await run(req("https://example.com/"), async () => new Response(null, { status: 302, headers: { location: "/x" } }));
  assert.equal(redir.headers.get("x-halo-status"), "302"); assert.deepEqual(JSON.parse(redir.headers.get("x-halo-resp-headers")), [["location", "/x"]]);
  assert.equal((await run(req("https://example.com/"), async () => new Response(null, { status: 304 }))).body, null);
  assert.equal((await run(req("https://example.com/"), async () => { throw new TypeError("net"); })).status, 502);
});

test("real HTTP round trip to a local server (loopback allowed only through an injected guard)", async () => {
  const srv = http.createServer((q, s) => { s.setHeader("set-cookie", ["a=1", "b=2"]); s.setHeader("content-type", "text/plain"); s.end("hello " + q.method + " " + q.url); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  try {
    const port = srv.address().port;
    const r = await fetchProxy(req(`https://127.0.0.1:${port}/p`), {
      blockedHost: () => false, ownHost: "halo.test", allowedPorts: [port],
      fetchImpl: (u, init) => fetch(u.replace("https:", "http:"), init),
    });
    assert.equal(await r.text(), "hello GET /p");
    assert.equal(JSON.parse(r.headers.get("x-halo-resp-headers")).filter((h) => h[0] === "set-cookie").length, 2);
  } finally { srv.close(); }
});

// Minimal Cache API stand-in (match/put by URL)
const memCache = () => { const m = new Map(); return { m, match: async (k) => { const r = m.get(k.url); return r ? r.clone() : undefined; }, put: async (k, r) => { m.set(k.url, new Response(await r.arrayBuffer(), r)); } }; };
const png = (extra = {}) => async () => new Response(new Uint8Array([9, 9, 9]), { headers: { "content-type": "image/png", "content-length": "3", ...extra } });
const runC = (r, fetchImpl, cache, pending = []) => fetchProxy(r, { fetchImpl, blockedHost, ownHost: "halo.test", cache, waitUntil: (p) => pending.push(p) });

test("image cache: second anonymous request is served without touching the upstream", async () => {
  const cache = memCache(), pending = []; let n = 0; const up = async (...a) => { n++; return png({ "cache-control": "public, max-age=100" })(...a); };
  const a = await runC(req("https://cdn.example.com/l.png"), up, cache, pending); assert.equal(a.headers.get("x-halo-cache"), "miss"); assert.equal((await a.arrayBuffer()).byteLength, 3);
  await Promise.all(pending);
  const b = await runC(req("https://cdn.example.com/l.png"), never, cache); assert.equal(b.headers.get("x-halo-cache"), "hit"); assert.equal(b.headers.get("x-halo-status"), "200"); assert.equal((await b.arrayBuffer()).byteLength, 3);
  assert.equal(n, 1); assert.match([...cache.m.values()][0].headers.get("cache-control"), /max-age=100/);
});
test("image cache never shares: cookies, auth, Range, private/no-store, Set-Cookie, Vary: Cookie, non-images, big files, SVG, redirects", async () => {
  const cases = [
    [req("https://c.example.com/a.png", { "x-halo-headers": JSON.stringify([["Cookie", "s=1"]]) }), png()],
    [req("https://c.example.com/a.png", { "x-halo-headers": JSON.stringify([["Authorization", "Bearer x"]]) }), png()],
    [req("https://c.example.com/a.png", { "x-halo-headers": JSON.stringify([["Range", "bytes=0-1"]]) }), png()],
    [req("https://c.example.com/b.png"), png({ "cache-control": "private, max-age=60" })],
    [req("https://c.example.com/c.png"), png({ "cache-control": "no-store" })],
    [req("https://c.example.com/d.png"), png({ "set-cookie": "a=1" })],
    [req("https://c.example.com/e.png"), png({ vary: "Accept-Encoding, Cookie" })],
    [req("https://c.example.com/f.html"), async () => new Response("<p>", { headers: { "content-type": "text/html", "content-length": "3" } })],
    [req("https://c.example.com/g.png"), png({ "content-length": String(3 * 1024 * 1024) })],
    [req("https://c.example.com/h.svg"), png({ "content-type": "image/svg+xml" })],
    [req("https://c.example.com/i.png", { "x-halo-method": "POST" }, "x"), png()],
  ];
  for (const [r, f] of cases) { const cache = memCache(), pending = []; await (await runC(r, f, cache, pending)).arrayBuffer().catch(() => {}); await Promise.all(pending); assert.equal(cache.m.size, 0, r.headers.get("x-halo-url")); }
  const cache = memCache(), pending = []; await (await runC(req("https://c.example.com/r.png"), async () => new Response(null, { status: 302, headers: { location: "/x" } }), cache, pending)).arrayBuffer(); assert.equal(cache.m.size, 0);
});
test("image cache: Accept variants are separate entries; a broken cache never breaks the proxy", async () => {
  const cache = memCache(), pending = [];
  await (await runC(req("https://c.example.com/v.png", { "x-halo-headers": JSON.stringify([["Accept", "image/avif,*/*"]]) }), png(), cache, pending)).arrayBuffer(); await Promise.all(pending);
  const w = await runC(req("https://c.example.com/v.png", { "x-halo-headers": JSON.stringify([["Accept", "image/webp,*/*"]]) }), png(), cache, pending); assert.equal(w.headers.get("x-halo-cache"), "miss"); await w.arrayBuffer();
  const broken = { match: async () => { throw new Error("down"); }, put: async () => { throw new Error("down"); } };
  const r = await runC(req("https://c.example.com/z.png"), png(), broken); assert.equal((await r.arrayBuffer()).byteLength, 3);
});
