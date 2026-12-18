# Window manager rewrite, pinned engines, icon fallbacks (2026-12-14)
**Checked: 228 unit tests pass (20 new), `npm run check -- --strict` is OK, a Wrangler dry-run builds, and 24 browser tests pass in headless Chromium (21 new in `test/e2e/os.e2e.mjs`, plus the existing smoke and phone tests). Each fix was checked by undoing it and watching its test fail. NOT checked: real iOS Safari or an actual iPad. The touch tests use Chromium's touch input; do one pass with your finger and Apple Pencil on the iPad before calling it done.**

## Fixes
1. **Engines are pinned.** `latest` is gone: bare-mux 2.1.9, ultraviolet 3.2.10, libcurl-transport 2.0.6, scramjet-controller 0.1.0 (Scramjet 2.1.0 comes in through it), wrangler 4.173.1, with a `package-lock.json`. These are byte-for-byte the bundles that were already in `public/`, so nothing changes today; it only stops the next deploy from changing them. `npm run update-engines` now ends with `npm run pin`. Note: bare-mux and ultraviolet are marked deprecated by their authors.
2. **Snapped windows no longer slide under the taskbar.** Snap assumed a 52px taskbar; it is 66px. The dock height is now measured from the real taskbar (including the iPhone home-indicator inset) and shared by maximise, snap, and the CSS (`--dock`).
3. **Touch resizing.** The old CSS `resize: both` handle does not exist on iOS Safari. Windows now have eight pointer-event resize handles (mouse, finger, Pencil); on touch screens they are bigger and the bottom-right corner shows a grip.
4. **Window layout is remembered.** Open windows, their positions and sizes, snap or maximised state, which are minimised and the stacking order come back after a reload. Minimised windows do not load until you open them. Right-click (or long-press on touch) the desktop: **Reopen windows at startup** switches it off, **Tidy windows** re-cascades.
5. **Windows stay reachable.** Dragging can no longer lose a window (120px always on screen, title bar above the taskbar); rotating or resizing the screen pulls windows back in and re-fits snapped ones.
6. **The lock screen only appears at startup if you set a PIN.** It is still in the Start menu and right-click menu. PINs are now salted PBKDF2 (old PINs still work and upgrade themselves on next unlock), wrong guesses are slowed down after the second, and changing or removing a PIN asks for the current one. It is still a screen lock for the desktop in this browser, not account security.
7. **The browser e2e tests were failing**: they opened `/`, which has redirected to `/os` since the desktop became the home page. They now use `/?standalone=1` (any query string skips the redirect, so that is also a bookmark for the plain browser).
8. **Broken icons when the logo CDN is blocked.** `icons.js` falls back to `/img/icons/*.svg`, which were not in the project. `npm run icons` generates them from the existing line art and colours; `npm run check` now fails if one is missing.
9. **Other bugs found by testing in a browser:** an app that focuses itself on load (Terminal) jumped in front of the window you opened last, and scrambled a restored layout; clicking from one app's frame straight into another never raised it (the browser sends no event for that, so focus is now also polled); a title-bar drag could turn into a native image drag once icons loaded; on the lock screen an app behind it could pull keyboard focus out of the PIN box (focus is now put back, and the desktop is inert while locked); lifting a finger after a long press clicked the menu item under it; Terminal said "HALO OS 0.3".

## Also new
- Snap preview while dragging to an edge, double-tap/double-click a title bar to maximise or restore, drag a maximised or snapped window to pull it loose, Escape and click-outside close the Start menu, running-app dots in the taskbar, Maximise button shows Restore when maximised.
- Files: `public/js/os.js` (window manager), `os-layout.js` (pure geometry and saved-layout rules), `os-pin.js`, `os-store.js`, `os-shell.js` (replaces `os-extra.js`: wallpapers, themes, menu, lock), `os.html` (CSS merged, was duplicated), `scripts/build-icons.mjs`, `public/img/icons/*.svg`. Tests: `test/os-layout.test.mjs`, `test/os-pin.test.mjs`, `test/e2e/os.e2e.mjs`.
- Run the browser tests with `npm i -D playwright && npx playwright install chromium && npm run test:e2e`.

