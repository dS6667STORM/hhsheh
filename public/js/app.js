// HALO Browser - UI + Scramjet integration.
// Engine: Scramjet controller API (see Scramjet wiki: "Install into an existing app", Option B).
// Globals provided by the <script> tags in index.html:
//   $scramjetController (controller.api.js), LibcurlTransport (libcurl/index.js)

import { prepareHtml, isJsdelivrHtml, parseCommand } from "/js/games-core.js";
import { openSettings, applyPrefs } from "/js/settings-ui.js";
import { runSelfTest } from "/js/selftest.js";
import { startUltraviolet } from "/js/uv-engine.js";
import { explainFailure, createFailover } from "/js/proxy-health.js";
import { isolateEngines, swUrl } from "/js/sw-isolation.js";
import { loadEngineFiles, shouldDeferEngine } from "/js/engine-loader.js";
import { WALLPAPERS, wallpaperById } from "/js/wallpapers.js";
import { SEARCH, hueOf, letterOf, hostOf, sanitize, toUrl as toUrlFor, withTimeout, validWisp, normWisp } from "/js/util.js";

const BRAND = { logo: "HALO", name: "HALO Browser" };

const $ = (id) => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
const LS = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem("halo:" + k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem("halo:" + k, JSON.stringify(v)); } catch {} },
};

const ACCENTS = { gold: "#e6c27a", blue: "#70afff", lime: "#b6ff3c", cyan: "#3cd8ff", violet: "#a78bfa", amber: "#ffb43c" };
const MAX_FAVS = 5;
const homeDash = { status: { cls: "pending", pill: "Starting" }, t0: Date.now() };
// ProxyKit (default engine): the Cloudflare Worker fetches pages through the ProxyKit API and serves them from
// this origin under /api/proxykit/p/<scheme>/<host>/<path>. The API key stays in the Worker (env.PROXYKIT_KEY).
const PK_PREFIX = "/api/proxykit/p/";
const PK_STATUS = "/api/proxykit/status";
const pkProxied = (url) => {
  const u = new URL(url);
  return `${PK_PREFIX}${u.protocol.slice(0, -1)}/${u.host}${u.pathname}${u.search}${u.hash}`;
};
// A tab "has a page" when a proxy engine owns its frame (Scramjet/UV frame, or a ProxyKit document).
const hasPage = (t) => !!(t && (t.frame || t.pk));

