// HALO hybrid transport: Wisp (libcurl) first, HTTP fetch fallback for hosts Wisp cannot reach.
// Cloudflare Workers cannot open raw TCP to Cloudflare-fronted sites, but can fetch() them, so when a
// Wisp request fails at the network level, the same request is retried once through /fetch-proxy.
// Hosts that failed are sent straight to the fallback for 10 minutes (no repeated slow failures).
// WebSockets always stay on Wisp. Same interface as LibcurlClient, so Scramjet needs no changes.
(function () {
  const HOLD_MS = 10 * 60 * 1000;
  const IMG_TTL_MS = 30 * 60 * 1000, IMG_MAX_BYTES = 1024 * 1024, IMG_CACHE_BYTES = 16 * 1024 * 1024;
  const IMG_EXT = /\.(png|jpe?g|gif|webp|avif|svg|ico|bmp)$/i;
  const headerOf = (headers, name) => { for (const [k, v] of headers) if (k.toLowerCase() === name) return String(v); return ""; };
  // An image request: GET for an image file, or one the page asked for as an image.
  const isImage = (remote, method, headers) =>
    method === "GET" && (IMG_EXT.test(remote.pathname) || headerOf(headers, "sec-fetch-dest") === "image" ||
      (/^image\//i.test(headerOf(headers, "accept")) && !/text\/html/i.test(headerOf(headers, "accept"))));
  const replayable = (b) => b == null || typeof b === "string" || b instanceof ArrayBuffer || ArrayBuffer.isView(b) || (typeof Blob !== "undefined" && b instanceof Blob);

  class HybridClient {
    constructor(opts, Inner = window.LibcurlTransport.LibcurlClient, fetchImpl = (...a) => fetch(...a)) {
      this.inner = new Inner(opts);
      // Images go through the Worker's HTTP path first (reaches Cloudflare-fronted CDNs, so logos load without
      // waiting for a failed Wisp attempt). Each one is a Worker request (free plan: 100,000/day), so a per-tab
      // budget caps it; past the budget, or if the Worker refuses, images use Wisp like everything else.
      let off = false; try { off = localStorage.getItem("halo:imagesFirst") === "0"; } catch { /* storage blocked */ }
      this.imagesFirst = opts?.imagesFirst ?? !off;
      this.imageBudget = opts?.imageBudget ?? 1000;
      this._fetch = fetchImpl;
      this.slow = new Map();               // host -> expiry (ms); hosts that need the HTTP fallback
      this.stats = { wisp: 0, images: 0, imageFallbackToWisp: 0, fallback: 0, fallbackFailed: 0, imageCacheHits: 0, lastError: "" };
      this.active = 0;                     // requests waiting for their response headers
      this.recent = [];                    // newest first: { t, host, route, status, ms, err? } for the diagnostics panel
      this.imageCache = new Map();         // url -> { at, status, statusText, headers, buf, size } (LRU, this tab only)
      this.imageCacheBytes = 0;
    }
    // Snapshot for the Connection report. Plain data, safe to copy and paste into a bug report.
    diagnostics() {
      return { ...this.stats, active: this.active, imagesFirst: this.imagesFirst, imageBudgetLeft: this.imageBudget,
        holdHosts: [...this.slow].filter(([, u]) => u > Date.now()).map(([h]) => h), recent: this.recent.slice(0, 12) };
    }
    _log(remote, route, status, ms, err) {
      this.recent.unshift({ t: Date.now(), host: remote.hostname, route, status, ms, ...(err ? { err: String(err?.message || err).slice(0, 100) } : {}) });
      if (this.recent.length > 30) this.recent.length = 30;
    }
    get wisp() { return this.inner.wisp; }
    set wisp(v) { this.inner.wisp = v; }
    get ready() { return this.inner.ready; }
    init() { return this.inner.init(); }
    meta() { return this.inner.meta?.(); }
    connect(...a) { return this.inner.connect(...a); }

    // Public entry point: counts in-flight requests and records which route each one took
    // ("wisp", "fallback" for the Worker HTTP path, "image" for the images-first path, "cache" for a local image hit).
    async request(remote, method, body, headers, signal) {
      const t0 = Date.now(), ctx = { route: "wisp" };
      this.active++;
      try {
        const r = await this._request(remote, method, body, headers, signal, ctx);
        this._log(remote, ctx.route, r.status, Date.now() - t0);
        return r;
      } catch (e) {
        if (!(signal?.aborted || e?.name === "AbortError")) this._log(remote, ctx.route, "error", Date.now() - t0, e);
        throw e;
      } finally { this.active--; }
    }

    async _request(remote, method, body, headers, signal, ctx) {
      const host = remote.hostname;
      if (this.imagesFirst && this.imageBudget > 0 && remote.protocol === "https:" && isImage(remote, method, headers)) {
        const cached = this._cachedImage(remote, headers);
        if (cached) { ctx.route = "cache"; this.stats.imageCacheHits++; return cached; }   // no Worker request at all
        this.imageBudget--;
        try {
          ctx.route = "image";
          const r = await this._viaFetch(remote, method, body, headers, signal);
          this.stats.images++;
          return this._rememberImage(remote, headers, r);
        } catch (e) {
          if (signal?.aborted || e?.name === "AbortError") throw e;
          this.stats.imageFallbackToWisp++; // Worker refused or failed: use Wisp for this one
          ctx.route = "wisp";
        }
      }
      const until = this.slow.get(host);
      if (until && until > Date.now() && remote.protocol === "https:" && replayable(body)) {
        try { ctx.route = "fallback"; return await this._viaFetch(remote, method, body, headers, signal); } catch { ctx.route = "wisp"; /* fall through to Wisp */ }
      }
      try {
        const r = await this.inner.request(remote, method, body, headers, signal);
        this.stats.wisp++;
        return r;
      } catch (err) {
        if (signal?.aborted || err?.name === "AbortError") throw err;
        if (remote.protocol !== "https:" || !replayable(body)) throw err;
        try {
          ctx.route = "fallback";
          const r = await this._viaFetch(remote, method, body, headers, signal);
          this.slow.set(host, Date.now() + HOLD_MS);
          return r;
        } catch (e2) {
          this.stats.fallbackFailed++;
          this.stats.lastError = String(e2?.message || e2).slice(0, 120);
          throw err; // report the original Wisp error, it is the more useful one
        }
      }
    }

    // A repeated image (logos, sprites, thumbnails reused across pages) is served from memory, so it costs no Worker
    // request. Only small, public, successful responses are kept; Range, no-store and private responses never are.
    _imageKey(remote, headers) {
      return headerOf(headers, "range") ? "" : remote.href + "|" + (/avif/i.test(headerOf(headers, "accept")) ? "a" : /webp/i.test(headerOf(headers, "accept")) ? "w" : "o");
    }
    _cachedImage(remote, headers) {
      const k = this._imageKey(remote, headers), e = k && this.imageCache.get(k);
      if (!e) return null;
      if (Date.now() - e.at > IMG_TTL_MS) { this.imageCache.delete(k); this.imageCacheBytes -= e.size; return null; }
      this.imageCache.delete(k); this.imageCache.set(k, e);   // most recently used goes last
      return { body: new Response(e.buf).body, status: e.status, statusText: e.statusText, headers: e.headers.map((h) => [...h]) };
    }
    // The Worker strips content-length, so size is measured while reading. The page gets its half of a tee right
    // away; the other half is read in the background and kept only if it stays under the size cap.
    _rememberImage(remote, headers, r) {
      const k = this._imageKey(remote, headers);
      const get = (n) => { for (const [h, v] of r.headers) if (h.toLowerCase() === n) return String(v); return ""; };
      if (!k || r.status !== 200 || !/^image\//i.test(get("content-type")) || /no-store|private/i.test(get("cache-control")) ||
          get("set-cookie") || !r.body || typeof r.body.tee !== "function") return r;
      const [page, copy] = r.body.tee();
      (async () => {
        const reader = copy.getReader(), parts = []; let size = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > IMG_MAX_BYTES) { reader.cancel().catch(() => {}); return; }
          parts.push(value);
        }
        const buf = new Uint8Array(size); let o = 0;
        for (const p of parts) { buf.set(p, o); o += p.byteLength; }
        this.imageCache.set(k, { at: Date.now(), status: r.status, statusText: r.statusText, headers: r.headers, buf, size });
        this.imageCacheBytes += size;
        for (const [old, e] of this.imageCache) {
          if (this.imageCacheBytes <= IMG_CACHE_BYTES && this.imageCache.size <= 300) break;
          this.imageCache.delete(old); this.imageCacheBytes -= e.size;
        }
      })().catch(() => {});
      return { ...r, body: page };
    }

    async _viaFetch(remote, method, body, headers, signal) {
      const res = await this._fetch("/fetch-proxy", {
        method: "POST",
        headers: { "x-halo-url": remote.href, "x-halo-method": method, "x-halo-headers": JSON.stringify([...headers]) },
        body: method === "GET" || method === "HEAD" ? undefined : body,
        credentials: "omit", signal,
      });
      const status = res.headers.get("x-halo-status");
      if (!status) throw new Error("fallback refused: HTTP " + res.status);
      this.stats.fallback++;
      return {
        body: res.body, status: Number(status), statusText: res.headers.get("x-halo-status-text") || "",
        headers: JSON.parse(res.headers.get("x-halo-resp-headers") || "[]"),
      };
    }
  }
  window.HaloHybridTransport = { HybridClient };
})();
