// Built-in Wisp (v1) server for Cloudflare Workers, using outbound TCP via cloudflare:sockets.
// Used when no WISP_ORIGIN secret is set. Limits (Cloudflare's, not ours): no UDP, no private
// ranges, and Workers generally cannot open TCP to Cloudflare-proxied sites. For full
// coverage, host a Wisp server on a VPS (see Deploy/) and set WISP_ORIGIN.
//
const connect = (...a) => globalThis.__connect(...a);
const blockedHost = () => false; // loopback benchmark only

const T = { CONNECT: 1, DATA: 2, CONTINUE: 3, CLOSE: 4 };
const dec = new TextDecoder();
const CHUNK = 65536;

function pkt(type, id, payload) {
  const out = new Uint8Array(5 + payload.length);
  out[0] = type;
  new DataView(out.buffer).setUint32(1, id, true);
  out.set(payload, 5);
  return out;
}
const closePkt = (id, reason) => pkt(T.CLOSE, id, Uint8Array.of(reason));
function contPkt(id, n) {
  const p = new Uint8Array(4);
  new DataView(p.buffer).setUint32(0, n, true);
  return pkt(T.CONTINUE, id, p);
}

export function acceptWisp(env, request) {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();

  const ports = new Set((env.WISP_ALLOWED_PORTS || "80,443,8080,8443").split(",").map((p) => parseInt(p, 10)));
  // YouTube and modern sites open many parallel connections; keep headroom under load.
  // Cloudflare caps simultaneous outbound connections per request and queues the rest, so a huge
  // stream limit only lets one client hold more queued sockets; it does not make pages faster.
  const maxStreams = parseInt(env.WISP_MAX_STREAMS || "256", 10);
  // Wisp flow control only limits client -> server (upload) packets; downloads are not affected.
  // Every packet in the window can sit in Worker memory (128 MB per isolate) while the socket
  // drains, so a window of thousands lets one upload exhaust it. 128 is the Wisp reference default.
  const BUFFER = Math.max(16, parseInt(env.WISP_BUFFER || "128", 10) || 128);
  const streams = new Map();
  const send = (u8) => { try { server.send(u8); } catch {} };

  const closeStream = (id, reason, notify = true) => {
    const s = streams.get(id);
    if (!s) return;
    streams.delete(id);
    try { s.writer?.releaseLock?.(); } catch {}
    try { s.socket.close(); } catch {}
    if (notify) send(closePkt(id, reason));
  };

  function open(id, host, port) {
    let socket;
    try { socket = connect({ hostname: host, port }); } catch { return send(closePkt(id, 0x42)); }
    const s = {
      socket,
      writer: socket.writable.getWriter(),
      pending: 0,
      done: 0,
      chain: Promise.resolve(),
    };
    streams.set(id, s);

    // Give the client a full window immediately so the first writes don't stall.
    send(contPkt(id, BUFFER));

    socket.opened.catch(() => closeStream(id, 0x42));

    (async () => {
      const reader = socket.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          // Slice into CHUNK-sized packets to keep individual WebSocket frames manageable.
          for (let i = 0; i < value.length; i += CHUNK) {
            send(pkt(T.DATA, id, value.subarray(i, i + CHUNK)));
          }
        }
        closeStream(id, 0x02);
      } catch {
        closeStream(id, 0x03);
      }
    })();
  }

  server.addEventListener("message", (ev) => {
    if (typeof ev.data === "string" || ev.data.byteLength < 5) return;
    const u8 = new Uint8Array(ev.data);
    const type = u8[0];
    const id = new DataView(ev.data).getUint32(1, true);
    const body = u8.subarray(5);

    if (type === T.CONNECT) {
      if (streams.has(id)) return;
      if (body.length < 4 || body[0] !== 1) return send(closePkt(id, 0x41)); // TCP only
      const port = new DataView(body.buffer, body.byteOffset).getUint16(1, true);
      const host = dec.decode(body.subarray(3));
      if (blockedHost(host) || !ports.has(port)) return send(closePkt(id, 0x48));
      if (streams.size >= maxStreams) return send(closePkt(id, 0x49));
      open(id, host, port);
    } else if (type === T.DATA) {
      const s = streams.get(id);
      if (!s) return;
      s.pending++;
      // Serialize writes to respect backpressure while refilling the window aggressively.
      s.chain = s.chain
        .then(() => s.writer.write(body))
        .then(() => {
          s.pending--;
          // Top the window up every quarter window, or as soon as everything queued is written.
          if (++s.done >= (BUFFER >> 2) || s.pending === 0) {
            s.done = 0;
            send(contPkt(id, Math.max(0, BUFFER - s.pending)));
          }
        })
        .catch(() => closeStream(id, 0x03));
    } else if (type === T.CLOSE) {
      closeStream(id, 0x02, false);
    }
  });

  const closeAll = () => { for (const id of [...streams.keys()]) closeStream(id, 0x02, false); };
  server.addEventListener("close", closeAll);
  server.addEventListener("error", closeAll);

  // v1 handshake: initial window on stream 0
  send(contPkt(0, BUFFER));

  // Echo a requested subprotocol, if any, or browsers will reject the upgrade.
  const proto = (request.headers.get("Sec-WebSocket-Protocol") || "").split(",")[0].trim();
  const headers = proto ? { "Sec-WebSocket-Protocol": proto } : undefined;
  return new Response(null, { status: 101, webSocket: client, headers });
}