const state = {
  settings: { engine: "duckduckgo", proxy: "proxykit", accent: "gold", wisp: "auto", icons: true, ...LS.get("settings", {}) },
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
// v3: the emerald & gold home look uses the gold accent; move everyone to it once.
if (LS.get("settingsVer", 0) < 3) {
  state.settings.accent = "gold";
  LS.set("settings", state.settings); LS.set("settingsVer", 3);
}

document.title = BRAND.name;
$("logo").textContent = BRAND.logo;
const brandEl = $("brand"); if (brandEl) brandEl.textContent = BRAND.name; // optional: the redesigned page has no #brand
document.documentElement.dataset.accent = state.settings.accent;
// Home-page wallpaper: "" (or an id that no longer exists) means the default solid HALO look.
function applyWallpaper(id) {
  const el = $("newtab"); if (!el) return;
  // Clear custom image when switching to a preset / default
  if (id !== "custom") {
    try { LS.set("customWall", null); } catch {}
  }
  const w = id && id !== "custom" ? wallpaperById(id) : null;
  if (w) {
    el.style.setProperty("--wall", w.css);
    el.dataset.wall = w.id;
  } else if (id === "custom") {
    const data = LS.get("customWall", null);
    if (data) {
      el.style.setProperty("--wall", `center / cover no-repeat url("${data}")`);
      el.dataset.wall = "custom";
    } else {
      el.style.removeProperty("--wall");
      delete el.dataset.wall;
    }
  } else {
    el.style.removeProperty("--wall");
    delete el.dataset.wall;
  }
}
applyWallpaper(state.settings.wallpaper || "");

/* ---------- helpers ---------- */
function svgIcon(name) {
  const s = document.createElementNS(NS, "svg");
  const u = document.createElementNS(NS, "use");
  u.setAttribute("href", "#i-" + name);
  s.appendChild(u);
  return s;
}
/* ---------- site logos ---------- */
// Real favicons instead of letter circles.
// Order: page's own icon → DuckDuckGo → Google s2 → direct /favicon.ico.
// Extra sources help on mobile where one CDN is often blocked or slow.
const iconCache = new Map(); // host -> working src, or false
function makeLogo(el, host, pageIcon) {
  const h = (host || "").replace(/^www\./, "").toLowerCase();
  el.textContent = letterOf(h);
  el.style.background = `hsl(${hueOf(h)} 70% 68%)`;
  el.classList.remove("has-icon");
  if (!h) return;
  const cands = [];
  if (pageIcon && typeof pageIcon === "string" && pageIcon.startsWith("http")) cands.push(pageIcon);
  if (state.settings.icons !== false) {
    cands.push(`https://icons.duckduckgo.com/ip3/${h}.ico`);
    cands.push(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(h)}&sz=64`);
    cands.push(`https://${h}/favicon.ico`);
  }
  const cached = iconCache.get(h);
  if (cached === false) return;
  if (cached) { cands.length = 0; cands.push(cached); }
  let attempts = 0;
  const tryNext = () => {
    if (attempts++ > 6) { iconCache.set(h, false); return; }
    const src = cands.shift();
    if (!src) { iconCache.set(h, false); return; }
    const img = new Image();
    img.alt = "";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";
    img.crossOrigin = "anonymous";
    const timeout = setTimeout(() => { img.src = ""; tryNext(); }, 3500); // don't hang on mobile
    img.onload = () => {
      clearTimeout(timeout);
      if (img.naturalWidth < 2) return tryNext();
      iconCache.set(h, src);
      el.textContent = "";
      el.style.background = "transparent";
      el.classList.add("has-icon");
      el.appendChild(img);
    };
    img.onerror = () => { clearTimeout(timeout); tryNext(); };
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
const toUrl = (input) => toUrlFor(input, state.settings.engine);

/* ---------- engine status ---------- */
function renderStatus() {
  const { phase, detail } = state.engine;
  const wisp = state.wisp.configured;
  let cls = "pending", pill = "Starting", chip = "Starting engine", big = "Starting proxy engine…";
  let engineTxt = "Starting…";
  const modeTxt = { builtin: "Built-in (Worker)", origin: "External server", custom: state.wisp.host || "Custom server" }[state.wisp.mode] || "Configured";
  const wispTxt = wisp === true ? modeTxt : wisp === false ? "Not configured" : wisp === null ? "Unknown" : "Checking…";
  let note = "", noteWarn = false;

  const engine = proxyEngine();
  const pk = engine === "proxykit";
  const engName = engine === "proxykit" ? "ProxyKit" : engine === "ultraviolet" ? "Ultraviolet" : "Scramjet";
  // ProxyKit runs in the Worker, so the "backend" line describes the API key instead of a Wisp server.
  const pkTxt = pkStatus ? (pkStatus.configured ? "ProxyKit API · key configured" : "ProxyKit API · key missing") : "ProxyKit API · checking…";
  if (phase === "ready") {
    if (!pk && wisp === false) {
      cls = ""; pill = "No backend"; chip = engName; big = "Engine is ready, but there is no Wisp backend yet";
      note = "Pages won't load until a Wisp backend is connected. Add the WISP_ORIGIN secret to your Cloudflare Worker (see README → Setup).";
      noteWarn = true;
    } else {
      cls = "ok"; pill = "Engine ready"; chip = engName; big = pk ? "Proxy engine is ready" : "Proxy engine is running";
    }
    engineTxt = "Ready · " + engName;
  } else if (phase === "idle") {
    pill = "Standby"; chip = engName; big = "The proxy starts when you open a page"; engineTxt = "Standby · " + engName;
  } else if (phase === "error") {
    cls = "err"; pill = "Engine offline"; chip = engName; big = "Proxy engine failed to start";
    engineTxt = "Failed"; note = detail;
  } else {
    chip = engName;
  }

  const sideEngText = $("side-engine-text"); if (sideEngText) sideEngText.textContent = engName;
  for (const id of ["engine-pill", "status-chip", "side-engine"]) {
    const el = $(id); if (el) { const d = el.querySelector(".dot"); if (d) d.className = "dot " + cls; }
  }
  $("engine-pill-text").textContent = pill;
  $("status-chip-text").textContent = chip;
  $("rep-big").textContent = big;
  $("rep-engine").textContent = engineTxt;
  $("rep-wisp").textContent = pk ? pkTxt : wispTxt;
  $("rep-pages").textContent = String(state.pages);
  const n = $("rep-note");
  n.hidden = !note; n.textContent = note; n.classList.toggle("warn", noteWarn);
  $("rep-retry").hidden = phase !== "error";
  renderDiagnostics();
  const wispOk = pk || wisp !== false;
  const lbl = $("side-engine-label"); if (lbl) lbl.textContent = phase === "ready" && wispOk ? "Proxy connected" : phase === "error" ? "Proxy offline" : phase === "ready" ? "No backend" : phase === "idle" ? "Proxy on standby" : "Proxy starting";
  homeDash.status = { cls, pill: phase === "ready" && wispOk ? "Connected" : phase === "error" ? "Offline" : phase === "ready" ? "No backend" : phase === "idle" ? "Standby" : "Starting" };
  renderHomeDash();
  // The report starts collapsed; open it by itself when something needs attention.
  if (phase === "error" || (phase === "ready" && wisp === false)) { $("report-toggle").setAttribute("aria-expanded", "true"); $("report-body").hidden = false; }
}
// Route counters and the recent-request list (Scramjet's hybrid transport only; Ultraviolet has no such counters).
const ROUTE_LABEL = { wisp: "Wisp", fallback: "Fallback", image: "Image path", cache: "Local cache" };
function renderDiagnostics() {
  const body = $("report-body"); if (!body || body.hidden) return;
  const d = state.transport?.diagnostics?.();
  if (!d) {
    const e = proxyEngine();
    $("rep-active").textContent = "—";
    $("rep-routes").textContent = e === "proxykit" ? "Handled by the Worker (ProxyKit)" : e === "ultraviolet" ? "Not tracked for Ultraviolet" : "Starts with the first page";
    $("rep-lasterr").textContent = "None"; return;
  }
  $("rep-active").textContent = String(d.active);
  $("rep-routes").textContent = `Wisp ${d.wisp} · Fallback ${d.fallback} · Images ${d.images} · Cached ${d.imageCacheHits}`;
  $("rep-lasterr").textContent = d.lastError || d.recent.find((x) => x.err)?.err || "None";
  const ol = $("rep-recent"); ol.textContent = "";
  for (const r of d.recent) {
    const li = document.createElement("li"); if (r.status === "error") li.className = "err";
    const route = document.createElement("b"); route.textContent = ROUTE_LABEL[r.route] || r.route;
    const host = document.createElement("span"); host.textContent = r.host + (r.err ? " · " + r.err : "");
    const ms = document.createElement("span"); ms.textContent = `${r.status} · ${r.ms} ms`;
    li.append(route, host, ms); ol.append(li);
  }
  if (!d.recent.length) { const li = document.createElement("li"); li.textContent = "Nothing yet. Open a page."; ol.append(li); }
}
setInterval(() => { if (!document.hidden) renderDiagnostics(); }, 2000);
function diagnosticsText() {
  const d = state.transport?.diagnostics?.() || null;
  return JSON.stringify({ at: new Date().toISOString(), engine: proxyEngine(), phase: state.engine.phase, proxykit: pkStatus ? { configured: pkStatus.configured } : null, wisp: state.wisp.mode || "", online: navigator.onLine,
    ua: navigator.userAgent, pages: state.pages, transport: d }, null, 2);
}
function setEngine(phase, detail = "") { state.engine = { phase, detail }; renderStatus(); }

// Which proxy engine the user picked in Settings. ProxyKit (the remote API, called by this site's Worker) is the
// default; the older in-browser engines (Scramjet, Ultraviolet) are only used when explicitly selected.
const proxyEngine = () => (state.settings.proxy === "ultraviolet" ? "ultraviolet" : state.settings.proxy === "scramjet" ? "scramjet" : "proxykit");
// ProxyKit configuration state, read from the Worker's /api/proxykit/status (never includes the key itself).
let pkStatus = null;
async function checkProxyKit(fresh) {
  if (!fresh && pkStatus) return pkStatus;
  try {
    const r = await fetch(PK_STATUS, { cache: "no-store" });
    const j = await r.json();
    pkStatus = { configured: Boolean(j && j.configured), offline: false };
  } catch {
    pkStatus = { configured: pkStatus ? pkStatus.configured : false, offline: true };
  }
  renderStatus();
  return pkStatus;
}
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
    ws.onmessage = () => end(true);
    ws.onerror = ws.onclose = () => end(false);
  });
}
// Server choice lives in wisp-picker.js: staged probing (not every listed server at once), remembered
// measurements, and a winner that only changes when another server is clearly faster.
const picker = window.HaloWispPicker.create({ store: LS, probe: probeWisp });
const ownWisp = () => (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/wisp/";
// Moves the running engine onto another Wisp server without rebuilding it, so open tabs keep their cookies.
async function applyWisp(url) {
  if (proxyEngine() === "ultraviolet") await state.controller.setWisp(url);
  else { state.transport.wisp = url; await state.transport.init(); }
  state.wispUsed = url === ownWisp() ? "" : url;
  state.wisp = { configured: true, mode: "custom", host: hostOf(url) };
  renderStatus();
}
const failover = createFailover({
  picker, store: LS, own: "",
  enabled: () => state.ready && state.settings.wisp === "auto" && state.wispList.length > 0,
  getList: () => state.wispList,
  getCurrent: () => state.wispUsed || ownWisp(),
  apply: applyWisp,
  notify: (t) => toast(t),
});
// Failure banner over the page area: says what went wrong in plain words and offers a way out.
function showFailure(tab, kind, detail) {
  const box = $("proxy-fail"); if (!box) return;
  const f = explainFailure(kind, detail);
  $("pf-title").textContent = f.title; $("pf-hint").textContent = f.hint;
  $("pf-switch").hidden = state.settings.wisp !== "auto" || !state.wispList.length;
  box.dataset.tab = tab ? tab.id : "";
  box.hidden = false;
}
function hideFailure() { const b = $("proxy-fail"); if (b) b.hidden = true; }
async function recoverTab(tab) {
  hideFailure();
  const r = await failover.run("backend");
  if (r === "switched" && tab && tab.frame) { try { tab.loading = true; startProgress(); tab.frame.reload(); } catch {} }
  else if (r !== "switched") showFailure(tab, "nobackend");
}


// /healthz is fetched once and shared by startup (is your own backend configured?) and the connection report.
let healthzP = null;
const getHealth = (fresh) => (!fresh && healthzP) ||
  (healthzP = fetch("/healthz", { cache: "no-store" }).then((r) => r.json()).catch(() => null));

async function checkWisp(fresh) {
  // ProxyKit talks to the ProxyKit API through the Worker; no Wisp socket is involved.
  if (proxyEngine() === "proxykit") { await checkProxyKit(fresh); return; }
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
  add("https://www.youtube.com/");
  add("https://m.youtube.com/");
  add("https://www.google.com/");
  add("https://i.ytimg.com/");
  add("https://yt3.ggpht.com/");
  add("https://www.gstatic.com/");
  add("https://fonts.gstatic.com/");
  add("https://fonts.googleapis.com/");
  add("https://play.google.com/");
  add("https://icons.duckduckgo.com/");
  add("https://www.google.com/s2/");
  add((SEARCH[state.settings.engine] || SEARCH.duckduckgo).replace("%s", ""));
  state.favorites.forEach((f) => add(f.url));
  const count = {};
  for (const h of state.history.slice(0, 200)) { try { const o = new URL(h.url).origin; count[o] = (count[o] || 0) + 1; } catch {} }
  Object.keys(count).sort((a, b) => count[b] - count[a]).forEach(add);
  return [...hosts].slice(0, 18);
}
function warmOne(origin) {
  try {
    const ifr = document.createElement("iframe");
    ifr.setAttribute("aria-hidden", "true"); ifr.tabIndex = -1;
    ifr.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;border:0;opacity:0;pointer-events:none";
    document.body.appendChild(ifr);
    const done = () => { try { ifr.remove(); } catch {} };
    ifr.addEventListener("load", () => setTimeout(done, 150));
    setTimeout(done, 8000);
    // robots.txt is tiny and always present — opens the Wisp stream + TLS to that origin.
    state.controller.createFrame(ifr).go(origin + "/robots.txt");
  } catch {}
}
function warmUp() {
  if (proxyEngine() === "proxykit") return;   // ProxyKit needs no Wisp/TLS warm-up
  if (!state.ready || (navigator.connection && navigator.connection.saveData)) return;
  lastWarm = Date.now();
  // Fire the first twelve almost immediately so YouTube/Google/CDN streams exist before navigation.
  warmHosts().forEach((origin, i) => setTimeout(() => warmOne(origin), i < 12 ? i * 22 : 200 + i * 120));
}
// Soft reconnect: when the tab returns from background (common on iOS Safari / Android Chrome),
// re-warm the Wisp socket and, if the engine looks dead, try a quiet recovery.
let lastReconnect = 0, reconnecting = false, reconnectPending = false, networkGeneration = 0;
async function softReconnect(force = false) {
  if (!state.ready || navigator.onLine === false) return;
  if (reconnecting) { if (force) reconnectPending = true; return; }
  if (!force && Date.now() - lastReconnect < 8000) return;
  lastReconnect = Date.now();
  reconnecting = true;
  const generation = networkGeneration;
  try {
  // Quick liveness probe of the current Wisp endpoint; if it fails, clear the stored winner so
  // the next full start (or manual retry) races again. Desktop path is unchanged when healthy.
  const url = state.wispUsed || ((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/wisp/");
  const ok = await probeWisp(url, 4500);
  if (generation !== networkGeneration || navigator.onLine === false) return;
  if (ok !== null) {
    warmUp();
    return;
  }
  // Current server is silent. Forget the cached winner so a later initProxy picks a live one.
  try {
    const best = LS.get("wispBest", null);
    if (best && best.url === url) LS.set("wispBest", null);
  } catch {}
  if (!state.tabs.some((tab) => tab.frame)) {
    // No open pages: safe to rebuild the transport without disrupting the user.
    state.ready = false;
    setEngine("starting", "Reconnecting…");
    await initProxy();
  } else {
    showFailure(currentTab(), "backend");
    failover.run("backend");
  }
  } finally {
    reconnecting = false;
    if (reconnectPending) { reconnectPending = false; softReconnect(true); }
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || proxyEngine() === "proxykit") return;
  const elapsed = Date.now() - lastWarm;
  if (Date.now() - lastWarm > 45000) warmUp();
  // Mobile browsers often kill idle WebSockets when backgrounded; attempt a soft recovery.
  if (elapsed > 20000) softReconnect();
});

// Online event: network restored after offline (airplane mode, captive portal, etc.).
window.addEventListener("offline", () => { networkGeneration++; });
window.addEventListener("online", () => {
  networkGeneration++;
  if (proxyEngine() === "proxykit") {
    // No Wisp socket to recover; only retry when the last start failed (for example before the network was up).
    if (!state.ready && state.engine.phase === "error") {
      toast("Network is back. Retrying the proxy engine…");
      initProxy().then(() => checkWisp(true));
    }
    return;
  }
  if (state.ready) softReconnect(true);
  else if (state.engine.phase === "error") {
    toast("Network is back. Retrying the proxy engine…");
    initProxy().then(() => checkWisp(true));
  }
});

// A new service worker taking over mid-session forgets this page's controller. With no pages open it is safe
// to reload at once; otherwise ask, so nobody loses a page they are looking at.
{
  const hadController = "serviceWorker" in navigator && Boolean(navigator.serviceWorker.controller);
  let reloaded = false;
  if ("serviceWorker" in navigator) navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController || reloaded || proxyEngine() === "ultraviolet") return;
    if (!state.tabs.some((tab) => tab.frame)) { reloaded = true; location.reload(); }
    else toast("HALO was updated. Reload this page to finish updating.");
  });
}
// A failed start (flaky network, service worker still installing) is retried twice before the error is shown.
let initPromise = null;
function initProxy() {
  if (initPromise) return initPromise;
  initPromise = initProxyAttempts().finally(() => { initPromise = null; });
  return initPromise;
}
async function initProxyAttempts() {
  for (let i = 0; i < 3; i++) {
    await initProxyOnce();
    if (state.ready) return;
    if (i < 2) await new Promise((r) => setTimeout(r, 1200 * (i + 1)));
  }
}
// ProxyKit runs in the Cloudflare Worker, so starting it only means asking the Worker whether its PROXYKIT_KEY
// secret is present. Older Scramjet / Ultraviolet service workers and caches from previous versions are removed.
async function clearLegacyEngines() {
  try {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => {
      try {
        const w = r.active || r.waiting || r.installing;
        const p = w ? new URL(w.scriptURL).pathname : "";
        return p === "/sw.js" || p === "/uv-proxy.js" || p === "/uv-sw.js" ? r.unregister().catch(() => false) : false;
      } catch { return false; }
    }));
  } catch {}
  try {
    const names = await caches.keys();
    await Promise.all(names.filter((n) => n.startsWith("halo-assets-")).map((n) => caches.delete(n)));
  } catch {}
}
async function initProxyOnce() {
  if (proxyEngine() === "proxykit") {
    setEngine("starting");
    try {
      await clearLegacyEngines();
      const st = await checkProxyKit(true);
      if (st && st.configured) {
        state.ready = true;
        setEngine("ready");
        warmUp();
      } else if (st && st.offline) {
        state.ready = false;
        setEngine("error", "Could not reach the Worker to check ProxyKit. Check your connection (or that the Worker is deployed), then retry.");
      } else {
        state.ready = false;
        setEngine("error", "ProxyKit is not configured. Add the PROXYKIT_KEY secret to this Worker (or to .dev.vars locally), then reload.");
      }
    } catch (err) {
      state.ready = false;
      setEngine("error", (err && err.message) || String(err));
    }
    return;
  }
  let step = "Checking browser support";
  setEngine("starting");
  try {
    if (!("serviceWorker" in navigator)) throw new Error("This browser blocks service workers (HTTPS is required).");
    step = "Loading proxy files";
    const useUv = proxyEngine() === "ultraviolet";
    await loadEngineFiles(useUv ? "ultraviolet" : "scramjet");   // fetched now, not at page load
    if (!useUv) {
      if (!(window.$scramjetController && window.$scramjetController.Controller))
        throw new Error("/controller/controller.api.js did not load. Redeploy so the build copies the proxy files into public/.");
      if (!(window.LibcurlTransport && window.LibcurlTransport.LibcurlClient))
        throw new Error("/libcurl/index.js did not load. Redeploy so the build copies the proxy files into public/.");
    }

    // Register the service worker and pick the Wisp server at the same time (both used to run one after the other).
    step = "Registering service worker";
    // Only the chosen engine's worker may exist: remove the other one and any outdated asset caches first.
    const isoP = isolateEngines(useUv ? "ultraviolet" : "scramjet"); // runs alongside the Wisp pick
    const swP = useUv ? Promise.resolve(null) : (async () => {
      // updateViaCache "none": the browser must re-check /sw.js and the scripts it imports on every update check,
      // otherwise a stale cached controller.sw.js could pair with a newer controller.api.js after a deploy.
      await isoP;
      const reg = await navigator.serviceWorker.register(swUrl(), { scope: "/", updateViaCache: "none" });
      await withTimeout(navigator.serviceWorker.ready, 15000, "The service worker never became active.");
      return navigator.serviceWorker.controller || reg.active;
    })();
    const wispP = (async () => {
      await wispListReady;
      const own = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/wisp/";
      state.wispUsed = "";
      if (state.settings.wisp === "auto") {
        // Prefer a real external Wisp. Built-in Worker Wisp often cannot load logos/CDNs or YouTube players.
        const j = await withTimeout(getHealth(), 1800, "healthz timeout").catch(() => null);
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
              if (!state.tabs.some((tab) => tab.frame)) location.reload(); else toast("Your Wisp server stopped answering. Reload to pick another.");
            });
          }
          if (pick.needsRecheck) picker.recheck(urls);
        } else {
          toast("No external Wisp answered. Logos and YouTube players may fail until one is online or you set WISP_ORIGIN.");
        }
      } else state.wispUsed = customWisp();
      return state.wispUsed || own;
    })();
    // Ultraviolet downloads its files and registers its worker while the Wisp server is still being chosen.
    const uvP = useUv ? startUltraviolet({ wisp: wispP }) : null;
    if (uvP) uvP.catch(() => {});
    // uvP is in the list so a missing Ultraviolet file is reported at once, not after the Wisp race finishes.
    const [sw, wisp] = await Promise.all([swP, wispP, uvP]);
    let controller;
    if (useUv) {
      step = "Starting Ultraviolet";
      controller = await withTimeout(uvP, 30000, "Ultraviolet did not start within 30 seconds.");
    } else {
      step = "Creating controller";
      const { Controller } = window.$scramjetController;
      // Wisp first; Cloudflare-fronted hosts Wisp cannot reach are retried over the Worker's HTTP fetch fallback.
      const transport = window.HaloHybridTransport ? new window.HaloHybridTransport.HybridClient({ wisp }) : new window.LibcurlTransport.LibcurlClient({ wisp });
      state.transport = transport;
      // Everything else stays at Scramjet defaults: no Turbo flags or experimental compatibility trade-offs.
      // sourcemaps is a debugging aid: it makes the rewriter build and ship a map for every script. Off = faster pages.
      controller = new Controller({ serviceworker: sw, transport, scramjetConfig: { flags: { sourcemaps: false } } });
      await withTimeout(controller.wait(), 15000, "The controller did not respond within 15 seconds.");
    }

    state.controller = controller;
    state.ready = true;
    setEngine("ready");
    warmUp();
  } catch (err) {
    console.error(err);
    state.ready = false;
    setEngine("error", `${step}: ${(err && err.message) || err}`);
  }
}

