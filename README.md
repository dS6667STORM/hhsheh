# HALO BROWSER

A Scramjet-powered web proxy with a black / neon-lime browser UI, served from Cloudflare Workers on your own domain.

## Architecture (and the one limitation)

```
Browser ──HTTPS──▶ Cloudflare Worker (your domain)
  │                  ├─ static UI + Scramjet runtime (Workers Static Assets)
  │                  └─ /wisp/  → origin check + rate limit → WISP_ORIGIN
  │
  ├─ Service worker (public/sw.js) + Scramjet rewrite engine run IN THE BROWSER
  └─ Epoxy transport ──WebSocket (Wisp)──▶ Worker ──▶ your Wisp server ──▶ target site
```

Scramjet's rewriting runs client-side in a service worker, which Cloudflare serves fine. What Workers **cannot** do is act as the Wisp server that opens arbitrary outbound TCP connections for the proxy (Workers restrict outbound sockets, and I could not verify a maintained Workers-native Wisp server). So the Worker forwards `/wisp/` to a small Wisp server you host (`deploy/`, any ~$5 VPS). The frontend and domain stay on Cloudflare; only the Wisp backend is elsewhere.

## Setup

```bash
npm install
npm run build              # copies Scramjet/bare-mux/epoxy into public/ and checks files
```

1. **Wisp backend** (VPS): `cd deploy && WISP_SHARED_SECRET=<long random> docker compose up -d`, then run Caddy with `deploy/Caddyfile` for TLS (edit the hostname). wisp-python blocks loopback/private ranges by default; do not add `--allow-private`.
2. **Edit `wrangler.jsonc`**: set your domain in `routes` and `ALLOWED_HOSTS`.
3. **Secrets** (never committed):
   ```bash
   npx wrangler login
   npx wrangler secret put WISP_ORIGIN         # wss://wisp-origin.example.com/
   npx wrangler secret put WISP_SHARED_SECRET  # same value as the VPS
   ```
4. **Deploy**: `npm run deploy`. With `custom_domain: true`, Cloudflare creates the DNS record and TLS certificate automatically (your zone must be on your account). Set SSL/TLS mode to "Full (strict)" and enable "Always Use HTTPS".

Local dev: copy `.dev.vars.example` to `.dev.vars`, run the Wisp server locally, then `npm run dev`.

## Security controls

- `/wisp/` only accepts websocket upgrades from `ALLOWED_HOSTS` origins, so other sites can't use your backend from a browser.
- Per-IP rate limit in the Worker (best effort per isolate) plus an optional Cloudflare Rate Limiting binding for global limits.
- Shared-secret header between Worker and Wisp origin, so the origin can't be used directly.
- Private/loopback blocking is enforced by the Wisp server defaults (SSRF protection lives there, since that's where connections originate).
- Client-side URL validation (http/https only). Users' cookies and storage are isolated per browser, because Scramjet runs in each user's own service worker.
- This is still a public proxy: consider putting Cloudflare Access or Turnstile in front of the site if you don't want open use.

## Testing status

See the delivery notes: static checks were run; the live Scramjet flow has **not** been tested in this environment (no network/package installs, no browser).

## Known caveats

- Scramjet is alpha; its API and `dist/` layout change. `public/js/app.js` follows the documented `ScramjetController` / `createFrame` / bare-mux pattern; if `npm run build` or the browser console shows a mismatch, compare with the installed version's docs.
- Complex sites (logins, DRM video, heavy anti-bot) may not work.
