// Test harness: real TCP (node:net) behind the same socket shape cloudflare:sockets exposes,
// and a WebSocket-like object that records what the server sends.
import net from "node:net";
import { Readable, Writable } from "node:stream";
import { T, pkt } from "../../src/wisp-core.js";

export function nodeConnect({ hostname, port }) {
  const s = net.connect({ host: hostname, port });
  s.setNoDelay(true);
  const opened = new Promise((res, rej) => { s.once("connect", res); s.once("error", rej); });
  opened.catch(() => {});
  return { opened, readable: Readable.toWeb(s), writable: Writable.toWeb(s), close() { s.destroy(); } };
}

export function fakeWs() {
  const sent = [], waiters = [];
  const ws = {
    closed: null, failSend: false,
    send(u8) { if (ws.failSend) throw new Error("socket closed"); sent.push(u8); waiters.splice(0).forEach((w) => w()); },
    close(code, reason) { ws.closed = { code, reason }; },
  };
  ws.sent = sent;
  ws.until = async (pred, ms = 5000) => {
    const t0 = Date.now();
    for (;;) {
      const hit = sent.find(pred);
      if (hit) return hit;
      if (Date.now() - t0 > ms) throw new Error("timeout waiting for packet; got " + sent.map((p) => `${p[0]}:${new DataView(p.buffer, p.byteOffset).getUint32(1, true)}`).join(","));
      await new Promise((r) => { waiters.push(r); setTimeout(r, 50); });
    }
  };
  return ws;
}
export const id = (p) => new DataView(p.buffer, p.byteOffset).getUint32(1, true);
export const connectBody = (host, port, kind = 1) => {
  const h = new TextEncoder().encode(host);
  const b = new Uint8Array(3 + h.length); b[0] = kind; new DataView(b.buffer).setUint16(1, port, true); b.set(h, 3); return b;
};
export const connectPkt = (sid, host, port, kind) => pkt(T.CONNECT, sid, connectBody(host, port, kind));
export const dataPkt = (sid, bytes) => pkt(T.DATA, sid, bytes);
export const closeReq = (sid) => pkt(T.CLOSE, sid, Uint8Array.of(2));
export const dataBytes = (ws, sid) => Buffer.concat(ws.sent.filter((p) => p[0] === T.DATA && id(p) === sid).map((p) => Buffer.from(p.subarray(5))));
export const allowAll = { connect: nodeConnect, blockedHost: () => false };