/* ---------- home dashboard (status card, shortcuts, cards, stats, clock) ---------- */
const POPULAR_GAMES = ["Slope", "2048", "Retro Bowl", "Run 3"];
function fmtDuration(ms) {
  const m = Math.floor(ms / 60000);
  return m < 60 ? `${Math.max(m, 0)}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
}
function renderHomeDash() {
  const card = $("dash-status"); if (!card || !document.body.classList.contains("is-home")) return;
  const st = homeDash.status, pill = $("ds-pill");
  pill.textContent = st.pill; pill.className = "ds-pill" + (st.cls === "err" ? " err" : st.cls === "ok" ? "" : " warn");
  $("ds-dot").className = "dot " + st.cls;
  const best = LS.get("wispBest", null);
  $("ds-latency").textContent = best && Number.isFinite(best.ms) ? Math.round(best.ms) + "ms" : "—";
  const d = state.transport?.diagnostics?.();
  const reqs = d ? d.wisp + d.fallback + d.images + d.imageCacheHits : 0;
  $("ds-requests").textContent = reqs.toLocaleString();
  $("st-requests").textContent = reqs.toLocaleString();
  $("st-pages").textContent = (Number(LS.get("pagesTotal", 0)) || 0).toLocaleString();
  $("st-time").textContent = fmtDuration(Date.now() - homeDash.t0);
  // Sparkline: response time of the last requests, real data only. A flat line until there is some.
  const ms = (d?.recent || []).filter((r) => typeof r.ms === "number").slice(0, 24).reverse().map((r) => r.ms);
  let pts = "0,32 200,32";
  if (ms.length > 1) {
    const hi = Math.max(...ms, 1);
    pts = ms.map((v, i) => `${(i / (ms.length - 1) * 200).toFixed(1)},${(36 - (Math.min(v, hi) / hi) * 30).toFixed(1)}`).join(" ");
  }
  $("ds-line").setAttribute("points", pts);
}
function renderHomeCards() {
  const q = $("dq-grid"); if (!q) return;
  q.textContent = "";
  const items = state.favorites.length ? state.favorites.slice(0, 3).map((f) => ({ title: f.title || hostOf(f.url), url: f.url }))
    : [{ title: "YouTube", url: "https://www.youtube.com/", sub: "Watch videos" }, { title: "Google", url: "https://www.google.com/", sub: "Search online" }, { title: "Discord", url: "https://discord.com/app", sub: "Play & chat" }];
  for (const it of items) {
    const b = document.createElement("button"); b.type = "button"; b.className = "dq-tile";
    const letter = document.createElement("span"); letter.className = "letter";
    makeLogo(letter, hostOf(it.url)); if (!letter.textContent) letter.textContent = letterOf(it.title);
    const t = document.createElement("b"); t.textContent = it.title; b.append(letter, t);
    if (it.sub) { const s = document.createElement("small"); s.textContent = it.sub; b.append(s); }
    b.onclick = () => navigate(currentTab(), it.url);
    q.append(b);
  }
  const g = $("dg-grid"); g.textContent = "";
  for (const name of POPULAR_GAMES) {
    const b = document.createElement("button"); b.type = "button"; b.className = "dg-tile";
    const art = document.createElement("div"); art.className = "dg-art";
    const h = hueOf(name); art.style.background = `linear-gradient(145deg,hsl(${h} 65% 42%),hsl(${(h + 50) % 360} 70% 24%))`;
    art.textContent = name[0];
    const l = document.createElement("span"); l.textContent = name; b.append(art, l);
    b.onclick = () => openGames(name);
    g.append(b);
  }
}
function tickClock() {
  const el = $("home-clock"); if (!el) return;
  const n = new Date();
  el.textContent = n.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + "\n" + n.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}
for (const b of document.querySelectorAll("#quick-row .qt[data-url]")) b.onclick = () => navigate(currentTab(), b.dataset.url);
$("qt-add").onclick = () => openFavDialog();
$("dq-manage").onclick = () => openFavDialog();
$("dg-all").onclick = () => openGames();
$("ds-more").onclick = () => $("side-engine").click();
$("dn-more").onclick = () => $("side-engine").click();
$("side-proxy").onclick = () => $("side-engine").click();
renderHomeCards(); tickClock();
setInterval(() => { tickClock(); if (!document.hidden) renderHomeDash(); }, 2000);

/* ---------- tabs ---------- */
function makeIframe(id) {
  const iframe = document.createElement("iframe");
  // YouTube, Google media, and many games need these feature policies. Keep the list explicit so
  // desktop and mobile behave the same; extra tokens are ignored by older browsers.
  iframe.setAttribute("allow",
    "fullscreen *; autoplay *; encrypted-media *; picture-in-picture *; " +
    "clipboard-read *; clipboard-write *; accelerometer *; gyroscope *; web-share *; " +
    "microphone *; camera *; display-capture *; " +
    "geolocation *; payment *; usb *; xr-spatial-tracking *"
  );
  iframe.setAttribute("allowfullscreen", "");
  // Helps some media elements and cross-origin embeds on iOS Safari.
  iframe.setAttribute("referrerpolicy", "no-referrer-when-downgrade");
  iframe.dataset.tab = id;
  $("frames").appendChild(iframe);
  return iframe;
}
function newTab(url) {
  const id = ++tabSeq;
  const tab = { id, iframe: makeIframe(id), title: "New tab", url: "", frame: null, pk: false, navTarget: "", loadedUrl: "", pkHistory: [], pkIndex: -1, pkPending: false, watchdog: 0, loading: false, icon: "", games: false, movies: false };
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
  clearTimeout(state.tabs[i].watchdog);
  state.tabs[i].iframe.onload = null;
  try { state.tabs[i].iframe.src = "about:blank"; } catch {}
  state.tabs[i].iframe.remove();
  state.tabs.splice(i, 1);
  if (state.tabs.length === 0) return newTab();
  if (state.active === id) activate(state.tabs[Math.max(0, i - 1)].id);
  else render();
}
function resetTab(tab) {
  const fresh = makeIframe(tab.id);
  clearTimeout(tab.watchdog);
  tab.iframe.onload = null;
  try { tab.iframe.src = "about:blank"; } catch {}
  tab.iframe.remove();
  tab.iframe = fresh;
  tab.frame = null; tab.pk = false; tab.navTarget = ""; tab.loadedUrl = ""; tab.pkHistory = []; tab.pkIndex = -1; tab.pkPending = false;
  tab.url = ""; tab.title = "New tab"; tab.loading = false; tab.icon = ""; tab.games = false; tab.movies = false; tab.ai = false; tab.chat = false;
  fresh.classList.toggle("active", tab.id === state.active);
  endProgress();
  render();
}

function normalizeNavUrl(url) {
  // Off by default. Rewriting YouTube to m.youtube.com made phones load YouTube's mobile web app (a different,
  // heavier player than the one iPads get) and YouTube was failing on phones only. To bring the rewrite back for
  // testing, run localStorage.setItem("halo:mobileYoutube", "1") in the console and reload.
  try {
    if (localStorage.getItem("halo:mobileYoutube") !== "1") return url;
    const u = new URL(url);
    const mobile = (navigator.maxTouchPoints > 0) || /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || "");
    if (mobile && /(^|\.)youtube\.com$/i.test(u.hostname) && u.hostname !== "m.youtube.com") {
      u.hostname = "m.youtube.com";
      return u.toString();
    }
  } catch {}
  return url;
}
/* ---------- ProxyKit navigation (default engine) ---------- */
// Loads a real target URL in the tab's iframe through the Worker's /api/proxykit/p/ route. `record` adds a new
// entry to the tab's own history list; back/forward walk that list so they never depend on the iframe session.
function pkLoad(tab, url, opts = {}) {
  clearTimeout(tab.watchdog);
  if (opts.record !== false) {
    const h = tab.pkHistory || (tab.pkHistory = []);
    if (!h.length) { h.push(url); tab.pkIndex = 0; }
    else {
      if (tab.pkIndex < 0 || tab.pkIndex >= h.length) tab.pkIndex = h.length - 1;
      if (h[tab.pkIndex] !== url) { h.splice(tab.pkIndex + 1); h.push(url); tab.pkIndex = h.length - 1; }
      else h[tab.pkIndex] = url;
    }
  }
  tab.pk = true; tab.frame = null; tab.pkPending = true;
  tab.games = false; tab.movies = false; tab.ai = false; tab.chat = false; tab.rewrote = false;
  tab.navTarget = url; tab.loading = true; tab.url = url;
  if (!opts.keepTitle) tab.title = opts.title || hostOf(url);
  render();
  startProgress();
  tab.iframe.onload = () => onPkFrameLoad(tab);
  // Watchdog: an iframe that never fires load must not leave the tab spinning forever.
  tab.watchdog = setTimeout(() => {
    if (!tab.loading || !tab.pk) return;
    tab.loading = false; endProgress(); render();
    showFailure(tab, navigator.onLine === false ? "offline" : "timeout");
  }, 45000);
  try { tab.iframe.src = pkProxied(url); }
  catch (err) { tab.loading = false; endProgress(); render(); toast("Couldn't open that page: " + ((err && err.message) || err)); }
}
function pkGo(tab, delta) {
  if (!tab || !tab.pk) return;
  const h = tab.pkHistory || [], next = (tab.pkIndex ?? -1) + delta;
  if (next < 0 || next >= h.length) return;
  tab.pkIndex = next;
  pkLoad(tab, h[next], { record: false });
}
const pkSane = (s) => typeof s === "string" && s.length >= 8 && /^https?:\/\//i.test(s);
// The Worker injects the page config (window.__HALO_PK__) and /api/proxykit/runtime.js into proxied pages.
function pkTargetOf(tab) {
  try {
    const cfg = tab.iframe.contentWindow && tab.iframe.contentWindow.__HALO_PK__;
    const t = cfg && (cfg.finalUrl || cfg.target);
    if (pkSane(t)) return t;
  } catch {}
  return "";
}
// Records the landed URL of a ProxyKit load. First load after pkLoad() replaces the pending entry (redirects);
// later loads came from links or scripts inside the page, so they add an entry. Worker error pages have no config.
function pkRecord(tab, real) {
  if (!pkSane(real)) return;
  const h = tab.pkHistory || (tab.pkHistory = []);
  if (tab.pkPending) {
    tab.pkPending = false;
    if (tab.pkIndex >= 0 && tab.pkIndex < h.length) h[tab.pkIndex] = real; else { h.push(real); tab.pkIndex = h.length - 1; }
    tab.navTarget = real;
  } else if (h[tab.pkIndex] !== real) {
    h.splice(tab.pkIndex + 1); h.push(real); tab.pkIndex = h.length - 1;
    tab.navTarget = real;
  }
  tab.url = real;
}
function onPkFrameLoad(tab) {
  clearTimeout(tab.watchdog);
  if ($("proxy-fail") && $("proxy-fail").dataset.tab === tab.id) hideFailure();
  tab.loading = false;
  pkRecord(tab, pkTargetOf(tab));
  if (tab.url && tab.url !== tab.loadedUrl) {
    tab.loadedUrl = tab.url;
    addHistory(tab.url, tab.title); state.pages++; LS.set("pagesTotal", (Number(LS.get("pagesTotal", 0)) || 0) + 1); renderStatus();
  }
  endProgress();
  render();
}
// Messages from ProxyKit pages (same-origin iframe): ready / navigate (SPA URL + title changes) / open (new tab).
window.addEventListener("message", (e) => {
  if (e.origin !== location.origin || !e.data || e.data.source !== "halo-proxykit") return;
  const d = e.data;
  const tab = state.tabs.find((t) => t.pk && t.iframe.contentWindow === e.source) || currentTab();
  if (d.type === "open") {
    if (typeof d.url === "string" && /^https?:\/\//i.test(d.url)) newTab(d.url);
    return;
  }
  if (!tab || !tab.pk) return;
  const real = pkSane(d.url) ? d.url : "";
  if (real) {
    if (tab.pkPending) pkRecord(tab, real);
    else if (d.type === "navigate" && (tab.pkHistory[tab.pkIndex] !== real)) {
      tab.pkHistory.splice(tab.pkIndex + 1); tab.pkHistory.push(real); tab.pkIndex = tab.pkHistory.length - 1;
      tab.url = real; tab.navTarget = real;
      addHistory(real, (typeof d.title === "string" && d.title) || tab.title);
    } else tab.url = real;
  }
  if (typeof d.title === "string") { const t = d.title.trim(); if (t && t.length < 300) tab.title = t; }
  if (d.type === "ready") { tab.loading = false; endProgress(); }
  render();
});

function navigate(tab, input, title) {
  if (!tab) return;
  if (runCommand(input)) return;
  let url = toUrl(input);
  if (!url) { toast("That address isn't valid. Only http and https are supported."); return; }
  url = normalizeNavUrl(url);
  if (!state.ready && state.engine.phase === "idle") {
    toast("Starting the proxy…");
    startEngine().then(() => { if (state.ready) navigate(tab, input, title); });
    return;
  }
  if (!state.ready) {
    if (state.engine.phase === "starting") toast("The engine is still starting. Try again in a moment.");
    else showFailure(tab, navigator.onLine === false ? "offline" : "engine", state.engine.detail);
    return;
  }
  if (proxyEngine() === "proxykit") { pkLoad(tab, url, { title: title || "" }); return; }
  try {
    if (!tab.frame) {
      tab.frame = state.controller.createFrame(tab.iframe);
      tab.iframe.addEventListener("load", () => onFrameLoad(tab));
    }
    tab.games = false; tab.movies = false; tab.ai = false; tab.chat = false; tab.rewrote = false;
    tab.loading = true;
    tab.url = url;
    tab.title = title || hostOf(url);
    render();
    startProgress();
    // Watchdog: a page that never finishes must not leave the tab spinning forever.
    clearTimeout(tab.watchdog);
    tab.watchdog = setTimeout(async () => {
      if (!tab.loading) return;
      tab.loading = false; endProgress(); render();
      // Is the proxy server itself still answering? If not, switch backend; if it is, the site is the slow part.
      const alive = await probeWisp(state.wispUsed || ownWisp(), 4500);
      if (alive === null && navigator.onLine !== false) { showFailure(tab, "backend"); recoverTab(tab); }
      else showFailure(tab, navigator.onLine === false ? "offline" : "timeout");
    }, 30000);
    tab.frame.go(url);
  } catch (err) {
    console.error(err);
    tab.loading = false; endProgress(); render();
    toast("Couldn't open that page: " + ((err && err.message) || err));
  }
}

function isSaneUrl(s) {
  if (!s || typeof s !== "string") return false;
  s = s.trim();
  // Reject obvious truncations the proxy sometimes returns ("https://m", "https://du", "YouTube.")
  if (s.length < 12) return false;
  if (!/^https?:\/\//i.test(s)) return false;
  try {
    const u = new URL(s);
    // Need a real hostname with a dot (or localhost)
    if (!u.hostname || (u.hostname !== "localhost" && !u.hostname.includes("."))) return false;
    // Single-letter or 1–2 char host labels are almost always broken rewrites
    const parts = u.hostname.split(".");
    if (parts.some((p) => p.length <= 1) && parts.length < 3) return false;
    return true;
  } catch {
    return false;
  }
}
function realUrl(tab) {
  // Prefer the URL we actually navigated to. Scramjet/UV sometimes report a truncated
  // or internal location ("https://m", "https://du") which poisons the address bar
  // and history. Only trust the frame when it returns a complete, sane URL.
  try {
    const fromFrame = tab.frame && tab.frame.url ? String(tab.frame.url) : "";
    if (isSaneUrl(fromFrame)) return fromFrame;
  } catch {}
  return tab.url || "";
}
function onFrameLoad(tab) {
  clearTimeout(tab.watchdog);
  if ($("proxy-fail") && $("proxy-fail").dataset.tab === tab.id) hideFailure();
  tab.loading = false;
  const reported = realUrl(tab);
  // Only overwrite the known-good navigation URL when the frame gives us something better
  if (isSaneUrl(reported)) tab.url = reported;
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
    const link = doc && doc.querySelector('link[rel~="icon" i], link[rel="shortcut icon" i]');
    tab.icon = link && link.href ? link.href : "";
  } catch {}
  if (tab.url) { addHistory(tab.url, tab.title); state.pages++; LS.set("pagesTotal", (Number(LS.get("pagesTotal", 0)) || 0) + 1); renderStatus(); }
  endProgress();
  render();
}

/* ---------- rendering ---------- */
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
    const sTitle = document.createElement("span"); sTitle.className = "side-tab-title"; sTitle.textContent = t.title || "New tab";
    const sClose = document.createElement("button"); sClose.type = "button"; sClose.className = "side-tab-x";
    sClose.setAttribute("aria-label", "Close tab"); sClose.appendChild(svgIcon("x"));
    sClose.onclick = (e) => { e.stopPropagation(); closeTab(t.id); };
    side.append(sIcon, sTitle, sClose);
    side.onclick = () => activate(t.id);
    side.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); activate(t.id); } };
    if (sideTabs) sideTabs.appendChild(side);
    const el = document.createElement("div");
    el.className = "tab" + (t.id === state.active ? " active" : "");
    el.setAttribute("role", "tab");
    el.setAttribute("aria-selected", String(t.id === state.active));
    const fav = document.createElement("span");
    fav.className = "fav";
    if (t.frame || t.pk) makeLogo(fav, hostOf(t.url), t.icon);
    else fav.textContent = letterOf(BRAND.logo);
    const title = document.createElement("span");
    title.className = "t";
    title.textContent = (t.loading ? "Loading… " : "") + t.title;
    const x = document.createElement("button");
    x.className = "x"; x.setAttribute("aria-label", "Close tab"); x.appendChild(svgIcon("x"));
    x.onclick = (e) => { e.stopPropagation(); closeTab(t.id); };
    el.append(fav, title, x);
    el.onclick = () => activate(t.id);
    bar.appendChild(el);
  }
  const tab = currentTab();
  $("newtab").classList.toggle("hidden", !!(tab && (hasPage(tab) || tab.games || tab.movies || tab.ai || tab.chat)));
  $("chat").classList.toggle("hidden", !(tab && tab.chat && !tab.frame));
  $("side-chat").classList.toggle("active", !!(tab && tab.chat && !tab.frame));
  postChat({ visible: !!(tab && tab.chat && !tab.frame) });
  $("ai").classList.toggle("hidden", !(tab && tab.ai && !tab.frame));
  $("side-ai").classList.toggle("active", !!(tab && tab.ai && !tab.frame));
  $("open-ai").classList.toggle("on", !!(tab && tab.ai && !tab.frame));
  $("movies").classList.toggle("hidden", !(tab && tab.movies && !tab.frame));
  $("side-movies").classList.toggle("active", !!(tab && tab.movies && !tab.frame));
  $("open-games").classList.toggle("on", !!(tab && tab.games && !tab.frame));
  const sideGames = $("side-games");
  if (sideGames) sideGames.classList.toggle("active", !!(tab && tab.games && !tab.frame));
  const sideHome = $("side-home");
  if (sideHome) sideHome.classList.toggle("active", !!(tab && !hasPage(tab) && !tab.games && !tab.movies && !tab.ai && !tab.chat));
  const onPage = hasPage(tab);
  if (document.activeElement !== $("url")) {
    let raw = onPage ? (tab.url || "") : "";
    // Never put truncated proxy garbage in the omnibox
    if (raw && !isSaneUrl(raw)) raw = "";
    $("url").value = raw;
  }
  // Realistic lock / search lead icon
  const lead = $("url-form")?.querySelector(".lead use");
  if (lead) {
    const https = onPage && /^https:/i.test(tab.url || "");
    lead.setAttribute("href", onPage ? (https ? "#i-lock" : "#i-globe") : "#i-search");
  }
  $("bookmark").classList.toggle("on", !!(tab && state.bookmarks.some((b) => b.url === tab.url)));
  // ProxyKit tabs keep their own history list (see pkGo), so Back/Forward enable only when such an entry exists.
  const pkBack = !!(tab && tab.pk && tab.pkIndex > 0);
  const pkFwd = !!(tab && tab.pk && tab.pkIndex >= 0 && tab.pkIndex < (tab.pkHistory?.length || 1) - 1);
  $("back").disabled = !onPage || (!!(tab && tab.pk) && !pkBack);
  $("forward").disabled = !onPage || (!!(tab && tab.pk) && !pkFwd);
  $("reload").disabled = !onPage;
  // Hide home-only chrome while browsing for a cleaner browser feel
  const homeOnly = !onPage && !(tab && (tab.games || tab.movies || tab.ai || tab.chat));
  document.body.classList.toggle("is-home", homeOnly);
  document.body.classList.toggle("is-browsing", onPage);
  const eng = $("status-chip"); if (eng) eng.style.display = homeOnly ? "" : "none";
  const cust = $("customize"); if (cust) cust.style.display = homeOnly ? "" : "none";
  renderFavs();
}

let progTimer;
function startProgress() {
  const p = $("progress");
  p.classList.add("on"); p.style.width = "18%";
  clearInterval(progTimer);
  progTimer = setInterval(() => {
    const w = parseFloat(p.style.width) || 0;
    if (w < 88) p.style.width = (w + (92 - w) * 0.18) + "%";
  }, 160);
}
function endProgress() {
  const p = $("progress");
  clearInterval(progTimer);
  p.style.width = "100%";
  setTimeout(() => { p.classList.remove("on"); p.style.width = "0"; }, 220);
}

/* ---------- favorites ---------- */
function renderFavs() {
  if (typeof renderHomeCards === "function" && $("dq-grid")) renderHomeCards();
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
  if (state.history[0] && state.history[0].url === url) return;
  state.history.unshift({ url, title: title || url, at: Date.now() });
  state.history = state.history.slice(0, 500);
  LS.set("history", state.history);
}
function toggleBookmark() {
  const tab = currentTab();
  if (!tab || !hasPage(tab) || !tab.url) return;
  const i = state.bookmarks.findIndex((b) => b.url === tab.url);
  if (i >= 0) state.bookmarks.splice(i, 1);
  else state.bookmarks.unshift({ url: tab.url, title: tab.title });
  LS.set("bookmarks", state.bookmarks);
  render();
}

function openPanel(kind, tab) {
  if (kind === "settings") {
    $("panel").hidden = true;
    return openSettings({ applyPrefs, state, LS, SEARCH, ACCENTS, WALLPAPERS, applyWallpaper, proxyEngine, hostOf, probeWisp, validWisp, toast, iconCache, render,
      checkProxyKit: (fresh) => checkProxyKit(fresh),
      toggleLowDetail: () => $("home-lowdetail").click(), aboutBlank: () => $("home-aboutblank").click(), uploadPicture: () => $("home-upload").click() }, tab);
  }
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

    const fw = document.createElement("div"); fw.className = "field";
    const lw = document.createElement("label"); lw.textContent = "Wallpaper";
    const walls = document.createElement("div"); walls.className = "walls";
    const mkWall = (id, name, css) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "wall"; b.title = name;
      b.setAttribute("aria-label", name + " wallpaper"); b.dataset.id = id;
      if (css) b.style.background = css;
      b.setAttribute("aria-pressed", String((state.settings.wallpaper || "") === id));
      b.onclick = () => {
        state.settings.wallpaper = id; LS.set("settings", state.settings); applyWallpaper(id);
        for (const x of walls.children) x.setAttribute("aria-pressed", String(x === b));
      };
      return b;
    };
    const curWall = state.settings.wallpaper || "";
    walls.appendChild(mkWall("", "Default", ""));
    if (LS.get("customWall", null)) {
      const cb = mkWall("custom", "Custom upload", "center/cover no-repeat #1a1d28");
      cb.style.backgroundImage = `url("${LS.get("customWall")}")`;
      cb.style.backgroundSize = "cover";
      walls.appendChild(cb);
    }
    for (const w of WALLPAPERS) walls.appendChild(mkWall(w.id, w.name, w.css));
    // Re-sync pressed after all buttons exist
    for (const x of walls.children) x.setAttribute("aria-pressed", String(x.dataset.id === curWall));
    fw.append(lw, walls); body.appendChild(fw);

    const f2b = document.createElement("div"); f2b.className = "field";
    const l2b = document.createElement("label"); l2b.textContent = "Site logos";
    const cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = state.settings.icons !== false;
    const cbl = document.createElement("small"); cbl.style.color = "var(--muted)";
    cbl.textContent = "Fetch tab and favorite logos from DuckDuckGo's icon service when a page doesn't supply one. This sends the site name (not the page) directly, outside the proxy.";
    cb.onchange = () => { state.settings.icons = cb.checked; LS.set("settings", state.settings); iconCache.clear(); render(); };
    f2b.append(l2b, cb, cbl); body.appendChild(f2b);


    const fe = document.createElement("div"); fe.className = "field";
    const le = document.createElement("label"); le.textContent = "Proxy engine";
    const sele = document.createElement("select");
    for (const [v, label] of [["scramjet", "Scramjet (default)"], ["ultraviolet", "Ultraviolet"]]) {
      const o = document.createElement("option"); o.value = v; o.textContent = label; o.selected = v === proxyEngine(); sele.appendChild(o);
    }
    const ne = document.createElement("small"); ne.style.color = "var(--muted)";
    ne.textContent = "The engine rewrites pages so they load through the proxy. If a site breaks, try the other one. Open tabs are closed when you switch.";
    const se = document.createElement("button"); se.className = "btn ghost"; se.textContent = "Save and reload";
    se.onclick = () => {
      if (sele.value === proxyEngine()) { toast("Already using " + sele.options[sele.selectedIndex].text + "."); return; }
      state.settings.proxy = sele.value; LS.set("settings", state.settings); location.reload();
    };
    fe.append(le, sele, se, ne); body.appendChild(fe);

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
    reset.onclick = async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); location.reload(); };
    body.appendChild(reset);
  }
  panel.hidden = false;
}

/* ---------- games ---------- */
// The HALO game library page is gone: every game now lives in the PS5 Emu (HALO Games tab).
const PS5 = "/os/script/Apps/Ps5/index.html";
function openMovies() {
  // HALO Cinema is our own same-origin page: its TMDB/poster/archive calls go to this Worker, so it loads
  // as a plain iframe. Sending it through the proxy would only add a Wisp round trip to every API call.
  let tab = currentTab();
  if (!tab || hasPage(tab)) tab = newTab();
  tab.games = false; tab.movies = true; tab.ai = false; tab.chat = false; tab.title = "Cinema";
  const cf = $("cinema-frame");
  if (!cf.getAttribute("src")) cf.src = "/cinema.html";
  render();
}
function openAI() {
  let tab = currentTab();
  if (!tab || hasPage(tab)) tab = newTab();
  tab.games = false; tab.movies = false; tab.ai = true; tab.chat = false; tab.title = "HALO AI";
  const f = $("ai-frame"); if (!f.getAttribute("src")) f.src = "/ai.html";   // loaded once, then kept alive
  render();
}
function postChat(msg) { try { $("chat-frame").contentWindow?.postMessage({ halo: true, ...msg }, location.origin); } catch {} }
function openChat(channel) {
  // HALO Chat is our own same-origin page (live room over /api/chat), so it loads as a plain iframe and stays alive in the background.
  let tab = currentTab();
  if (!tab || hasPage(tab)) tab = newTab();
  tab.games = false; tab.movies = false; tab.ai = false; tab.chat = true; tab.title = "HALO Chat";
  const f = $("chat-frame"); if (!f.getAttribute("src")) f.src = "/chat.html";
  render();
  if (channel) postChat({ channel });
}
// Messages from the chat page: taskbar / rail navigation and the unread badge.
window.addEventListener("message", (e) => {
  if (e.origin !== location.origin || e.source !== $("chat-frame").contentWindow || !e.data?.halo) return;
  const d = e.data;
  if ("chatUnread" in d) { const b = $("chat-badge"); b.hidden = !d.chatUnread; b.classList.toggle("hot", !!d.mention); b.textContent = d.chatUnread > 99 ? "99+" : String(d.chatUnread); }
  if (!d.go) return;
  const t = currentTab();
  if (d.go === "home" || d.go === "newtab") { if (d.go === "newtab") newTab(); else if (t) resetTab(t); }
  else if (d.go === "ai") openAI();
  else if (d.go === "games") openGames();
  else if (d.go === "cinema") openMovies();
  else if (d.go === "bookmarks") openPanel("bookmarks");
  else if (d.go === "settings") openPanel("settings");
  else if (d.go === "url" && typeof d.url === "string" && /^https?:\/\//i.test(d.url)) navigate(newTab(), d.url);
  else if (d.go === "search" && typeof d.q === "string") navigate(newTab(), d.q.slice(0, 500));
});
function openGames(query) {
  if (top !== self && typeof top.toggleApp === "function") top.toggleApp("files");   // inside HALO OS: open the PS5 Emu window
  else location.href = PS5 + (typeof query === "string" && query ? "?q=" + encodeURIComponent(query) : "");
}

// Address-bar commands (also work from the new-tab search box, favorites and bookmarks): halo//games [search]
function runCommand(input) {
  const cmd = parseCommand(input);
  if (!cmd) return false;
  if (cmd.name === "games") openGames(cmd.arg);
  else if (cmd.name === "movies" || cmd.name === "cinema") openMovies();
  else if (cmd.name === "ai") openAI();
  else if (cmd.name === "chat") openChat();
  else toast("Unknown command. Try halo//games, halo//movies, halo//ai or halo//chat");
  return true;
}

/* ---------- wiring ---------- */
$("new-tab").onclick = () => newTab();
$("side-newtab").onclick = () => newTab();
$("home-newtab").onclick = () => newTab();
$("side-home").onclick = () => { const t = currentTab(); if (t) resetTab(t); };
$("side-games").onclick = () => openGames();
$("side-movies").onclick = () => openMovies();
$("side-ai").onclick = () => openAI();
$("open-ai").onclick = () => openAI();
$("side-bookmarks").onclick = () => openPanel("bookmarks");
$("side-history").onclick = () => openPanel("history");
$("side-settings").onclick = () => openPanel("settings");
$("side-privacy").onclick = () => openPanel("settings");
// Links for the Music and Discord sidebar items. Put your own server invite in DISCORD_URL.
const MUSIC_URL = "https://music.youtube.com";
const DISCORD_URL = "https://discord.com/app";
$("side-chat").onclick = () => openChat();
$("side-music").onclick = () => navigate(currentTab(), MUSIC_URL);
$("side-discord").onclick = () => navigate(currentTab(), DISCORD_URL);
$("side-engine").onclick = () => {
  const t = currentTab();
  if (t && (hasPage(t) || t.games || t.movies || t.ai || t.chat)) resetTab(t);
  const open = $("report-toggle").getAttribute("aria-expanded") !== "true";
  $("report-toggle").setAttribute("aria-expanded", String(open));
  $("report-body").hidden = !open;
  if (open) renderDiagnostics();
  if (open) setTimeout(() => $("report")?.scrollIntoView({ behavior: "smooth", block: "center" }), 30);
};
const setCollapsed = (on) => { $("sidebar").classList.toggle("collapsed", on); $("side-collapse").setAttribute("aria-label", on ? "Expand sidebar" : "Collapse sidebar"); LS.set("sidebarCollapsed", on); };
$("side-collapse").onclick = () => setCollapsed(!$("sidebar").classList.contains("collapsed"));
setCollapsed(false); // the sidebar is part of the home layout; there is no collapse button any more
$("url-form").onsubmit = (e) => { e.preventDefault(); navigate(currentTab(), $("url").value); $("url").blur(); };
$("home-form").onsubmit = (e) => { e.preventDefault(); const v = $("home-input").value; $("home-input").value = ""; navigate(currentTab(), v); };
$("url").onfocus = (e) => e.target.select();
const frameCmd = (cmd) => () => {
  const t = currentTab(); if (!t) return;
  // ProxyKit tabs: Reload re-requests the landed URL; Back/Forward step through the tab's own history list.
  if (t.pk) {
    if (cmd === "reload") pkLoad(t, t.navTarget || t.url, { record: false, keepTitle: true });
    else pkGo(t, cmd === "back" ? -1 : 1);
    return;
  }
  if (t.frame) { try { t.loading = true; startProgress(); t.frame[cmd](); } catch (err) { t.loading = false; endProgress(); toast("That didn't work: " + err.message); } }
};
$("back").onclick = frameCmd("back");
$("forward").onclick = frameCmd("forward");
$("reload").onclick = frameCmd("reload");
$("home").onclick = () => { const t = currentTab(); if (t) resetTab(t); };
$("bookmark").onclick = toggleBookmark;
$("open-bookmarks").onclick = () => openPanel("bookmarks");
$("open-history").onclick = () => openPanel("history");
$("open-settings").onclick = () => openPanel("settings");
$("open-games").onclick = () => openGames();
$("home-ai").onclick = () => openAI();
$("home-library").onclick = () => openGames();
$("home-links").onclick = () => openPanel("bookmarks");
$("home-cinema") && ($("home-cinema").onclick = () => openMovies());
$("customize").onclick = () => openPanel("settings");
$("panel-close").onclick = () => ($("panel").hidden = true);
$("fullscreen").onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); };
$("report-toggle").onclick = () => {
  const open = $("report-toggle").getAttribute("aria-expanded") !== "true";
  $("report-toggle").setAttribute("aria-expanded", String(open));
  $("report-body").hidden = !open;
  if (open) renderDiagnostics();
};
$("pf-switch").onclick = () => recoverTab(currentTab());
$("pf-reload").onclick = () => { hideFailure(); const t = currentTab(); if (t && hasPage(t)) frameCmd("reload")(); };
$("pf-close").onclick = hideFailure;
let selfTestLastText = "";
$("rep-selftest").onclick = async () => {
  const btn = $("rep-selftest"), out = $("rep-selftest-out");
  btn.disabled = true; btn.textContent = "Testing…"; out.hidden = false; out.textContent = "";
  if (!state.ready && state.engine.phase === "idle") { try { await startEngine(); } catch {} }
  const row = (s) => {
    const li = document.createElement("li"); li.className = s.ok ? "" : "fail";
    const b = document.createElement("b"); b.textContent = s.ok ? "PASS" : "FAIL";
    const n = document.createElement("span"); n.textContent = s.name + (s.ok && s.detail ? " · " + s.detail : "");
    const m = document.createElement("span"); m.textContent = s.ms + " ms";
    li.append(b, n, m);
    if (!s.ok && s.detail) { const e = document.createElement("em"); e.textContent = s.detail; li.append(e); }
    out.append(li);
  };
  const res = await runSelfTest({
    fetch: (u, i) => fetch(u, i),
    openSocket: () => new Promise((ok, no) => {
      const ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/wisp/");
      ws.onopen = () => { ws.close(); ok(); }; ws.onerror = () => no(new Error("socket error")); ws.onclose = (e) => no(new Error("closed " + e.code));
    }),
    transport: state.transport || null,
    swRegistered: async () => !!(await navigator.serviceWorker?.getRegistration?.()),
  }, row);
  selfTestLastText = res.text + "\n\n" + diagnosticsText();
  btn.disabled = false; btn.textContent = "Run self-test again";
  try { await navigator.clipboard.writeText(selfTestLastText); toast(res.ok ? "All checks passed. Report copied." : "Some checks failed. Report copied: paste it to share."); } catch { toast(res.ok ? "All checks passed." : "Some checks failed."); }
};
$("rep-engine-switch").onclick = () => openPanel("settings", "network");
$("rep-copy").onclick = async () => {
  const text = diagnosticsText();
  try { await navigator.clipboard.writeText(text); toast("Diagnostics copied."); } catch { prompt("Copy these diagnostics:", text); }
};
$("rep-retry").onclick = () => { initProxy().then(() => checkWisp(true)); };
$("engine-pill").onclick = () => {
  if (state.engine.phase === "error") { toast("Retrying the proxy engine…"); initProxy().then(() => checkWisp(true)); return; }
  toast($("rep-big").textContent);
};

/* Floating top-bar + action pills (Lumen-style home) */
const safeOn = (id, fn) => { const el = $(id); if (el) el.onclick = fn; };
safeOn("float-home", () => { const t = currentTab(); if (t) resetTab(t); });
safeOn("float-search", () => $("home-input")?.focus());
safeOn("float-ai", () => openAI());
safeOn("float-games", () => openGames());
safeOn("float-cinema", () => openMovies());
safeOn("float-bookmarks", () => openPanel("bookmarks"));
safeOn("float-history", () => openPanel("history"));
safeOn("float-settings", () => openPanel("settings"));
safeOn("float-user", () => openPanel("settings"));
safeOn("float-account", () => openPanel("settings"));
safeOn("float-chat", () => openChat());
safeOn("home-api", () => openPanel("settings", "network"));
safeOn("home-wallpapers", () => openPanel("settings"));
safeOn("home-upload", () => {
  const input = document.createElement("input");
  input.type = "file"; input.accept = "image/*";
  input.onchange = () => {
    const f = input.files?.[0]; if (!f) return;
    if (f.size > 8 * 1024 * 1024) { toast("Image too large (max 8 MB)"); return; }
    const r = new FileReader();
    r.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          // Downscale large images so localStorage stays fast
          const max = 1920;
          let w = img.naturalWidth, h = img.naturalHeight;
          if (w > max || h > max) {
            const s = max / Math.max(w, h);
            w = Math.round(w * s); h = Math.round(h * s);
          }
          const c = document.createElement("canvas");
          c.width = w; c.height = h;
          c.getContext("2d").drawImage(img, 0, 0, w, h);
          const data = c.toDataURL("image/jpeg", 0.82);
          LS.set("customWall", data);
          state.settings.wallpaper = "custom";
          LS.set("settings", state.settings);
          applyWallpaper("custom");
          toast("Custom wallpaper applied");
        } catch (err) { toast("Could not apply wallpaper"); }
      };
      img.onerror = () => toast("Could not read that image");
      img.src = r.result;
    };
    r.readAsDataURL(f);
  };
  input.click();
});
safeOn("home-aboutblank", () => {
  const t = currentTab();
  if (!t || !t.url) { toast("Open a page first, then use About:Blank"); return; }
  try {
    const w = window.open("about:blank", "_blank");
    if (!w) { toast("Popup blocked — allow popups for About:Blank"); return; }
    w.document.write(`<!doctype html><title>${sanitize(t.title || "HALO")}</title><style>html,body{margin:0;height:100%}iframe{border:0;width:100%;height:100%}</style><iframe src="${sanitize(t.url)}" allowfullscreen></iframe>`);
    w.document.close();
  } catch (err) { toast("About:Blank failed: " + err.message); }
});
safeOn("home-lowdetail", () => {
  state.settings.lowDetail = !state.settings.lowDetail;
  LS.set("settings", state.settings);
  document.documentElement.dataset.lowdetail = state.settings.lowDetail ? "1" : "0";
  const lab = $("lowdetail-label");
  if (lab) lab.textContent = "Low Detail Mode: " + (state.settings.lowDetail ? "On" : "Off");
  toast(state.settings.lowDetail ? "Low detail mode on — lighter effects" : "Low detail mode off");
});
// Restore low-detail + custom wallpaper on load
applyPrefs(state.settings);
if (state.settings.lowDetail) {
  document.documentElement.dataset.lowdetail = "1";
  const lab = $("lowdetail-label"); if (lab) lab.textContent = "Low Detail Mode: On";
}
if (state.settings.wallpaper === "custom" || (!state.settings.wallpaper && LS.get("customWall", null))) {
  if (state.settings.wallpaper !== "custom") {
    state.settings.wallpaper = "custom";
    LS.set("settings", state.settings);
  }
  applyWallpaper("custom");
}
document.addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const k = (e.key || "").toLowerCase();
  if (mod && !e.altKey && !e.shiftKey && k === "t") { e.preventDefault(); newTab(); }
  if (mod && !e.altKey && !e.shiftKey && k === "w") { e.preventDefault(); const t = currentTab(); if (t) closeTab(t.id); }
  if (mod && !e.altKey && !e.shiftKey && k === "l") { e.preventDefault(); $("url").focus(); }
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
  if (full) return "Users online: " + (n != null ? n.toLocaleString() : "10,000") + " · full";
  if (n == null || n < 1) return "Users online: 1";
  return "Users online: " + n.toLocaleString();
}
function showOnline(n, full) {
  state.online = n;
  state.onlineFull = !!full;
  const text = formatOnline(n, full);
  const short = n == null || n < 1 ? "1 online" : (n === 1 ? "1 online" : n.toLocaleString() + " online");
  const chip = $("online-chip-text"); if (chip) chip.textContent = text;
  const uc = $("user-count"); if (uc) uc.textContent = "User count: " + (full ? "10,000+" : (n == null || n < 1 ? 1 : n).toLocaleString());
  const pill = $("online-pill-text"); if (pill) pill.textContent = short;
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

// Show the welcome note once per update, not on every page load (it used to cover the Games page each visit).
{
  const WELCOME_VERSION = "2026-12-11";
  const dlg = $("welcome-dialog");
  if (LS.get("welcome", "") !== WELCOME_VERSION) {
    try { dlg.showModal(); } catch { dlg.setAttribute("open", ""); }
    dlg.addEventListener("close", () => LS.set("welcome", WELCOME_VERSION), { once: true });
  }
}
newTab();
renderStatus();
// Paint the home UI first, then fetch and start the proxy in the browser's idle time (the bundles are ~3 MB).
// On Save-Data / 2G connections it waits until the first page is opened instead (navigate() starts it).
const startEngine = () => initProxy().then(checkWisp);
if (shouldDeferEngine()) setEngine("idle");
else if (typeof requestIdleCallback === "function") requestAnimationFrame(() => requestIdleCallback(startEngine, { timeout: 1500 }));
else setTimeout(startEngine, 60);
startPresence();

/* ---------- phone navigation bar ---------- */
// The sidebar is hidden on small screens, so this bar gives the same shortcuts. It clicks the sidebar buttons,
// so every shortcut keeps exactly one implementation.
{
  const nav = $("mobile-nav");
  if (nav) {
    nav.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-go]"); if (!b) return;
      const target = $(b.dataset.go); if (target) target.click();
    });
    const src = $("chat-badge"), dst = $("mn-badge");
    if (src && dst) new MutationObserver(() => {
      dst.hidden = src.hidden; dst.textContent = src.textContent; dst.classList.toggle("hot", src.classList.contains("hot"));
    }).observe(src, { attributes: true, childList: true, characterData: true, subtree: true });
  }
}
