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

Scramjet rewrites pages inside the visitor's browser, which Cloudflare serves fine. What a Worker **cannot** do is be the Wisp server that opens arbitrary outbound TCP connections, so `/wisp/` is forwarded to a small Wisp server you host (`Deploy/`, any ~$5 VPS). Until `WISP_ORIGIN` is set, the app loads and the engine starts, but pages will not load. The new-tab page's **Connection report** says whether the backend is configured.

## Setup

```bash
npm install
npm run build     # copies Scramjet / controller / libcurl into public/ and checks files
```

1. **Wisp backend** (VPS): `cd Deploy && WISP_SHARED_SECRET=<long random> docker compose up -d`, then run Caddy with `Deploy/Caddyfile` for TLS (edit the hostname).
2. **Secrets** (never committed). In the Cloudflare dashboard (Worker → Settings → Variables and Secrets) or with Wrangler:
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
| `scripts/` | `copy-assets.mjs` (copies bundles), `check.mjs` (verifies them) |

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
