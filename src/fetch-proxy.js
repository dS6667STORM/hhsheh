// HTTP fallback for sites the Worker's raw-TCP Wisp cannot reach (Cloudflare-fronted sites and CDNs).
// Workers may not open TCP to Cloudflare IPs, but fetch() to them is supported, so the browser sends
// just those requests here. HTTPS only, GET/POST-style requests, no WebSocket (those stay on Wisp).
//
// Wire format (all request metadata in headers so the body is the raw upstream body):
//   POST /fetch-proxy   x-halo-url, x-halo-method, x-halo-headers (JSON [[k,v],...])
//   200 reply           x-halo-status, x-halo-status-text, x-halo-resp-headers (JSON), body = upstream body
// The reply is always 200 so 204/304/redirect semantics survive; redirects are returned, never followed.

const MAX_BODY = 8 * 1024 * 1024;
const MAX_HEADER_JSON = 32 * 1024;
const TIMEOUT_MS = 25_000;
const METHODS = new Set(["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]);
// Never forwarded upstream: they identify the Worker/visitor or would let a page forge routing.
const DROP_REQ = /^(host|connection|content-length|transfer-encoding|upgrade|te|trailer|keep-alive|proxy-.*|cf-.*|x-forwarded-.*|x-real-ip|x-halo-.*|cookie2|sec-websocket-.*)$/i;
const DROP_RESP = /^(connection|keep-alive|transfer-encoding|content-length|content-encoding|upgrade|proxy-.*|cf-.*|alt-svc|strict-transport-security)$/i;

// Shared image cache (Cache API, per Cloudflare data centre). It saves upstream fetches and latency for logos and
// thumbnails that many visitors load; a hit still reaches the Worker, so it does not lower the Worker request count
// (the browser-side image cache in hybrid-transport.js does that). Only anonymous, public, small images are stored.
const IMG_CACHE_MAX = 2 * 1024 * 1024;
const IMG_CACHE_DEFAULT_S = 6 * 3600, IMG_CACHE_CAP_S = 24 * 3600;
const NO_SHARE = /(^|,)\s*(no-store|no-cache|private)\b/i;
const imgKey = (url, accept) => new Request(`https://halo-internal/img-v1/${/avif/i.test(accept) ? "a" : /webp/i.test(accept) ? "w" : "o"}/${encodeURIComponent(url)}`);
function ttl(cc) {
  const m = /(?:s-maxage|max-age)=(\d+)/i.exec(cc || "");
  return Math.min(IMG_CACHE_CAP_S, m ? Number(m[1]) : IMG_CACHE_DEFAULT_S);
}

const bad = (status, msg) => new Response(msg, { status, headers: { "cache-control": "no-store", "content-type": "text/plain" } });

export async function fetchProxy(request, { fetchImpl = fetch, blockedHost, ownHost, allowedPorts = [443], cache = null, waitUntil = () => {} }) {
  if (request.method !== "POST") return bad(405, "POST only");
  let url;
  try { url = new URL(request.headers.get("x-halo-url") || ""); } catch { return bad(400, "bad url"); }
  if (url.protocol !== "https:") return bad(400, "https only");
  if (url.username || url.password) return bad(400, "credentials in url");
  if (!allowedPorts.includes(Number(url.port || 443))) return bad(403, "port not allowed");
  if (blockedHost(url.hostname) || url.hostname.toLowerCase() === String(ownHost).toLowerCase()) return bad(403, "destination blocked");

  const method = (request.headers.get("x-halo-method") || "GET").toUpperCase();
  if (!METHODS.has(method)) return bad(400, "bad method");
  const hjson = request.headers.get("x-halo-headers") || "[]";
  if (hjson.length > MAX_HEADER_JSON) return bad(431, "headers too large");
  let pairs;
  try { pairs = JSON.parse(hjson); } catch { return bad(400, "bad headers"); }
  if (!Array.isArray(pairs) || pairs.length > 200) return bad(400, "bad headers");
  const headers = new Headers();
  for (const p of pairs) {
    if (!Array.isArray(p) || typeof p[0] !== "string" || typeof p[1] !== "string") return bad(400, "bad headers");
    if (DROP_REQ.test(p[0])) continue;
    try { headers.append(p[0], p[1]); } catch { /* invalid header name/value: skip it */ }
  }
  // Anonymous GETs only: anything carrying the visitor's cookies, credentials or a byte range is never shared.
  const shareable = !!cache && method === "GET" && !headers.has("cookie") && !headers.has("authorization") && !headers.has("range") &&
    !headers.has("if-none-match") && !headers.has("if-modified-since");
  const key = shareable ? imgKey(url.toString(), headers.get("accept") || "") : null;
  if (key) {
    let hit = null; try { hit = await cache.match(key); } catch { /* cache unavailable: carry on without it */ }
    if (hit) { const h = new Headers(hit.headers); h.set("x-halo-cache", "hit"); return new Response(hit.body, { status: 200, headers: h }); }
  }
  headers.set("accept-encoding", "identity"); // the browser expects bytes it can decode as sent

  const len = Number(request.headers.get("content-length") || 0);
  if (len > MAX_BODY) return bad(413, "body too large");
  const hasBody = !["GET", "HEAD"].includes(method);

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  let up;
  try {
    up = await fetchImpl(url.toString(), { method, headers, body: hasBody ? request.body : undefined, redirect: "manual", signal: ctl.signal });
  } catch (e) {
    clearTimeout(timer);
    return bad(ctl.signal.aborted ? 504 : 502, ctl.signal.aborted ? "upstream timed out" : "upstream unreachable");
  }
  clearTimeout(timer);

  const out = [];
  up.headers.forEach((v, k) => { if (!DROP_RESP.test(k) && k.toLowerCase() !== "set-cookie") out.push([k, v]); });
  for (const c of up.headers.getSetCookie?.() || []) out.push(["set-cookie", c]);
  const h = new Headers({
    "x-halo-status": String(up.status), "x-halo-status-text": up.statusText || "",
    "x-halo-resp-headers": JSON.stringify(out), "cache-control": "no-store",
    "access-control-expose-headers": "x-halo-status",
  });
  const nullBody = up.status === 204 || up.status === 205 || up.status === 304 || method === "HEAD";
  const type = up.headers.get("content-type") || "", upLen = Number(up.headers.get("content-length") || 0);
  const store = key && up.status === 200 && up.body && /^image\//i.test(type) && !/^image\/svg/i.test(type) && upLen > 0 && upLen <= IMG_CACHE_MAX &&
    !NO_SHARE.test(up.headers.get("cache-control") || "") && !up.headers.has("set-cookie") && !/\bcookie\b/i.test(up.headers.get("vary") || "");
  if (store) {
    const [toBrowser, toCache] = up.body.tee();
    const sh = new Headers(h); sh.set("cache-control", `public, max-age=${ttl(up.headers.get("cache-control"))}`);
    waitUntil(cache.put(key, new Response(toCache, { status: 200, headers: sh })).catch(() => {}));
    h.set("x-halo-cache", "miss");
    return new Response(toBrowser, { status: 200, headers: h });
  }
  return new Response(nullBody ? null : up.body, { status: 200, headers: h });
}
