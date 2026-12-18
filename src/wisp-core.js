// Wisp v1 server session logic, independent of the Workers runtime so it can be tested in Node
// against real TCP sockets. src/wisp.js wires it to WebSocketPair + cloudflare:sockets.
//
// Wire format (Wisp v1): [type u8][stream id u32 LE][payload]
//   CONNECT  payload: [stream type u8 (1=TCP, 2=UDP)][port u16 LE][hostname utf8]
//   DATA     payload: raw bytes
//   CONTINUE payload: [remaining buffer u32 LE]   (server -> client only, upload flow control)
//   CLOSE    payload: [reason u8]
//
// What this cannot do (platform limits, not bugs): Wisp flow control covers uploads only, and a
// Worker WebSocket exposes no bufferedAmount, so downloads cannot be paused for a slow client.

export const T = { CONNECT: 1, DATA: 2, CONTINUE: 3, CLOSE: 4 };
export const R = {
  UNKNOWN: 0x01, VOLUNTARY: 0x02, UNEXPECTED: 0x03,
  INVALID: 0x41, UNREACHABLE: 0x42, TIMEOUT: 0x43, REFUSED: 0x44,
  BLOCKED: 0x48, THROTTLED: 0x49,
};

const dec = new TextDecoder("utf-8", { fatal: true });
const CHUNK = 65536;

export function pkt(type, id, payload) {
  const out = new Uint8Array(5 + payload.length);
  out[0] = type;
  new DataView(out.buffer).setUint32(1, id, true);
  out.set(payload, 5);
  return out;
}
export const closePkt = (id, reason) => pkt(T.CLOSE, id, Uint8Array.of(reason));
export function contPkt(id, n) {
  const p = new Uint8Array(4);
  new DataView(p.buffer).setUint32(0, n >>> 0, true);
  return pkt(T.CONTINUE, id, p);
}

// Map a socket error to the closest Wisp reason code. Matching on message text is best effort.
export function reasonForError(e) {
  const m = String(e?.message || e || "").toLowerCase();
  if (/timed? ?out|timeout/.test(m)) return R.TIMEOUT;
  if (/refused/.test(m)) return R.REFUSED;
  if (/disallowed|blocked|cloudflare|loop|port 25|prohibited/.test(m)) return R.BLOCKED;
  return R.UNREACHABLE;
}

/**
 * @param ws    { send(u8), close(code, reason), addEventListener }  (WebSocket-like)
 * @param deps  { connect(addr) -> socket, blockedHost(host) -> bool }
 * @param opts  numeric limits, already parsed
 */
