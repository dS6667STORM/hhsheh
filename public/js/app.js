// HALO Browser - UI + Scramjet integration.
// Engine: Scramjet controller API (see Scramjet wiki: "Install into an existing app", Option B).
// Globals provided by the <script> tags in index.html:
//   $scramjetController (controller.api.js), LibcurlTransport (libcurl/index.js)

import { createGamesUI } from "/js/games-ui.js";
import { prepareHtml, isJsdelivrHtml, parseCommand } from "/js/games-core.js";

import { buildAllow, applyTheme, applyWall } from "/js/boot.js";
const BRAND = { logo: "HALO", name: "HALO Browser" };

const $ = (id) => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
const LS = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem("halo:" + k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem("halo:" + k, JSON.stringify(v)); } catch {} },
};

applyTheme(document.documentElement, LS.get("theme", {}));   // before first paint of the shell
applyWall(document.documentElement, LS.get("wall", {}));
// Phone vs tablet (iPadOS Safari reports a Mac user agent, so it is told apart by touch).
const UA = navigator.userAgent || "";
const IS_TABLET = /iPad/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
const IS_PHONE = !IS_TABLET && /iPhone|iPod|Android.+Mobile/i.test(UA);
const IS_TOUCH = IS_PHONE || IS_TABLET || /Android/i.test(UA);

const SEARCH = {
  duckduckgo: "https://html.duckduckgo.com/html/?q=%s",       // no-JS results page: loads far faster through the proxy
  "duckduckgo-full": "https://duckduckgo.com/?q=%s",           // the full JavaScript site
  bing: "https://www.bing.com/search?q=%s",
  brave: "https://search.brave.com/search?q=%s",
};
const ACCENTS = { lime: "#b6ff3c", cyan: "#3cd8ff", violet: "#a78bfa", amber: "#ffb43c" };
const MAX_FAVS = 5;

const state = {
  settings: { engine: "duckduckgo", accent: "lime", wisp: "auto", icons: true, ...LS.get("settings", {}) },
  bookmarks: LS.get("bookmarks", []),
  history: LS.get("history", []),
  favorites: LS.get("favorites", []),
  tabs: [],
  active: null,
  controller: null,
  ready: false,
  engine: { phase: "starting", detail: "" },   // starting | ready | error
  wisp: { configured: undefined, mode: "" },             // undefined = checking, true | false, null = unknown
  pages: 0,
};
let tabSeq = 0;
// v2: the built-in Worker Wisp can't reach Cloudflare-hosted sites/CDNs (missing logos/images) and is slow,
// so existing installs on the old default ("") move to Auto once.
if (LS.get("settingsVer", 0) < 2) {
  if (!state.settings.wisp) state.settings.wisp = "auto";
  LS.set("settings", state.settings); LS.set("settingsVer", 2);
}

document.title = BRAND.name;
$("logo").textContent = BRAND.logo;
const brandEl = $("brand"); if (brandEl) brandEl.textContent = BRAND.name; // optional: the redesigned page has no #brand
document.documentElement.dataset.accent = state.settings.accent;

