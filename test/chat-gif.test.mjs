import test from "node:test";
import assert from "node:assert/strict";
import { safeMediaUrl, mediaUrl } from "../public/js/chat-core.js";
import { proxyImage, searchGifs } from "../src/gif.js";

const deps = { rateLimited: () => false, clientIp: () => "1.2.3.4" };
const ctx = { waitUntil() {} };
const store = new Map();
globalThis.caches = { default: { match: async (r) => store.get(r.url)?.clone() || null, put: async (r, res) => { store.set(r.url, res); } } };
const realFetch = globalThis.fetch;
test.afterEach(() => { globalThis.fetch = realFetch; store.clear(); });
const req = (path) => new Request("https://halo.test" + path);

test("only https links on the allowlisted image hosts are accepted", () => {
  for (const ok of ["https://media0.giphy.com/media/x/giphy.gif", "https://i.giphy.com/x.gif", "https://i.imgur.com/a.png", "https://cdn.discordapp.com/a.webp", "https://media.tenor.com/a/b.gif"])
    assert.ok(safeMediaUrl(ok), ok);
  for (const bad of ["http://media0.giphy.com/a.gif", "https://media0.giphy.com.evil.com/a.gif", "https://evil.com/media0.giphy.com/a.gif", "https://user:pw@media0.giphy.com/a.gif", 
    "https://media0.giphy.com:8443/a.gif", "https://localhost/a.gif", "https://127.0.0.1/a.gif", "https://169.254.169.254/latest", "javascript:alert(1)", "https://giphy.com/a.gif", "", "not a url"])
    assert.equal(safeMediaUrl(bad), null, bad);
});

test("mediaUrl shows pictures only for a message that is just an allowed image link", () => {
  assert.ok(mediaUrl("https://media0.giphy.com/x/y.gif"));
  assert.ok(mediaUrl("https://i.imgur.com/a.png"));
  assert.equal(mediaUrl("look https://media0.giphy.com/x/y.gif"), null);
  assert.equal(mediaUrl("https://i.imgur.com/page"), null);
});

test("image proxy refuses non-allowlisted targets without fetching", async () => {
  let called = false; globalThis.fetch = async () => { called = true; return new Response("x"); };
  const r = await proxyImage(req("/api/chat/img?u=" + encodeURIComponent("https://evil.com/a.gif")), ctx, deps);
  assert.equal(r.status, 400); assert.equal(called, false);
});

test("image proxy streams real images with safe headers, never follows redirects, and rejects non-images", async () => {
  let seenInit;
  globalThis.fetch = async (u, init) => { seenInit = init; return new Response(new Uint8Array([71, 73, 70, 56]), { headers: { "content-type": "image/gif" } }); };
  const ok = await proxyImage(req("/api/chat/img?u=" + encodeURIComponent("https://media0.giphy.com/a/b.gif")), ctx, deps);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("content-type"), "image/gif");
  assert.equal(ok.headers.get("x-content-type-options"), "nosniff");
  assert.match(ok.headers.get("content-security-policy"), /default-src 'none'/);
  assert.equal(seenInit.redirect, "manual");
  assert.equal((await ok.arrayBuffer()).byteLength, 4);

  for (const [type, status] of [["text/html", 404], ["image/svg+xml", 404], ["application/octet-stream", 404]]) {
    globalThis.fetch = async () => new Response("<script>", { headers: { "content-type": type } });
    const r = await proxyImage(req("/api/chat/img?u=" + encodeURIComponent("https://i.imgur.com/" + type.replace(/\W/g, "") + ".png")), ctx, deps);
    assert.equal(r.status, status, type);
  }
  globalThis.fetch = async () => new Response(null, { status: 302, headers: { location: "https://evil.com" } });
  assert.equal((await proxyImage(req("/api/chat/img?u=" + encodeURIComponent("https://i.imgur.com/redir.png")), ctx, deps)).status, 404);
  globalThis.fetch = async () => new Response("x", { headers: { "content-type": "image/gif", "content-length": String(50 * 1024 * 1024) } });
  assert.equal((await proxyImage(req("/api/chat/img?u=" + encodeURIComponent("https://i.imgur.com/big.gif")), ctx, deps)).status, 413);
});

test("gif search says it is not configured without a key, and filters provider results to allowed hosts", async () => {
  globalThis.fetch = async () => { throw new Error("offline"); };
  const none = await searchGifs(req("/api/chat/gifs?q=cat"), {}, ctx, deps);
  assert.equal(none.status, 502); // no Giphy key: falls back to Tenor, which fails here (offline)

  globalThis.fetch = async (u) => {
    assert.match(String(u), /api\.giphy\.com\/v1\/gifs\/search/); assert.match(String(u), /rating=pg/);
    const img = (url) => ({ fixed_height: { url }, fixed_width_small: { url } });
    return Response.json({ data: [
      { id: "1", title: "ok", images: img("https://media0.giphy.com/media/1/giphy.gif") },
      { id: "2", title: "evil", images: img("https://evil.com/x.gif") },
      { id: "3", title: "http", images: img("http://media0.giphy.com/media/3/giphy.gif") },
    ] });
  };
  const r = await searchGifs(req("/api/chat/gifs?q=cat"), { GIPHY_API_KEY: "k" }, ctx, deps);
  const d = await r.json();
  assert.deepEqual(d.results.map((x) => x.id), ["1"]); assert.equal(d.source, "GIPHY");

  assert.ok(safeMediaUrl("https://media.tenor.com/a/b.gif")); // Tenor fallback host
});
