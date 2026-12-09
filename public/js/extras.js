// HALO extras: session restore, recently closed tabs, keyboard shortcuts, network tools,
// privacy dashboard, reader mode and settings backup. One "Tools" entry in the sidebar.
import { THEMES, readableAccent, applyTheme, PERMISSIONS, buildAllow } from "./boot.js";
export { THEMES, readableAccent, applyTheme, PERMISSIONS, buildAllow };
const IMPORT_SETTINGS = ["engine", "accent", "icons"]; // never "wisp": an imported file must not choose your proxy server

export function diagnose(s) {
  const out = [];
  if (!s.online) out.push(["bad", "You are offline. Check Wi-Fi or mobile data; HALO reconnects when the network returns."]);
  if (s.enginePhase === "error") out.push(["bad", "The proxy engine failed to start" + (s.engineDetail ? " (" + s.engineDetail + ")" : "") + ". Tap Retry engine; if it keeps failing, use Reset proxy engine in Settings."]);
  else if (s.enginePhase === "starting") out.push(["warn", "The proxy engine is still starting. Pages open as soon as it is ready."]);
  if (s.wispConfigured === false) out.push(["warn", "No private backend is configured, so shared or built-in servers are used. They are slower and cannot reach some sites."]);
  if (s.rtt != null && s.rtt > 600) out.push(["warn", "Latency to HALO is high (" + s.rtt + " ms). Try another network, or host the Wisp backend closer to you."]);
  if (s.saveData) out.push(["info", "Data Saver is on, so HALO skips connection warm-up."]);
  if (!out.length) out.push(["ok", "No problems found."]);
  return out;
}

