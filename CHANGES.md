# HALO AI inside the browser + HALO Plus

- New **AI** button (toolbar + sidebar) and `halo//ai` command open HALO AI (`public/ai.html`) in a browser tab.
- HALO AI now has 11 no-key providers (Pollinations x6, LLM7 x4, Pollinations GET) with automatic failover, plus "add your own no-key endpoint".
- New **HALO Hub** (Ctrl/Cmd+K): dashboard, model center (test latency, switch, reorder, on/off), chats (pin, folders, rename, export, temporary chat), memory, projects, study mode, image studio, code studio, web and files, voice and personalities, sync.
- Composer gets file attach (PDF, DOCX, TXT, HTML, code, drag and drop), live web search with sources, and voice conversation.

---

# HALO Browser — HALO OS game-library import

- Merged the embedded HALO OS game catalog, Baby Gojo catalog, added-games catalog, and cloud-game entries into the existing browser catalog.
- Rebuilt catalog contains **77,355 searchable entries** from **179 sources**; duplicate titles reuse the existing game record and gain alternate launch URLs where space is available.
- Bundled five embedded HALO OS game hubs locally (Dominum Games, Game Ports, Extra Pack, UBG Forever, and Deserted Games 1), plus the Bull33 hub entry. Local hub links resolve to the browser's own static assets.
- Retained HTTPS cover-art URLs where provided. Game tiles display available cover artwork and fall back to the generated initial tile.
- Preserved the existing Games UI: search, source filter, favorites, recent games, emulator filter, alternate copies, and Scramjet launch path.
- Added a regression assertion that the shipped catalog contains the HALO OS import and cover art.
- Verification: `npm test` passes (46 tests). `npm run check` is blocked in this workspace because the ZIP does not include installed Scramjet/Libcurl build assets; `npm install` timed out before dependencies could be installed.

---

# Changes in this update: Game library (v1)

- New **Games** page: toolbar button and a *Game library* button on the new-tab page. 9,045 games from your CSVs, instant search,
  source filter, Favorites / Recent / Emulators, alternate copies (`×N` badge), works on phone-sized screens.
- **Command**: type `halo//games` (also `halo://games`, or `halo//games slope` to pre-fill the search) in the address bar, the new-tab search box, a favorite or a bookmark.
- **All games open through the proxy** (`navigate()` → Scramjet), like any typed address. The library opens in its own tab if the current tab is showing a page.
- jsDelivr HTML served as plain text is rewritten into a real page (best effort, untested against live jsDelivr; see README → Games).
- New: `scripts/build-games.mjs` (`npm run games`), `data/*.csv`, `public/games/games.json` (~690 KB), `public/js/games-core.js`, `public/js/games-ui.js`, `test/games.test.mjs` (10 tests; `npm test` is now 46).
- Not used: the `games-BVJjqtQP*.js` files (a bundled React app, not data) and `extract_games.py` (it produced the CSVs).

---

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

# Visual refresh — HALO Arcade

- Reworked the Game Library into a premium dark-navy / electric-blue HALO Arcade experience, following the PDF's browser and Gaming Center visual direction.
- Added a branded library hero, clearer title and helper text, improved search and collection controls, stronger filter chips, and clearer result status.
- Refined game cards with better spacing, cover framing, hover/focus feedback, favorite controls, and responsive mobile sizing.
- Kept the existing game catalog, launch behavior, favorites, recent list, source filters, and alternate-copy controls intact.
- Verification after visual changes: `npm test` passes (46/46). `npm run check` still reports missing Scramjet/Libcurl generated assets in this workspace; no claim of a complete production build.

## HALO Movies cinematic integration
- Added a dedicated HALO Movies destination in the main sidebar.
- Added a Netflix-inspired dark cinematic interface, featured hero, searchable public-domain discovery collections, streaming destination shortcuts, and responsive layouts.
- Added a custom HALO-branded loading splash before opening a movie or streaming destination.
- Movie discovery, provider shortcuts, and user-supplied player pages all enter through the existing `navigate()` function and Scramjet frame path.
- The supplied `movies-tv.html` listed third-party embed providers. Those unverified embeds were not copied; the new player accepts a URL from a service the user is authorized to use and opens it in HALO's proxied browser tab.
- Added regression tests for Movies navigation, player routing, responsive styling, and loading screen.
- Validation: 50 automated tests pass. Production asset check remains blocked until Scramjet/controller/Libcurl distribution assets are installed with `npm install` and `npm run prepare:assets`.

## Standard Scramjet performance build (2026-12-08)

- Removed Turbo mode entirely; the Scramjet Controller now initializes with its default configuration.
- Removed the Turbo checkbox/settings persistence path.
- Removed eager prefetch of the large Games catalogue so initial browser startup does not download it.
- Kept the existing measured-latency Wisp selection, asset caching, and Node Wisp TCP/DNS optimizations.

## Movies proxy and performance pass (2026-12-08)

- Movie/player destinations continue through normal Scramjet navigation; reduced artificial cinema transition delay from 650 ms to 90 ms.
- Added same-origin Worker endpoints for TMDB movie search and poster images. Credentials stay in a Worker secret, never browser code. Search results and poster images are edge-cached.
- Added poster result cards to HALO Movies. Configure `TMDB_API_KEY` with `npx wrangler secret put TMDB_API_KEY` before deploying.

## Bug-fix pass (2026-12-08)

- **App failed to start**: `app.js` set `$("brand").textContent`, but the redesigned page has no `#brand`, so a TypeError stopped the whole script (no tabs, no engine, no buttons). Now null-guarded.
- **Hardcoded TMDB token removed** from `src/worker.js` (it was unused, and shipped in source). Rotate that token in TMDB, then set `TMDB_READ_ACCESS_TOKEN` as a Worker secret.
- **Dominum Games hub 404**: its catalogue URL contained a zero-width space and the file on disk had a mojibake name. File is now `dominum-games.html`; `data/all_games.csv` and `games.json` fixed; `build-games.mjs` strips invisible characters from URLs.
- **Worker returned 500 for `Origin: null`** on `/wisp/` (uncaught `new URL`); it now answers 403.
- **Games and Movies panes could show on top of each other**: `openGames()` did not clear the Movies flag.
- **Address bar**: `localhost:3000/path` and bare IPv4 addresses were sent to the search engine; `example.com?q=1` too.
- `Deploy/docker-compose.yml` now refuses to start without `WISP_SHARED_SECRET` (an empty secret left the Wisp server open).
- README: stream-cap default (400) and catalogue size now match the code.
- New `test/regression.test.mjs` (4 tests; `npm test` is now 56).

## UI restyle: dark-green fabric shell
- Left sidebar now shows labels: open tabs (with close buttons) and New tab at the top; Home, Movies, Games, Links, History, Settings, Privacy & Terms and a Collapse toggle (remembered) below. Phones keep the icon-only bar.
- New-tab page: dark green fabric background, centred "halo" wordmark, "Surf the web.." search, engine status chip top right. No billing, plans or promo banners anywhere.
- Connection report starts collapsed and opens itself if the engine or backend has a problem.
