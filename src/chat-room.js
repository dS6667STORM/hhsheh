// HALO Chat room: one Durable Object holds every channel, so everyone on the site shares the same chat.
// The rules live in public/js/chat-core.js (shared with the in-browser local room and covered by tests).
// Uses the WebSocket Hibernation API: idle rooms cost nothing and sockets survive the object sleeping.
import { ChatCore, KEEP, PAGE, isFileId, randomHex, IMAGE_TYPES } from "../public/js/chat-core.js";

// Upload ceilings: 10 MB when an R2 bucket is bound as UPLOADS, 4 MB when files live in the Durable Object itself.
const MAX_R2 = 10 * 1024 * 1024, MAX_DO = 4 * 1024 * 1024;
const CHUNK = 96 * 1024;                 // Durable Object values stay well under their size limit
const ORPHAN_MS = 60 * 60 * 1000;       // an upload nobody attached to a message is dropped after an hour
const FILE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// Messages are one key each (m:<channel>:<id>), so a new message writes one small value, not a whole channel.
class DoStore {
  constructor(storage, r2) { this.s = storage; this.r2 = r2 || null; this.users_ = null; this.adds = {}; this.swept = 0; }
  async add(m) {
    await this.s.put(`m:${m.ch}:${m.id}`, m);
    if ((this.adds[m.ch] = (this.adds[m.ch] || 0) + 1) % 25 === 0) await this.prune(m.ch);
  }
  async prune(ch) {
    const keys = [...(await this.s.list({ start: `m:${ch}:`, end: `m:${ch}:~`, limit: KEEP + 200 })).keys()];
    if (keys.length > KEEP) await this.s.delete(keys.slice(0, keys.length - KEEP));
  }
  get(ch, id) { return this.s.get(`m:${ch}:${id}`).then((m) => m || null); }
  save(m) { return this.s.put(`m:${m.ch}:${m.id}`, m); }
  del(ch, id) { return this.s.delete(`m:${ch}:${id}`); }
  async page(ch, before, limit = PAGE) {
    const r = await this.s.list({ start: `m:${ch}:`, end: `m:${ch}:${before || "~"}`, reverse: true, limit });
    return [...r.values()].reverse();
  }
  async clear(ch) {
    for (;;) {
      const keys = [...(await this.s.list({ start: `m:${ch}:`, end: `m:${ch}:~`, limit: 128 })).keys()];
      if (!keys.length) return;
      await this.s.delete(keys);
    }
  }
  async pins(ch) { return (await this.page(ch, null, KEEP)).filter((m) => m.pin); }
  async loadUsers() { if (!this.users_) this.users_ = new Map((await this.s.list({ prefix: "u:" }))); return this.users_; }
  async user(pid) { return (await this.loadUsers()).get("u:" + pid) || null; }
  async saveUser(u) { (await this.loadUsers()).set("u:" + u.pid, u); await this.s.put("u:" + u.pid, u); }
  async users(limit = 40) { return [...(await this.loadUsers()).values()].sort((a, b) => b.seen - a.seen).slice(0, limit); }
  // Uploaded files: a small record (fm:<id>) plus the bytes, in R2 when bound, else in 96 KB pieces (fc:<id>:<n>).
  fileMeta(id) { return this.s.get("fm:" + id).then((f) => f || null); }
  async markFile(id, conv) { const f = await this.fileMeta(id); if (f) { f.used = conv; await this.s.put("fm:" + id, f); } }
  async putFile(rec, bytes) {
    if (this.r2) await this.r2.put("f/" + rec.id, bytes, { httpMetadata: { contentType: rec.type } });
    else {
      const n = Math.ceil(bytes.byteLength / CHUNK), put = {};
      for (let i = 0; i < n; i++) put[`fc:${rec.id}:${i}`] = bytes.slice(i * CHUNK, (i + 1) * CHUNK);
      await this.s.put(put); rec.chunks = n;
    }
    await this.s.put("fm:" + rec.id, rec);
  }
  async readFile(id) {
    const rec = await this.fileMeta(id); if (!rec) return null;
    if (this.r2) { const o = await this.r2.get("f/" + id); return o ? { rec, body: o.body } : null; }
    const keys = Array.from({ length: rec.chunks || 0 }, (_, i) => `fc:${id}:${i}`);
    const parts = keys.length ? await this.s.get(keys) : new Map();
    const out = new Uint8Array(rec.size); let at = 0;
    for (const k of keys) { const c = parts.get(k); if (!c) return null; out.set(new Uint8Array(c), at); at += c.byteLength; }
    return { rec, body: out };
  }
  async dropFile(id) {
    const rec = await this.fileMeta(id); if (!rec) return;
    if (this.r2) { try { await this.r2.delete("f/" + id); } catch {} }
    else if (rec.chunks) await this.s.delete(Array.from({ length: rec.chunks }, (_, i) => `fc:${id}:${i}`));
    await this.s.delete("fm:" + id);
  }
  // At most every 10 minutes: remove uploads that were never sent, and files older than the retention time.
  async sweepFiles(now) {
    if (now - this.swept < 600_000) return; this.swept = now;
    const all = await this.s.list({ prefix: "fm:", limit: 500 });
    for (const f of all.values()) if (f.used === "profile" ? false : ((!f.used && now - f.ts > ORPHAN_MS) || now - f.ts > FILE_TTL_MS)) await this.dropFile(f.id);
  }
  meta(k) { return this.s.get("k:" + k); }
  setMeta(k, v) { return this.s.put("k:" + k, v); }
}

