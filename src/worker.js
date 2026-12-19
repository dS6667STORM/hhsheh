// HALO Browser - Cloudflare Worker
// Serves the static frontend (Scramjet runtime + UI) and gates the /wisp/ websocket
// that Scramjet's transport uses. With WISP_ORIGIN set, /wisp/ is forwarded to that server;
// otherwise the built-in Worker Wisp server (src/wisp.js) handles it.

import { acceptWisp, isolateStats } from "./wisp.js";
import { fetchProxy } from "./fetch-proxy.js";
import { handleProxyKit, escapedProxyRedirect, PROXYKIT_PREFIX, PROXYKIT_STATUS_PATH, PROXYKIT_RUNTIME_PATH } from "./proxykit.js";
import { blockedHost } from "./net-guard.js";
import { TMDB_IMAGE_HOST } from "../public/js/allowlists.js";

// HALO Chat lives in one Durable Object (see src/chat-room.js and the CHAT binding in wrangler.jsonc).
export { ChatRoom } from "./chat-room.js";
export { Casino } from "./casino.js";
import { proxyImage, searchGifs } from "./gif.js";
import { gameArt } from "./game-art.js";
import { aiSearch } from "./ai-search.js";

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


// Allowlist for the TMDB catalog proxy: only these paths/params ever reach TMDB.
const TMDB_PATHS = [
  /^\/trending\/(all|movie|tv)\/(day|week)$/,
  /^\/(movie|tv)\/(popular|top_rated|now_playing|upcoming|on_the_air|airing_today)$/,
  /^\/discover\/(movie|tv)$/, /^\/search\/multi$/,
  /^\/(movie|tv)\/\d{1,9}$/, /^\/tv\/\d{1,9}\/season\/\d{1,3}$/,
];
const TMDB_PARAMS = { page: /^\d{1,3}$/, query: /^.{1,100}$/, with_genres: /^[\d,|]{1,20}$/, sort_by: /^[a-z_.]{1,40}$/, append_to_response: /^[a-z_,]{1,40}$/ };
const POSTER_SIZES = ["w185", "w300", "w342", "w500", "w780", "w1280"];
const SWR = "public, max-age=600, stale-while-revalidate=86400";

// fetch with one quick retry on network errors, 429 and 5xx (never throws).
async function fetchRetry(input, init) {
  let last = null;
  for (let i = 0; i < 2; i++) {
    try { const r = await fetch(input, init); if (r.status < 500 && r.status !== 429) return r; last = r; } catch { last = null; }
    await new Promise((r) => setTimeout(r, 150));
  }
  return last || new Response(null, { status: 502 });
}

// One upstream call per identical in-flight request (a row of cards often asks for the same thing twice).
const inflight = new Map();
async function coalesce(k, fn) {
  let p = inflight.get(k);
  if (!p) { p = fn().finally(() => inflight.delete(k)); inflight.set(k, p); }
  return (await p).clone();
}
// Same request, same cache entry, whatever the query-string order.
const canonKey = (url) => new Request(`${url.origin}${url.pathname}?${new URLSearchParams([...url.searchParams].sort())}`);
// Send the browser only the fields Cinema renders (TMDB responses are several times larger).
function slim(d) {
  const pick = (x) => ({ id: x.id, media_type: x.media_type, title: x.title, name: x.name, backdrop_path: x.backdrop_path, poster_path: x.poster_path, vote_average: x.vote_average, overview: String(x.overview || "").slice(0, 300), release_date: x.release_date, first_air_date: x.first_air_date });
  if (Array.isArray(d.results)) return { results: d.results.map(pick), total_pages: d.total_pages };
  if (Array.isArray(d.episodes)) return { episodes: d.episodes.map((e) => ({ episode_number: e.episode_number, name: e.name, overview: String(e.overview || "").slice(0, 220), still_path: e.still_path })) };
  if (d.seasons || d.runtime !== undefined || d.videos) return {
    id: d.id, overview: d.overview, runtime: d.runtime, number_of_seasons: d.number_of_seasons, genres: d.genres,
    seasons: (d.seasons || []).map((z) => ({ season_number: z.season_number, name: z.name })),
    credits: { cast: (d.credits?.cast || []).slice(0, 6).map((c) => ({ name: c.name })) },
    videos: { results: (d.videos?.results || []).filter((v) => v.site === "YouTube").slice(0, 8).map((v) => ({ key: v.key, site: v.site, type: v.type, official: v.official })) },
  };
  return d;
}

