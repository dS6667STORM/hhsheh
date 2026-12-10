importScripts("/controller/controller.sw.js", "/js/cache-policy.js");
const { neverCache, wantsFresh, isStorable, freshMs } = self.HaloCachePolicy;

const CACHE = "halo-assets-v2";
const CACHEABLE = new Set(["image", "font", "style", "script"]);
const FRESH_MS = 24 * 60 * 60e3;
const STALE_MS = 21 * 24 * 60 * 60e3;
const MAX_BYTES = 16 * 1024 * 1024;
const MAX_ENTRIES = 4000;
const TRIM_EVERY = 40;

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

addEventListener("fetch", (e) => {
  if ($scramjetController.shouldRoute(e)) e.respondWith(route(e));
});
