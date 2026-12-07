// Fast Wisp v1 server (Node + ws). Replaces wisp-python: TCP_NODELAY, big flow-control windows,
// real backpressure, and DNS results checked against private ranges. TCP only.
import http from "node:http";
import net from "node:net";
import { WebSocketServer } from "ws";
import { isPrivateIp, createSafeLookup } from "./safe-net.mjs";

const PORT = parseInt(process.env.PORT || "4200", 10);
const HOST = process.env.HOST || "0.0.0.0";
const BUFFER = parseInt(process.env.WISP_BUFFER || "1024", 10);   // per-stream window, packets
const MAX_STREAMS = parseInt(process.env.WISP_MAX_STREAMS || "500", 10);
const ALLOW_PRIVATE = process.env.HALO_ALLOW_PRIVATE === "1";     // tests only
const SECRET = process.env.WISP_SHARED_SECRET || "";
const T = { CONNECT: 1, DATA: 2, CONTINUE: 3, CLOSE: 4 };

function pkt(type, id, payload) {
  const out = Buffer.allocUnsafe(5 + payload.length);
  out[0] = type; out.writeUInt32LE(id, 1); payload.copy ? payload.copy(out, 5) : out.set(payload, 5);
  return out;
}
const closePkt = (id, reason) => pkt(T.CLOSE, id, Buffer.from([reason]));
const contPkt = (id, n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n, 0); return pkt(T.CONTINUE, id, b); };

// Private/loopback/link-local/multicast targets are never reachable (rules live in safe-net.mjs).
const privateIp = (ip) => isPrivateIp(ip, ALLOW_PRIVATE);
// Hostnames: every DNS answer is checked (stops DNS-rebinding into your network), answers are cached
// briefly, and parallel lookups for the same host share one query. Handles Node 20+'s { all: true }.
const safeLookup = createSafeLookup({ isBlocked: privateIp });

const server = http.createServer((req, res) => { res.writeHead(200, { "content-type": "text/plain" }); res.end("ok"); });
const wss = new WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 1 << 20 });

server.on("upgrade", (req, socket, head) => {
  if (SECRET && req.headers["x-halo-secret"] !== SECRET) { socket.destroy(); return; }
  socket.setNoDelay(true);
  wss.handleUpgrade(req, socket, head, (ws) => onWisp(ws));
});

function onWisp(ws) {
  const streams = new Map();
  const send = (buf) => { if (ws.readyState === 1) ws.send(buf, { binary: true }); };
  const kill = (id, reason, notify = true) => {
    const s = streams.get(id); if (!s) return;
    streams.delete(id); s.sock.destroy();
    if (notify) send(closePkt(id, reason));
  };

  ws.on("message", (data, isBinary) => {
    if (!isBinary || data.length < 5) return;
    const type = data[0], id = data.readUInt32LE(1), body = data.subarray(5);
    if (type === T.CONNECT) {
      if (streams.has(id)) return;
      if (body.length < 4 || body[0] !== 1) return send(closePkt(id, 0x41));
      if (streams.size >= MAX_STREAMS) return send(closePkt(id, 0x49));
      const port = body.readUInt16LE(1), host = body.subarray(3).toString();
      if (!port) return send(closePkt(id, 0x48));
      // net.connect() skips the DNS lookup for IP literals, so they must be checked here.
      if (net.isIP(host) && privateIp(host)) return send(closePkt(id, 0x48));
      const sock = net.connect({ host, port, lookup: safeLookup });
      sock.setNoDelay(true);
      const s = { sock, pending: 0, done: 0 };
      streams.set(id, s);
      sock.on("data", (chunk) => {
        for (let i = 0; i < chunk.length; i += 65536) send(pkt(T.DATA, id, chunk.subarray(i, i + 65536)));
        if (ws.bufferedAmount > 4 << 20) { sock.pause(); const t = setInterval(() => { if (ws.bufferedAmount < 1 << 20 || ws.readyState !== 1) { clearInterval(t); sock.resume(); } }, 5); }
      });
      sock.on("end", () => kill(id, 0x02));
      sock.on("error", () => kill(id, 0x42));
      sock.on("close", () => kill(id, 0x02));
    } else if (type === T.DATA) {
      const s = streams.get(id); if (!s) return;
      s.pending++;
      s.sock.write(Buffer.from(body), () => {
        s.pending--;
        if (++s.done >= BUFFER / 4 || s.pending === 0) { s.done = 0; if (streams.has(id)) send(contPkt(id, Math.max(0, BUFFER - s.pending))); }
      });
    } else if (type === T.CLOSE) kill(id, 0x02, false);
  });
  const closeAll = () => { for (const id of [...streams.keys()]) kill(id, 0x02, false); };
  ws.on("close", closeAll); ws.on("error", closeAll);
  send(contPkt(0, BUFFER));
}

server.listen(PORT, HOST, () => console.log(`wisp-node listening on ${HOST}:${PORT}`));
