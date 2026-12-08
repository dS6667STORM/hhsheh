// HALO Browser - UI + Scramjet integration.
// Engine: Scramjet controller API (see Scramjet wiki: "Install into an existing app", Option B).
// Globals provided by the <script> tags in index.html:
//   $scramjetController (controller.api.js), LibcurlTransport (libcurl/index.js)

import { createGamesUI } from "/js/games-ui.js";
import { prepareHtml, isJsdelivrHtml, parseCommand } from "/js/games-core.js";

const BRAND = { logo: "HALO", name: "HALO Browser" };

const $ = (id) => document.getElementById(id);
const NS = "http://www.w3.org/2000/svg";
const LS = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem("halo:" + k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem("halo:" + k, JSON.stringify(v)); } catch {} },
};

const SEARCH = {
  duckduckgo: "https://duckduckgo.com/?q=%s",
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
  if (state.settings.icons && h) cands.push(`https://icons.duckduckgo.com/ip3/${h}.ico`);
  const cached = iconCache.get(h);
  if (cached === false) return;
  if (cached) { cands.length = 0; cands.push(cached); }
  const tryNext = () => {
    const src = cands.shift();
    if (!src) { iconCache.set(h, false); return; }
    const img = new Image();
    img.alt = ""; img.decoding = "async"; img.referrerPolicy = "no-referrer";
    img.onload = () => {
      if (img.naturalWidth < 2) return tryNext();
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
  return SEARCH[state.settings.engine].replace("%s", encodeURIComponent(v));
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
    const timer = setTimeout(() => end(false), ms);
    if (cancel) cancel.push(() => end(false));
    try { ws = new WebSocket(url); } catch { return end(false); }
    ws.binaryType = "arraybuffer";
    ws.onmessage = () => end(true);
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

async function initProxy() {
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
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await withTimeout(navigator.serviceWorker.ready, 15000, "The service worker never became active.");
      return navigator.serviceWorker.controller || reg.active;
    })();
    const wispP = (async () => {
      await wispListReady;
      const own = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/wisp/";
      state.wispUsed = "";
      if (state.settings.wisp === "auto") {
        // Your own backend (WISP_ORIGIN) joins the race with a head start. The built-in Worker one stays the fallback.
        const j = await withTimeout(getHealth(), 2500, "healthz timeout").catch(() => null);
        const ownBackend = Boolean(j && j.mode === "origin");
        const urls = ownBackend ? [own, ...state.wispList] : state.wispList;
        const pick = await picker.choose(urls, { prefer: ownBackend ? [own] : [] });
        if (pick.url) {
          state.wispUsed = pick.url === own ? "" : pick.url;
          // A stored winner is used instantly; confirm it in the background.
          if (pick.source === "cached" && pick.url !== own) {
            picker.verify(pick.url).then((ok) => {
              if (ok) return;
              if (state.pages === 0) location.reload(); else toast("Your Wisp server stopped answering. Reload to pick another.");
            });
          }
          // About hourly: a small background re-check that applies from the next load.
          if (pick.needsRecheck) picker.recheck(urls);
        } else toast("No listed Wisp server answered. Using the built-in one.");
      } else state.wispUsed = customWisp();
      return state.wispUsed || own;
    })();
    const [sw, wisp] = await Promise.all([swP, wispP]);
    step = "Creating controller";
    const { Controller } = window.$scramjetController;
    const transport = new window.LibcurlTransport.LibcurlClient({ wisp });
    // Use Scramjet defaults: no Turbo flags or experimental compatibility trade-offs.
    const controller = new Controller({ serviceworker: sw, transport });
    await withTimeout(controller.wait(), 15000, "The controller did not respond within 15 seconds.");

    state.controller = controller;
    state.ready = true;
    setEngine("ready");
  } catch (err) {
    console.error(err);
    state.ready = false;
    setEngine("error", `${step}: ${(err && err.message) || err}`);
  }
}

/* ---------- tabs ---------- */
function makeIframe(id) {
  const iframe = document.createElement("iframe");
  // autoplay / encrypted-media / picture-in-picture are required for YouTube and other video players.
  iframe.setAttribute("allow", "fullscreen; autoplay; encrypted-media; picture-in-picture; clipboard-read; clipboard-write; accelerometer; gyroscope; web-share");
  iframe.setAttribute("allowfullscreen", "");
  iframe.dataset.tab = id;
  $("frames").appendChild(iframe);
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

function navigate(tab, input, title) {
  if (!tab) return;
  if (runCommand(input)) return;
  const url = toUrl(input);
  if (!url) { toast("That address isn't valid. Only http and https are supported."); return; }
  if (!state.ready) {
    toast(state.engine.phase === "starting"
      ? "The engine is still starting. Try again in a moment."
      : "The proxy engine is offline. Open the connection report for details.");
    return;
  }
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
    tab.frame.go(url);
  } catch (err) {
    console.error(err);
    tab.loading = false; endProgress(); render();
    toast("Couldn't open that page: " + ((err && err.message) || err));
  }
}

