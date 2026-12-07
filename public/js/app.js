// HALO BROWSER - UI + Scramjet integration.
// NOTE: Scramjet's API is alpha and changes between releases. The integration below follows
// the documented ScramjetController / createFrame / bare-mux (epoxy over Wisp) pattern.
import { BareMuxConnection } from "/baremux/index.mjs";

const $ = (id) => document.getElementById(id);
const LS = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem("halo:" + k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem("halo:" + k, JSON.stringify(v)); } catch {} },
};

const SEARCH = {
  duckduckgo: "https://duckduckgo.com/?q=%s",
  bing: "https://www.bing.com/search?q=%s",
  brave: "https://search.brave.com/search?q=%s",
};
const QUICK = [
  ["DuckDuckGo", "https://duckduckgo.com"],
  ["Wikipedia", "https://www.wikipedia.org"],
  ["Hacker News", "https://news.ycombinator.com"],
  ["Example", "https://example.com"],
];

const state = {
  settings: LS.get("settings", { engine: "duckduckgo" }),
  bookmarks: LS.get("bookmarks", []),
  history: LS.get("history", []),
  tabs: [],
  active: null,
  scramjet: null,
  ready: false,
};
let tabSeq = 0;

/* ---------- URL handling (client-side validation) ---------- */
function toUrl(input) {
  const v = input.trim();
  if (!v) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return sanitize(v);
  if (/^[^\s]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(v) || /^localhost(:\d+)?$/i.test(v)) return sanitize("https://" + v);
  return SEARCH[state.settings.engine].replace("%s", encodeURIComponent(v));
}
function sanitize(u) {
  try {
    const url = new URL(u);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    return url.toString();
  } catch { return null; }
}

/* ---------- Scramjet init ---------- */
async function initProxy() {
  const status = $("status");
  try {
    if (!("serviceWorker" in navigator)) throw new Error("Service workers are not supported in this browser.");
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    await navigator.serviceWorker.ready;

    const { ScramjetController } = $scramjetLoadController();
    const scramjet = new ScramjetController({
      prefix: "/service/",
      files: {
        wasm: "/scram/scramjet.wasm.wasm",
        all: "/scram/scramjet.all.js",
        sync: "/scram/scramjet.sync.js",
      },
      flags: { captureErrors: true },
    });
    await scramjet.init();

    const wisp = (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/wisp/";
    const conn = new BareMuxConnection("/baremux/worker.js");
    await conn.setTransport("/epoxy/index.mjs", [{ wisp }]);

    state.scramjet = scramjet;
    state.ready = true;
    status.textContent = "Proxy engine ready";
    status.className = "status";
    void reg;
  } catch (err) {
    console.error(err);
    status.textContent = "Proxy engine failed to start: " + (err && err.message || err);
    status.className = "status err";
  }
}

/* ---------- Tabs ---------- */
function newTab(url) {
  const id = ++tabSeq;
  const iframe = document.createElement("iframe");
  iframe.setAttribute("allow", "fullscreen; clipboard-read; clipboard-write");
  iframe.dataset.tab = id;
  $("frames").appendChild(iframe);
  const tab = { id, iframe, title: "New Tab", url: "", frame: null, loading: false };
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

function navigate(tab, input) {
  const url = toUrl(input);
  if (!url) { setStatusErr("That address isn't valid. Only http and https are supported."); return; }
  if (!state.ready) { setStatusErr("Proxy engine isn't ready yet."); return; }
  if (!tab.frame) {
    tab.frame = state.scramjet.createFrame(tab.iframe);
    tab.iframe.addEventListener("load", () => onFrameLoad(tab));
  }
  tab.loading = true;
  tab.url = url;
  tab.title = new URL(url).hostname;
  render();
  startProgress();
  tab.frame.go(url);
}

function realUrl(tab) {
  try {
    const u = tab.frame && tab.frame.url;
    return u ? String(u) : tab.url;
  } catch { return tab.url; }
}

function onFrameLoad(tab) {
  tab.loading = false;
  tab.url = realUrl(tab);
  try {
    const doc = tab.iframe.contentDocument;
    if (doc && doc.title) tab.title = doc.title;
  } catch {}
  if (tab.url) addHistory(tab.url, tab.title);
  endProgress();
  render();
}

/* ---------- Rendering ---------- */
function render() {
  const bar = $("tabs");
  bar.textContent = "";
  for (const t of state.tabs) {
    const el = document.createElement("div");
    el.className = "tab" + (t.id === state.active ? " active" : "");
    el.setAttribute("role", "tab");
    const title = document.createElement("span");
    title.className = "t";
    title.textContent = (t.loading ? "… " : "") + t.title;
    const x = document.createElement("button");
    x.className = "x"; x.textContent = "×"; x.setAttribute("aria-label", "Close tab");
    x.onclick = (e) => { e.stopPropagation(); closeTab(t.id); };
    el.append(title, x);
    el.onclick = () => activate(t.id);
    bar.appendChild(el);
  }
  const tab = currentTab();
  $("newtab").classList.toggle("hidden", !!(tab && tab.frame));
  if (document.activeElement !== $("url")) $("url").value = tab && tab.frame ? tab.url : "";
  $("bookmark").textContent = tab && state.bookmarks.some((b) => b.url === tab.url) ? "★" : "☆";
  $("back").disabled = $("forward").disabled = !(tab && tab.frame);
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
function setStatusErr(msg) { const s = $("status"); s.textContent = msg; s.className = "status err"; }

/* ---------- History / bookmarks / settings ---------- */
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
  $("panel-title").textContent = { bookmarks: "Bookmarks", history: "History", settings: "Settings" }[kind];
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
        const del = document.createElement("button"); del.className = "icon small"; del.textContent = "×";
        del.setAttribute("aria-label", "Remove");
        del.onclick = (e) => { e.stopPropagation(); onDelete(it); openPanel(kind); };
        row.appendChild(del);
      }
      row.onclick = () => { const t = currentTab(); navigate(t, it.url); panel.hidden = true; };
      body.appendChild(row);
    }
  };
  if (kind === "bookmarks") list(state.bookmarks, "No bookmarks yet.", (it) => { state.bookmarks = state.bookmarks.filter((b) => b !== it); LS.set("bookmarks", state.bookmarks); render(); });
  if (kind === "history") {
    const clear = document.createElement("button"); clear.className = "btn"; clear.textContent = "Clear history";
    clear.onclick = () => { state.history = []; LS.set("history", []); openPanel("history"); };
    body.appendChild(clear);
    list(state.history, "No history yet.");
  }
  if (kind === "settings") {
    const f = document.createElement("div"); f.className = "field";
    const l = document.createElement("label"); l.textContent = "Search engine";
    const sel = document.createElement("select");
    for (const k of Object.keys(SEARCH)) { const o = document.createElement("option"); o.value = k; o.textContent = k; o.selected = state.settings.engine === k; sel.appendChild(o); }
    sel.onchange = () => { state.settings.engine = sel.value; LS.set("settings", state.settings); };
    f.append(l, sel); body.appendChild(f);
    const reset = document.createElement("button"); reset.className = "btn"; reset.textContent = "Reset proxy engine (unregister service worker)";
    reset.onclick = async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); location.reload(); };
    body.appendChild(reset);
  }
  panel.hidden = false;
}

