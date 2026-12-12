import test from "node:test";
import assert from "node:assert/strict";

// The Durable Object runs on Cloudflare; here it gets a tiny in-memory stand-in for its storage and websockets.
globalThis.WebSocketRequestResponsePair = class { constructor(a, b) { this.a = a; this.b = b; } };
const { ChatRoom } = await import("../src/chat-room.js");

function fakeStorage() {
  const m = new Map();
  const keys = () => [...m.keys()].sort();
  return {
    async get(k) { if (Array.isArray(k)) return new Map(k.filter((x) => m.has(x)).map((x) => [x, structuredClone(m.get(x))])); return m.has(k) ? structuredClone(m.get(k)) : undefined; },
    async put(k, v) { if (typeof k === "object") for (const [a, b] of Object.entries(k)) m.set(a, structuredClone(b)); else m.set(k, structuredClone(v)); },
    async delete(k) { for (const x of Array.isArray(k) ? k : [k]) m.delete(x); },
    async list({ prefix, start, end, limit = 1e9, reverse } = {}) {
      let ks = keys().filter((k) => (prefix ? k.startsWith(prefix) : true) && (start ? k >= start : true) && (end ? k < end : true));
      if (reverse) ks.reverse(); return new Map(ks.slice(0, limit).map((k) => [k, structuredClone(m.get(k))]));
    },
    raw: m,
  };
}
function fakeR2() {
  const o = new Map();
  return { raw: o, async put(k, v, opt) { o.set(k, { v: new Uint8Array(v), opt }); }, async get(k) { const x = o.get(k); return x ? { body: x.v } : null; }, async delete(k) { o.delete(k); } };
}
async function makeRoom(env = {}) {
  const storage = fakeStorage();
  const ctx = { storage, getWebSockets: () => [], setWebSocketAutoResponse() {}, waitUntil(p) { ctx.pending.push(p); }, pending: [], acceptWebSocket() {} };
  const room = new ChatRoom(ctx, env);
  const secret = "uploader-secret-0123456789";
  const conn = { info: null, send() {} };
  await room.core.hello(conn, { secret, name: "Uploader" });
  const post = (body, headers = {}) => room.fetch(new Request("https://halo.test/api/chat/upload", { method: "POST", body, headers: { "content-length": String(body.byteLength ?? body.length), "x-halo-secret": secret, "x-halo-name": encodeURIComponent("my pic ✓.png"), ...headers } }));
  return { room, storage, ctx, post, secret };
}
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array(300000).fill(7)]);   // > 96 KB so it is stored in several pieces

test("an uploaded picture is stored in pieces, recognised by its bytes, and served inline with locked-down headers", async () => {
  const { room, storage, post } = await makeRoom();
  const r = await post(PNG);
  assert.equal(r.status, 200);
  const info = await r.json();
  assert.equal(info.type, "image/png"); assert.equal(info.img, true); assert.equal(info.size, PNG.length); assert.equal(info.name, "my pic ✓.png");
  assert.match(info.id, /^[0-9a-f]{32}$/);
  assert.equal([...storage.raw.keys()].filter((k) => k.startsWith("fc:" + info.id)).length, 4);
  const got = await room.fetch(new Request(`https://halo.test/api/chat/file/${info.id}/pic.png`));
  assert.equal(got.status, 200);
  assert.equal(got.headers.get("content-type"), "image/png");
  assert.match(got.headers.get("content-disposition"), /^inline;/);
  assert.equal(got.headers.get("x-content-type-options"), "nosniff");
  assert.match(got.headers.get("content-security-policy"), /sandbox/);
  assert.deepEqual(new Uint8Array(await got.arrayBuffer()), PNG);       // reassembled byte for byte
});

test("anything that is not a real picture is a download, never shown as a page", async () => {
  const { room, post } = await makeRoom();
  const html = new TextEncoder().encode("<html><script>alert(document.cookie)</script></html>");
  const info = await (await post(html, { "x-halo-name": "evil.png" })).json();
  assert.equal(info.type, "application/octet-stream"); assert.equal(info.img, false);
  const got = await room.fetch(new Request(`https://halo.test/api/chat/file/${info.id}/evil.png`));
  assert.equal(got.headers.get("content-type"), "application/octet-stream");
  assert.match(got.headers.get("content-disposition"), /^attachment;/);
});