function realUrl(tab) {
  try { const u = tab.frame && tab.frame.url; return u ? String(u) : tab.url; } catch { return tab.url; }
}
function onFrameLoad(tab) {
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
    const link = doc && doc.querySelector('link[rel~="icon" i], link[rel="shortcut icon" i]');
    tab.icon = link && link.href ? link.href : "";
  } catch {}
  if (tab.url) { addHistory(tab.url, tab.title); state.pages++; renderStatus(); }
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
    if (t.frame) makeLogo(fav, hostOf(t.url), t.icon);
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
  $("newtab").classList.toggle("hidden", !!(tab && (tab.frame || tab.games || tab.movies || tab.ai)));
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
    cbl.textContent = "Fetch tab and favorite logos from DuckDuckGo's icon service when a page doesn't supply one. This sends the site name (not the page) directly, outside the proxy.";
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
    reset.onclick = async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); location.reload(); };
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
  let tab = currentTab();
  if (!tab || tab.frame) tab = newTab();
  tab.games = false; tab.ai = false; tab.movies = true; tab.title = "HALO Movies";
  render();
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
  else if (cmd.name === "movies") openMovies();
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
$("movies-browse").onclick = () => $("movies-search").focus();
const movieCollections = [
  ["Silent-era classics", "silent film public domain", "#b7a38a", "01"],
  ["Golden-age cinema", "classic cinema public domain", "#7d8fa8", "02"],
  ["Vintage animation", "public domain vintage animation", "#9d7c9f", "03"],
  ["Documentary films", "public domain documentary films", "#718f83", "04"],
  ["Classic science fiction", "public domain science fiction films", "#748eaa", "05"],
  ["Short films", "public domain short films", "#a1846e", "06"]
];
const mc = $("movies-cards");
movieCollections.forEach(([name, query, color, num]) => { const a=document.createElement("button"); a.className="movie-collection"; a.style.setProperty("--poster-tone",color); a.innerHTML=`<span class="collection-number">${num}</span><span class="collection-art">HALO</span><strong>${name}</strong><small>Explore the collection</small>`; a.onclick=()=>openMoviePage(`https://archive.org/search?query=${encodeURIComponent(query)}`,name); mc.appendChild(a); });
const providers = [["YouTube","https://www.youtube.com/"],["PBS","https://www.pbs.org/video/"],["Internet Archive","https://archive.org/details/movies"],["Kanopy","https://www.kanopy.com/"]];
providers.forEach(([name,url])=>{const b=document.createElement("button");b.className="provider-card";b.textContent=name;b.onclick=()=>openMoviePage(url,name);$("movies-providers").appendChild(b);});
function openMoviePage(url,title){ const t=currentTab(); if(!t)return; const splash=$("movies-loading"); if(splash){splash.classList.add("show");splash.setAttribute("aria-hidden","false");} setTimeout(()=>{ if(splash){splash.classList.remove("show");splash.setAttribute("aria-hidden","true");} navigate(t,url,title); },90); }
async function searchMoviePosters(query) {
  const shelf = $("movies-results-shelf"), grid = $("movies-results");
  shelf.hidden = false; grid.replaceChildren();
  const status = document.createElement("p");
  status.className = "movies-results-status"; status.textContent = "Searching the movie catalog…";
  grid.appendChild(status);
  try {
    const response = await fetch(`/api/movies/search?q=${encodeURIComponent(query)}`, { headers: { Accept: "application/json" } });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Movie search is unavailable.");
    grid.replaceChildren();
    if (!data.results?.length) { status.textContent = "No matching movies found."; grid.appendChild(status); return; }
    for (const item of data.results) {
      const card = document.createElement("button");
      card.type = "button"; card.className = "movie-result-card";
      const poster = document.createElement("img");
      poster.alt = ""; poster.loading = "lazy"; poster.decoding = "async"; poster.width = 76; poster.height = 114;
      if (item.poster_path) poster.src = `/api/movies/poster?path=${encodeURIComponent(item.poster_path)}`;
      else poster.classList.add("poster-missing");
      const copy = document.createElement("span"); copy.className = "movie-result-copy";
      const title = document.createElement("strong"); title.textContent = item.title + (item.year ? ` (${item.year})` : "");
      const overview = document.createElement("small"); overview.textContent = item.overview || "No description available.";
      const action = document.createElement("em"); action.textContent = "Find a playable page →";
      copy.append(title, overview, action); card.append(poster, copy);
      card.addEventListener("click", () => openMoviePage(`https://archive.org/search?query=${encodeURIComponent(item.title + " movie")}`, item.title));
      grid.appendChild(card);
    }
  } catch (error) { status.textContent = error.message || "Movie search failed."; grid.replaceChildren(status); }
}
$("movies-search-form").onsubmit=e=>{
  e.preventDefault(); const v=$("movies-search").value.trim();
  if (v.length >= 2) searchMoviePosters(v);
};
$("movies-player-form").onsubmit=e=>{e.preventDefault();const v=$("movies-player-url").value.trim();if(v)openMoviePage(v,"HALO Player");};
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

newTab();
renderStatus();
initProxy().then(checkWisp);