export function createWispSession(ws, deps, opts = {}) {
  const ports = opts.ports || new Set([80, 443, 8080, 8443]);
  const maxStreams = opts.maxStreams ?? 256;
  const BUFFER = Math.max(16, opts.buffer ?? 128);
  const connectTimeout = opts.connectTimeoutMs ?? 10_000;
  const idleMs = opts.idleMs ?? 300_000;
  const connectsPerSec = opts.connectsPerSec ?? 30; // token bucket, burst = 2x
  const maxViolations = opts.maxViolations ?? 20;
  const log = opts.onEvent || (() => {});

  const streams = new Map();
  const stats = { opened: 0, failed: 0, up: 0, down: 0, violations: 0, blocked: 0, throttled: 0 };
  let dead = false, idleTimer = null, tokens = connectsPerSec * 2, lastRefill = Date.now();

  const fail = (code, reason) => { // protocol-level failure: tell the client why, then drop the socket
    if (dead) return;
    log({ type: "ws-close", code, reason });
    try { ws.close(code, reason); } catch (e) { log({ type: "error", where: "ws.close", message: String(e) }); }
    shutdown();
  };
  const send = (u8) => {
    if (dead) return false;
    try { ws.send(u8); return true; } catch (e) {
      log({ type: "error", where: "ws.send", message: String(e?.message || e) });
      shutdown(); // a dead WebSocket means every stream on it is lost; free the sockets now
      return false;
    }
  };
  const violation = (what) => {
    stats.violations++;
    log({ type: "violation", what });
    if (stats.violations > maxViolations) fail(1002, "too many protocol violations");
  };
  const touch = () => {
    if (!idleMs) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (!streams.size) fail(1001, "idle"); else touch(); }, idleMs);
  };

  function closeStream(id, reason, { notify = true, flush = false } = {}) {
    const s = streams.get(id);
    if (!s) return;
    streams.delete(id);
    clearTimeout(s.timer);
    const finish = () => {
      try { s.writer.releaseLock(); } catch { /* writes still pending or already released */ }
      try { s.socket.close(); } catch { /* already closed */ }
    };
    if (flush) { // peer asked for a clean close: let queued uploads reach the server first
      s.chain.then(() => s.writer.close()).catch(() => {}).finally(finish);
    } else finish();
    if (notify) send(closePkt(id, reason));
  }

  function open(id, host, port) {
    let socket;
    try { socket = deps.connect({ hostname: host, port }); } catch (e) {
      stats.failed++;
      return send(closePkt(id, reasonForError(e)));
    }
    const s = { socket, writer: socket.writable.getWriter(), pending: 0, done: 0, chain: Promise.resolve(), timer: null };
    streams.set(id, s);
    stats.opened++;
    send(contPkt(id, BUFFER)); // full window up front so the first writes never stall

    s.timer = setTimeout(() => {
      if (streams.get(id) === s) { stats.failed++; closeStream(id, R.TIMEOUT); }
    }, connectTimeout);
    socket.opened.then(() => clearTimeout(s.timer), (e) => {
      if (streams.get(id) === s) { stats.failed++; closeStream(id, reasonForError(e)); }
    });

    (async () => {
      const reader = socket.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          for (let i = 0; i < value.length; i += CHUNK) {
            const part = value.subarray(i, i + CHUNK);
            stats.down += part.length;
            if (!send(pkt(T.DATA, id, part))) return;
          }
        }
        if (streams.get(id) === s) closeStream(id, R.VOLUNTARY);
      } catch (e) {
        if (streams.get(id) === s) closeStream(id, R.UNEXPECTED);
      }
    })();
  }

  function onPacket(u8) {
    touch();
    if (u8.length < 5) return violation("short packet");
    const type = u8[0];
    const id = new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint32(1, true);
    const body = u8.subarray(5);

    if (type === T.CONNECT) {
      if (id === 0) return violation("CONNECT on stream 0");
      if (streams.has(id)) return violation("duplicate CONNECT"); // existing stream is left alone
      const now = Date.now();
      tokens = Math.min(connectsPerSec * 2, tokens + ((now - lastRefill) / 1000) * connectsPerSec);
      lastRefill = now;
      if (tokens < 1) { stats.throttled++; return send(closePkt(id, R.THROTTLED)); }
      tokens--;
      if (body.length < 4) return send(closePkt(id, R.INVALID));
      if (body[0] !== 1) return send(closePkt(id, R.INVALID)); // TCP only; UDP is impossible on Workers
      const port = new DataView(body.buffer, body.byteOffset, body.byteLength).getUint16(1, true);
      let host;
      try { host = dec.decode(body.subarray(3)); } catch { return send(closePkt(id, R.INVALID)); }
      if (host.length > 253 || /[\s\0\/@?#]/.test(host)) return send(closePkt(id, R.INVALID));
      if (deps.blockedHost(host) || !ports.has(port)) { stats.blocked++; return send(closePkt(id, R.BLOCKED)); }
      if (streams.size >= maxStreams) { stats.throttled++; return send(closePkt(id, R.THROTTLED)); }
      open(id, host, port);
    } else if (type === T.DATA) {
      const s = streams.get(id);
      if (!s) return; // late DATA for a stream we already closed is normal; ignore
      if (s.pending >= BUFFER * 2) { // client ignored the window: protect memory
        violation("window overrun");
        return closeStream(id, R.THROTTLED);
      }
      s.pending++;
      stats.up += body.length;
      const copy = body; // each WebSocket message owns a fresh buffer, so holding a view across awaits is safe
      s.chain = s.chain
        .then(() => s.writer.write(copy))
        .then(() => {
          s.pending--;
          if (++s.done >= (BUFFER >> 2) || s.pending === 0) {
            s.done = 0;
            if (streams.get(id) === s) send(contPkt(id, Math.max(0, BUFFER - s.pending)));
          }
        })
        .catch(() => { if (streams.get(id) === s) closeStream(id, R.UNEXPECTED); });
    } else if (type === T.CLOSE) {
      closeStream(id, R.VOLUNTARY, { notify: false, flush: true });
    } else {
      violation(`unknown packet type ${type}`);
    }
  }

  // Binary frames arrive as ArrayBuffer (Workers default), a typed array, or a Blob if a runtime
  // ignores binaryType. Order must be preserved, so Blob decoding is chained.
  let inbox = Promise.resolve();
  function onMessage(data) {
    if (dead) return;
    if (typeof data === "string") return violation("text frame");
    if (data instanceof ArrayBuffer) return onPacket(new Uint8Array(data));
    if (ArrayBuffer.isView(data)) return onPacket(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    if (typeof Blob !== "undefined" && data instanceof Blob) {
      inbox = inbox.then(async () => onPacket(new Uint8Array(await data.arrayBuffer()))).catch((e) => log({ type: "error", where: "blob", message: String(e) }));
      return;
    }
    violation("unsupported message type");
  }

  function shutdown() {
    if (dead) return;
    dead = true;
    clearTimeout(idleTimer);
    for (const id of [...streams.keys()]) closeStream(id, R.VOLUNTARY, { notify: false });
  }

  send(contPkt(0, BUFFER)); // v1 handshake: initial window on stream 0
  touch();
  return { onMessage, shutdown, stats, get activeStreams() { return streams.size; } };
}