# Chat profiles, custom pictures, AI fixes (2026-12-13)
**Checked: all 208 unit tests pass (6 new for profile pictures and image helpers), `npm run check` is OK, and the chat and AI pages load and run a full turn in a headless DOM (jsdom) with no script errors. NOT checked: a real browser (layout, the cropper's canvas), or a deployed Worker (real uploads). Open it on two devices once.**

## Chat
1. **Your own profile picture and banner.** Profile > Edit: upload a picture and a banner, drag and zoom to position them (square for the avatar, 3:1 for the banner), or keep a GIF animated (up to 1.5 MB). Still there: built-in avatars, colours and gradient banners. A **live preview card** updates as you type.
   - Safety: the server only accepts a picture you uploaded yourself, for that purpose, and recognises it from its first bytes (PNG, JPEG, GIF, WebP; never SVG or HTML). Replacing or removing a picture deletes the old file. Profile pictures never expire while in use; unused uploads are swept after an hour. They can't be attached to chat messages.
   - On-device room (when live chat is unreachable): pictures are kept as small data URLs, only you see them.
2. **Bio.** Now 300 characters with a counter, shown on your card with **bold**, *italic* and links. Cards also show Owner / Verified / Bot chips, your banner and "member since".
3. **Messages show who people are now.** Name, colour and picture update on old messages when someone changes their profile (like Discord), instead of freezing at what they were when they posted.
4. **Quotes.** A line starting with `> ` becomes a quote block.
5. **Bugs fixed:** bio/banner/pronouns were lost when you changed the owner key in the same save; messages typed while disconnected vanished silently (now a "reconnecting" notice); @mention autocomplete didn't work for names with spaces.
- Files: `public/js/chat-img.js` (new), `chat-core.js`, `chat.js`, `src/chat-room.js`, `css/chat.css`. Tests: `test/chat-private.test.mjs`, `test/chat-img.test.mjs`.

## AI
- **Fixed a contradiction in the system prompt:** it told the model "you have no live web access" even when live search results were supplied. It now says that only when there are none.
- **The "Harvard professor" expert instructions are now only added to hard questions.** Before, they were attached to every message, including simple ones, which padded short answers.
- More phrases trigger automatic web search (release date, latest version, forecast, standings, "who is the current...").
- Not changed: the AI is still built on free public models (Pollinations, LLM7, AI Horde), so answer quality is limited by those services. A free Groq or Gemini key in Settings is the biggest single upgrade.

# New home screen (2026-12-12)
Home now follows your mockup: brand header and green active Home in the sidebar (Home, Proxy, Games, Chat, Movies, AI, Links, Music), round search bar, shortcut tiles, Proxy Status card, Quick Access, Popular Games, HALO News, Statistics, Customize and a clock. Phones keep the compact home.
- **Numbers are real, not the mockup's:** latency is the measured Wisp latency, Requests and the sparkline come from the live transport, Pages Loaded is a local lifetime count, Session Time is time since load. Download speed and total data are not measured, so they are not shown.
- Popular Games tiles open the Games search for that title (coloured tiles, no cover art). Quick Access shows your favourites, or YouTube/Google/Discord if you have none.
- The floating top bar and user pill are hidden on desktop and tablet (the sidebar covers them); the About:Blank / Wallpapers / Upload / Low Detail pills moved below the statistics.
- Not copied from the mockup: the OS window frame (minimise/close buttons) and the browser tab strip, which belong to the window and not the page.

# One-tap self-test (2026-12-12)
Connection report > **Run self-test** checks, in about 30 seconds: Worker up, service worker, Wisp socket, Worker HTTP fallback, image path, then example.com, Google, YouTube and YouTube thumbnails through the real engine. It shows PASS/FAIL per step with timings and copies a full report (plus diagnostics) to the clipboard. `public/js/selftest.js`, 3 unit tests. **Never run against a deployed Worker: this is the first thing to tap on your phone.**

# YouTube on phones (2026-12-12)
YouTube worked on iPad but not phones. Likely cause: phones were sent to m.youtube.com (YouTube's mobile web app). That rewrite is now off by default (`localStorage halo:mobileYoutube` = "1" re-enables it). **Unconfirmed: needs a test on a real phone.**

# Diagnostics, image caching, global rate limit (2026-12-12)
Covers items 3, 4, 5, 7 and 8 of the follow-up list. **Unit-tested (196 passing) and the phone e2e test passes in Chromium; nothing here has run against a deployed Worker or a real site.**

1. **Connection report.** Now also shows active requests, routes used (Wisp / Fallback / Images / Cached), last error, a "Recent requests" list (host, route, status, ms), **Switch engine** (opens Settings > Proxy & network) and **Copy diagnostics** (JSON you can paste into a bug report). Scramjet only; Ultraviolet has no counters.
2. **Image caching, two layers.**
   - *Browser (`hybrid-transport.js`)*: repeated images are kept in memory (30 min, 1 MB each, 16 MB total, never Range / private / no-store). **This is the layer that lowers your Worker request count.**
   - *Worker (`fetch-proxy.js`)*: shared Cache API for anonymous public images up to 2 MB. This saves upstream fetches and latency, but a hit still reaches the Worker, so it does **not** lower the 100,000/day count. Never stored: requests with Cookie / Authorization / Range / conditional headers, responses that are private, no-store, Set-Cookie, Vary: Cookie, SVG, redirects, or without Content-Length. Turn off with `IMAGE_CACHE_DISABLED=1`.
3. **Global rate limit.** `WISP_LIMITER` is now enabled in `wrangler.jsonc` (150 per 60 s per IP, same as `WISP_RATE_PER_MINUTE`). If `namespace_id` 1001 is taken on your account, change it. If the first deploy rejects the `unsafe` block, check the wrangler docs for the current `ratelimits` syntax.
4. **Phone e2e.** `test/e2e/mobile.e2e.mjs` (iPhone 13 and Pixel 7 sizes, background and return, no sideways scroll). Emulation only; WebKit is used when installed, else Chromium.
5. **Smoke test updated** to the current UI (`#home-input`, `#side-newtab`; forced clicks because the home screen animates). It passes in Chromium.

# Chat: file uploads, direct messages, private channels, profile cards (2026-12-12)
Built in the order you picked. **Checked in headless Chromium in the local-room mode only** (sidebar, dialogs, profile card, phone width, no page errors). The live WebSocket + upload path is covered by unit tests (the Durable Object runs against a fake storage, 163 passing) but **not run against a deployed Worker**: open it on two devices once.

1. **Direct messages.** Click any name or avatar > profile card > **Message**, or sidebar > Direct messages > New message. A DM is readable only by its two people: the server checks membership on every read, write, reaction, edit, typing signal and history request, and broadcasts only to those two. **The site owner (crown) cannot read, delete from or pin in anyone's DM through chat.** (Whoever hosts the Durable Object can of course still see stored data.) Either person can pin; only the author deletes. DMs always count as a mention (red badge + sound).
2. **Private channels.** Sidebar > Private channels > New private channel (or the + on the left rail): name + people to add. Up to 5 you created, 25 members each, 100 conversations per person. The creator can invite, remove, delete others' messages, pin and delete the channel; members can leave. The gear in the channel header opens this.
3. **File and image uploads.** + menu > Upload a file, drag a file onto the chat, or paste an image. One file per message, optional caption, progress bar, shown before sending. Pictures open in a viewer; other files are download cards. Big phone photos are shrunk in the browser first.
   - Limit **4 MB** by default (stored in the chat Durable Object, deleted after 30 days). Bind an **R2 bucket named UPLOADS** (see `wrangler.jsonc`) for **10 MB**.
   - Safety: the file type comes from the file's first bytes, never from its name or the browser (only PNG, JPEG, GIF, WebP show as pictures; SVG and HTML never do). Everything else downloads as `application/octet-stream` with `nosniff` and a sandbox CSP. Programs and scripts (.exe .bat .js .sh .apk ...) are refused. Upload needs your chat identity; 8 uploads/min per person, plus the per-IP limit.
   - Links are unguessable (128-bit) but anyone who has one can open it, like a Discord CDN link. Deleting the message deletes the file; unsent uploads are removed after an hour.
   - Not available in the "private room on your device" fallback (there is no server to store files); it says so.
4. **User profiles.** New "About you" line (120 characters) in Profile. Click a name, avatar or member to see a card: avatar, badge, status, bio, member since, Message / Mention.
5. **Already there from before:** edit messages, GIF search (Giphy) and stickers.
- Files: `public/js/chat-core.js` (rules, tested), `src/chat-room.js` (file storage, upload and download), `src/worker.js` (routes), `public/js/chat.js`, `public/chat.html`, `public/css/chat.css`. Tests: `test/chat-private.test.mjs`, `test/chat-upload-do.test.mjs`.
- Not done: voice channels (still marked Soon), custom sticker packs, multi-file messages, read receipts. Next in your list: voice, browser features, privacy and performance dashboards.

# Reliability + chat + phone pass (2026-12-11)
Done in your suggested order. **Not run in a real browser** (none available here): the logic is covered by 26 new unit tests (148 total, 0 failing, 3 skipped without `data/games.json`), but open it once on your phone and desktop.

1. **Proxy failure UX + automatic backend fallback** (`js/proxy-health.js`, `app.js`)
   - A banner over the page area now says what went wrong in plain words (slow page, dead proxy server, offline, engine didn't start, no server reachable) with **Try another server / Reload / Dismiss**. It replaces the old one-line toasts.
   - If a page hasn't loaded after 30 s (was 45), HALO probes the current Wisp server. Dead -> it marks it failed, races the others, switches the running engine to the winner (Scramjet: `transport.init()` on the new URL; Ultraviolet: `setTransport`) and reloads the tab. Alive -> it just says the site is slow. A server that failed is not retried this session. Only in Settings > Wisp server = Auto.
   - A dropped connection with tabs open (phone woke up) now triggers the same switch instead of asking you to recover by hand.
2. **Service worker / cache isolation** (`js/sw-isolation.js`, `sw.js`, `_headers`)
   - Only the selected engine's worker exists: choosing Ultraviolet no longer registers `/sw.js` and removes it; Scramjet removes `/uv-sw.js`. Outdated asset caches are deleted on start and on activate.
   - The cache name now carries `SW_VERSION` (`/sw.js?v=3`). **Bump `SW_VERSION` in `js/sw-isolation.js` whenever you update the proxy engine files**, so pages rewritten by the old engine are never served to the new one.
   - The worker is registered with `updateViaCache: "none"`, and `controller.sw.js` / `sw.js` are `no-cache` (revalidated, cheap 304). Before, `controller.sw.js` could be served stale for up to 30 days next to a newer `controller.api.js`, which is a classic cause of "breaks after refresh".
   - Responses that set cookies are never cached; a failed cache open is retried instead of cached forever; a new worker taking over mid-session reloads when no page is open (otherwise asks).
3. **Unified allowlists** (`js/allowlists.js`): one file defines the chat media hosts, the TMDB image host and the Giphy API host. `chat-core.js` re-exports it, `src/gif.js` and `src/worker.js` import it, and a test fails if a second copy appears. The game-art lookup now follows redirects by hand and checks every hop against the private-address block list.
4. **Voice honesty + message edit**
   - Voice rooms show a "Soon" tag and are marked disabled; the mic button no longer flips to "muted" (there is no microphone); the headphones button is labelled what it does: **Mute chat sounds**.
   - **Edit message**: More menu on your own messages, or press Up in an empty composer. Esc cancels, Enter saves. Server-side (`edit` in `chat-core.js`): author only, text only (never bot embeds), same cleaning and length limit, rate-limited. Shows "(edited)".
5. **Phone shell**: a bottom navigation bar (Home, Movies, Games, AI, Chat with unread badge, Links) because the sidebar is hidden under 900 px and Games/AI/Chat were unreachable from inside a page; floating buttons and toasts sit above it; safe-area padding; panels scroll like sheets; pinch-zoom is allowed again (the viewport tag had `user-scalable=no`); in Chat, tapping a message opens its actions (hover doesn't exist on touch) with 44 px targets and 16 px input.
6. **Lazy-load proxy bundles** (`js/engine-loader.js`): Scramjet + controller + libcurl (about 3 MB with the wasm) are no longer preloaded or loaded by the HTML. They load in browser idle time after first paint (and in order, retrying once). On Save-Data / 2G the engine waits in "Standby" until you open a page.

# Game library: real game logos (2026-12-11)
- **Covers come first.** 46,670 of the 77,378 games have a real cover/logo in the catalogue (the rest are looked up from the game page by the Worker). The index now flags those games (5th field in `public/games/index.json`, written by `splitCatalog` in `scripts/build-games.mjs`), and the default Popular order shows games with art first, so the page opens on real logos instead of coloured letters.
- **Logos are no longer cropped.** Wide covers fill the tile; square icons/logos are shown whole on a blurred copy of themselves. Images fade in; games with no picture keep the textured letter tile.
- Shown here with stand-in pictures (no internet in my test browser): the layout, both cover styles and the ordering work; the actual artwork comes from the catalogue's image links on your side. If a school/work network blocks those image hosts, tiles fall back to letters.

# Game library: premium redesign + bug fixes (2026-12-11)
- **Look:** new hero (glow, sheen, gradient title, live game/collection counts), glass sticky search bar, gold pill filters, taller cover cards with hover lift, play button and a textured fallback cover, shimmer skeletons while the list loads, a proper empty state and a retry state. Phone layout has side-by-side Sort/Collection and a one-row swipeable filter strip. All of it is the "Game library (premium)" block in `css/halo.css`.
- **"How is this free?"** pill in the hero opens a three-card explainer. The wording is in `public/index.html` (`#games-free-panel`); edit it to say what is true for you.
- **Better default order:** the library used to open on "?", "0", "1", "12" (A-Z by raw name). It now opens on Popular (in several collections, curated, real titles first); Sort has A to Z too and is remembered. Searching still ranks by relevance. (`sortGames` in `games-core.js`, tested.)
- **Genre chips** (Arcade, Platformer, Adventure, Simulation, Puzzle, Emulators, Mobile) are built from the catalogue; click again to turn off. Only ~500 curated titles carry a genre, so these are a "best of" view.
- **Also:** `/` focuses search, Esc clears it, tiles show a loading pulse while a game link is fetched, copy badge reads "3 copies" instead of "x3".
- **Bugs fixed:**
  - The "Thank you for using HaloOS" popup opened on **every** page load (and sat on top of Games). It now shows once per update, and the page behind it is dimmed.
  - Switching filters never stopped watching old tiles (a slow leak while scrolling a 77k list); the observer is now reset on each refresh.
  - A failed catalogue load left a bare text line; it now shows a message with a Try again button.
  - Stale tests: the chat GIF tests still expected Tenor links although Tenor was removed on purpose (Giphy only); tests that need `data/games.json` crashed when that file is absent from a copy of the project, and now skip.
- Tests: 122 total, 0 failing (3 skipped without `data/games.json`). Checked in headless Chromium at 1440 and 390 px wide; real cover art could not load there (no internet), so look at the tiles with images once on your side.

# Home matched to the reference screenshot + GIFs through the proxy (2026-12-11)
- **Home page now matches the reference screenshot:** near-black aurora wallpaper (new `img/silk.*`, landscape + portrait, generated), 190px sidebar with the reference spacing, slim nav pill and user pill, light white-to-tan "halo" wordmark, 676px search bar with the cream Launch button, outlined action pills, nothing below them. Favourites still work but only appear when you hover where they used to be. The restyle is one block at the end of `css/halo.css` ("Home page, matched to the reference screenshot"); delete it to go back to the old look. Sparkles are now plain soft dots (`js/silk.js`). The tab label reads "New tab".
- **GIFs go through your own server.** `/api/chat/img?u=` (`src/gif.js`) fetches pictures for the chat, so they load on networks that block giphy.com / tenor.com. It is not an open proxy: https only, a fixed host allowlist (Tenor, Giphy, Imgur, Discord CDN, Wikimedia), no redirects, images only (no SVG), 8 MB cap, rate limited, cached for a day. The allowlist lives in `chat-core.js` and is tested (`test/chat-gif.test.mjs`).
- **GIF search** in the chat's GIF button: `wrangler secret put GIPHY_API_KEY` (or `TENOR_API_KEY`). Family-friendly filter (PG / Tenor "medium"). Without a key the button asks for a pasted link instead.
- Not tested against live Giphy/Tenor/Cloudflare (no network here); the endpoints are covered with mocked responses.

# HALO Chat + HALO OS look (2026-12-11)
- **New Chat page** (`public/chat.html`, `css/chat.css`, `js/chat.js`) built to match the HALO OS mockup: server rail, channel list with banner, unread badges, messages with reactions, bot embed card, member list (online/offline, crown/verified/BOT badges), composer with GIF / stickers / emoji, user panel, and a bottom taskbar that opens Games, AI, Cinema, Links, Settings, Music and Video.
- **Real shared chat.** One Durable Object (`src/chat-room.js`, binding `CHAT`, SQLite-backed so it works on the free plan) keeps every channel; `/api/chat` is a same-origin, rate-limited WebSocket. The rules (names, badges, rate limits, read-only channels, owner powers) live in `public/js/chat-core.js` and are unit-tested (`test/chat-core.test.mjs`).
- **Fallback:** if the live room can't be reached (static hosting, dev without the binding) the page runs the same room logic locally and says so in a banner, so it never shows a blank screen.
- Replies, reactions, @mentions with autocomplete, typing indicator, search (Ctrl+K), pins, delete, markdown (`**bold**`, `*italic*`, `||spoiler||`, code), unread counts that also show as a badge on the sidebar Chat item, mention sound, phone layout with a slide-in channel drawer.
- **Safety:** messages are rendered with DOM APIs only (never innerHTML); only Tenor / Giphy / Imgur / Discord image links display inline; badges and owner powers are decided by the server, never the browser; every user id is a hashed secret so it can't be copied.
- **Optional owner key:** `wrangler secret put CHAT_OWNER_KEY`, then type it in Chat > Profile > Owner key. The owner gets a crown and can post in announcements/rules/updates, pin and delete anything, `/verify name`, `/unverify name`, `/clear`.
- **Deploy:** `npm run deploy` creates the Durable Object from the new migration. The first start seeds the announcement/rules/updates/welcome messages from `ChatCore.seedIfEmpty` (edit the wording there).
- `halo//chat` address-bar command; sidebar **Chat** and the top-bar chat button now open this page (they used to open HALO AI).
- Preview the design with `/chat.html?demo=1` (sample content from the mockup, nothing is saved or sent).
- Not done: voice channels (listed, but they say "coming soon"), gifts, private rooms, and file uploads.

# HALO AI: screen share fix + live model catalogue (2026-12-09)
- **Screen share was blocked inside HALO.** HALO AI runs in an iframe whose `allow` list lacked `display-capture`, so browsers refused `getDisplayMedia` there. Added it (`public/index.html`) with a regression test. Screen share itself was already built; this was why it failed.
- **Live no-key model list.** On opening HALO AI (cached for 24 h), the browser reads the model lists LLM7 and Pollinations publish, filters out image/audio/embedding models, ranks the rest by a name-based capability score and adds them to the provider registry (`public/js/free-models.js`). No model names are hard-coded or guessed. How many appear depends on what those two providers list that day.
- **Smarter Think mode.** In Think mode the 3 highest-ranked live models are tried first (after any model you added a key for); otherwise the 10 best join Auto as backups. HALO's existing race still skips any model that fails, so a wrong guess costs well under a second.
- Models panel shows how many were found, with a Refresh button; any model can be pinned with Use first.
- **Not checked in a browser** (none available here), and the two /models endpoints were not reachable from this environment. If a provider blocks the request, the list stays empty and nothing else changes.
- Tests: 101 of 101 passing.

# Wallpapers (2026-12-09)
- Settings > **Wallpaper**: Default plus 50 built-in wallpapers (10 colourways x 5 looks), chosen from a grid and saved. They are generated CSS gradients (`public/js/wallpapers.js`), so there are no image files to download or break. Applied to the home page only.
- There was no wallpaper feature in this build before, so this is new rather than a fix. Not checked in a browser (none available here): the data and wiring are covered by tests (`test/wallpapers.test.mjs`), but look at the grid once on your side.
- Tests: 96 of 96 passing.

# Polish pass (2026-12-09)
- **Smaller app.js:** pure helpers (search engines, `toUrl`, `sanitize`, `hostOf`, `withTimeout`, Wisp URL checks) moved to `public/js/util.js`. No DOM or globals, so they are unit-tested in Node (`test/util.test.mjs`, 7 tests). Tests that read source text now look in the right file. Behaviour is unchanged.
- **Security headers on:** `_headers` now sends `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin` for all assets. Permissions-Policy stays off on purpose (it would break camera/mic/location on proxied sites). Plain `no-referrer` was not used because it breaks YouTube trailer embeds in Cinema.
- **Deploy gate:** `npm run deploy` now runs `check.mjs --strict`, which fails while any dependency is `latest`. `npm run build` / `npm run check` still only warn. **Action needed from you:** run `npm install && npm run pin` once (needs internet; not possible offline here), commit `package.json` + lockfile, then deploy.
- **E2E smoke test:** `test/e2e/smoke.e2e.mjs` (Playwright; boots the app, opens a tab, opens Games, fails on uncaught page errors; with `E2E_PROXY=1` against `wrangler dev` it also loads example.com through the proxy). It skips itself when Playwright isn't installed. **Not run here** (no browser available in this environment), so treat its first run on your machine as the real check.
- **Production guide:** `Deploy/PRODUCTION.md` explains Worker Wisp vs VPS Wisp and has a setup + checklist.
- Tests: 93 of 93 passing.

# Browser check (2026-12-09)
- Loaded the site in headless Chromium: Scramjet starts, Settings shows Proxy engine, the game library lists 77,378 games and search finds the new ones (Eaglercraft, Pinball), Cinema renders and shows Retry when the Worker API is unavailable.
- Fixed: a missing Ultraviolet file is now reported immediately instead of after the Wisp server race.

# Final speed touch (2026-12-09)
- `/js/*` and `/css/*` are served from the browser cache for 5 minutes and refreshed in the background, so repeat visits skip a network round trip. Code changes still reach users within a few minutes.

# Engine speed pass (2026-12-09)
- **Both engines:** the page now loads only the files of the engine chosen in Settings (Ultraviolet users no longer download Scramjet's wasm + 2 MB libcurl bundle; Scramjet users no longer download UV files).
- **Scramjet:** rewriter source maps turned off (`scramjetConfig.flags.sourcemaps = false`): a debugging feature that made every script slower to rewrite and bigger. Other flags stay at defaults so compatibility is unchanged.
- **Ultraviolet:** its files download and its worker registers while the Wisp server is still being chosen, instead of after.
- **Latest versions:** `npm run update-engines` installs the newest Scramjet, controller, libcurl, Ultraviolet and Bare-Mux, copies them into `public/`, and runs the tests. The bundled Scramjet is 2.1.0; run the command to move to whatever is newest (needs internet). Then `npm run pin` to lock the versions you tested.

# Proxy engine setting: Scramjet or Ultraviolet (2026-12-09)
- Settings > **Proxy engine** switches between Scramjet (default) and Ultraviolet. The choice is saved and the page reloads to apply it. Tabs, games, back/forward/reload and the address bar work the same on both.
- Ultraviolet runs from `public/js/uv-engine.js`, `public/uv-config.js` and `public/uv-sw.js` (service worker scoped to `/service/`, so it never interferes with Scramjet). It uses Bare-Mux with the existing libcurl transport and the same Wisp server choice.
- `npm run prepare:assets` now also copies `@titaniumnetwork-dev/ultraviolet` and `@mercuryworkshop/bare-mux` into `public/uv/` and `public/baremux/`. If they are not installed it only warns, so Scramjet still works.
- **To use it:** `npm install && npm run prepare:assets`, then redeploy. If the files are missing, choosing Ultraviolet shows a clear error instead of a blank page.
- Not tested against a live Ultraviolet install (it was not available offline); unit tests cover the frame adapter and settings wiring.

# Proxy speed pass (2026-12-09)
- Node Wisp: IPv4-first DNS (no stall on VPSes without IPv6) and TCP options set at connect time.
- Added `Deploy/TUNING.md`: own Wisp server near users, BBR/fq, fast-open, CPU/port advice.
- Window and stream limits intentionally unchanged: raising them did not speed up loads (see earlier entries).

# Game import + Cinema fix (2026-12-09)

## Games
- Imported `yahiazakiz_os_games.xlsx` (46,583 rows) with `npm run import-games` (`scripts/import-games.mjs`, data in `data/yahiazakiz_entries.json`).
- 23 new games added, about 5,800 extra mirror links added to existing games ("x2/x3/x4" copies), 1,500 missing cover images filled in. 27,900 rows were already in the library and were skipped; links already listed under another title are not duplicated.
- Skipped on purpose: scraping debris ("?", "[!] COMMENTS", "**Console / Arcade**") and 887 rows with no link (the "Extra" placeholders). Build junk filter now also drops `**...**` names.
- Library is now 77,378 games in 605 shards.

## Fixes
- `public/cinema.html` was a 1 MB third-party page (cloak titles, its own TMDB calls) instead of HALO Cinema, which failed 8 tests. Replaced with a built-in Cinema (trending/popular rails, search, My List, Internet Archive films, trailer fallback, Retry buttons) that only talks to the Worker's `/api/movies/*`. The old file is kept in `data/replaced/` (not deployed).
- Cinema was opened through the Scramjet proxy, so every API call took a Wisp round trip and failed whenever the engine was still starting. It is now a plain same-origin iframe.
- Tests: 82 of 82 passing.

# Review fixes (2026-12-09)

## Games load 5x lighter
- The 10.6 MB `public/games/games.json` is gone. The Games page now downloads a 2.1 MB search index (about 470 KB compressed) and fetches links and cover art in 605 small shards (about 3–4 KB compressed each), only for the tiles on screen or the game being opened.
- The full catalogue lives in `data/games.json` (not deployed). `npm run games` rebuilds index + shards from it, or from `data/*.csv` when present. A test fails if the deployed shards drift from `data/games.json`.

## Cinema restored
- The sidebar's Cinema button and `halo//cinema` open the built-in HALO Cinema again (TMDB catalogue, trailers, public-domain films from the Internet Archive) instead of loading a third-party streaming site. This also fixes the one failing test.

## Safer Wisp defaults
- Built-in Worker Wisp now uses one address guard (`src/net-guard.js`) that canonicalises hosts with the URL parser first, so decimal, hex, octal and short IPv4 forms (`2130706433`, `0x7f.1`, `127.1`) and every IPv6 spelling of a private address are refused. Tests check it agrees with the Node server's guard.
- Wisp window back to the reference **128** packets on both servers (`WISP_BUFFER` to change). Wisp flow control only covers uploads, so the earlier 12288 / 24576 windows did not speed up page loads; they let a single upload fill server memory.
- Worker max streams per WebSocket **256**, Node **1024** (`WISP_MAX_STREAMS`). Cloudflare queues outbound connections past its per-request limit, so higher values only held more queued sockets.

## Housekeeping
- `npm run pin` writes the exact installed Scramjet / libcurl versions into `package.json`; `npm run check` warns while they are still `latest`.
- HALO AI's styles and script moved out of `ai.html` into `css/ai.css` and `js/ai.js`. The composer note now says online chats go to Pollinations / LLM7.
- Consistent "HALO Browser" naming.
- Tests: 82, all passing.

# Proxy speed push (2026-12-09)

> Window and stream values below were replaced in the next entry: Wisp windows only limit uploads, so they did not speed up page loads.

## Built-in Worker Wisp (no external server required)
- **3500** streams, **12288**-packet window, CONTINUE every **1/64** window.
- Immediate full window on stream open (no first-write stall).
- Aggressive refill under burst media / game loads.
- Cleaner stream lifecycle and error paths.

## External Node Wisp (improved)
- **4000** streams, **24576**-packet window, CONTINUE every 1/64; higher water marks (16/4 MB); TCP keepalive + immediate full window on open.

## Client
- Desktop Wisp race: wave **14**, delay **45 ms**, probe **1.2 s**. Very sticky best-server selection.
- Warm-up seeds up to **18** origins; first **twelve** fire within ~260 ms.
- Service-worker asset cache: **16 MB** / **4000** entries.
- Default Wisp rate limit: **150**/min per IP.

**Note:** The built-in Worker Wisp is now as fast as Cloudflare outbound TCP allows. For true peak performance on every site, still point `WISP_ORIGIN` at a Node Wisp near your users.

# HALO visual refresh

- Updated the browser, game library, HALO AI dark theme, and Cinema with a coordinated black-and-blue palette and refreshed typography.
- Added home-page shortcuts to AI, the game library, and saved links. Existing navigation and AI light mode remain available.
- Imported game hubs retain their original presentation and attribution. Cinema catalog availability still depends on TMDB configuration.

# Welcome and connection recovery

- Show developer credits and completed update notes when the browser opens.
- Check the Wisp connection when returning after a long background period, including when a warm-up also runs.
- Ignore stale probes after network changes, retry the probe after connectivity returns, and share concurrent engine initialization attempts.
- Restart the engine automatically when there are no open proxied pages; open pages are not disrupted and may need a manual reload.
- Existing external Wisp servers and the built-in Worker's outbound TCP restrictions still affect compatibility and privacy. Browser and device testing remains necessary.

# Max page-load speed + online counter — 2026-12-08

## People online
- Live **online people counter** (approximate, privacy-friendly).
- **Hard cap: 10,000 concurrent people.** New sessions get **503** when full; existing sessions can still refresh.
- Override with Worker var `PRESENCE_MAX` if needed.
- `POST /api/presence` with a random client id; entries expire after ~50 s.
- UI shows e.g. `1,234 / 10,000` and toasts when the room is full.
- Cache API only — no KV or Durable Objects required.

## Max page-load throughput (YouTube / Google / games)
- Worker Wisp: **1200** streams, **3072**-packet window, CONTINUE every **1/16** window.
- Node Wisp (VPS): **1500** streams, **4096**-packet window, CONTINUE every 1/16; DNS thread pool **64**, heap **1 GB**.
- Warm-up: youtube / google / ytimg / gstatic / fonts first, up to **12** origins; first six fire within ~300 ms.
- Desktop Wisp race: wave **10**, delay **90 ms**, probe **1.8 s**.
- Origin fallback **2 s**; SW asset cache up to **24 h** fresh / **21 d** stale, **12 MB** / **3000** entries.

**Still the #1 lever for real speed:** set `WISP_ORIGIN` to a Node Wisp on a VPS near your users. Built-in Worker Wisp is limited by Cloudflare outbound TCP.

Mobile picker stays patient; soft-reconnect unchanged.

# Reliability, mobile, proxy compatibility & security (2026-12-08)

## Wisp fallback and reconnect
- Worker falls back to the built-in Wisp after **2.8 s** if `WISP_ORIGIN` is down, slow, or refuses the upgrade.
- Client **soft-reconnect**: when the tab returns from background or the network comes back online, the current Wisp endpoint is probed; a dead winner is cleared from local storage so the next start races again. If no pages are open the transport is rebuilt automatically.
- Mobile-aware Wisp picker: longer probe/verify timeouts, smaller wave size, faster demotion of failing servers, and more frequent re-checks on touch devices. Desktop is tuned for lowest latency.

## Proxy compatibility (complex sites, games, YouTube, Google)
- Browser tab iframes and Cinema/AI frames now declare fuller feature policies (`autoplay *`, `encrypted-media *`, `picture-in-picture *`, clipboard, sensors, etc.) so YouTube playback, media requests, and many game embeds are less likely to be blocked by the browser permission model.
- Built-in Worker Wisp uses a larger flow-control window (1024 packets) to help video and multi-connection game loads.

## Security (public proxy abuse)
- Default Wisp rate limit tightened to **90 connections/min per IP** (was 120); operators can raise `WISP_RATE_PER_MINUTE`.
- Origin checks on `/wisp/` remain strict: missing/null Origin and hosts outside `ALLOWED_HOSTS` (plus the Worker itself) are rejected with 403.

## Mobile (iPhone Safari & Android Chrome)
- `#app` height uses `100vh` fallback then `100dvh`; overscroll bounce disabled so the chrome does not fight the address bar.
- Mobile-only CSS (max-width 700px): viewport/iframe sizing that survives dynamic browser toolbars, larger tab close targets, `font-size: 16px` on the omnibox input to prevent iOS zoom-on-focus, panels capped to the visual viewport, toasts respect safe-area inset.
- Coarse-pointer media query always shows tab close and favorite-delete controls without relying on hover.

## Desktop protection
- All layout and picker timing changes are gated on mobile-like signals (`max-width`, `pointer: coarse`, touch UA) or are additive. Desktop is now *faster* than before while keeping the same layout and feature set.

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

## HALO Cinema (2026-12-08)
- Renamed Movies to **HALO Cinema** (sidebar, `halo//cinema`, tab title).
- Rebuilt the UI as `public/cinema.html`: Netflix-style nav, billboard, lazy-loaded rails with hover cards, detail modal with episode list, My List, search, full-screen player.
- Added `/api/movies/tmdb` (allowlisted, edge-cached, rate-limited) so the TMDB key stays in a Worker secret; poster proxy now supports sizes.
- Player: built-in trailers plus optional providers from `public/cinema-players.json`.
- Removed the old Movies screen markup/JS; tests moved to `test/cinema-ui.test.mjs`.
- Added an Internet Archive (public domain) player server for movies via `/api/movies/archive`.
- Faster proxy: cache writes no longer block responses, identical in-flight requests share one TMDB call, cache keys ignore query order, TMDB JSON is trimmed to the fields Cinema uses, edge+browser caching (stale-while-revalidate, immutable images), smaller card/modal images, and cards prefetch details on hover.
- Posters/backdrops now load straight from TMDB's image CDN (no key needed) instead of through the Worker; if that host is blocked the page falls back to `/api/movies/poster` automatically. Only API JSON goes through the keyed proxy.
- Proxy speed: default DuckDuckGo search now uses the no-JavaScript results page (the full site is still available as `duckduckgo-full` in Customize); after the engine is ready a hidden frame warms the Wisp socket and TLS session to the search engine (skipped on Data Saver).
- Warm-up now also covers your favorites and most-visited sites (up to 5 hosts, one tiny `/robots.txt` request each through the proxy) and re-runs when the app returns to the foreground.
- Reliability: Worker falls back to the built-in Wisp if WISP_ORIGIN is down/slow (4s); TMDB/Archive/poster upstream calls retry once; proxy start retries twice before showing an error; stuck page loads time out after 45s; Cinema retries API calls with backoff and shows a Retry button on failed rows.
