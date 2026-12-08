// Holo Browser - Cloudflare Worker
// Serves the static frontend (Scramjet runtime + UI) and gates the /wisp/ websocket
// that Scramjet's transport uses. With WISP_ORIGIN set, /wisp/ is forwarded to that server;
// otherwise the built-in Worker Wisp server (src/wisp.js) handles it.

import { acceptWisp } from "./wisp.js";

// Server-side TMDB v4 token. Do not move this into public/ browser files.
const TMDB_READ_ACCESS_TOKEN = "eyJhbGciOiJIUzI1NiJ9.eyJhdWQiOiI5ZTc4MTMyZTg3Y2QwOTRiNzA3OGQwOTkwZWFlY2QzYiIsIm5iZiI6MTc5NDQ4NjE3NC44ODk5OTk5LCJzdWIiOiI2YWY1YWY5ZTdhYmMyMGI3ZDBjYzY3NDAiLCJzY29wZXMiOlsiYXBpX3JlYWQiXSwidmVyc2lvbiI6MX0.kWRcDctUOE5GJcWVoPJ7ZGm1n3nlZgjoK_D2hkf_PMQ";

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


// HALO Movies metadata and poster proxy. TMDB credentials stay server-side.
async function handleMoviesApi(request, env) {
  const url = new URL(request.url);
  const cache = caches.default;
  if (url.pathname === "/api/movies/search") {
    const query = (url.searchParams.get("q") || "").trim().slice(0, 100);
    if (query.length < 2) return Response.json({ results: [] }, { headers: { "Cache-Control": "no-store" } });
    // Prefer the TMDB v4 Read Access Token (Bearer). Keep credentials in Worker secrets.
    // TMDB_API_KEY remains supported as a fallback for a v3 API key.
    if (!env.TMDB_READ_ACCESS_TOKEN && !env.TMDB_API_KEY) return Response.json({ error: "Poster search is not configured. Add TMDB_READ_ACCESS_TOKEN as a Worker secret." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    const key = new Request(url.toString());
    const cached = await cache.match(key);
    if (cached) return cached;
    const upstream = new URL("https://api.themoviedb.org/3/search/multi");
    upstream.searchParams.set("query", query);
    upstream.searchParams.set("include_adult", "false");
    upstream.searchParams.set("page", "1");
    const authHeaders = { Accept: "application/json" };
    if (env.TMDB_READ_ACCESS_TOKEN) authHeaders.Authorization = `Bearer ${env.TMDB_READ_ACCESS_TOKEN}`;
    else upstream.searchParams.set("api_key", env.TMDB_API_KEY);
    const response = await fetch(upstream, { headers: authHeaders });
    if (!response.ok) return Response.json({ error: "Movie database request failed." }, { status: 502, headers: { "Cache-Control": "no-store" } });
    const data = await response.json();
    const results = (data.results || []).filter(x => x && ["movie", "tv"].includes(x.media_type)).slice(0, 10).map(x => ({
      id: x.id, type: x.media_type,
      title: String(x.title || x.name || "Untitled").slice(0, 180),
      year: String(x.release_date || x.first_air_date || "").slice(0, 4),
      overview: String(x.overview || "").slice(0, 360),
      poster_path: typeof x.poster_path === "string" && /^\/[A-Za-z0-9/_-]+\.(jpg|jpeg|png|webp)$/i.test(x.poster_path) ? x.poster_path : null
    }));
    const out = Response.json({ results }, { headers: { "Cache-Control": "public, max-age=900" } });
    await cache.put(key, out.clone());
    return out;
  }
  if (url.pathname === "/api/movies/poster") {
    const path = url.searchParams.get("path") || "";
    if (!/^\/[A-Za-z0-9/_-]+\.(jpg|jpeg|png|webp)$/i.test(path) || path.includes("..")) return new Response("Invalid poster path", { status: 400 });
    const key = new Request(new URL(`/api/movies/poster?path=${encodeURIComponent(path)}`, url.origin));
    const cached = await cache.match(key);
    if (cached) return cached;
    const upstream = await fetch(`https://image.tmdb.org/t/p/w500${path}`, { headers: { Accept: "image/avif,image/webp,image/*" } });
    if (!upstream.ok || !upstream.headers.get("content-type")?.startsWith("image/")) return new Response("Poster unavailable", { status: 404 });
    const out = new Response(upstream.body, { headers: {
      "Content-Type": upstream.headers.get("content-type") || "image/jpeg",
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      "X-Content-Type-Options": "nosniff"
    }});
    await cache.put(key, out.clone());
    return out;
  }
  return new Response("Not found", { status: 404 });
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
    if (url.pathname.startsWith("/api/movies/")) return handleMoviesApi(request, env);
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