export class ChatRoom {
  constructor(ctx, env) {
    this.ctx = ctx; this.conns = new Map(); this.uploadMax = env.UPLOADS ? MAX_R2 : MAX_DO;
    this.core = new ChatCore({ store: new DoStore(ctx.storage, env.UPLOADS), ownerKey: env.CHAT_OWNER_KEY || "", uploadMax: this.uploadMax, peers: () => ctx.getWebSockets().map((ws) => this.conn(ws)) });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); // keep-alive without waking the object
  }
  conn(ws) {
    let c = this.conns.get(ws);
    if (!c) {
      c = { ws, info: ws.deserializeAttachment() || null, gone: false,
        send: (o) => { try { ws.send(JSON.stringify(o)); } catch {} },
        save: () => { try { ws.serializeAttachment(c.info); } catch {} } };
      this.conns.set(ws, c);
    }
    return c;
  }
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/api/chat/upload") return this.upload(request);
    if (path.startsWith("/api/chat/file/")) return this.serveFile(path);
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response("Expected websocket", { status: 426 });
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }
  async upload(request) {
    const json = (o, status = 200) => Response.json(o, { status, headers: { "Cache-Control": "no-store" } });
    if (request.method !== "POST") return json({ error: "method" }, 405);
    const len = Number(request.headers.get("content-length") || 0);
    if (!len) return json({ error: "empty" }, 411);
    if (len > this.uploadMax) return json({ error: "too-big", max: this.uploadMax }, 413);
    const bytes = await request.arrayBuffer();
    let name = ""; try { name = decodeURIComponent(request.headers.get("x-halo-name") || ""); } catch {}
    const kind = request.headers.get("x-halo-kind") || "";
    const r = await this.core.prepareUpload(request.headers.get("x-halo-secret"), name, bytes, Date.now(), kind);
    if (r.err) return json({ error: r.err, max: this.uploadMax }, r.status);
    const now = Date.now();
    const rec = { id: randomHex(16), pid: r.pid, name: r.name, type: r.type, size: r.size, ts: now, used: "", kind: r.kind || "" };
    await this.core.store.putFile(rec, bytes);
    this.ctx.waitUntil(this.core.store.sweepFiles(now).catch(() => {}));
    return json({ id: rec.id, name: rec.name, size: rec.size, type: rec.type, img: IMAGE_TYPES.includes(rec.type) });
  }
  // Anyone holding the (128-bit, unguessable) link can fetch the file, like a Discord CDN link. Never served as a page.
  async serveFile(path) {
    const id = path.split("/")[4] || "";
    const miss = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
    if (!isFileId(id)) return miss();
    const f = await this.core.store.readFile(id); if (!f) return miss();
    const img = IMAGE_TYPES.includes(f.rec.type);
    const ascii = f.rec.name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
    return new Response(f.body, { headers: {
      "Content-Type": img ? f.rec.type : "application/octet-stream",
      "Content-Disposition": `${img ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(f.rec.name)}`,
      "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin", "Cache-Control": "private, max-age=86400",
    } });
  }
  async webSocketMessage(ws, raw) {
    if (typeof raw !== "string" || raw.length > 16384) return;
    let d; try { d = JSON.parse(raw); } catch { return; }
    const c = this.conn(ws);
    try { if (d?.t === "hello") await this.core.hello(c, d); else await this.core.handle(c, d); }
    catch (e) { c.send({ t: "err", code: "server" }); }
  }
  async close(ws) {
    const c = this.conn(ws); this.conns.delete(ws);
    try { await this.core.leave(c); } catch {}
  }
  webSocketClose(ws) { return this.close(ws); }
  webSocketError(ws) { return this.close(ws); }
}