export function sanitizeImport(text) {
  let o; try { o = JSON.parse(text); } catch { return null; }
  if (!o || o.app !== "halo" || !o.data || typeof o.data !== "object") return null;
  const d = o.data, data = {};
  if (d.settings && typeof d.settings === "object" && !Array.isArray(d.settings)) {
    data.settings = {};
    for (const k of IMPORT_SETTINGS) {
      const v = d.settings[k];
      if (typeof v === "boolean" || (typeof v === "string" && v.length <= 40)) data.settings[k] = v;
    }
  }
  const links = (arr, cap, withFolder) => Array.isArray(arr)
    ? arr.filter((x) => x && typeof x.url === "string" && /^https?:\/\//i.test(x.url)).slice(0, cap)
        .map((x) => ({ url: x.url.slice(0, 2000), title: String(x.title || x.url).slice(0, 200), ...(withFolder && typeof x.folder === "string" && x.folder.trim() ? { folder: x.folder.trim().slice(0, 40) } : {}) }))
    : undefined;
  const b = links(d.bookmarks, 500, true), f = links(d.favorites, 20);
  if (b) data.bookmarks = b;
  if (f) data.favorites = f;
  return data;
}

export function extractArticle(doc) {
  const len = (n) => [...n.querySelectorAll(":scope > p")].reduce((a, p) => a + p.textContent.trim().length, 0);
  let best = null, top = 0;
  for (const n of doc.querySelectorAll("article, main, [role=main], div, section")) { const s = len(n); if (s > top) { top = s; best = n; } }
  if (!best || top < 400) return null;
  const blocks = [...best.querySelectorAll("h1,h2,h3,p,li,blockquote")]
    .map((n) => ({ tag: n.tagName.toLowerCase(), text: n.textContent.replace(/\s+/g, " ").trim() }))
    .filter((b) => b.text.length > (/^h/.test(b.tag) ? 0 : 20)).slice(0, 400);
  return { title: (doc.querySelector("h1")?.textContent || doc.title || "").trim(), blocks };
}

// Website translation through Google's translate.goog mirror (no key needed; not every site works).
export function translateUrl(url, lang) {
  let u; try { u = new URL(url); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.port || !/^[a-z0-9.-]+$/i.test(u.hostname) || u.hostname.endsWith(".translate.goog") || !/^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(lang)) return null;
  const t = new URL(u); t.protocol = "https:"; t.host = u.hostname.replace(/-/g, "--").replace(/\./g, "-") + ".translate.goog";
  for (const [k, v] of [["_x_tr_sl", "auto"], ["_x_tr_tl", lang], ["_x_tr_hl", lang], ["_x_tr_pto", "wapp"]]) t.searchParams.set(k, v);
  return t.toString();
}
export function originalUrl(url) {
  let u; try { u = new URL(url); } catch { return null; }
  if (!u.hostname.endsWith(".translate.goog")) return null;
  const o = new URL(u); o.host = u.hostname.slice(0, -15).replace(/--/g, "\0").replace(/-/g, ".").replace(/\0/g, "-");
  for (const k of [...o.searchParams.keys()]) if (k.startsWith("_x_tr_")) o.searchParams.delete(k);
  return o.toString();
}

export function buildPagePrompt(kind, page, question) {
  const ask = { summary: "Summarize this page in a few short paragraphs.", simple: "Explain this page in simple terms.", points: "List the key points of this page as short bullets." }[kind] || question || "Answer my question about this page.";
  return ask + "\n\nPage title: " + page.title + "\nPage address: " + page.url + "\n\nPage text (may be cut off):\n" + page.text.slice(0, 8000);
}

export function cleanHome(h = {}) {
  const s = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");
  const url = s(h.url, 2000);
  return { text: s(h.text, 16), placeholder: s(h.placeholder, 60), url: /^https?:\/\/[^\s]+$/i.test(url) ? url : "" };
}
export function validProfileWisp(v, httpsPage = true) {
  if (v === "auto" || v === "") return true;
  if (typeof v !== "string" || v.length > 300 || !/^wss?:\/\/[^\s/]+(\/\S*)?$/i.test(v)) return false;
  return !(/^ws:\/\//i.test(v) && httpsPage && !/^ws:\/\/(localhost|127\.0\.0\.1)([:/]|$)/i.test(v));
}
export function groupBookmarks(list, extra = []) {
  const m = new Map([["", []]]);
  for (const f of extra) if (f) m.set(f, []);
  for (const b of list) { const f = b.folder || ""; if (!m.has(f)) m.set(f, []); m.get(f).push(b); }
  return [...m].sort((a, b) => (a[0] === "" ? -1 : b[0] === "" ? 1 : a[0].localeCompare(b[0]))).map(([folder, items]) => ({ folder, items }));
}

const SHORTCUTS = [
  ["Ctrl/Cmd + T", "New tab"], ["Ctrl/Cmd + W", "Close tab"], ["Ctrl/Cmd + Shift + T", "Reopen closed tab"],
  ["Ctrl/Cmd + L", "Focus address bar"], ["Ctrl/Cmd + D", "Bookmark page"], ["Ctrl/Cmd + Shift + H", "History"],
  ["Ctrl/Cmd + Shift + R", "Reader mode"], ["Alt + Left / Right", "Back / Forward"], ["?", "This list"], ["Esc", "Close panel or reader"],
];
const CSS = ".reader{position:fixed;inset:0;z-index:60;overflow:auto;background:#161617;color:#e8e8ea;padding:calc(env(safe-area-inset-top,0px) + 12px) 16px 40px}" +
  ".reader .bar{position:sticky;top:0;display:flex;gap:8px;justify-content:flex-end}.reader button{min-width:44px;min-height:44px}" +
  ".reader article{max-width:42rem;margin:0 auto;font-size:var(--fs,18px);line-height:1.7;font-family:Georgia,serif}" +
  ".reader h1,.reader h2,.reader h3{font-family:system-ui,sans-serif;line-height:1.25}" +
  "#frames.split iframe.active,#frames.split iframe.pair{display:block;inset:0 auto auto 0;width:50%;height:100%}#frames.split iframe.pair{left:50%;box-shadow:-1px 0 0 var(--line)}" +
  "@media(max-width:700px){#frames.split iframe.active,#frames.split iframe.pair{width:100%;height:50%}#frames.split iframe.pair{left:0;top:50%}}" +
  "html.calm *,html.calm *::before,html.calm *::after{animation:none!important;transition:none!important}@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;transition-duration:.01ms!important}}";

export function initExtras({ state, LS, $, toast, newTab, closeTab, activate, navigate, currentTab }) {
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const panel = $("panel");
  const show = (title, ...nodes) => { $("panel-title").textContent = title; $("panel-body").replaceChildren(...nodes); panel.hidden = false; };
  const row = (title, sub, fn) => {
    const r = el("div", { className: "row", tabIndex: 0 }, el("div", { className: "main" }, el("b", { textContent: title }), el("small", { textContent: sub || "" })));
    r.setAttribute("role", "button"); r.onclick = fn;
    r.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); } };
    return r;
  };
  document.head.appendChild(el("style", { textContent: CSS }));
  applyTheme(document.documentElement, LS.get("theme", {}));

  /* session restore + recently closed */
  const isPrivate = () => LS.get("private", false);
  let restored = false;
  let lastSaved = "";
  const saveTabs = () => {
    if (!restored || isPrivate()) return;
    const ts = state.tabs.filter((t) => t.url).slice(0, 12), o = { urls: ts.map((t) => t.url), groups: ts.map((t) => t.group || "") }, v = JSON.stringify(o);
    if (v !== lastSaved) { lastSaved = v; LS.set("session", o); }
  };
  const sess = LS.get("session", { urls: [] });
  const saved = (sess.urls || []).map((u, i) => [u, (sess.groups || [])[i] || ""]).filter(([u]) => /^https?:\/\//i.test(u)).slice(0, 12);
  if (saved.length && !isPrivate() && LS.get("restore", true)) {
    let tries = 0;
    const iv = setInterval(() => {
      if (state.engine.phase === "ready") {
        clearInterval(iv);
        const first = state.tabs[0];
        saved.forEach(([u, g], i) => { const t = i === 0 && first && !first.url ? (navigate(first, u), first) : newTab(u); if (g) t.group = String(g).slice(0, 24); });
        if (first) activate(first.id);
        restored = true;
      } else if (++tries > 60) { clearInterval(iv); restored = true; }
    }, 500);
  } else restored = true;
  setInterval(saveTabs, 4000);
  addEventListener("pagehide", saveTabs);

  window.addEventListener("halo:tabclosed", (e) => {
    if (isPrivate() || !e.detail?.url) return;
    LS.set("closed", [{ url: e.detail.url, title: e.detail.title || e.detail.url }, ...LS.get("closed", [])].slice(0, 15));
  });
  const reopen = () => {
    const [last, ...rest] = LS.get("closed", []);
    if (!last) return toast("No recently closed tabs.");
    LS.set("closed", rest); newTab(last.url);
  };

  /* network monitor, speed test, diagnostics */
  async function measure() {
    const ms = [];
    for (let i = 0; i < 5; i++) { const t0 = performance.now(); try { await fetch("/healthz?x=" + Math.random(), { cache: "no-store" }); ms.push(performance.now() - t0); } catch {} }
    ms.sort((a, b) => a - b);
    const rtt = ms.length ? Math.round(ms[ms.length >> 1]) : null;
    let mbps = null;
    try {
      const t0 = performance.now(), r = await fetch("/scramjet/scramjet.wasm?x=" + Math.random(), { cache: "no-store" });
      const n = (await r.arrayBuffer()).byteLength;
      if (r.ok && n > 100000) mbps = (n * 8) / 1e6 / ((performance.now() - t0) / 1000);
    } catch {}
    return { rtt, mbps };
  }
  function network() {
    const out = el("div"), run = el("button", { className: "btn ghost", textContent: "Run speed test" });
    const draw = (m) => {
      const c = navigator.connection || {};
      const facts = [["Browser", navigator.onLine ? "Online" : "Offline"], ["Engine", state.engine.phase], ["Connection type", c.effectiveType || "unknown"],
        ["Latency to HALO", m.rtt != null ? m.rtt + " ms" : "not measured"], ["Download from HALO edge", m.mbps != null ? m.mbps.toFixed(1) + " Mbit/s" : "not measured"]];
      const dl = el("dl", { className: "report-grid" });
      for (const [k, v] of facts) dl.append(el("dt", { textContent: k }), el("dd", { textContent: v }));
      const mark = { ok: "OK", info: "Note", warn: "Warning", bad: "Problem" };
      const list = el("ul");
      for (const [lvl, text] of diagnose({ online: navigator.onLine, enginePhase: state.engine.phase, engineDetail: state.engine.detail, wispConfigured: state.wisp.configured, rtt: m.rtt, saveData: !!c.saveData }))
        list.append(el("li", { textContent: mark[lvl] + ": " + text }));
      out.replaceChildren(dl, list, el("small", { textContent: "Speed is measured to HALO's own server, not through the proxy backend." }));
    };
    run.onclick = async () => { run.disabled = true; run.textContent = "Testing…"; draw(await measure()); run.disabled = false; run.textContent = "Run again"; };
    const retry = el("button", { className: "btn ghost", textContent: "Retry engine" }); retry.onclick = () => $("rep-retry").click();
    show("Network & speed", run, retry, out); draw({ rtt: null, mbps: null });
  }

  /* privacy dashboard */
  function privacy() {
    const toggle = (key, def, label) => { const cb = el("input", { type: "checkbox", checked: LS.get(key, def) }); cb.onchange = () => { LS.set(key, cb.checked); if (key === "private" && cb.checked) { LS.set("session", { urls: [] }); LS.set("closed", []); } }; return el("label", {}, cb, " " + label); };
    const backend = state.wisp.configured === true ? "Your private backend is configured."
      : state.wisp.configured === false ? "No private backend is configured: shared or built-in servers are used, and their operators can see which hostnames you visit."
      : "Backend status is unknown.";
    const clear = (label, fn) => { const b = el("button", { className: "btn ghost", textContent: label }); b.onclick = () => { fn(); toast(label + ": done"); privacy(); }; return b; };
    const wipe = el("button", { className: "btn ghost", textContent: "Erase all HALO data on this device" });
    wipe.onclick = () => { if (wipe.dataset.sure) { for (const k of Object.keys(localStorage)) if (k.startsWith("halo:")) localStorage.removeItem(k); location.reload(); } else { wipe.dataset.sure = "1"; wipe.textContent = "Tap again to erase everything"; } };
    show("Privacy",
      el("p", { textContent: "HALO is not anonymous. Sites see the proxy server's address instead of yours, but the proxy operator can see which sites you connect to. HTTPS page content stays encrypted between your browser and the site." }),
      el("p", { textContent: backend }),
      el("p", { textContent: "Stored on this device: " + state.history.length + " history entries, " + state.bookmarks.length + " bookmarks, " + state.favorites.length + " favorites. Nothing is sent to HALO's server except the online counter." }),
      toggle("private", false, "Private mode: don't save history, closed tabs or session"),
      toggle("restore", true, "Restore open tabs after restarting"),
      clear("Clear history", () => { state.history = []; LS.set("history", []); }),
      clear("Clear recently closed", () => LS.set("closed", [])), wipe);
  }

  /* reader mode */
  function reader() {
    let art = null;
    try { const d = currentTab()?.iframe?.contentDocument; art = d && extractArticle(d); } catch {}
    if (!art) return toast("Reader mode works on loaded article pages.");
    const ov = el("div", { className: "reader" }), close = () => { ov.remove(); document.removeEventListener("keydown", esc, true); };
    const esc = (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
    let fs = 18; const size = (d) => { fs = Math.min(30, Math.max(14, fs + d)); ov.style.setProperty("--fs", fs + "px"); };
    const btn = (t, label, fn) => { const b = el("button", { className: "btn ghost", textContent: t }); b.setAttribute("aria-label", label); b.onclick = fn; return b; };
    const art_ = el("article", {}, el("h1", { textContent: art.title }));
    for (const b of art.blocks) art_.append(el(b.tag === "li" ? "p" : b.tag, { textContent: b.text }));
    ov.append(el("div", { className: "bar" }, btn("A−", "Smaller text", () => size(-2)), btn("A+", "Larger text", () => size(2)), btn("Close", "Close reader", close)), art_);
    document.addEventListener("keydown", esc, true); document.body.appendChild(ov);
  }

  /* settings backup */
  function exportSettings() {
    const data = {}; for (const k of ["settings", "bookmarks", "favorites"]) data[k] = LS.get(k, null);
    const a = el("a", { href: URL.createObjectURL(new Blob([JSON.stringify({ app: "halo", v: 1, data }, null, 2)], { type: "application/json" })), download: "halo-settings.json" });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  function importSettings() {
    const inp = el("input", { type: "file", accept: "application/json,.json" });
    inp.onchange = async () => {
      const data = inp.files[0] && sanitizeImport(await inp.files[0].text());
      if (!data) return toast("That file isn't a HALO settings export.");
      for (const [k, v] of Object.entries(data)) LS.set(k, k === "settings" ? { ...state.settings, ...v } : v);
      toast("Settings imported. Reloading…"); setTimeout(() => location.reload(), 900);
    };
    inp.click();
  }

  /* split screen: two pages side by side (stacked on phones) */
  let prev = state.active;
  function syncSplit() {
    if (state.split === state.active) state.split = prev;
    prev = state.active;
    const cur = currentTab(), pair = state.tabs.find((t) => t.id === state.split);
    if (state.split && !pair) state.split = null;
    const on = !!(cur?.frame && pair?.frame && pair !== cur);
    $("frames").classList.toggle("split", on);
    for (const t of state.tabs) t.iframe.classList.toggle("pair", on && t === pair);
  }
  new MutationObserver(syncSplit).observe($("frames"), { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  setInterval(() => { if (state.split) syncSplit(); }, 400);
  function split() {
    const cur = currentTab(), others = state.tabs.filter((t) => t !== cur && t.frame);
    const urlIn = el("input", { placeholder: "Open this address beside the page", type: "text" }), go = el("button", { className: "btn ghost", textContent: "Open side by side" });
    go.onclick = () => { const v = urlIn.value.trim(); if (!v || !cur?.frame) return toast("Open a page first, then choose what goes beside it."); const t = newTab(v); state.split = t.id; activate(cur.id); panel.hidden = true; };
    const off = el("button", { className: "btn ghost", textContent: "Exit split screen" }); off.onclick = () => { state.split = null; syncSplit(); panel.hidden = true; };
    show("Split screen", ...(state.split ? [off] : []), urlIn, go, ...others.map((t) => row(t.title || t.url, "Show beside the current page", () => { state.split = t.id; syncSplit(); panel.hidden = true; })));
  }

  /* tab groups */
  const pending = [];
  function groups() {
    const all = () => [...new Set([...pending, ...state.tabs.map((t) => t.group).filter(Boolean)])];
    const nameIn = el("input", { placeholder: "New group name", maxLength: 24 }), add = el("button", { className: "btn ghost", textContent: "Create group" });
    add.onclick = () => { const n = nameIn.value.trim().slice(0, 24); if (n) { pending.push(n); groups(); } };
    const rows = state.tabs.map((t) => {
      const sel = el("select", {}, el("option", { value: "", textContent: "No group" }), ...all().map((g) => el("option", { value: g, textContent: g, selected: t.group === g })));
      sel.setAttribute("aria-label", "Group for " + (t.title || "tab"));
      sel.onchange = () => { t.group = sel.value || undefined; activate(state.active); saveTabs(); };
      return el("div", { className: "row" }, el("div", { className: "main" }, el("b", { textContent: t.title || "New tab" })), sel);
    });
    const closers = all().filter((g) => state.tabs.some((t) => t.group === g)).map((g) => {
      const b = el("button", { className: "btn ghost", textContent: "Close group: " + g });
      b.onclick = () => { state.tabs.filter((t) => t.group === g).forEach((t) => closeTab(t.id)); groups(); }; return b;
    });
    show("Tab groups", el("div", {}, nameIn, add), ...rows, ...closers);
  }

  /* translator */
  function translate() {
    const cur = currentTab(), back = cur?.url && originalUrl(cur.url);
    const sel = el("select", {}, ...[["es", "Spanish"], ["fr", "French"], ["de", "German"], ["it", "Italian"], ["pt", "Portuguese"], ["ru", "Russian"], ["zh-CN", "Chinese"], ["ja", "Japanese"], ["ko", "Korean"], ["ar", "Arabic"], ["hi", "Hindi"], ["tr", "Turkish"], ["en", "English"]].map(([v, n]) => el("option", { value: v, textContent: n })));
    sel.setAttribute("aria-label", "Translate to");
    const go = el("button", { className: "btn ghost", textContent: "Translate this page" });
    go.onclick = () => { const u = cur?.frame && translateUrl(back || cur.url, sel.value); if (!u) return toast("Open a normal web page first (addresses with a port number can't be translated)."); panel.hidden = true; navigate(cur, u); };
    const orig = el("button", { className: "btn ghost", textContent: "Show original" }); orig.onclick = () => { panel.hidden = true; navigate(cur, back); };
    show("Translate", el("p", { textContent: "Uses Google's website translation. Most public sites work; logins and some apps don't." }), sel, go, ...(back ? [orig] : []));
  }

  /* HALO AI page assistant */
  async function askAI(kind, question) {
    const t = currentTab(); let doc; try { doc = t?.iframe?.contentDocument; } catch {}
    const text = (doc?.body?.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
    if (text.length < 50) return toast("Open a loaded web page first.");
    const prompt = buildPagePrompt(kind, { title: doc.title || t.title || "", url: t.url || "", text }, question);
    panel.hidden = true; $("side-ai").click();
    const f = $("ai-frame"); let ta;
    for (let i = 0; i < 40 && !(ta = f.contentDocument?.getElementById("prompt")); i++) await new Promise((r) => setTimeout(r, 200));
    if (!ta) return toast("HALO AI didn't load. Try again in a moment.");
    ta.value = prompt; ta.dispatchEvent(new Event("input", { bubbles: true })); ta.focus();
    setTimeout(() => { const s = f.contentDocument.getElementById("sendBtn"); if (s && !s.disabled) s.click(); else toast("Review the text and press send."); }, 250);
  }
  function assistant() {
    const q = el("input", { placeholder: "Or ask a question about the page", type: "text" }), ask = el("button", { className: "btn ghost", textContent: "Ask" });
    ask.onclick = () => askAI("question", q.value.trim());
    const b = (label, kind) => { const x = el("button", { className: "btn ghost", textContent: label }); x.onclick = () => askAI(kind); return x; };
    show("Ask HALO AI about this page", el("p", { textContent: "This sends the page's text to the AI provider selected in HALO AI. Don't use it on pages with private information." }),
      b("Summarize", "summary"), b("Explain simply", "simple"), b("Key points", "points"), q, ask);
  }

  /* Theme Studio */
  function theme() {
    const t = { preset: "graphite", accent: "", calm: false, ...LS.get("theme", {}) };
    const save = (patch) => { Object.assign(t, patch); LS.set("theme", t); applyTheme(document.documentElement, t); };
    const presets = Object.keys(THEMES).map((k) => { const b = el("button", { className: "btn ghost", textContent: k[0].toUpperCase() + k.slice(1) }); b.setAttribute("aria-pressed", String(t.preset === k)); b.onclick = () => { save({ preset: k }); theme(); }; return b; });
    const pick = el("input", { type: "color", value: t.accent || "#b6ff3c" }); pick.setAttribute("aria-label", "Accent color");
    pick.onchange = () => { if (readableAccent(pick.value)) save({ accent: pick.value }); else toast("Pick a lighter accent so button text stays readable."); };
    const calm = el("input", { type: "checkbox", checked: t.calm }); calm.onchange = () => save({ calm: calm.checked });
    const reset = el("button", { className: "btn ghost", textContent: "Reset theme" }); reset.onclick = () => { LS.set("theme", {}); applyTheme(document.documentElement, {}); theme(); };
    show("Theme Studio", el("p", { textContent: "Surface" }), el("div", {}, ...presets), el("label", {}, "Accent ", pick), el("label", {}, calm, " Reduce motion"), reset);
  }

  /* bookmark folders */
  function folders() {
    const extra = LS.get("folders", []), save = () => LS.set("bookmarks", state.bookmarks);
    const names = () => groupBookmarks(state.bookmarks, extra).map((g) => g.folder).filter(Boolean);
    const nameIn = el("input", { placeholder: "New folder name", maxLength: 40 }), add = el("button", { className: "btn ghost", textContent: "Create folder" });
    add.onclick = () => { const n = nameIn.value.trim().slice(0, 40); if (n && !extra.includes(n)) LS.set("folders", [...extra, n]); folders(); };
    const nodes = groupBookmarks(state.bookmarks, extra).flatMap(({ folder, items }) => {
      const head = [el("h3", { textContent: (folder || "Unfiled") + " (" + items.length + ")" })];
      if (folder) { const d = el("button", { className: "btn ghost", textContent: "Delete folder (keeps its bookmarks)" }); d.onclick = () => { state.bookmarks.forEach((b) => { if (b.folder === folder) b.folder = undefined; }); LS.set("folders", extra.filter((f) => f !== folder)); save(); folders(); }; head.push(d); }
      return [...head, ...items.map((b) => {
        const sel = el("select", {}, el("option", { value: "", textContent: "Unfiled" }), ...names().map((n) => el("option", { value: n, textContent: n, selected: b.folder === n })));
        sel.setAttribute("aria-label", "Folder for " + (b.title || b.url));
        sel.onclick = sel.onkeydown = (e) => e.stopPropagation();
        sel.onchange = () => { b.folder = sel.value || undefined; save(); folders(); };
        const r = row(b.title || b.url, b.url, () => { navigate(currentTab(), b.url); panel.hidden = true; }); r.append(sel); return r;
      })];
    });
    show("Bookmark folders", el("div", {}, nameIn, add), ...(state.bookmarks.length ? nodes : [el("div", { className: "empty", textContent: "No bookmarks yet. Press Ctrl/Cmd + D on a page to add one." })]));
  }

  /* custom homepage: start-page wordmark and search text, and what the Home button opens */
  const defLogo = $("logo").textContent, defHint = $("home-input").placeholder;
  const homeCfg = () => cleanHome(LS.get("homepage", {}));
  const applyHome = () => { const h = homeCfg(); $("logo").textContent = h.text || defLogo; $("home-input").placeholder = h.placeholder || defHint; };
  applyHome();
  for (const id of ["home", "side-home"]) $(id).addEventListener("click", () => { const h = homeCfg(); if (h.url) setTimeout(() => navigate(currentTab(), h.url), 0); });
  function homepage() {
    const h = homeCfg(), field = (label, key, ph, type = "text") => { const i = el("input", { type, value: h[key], placeholder: ph }); i.setAttribute("aria-label", label); return [el("label", { textContent: label }), i, key, i]; };
    const fs = [field("Start page title", "text", defLogo), field("Search box text", "placeholder", defHint), field("Home button opens this address (optional)", "url", "https://example.com/", "url")];
    const save = el("button", { className: "btn ghost", textContent: "Save" }), reset = el("button", { className: "btn ghost", textContent: "Reset" });
    save.onclick = () => { const v = cleanHome(Object.fromEntries(fs.map(([, , k, i]) => [k, i.value]))); LS.set("homepage", v); applyHome(); toast(v.url || !fs[2][3].value ? "Homepage saved." : "Address must start with http:// or https://. Other settings saved."); };
    reset.onclick = () => { LS.set("homepage", {}); applyHome(); homepage(); };
    show("Custom homepage", ...fs.flatMap(([l, i]) => [l, i]), save, reset);
  }

  /* proxy profiles: named Wisp server choices */
  function profiles() {
    const cur = state.settings.wisp ?? "", list = LS.get("profiles", []), BUILT = [{ name: "Auto", wisp: "auto" }, { name: "Built-in", wisp: "" }];
    const label = (v) => (v === "auto" ? "Auto (fastest listed server)" : v === "" ? "Built-in (this site, limited)" : v);
    const use = (v) => { if (!validProfileWisp(v, location.protocol === "https:")) return toast("That server address isn't valid, or needs wss://."); state.settings.wisp = v; LS.set("settings", state.settings); toast("Switching server…"); setTimeout(() => location.reload(), 500); };
    const name = el("input", { placeholder: "Profile name", maxLength: 30 }), save = el("button", { className: "btn ghost", textContent: "Save current server as profile" });
    save.onclick = () => { const n = name.value.trim(); if (!n) return toast("Give the profile a name."); LS.set("profiles", [...list.filter((p) => p.name !== n), { name: n, wisp: cur }].slice(0, 20)); profiles(); };
    const rows = [...BUILT, ...list].map((p, i) => {
      const r = row(p.name + (p.wisp === cur ? " · in use" : ""), label(p.wisp), () => use(p.wisp));
      if (i >= BUILT.length) { const d = el("button", { className: "ibtn sm", textContent: "✕" }); d.setAttribute("aria-label", "Delete profile " + p.name); d.onclick = (e) => { e.stopPropagation(); LS.set("profiles", list.filter((x) => x !== p)); profiles(); }; d.onkeydown = (e) => e.stopPropagation(); r.append(d); }
      return r;
    });
    show("Proxy profiles", el("p", { textContent: "Tap a profile to switch; HALO reloads. Third-party servers can see which hosts you connect to." }), ...rows, name, save);
  }

  /* site permissions */
  function perms() {
    const off = new Set(LS.get("permsOff", []));
    const boxes = PERMISSIONS.map(([k, n]) => {
      const cb = el("input", { type: "checkbox", checked: !off.has(k) });
      cb.onchange = () => { cb.checked ? off.delete(k) : off.add(k); LS.set("permsOff", [...off]); for (const t of state.tabs) t.iframe.setAttribute("allow", buildAllow([...off])); };
      return el("div", {}, el("label", {}, cb, " " + n));
    });
    show("Site permissions", el("p", { textContent: "Switched-off features are blocked for every site opened in HALO. Switched-on ones still need your approval in the browser's own prompt. Changes reach open pages after they reload." }), ...boxes);
  }

  /* menu, shortcuts */
  function closed() {
    const items = LS.get("closed", []);
    show("Recently closed", ...(items.length ? items.map((it, i) => row(it.title, it.url, () => { LS.set("closed", items.filter((_, j) => j !== i)); newTab(it.url); panel.hidden = true; })) : [el("div", { className: "empty", textContent: "No recently closed tabs." })]));
  }
  function shortcuts() { show("Keyboard shortcuts", ...SHORTCUTS.map(([k, v]) => row(k, v, () => {}))); }
  function menu() {
    show("Tools", row("Network & speed", "Connection status, speed test, fixes", network), row("Privacy", "What HALO stores and who can see what", privacy),
      row("Split screen", "Two pages side by side", split), row("Tab groups", "Name and organize open tabs", groups), row("Translate page", "Google website translation", translate),
      row("Ask HALO AI about this page", "Summarize or ask questions", assistant), row("Theme Studio", "Surface, accent color, reduced motion", theme),
      row("Bookmark folders", "Organize bookmarks into folders", folders), row("Custom homepage", "Start page text and Home button", homepage),
      row("Proxy profiles", "Save and switch server setups", profiles), row("Site permissions", "Camera, microphone, location and more", perms),
      row("Recently closed tabs", "Reopen with Ctrl/Cmd + Shift + T", closed), row("Reader mode", "Clean layout for the current article", () => { panel.hidden = true; reader(); }),
      row("Keyboard shortcuts", "", shortcuts), row("Export settings", "Settings, bookmarks, favorites", exportSettings), row("Import settings", "Proxy server is never changed by an import", importSettings));
  }
  const side = el("button", { className: "side-link", id: "side-tools" });
  side.innerHTML = '<svg><use href="#i-sliders"/></svg><span>Tools</span>';
  side.onclick = menu; $("side-settings").before(side);

  document.addEventListener("keydown", (e) => {
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable;
    if (mod && e.shiftKey && k === "t") { e.preventDefault(); reopen(); }
    else if (mod && e.shiftKey && k === "h") { e.preventDefault(); $("open-history").click(); }
    else if (mod && e.shiftKey && k === "r") { e.preventDefault(); reader(); }
    else if (mod && !e.shiftKey && k === "d") { e.preventDefault(); $("bookmark").click(); }
    else if (e.altKey && k === "arrowleft") { e.preventDefault(); $("back").click(); }
    else if (e.altKey && k === "arrowright") { e.preventDefault(); $("forward").click(); }
    else if (e.key === "?" && !typing && !mod) shortcuts();
  });
}
