// Built-in Wisp (v1) server for Cloudflare Workers, using outbound TCP via cloudflare:sockets.
// Protocol logic lives in wisp-core.js (tested against real TCP in Node). This file only wires it
// to the Workers runtime. Used when no WISP_ORIGIN secret is set.
//
// Cloudflare's limits, not ours (developers.cloudflare.com/workers/runtime-apis/tcp-sockets):
// no UDP, outbound TCP to Cloudflare IP ranges is blocked (so Cloudflare-proxied sites and many
// CDNs are unreachable), no private ranges, no port 25.
import { connect } from "cloudflare:sockets";
import { blockedHost } from "./net-guard.js";
import { createWispSession } from "./wisp-core.js";

// Per-isolate counters, best effort: another isolate may serve the next request.
export const isolateStats = { sessions: 0, active: 0, opened: 0, failed: 0, blocked: 0, violations: 0, startedAt: Date.now() };

const int = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) && n > 0 ? n : d; };

export function acceptWisp(env, request) {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  try { server.binaryType = "arraybuffer"; } catch { /* default in Workers */ }

  const session = createWispSession(
    server,
    { connect, blockedHost },
    {
      ports: new Set((env.WISP_ALLOWED_PORTS || "80,443,8080,8443").split(",").map((p) => parseInt(p, 10)).filter(Boolean)),
      maxStreams: int(env.WISP_MAX_STREAMS, 256),
      buffer: int(env.WISP_BUFFER, 128),
      connectTimeoutMs: int(env.WISP_CONNECT_TIMEOUT_MS, 10_000),
      idleMs: int(env.WISP_IDLE_MS, 300_000),
      connectsPerSec: int(env.WISP_CONNECTS_PER_SEC, 30),
      onEvent: (e) => { if (e.type === "error" || e.type === "ws-close") console.warn("wisp", JSON.stringify(e)); },
    },
  );
  isolateStats.sessions++; isolateStats.active++;
  let ended = false;
  const end = () => {
    if (ended) return; ended = true;
    session.shutdown();
    isolateStats.active--;
    isolateStats.opened += session.stats.opened; isolateStats.failed += session.stats.failed;
    isolateStats.blocked += session.stats.blocked; isolateStats.violations += session.stats.violations;
  };
  server.addEventListener("message", (ev) => session.onMessage(ev.data));
  server.addEventListener("close", end);
  server.addEventListener("error", end);

  // Echo a requested subprotocol, if any, or browsers will reject the upgrade.
  const proto = (request.headers.get("Sec-WebSocket-Protocol") || "").split(",")[0].trim();
  return new Response(null, { status: 101, webSocket: client, headers: proto ? { "Sec-WebSocket-Protocol": proto } : undefined });
}
