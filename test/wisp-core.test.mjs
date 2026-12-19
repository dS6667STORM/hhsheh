import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { createWispSession, T, R, contPkt } from "../src/wisp-core.js";
import { blockedHost } from "../src/net-guard.js";
import { fakeWs, id, connectPkt, dataPkt, closeReq, dataBytes, allowAll, nodeConnect } from "./helpers/node-wisp.mjs";

// A real TCP echo server on loopback.
async function echoServer(onConn) {
  const conns = new Set();
  const srv = net.createServer((c) => { conns.add(c); c.on("close", () => conns.delete(c)); c.on("error", () => {}); onConn ? onConn(c) : c.pipe(c); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  return { port: srv.address().port, conns, close: () => { conns.forEach((c) => c.destroy()); srv.close(); } };
}
const session = (ws, deps = allowAll, opts = {}) => createWispSession(ws, deps, { ports: new Set([opts.port ?? 0]), idleMs: 0, ...opts });
const reasonOf = (p) => p[5];

test("handshake: server opens with CONTINUE on stream 0", () => {
  const ws = fakeWs(); const s = session(ws, allowAll, { buffer: 128 });
  assert.equal(ws.sent[0][0], T.CONTINUE); assert.equal(id(ws.sent[0]), 0);
  assert.deepEqual(ws.sent[0], contPkt(0, 128)); s.shutdown();
});

test("TCP echo through a real socket, with CONTINUE flow control", async () => {
  const e = await echoServer(); const ws = fakeWs(); const s = session(ws, allowAll, { port: e.port });
  s.onMessage(connectPkt(1, "127.0.0.1", e.port).buffer);
  await ws.until((p) => p[0] === T.CONTINUE && id(p) === 1);
  s.onMessage(dataPkt(1, Buffer.from("hello wisp")).buffer);
  await ws.until((p) => p[0] === T.DATA && id(p) === 1);
  assert.equal(dataBytes(ws, 1).toString(), "hello wisp");
  await ws.until((p) => p[0] === T.CONTINUE && id(p) === 1 && p.length === 9 && p !== ws.sent[1]);
  s.shutdown(); e.close();
});

test("large transfer (4 MB) is byte-exact in both directions", async () => {
  const e = await echoServer(); const ws = fakeWs(); const s = session(ws, allowAll, { port: e.port });
  const big = Buffer.alloc(4 * 1024 * 1024); for (let i = 0; i < big.length; i++) big[i] = (i * 31) & 255;
  s.onMessage(connectPkt(7, "127.0.0.1", e.port).buffer);
  for (let off = 0; off < big.length; off += 16384) {
    while (s.stats.up - off > 128 * 16384) await new Promise((r) => setTimeout(r, 5)); // honour the window
    s.onMessage(dataPkt(7, big.subarray(off, off + 16384)).buffer);
  }
  const t0 = Date.now();
  while (dataBytes(ws, 7).length < big.length && Date.now() - t0 < 15000) await new Promise((r) => setTimeout(r, 20));
  assert.ok(dataBytes(ws, 7).equals(big)); s.shutdown(); e.close();
});

test("many simultaneous streams stay isolated", async () => {
  const e = await echoServer(); const ws = fakeWs(); const s = session(ws, allowAll, { port: e.port });
  for (let i = 1; i <= 50; i++) { s.onMessage(connectPkt(i, "127.0.0.1", e.port).buffer); s.onMessage(dataPkt(i, Buffer.from("s" + i)).buffer); }
  for (let i = 1; i <= 50; i++) await ws.until((p) => p[0] === T.DATA && id(p) === i);
  for (let i = 1; i <= 50; i++) assert.equal(dataBytes(ws, i).toString(), "s" + i);
  assert.equal(s.activeStreams, 50); s.shutdown(); assert.equal(s.activeStreams, 0); e.close();
});

test("client CLOSE flushes queued uploads, then closes the TCP socket", async () => {
  const got = []; const e = await echoServer((c) => { c.on("data", (d) => got.push(d)); });
  const ws = fakeWs(); const s = session(ws, allowAll, { port: e.port });
  s.onMessage(connectPkt(3, "127.0.0.1", e.port).buffer);
  s.onMessage(dataPkt(3, Buffer.from("last words")).buffer);
  s.onMessage(closeReq(3).buffer);
  const t0 = Date.now(); while (!Buffer.concat(got).toString().includes("last words") && Date.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 10));
  assert.equal(Buffer.concat(got).toString(), "last words");
  await new Promise((r) => setTimeout(r, 100)); assert.equal(s.activeStreams, 0); e.close();
});

test("remote close sends CLOSE(0x02) and frees the stream", async () => {
  const e = await echoServer((c) => c.end("bye")); const ws = fakeWs(); const s = session(ws, allowAll, { port: e.port });
  s.onMessage(connectPkt(2, "127.0.0.1", e.port).buffer);
  const c = await ws.until((p) => p[0] === T.CLOSE && id(p) === 2);
  assert.equal(reasonOf(c), R.VOLUNTARY); assert.equal(dataBytes(ws, 2).toString(), "bye"); assert.equal(s.activeStreams, 0); e.close();
});

test("refused connection is cleaned up and reported (0x44)", async () => {
  const tmp = net.createServer(); await new Promise((r) => tmp.listen(0, "127.0.0.1", r)); const dead = tmp.address().port; tmp.close();
  const ws = fakeWs(); const s = session(ws, allowAll, { port: dead });
  s.onMessage(connectPkt(5, "127.0.0.1", dead).buffer);
  const c = await ws.until((p) => p[0] === T.CLOSE && id(p) === 5);
  assert.ok([R.REFUSED, R.UNREACHABLE].includes(reasonOf(c))); assert.equal(s.activeStreams, 0); assert.equal(s.stats.failed, 1);
});

test("connect timeout closes a stalled connection with 0x43", async () => {
  const stall = { connect: () => ({ opened: new Promise(() => {}), readable: new ReadableStream(), writable: new WritableStream(), close() {} }), blockedHost: () => false };
  const ws = fakeWs(); const s = session(ws, stall, { port: 443, connectTimeoutMs: 80 });
  s.onMessage(connectPkt(9, "example.com", 443).buffer);
  const c = await ws.until((p) => p[0] === T.CLOSE && id(p) === 9);
  assert.equal(reasonOf(c), R.TIMEOUT); assert.equal(s.activeStreams, 0);
});

test("invalid packets: short, text, unknown type, stream 0, bad CONNECT bodies", async () => {
  const ws = fakeWs(); const s = session(ws, allowAll, { port: 80 });
  s.onMessage(new Uint8Array([1, 2]).buffer); s.onMessage("hi"); s.onMessage(new Uint8Array([99, 1, 0, 0, 0]).buffer);
  s.onMessage(connectPkt(0, "example.com", 80).buffer);
  assert.equal(s.stats.violations, 4);
  s.onMessage(connectPkt(4, "example.com", 80, 2).buffer);                         // UDP
  assert.equal(reasonOf(await ws.until((p) => p[0] === T.CLOSE && id(p) === 4)), R.INVALID);
  s.onMessage(new Uint8Array([1, 5, 0, 0, 0, 1, 80]).buffer);                      // truncated body
  assert.equal(reasonOf(await ws.until((p) => p[0] === T.CLOSE && id(p) === 5)), R.INVALID);
  s.onMessage(connectPkt(6, "bad host/name", 80).buffer);
  assert.equal(reasonOf(await ws.until((p) => p[0] === T.CLOSE && id(p) === 6)), R.INVALID);
  const bad = new Uint8Array([1, 8, 0, 0, 0, 1, 80, 0, 0xff, 0xfe]);               // invalid UTF-8 host
  s.onMessage(bad.buffer); assert.equal(reasonOf(await ws.until((p) => p[0] === T.CLOSE && id(p) === 8)), R.INVALID);
  assert.equal(s.activeStreams, 0); s.shutdown();
});

test("duplicate CONNECT leaves the original stream working; DATA/CLOSE for unknown streams are ignored", async () => {
  const e = await echoServer(); const ws = fakeWs(); const s = session(ws, allowAll, { port: e.port });
  s.onMessage(connectPkt(1, "127.0.0.1", e.port).buffer); s.onMessage(connectPkt(1, "127.0.0.1", e.port).buffer);
  assert.equal(s.stats.violations, 1); assert.equal(s.activeStreams, 1);
  s.onMessage(dataPkt(99, Buffer.from("x")).buffer); s.onMessage(closeReq(99).buffer);
  s.onMessage(dataPkt(1, Buffer.from("still ok")).buffer);
  await ws.until((p) => p[0] === T.DATA && id(p) === 1); assert.equal(dataBytes(ws, 1).toString(), "still ok"); s.shutdown(); e.close();
});

test("too many violations drops the WebSocket with 1002", () => {
  const ws = fakeWs(); const s = session(ws, allowAll, { maxViolations: 3 });
  for (let i = 0; i < 5; i++) s.onMessage("text"); assert.equal(ws.closed.code, 1002);
});

test("Blob and typed-array frames are decoded in order", async () => {
  const e = await echoServer(); const ws = fakeWs(); const s = session(ws, allowAll, { port: e.port });
  s.onMessage(connectPkt(1, "127.0.0.1", e.port));                                  // Uint8Array view
  s.onMessage(new Blob([dataPkt(1, Buffer.from("via blob"))]));
  await ws.until((p) => p[0] === T.DATA && id(p) === 1); assert.equal(dataBytes(ws, 1).toString(), "via blob"); s.shutdown(); e.close();
});

test("WebSocket send failure shuts every stream down and releases the TCP sockets", async () => {
  const e = await echoServer(); const ws = fakeWs(); const s = session(ws, allowAll, { port: e.port });
  for (let i = 1; i <= 3; i++) s.onMessage(connectPkt(i, "127.0.0.1", e.port).buffer);
  const wait = async (f) => { const t0 = Date.now(); while (!f() && Date.now() - t0 < 3000) await new Promise((r) => setTimeout(r, 10)); };
  try {
    await wait(() => e.conns.size === 3);                    // all three real TCP connections are up
    ws.failSend = true; s.onMessage(dataPkt(1, Buffer.from("x")).buffer);
    await wait(() => s.activeStreams === 0 && e.conns.size === 0);
    assert.equal(s.activeStreams, 0); assert.equal(e.conns.size, 0);
  } finally { e.close(); }
});

test("stream cap and connect-rate throttle answer 0x49", async () => {
  const e = await echoServer(); const ws = fakeWs();
  const s = session(ws, allowAll, { port: e.port, maxStreams: 2, connectsPerSec: 1000 });
  for (let i = 1; i <= 3; i++) s.onMessage(connectPkt(i, "127.0.0.1", e.port).buffer);
  assert.equal(reasonOf(await ws.until((p) => p[0] === T.CLOSE && id(p) === 3)), R.THROTTLED); s.shutdown();
  const ws2 = fakeWs(); const s2 = session(ws2, allowAll, { port: e.port, connectsPerSec: 1 });
  for (let i = 1; i <= 10; i++) s2.onMessage(connectPkt(i, "127.0.0.1", e.port).buffer);
  assert.ok(s2.stats.throttled >= 7); s2.shutdown(); e.close();
});

test("security: real net-guard blocks private, metadata, loopback, tricky encodings; ports enforced", async () => {
  const ws = fakeWs(); const s = createWispSession(ws, { connect: nodeConnect, blockedHost }, { idleMs: 0 });
  const hosts = ["127.0.0.1", "10.0.0.5", "192.168.1.1", "169.254.169.254", "100.64.0.1", "localhost", "foo.internal", "2130706433", "0x7f.1", "0177.0.0.1", "[::1]", "::ffff:7f00:1", "fd00::1", "fe80::1"];
  hosts.forEach((h, i) => s.onMessage(connectPkt(100 + i, h, 80).buffer));
  s.onMessage(connectPkt(200, "example.com", 22).buffer);
  for (let i = 0; i < hosts.length; i++) assert.equal(reasonOf(await ws.until((p) => p[0] === T.CLOSE && id(p) === 100 + i)), R.BLOCKED, hosts[i]);
  assert.equal(reasonOf(await ws.until((p) => p[0] === T.CLOSE && id(p) === 200)), R.BLOCKED);
  assert.equal(s.activeStreams, 0);
});

test("idle sessions with no streams are closed", async () => {
  const ws = fakeWs(); createWispSession(ws, allowAll, { idleMs: 60 }); await new Promise((r) => setTimeout(r, 150)); assert.equal(ws.closed?.code, 1001);
});