/* ---------- Wiring ---------- */
$("new-tab").onclick = () => newTab();
$("url-form").onsubmit = (e) => { e.preventDefault(); const t = currentTab(); navigate(t, $("url").value); $("url").blur(); };
$("home-form").onsubmit = (e) => { e.preventDefault(); const v = $("home-input").value; $("home-input").value = ""; navigate(currentTab(), v); };
$("url").onfocus = (e) => e.target.select();
$("back").onclick = () => { const t = currentTab(); if (t && t.frame) { t.loading = true; startProgress(); t.frame.back(); } };
$("forward").onclick = () => { const t = currentTab(); if (t && t.frame) { t.loading = true; startProgress(); t.frame.forward(); } };
$("reload").onclick = () => { const t = currentTab(); if (t && t.frame) { t.loading = true; startProgress(); t.frame.reload(); } };
$("home").onclick = () => { const t = currentTab(); if (!t) return; t.iframe.removeAttribute("src"); t.frame = null; t.url = ""; t.title = "New Tab"; render(); };
$("bookmark").onclick = toggleBookmark;
$("open-bookmarks").onclick = () => openPanel("bookmarks");
$("open-history").onclick = () => openPanel("history");
$("open-settings").onclick = () => openPanel("settings");
$("panel-close").onclick = () => ($("panel").hidden = true);
$("fullscreen").onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); };
document.addEventListener("keydown", (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key === "t") { e.preventDefault(); newTab(); }
  if (mod && e.key === "w") { e.preventDefault(); const t = currentTab(); if (t) closeTab(t.id); }
  if (mod && e.key === "l") { e.preventDefault(); $("url").focus(); }
});

const quick = $("quick");
for (const [name, url] of QUICK) {
  const b = document.createElement("button"); b.textContent = name;
  b.onclick = () => navigate(currentTab(), url);
  quick.appendChild(b);
}

newTab();
initProxy();
