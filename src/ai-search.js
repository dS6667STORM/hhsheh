// Web search for HALO AI so it can answer about current events and facts it could not know.
//   GET /api/ai/search?q=<query>  ->  { results: [{ title, url, snippet }] }
// Reads DuckDuckGo's HTML results page; answers are cached at the edge for 10 minutes.
const UA = "Mozilla/5.0 (compatible; HALO-AI-Search/1.0)";
const strip = (s) => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();
export function parseResults(html) {
  const out = [], parts = html.split(/(?=<a[^>]*class="result__a")/);
  for (const p of parts) {
    if (out.length >= 6) break;
    const a = p.match(/<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/); if (!a) continue;
    let url = a[1].replace(/&amp;/g, "&");
    const real = url.match(/[?&]uddg=([^&]+)/); if (real) url = decodeURIComponent(real[1]);
    if (url.startsWith("//")) url = "https:" + url;
    if (!/^https:\/\//.test(url) || /duckduckgo\.com\/y\.js/.test(url)) continue;
    const sn = p.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>/);
    out.push({ title: strip(a[2]).slice(0, 140), url, snippet: strip(sn ? sn[1] : "").slice(0, 320) });
  }
  return out;
}
export async function aiSearch(request, ctx, { rateLimited, clientIp }) {
  const url = new URL(request.url), q = (url.searchParams.get("q") || "").trim().slice(0, 200);
  const send = (o, s = 200, ttl = 0) => Response.json(o, { status: s, headers: { "Cache-Control": ttl ? `public, max-age=${ttl}` : "no-store", "X-Content-Type-Options": "nosniff" } });
  if (request.method !== "GET" || q.length < 2) return send({ results: [] }, 400);
  if (rateLimited(clientIp(request), 40)) return send({ results: [], error: "Too many searches" }, 429);
  const cache = caches.default, key = new Request(url.origin + "/api/ai/search?q=" + encodeURIComponent(q.toLowerCase()));
  const hit = await cache.match(key); if (hit) return hit;
  try {
    const r = await fetch("https://html.duckduckgo.com/html/?q=" + encodeURIComponent(q), { headers: { "User-Agent": UA, "Accept-Language": "en" }, signal: AbortSignal.timeout(6000) });
    const results = r.ok ? parseResults(await r.text()) : [];
    const res = send({ results }, 200, results.length ? 600 : 0);
    if (results.length) ctx.waitUntil(cache.put(key, res.clone()));
    return res;
  } catch { return send({ results: [] }); }
}
