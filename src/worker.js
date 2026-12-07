// Holo Browser - Cloudflare Worker
// Serves the static frontend (Scramjet runtime + UI) and gates the /wisp/ websocket
// that Scramjet's transport uses. With WISP_ORIGIN set, /wisp/ is forwarded to that server;
// otherwise the built-in Worker Wisp server (src/wisp.js) handles it.

import { acceptWisp } from "./wisp.js";

const buckets = new Map(); // ip -> { count, resetAt }  (per isolate, best effort)

function clientIp(request) {
  return request.headers.get("CF-Connecting-IP") || "unknown";
}

function rateLimited(ip, limit) {
  const now = Date.now();
  let b = buckets.get(ip);
  if (!b || b.resetAt < now) {
    b = { count: 0, resetAt: now + 60_000 };
    buckets.set(ip, b);
  }
  b.count++;
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (v.resetAt < now) buckets.delete(k);
  }
  return b.count > limit;
}

// The Worker's own hostname is always allowed; ALLOWED_HOSTS adds extra ones.
function allowedHost(env, host, ownHost) {
  const h = host.toLowerCase();
  if (h === ownHost.toLowerCase()) return true;
  const list = (env.ALLOWED_HOSTS || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.includes(h);
}

function securityHeaders(res) {
  const h = new Headers(res.headers);
  h.set("X-Content-Type-Options", "nosniff");
  h.set("Referrer-Policy", "no-referrer");
  h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h, webSocket: res.webSocket });
}

async function handleWisp(request, env) {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return new Response("Expected websocket", { status: 426 });
  }
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  if (!origin || !allowedHost(env, new URL(origin).host, url.host)) {
    return new Response("Forbidden origin", { status: 403 });
  }
  const ip = clientIp(request);
  const limit = parseInt(env.WISP_RATE_PER_MINUTE || "120", 10);
  if (rateLimited(ip, limit)) return new Response("Too many requests", { status: 429, headers: { "Retry-After": "60" } });
  if (env.WISP_LIMITER) {
    const { success } = await env.WISP_LIMITER.limit({ key: ip });
    if (!success) return new Response("Too many requests", { status: 429, headers: { "Retry-After": "60" } });
  }

  // No external Wisp server configured: serve Wisp from inside this Worker (TCP via cloudflare:sockets).
  if (!env.WISP_ORIGIN) return acceptWisp(env, request);

  const target = new URL(env.WISP_ORIGIN);
  target.protocol = target.protocol === "wss:" ? "https:" : "http:";
  target.pathname = url.pathname.replace(/^\/wisp/, "") || "/";
  const headers = new Headers(request.headers);
  headers.delete("Cookie");
  if (env.WISP_SHARED_SECRET) headers.set("X-Halo-Secret", env.WISP_SHARED_SECRET);
  return fetch(target.toString(), { headers, method: "GET" });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/wisp" || url.pathname.startsWith("/wisp/")) {
      return handleWisp(request, env);
    }
    if (url.pathname === "/healthz") {
      return new Response(JSON.stringify({ ok: true, wisp: true, mode: env.WISP_ORIGIN ? "origin" : "builtin" }), {
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      });
    }
    const res = await env.ASSETS.fetch(request);
    const out = securityHeaders(res);
    // Scramjet service worker must be able to control the whole origin and never be stale.
    if (url.pathname === "/sw.js") {
      out.headers.set("Service-Worker-Allowed", "/");
      out.headers.set("Cache-Control", "no-cache");
    } else if (/^\/(scramjet|controller|libcurl)\//.test(url.pathname)) {
      // NOTE: matching static files are served without running this Worker (asset-first routing), so
      // public/_headers is what actually sets these. Kept in sync here for paths that do reach the
      // Worker or if run_worker_first is ever enabled.
      out.headers.set("Cache-Control", "public, max-age=600, stale-while-revalidate=2592000");
    } else if (url.pathname === "/wisp-servers.json") {
      out.headers.set("Cache-Control", "public, max-age=300, stale-while-revalidate=86400");
    }
    return out;
  },
};
