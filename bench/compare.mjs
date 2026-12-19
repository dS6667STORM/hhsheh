// Same-harness comparison of the ORIGINAL src/wisp.js (bench/wisp-original.js) and the rebuilt
// src/wisp-core.js. Both run in Node over loopback against a real TCP echo server. This measures
// the protocol engine only: it does NOT include Cloudflare's network, WebSocket framing, or TLS,
// so absolute numbers say nothing about production speed. Use it to compare the two engines.
import net from "node:net";
import { nodeConnect } from "../test/helpers/node-wisp.mjs";
import { createWispSession, pkt, T } from "../src/wisp-core.js";

globalThis.__connect = nodeConnect;
// In-memory WebSocketPair + Response so the original Workers-only module can run unchanged.
class Peer { constructor() { this.l = {}; this.other = null; } accept() {} addEventListener(t, f) { (this.l[t] ||= []).push(f); }
  send(d) { const o = this.other; queueMicrotask(() => (o.l.message || []).forEach((f) => f({ data: d instanceof Uint8Array ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d }))); }
  close() {} }
globalThis.WebSocketPair = function () { const a = new Peer(), b = new Peer(); a.other = b; b.other = a; return { 0: a, 1: b }; };
globalThis.Response = class { constructor(_b, init) { this.webSocket = init?.webSocket; } };
const { acceptWisp } = await import("./wisp-original.js");

const srv = net.createServer((c) => { c.on("error", () => {}); c.pipe(c); });
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const PORT = srv.address().port;

const enc = new TextEncoder();
const connectPkt = (id) => { const h = enc.encode("127.0.0.1"); const b = new Uint8Array(3 + h.length); b[0] = 1; new DataView(b.buffer).setUint16(1, PORT, true); b.set(h, 3); return pkt(T.CONNECT, id, b); };

// Adapter: a client-side handle with send(u8) and onPacket(cb), for either engine.
function newOriginal() {
  const res = acceptWisp({ WISP_ALLOWED_PORTS: String(PORT), WISP_MAX_STREAMS: "1000" }, { headers: new Headers() });
  const client = res.webSocket; const cbs = [];
  client.addEventListener("message", (ev) => cbs.forEach((f) => f(new Uint8Array(ev.data))));
  return { send: (u8) => client.send(u8), on: (f) => cbs.push(f), stop() {} };
}
function newRebuilt() {
  const cbs = [];
  const ws = { send: (u8) => queueMicrotask(() => cbs.forEach((f) => f(u8))), close() {} };
  const s = createWispSession(ws, { connect: nodeConnect, blockedHost: () => false }, { ports: new Set([PORT]), maxStreams: 1000, idleMs: 0, connectsPerSec: 100000 });
  return { send: (u8) => s.onMessage(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength)), on: (f) => cbs.push(f), stop: () => s.shutdown() };
}
const idOf = (p) => new DataView(p.buffer, p.byteOffset).getUint32(1, true);

async function run(make) {
  const out = {};
  // 1. connection establishment: CONNECT -> first byte echoed back
  { const c = make(); const times = [];
    const waits = new Map(); c.on((p) => { if (p[0] === T.DATA) waits.get(idOf(p))?.(performance.now()); });
    for (let i = 1; i <= 200; i++) { const t0 = performance.now(); const first = new Promise((r) => waits.set(i, r));
      c.send(connectPkt(i)); c.send(pkt(T.DATA, i, enc.encode("x"))); times.push((await first) - t0); }
    times.sort((a, b) => a - b); out.connect_p50_ms = +times[100].toFixed(3); out.connect_p95_ms = +times[189].toFixed(3); c.stop(); }
  // 2. round-trip latency on one open stream (1 byte ping-pong x 2000)
  { const c = make(); let wake; c.on((p) => { if (p[0] === T.DATA && idOf(p) === 1) wake?.(); });
    c.send(connectPkt(1)); await new Promise((r) => setTimeout(r, 30)); const t = [];
    for (let i = 0; i < 2000; i++) { const w = new Promise((r) => (wake = r)); const t0 = performance.now(); c.send(pkt(T.DATA, 1, enc.encode("p"))); await w; t.push(performance.now() - t0); }
    t.sort((a, b) => a - b); out.rtt_p50_ms = +t[1000].toFixed(3); out.rtt_p95_ms = +t[1900].toFixed(3); c.stop(); }
  // 3. bulk echo: 64 MB up and back on one stream, respecting the CONTINUE window
  { const c = make(); let got = 0, credit = 0, wake; const TOTAL = 64 * 1024 * 1024, SZ = 16384;
    c.on((p) => { if (p[0] === T.DATA && idOf(p) === 1) got += p.length - 5; else if (p[0] === T.CONTINUE && idOf(p) === 1) { credit = new DataView(p.buffer, p.byteOffset).getUint32(5, true); wake?.(); } });
    c.send(connectPkt(1)); await new Promise((r) => setTimeout(r, 30)); const buf = new Uint8Array(SZ); const t0 = performance.now(); let sent = 0;
    while (sent < TOTAL) { if (credit <= 0) { await new Promise((r) => { wake = r; setTimeout(r, 20); }); if (credit <= 0) continue; } credit--; c.send(pkt(T.DATA, 1, buf)); sent += SZ; }
    while (got < TOTAL) await new Promise((r) => setTimeout(r, 5));
    const s = (performance.now() - t0) / 1000; out.bulk_echo_MBps_each_way = +(TOTAL / 1048576 / s).toFixed(1); c.stop(); }
  // 4. 500 concurrent streams, each echoing 64 KB
  { const c = make(); const done = new Set(); const got = new Map(); const N = 500; let credit0 = 0;
    c.on((p) => { if (p[0] === T.DATA) { const i = idOf(p); got.set(i, (got.get(i) || 0) + p.length - 5); if (got.get(i) >= 65536) done.add(i); } });
    const t0 = performance.now();
    for (let i = 1; i <= N; i++) { c.send(connectPkt(i)); for (let k = 0; k < 4; k++) c.send(pkt(T.DATA, i, new Uint8Array(16384))); }
    while (done.size < N && performance.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 10));
    out.concurrent_500x64KB_completed = done.size; out.concurrent_500_total_ms = +(performance.now() - t0).toFixed(0); c.stop(); }
  // 5. hostile client: 10 000 DATA packets on a stream while the server's socket is closed -> does it fall over?
  { const c = make(); let closes = 0; c.on((p) => { if (p[0] === T.CLOSE) closes++; }); let threw = false;
    try { c.send(connectPkt(1)); for (let i = 0; i < 2000; i++) c.send(pkt(T.DATA, 1, new Uint8Array(1024))); c.send(pkt(T.CLOSE, 1, Uint8Array.of(2))); for (let i = 0; i < 2000; i++) c.send(pkt(T.DATA, 1, new Uint8Array(8))); } catch { threw = true; }
    await new Promise((r) => setTimeout(r, 200)); out.close_during_pending_writes_threw = threw; c.stop(); }
  return out;
}

const results = {};
for (const [name, make] of [["original", newOriginal], ["rebuilt", newRebuilt]]) { await run(make); results[name] = await run(make); } // first pass warms the JIT
console.log(JSON.stringify({ node: process.version, platform: process.platform, harness: "in-process loopback, real TCP echo", results }, null, 2));
srv.close(); process.exit(0);
