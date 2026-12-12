// Finds a cover image for a game that has none in the catalogue.
//   GET /api/games/art?u=<game page url>  ->  { image: "https://..." }  (image is "" when nothing was found)
// It reads the game page's social image / icon tags, then tries a few common icon file names beside the game.
// Results are cached at the edge (30 days when found, 1 day when not), so each game is looked up once for everyone.
import { blockedHost } from "./net-guard.js";

const UA = "Mozilla/5.0 (compatible; HALO-GameArt/1.0)";
const json = (o, ttl) => Response.json(o, { headers: { "Cache-Control": `public, max-age=${ttl}`, "X-Content-Type-Options": "nosniff" } });
const okUrl = (s) => { try { const u = new URL(s); return u.protocol === "https:" && !blockedHost(u.hostname) ? u : null; } catch { return null; } };

// Meta/link tags in the order we trust them: big social images first, small icons last.
export function pickImage(html, base) {
  const tags = html.match(/<(meta|link)\b[^>]*>/gi) || [];
  const attr = (t, n) => (t.match(new RegExp(`\\b${n}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i")) || []).slice(2).find(Boolean) || "";
  const found = { og: "", tw: "", apple: "", icon: "" };
  for (const t of tags) {
    const key = (attr(t, "property") || attr(t, "name") || attr(t, "rel")).toLowerCase(), val = attr(t, "content") || attr(t, "href");
    if (!val) continue;
    if (key === "og:image" || key === "og:image:secure_url") found.og ||= val;
    else if (key === "twitter:image" || key === "twitter:image:src") found.tw ||= val;
    else if (/apple-touch-icon/.test(key)) found.apple ||= val;
    else if (/^(shortcut )?icon$/.test(key)) found.icon ||= val;
  }
  for (const v of [found.og, found.tw, found.apple, found.icon]) {
    if (!v) continue;
    try { const u = new URL(v.replace(/&amp;/g, "&"), base); if (u.protocol === "https:" && !blockedHost(u.hostname)) return u.href; } catch {}
  }
  return "";
}

// Follows redirects by hand so every hop is checked with the same block list as the first address
// (a public page must not be able to bounce this lookup to an internal host).
export async function guardedFetch(url, init, hops = 3, doFetch = fetch) {
  let cur = okUrl(url);
  for (let i = 0; i <= hops && cur; i++) {
    const r = await doFetch(cur.href, { ...init, redirect: "manual" });
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) {
      try { cur = okUrl(new URL(r.headers.get("location"), cur).href); } catch { return null; }
      continue;
    }
    try { r.finalUrl = cur.href; } catch {}
    return r;
  }
  return null;
}

async function isImage(url) {
  try {
    const r = await guardedFetch(url, { method: "HEAD", headers: { "User-Agent": UA }, cf: { cacheTtl: 86400 } });
    if (!r) return false;
    return r.ok && /^image\//i.test(r.headers.get("content-type") || "");
  } catch { return false; }
}

export async function gameArt(request, ctx, { rateLimited, clientIp }) {
  const url = new URL(request.url);
  const page = okUrl(url.searchParams.get("u") || "");
  if (!page) return Response.json({ error: "Unsupported address." }, { status: 400 });
  const cache = caches.default, key = new Request(`${url.origin}/api/games/art?u=${encodeURIComponent(page.href)}`);
  const hit = await cache.match(key);
  if (hit) return hit;
  if (rateLimited("gameart:" + clientIp(request), 240)) return Response.json({ error: "Too many requests." }, { status: 429, headers: { "Retry-After": "60" } });

  let image = "";
  try {
    const r = await guardedFetch(page.href, { headers: { "User-Agent": UA, Accept: "text/html" }, cf: { cacheTtl: 86400 } });
    if (r && r.ok && /html/i.test(r.headers.get("content-type") || "")) {
      const reader = r.body.getReader(); let html = "", seen = 0; const dec = new TextDecoder();
      while (seen < 250000) { const { value, done } = await reader.read(); if (done) break; seen += value.byteLength; html += dec.decode(value, { stream: true }); if (/<\/head>/i.test(html)) break; }
      reader.cancel().catch(() => {});
      image = pickImage(html, r.finalUrl || page.href);
    }
  } catch {}
  if (!image) {                       // common icon names next to the game (works for many GitHub-hosted HTML games)
    const dir = new URL(".", page.href).href;
    for (const n of ["thumbnail.png", "thumb.png", "icon.png", "logo.png", "cover.png", "favicon.png", "favicon.ico"]) {
      if (await isImage(dir + n)) { image = dir + n; break; }
    }
  }
  const res = json({ image }, image ? 2592000 : 86400);
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}
