/* Holo Browser service worker - hands proxied requests to the Scramjet controller,
   with a small asset cache so repeat page loads skip the network for images/logos/fonts/CSS/JS. */
importScripts("/controller/controller.sw.js");

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

const CACHE = "holo-assets-v1";
const CACHEABLE = new Set(["image", "font", "style", "script"]);
const FRESH_MS = 6 * 60 * 60e3;    // serve straight from cache for 6 hours
const STALE_MS = 7 * 24 * 60 * 60e3; // then serve from cache while refreshing in the background, up to 7 days
const MAX_BYTES = 6 * 1024 * 1024; // don't cache anything bigger than this
const MAX_ENTRIES = 1500;

async function store(cache, req, res) {
  try {
    const cc = res.headers.get("cache-control") || "";
    const len = parseInt(res.headers.get("content-length") || "0", 10);
    if (res.status !== 200 || res.type === "opaque" || /no-store|private/i.test(cc) || len > MAX_BYTES) return;
    const h = new Headers(res.headers);
    h.set("x-holo-at", String(Date.now()));
    await cache.put(req.url, new Response(await res.clone().blob(), { status: 200, headers: h }));
    const keys = await cache.keys();
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) await cache.delete(k);
  } catch {}
}

async function route(e) {
  const req = e.request;
  if (req.method !== "GET" || !CACHEABLE.has(req.destination) || req.headers.has("range")) {
    return $scramjetController.route(e);
  }
  try {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req.url);
    if (hit) {
      const age = Date.now() - Number(hit.headers.get("x-holo-at") || 0);
      if (age < FRESH_MS) return hit;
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

addEventListener("fetch", (e) => {
  if ($scramjetController.shouldRoute(e)) e.respondWith(route(e));
});
