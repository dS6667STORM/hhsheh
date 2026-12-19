# Running HALO with no VPS: what Cloudflare can and cannot do

Verified against developers.cloudflare.com (Workers TCP sockets, Dec 2026). Not verified by me: a live deploy,
your DNS, or any real phone/desktop browser. Those need you; commands are at the bottom.

## Verdict
The VPS is **partially eliminated**. The built-in Worker Wisp (`src/wisp.js`) is a real, free, 24/7 proxy
path, but Cloudflare blocks outbound TCP to Cloudflare IP ranges, so any site or CDN fronted by Cloudflare is
unreachable through it. Nothing in Cloudflare's platform removes that limit. A VPS (or other non-Cloudflare
host) remains the only way to reach those sites. I did not build a workaround.

## Services evaluated
| Service | Verdict for a Wisp proxy |
|---|---|
| Workers + WebSocket | Yes: terminates the Wisp WebSocket. Free plan. |
| Workers `connect()` (TCP) | Yes, outbound only. Blocked: Cloudflare IP ranges, private/loopback, port 25. Sockets must be created per request. No UDP. |
| Durable Objects | Not needed for Wisp (a Worker already holds the socket for the request). Used by chat only. Would add a global rate-limit/session point, not new reach. |
| Queues / D1 / R2 | Irrelevant: none carries live TCP. R2 only for optional chat uploads. |
| Tunnel | Inbound path to YOUR machine. Needs something running somewhere, so it contradicts the goal. |
| DNS / custom domain | Routing only. |
| Cloudflare Rate Limiting binding | Optional global limit (`WISP_LIMITER`). |

## Compatibility matrix (free plan)
| Capability | Status |
|---|---|
| HTTP/HTTPS to non-Cloudflare origins (TLS end-to-end in browser/Scramjet) | Works |
| HTTP/HTTPS to Cloudflare-fronted sites/CDNs | Impossible via Workers TCP |
| WebSocket sites (non-Cloudflare origin) | Works |
| UDP, QUIC/HTTP3, WebRTC media | Impossible (no UDP sockets). Not emulated. |
| Port 25 / private ranges | Blocked |
| Long downloads/streams | Limited by Worker CPU/duration and free-plan request caps; not measured |
| Download backpressure | Not possible: Worker WebSockets expose no bufferedAmount; Wisp v1 only controls uploads |

Because many large sites (and YouTube/Google CDN paths) are not on Cloudflare, some will work and some will
not; I did not test any live site.

## What changed in the code
- `src/wisp-core.js` (new): protocol engine, runs in Node and Workers. `src/wisp.js` is now thin wiring.
- Strict validation (short/text/unknown packets, stream 0, bad UTF-8 hosts, UDP), duplicate CONNECT ignored
  without disturbing the live stream, DATA/CLOSE for unknown streams ignored, window-overrun protection.
- Connect timeout (0x43), real error-to-reason mapping, graceful CLOSE flushes queued uploads, send failure
  tears down all sockets, idle close, per-WebSocket CONNECT rate limit, violation cap (WS 1002).
- Blob/typed-array/ArrayBuffer frames handled in order. `/healthz` now reports per-isolate counters.
- DNS rebinding: a Worker cannot pin a resolved IP into `connect()`; a pre-resolve check would itself be
  rebindable. The defence is Cloudflare's own refusal of private/Cloudflare targets plus literal-IP checks in
  `net-guard.js`. This is a platform limit.

## Not done (needs your decision or access)
Network monitor UI, diagnostics panel, multi-backend failover UI changes (existing `wisp-picker.js` already
does health/latency for servers listed in `wisp-servers.json`), browser matrix testing, production deploy.

## Domain
`halo.ndrfeff.dpdns.org` can be a Worker custom domain only if the zone containing it is active on YOUR
Cloudflare account (check: Cloudflare dashboard > Websites; `dig NS ndrfeff.dpdns.org`). If not, a CNAME to
workers.dev does not work for Workers; use `halo-browser.<subdomain>.workers.dev` instead. I did not touch DNS.

## Deploy (staging first) and rollback
```
npm install && npm run pin && npm test
npx wrangler deploy --name halo-browser-staging      # test here first
npx wrangler deployments list                        # note the current production version id
npm run deploy
curl https://halo.ndrfeff.dpdns.org/healthz
# rollback:
npx wrangler rollback <previous-version-id>
```
Production secrets `WISP_ORIGIN` / `WISP_SHARED_SECRET` stay server-side; unset `WISP_ORIGIN` for Cloudflare-only.

## HTTP fallback for Cloudflare-fronted sites (added)
Workers cannot open raw TCP to Cloudflare IPs, but `fetch()` to them is supported. `public/js/hybrid-transport.js`
tries Wisp first; when a request fails at the network level it retries that request through `POST /fetch-proxy`
(`src/fetch-proxy.js`), and remembers the host for 10 minutes. Same origin check and rate limit as `/wisp/`;
HTTPS/443 only, no private targets, redirects returned not followed, 8 MB upload cap, 25 s timeout.
Limits: no WebSockets over the fallback; sites with bot protection may challenge Worker IPs; every fallback
request is one Worker request (free plan: 100,000/day), so heavy video through it will exhaust the cap.
Cloudflare's terms restrict open proxies and heavy video; this is your risk to weigh. Kill switch:
`FETCH_PROXY_DISABLED=1`. Rate: `FETCH_PROXY_RATE_PER_MINUTE` (default 1500). Not tested against live sites.

### Images first
Image requests (image file extensions, or Accept/Sec-Fetch-Dest says image) take the Worker HTTP path first, up to
1000 per tab session, then fall back to Wisp; if the Worker refuses one, that image uses Wisp. Pages, scripts and
API calls still go Wisp first. Turn it off per browser: `localStorage.setItem("halo:imagesFirst","0")`.
