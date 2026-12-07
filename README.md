# Holo Browser

A Scramjet-powered web proxy with a dark browser UI, served from Cloudflare Workers.

## How it works

```
Browser ──HTTPS──▶ Cloudflare Worker
  │                  ├─ static UI + Scramjet files (Workers Static Assets)
  │                  └─ /wisp/  → origin check + rate limit → WISP_ORIGIN
  │
  ├─ Service worker (public/sw.js) + Scramjet controller run IN THE BROWSER
  └─ libcurl transport ──WebSocket (Wisp)──▶ Worker ──▶ your Wisp server ──▶ target site
```

Scramjet rewrites pages inside the visitor's browser, which Cloudflare serves fine. `/wisp/` has three possible backends, checked in this order:

1. **Listed / custom server (default: Auto)** – pick one from `public/wisp-servers.json` (edit that file to change the list), choose *Auto* (first to answer), or enter your own `wss://` address in Customize → *Wisp server*. Per browser; bypasses the Worker. *Test listed servers* shows which are alive.
2. **External server** – `WISP_ORIGIN` secret set: the Worker forwards `/wisp/` to a Wisp server you host (`Deploy/`, any ~$5 VPS). Best compatibility.
3. **Built-in (fallback)** – no secret set: `src/wisp.js` runs a Wisp v1 server inside the Worker using `cloudflare:sockets`. Works with zero extra hosting, but Cloudflare's limits apply: TCP only (no UDP), and Workers generally can't reach sites that are themselves behind Cloudflare. Per-session stream cap and port allow-list are set by `WISP_MAX_STREAMS` (default 100) and `WISP_ALLOWED_PORTS` (default `80,443,8080,8443`).

The new-tab page's **Connection report** shows which backend is active.

## Setup

```bash
npm install
npm run build     # copies Scramjet / controller / libcurl into public/ and checks files
```

1. **Wisp backend** (optional, recommended for full site coverage; VPS): `cd Deploy && WISP_SHARED_SECRET=<long random> docker compose up -d` (builds the fast Node Wisp server in `Deploy/wisp-node/`; local test: 20 MB relayed in ~75 ms), then run Caddy with `Deploy/Caddyfile` for TLS (edit the hostname).
2. **Secrets** (only needed for an external Wisp server; never committed). In the Cloudflare dashboard (Worker → Settings → Variables and Secrets) or with Wrangler:
   ```bash
   npx wrangler secret put WISP_ORIGIN         # wss://wisp-origin.example.com/
   npx wrangler secret put WISP_SHARED_SECRET  # same value as the VPS
   ```
3. **Deploy**: Cloudflare runs `npm run build` then `npx wrangler deploy`. The site appears at `https://halo-browser.<your-subdomain>.workers.dev`. To use your own domain, add a `routes` entry in `wrangler.jsonc` (see the comment there).

The Worker name in `wrangler.jsonc` (`halo-browser`) must match the Worker's name in Cloudflare.

Local dev: copy `.dev.vars.example` to `.dev.vars`, run a Wisp server locally, then `npm run dev`.

## Layout

| Path | Contents |
| --- | --- |
| `public/` | UI (`index.html`, `css/`, `js/app.js`) and `sw.js` |
| `public/scramjet`, `public/controller`, `public/libcurl` | **Generated** by `scripts/copy-assets.mjs` from `node_modules` |
| `src/worker.js` | Worker: serves assets, gates and forwards `/wisp/` |
| `public/_headers` | Cache headers for static files (the Worker does not run for these; see Performance) |
| `public/js/wisp-picker.js` | Chooses the Wisp server from measured latency, with memory and anti-flapping rules |
| `public/js/cache-policy.js` | What the service worker's asset cache may store |
| `Deploy/wisp-node/safe-net.mjs` | Private-address blocking and cached DNS for the Node Wisp server |
| `test/` | `npm test` (Node only, no install needed) |
| `scripts/` | `copy-assets.mjs` (copies bundles), `check.mjs` (verifies them), `bench.mjs` (before/after benchmark) |

## Performance

Proxied traffic never passes through the Worker: Scramjet and libcurl run in the browser and TLS is
end to end to the target site, so there is nothing at Cloudflare's edge to cache for proxied pages.
Speed comes from (1) which Wisp server you use, (2) startup time, (3) the caches below.

- **Static file caching** lives in `public/_headers`. With Cloudflare's default asset-first routing a
  matching file is served without running `src/worker.js`, so header code in the Worker never reached it.
  Check after deploying: `curl -sI https://YOUR-SITE/scramjet/scramjet.wasm | grep -i cache-control`.
- **Wisp server choice** (`wisp-picker.js`): measured time to the server's first Wisp packet, remembered
  per server. Servers are probed in small waves instead of all at once, your own backend (`WISP_ORIGIN`)
  gets a head start, and the stored winner only changes when another server is at least 25% and 30 ms
  faster or the current one keeps failing. It cannot measure throughput or time-to-first-byte of real sites.
- **Node Wisp server**: hostname lookups are cached for 60 s and shared between parallel connections, and
  the libuv thread pool is raised so a page opening many connections doesn't queue on DNS.
- **Service worker cache**: respects `no-cache`, `max-age=0`, `Vary: Cookie/Authorization` and
  `Authorization` requests, and trims occasionally instead of listing every entry on each store.

Measure your own deployment before and after any change:

```bash
npm run bench -- run --base https://YOUR-SITE --paths /,/scramjet/scramjet.wasm --runs 20 --out before.json
npm run bench -- compare before.json after.json
```

## Security controls

- `/wisp/` only accepts websocket upgrades from the Worker's own hostname (plus any in `ALLOWED_HOSTS`).
- Per-IP rate limit in the Worker, plus an optional Cloudflare Rate Limiting binding.
- Shared-secret header between Worker and Wisp origin.
- Private/loopback blocking is enforced by the Wisp server defaults.
- Client-side URL validation (http/https only).
- This is still a public proxy: consider Cloudflare Access or Turnstile in front of it if you don't want open use.

## Known caveats

- Scramjet is alpha; its packages, API and `dist/` layout change. Dependencies use `latest`, so the first successful build is the version that works. If a later build breaks, compare `node_modules/@mercuryworkshop/*/dist` with the file list in `scripts/check.mjs`.
- Complex sites (logins, DRM video, heavy anti-bot) may not work.
