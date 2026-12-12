// GIFs for HALO Chat, served through this Worker so they load even where giphy.com is blocked.
//   /api/chat/img?u=<url>  image proxy, restricted to a short allowlist of GIF/image hosts (never an open proxy)
//   /api/chat/gifs?q=      search / trending via GIPHY_API_KEY only (free Giphy sources)
import { safeMediaUrl, GIPHY_API_HOST } from "../public/js/allowlists.js";

const MAX_BYTES = 8 * 1024 * 1024;
const IMG_TYPES = /^image\/(gif|png|jpe?g|webp|avif)\b/i;
const json = (o, status = 200, extra = {}) => Response.json(o, { status, headers: { "Cache-Control": "no-store", ...extra } });

export async function proxyImage(request, ctx, { rateLimited, clientIp }) {
  const url = new URL(request.url);
  const target = safeMediaUrl(url.searchParams.get("u") || "");
  if (!target) return new Response("Unsupported image address", { status: 400, headers: { "Cache-Control": "no-store" } });
  const cache = caches.default;
  const key = new Request(`${url.origin}/api/chat/img?u=${encodeURIComponent(target.href)}`);
  const hit = await cache.match(key);
  if (hit) return hit;
  if (rateLimited("gifimg:" + clientIp(request), 400)) return new Response("Too many requests", { status: 429, headers: { "Retry-After": "60" } });
  let up;
  try { up = await fetch(target.href, { redirect: "manual", headers: { Accept: "image/*", "User-Agent": "Mozilla/5.0 (HALO Chat)" }, cf: { cacheEverything: true, cacheTtl: 86400 } }); }
  catch { return new Response("Image unavailable", { status: 502, headers: { "Cache-Control": "no-store" } }); }
  const type = up.headers.get("content-type") || "";
  if (!up.ok || !IMG_TYPES.test(type)) return new Response("Not an image", { status: 404, headers: { "Cache-Control": "no-store" } });
  if (Number(up.headers.get("content-length") || 0) > MAX_BYTES) return new Response("Image too large", { status: 413 });
  let seen = 0;
  const cap = new TransformStream({ transform(chunk, c) { seen += chunk.byteLength; if (seen > MAX_BYTES) c.error(new Error("too large")); else c.enqueue(chunk); } });
  const out = new Response(up.body.pipeThrough(cap), { headers: {
    "Content-Type": type.split(";")[0], "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
    "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'", "Cross-Origin-Resource-Policy": "same-origin",
  } });
  ctx.waitUntil(cache.put(key, out.clone()));
  return out;
}

export async function searchGifs(request, env, ctx, { rateLimited, clientIp }) {
  const url = new URL(request.url);
  // Giphy free API only
  if (!env.GIPHY_API_KEY) return json({ error: "gif-not-configured" }, 503);
  if (rateLimited("gifq:" + clientIp(request), 60)) return json({ error: "Too many requests." }, 429, { "Retry-After": "60" });
  const q = (url.searchParams.get("q") || "").replace(/\s+/g, " ").trim().slice(0, 60);
  const cache = caches.default, key = new Request(`${url.origin}/api/chat/gifs?q=${encodeURIComponent(q.toLowerCase())}`);
  const hit = await cache.match(key);
  if (hit) return hit;
  let results = [];
  try {
    const u = new URL(`https://${GIPHY_API_HOST}/v1/gifs/${q ? "search" : "trending"}`);
    u.searchParams.set("api_key", env.GIPHY_API_KEY);
    u.searchParams.set("limit", "24");
    u.searchParams.set("rating", "pg");
    u.searchParams.set("lang", "en");
    if (q) u.searchParams.set("q", q);
    const d = await (await fetch(u)).json();
    results = (d.data || []).map((g) => ({
      id: String(g.id),
      url: g.images?.fixed_height?.url,
      preview: g.images?.fixed_width_small?.url || g.images?.fixed_width?.url,
      title: String(g.title || "").slice(0, 80)
    }));
  } catch { return json({ error: "GIF search failed." }, 502); }
  results = results.filter((r) => r.id && safeMediaUrl(r.url || "") && safeMediaUrl(r.preview || "")).slice(0, 24);
  const out = Response.json({ results, source: "GIPHY" }, { headers: { "Cache-Control": "public, max-age=300" } });
  ctx.waitUntil(cache.put(key, out.clone()));
  return out;
}