// HALO Cinema metadata and poster proxy. TMDB credentials stay server-side.
async function handleMoviesApi(request, env, ctx) {
  const url = new URL(request.url);
  const cache = caches.default;
  if (url.pathname === "/api/movies/archive") {
    const quiet = { "Cache-Control": "no-store" };
    const title = (url.searchParams.get("title") || "").replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 100);
    if (title.length < 2) return Response.json({ results: [] }, { headers: quiet });
    if (rateLimited("arc:" + clientIp(request), 120)) return Response.json({ error: "Too many requests." }, { status: 429, headers: { ...quiet, "Retry-After": "60" } });
    const key = canonKey(url);
    const cached = await cache.match(key);
    if (cached) return cached;
    const up = new URL("https://archive.org/advancedsearch.php");
    up.searchParams.set("q", `title:("${title}") AND mediatype:movies AND collection:feature_films`);
    for (const f of ["identifier", "title", "year"]) up.searchParams.append("fl[]", f);
    up.searchParams.set("sort[]", "downloads desc");
    up.searchParams.set("rows", "5");
    up.searchParams.set("output", "json");
    const r = await fetchRetry(up, { headers: { Accept: "application/json" }, cf: { cacheEverything: true, cacheTtl: 86400 } });
    if (!r.ok) return Response.json({ error: "Internet Archive request failed." }, { status: 502, headers: quiet });
    const d = await r.json();
    const results = (d.response?.docs || []).filter((x) => /^[A-Za-z0-9._-]{1,100}$/.test(x.identifier || "")).map((x) => ({ id: x.identifier, title: String(x.title || "").slice(0, 180), year: String(x.year || "").slice(0, 4) }));
    const out = Response.json({ results }, { headers: { "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800" } });
    ctx.waitUntil(cache.put(key, out.clone()));
    return out;
  }
  if (url.pathname === "/api/movies/tmdb") {
    const path = url.searchParams.get("path") || "";
    const noStore = { "Cache-Control": "no-store" };
    if (!TMDB_PATHS.some((re) => re.test(path))) return Response.json({ error: "Unsupported catalog path." }, { status: 400, headers: noStore });
    if (!env.TMDB_READ_ACCESS_TOKEN && !env.TMDB_API_KEY) return Response.json({ error: "HALO Cinema is not configured. Add TMDB_READ_ACCESS_TOKEN as a Worker secret." }, { status: 503, headers: noStore });
    const key = canonKey(url);
    const cached = await cache.match(key);          // cache hits skip the rate limiter and TMDB entirely
    if (cached) return cached;
    if (rateLimited("tmdb:" + clientIp(request), 600)) return Response.json({ error: "Too many requests." }, { status: 429, headers: { ...noStore, "Retry-After": "60" } });
    return coalesce(key.url, async () => {
      const upstream = new URL("https://api.themoviedb.org/3" + path);
      for (const [name, re] of Object.entries(TMDB_PARAMS)) { const v = url.searchParams.get(name); if (v && re.test(v)) upstream.searchParams.set(name, v); }
      upstream.searchParams.set("include_adult", "false");
      upstream.searchParams.set("language", "en-US");
      const headers = { Accept: "application/json" };
      if (env.TMDB_READ_ACCESS_TOKEN) headers.Authorization = `Bearer ${env.TMDB_READ_ACCESS_TOKEN}`;
      else upstream.searchParams.set("api_key", env.TMDB_API_KEY);
      const response = await fetchRetry(upstream, { headers, cf: { cacheEverything: true, cacheTtl: 600 } });
      if (!response.ok) return Response.json({ error: "Movie database request failed." }, { status: 502, headers: noStore });
      const out = new Response(JSON.stringify(slim(await response.json())), { headers: { "Content-Type": "application/json", "Cache-Control": SWR } });
      ctx.waitUntil(cache.put(key, out.clone()));   // respond now, cache in the background
      return out;
    });
  }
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
    ctx.waitUntil(cache.put(key, out.clone()));
    return out;
  }
  if (url.pathname === "/api/movies/poster") {
    const path = url.searchParams.get("path") || "";
    if (!/^\/[A-Za-z0-9/_-]+\.(jpg|jpeg|png|webp)$/i.test(path) || path.includes("..")) return new Response("Invalid poster path", { status: 400 });
    const size = POSTER_SIZES.includes(url.searchParams.get("size")) ? url.searchParams.get("size") : "w500";
    const key = new Request(new URL(`/api/movies/poster?path=${encodeURIComponent(path)}&size=${size}`, url.origin));
    const cached = await cache.match(key);
    if (cached) return cached;
    const upstream = await fetchRetry(`https://${TMDB_IMAGE_HOST}/t/p/${size}${path}`, { headers: { Accept: "image/avif,image/webp,image/*" }, cf: { cacheEverything: true, cacheTtl: 2592000 } });
    if (!upstream.ok || !upstream.headers.get("content-type")?.startsWith("image/")) return new Response("Poster unavailable", { status: 404 });
    const out = new Response(upstream.body, { headers: {
      "Content-Type": upstream.headers.get("content-type") || "image/jpeg",
      "Cache-Control": "public, max-age=2592000, immutable",
      "X-Content-Type-Options": "nosniff"
    }});
    ctx.waitUntil(cache.put(key, out.clone()));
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

// Approximate online counter via the Cache API (no KV/DO required).
// Clients heartbeat every ~20s with a random id; entries older than ~50s are pruned.
// Hard cap: max concurrent people (default 10_000). Existing sessions can still refresh;
// new ids are rejected with 503 when the room is full.
const PRESENCE_URL = "https://halo-internal/presence-v1";
const PRESENCE_TTL = 50_000;
const PRESENCE_MAX_DEFAULT = 10_000;

async function handlePresence(request, env, ctx) {
  const quiet = { "Cache-Control": "no-store", "Content-Type": "application/json" };
  const ip = clientIp(request);
  if (rateLimited("pres:" + ip, 90)) {
    return new Response(JSON.stringify({ error: "Too many requests." }), { status: 429, headers: { ...quiet, "Retry-After": "60" } });
  }
  const maxOnline = Math.max(1, parseInt(env.PRESENCE_MAX || String(PRESENCE_MAX_DEFAULT), 10) || PRESENCE_MAX_DEFAULT);
  const cache = caches.default;
  const key = new Request(PRESENCE_URL);
  const now = Date.now();
  let map = {};
  try {
    const hit = await cache.match(key);
    if (hit) map = await hit.json();
  } catch {}
  // Drop stale heartbeats
  for (const id of Object.keys(map)) {
    if (now - (map[id] || 0) > PRESENCE_TTL) delete map[id];
  }
  let full = false;
  if (request.method === "POST") {
    let id = "";
    try {
      const body = await request.json();
      id = String(body?.id || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40);
    } catch {}
    if (id.length < 8) {
      return new Response(JSON.stringify({ error: "Bad id.", max: maxOnline }), { status: 400, headers: quiet });
    }
    const known = Object.prototype.hasOwnProperty.call(map, id);
    const onlineNow = Object.keys(map).length;
    if (!known && onlineNow >= maxOnline) {
      full = true;
      const out = new Response(JSON.stringify({ online: onlineNow, max: maxOnline, full: true, ts: now }), {
        status: 503,
        headers: { ...quiet, "Retry-After": "30" },
      });
      return out;
    }
    map[id] = now;
  }
  const online = Object.keys(map).length;
  full = full || online >= maxOnline;
  const out = new Response(JSON.stringify({ online, max: maxOnline, full, ts: now }), { headers: quiet });
  // Always rewrite the cache entry so the next isolate sees the latest set.
  ctx.waitUntil(cache.put(key, new Response(JSON.stringify(map), {
    headers: { "Content-Type": "application/json", "Cache-Control": "max-age=60" },
  })));
  return out;
}


// HALO Chat websocket. Same-origin only, rate limited per IP. Without the CHAT binding the client falls back to its local room.
async function handleChat(request, env) {
  const url = new URL(request.url);
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return Response.json({ ok: !!env.CHAT }, { headers: { "Cache-Control": "no-store" } });
  if (!env.CHAT) return Response.json({ error: "Live chat is not enabled on this deployment." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  let originHost = "";
  try { originHost = new URL(request.headers.get("Origin") || "").host; } catch {}
  if (!originHost || !allowedHost(env, originHost, url.host)) return new Response("Forbidden origin", { status: 403 });
  if (rateLimited("chat:" + clientIp(request), 30)) return new Response("Too many requests", { status: 429, headers: { "Retry-After": "60" } });
  return env.CHAT.get(env.CHAT.idFromName("halo-global")).fetch(request);
}

// Chat uploads (POST) and downloads (GET). Same-origin only for uploads; the Durable Object does the real checking.
async function handleChatFile(request, env) {
  if (!env.CHAT) return Response.json({ error: "Live chat is not enabled on this deployment." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  const url = new URL(request.url);
  if (request.method === "POST") {
    let originHost = "";
    try { originHost = new URL(request.headers.get("Origin") || "").host; } catch {}
    if (!originHost || !allowedHost(env, originHost, url.host)) return new Response("Forbidden origin", { status: 403 });
    if (rateLimited("up:" + clientIp(request), 30)) return new Response("Too many requests", { status: 429, headers: { "Retry-After": "60" } });
  } else if (request.method !== "GET" || rateLimited("dl:" + clientIp(request), 600)) {
    return new Response("Not allowed", { status: request.method === "GET" ? 429 : 405 });
  }
  return env.CHAT.get(env.CHAT.idFromName("halo-global")).fetch(request);
}

async function handleWisp(request, env) {
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return new Response("Expected websocket", { status: 426 });
  }
  const url = new URL(request.url);
  const origin = request.headers.get("Origin");
  let originHost = "";
  try { originHost = origin ? new URL(origin).host : ""; } catch {} // "Origin: null" etc. is not a valid URL
  // Reject missing/null Origin and any host not on ALLOWED_HOSTS (plus the Worker itself).
  // This blocks drive-by WebSocket clients embedding the public /wisp/ endpoint.
  if (!originHost || !allowedHost(env, originHost, url.host)) {
    return new Response("Forbidden origin", { status: 403 });
  }
  const ip = clientIp(request);
  // Default 150/min is enough for normal browsing + warm-up + several tabs; public proxy abuse
  // (mass connect spam) hits this before the stream cap. Operators can raise via secret.
  const limit = parseInt(env.WISP_RATE_PER_MINUTE || "150", 10);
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
  // Your Wisp backend is down, slow or refusing us: fall back to the built-in Wisp instead of failing the tab.
  // 2 s is enough for a healthy origin; a dead one must not stall the first page.
  try {
    const res = await Promise.race([
      fetch(target.toString(), { headers, method: "GET" }),
      new Promise((r) => setTimeout(() => r(null), 2000)),
    ]);
    if (res && res.status === 101 && res.webSocket) return res;
  } catch {}
  return acceptWisp(env, request);
}

// HTTP fallback for Cloudflare-fronted sites (see src/fetch-proxy.js). Same origin and rate rules as /wisp/.
async function handleFetchProxy(request, env, ctx) {
  const url = new URL(request.url);
  let originHost = "";
  try { originHost = new URL(request.headers.get("Origin") || "").host; } catch {}
  if (!originHost || !allowedHost(env, originHost, url.host)) return new Response("Forbidden origin", { status: 403 });
  if (env.FETCH_PROXY_DISABLED === "1") return new Response("disabled", { status: 404 });
  const limit = parseInt(env.FETCH_PROXY_RATE_PER_MINUTE || "1500", 10);
  if (rateLimited("fp:" + clientIp(request), limit)) return new Response("Too many requests", { status: 429, headers: { "Retry-After": "60" } });
  return fetchProxy(request, { blockedHost, ownHost: url.hostname, cache: env.IMAGE_CACHE_DISABLED === "1" ? null : caches.default, waitUntil: (p) => ctx.waitUntil(p) });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // HALO's default browser engine: remote ProxyKit API, with the key kept in env.PROXYKIT_KEY.
    if (url.pathname === PROXYKIT_STATUS_PATH || url.pathname === PROXYKIT_RUNTIME_PATH || url.pathname.startsWith(PROXYKIT_PREFIX)) {
      return handleProxyKit(request, env, ctx, { rateLimited, clientIp });
    }
    if (url.pathname.startsWith("/api/movies/")) return handleMoviesApi(request, env, ctx);
    if (url.pathname.startsWith("/api/casino/")) return env.CASINO.get(env.CASINO.idFromName("halo-casino")).fetch(request);
    if (url.pathname === "/api/presence") return handlePresence(request, env, ctx);
    if (url.pathname === "/api/chat") return handleChat(request, env);
    if (url.pathname === "/api/chat/upload" || url.pathname.startsWith("/api/chat/file/")) return handleChatFile(request, env);
    if (url.pathname === "/api/ai/search") return aiSearch(request, ctx, { rateLimited, clientIp });
    if (url.pathname === "/api/games/art") return gameArt(request, ctx, { rateLimited, clientIp });
    if (url.pathname === "/api/chat/img") return proxyImage(request, ctx, { rateLimited, clientIp });
    if (url.pathname === "/api/chat/gifs") return searchGifs(request, env, ctx, { rateLimited, clientIp });
    if (url.pathname === "/fetch-proxy") return handleFetchProxy(request, env, ctx);
    if (url.pathname === "/wisp" || url.pathname.startsWith("/wisp/")) {
      return handleWisp(request, env);
    }
    if (url.pathname === "/healthz") {
      return new Response(JSON.stringify({ ok: true, proxy: "proxykit", proxyConfigured: Boolean(env.PROXYKIT_KEY && String(env.PROXYKIT_KEY).trim()), wisp: true, mode: env.WISP_ORIGIN ? "origin" : "builtin", isolate: { ...isolateStats, uptimeS: Math.round((Date.now() - isolateStats.startedAt) / 1000), note: "counters cover this Worker isolate only" } }), {
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      });
    }
    // A root-relative URL that escaped a proxied page (location.href = "/login", a dynamically built form, ...)
    // is sent to the matching proxied path on the same site instead of falling through to HALO's static assets.
    const escaped = escapedProxyRedirect(request);
    if (escaped) return escaped;
    const res = await env.ASSETS.fetch(request);
    const out = securityHeaders(res);
    // Scramjet service worker must be able to control the whole origin and never be stale.
    if (url.pathname === "/sw.js") {
      out.headers.set("Service-Worker-Allowed", "/");
      out.headers.set("Cache-Control", "no-cache");
    } else if (/^\/(scramjet|controller|libcurl)\//.test(url.pathname)) {
      // NOTE: wrangler.jsonc sets assets.run_worker_first, so this Worker handles every request and these
      // headers are what browsers actually receive. public/_headers still carries the same rules for any
      // static-only deployment.
      out.headers.set("Cache-Control", "public, max-age=600, stale-while-revalidate=2592000");
    } else if (url.pathname === "/wisp-servers.json") {
      out.headers.set("Cache-Control", "public, max-age=300, stale-while-revalidate=86400");
    }
    return out;
  },
};
