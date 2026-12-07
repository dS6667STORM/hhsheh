# Changes in this update (v8)

## Bugs fixed (found by testing the real code)

1. **Node Wisp server could not connect to any hostname on Node 22** (the version in `Deploy/wisp-node/Dockerfile`).
   The DNS lookup returned the wrong shape for Node 20+ and every connection failed with
   `ERR_INVALID_IP_ADDRESS`. Self-hosted backends would only have worked for raw IP addresses.
   Fixed in `Deploy/wisp-node/safe-net.mjs`.
2. **Node Wisp server let clients reach private addresses by IP.** Node skips the DNS lookup for IP
   literals, so `127.0.0.1`, `169.254.169.254` (cloud metadata), `10.x` etc. were reachable even though the
   README said they were blocked. Literals are now checked, and the block list covers every address spelling
   (expanded IPv6, IPv4-mapped IPv6).
3. **Static file caching never took effect.** Cloudflare serves matching files without running the Worker,
   so the `Cache-Control` code in `src/worker.js` never ran for the proxy bundles. They went out as
   `max-age=0, must-revalidate`. Now set in `public/_headers`.
4. **`wisp-servers.json` was downloaded twice on every start**: it was preloaded, then fetched with
   `cache: "no-store"`, which ignores the preload.

## Speed

- Wisp server selection from measured latency with memory, staged probing, and anti-flapping rules.
  Before: all ~31 listed servers opened at once on first load and again every hour, first answer won.
- Your own backend (`WISP_ORIGIN`) is now included in the race with a head start. Before, it was only
  used if no third-party server answered.
- Node Wisp server: 60 s DNS cache, shared in-flight lookups, `UV_THREADPOOL_SIZE=32`.
- Service worker: cache opened once, trimming no longer lists every entry on every store, size checked on
  the real body (not only `Content-Length`).
- `/healthz` fetched once instead of twice at startup.

## Safer caching

The service worker cache no longer stores responses marked `no-cache`, `max-age=0`, `private`,
`Vary: Cookie/Authorization`, or requests with an `Authorization` header, and honours a shorter origin
`max-age`. A hard reload skips the cache read.

## Needs your decision (not changed)

- **Security headers**: `src/worker.js` intends to send `nosniff`, `Referrer-Policy` and
  `Permissions-Policy`, but they never reached static files. A commented-out block is in `public/_headers`.
  Enabling `Permissions-Policy: camera=(), microphone=(), geolocation=()` would block camera, mic and
  location for every proxied site.
- **Third-party Wisp servers**: `wisp-servers.json` lists ~31 servers run by strangers, several on unrelated
  business domains. They see every hostname you visit (page content stays encrypted). Your own VPS
  (`Deploy/`) is both safer and usually faster; consider making it the default.
- **Bundle caching** uses `max-age=600, stale-while-revalidate=30d`, not the 30-day max-age the Worker
  code intended: the bundles aren't renamed per version, so a hard 30-day cache could leave users on a mix of
  old and new Scramjet files after a redeploy.

## Verify after deploying

```bash
curl -sI https://YOUR-SITE/scramjet/scramjet.wasm | grep -i cache-control   # expect max-age=600, stale-while-revalidate=2592000
npm test                                                                    # 36 tests, Node only
npm run bench -- run --base https://YOUR-SITE --paths /,/scramjet/scramjet.wasm --runs 20 --out after.json
```

Redeploy the Wisp VPS too: `cd Deploy && docker compose up -d --build`.