test("upload refusals: no identity, unknown user, too big, empty, programs, wrong method, unknown file", async () => {
  const { room, post } = await makeRoom();
  const small = new Uint8Array(10).fill(1);
  assert.equal((await post(small, { "x-halo-secret": "short" })).status, 401);
  assert.equal((await post(small, { "x-halo-secret": "stranger-secret-0123456789" })).status, 401);
  assert.equal((await post(small, { "x-halo-name": "setup.exe" })).status, 415);
  assert.equal((await post(new Uint8Array(4 * 1024 * 1024 + 1))).status, 413);              // over the 4 MB Durable Object limit
  assert.equal((await room.fetch(new Request("https://halo.test/api/chat/upload", { method: "POST", headers: { "x-halo-secret": "x".repeat(20) } }))).status, 411);
  assert.equal((await room.fetch(new Request("https://halo.test/api/chat/upload"))).status, 405);
  for (const id of ["0".repeat(32), "nothex", "..%2f..%2fx", "A".repeat(32)]) assert.equal((await room.fetch(new Request(`https://halo.test/api/chat/file/${id}/a.png`))).status, 404);
});

test("with an R2 bucket bound the limit rises to 10 MB and bytes go to R2, not the Durable Object", async () => {
  const UPLOADS = fakeR2();
  const { room, storage, post } = await makeRoom({ UPLOADS });
  const big = new Uint8Array(6 * 1024 * 1024).fill(3);
  const info = await (await post(big, { "x-halo-name": "video.mp4" })).json();
  assert.equal(info.size, big.length);
  assert.ok(UPLOADS.raw.has("f/" + info.id));
  assert.equal([...storage.raw.keys()].filter((k) => k.startsWith("fc:")).length, 0);
  assert.equal((await room.fetch(new Request(`https://halo.test/api/chat/file/${info.id}/video.mp4`))).status, 200);
  assert.equal((await post(new Uint8Array(10 * 1024 * 1024 + 1))).status, 413);
  await room.core.store.dropFile(info.id);
  assert.ok(!UPLOADS.raw.has("f/" + info.id));
});

test("the sweep removes uploads nobody sent (after an hour) and files past their retention, keeps the rest", async () => {
  const { room, post } = await makeRoom();
  const mk = async () => (await (await post(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2]))).json()).id;
  const orphan = await mk(), sent = await mk(), old = await mk();
  const store = room.core.store;
  await store.markFile(sent, "general"); await store.markFile(old, "general");
  const o = await store.fileMeta(old); o.ts = Date.now() - 31 * 24 * 3600 * 1000; await store.s.put("fm:" + old, o);
  const f = await store.fileMeta(orphan); f.ts = Date.now() - 2 * 3600 * 1000; await store.s.put("fm:" + orphan, f);
  store.swept = 0; await store.sweepFiles(Date.now());
  assert.equal(await store.fileMeta(orphan), null);
  assert.equal(await store.fileMeta(old), null);
  assert.ok(await store.fileMeta(sent));
});

test("the whole path: upload, attach to a message, everyone sees it, delete removes the bytes", async () => {
  const { room, post, storage } = await makeRoom();
  const seen = [];
  const other = { info: null, send: (o) => seen.push(o) };
  await room.core.hello(other, { secret: "other-secret-0123456789xx", name: "Other" });
  room.core.peers = () => [other, ...[...room.conns.values()]];
  const me = { info: null, got: [], send(o) { this.got.push(o); } };
  room.core.peers = () => [other, me];
  await room.core.hello(me, { secret: "uploader-secret-0123456789", name: "Uploader" });
  const info = await (await post(PNG)).json();
  await room.core.handle(me, { t: "msg", ch: "general", text: "look", file: info.id });
  const m = seen.find((o) => o.t === "msg" && o.m.file)?.m;
  assert.equal(m.file.id, info.id); assert.equal(m.file.img, true);
  assert.equal((await room.fetch(new Request(`https://halo.test/api/chat/file/${info.id}/x.png`))).status, 200);
  await room.core.handle(me, { t: "del", ch: "general", id: m.id });
  assert.equal((await room.fetch(new Request(`https://halo.test/api/chat/file/${info.id}/x.png`))).status, 404);
  assert.equal([...storage.raw.keys()].filter((k) => k.includes(info.id)).length, 0);
});
