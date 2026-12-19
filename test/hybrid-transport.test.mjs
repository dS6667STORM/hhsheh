import test from "node:test";
import assert from "node:assert/strict";
globalThis.window = globalThis;
await import("../public/js/hybrid-transport.js");
const { HybridClient } = globalThis.HaloHybridTransport;

const mk = (inner, fetchImpl) => { class Inner { constructor() { Object.assign(this, inner); this.wisp = "wss://x/"; } init() {} } return new HybridClient({}, Inner, fetchImpl); };
const ok = { body: "w", headers: [], status: 200, statusText: "OK" };
const fbRes = () => new Response("fb", { headers: { "x-halo-status": "200", "x-halo-resp-headers": JSON.stringify([["content-type", "text/html"]]) } });
const url = (u) => new URL(u);

test("Wisp success never touches the fallback", async () => {
  let fb = 0; const c = mk({ request: async () => ok }, async () => { fb++; return fbRes(); });
  assert.equal((await c.request(url("https://a.com/"), "GET", null, [], undefined)).body, "w"); assert.equal(fb, 0);
});
test("Wisp network failure falls back once, then that host goes straight to the fallback", async () => {
  let wisp = 0, fb = 0; const c = mk({ request: async () => { wisp++; throw new Error("blocked"); } }, async () => { fb++; return fbRes(); });
  const r = await c.request(url("https://cf.com/x"), "GET", null, [["accept", "*/*"]], undefined);
  assert.equal(r.status, 200); assert.deepEqual(r.headers, [["content-type", "text/html"]]);
  await c.request(url("https://cf.com/y"), "GET", null, [], undefined);
  assert.equal(wisp, 1); assert.equal(fb, 2);
});
test("no fallback for aborts, plain http, stream bodies, or WebSockets; original error is reported", async () => {
  let fb = 0; const f = async () => { fb++; return fbRes(); };
  const c = mk({ request: async () => { throw new Error("wisp down"); }, connect: () => "ws" }, f);
  const ac = new AbortController(); ac.abort();
  await assert.rejects(c.request(url("https://a.com/"), "GET", null, [], ac.signal));
  await assert.rejects(c.request(url("http://a.com/"), "GET", null, [], undefined), /wisp down/);
  await assert.rejects(c.request(url("https://a.com/"), "POST", new ReadableStream(), [], undefined), /wisp down/);
  assert.equal(c.connect(), "ws"); assert.equal(fb, 0);
});
test("fallback refusal surfaces the Wisp error and counts the failure", async () => {
  const c = mk({ request: async () => { throw new Error("wisp down"); } }, async () => new Response("no", { status: 403 }));
  await assert.rejects(c.request(url("https://a.com/"), "GET", null, [], undefined), /wisp down/); assert.equal(c.stats.fallbackFailed, 1);
});
test("wisp getter/setter pass through (app.js switches servers this way)", () => { const c = mk({ request: async () => ok }, fetch); c.wisp = "wss://y/"; assert.equal(c.inner.wisp, "wss://y/"); });

test("images go to the Worker path first; budget and refusals fall back to Wisp; pages never take the image path", async () => {
  let wisp = 0, fb = 0; const c = mk({ request: async () => { wisp++; return ok; } }, async () => { fb++; return fbRes(); });
  c.imageBudget = 2;
  await c.request(url("https://cdn.x.com/logo.png"), "GET", null, [], undefined);
  await c.request(url("https://cdn.x.com/a"), "GET", null, [["Accept", "image/avif,image/webp,*/*"]], undefined);
  assert.equal(fb, 2); assert.equal(wisp, 0); assert.equal(c.stats.images, 2);
  await c.request(url("https://cdn.x.com/b.png"), "GET", null, [], undefined);          // budget spent
  assert.equal(wisp, 1);
  const p = mk({ request: async () => { wisp++; return ok; } }, async () => { fb++; return fbRes(); });
  await p.request(url("https://x.com/"), "GET", null, [["Accept", "text/html,image/avif,*/*"]], undefined);
  await p.request(url("https://x.com/api"), "POST", "{}", [["Accept", "image/png"]], undefined);
  assert.equal(fb, 2);
  const r = mk({ request: async () => ok }, async () => new Response("no", { status: 403 }));
  assert.equal((await r.request(url("https://x.com/i.jpg"), "GET", null, [], undefined)).body, "w"); assert.equal(r.stats.imageFallbackToWisp, 1);
});

const imgRes = (cc) => () => new Response(new Uint8Array([1, 2, 3, 4]), { headers: { "x-halo-status": "200", "x-halo-resp-headers": JSON.stringify([["content-type", "image/png"], ...(cc ? [["cache-control", cc]] : [])]) } });
const tick = () => new Promise((r) => setTimeout(r, 10));
const read = async (r) => new Uint8Array(await new Response(r.body).arrayBuffer());

test("a repeated image is served from memory: one Worker request, and the route says so", async () => {
  let fb = 0; const c = mk({ request: async () => ok }, async () => { fb++; return imgRes()(); });
  const a = await c.request(url("https://cdn.x.com/logo.png"), "GET", null, [], undefined);
  assert.deepEqual([...await read(a)], [1, 2, 3, 4]); await tick();
  const b = await c.request(url("https://cdn.x.com/logo.png"), "GET", null, [], undefined);
  assert.deepEqual([...await read(b)], [1, 2, 3, 4]);
  assert.equal(fb, 1); assert.equal(c.stats.imageCacheHits, 1);
  assert.deepEqual(c.diagnostics().recent.map((x) => x.route), ["cache", "image"]);
});
test("no-store images, Range requests and the other Accept variant are not reused", async () => {
  let fb = 0; const c = mk({ request: async () => ok }, async () => { fb++; return imgRes("private, max-age=60")(); });
  for (let i = 0; i < 2; i++) { await read(await c.request(url("https://cdn.x.com/p.png"), "GET", null, [], undefined)); await tick(); }
  assert.equal(fb, 2);
  const d = mk({ request: async () => ok }, async () => { fb++; return imgRes()(); });
  await read(await d.request(url("https://cdn.x.com/q.png"), "GET", null, [["Accept", "image/webp"]], undefined)); await tick();
  await read(await d.request(url("https://cdn.x.com/q.png"), "GET", null, [["Accept", "image/avif"]], undefined)); await tick();
  await read(await d.request(url("https://cdn.x.com/q.png"), "GET", null, [["Range", "bytes=0-1"]], undefined)); await tick();
  assert.equal(d.stats.imageCacheHits, 0);
});
test("diagnostics: counts in-flight requests, records routes and errors", async () => {
  let release; const gate = new Promise((r) => { release = r; });
  const c = mk({ request: async () => { await gate; return ok; } }, async () => { throw new Error("x"); });
  const p = c.request(url("https://a.com/"), "GET", null, [], undefined);
  assert.equal(c.diagnostics().active, 1); release(); await p; assert.equal(c.diagnostics().active, 0);
  const f = mk({ request: async () => { throw new Error("wisp down"); } }, async () => new Response("no", { status: 403 }));
  await assert.rejects(f.request(url("https://b.com/"), "GET", null, [], undefined));
  const last = f.diagnostics().recent[0]; assert.equal(last.route, "fallback"); assert.equal(last.status, "error"); assert.match(last.err, /wisp down/);
});