/* ---------- helpers ---------- */
function svgIcon(name) {
  const s = document.createElementNS(NS, "svg");
  const u = document.createElementNS(NS, "use");
  u.setAttribute("href", "#i-" + name);
  s.appendChild(u);
  return s;
}
function hueOf(str) { let h = 0; for (const c of str) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
function letterOf(str) { return (str || "?").replace(/^www\./, "").charAt(0).toUpperCase(); }
function hostOf(url) { try { return new URL(url).hostname; } catch { return url; } }
/* ---------- site logos ---------- */
// Real favicons instead of letter circles. Order: the page's own icon (loaded through the proxy), then
// DuckDuckGo's icon service (optional, Customize -> Site logos). Falls back to the letter circle.
const iconCache = new Map(); // host -> working src, or false
function makeLogo(el, host, pageIcon) {
  const h = (host || "").replace(/^www\./, "");
  el.textContent = letterOf(h);
  el.style.background = `hsl(${hueOf(h)} 70% 68%)`;
  const cands = [];
  if (pageIcon) cands.push(pageIcon);
  if (state.settings.icons && h) {
    cands.push(`https://icons.duckduckgo.com/ip3/${h}.ico`);
    cands.push(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(h)}&sz=64`);   // second source if the first is blocked or slow
  }
  const cached = iconCache.get(h);
  if (cached === false) return;
  if (cached) { cands.length = 0; cands.push(cached); }
  const tryNext = () => {
    const src = cands.shift();
    if (!src) { iconCache.set(h, false); return; }
    const img = new Image();
    img.alt = ""; img.decoding = "async"; img.referrerPolicy = "no-referrer";
    img.onload = () => {
      // Safari reports naturalWidth 0 for SVG icons that have no fixed size, so a real SVG must not be rejected here.
      if (img.naturalWidth < 2 && !/\.svg(\?|#|$)|^data:image\/svg/i.test(src)) return tryNext();
      iconCache.set(h, src);
      el.textContent = ""; el.style.background = "transparent"; el.classList.add("has-icon"); el.appendChild(img);
    };
    img.onerror = tryNext;
    img.src = src;
  };
  tryNext();
}

let toastTimer;
function toast(msg, ms = 3800) {
  const t = $("toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

/* ---------- URL handling (client-side validation) ---------- */
function toUrl(input) {
  const v = input.trim();
  if (!v) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return sanitize(v);
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?([\/?#].*)?$/i.test(v)) return sanitize("http://" + v);
  if (/^[^\s]+\.[a-z]{2,}(:\d+)?([\/?#].*)?$/i.test(v)) return sanitize("https://" + v);
  return (SEARCH[state.settings.engine] || SEARCH.duckduckgo).replace("%s", encodeURIComponent(v));
}
function sanitize(u) {
  try {
    const url = new URL(u);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    return url.toString();
  } catch { return null; }
}

/* ---------- engine status ---------- */
function renderStatus() {
  const { phase, detail } = state.engine;
  const wisp = state.wisp.configured;
  let cls = "pending", pill = "Starting", chip = "Starting engine", big = "Starting proxy engine…";
  let engineTxt = "Starting…";
  const modeTxt = { builtin: "Built-in (Worker)", origin: "External server", custom: state.wisp.host || "Custom server" }[state.wisp.mode] || "Configured";
  const wispTxt = wisp === true ? modeTxt : wisp === false ? "Not configured" : wisp === null ? "Unknown" : "Checking…";
  let note = "", noteWarn = false;

  if (phase === "ready") {
    if (wisp === false) {
      cls = ""; pill = "No backend"; chip = "Backend missing"; big = "Engine is ready, but there is no Wisp backend yet";
      note = "Pages won't load until a Wisp backend is connected. Add the WISP_ORIGIN secret to your Cloudflare Worker (see README → Setup).";
      noteWarn = true;
    } else {
      cls = "ok"; pill = "Engine ready"; chip = "Engine ready"; big = "Proxy engine is running";
    }
    engineTxt = "Ready";
  } else if (phase === "error") {
    cls = "err"; pill = "Engine offline"; chip = "Engine offline"; big = "Proxy engine failed to start";
    engineTxt = "Failed"; note = detail;
  }

  for (const id of ["engine-pill", "status-chip"]) $(id).querySelector(".dot").className = "dot " + cls;
  $("engine-pill-text").textContent = pill;
  $("status-chip-text").textContent = chip;
  $("rep-big").textContent = big;
  $("rep-engine").textContent = engineTxt;
  $("rep-wisp").textContent = wispTxt;
  $("rep-pages").textContent = String(state.pages);
  const n = $("rep-note");
  n.hidden = !note; n.textContent = note; n.classList.toggle("warn", noteWarn);
  $("rep-retry").hidden = phase !== "error";
  // The report starts collapsed; open it by itself when something needs attention.
  if (phase === "error" || (phase === "ready" && wisp === false)) { $("report-toggle").setAttribute("aria-expanded", "true"); $("report-body").hidden = false; }
}
function setEngine(phase, detail = "") { state.engine = { phase, detail }; renderStatus(); }

function withTimeout(promise, ms, msg) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(msg)), ms); })])
    .finally(() => clearTimeout(t));
}

const validWisp = (u) => /^wss?:\/\/[^\s]+$/i.test(u);
const normWisp = (u) => (u.endsWith("/") ? u : u + "/");
function customWisp() {
  const u = (state.settings.wisp || "").trim();
  return u && u !== "auto" && validWisp(u) ? normWisp(u) : "";
}
state.wispList = [];
state.wispUsed = "";
// Default cache mode on purpose: index.html preloads this file, and a no-store fetch ignores the preload
// (the file was downloaded twice on every start).
const wispListReady = fetch("/wisp-servers.json").then((r) => r.json())
  .then((a) => { state.wispList = (Array.isArray(a) ? a : []).filter(validWisp); }).catch(() => {});

// Opens a websocket and resolves with latency in ms once the server's first Wisp packet arrives, else null.
// `cancel` (optional) is an array; a function that aborts this probe is pushed onto it.
function probeWisp(url, ms = 6000, cancel) {
  return new Promise((resolve) => {
    const t0 = performance.now(); let ws, done = false;
    const end = (ok) => { if (done) return; done = true; clearTimeout(timer); try { ws.close(); } catch {} resolve(ok ? Math.round(performance.now() - t0) : null); };
    // Mobile Safari/Chrome need a slightly longer handshake; callers can still override ms.
    const timer = setTimeout(() => end(false), ms);
    if (cancel) cancel.push(() => end(false));
    try {
      // No subprotocol: some public Wisp endpoints reject unexpected ones, especially on iOS.
      ws = new WebSocket(url);
    } catch { return end(false); }
    ws.binaryType = "arraybuffer";
    // A real Wisp server's first packet is CONTINUE (0x03) or INFO (0x05). Anything else (an HTML page, a text
    // error) is not a usable server, and picking it made pages fail even though "Engine ready" showed.
    ws.onmessage = (ev) => {
      if (typeof ev.data === "string" || !ev.data) return end(false);
      const d = new Uint8Array(ev.data);
      end(d.length >= 5 && (d[0] === 0x03 || d[0] === 0x05));
    };
    ws.onerror = ws.onclose = () => end(false);
  });
}
// Server choice lives in wisp-picker.js: staged probing (not every listed server at once), remembered
// measurements, and a winner that only changes when another server is clearly faster.
const picker = window.HaloWispPicker.create({ store: LS, probe: probeWisp });

// /healthz is fetched once and shared by startup (is your own backend configured?) and the connection report.
let healthzP = null;
const getHealth = (fresh) => (!fresh && healthzP) ||
  (healthzP = fetch("/healthz", { cache: "no-store" }).then((r) => r.json()).catch(() => null));

async function checkWisp(fresh) {
  if (state.wispUsed) { state.wisp = { configured: true, mode: "custom", host: hostOf(state.wispUsed) }; renderStatus(); return; }
  const j = await getHealth(fresh);
  state.wisp = j ? { configured: Boolean(j.wisp), mode: j.mode || "" } : { configured: null, mode: "" };
  renderStatus();
}

// Warm-up: while the user reads the start page, open the Wisp socket and a TLS session to the sites they use
// (search engine, favorites, most-visited) by fetching each site's tiny /robots.txt through the proxy, so the
// first real visit skips the cold start. Re-runs when the app comes back to the foreground. Skipped on Data Saver.
let lastWarm = 0;
function warmHosts() {
  const hosts = new Set();
  const add = (u) => { try { const x = new URL(u); if (/^https?:$/.test(x.protocol)) hosts.add(x.origin); } catch {} };
  // Seed heavy sites first so TLS + Wisp streams are ready before the user navigates.
  if (!IS_PHONE) add("https://www.youtube.com/");   // phones are sent to m.youtube.com
  add("https://m.youtube.com/");
  add("https://www.google.com/");
  add("https://i.ytimg.com/");
  add("https://yt3.ggpht.com/");
  add("https://www.gstatic.com/");
  add("https://fonts.gstatic.com/");
  add("https://icons.duckduckgo.com/");
  add((SEARCH[state.settings.engine] || SEARCH.duckduckgo).replace("%s", ""));
  state.favorites.forEach((f) => add(f.url));
  const count = {};
  for (const h of state.history.slice(0, 150)) { try { const o = new URL(h.url).origin; count[o] = (count[o] || 0) + 1; } catch {} }
  Object.keys(count).sort((a, b) => count[b] - count[a]).forEach(add);
  return [...hosts].slice(0, IS_TOUCH ? 3 : 12);   // phones/tablets: more hidden loads would compete with the page the user opens
}
const warmFrames = new Set();
function cancelWarm() { for (const f of warmFrames) { try { f.remove(); } catch {} } warmFrames.clear(); }
function warmOne(origin) {
  try {
    if (state.tabs.some((t) => t.loading)) return;   // a real page is loading: leave the connection to it
    const ifr = document.createElement("iframe");
    warmFrames.add(ifr);
    ifr.setAttribute("aria-hidden", "true"); ifr.tabIndex = -1;
    ifr.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
    document.body.appendChild(ifr);
    const done = () => { warmFrames.delete(ifr); try { ifr.remove(); } catch {} };
    ifr.addEventListener("load", () => setTimeout(done, 150));
    setTimeout(done, 8000);
    // robots.txt is tiny and always present — opens the Wisp stream + TLS to that origin.
    state.controller.createFrame(ifr).go(origin + "/robots.txt");
  } catch {}
}
function warmUp() {
  if (!state.ready || (navigator.connection && navigator.connection.saveData)) return;
  lastWarm = Date.now();
  // Fire the first six almost immediately so YouTube/Google/CDN streams exist before navigation.
  warmHosts().forEach((origin, i) => setTimeout(() => warmOne(origin), i < 6 ? i * 50 : 300 + i * 200));
}
// Soft reconnect: when the tab returns from background (common on iOS Safari / Android Chrome),
// re-warm the Wisp socket and, if the engine looks dead, try a quiet recovery.
let lastReconnect = 0;
async function softReconnect() {
  if (!state.ready || Date.now() - lastReconnect < 8000) return;
  lastReconnect = Date.now();
  // Quick liveness probe of the current Wisp endpoint; if it fails, clear the stored winner so
  // the next full start (or manual retry) races again. Desktop path is unchanged when healthy.
  const url = state.wispUsed || ((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/wisp/");
  const ok = await probeWisp(url, 4500);
  if (ok !== null) {
    warmUp();
    return;
  }
  // Current server is silent. Forget the cached winner so a later initProxy picks a live one.
  try {
    const best = LS.get("wispBest", null);
    if (best && best.url === state.wispUsed) LS.set("wispBest", null);
  } catch {}
  if (state.pages === 0) {
    // No open pages: safe to rebuild the transport without disrupting the user.
    state.ready = false;
    setEngine("starting", "Reconnecting…");
    await initProxy();
  } else {
    toast("Connection to the proxy server dropped. Reload a tab or open Connection report to recover.");
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  if (Date.now() - lastWarm > 45000) warmUp();
  // Mobile browsers often kill idle WebSockets when backgrounded; attempt a soft recovery.
  if (Date.now() - lastWarm > 20000) softReconnect();
});

// Online event: network restored after offline (airplane mode, captive portal, etc.).
window.addEventListener("online", () => {
  if (state.ready) softReconnect();
  else if (state.engine.phase === "error") {
    toast("Network is back. Retrying the proxy engine…");
    initProxy().then(() => checkWisp(true));
  }
});

/* Safari and Chrome stop idle service workers; the worker then forgets which tabs are open. It tells every page
   ($controller$swrevive) and each page must re-register its controller. Without this, images, icons and API calls
   of an open page (YouTube on iPhone) start failing a few seconds after load. Same approach as Lumen. */
async function reviveController() {
  const c = state.controller;
  if (!c || typeof c.setupMessagePort !== "function") return;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    const w = (reg && reg.active) || navigator.serviceWorker.controller;
    if (!w) return;
    c.serviceWorkerController = w;
    c.setupMessagePort();
  } catch (e) { console.warn("HALO: controller revive failed", e); }
}
try { navigator.serviceWorker.startMessages && navigator.serviceWorker.startMessages(); } catch {}
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.addEventListener("message", (e) => { if (e.data && e.data.$controller$swrevive) reviveController(); });
  // While a site is open, poke the worker so the browser doesn't stop it, and re-register after the app was in the background.
  setInterval(() => {
    if (document.visibilityState !== "visible" || !state.pages) return;
    try { navigator.serviceWorker.controller && navigator.serviceWorker.controller.postMessage({ halo: "ping" }); } catch {}
  }, 10000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && state.ready) reviveController(); });
}

// A failed start (flaky network, service worker still installing) is retried twice before the error is shown.
async function initProxy() {
  for (let i = 0; i < 3; i++) {
    await initProxyOnce();
    if (state.ready) return;
    if (i < 2) await new Promise((r) => setTimeout(r, 1200 * (i + 1)));
  }
  if (!state.ready && pendingNav) { const p = pendingNav; pendingNav = null; p.tab.loading = false; endProgress(); render(); toast("The proxy engine is offline. Open the connection report for details."); }
}
async function initProxyOnce() {
  let step = "Checking browser support";
  setEngine("starting");
  try {
    if (!("serviceWorker" in navigator)) throw new Error("This browser blocks service workers (HTTPS is required).");
    step = "Loading proxy files";
    if (!(window.$scramjetController && window.$scramjetController.Controller))
      throw new Error("/controller/controller.api.js did not load. Redeploy so the build copies the proxy files into public/.");
    if (!(window.LibcurlTransport && window.LibcurlTransport.LibcurlClient))
      throw new Error("/libcurl/index.js did not load. Redeploy so the build copies the proxy files into public/.");

    // Register the service worker and pick the Wisp server at the same time (both used to run one after the other).
    step = "Registering service worker";
    const swP = (async () => {
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
      await withTimeout(navigator.serviceWorker.ready, 15000, "The service worker never became active.");
      return navigator.serviceWorker.controller || reg.active;
    })();
    const wispP = (async () => {
      await wispListReady;
      const own = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/wisp/";
      state.wispUsed = "";
      if (state.settings.wisp === "auto") {
        // Prefer a real external Wisp. Built-in Worker Wisp often cannot load logos/CDNs or YouTube players.
        // A stored winner is used instantly, so don't wait for /healthz first (that wait was up to 1.8 s on every start).
        const best = LS.get("wispBest", null);
        const haveBest = best && state.wispList.includes(best.url) && Date.now() - best.at < 24 * 3600e3;
        const j = haveBest ? null : await withTimeout(getHealth(), 1800, "healthz timeout").catch(() => null);
        const ownBackend = Boolean(j && j.mode === "origin");
        const urls = ownBackend ? [own, ...state.wispList] : state.wispList.slice();
        let pick = await picker.choose(urls, { prefer: ownBackend ? [own] : [] });
        // Second chance: public servers can be slow on mobile; one more full race before falling back to built-in.
        if (!pick?.url && state.wispList.length) {
          try { LS.set("wispBest", null); } catch {}
          pick = await picker.choose(state.wispList, { prefer: [] });
        }
        if (pick?.url) {
          state.wispUsed = pick.url === own ? "" : pick.url;
          if (pick.source === "cached" && pick.url !== own) {
            picker.verify(pick.url).then((ok) => {
              if (ok) return;
              if (state.pages === 0) location.reload(); else toast("Your Wisp server stopped answering. Reload to pick another.");
            });
          }
          if (pick.needsRecheck) picker.recheck(urls);
        } else {
          toast("No external Wisp answered. Logos and YouTube players may fail until one is online or you set WISP_ORIGIN.");
        }
      } else state.wispUsed = customWisp();
      return state.wispUsed || own;
    })();
    const [sw, wisp] = await Promise.all([swP, wispP]);
    step = "Creating controller";
    const { Controller } = window.$scramjetController;
    const transport = new window.LibcurlTransport.LibcurlClient({ wisp });
    // Use Scramjet defaults: no Turbo flags or experimental compatibility trade-offs.
    // prefix is the controller's default, stated so sw.js can recognise proxied requests (see SJ_PREFIX there).
    const controller = new Controller({ serviceworker: sw, transport, config: { prefix: "/~/sj/" } });
    await withTimeout(controller.wait(), 15000, "The controller did not respond within 15 seconds.");

    state.controller = controller;
    state.ready = true;
    setEngine("ready");
    if (pendingNav) { const p = pendingNav; pendingNav = null; if (state.tabs.includes(p.tab)) { p.tab.loading = false; navigate(p.tab, p.input, p.title); } }
    else warmUp();
  } catch (err) {
    console.error(err);
    state.ready = false;
    setEngine("error", `${step}: ${(err && err.message) || err}`);
  }
}

/* ---------- tabs ---------- */
// Creating an iframe costs ~30 ms, which made "new tab" feel slow. One blank spare is kept ready
// (built while the browser is idle), so a new tab or Home reset just takes it.
let spareFrame = null;
const whenIdle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 2000 }) : setTimeout(fn, 200));
function buildFrame() {
  const iframe = document.createElement("iframe");
  // YouTube, Google media, and many games need these feature policies (see buildAllow in boot.js).
  iframe.setAttribute("allowfullscreen", "");
  // Helps some media elements and cross-origin embeds on iOS Safari.
  iframe.setAttribute("referrerpolicy", "no-referrer-when-downgrade");
  $("frames").appendChild(iframe);
  return iframe;
}
function makeIframe(id) {
  const iframe = spareFrame || buildFrame();
  spareFrame = null;
  iframe.setAttribute("allow", buildAllow(LS.get("permsOff", [])));   // applied at the frame's first navigation
  iframe.dataset.tab = id;
  whenIdle(() => { if (!spareFrame) spareFrame = buildFrame(); });
  return iframe;
}
function newTab(url) {
  const id = ++tabSeq;
  const tab = { id, iframe: makeIframe(id), title: "New Tab", url: "", frame: null, loading: false, icon: "", games: false, movies: false };
  state.tabs.push(tab);
  activate(id);
  if (url) navigate(tab, url);
  return tab;
}
function currentTab() { return state.tabs.find((t) => t.id === state.active); }
function activate(id) {
  state.active = id;
  for (const t of state.tabs) t.iframe.classList.toggle("active", t.id === id);
  render();
}
function closeTab(id) {
  const i = state.tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  window.dispatchEvent(new CustomEvent("halo:tabclosed", { detail: { url: state.tabs[i].url, title: state.tabs[i].title } }));
  state.tabs[i].iframe.remove();
  state.tabs.splice(i, 1);
  if (state.tabs.length === 0) return newTab();
  if (state.active === id) activate(state.tabs[Math.max(0, i - 1)].id);
  else render();
}
function resetTab(tab) {
  const fresh = makeIframe(tab.id);
  tab.iframe.remove();
  tab.iframe = fresh;
  tab.frame = null; tab.url = ""; tab.title = "New Tab"; tab.loading = false; tab.icon = ""; tab.games = false; tab.movies = false; tab.ai = false;
  fresh.classList.toggle("active", tab.id === state.active);
  endProgress();
  render();
}

function normalizeNavUrl(url) {
  // Mobile YouTube players are more reliable on m.youtube.com through rewriting proxies.
  try {
    const u = new URL(url);
    // Phones only: tablets (iPad) get the full site, and touch-screen laptops are not "mobile".
    if (IS_PHONE && /(^|\.)youtube\.com$/i.test(u.hostname) && u.hostname !== "m.youtube.com") {
      u.hostname = "m.youtube.com";
      return u.toString();
    }
  } catch {}
  return url;
}
let pendingNav = null;
function navigate(tab, input, title) {
  if (!tab) return;
  if (runCommand(input)) return;
  let url = toUrl(input);
  if (!url) { toast("That address isn't valid. Only http and https are supported."); return; }
  url = normalizeNavUrl(url);
  if (!state.ready) {
    if (state.engine.phase === "starting") {
      // Don't make the person retry: remember the page and open it the moment the engine is ready.
      pendingNav = { tab, input, title };
      tab.loading = true; tab.url = url; tab.title = title || hostOf(url); render(); startProgress();
      return;
    }
    toast("The proxy engine is offline. Open the connection report for details.");
    return;
  }
  cancelWarm();
  try {
    if (!tab.frame) {
      tab.frame = state.controller.createFrame(tab.iframe);
      tab.iframe.addEventListener("load", () => onFrameLoad(tab));
    }
    tab.games = false; tab.movies = false; tab.ai = false; tab.rewrote = false;
    tab.loading = true;
    tab.url = url;
    tab.title = title || hostOf(url);
    render();
    startProgress();
    // Watchdog: a page that never finishes must not leave the tab spinning forever.
    clearTimeout(tab.watchdog);
    tab.watchdog = setTimeout(() => { if (tab.loading) { tab.loading = false; endProgress(); render(); toast("This page is taking too long. Try reloading it."); } }, 45000);
    const before = tab.iframe.contentDocument;
    tab.frame.go(url);
    watchPaint(tab, before);
  } catch (err) {
    console.error(err);
    tab.loading = false; endProgress(); render();
    toast("Couldn't open that page: " + ((err && err.message) || err));
  }
}

// "Connecting..." screen. Stage 1 "Connecting" = engine starting or request sent; stage 2 "Loading" = the site's
// document has started arriving. Hidden as soon as the page has content.
let flShown = "";
function renderLoading(tab) {
  const el = $("frame-loading");
  const waiting = !!(tab && !tab.frame && tab.loading);                       // queued until the engine is ready
  const on = !!(tab && tab.loading && (tab.frame ? tab.painted === false : waiting));
  el.classList.toggle("on", on);
  if (!on) return;
  const stage = waiting || tab.stage !== "loading" ? "Connecting" : "Loading";
  const sub = waiting && !tab.url ? "Starting engine" : hostOf(tab.url || "").replace(/^www\./, "");
  const key = stage + "|" + sub;
  if (key === flShown) return;
  flShown = key;
  $("fl-text").firstChild.nodeValue = stage;
  $("fl-sub").textContent = sub;
}
// Hides the loading splash as soon as the new page has content, instead of waiting for the slow "load" event
// (which on sites like YouTube waits for every image and script).
function watchPaint(tab, before) {
  clearInterval(tab.paintTimer);
  const t0 = Date.now();
  tab.painted = false; tab.stage = "connecting";
  tab.paintTimer = setInterval(() => {
    let ready = false, started = false;
    try { const d = tab.iframe.contentDocument; started = !!(d && d !== before); ready = !!(started && d.readyState !== "loading" && d.body && d.body.childElementCount > 0); } catch { started = ready = true; }
    if (started && tab.stage !== "loading") { tab.stage = "loading"; render(); }
    // Show the screen for at least ~350 ms so a fast (cached) page doesn't flash it.
    if ((ready && Date.now() - t0 > 350) || Date.now() - t0 > 20000 || !tab.loading) { clearInterval(tab.paintTimer); tab.painted = true; render(); }
  }, 120);
}
function realUrl(tab) {
  try { const u = tab.frame && tab.frame.url; return u ? String(u) : tab.url; } catch { return tab.url; }
}
function onFrameLoad(tab) {
  clearTimeout(tab.watchdog);
  clearInterval(tab.paintTimer);
  tab.loading = false;
  tab.url = realUrl(tab);
  try {
    const doc = tab.iframe.contentDocument;
    // jsDelivr can serve game .html files as text/plain, which would show the source code instead of the game.
    // Best effort: re-write that text into a real document (with a <base> so relative files still load).
    if (doc && doc.contentType === "text/plain" && isJsdelivrHtml(tab.url) && !tab.rewrote && doc.body && doc.body.textContent) {
      tab.rewrote = true;
      const src = doc.body.textContent, at = tab.url;
      doc.open(); doc.write(prepareHtml(src, at)); doc.close();
    }
    if (doc && doc.title) tab.title = doc.title;
    const link = doc && (doc.querySelector('link[rel~="icon" i], link[rel="shortcut icon" i]') || doc.querySelector('link[rel~="apple-touch-icon" i], link[rel~="apple-touch-icon-precomposed" i]'));
    tab.icon = link && link.href ? link.href : "";
  } catch {}
  if (tab.url) { addHistory(tab.url, tab.title); state.pages++; renderStatus(); }
  endProgress();
  render();
}

/* ---------- rendering ---------- */
const groupColor = (g) => "hsl(" + [...g].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7) + " 70% 60%)";
function render() {
  const bar = $("tabs");
  bar.textContent = "";
  const sideTabs = $("side-tabs");
  if (sideTabs) sideTabs.textContent = "";
  for (const t of state.tabs) {
    const side = document.createElement("div");
    side.className = "side-tab" + (t.id === state.active ? " active" : "");
    side.setAttribute("role", "button"); side.tabIndex = 0; side.title = t.title || "New tab";
    const sIcon = svgIcon("globe");
    const sTitle = document.createElement("span"); sTitle.className = "side-tab-title"; sTitle.textContent = (t.group ? t.group + " · " : "") + (t.title || "New tab");
    const sClose = document.createElement("button"); sClose.type = "button"; sClose.className = "side-tab-x";
    sClose.setAttribute("aria-label", "Close tab"); sClose.appendChild(svgIcon("x"));
    sClose.onclick = (e) => { e.stopPropagation(); closeTab(t.id); };
    side.append(sIcon, sTitle, sClose);
    side.onclick = () => activate(t.id);
    side.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(t.id); } };
    if (t.group) side.style.boxShadow = "inset 3px 0 0 " + groupColor(t.group);
    if (sideTabs) sideTabs.appendChild(side);
    const el = document.createElement("div");
    el.className = "tab" + (t.id === state.active ? " active" : "");
    el.setAttribute("role", "tab");
    el.setAttribute("aria-selected", String(t.id === state.active));
    const fav = document.createElement("span");
    fav.className = "fav";
    if (t.frame) makeLogo(fav, hostOf(t.url), t.icon);
    else fav.textContent = letterOf(BRAND.logo);
    const title = document.createElement("span");
    title.className = "t";
    title.textContent = (t.group ? t.group + " · " : "") + (t.loading ? "Loading… " : "") + t.title;
    if (t.group) el.style.boxShadow = "inset 0 2px 0 " + groupColor(t.group);
    const x = document.createElement("button");
    x.className = "x"; x.setAttribute("aria-label", "Close tab"); x.appendChild(svgIcon("x"));
    x.onclick = (e) => { e.stopPropagation(); closeTab(t.id); };
    el.append(fav, title, x);
    el.onclick = () => activate(t.id);
    bar.appendChild(el);
  }
  const tab = currentTab();
  const startPage = !(tab && (tab.frame || tab.games || tab.movies || tab.ai));
  $("newtab").classList.toggle("hidden", !startPage);
  $("wall").classList.toggle("on", startPage);
  renderLoading(tab);
  $("ai").classList.toggle("hidden", !(tab && tab.ai && !tab.frame));
  $("side-ai").classList.toggle("active", !!(tab && tab.ai && !tab.frame));
  $("open-ai").classList.toggle("on", !!(tab && tab.ai && !tab.frame));
  $("games").classList.toggle("hidden", !(tab && tab.games && !tab.frame));
  $("movies").classList.toggle("hidden", !(tab && tab.movies && !tab.frame));
  $("side-movies").classList.toggle("active", !!(tab && tab.movies && !tab.frame));
  $("open-games").classList.toggle("on", !!(tab && tab.games && !tab.frame));
  const sideGames = $("side-games");
  if (sideGames) sideGames.classList.toggle("active", !!(tab && tab.games && !tab.frame));
  const sideHome = $("side-home");
  if (sideHome) sideHome.classList.toggle("active", !!(tab && !tab.frame && !tab.games && !tab.movies && !tab.ai));
  if (document.activeElement !== $("url")) $("url").value = tab && tab.frame ? tab.url : "";
  $("bookmark").classList.toggle("on", !!(tab && state.bookmarks.some((b) => b.url === tab.url)));
  $("back").disabled = $("forward").disabled = $("reload").disabled = !(tab && tab.frame);
  renderFavs();
}

let progTimer;
function startProgress() {
  const p = $("progress");
  p.classList.add("on"); p.style.width = "15%";
  clearInterval(progTimer);
  progTimer = setInterval(() => {
    const w = parseFloat(p.style.width);
    if (w < 85) p.style.width = w + (90 - w) * 0.1 + "%";
  }, 250);
}
function endProgress() {
  const p = $("progress");
  clearInterval(progTimer);
  p.style.width = "100%";
  setTimeout(() => { p.classList.remove("on"); p.style.width = "0"; }, 350);
}

/* ---------- favorites ---------- */
function renderFavs() {
  const grid = $("favs");
  grid.textContent = "";

  const addSlot = document.createElement("div");
  addSlot.className = "fav-slot";
  const add = document.createElement("button");
  add.className = "fav-tile"; add.setAttribute("aria-label", "Add favorite"); add.appendChild(svgIcon("plus"));
  add.onclick = openFavDialog;
  const addLabel = document.createElement("span");
  addLabel.className = "fav-label"; addLabel.textContent = "Add Favorite";
  addSlot.append(add, addLabel);
  grid.appendChild(addSlot);

  for (let i = 0; i < MAX_FAVS; i++) {
    const fav = state.favorites[i];
    const slot = document.createElement("div");
    slot.className = "fav-slot";
    const tile = document.createElement(fav ? "button" : "div");
    tile.className = "fav-tile" + (fav ? "" : " empty");
    const label = document.createElement("span");
    label.className = "fav-label";
    if (fav) {
      const letter = document.createElement("span");
      letter.className = "letter";
      makeLogo(letter, hostOf(fav.url));
      if (!letter.textContent) letter.textContent = letterOf(fav.title || hostOf(fav.url));
      tile.appendChild(letter);
      tile.onclick = () => navigate(currentTab(), fav.url);
      label.textContent = fav.title || hostOf(fav.url);
      const del = document.createElement("button");
      del.className = "fav-del"; del.setAttribute("aria-label", "Remove favorite"); del.appendChild(svgIcon("x"));
      del.onclick = (e) => { e.stopPropagation(); state.favorites.splice(i, 1); LS.set("favorites", state.favorites); renderFavs(); };
      slot.append(tile, label, del);
    } else {
      slot.append(tile, label);
    }
    grid.appendChild(slot);
  }
}
function openFavDialog() {
  if (state.favorites.length >= MAX_FAVS) { toast(`You can keep ${MAX_FAVS} favorites. Remove one to add another.`); return; }
  $("fav-name").value = ""; $("fav-url").value = "";
  $("fav-dialog").showModal();
  $("fav-url").focus();
}
$("fav-cancel").onclick = () => $("fav-dialog").close();
$("fav-form").onsubmit = (e) => {
  e.preventDefault();
  const raw = $("fav-url").value.trim();
  const url = sanitize(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : "https://" + raw);
  if (!url) { toast("That address isn't valid."); return; }
  const title = $("fav-name").value.trim() || hostOf(url).replace(/^www\./, "");
  state.favorites.push({ title, url });
  LS.set("favorites", state.favorites);
  $("fav-dialog").close();
  renderFavs();
};

/* ---------- history / bookmarks / settings ---------- */
function addHistory(url, title) {
  if (LS.get("private", false)) return;
  if (state.history[0] && state.history[0].url === url) return;
  state.history.unshift({ url, title: title || url, at: Date.now() });
  state.history = state.history.slice(0, 500);
  LS.set("history", state.history);
}
function toggleBookmark() {
  const tab = currentTab();
  if (!tab || !tab.frame || !tab.url) return;
  const i = state.bookmarks.findIndex((b) => b.url === tab.url);
  if (i >= 0) state.bookmarks.splice(i, 1);
  else state.bookmarks.unshift({ url: tab.url, title: tab.title });
  LS.set("bookmarks", state.bookmarks);
  render();
}

function openPanel(kind) {
  const panel = $("panel"), body = $("panel-body");
  $("panel-title").textContent = { bookmarks: "Bookmarks", history: "History", settings: "Customize" }[kind];
  body.textContent = "";
  const list = (items, emptyMsg, onDelete) => {
    if (!items.length) { const d = document.createElement("div"); d.className = "empty"; d.textContent = emptyMsg; body.appendChild(d); return; }
    for (const it of items) {
      const row = document.createElement("div"); row.className = "row";
      const main = document.createElement("div"); main.className = "main";
      const b = document.createElement("b"); b.textContent = it.title || it.url;
      const s = document.createElement("small"); s.textContent = it.url;
      main.append(b, s);
      row.appendChild(main);
      if (onDelete) {
        const del = document.createElement("button"); del.className = "ibtn sm"; del.appendChild(svgIcon("x"));
        del.setAttribute("aria-label", "Remove");
        del.onclick = (e) => { e.stopPropagation(); onDelete(it); openPanel(kind); };
        row.appendChild(del);
      }
      row.onclick = () => { navigate(currentTab(), it.url); panel.hidden = true; };
      body.appendChild(row);
    }
  };
  if (kind === "bookmarks") list(state.bookmarks, "No bookmarks yet.", (it) => { state.bookmarks = state.bookmarks.filter((b) => b !== it); LS.set("bookmarks", state.bookmarks); render(); });
  if (kind === "history") {
    const clear = document.createElement("button"); clear.className = "btn ghost"; clear.textContent = "Clear history";
    clear.onclick = () => { state.history = []; LS.set("history", []); openPanel("history"); };
    body.appendChild(clear);
    list(state.history, "No history yet.");
  }
  if (kind === "settings") {
    const wallHost = document.createElement("div"); body.appendChild(wallHost);
    import("/js/wallpapers.js").then((m) => wallHost.replaceWith(m.wallpaperField({ LS, toast }))).catch(() => {});
    const f1 = document.createElement("div"); f1.className = "field";
    const l1 = document.createElement("label"); l1.textContent = "Search engine";
    const sel = document.createElement("select");
    for (const k of Object.keys(SEARCH)) { const o = document.createElement("option"); o.value = k; o.textContent = k; o.selected = state.settings.engine === k; sel.appendChild(o); }
    sel.onchange = () => { state.settings.engine = sel.value; LS.set("settings", state.settings); };
    f1.append(l1, sel); body.appendChild(f1);

    const f2 = document.createElement("div"); f2.className = "field";
    const l2 = document.createElement("label"); l2.textContent = "Accent colour";
    const sw = document.createElement("div"); sw.className = "swatches";
    for (const [name, hex] of Object.entries(ACCENTS)) {
      const b = document.createElement("button"); b.className = "swatch"; b.style.background = hex; b.title = name;
      b.setAttribute("aria-label", name); b.setAttribute("aria-pressed", String(state.settings.accent === name));
      b.onclick = () => {
        state.settings.accent = name; LS.set("settings", state.settings);
        document.documentElement.dataset.accent = name;
        for (const x of sw.children) x.setAttribute("aria-pressed", String(x === b));
      };
      sw.appendChild(b);
    }
    f2.append(l2, sw); body.appendChild(f2);

    const f2b = document.createElement("div"); f2b.className = "field";
    const l2b = document.createElement("label"); l2b.textContent = "Site logos";
    const cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = state.settings.icons !== false;
    const cbl = document.createElement("small"); cbl.style.color = "var(--muted)";
    cbl.textContent = "Fetch tab and favorite logos from DuckDuckGo's (or Google's) icon service when a page doesn't supply one. This sends the site name (not the page) directly, outside the proxy.";
    cb.onchange = () => { state.settings.icons = cb.checked; LS.set("settings", state.settings); iconCache.clear(); render(); };
    f2b.append(l2b, cb, cbl); body.appendChild(f2b);


    const f3 = document.createElement("div"); f3.className = "field";
    const l3 = document.createElement("label"); l3.textContent = "Wisp server";
    const sel3 = document.createElement("select");
    const cur = state.settings.wisp || "";
    const curKey = (cur === "" || cur === "auto" || state.wispList.includes(cur)) ? cur : "custom";
    const opts = [["auto", "Auto (fastest listed server)"], ["", "Built-in (this site, limited)"],
      ...state.wispList.map((u) => [u, hostOf(u)]), ["custom", "Custom address…"]];
    for (const [v, label] of opts) { const o = document.createElement("option"); o.value = v; o.textContent = label; o.selected = v === curKey; sel3.appendChild(o); }
    const inp = document.createElement("input"); inp.type = "url"; inp.placeholder = "wss://your-wisp-server.example/wisp/";
    inp.value = curKey === "custom" ? cur : ""; inp.autocomplete = "off"; inp.spellcheck = false; inp.hidden = curKey !== "custom";
    sel3.onchange = () => { inp.hidden = sel3.value !== "custom"; };
    const out = document.createElement("small"); out.style.whiteSpace = "pre-wrap"; out.style.color = "var(--muted)";
    const test = document.createElement("button"); test.className = "btn ghost"; test.textContent = "Test listed servers";
    test.onclick = async () => {
      if (!state.wispList.length) { out.textContent = "No servers in wisp-servers.json."; return; }
      test.disabled = true; out.textContent = "Testing…";
      const res = await Promise.all(state.wispList.map(async (u) => [u, await probeWisp(u)]));
      res.sort((a, b) => (a[1] ?? 1e9) - (b[1] ?? 1e9));
      out.textContent = res.map(([u, ms]) => (ms === null ? "✗ " : "✓ ") + hostOf(u) + (ms === null ? "" : " · " + ms + " ms")).join("\n");
      test.disabled = false;
    };
    const save = document.createElement("button"); save.className = "btn ghost"; save.textContent = "Save and reload";
    save.onclick = () => {
      const v = sel3.value === "custom" ? inp.value.trim() : sel3.value;
      if (sel3.value === "custom" && !validWisp(v)) { toast("Use a ws:// or wss:// address."); return; }
      if (/^ws:\/\//i.test(v) && location.protocol === "https:" && !/^ws:\/\/(localhost|127\.0\.0\.1)/i.test(v)) { toast("This page is HTTPS, so the server must be wss://."); return; }
      state.settings.wisp = v; LS.set("settings", state.settings); location.reload();
    };
    const note = document.createElement("small"); note.style.color = "var(--muted)";
    note.textContent = "Third-party servers see which hosts you connect to (HTTPS content stays encrypted in your browser) and can be slow, blocked or vanish.";
    f3.append(l3, sel3, inp, test, out, save, note); body.appendChild(f3);

    const reset = document.createElement("button"); reset.className = "btn ghost"; reset.textContent = "Reset proxy engine";
    reset.onclick = async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); try { for (const k of await caches.keys()) if (k.startsWith("halo-")) await caches.delete(k); } catch {} location.reload(); };
    body.appendChild(reset);
  }
  panel.hidden = false;
}

/* ---------- games ---------- */
// Every game opens through the proxy, the same way as typing its address in the bar.
const games = createGamesUI({
  root: $("games"), LS, svgIcon, toast,
  onOpen: (game, url) => { const t = currentTab(); if (t) navigate(t, url, game.name); },
});
function openMovies() {
  // Built-in Cinema catalog removed: Movies opens aether.st through the proxy.
  let tab = currentTab();
  if (!tab) tab = newTab();
  navigate(tab, "https://aether.st/", "Movies");
}
function openAI() {
  let tab = currentTab();
  if (!tab || tab.frame) tab = newTab();
  tab.games = false; tab.movies = false; tab.ai = true; tab.title = "HALO AI";
  const f = $("ai-frame"); if (!f.getAttribute("src")) f.src = "/ai.html";   // loaded once, then kept alive
  render();
}
function openGames(query) {
  let tab = currentTab();
  if (!tab || tab.frame) tab = newTab();   // keep the page or game that is running in its own tab
  tab.games = true; tab.movies = false; tab.ai = false; tab.title = "Games";
  render();
  games.show(typeof query === "string" ? query : undefined);
}

// Address-bar commands (also work from the new-tab search box, favorites and bookmarks): halo//games [search]
function runCommand(input) {
  const cmd = parseCommand(input);
  if (!cmd) return false;
  if (cmd.name === "games") openGames(cmd.arg);
  else if (cmd.name === "movies" || cmd.name === "cinema") openMovies();
  else if (cmd.name === "ai") openAI();
  else toast("Unknown command. Try halo//games, halo//movies or halo//ai");
  return true;
}

/* ---------- wiring ---------- */
$("new-tab").onclick = () => newTab();
$("side-newtab").onclick = () => newTab();
$("side-home").onclick = () => { const t = currentTab(); if (t) resetTab(t); };
$("side-games").onclick = () => openGames();
$("side-movies").onclick = () => openMovies();
$("side-ai").onclick = () => openAI();
$("open-ai").onclick = () => openAI();
$("side-bookmarks").onclick = () => openPanel("bookmarks");
$("side-history").onclick = () => openPanel("history");
$("side-settings").onclick = () => openPanel("settings");
$("side-privacy").onclick = () => openPanel("settings");
const setCollapsed = (on) => { $("sidebar").classList.toggle("collapsed", on); $("side-collapse").setAttribute("aria-label", on ? "Expand sidebar" : "Collapse sidebar"); LS.set("sidebarCollapsed", on); };
$("side-collapse").onclick = () => setCollapsed(!$("sidebar").classList.contains("collapsed"));
setCollapsed(LS.get("sidebarCollapsed", false));
$("url-form").onsubmit = (e) => { e.preventDefault(); navigate(currentTab(), $("url").value); $("url").blur(); };
$("home-form").onsubmit = (e) => { e.preventDefault(); const v = $("home-input").value; $("home-input").value = ""; navigate(currentTab(), v); };
$("url").onfocus = (e) => e.target.select();
const frameCmd = (cmd) => () => { const t = currentTab(); if (t && t.frame) { try { t.loading = true; startProgress(); t.frame[cmd](); } catch (err) { t.loading = false; endProgress(); toast("That didn't work: " + err.message); } } };
$("back").onclick = frameCmd("back");
$("forward").onclick = frameCmd("forward");
$("reload").onclick = frameCmd("reload");
$("home").onclick = () => { const t = currentTab(); if (t) resetTab(t); };
$("bookmark").onclick = toggleBookmark;
$("open-bookmarks").onclick = () => openPanel("bookmarks");
$("open-history").onclick = () => openPanel("history");
$("open-settings").onclick = () => openPanel("settings");
$("open-games").onclick = () => openGames();
$("home-games").onclick = () => openGames();
$("customize").onclick = () => openPanel("settings");
$("panel-close").onclick = () => ($("panel").hidden = true);
$("fullscreen").onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); };
$("report-toggle").onclick = () => {
  const open = $("report-toggle").getAttribute("aria-expanded") !== "true";
  $("report-toggle").setAttribute("aria-expanded", String(open));
  $("report-body").hidden = !open;
};
$("rep-retry").onclick = () => { initProxy().then(() => checkWisp(true)); };
$("engine-pill").onclick = () => {
  if (state.engine.phase === "error") { toast("Retrying the proxy engine…"); initProxy().then(() => checkWisp(true)); return; }
  toast($("rep-big").textContent);
};
document.addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key === "t") { e.preventDefault(); newTab(); }
  if (mod && e.key === "w") { e.preventDefault(); const t = currentTab(); if (t) closeTab(t.id); }
  if (mod && e.key === "l") { e.preventDefault(); $("url").focus(); }
  if (e.key === "Escape") $("panel").hidden = true;
});

/* ---------- online people counter ---------- */
function presenceId() {
  let id = LS.get("presenceId", "");
  if (!id || id.length < 8) {
    id = (crypto.randomUUID?.() || ("h" + Math.random().toString(36).slice(2) + Date.now().toString(36))).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 36);
    LS.set("presenceId", id);
  }
  return id;
}
function formatOnline(n, full) {
  if (full) return (n != null ? n.toLocaleString() : "10,000") + " online · full";
  if (n == null || n < 1) return "1 online";
  return n === 1 ? "1 online" : n.toLocaleString() + " online";
}
function showOnline(n, full) {
  state.online = n;
  state.onlineFull = !!full;
  const text = formatOnline(n, full);
  for (const id of ["online-chip-text", "online-pill-text"]) {
    const el = $(id); if (el) el.textContent = text;
  }
  const rep = $("rep-online");
  if (rep) rep.textContent = n == null ? "—" : (full ? n.toLocaleString() + " / 10,000 (full)" : n.toLocaleString() + " / 10,000");
  for (const id of ["online-chip", "online-pill"]) {
    const el = $(id); if (el) el.hidden = false;
  }
}
async function beatPresence() {
  try {
    const r = await fetch("/api/presence", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: presenceId() }),
      cache: "no-store",
    });
    const j = await r.json().catch(() => null);
    if (!j || typeof j.online !== "number") return;
    showOnline(Math.max(1, j.online), j.full);
    if (r.status === 503 && j.full && !state.onlineWarned) {
      state.onlineWarned = true;
      toast("HALO is at capacity (10,000 online). Try again in a bit.");
    }
  } catch {}
}
function startPresence() {
  beatPresence();
  setInterval(() => {
    if (document.visibilityState === "visible") beatPresence();
  }, 20000);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") beatPresence();
  });
}

newTab();
renderStatus();
initProxy().then(checkWisp);
startPresence();

// Live wallpaper (only loaded if one is chosen).
{ const w = LS.get("wall", null); if (w && w.id && w.id !== "none") whenIdle(() => import("/js/wallpapers.js").then((m) => m.syncVideo(LS)).catch(() => {})); }

// Tools (split screen, groups, translate, privacy, …) load after startup so they never delay first use.
whenIdle(() => import("/js/extras.js").then((m) => m.initExtras({ state, LS, $, toast, newTab, closeTab, activate, navigate, currentTab })).catch((e) => console.warn("HALO tools failed to load:", e)));
