/* HALO Browser service worker - hands proxied requests to the Scramjet controller,
   with a small asset cache so repeat page loads skip the network for images/logos/fonts/CSS/JS.
   What may be cached (and for how long) is decided in /js/cache-policy.js. */
importScripts("/controller/controller.sw.js", "/js/cache-policy.js");
const { neverCache, wantsFresh, isStorable, freshMs } = self.HaloCachePolicy;

const CACHE = "halo-assets-v2";
const CACHEABLE = new Set(["image", "font", "style", "script"]);
const FRESH_MS = 24 * 60 * 60e3;     // serve straight from cache for up to 24 hours (less if the origin says so)
const STALE_MS = 21 * 24 * 60 * 60e3; // then serve from cache while refreshing in the background, up to 21 days
const MAX_BYTES = 12 * 1024 * 1024;  // don't cache anything bigger than this
const MAX_ENTRIES = 3000;
const TRIM_EVERY = 40;               // listing every cache key on every store was O(entries); trim occasionally instead

let cachePromise;
const openCache = () => (cachePromise ||= caches.open(CACHE)); // open once, not per request
let stores = 0;

async function trim(cache) {
  try {
    const keys = await cache.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) await cache.delete(k);
  } catch {}
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(Promise.all([self.clients.claim(), openCache().then(trim)])));

async function store(cache, req, res) {
  try {
    if (!isStorable(req, res, MAX_BYTES)) return;
    const blob = await res.clone().blob();
    if (blob.size > MAX_BYTES) return; // content-length can be missing (chunked), so check the real size too
    const h = new Headers(res.headers);
    h.set("x-halo-at", String(Date.now()));
    h.set("x-halo-fresh", String(freshMs(res, FRESH_MS)));
    // The body we store is already decoded, so drop headers that describe the encoded form.
    h.delete("content-encoding"); h.delete("content-length"); h.delete("transfer-encoding");
    await cache.put(req.url, new Response(blob, { status: 200, headers: h }));
    if (++stores % TRIM_EVERY === 0) trim(cache);
  } catch {}
}

async function route(e) {
  const req = e.request;
  if (req.method !== "GET" || !CACHEABLE.has(req.destination) || neverCache(req)) {
    return $scramjetController.route(e);
  }
  try {
    const cache = await openCache();
    const hit = wantsFresh(req) ? null : await cache.match(req.url);
    if (hit) {
      const age = Date.now() - Number(hit.headers.get("x-halo-at") || 0);
      if (age < (Number(hit.headers.get("x-halo-fresh")) || FRESH_MS)) return hit;
      if (age < STALE_MS) {
        e.waitUntil($scramjetController.route(e).then((res) => store(cache, req, res)).catch(() => {}));
        return hit;
      }
    }
    const res = await $scramjetController.route(e);
    e.waitUntil(store(cache, req, res));
    return res;
  } catch {
    return $scramjetController.route(e);
  }
}

/* HALO's own files (start page, UI scripts, proxy engine, wasm, wallpapers) are served from cache first and refreshed
   in the background: the second and later visits start without waiting for the network, and still pick up
   a redeploy on the next load. Never cached: /api, /wisp, /healthz, /sw.js, videos (range requests). */
const SHELL = "halo-shell-v1";
const SHELL_RE = /^\/(?:$|js\/|css\/|scramjet\/|controller\/|libcurl\/|wallpapers\/[^/]+\.webp$|wisp-servers\.json$)/;
async function shell(e) {
  const req = e.request;
  const cache = await caches.open(SHELL);
  const hit = await cache.match(req.url);
  const net = fetch(req).then((res) => {
    if (res.ok && !res.redirected && res.type === "basic") cache.put(req.url, res.clone());
    return res;
  });
  if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
  return net;
}
addEventListener("fetch", (e) => {
  const req = e.request;
  const u = new URL(req.url);
  // Proxied traffic. Safari/Chrome stop idle service workers and the controller's list of open tabs lives only in
  // memory, so after a restart shouldRoute() is false for a request that IS proxied. Without the revive below that
  // request fell through to the site's own HTML (blank images/icons, empty YouTube feed).
  if (u.origin === location.origin && u.pathname.startsWith(SJ_PREFIX)) {
    e.respondWith($scramjetController.shouldRoute(e) ? route(e) : routeWhenReady(e));
    return;
  }
  if ($scramjetController.shouldRoute(e)) return void e.respondWith(route(e));
  if (req.method !== "GET" || req.headers.has("range")) return;
  if (u.origin === location.origin && SHELL_RE.test(u.pathname)) e.respondWith(shell(e));
});

const SJ_PREFIX = "/~/sj/";   // must equal config.prefix passed to the Controller in app.js
let reviving = null;
function reviveControllers() {
  if (reviving) return reviving;
  reviving = (async () => {
    for (const c of await self.clients.matchAll({ includeUncontrolled: true, type: "window" })) {
      try { c.postMessage({ $controller$swrevive: {} }); } catch {}
    }
  })().finally(() => setTimeout(() => { reviving = null; }, 500));
  return reviving;
}
async function routeWhenReady(e) {
  await reviveControllers();                       // ask every open HALO page to re-register its controller
  const until = Date.now() + 8000;
  while (!$scramjetController.shouldRoute(e) && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
  if ($scramjetController.shouldRoute(e)) return route(e);
  return new Response('<!doctype html><meta name="viewport" content="width=device-width"><body style="background:#0a0f0d;color:#ddd;font:16px system-ui;padding:2rem"><h2>Session expired</h2><p>This tab lost its connection to HALO. Reload HALO and open the site again.</p>',
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } });
}
// A ping from the page keeps the worker alive while a proxied tab is open.
self.addEventListener("message", () => {});
