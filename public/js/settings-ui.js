// HALO Settings app: full-screen, category sidebar + cards. Same stored settings as before; only the UI is new.
// app.js passes in everything it owns (state, helpers) so this file has no hidden dependencies.
const ENGINE_LABEL = { proxykit: "ProxyKit", scramjet: "Scramjet", ultraviolet: "Ultraviolet" };
const engineLabel = (e) => ENGINE_LABEL[e] || ENGINE_LABEL.proxykit;

const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") el.className = v; else if (k.startsWith("on")) el[k] = v;
    else if (v === true) el.setAttribute(k, ""); else if (v !== false && v != null) el.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null) el.append(k.nodeType ? k : document.createTextNode(k));
  return el;
};

// Display preferences -> CSS variables / attributes. Called at startup (app.js) and live from the settings controls.
export function applyPrefs(st = {}) {
  const r = document.documentElement, set = (k, v) => r.style.setProperty(k, v);
  set("--silk-bright", String((st.bright ?? 100) / 100));
  set("--glass-blur", (st.blur ?? 14) + "px");
  set("--ui-radius-scale", String((st.round ?? 100) / 100));
  if (st.hat === true) r.dataset.season = "xmas"; else if (st.hat === false) delete r.dataset.season;
  r.dataset.sparkles = st.sparkles === false ? "0" : "1";
  r.dataset.motion = st.motion === false ? "0" : "1";
  r.dataset.userpill = st.userpill === false ? "0" : "1";
  r.dataset.favs = st.favs === false ? "0" : "1";
}

export function openSettings(c, start = "general") {
  document.getElementById("set-app")?.remove();
  const save = () => c.LS.set("settings", c.state.settings);
  const root = h("div", { id: "set-app", class: "set-app", role: "dialog", "aria-label": "Settings" });
  const nav = h("nav", { class: "set-nav", "aria-label": "Settings categories" });
  const body = h("div", { class: "set-body" });
  const close = () => { root.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = (e) => { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);

  // ----- building blocks -----
  const row = (title, desc, control) => h("div", { class: "set-row" },
    h("div", { class: "set-row-text" }, h("b", {}, title), desc ? h("small", {}, desc) : null), h("div", { class: "set-row-ctl" }, control));
  const card = (heading, ...rows) => h("section", { class: "set-card" }, heading ? h("h3", {}, heading) : null, ...rows);
  const toggle = (on, onChange) => {
    const b = h("button", { type: "button", class: "set-switch", role: "switch", "aria-checked": String(!!on) }, h("i"));
    b.onclick = () => { const v = b.getAttribute("aria-checked") !== "true"; b.setAttribute("aria-checked", String(v)); onChange(v); };
    return b;
  };
  const segmented = (opts, cur, onPick) => {
    const wrap = h("div", { class: "set-seg", role: "radiogroup" });
    for (const [v, label] of opts) {
      const b = h("button", { type: "button", role: "radio", "aria-checked": String(v === cur) }, label);
      b.onclick = () => { for (const x of wrap.children) x.setAttribute("aria-checked", String(x === b)); onPick(v); };
      wrap.append(b);
    }
    return wrap;
  };
  const select = (opts, cur, onPick) => {
    const s = h("select", { class: "set-select" });
    for (const [v, label] of opts) s.append(h("option", { value: v, selected: v === cur }, label));
    s.onchange = () => onPick(s.value); return s;
  };
  const slider = (min, max, step, val, unit, onInput) => {
    const out = h("output", { class: "set-val" }, val + unit);
    const r = h("input", { type: "range", class: "set-range", min, max, step, value: val });
    r.oninput = () => { out.textContent = r.value + unit; onInput(+r.value); };
    return h("div", { class: "set-slider" }, r, out);
  };
  const pref = (k, v) => { c.state.settings[k] = v; save(); c.applyPrefs(c.state.settings); };
  const btn = (label, fn, cls = "") => h("button", { type: "button", class: "set-btn " + cls, onclick: fn }, label);

  // ----- pages -----
  const pages = {
    general: () => [
      card("Search", row("Search engine", "Used when you type something that isn't a web address.",
        select(Object.keys(c.SEARCH).map((k) => [k, k[0].toUpperCase() + k.slice(1)]), c.state.settings.engine,
          (v) => { c.state.settings.engine = v; save(); }))),
      card("Browsing",
        row("Site logos", "Fetch tab and favorite icons from DuckDuckGo when a page has none. Sends the site name, outside the proxy.",
          toggle(c.state.settings.icons !== false, (v) => { c.state.settings.icons = v; save(); c.iconCache.clear(); c.render(); })),
        row("Low detail mode", "Turns off blur and background animation. Helps on school laptops and phones.",
          toggle(!!c.state.settings.lowDetail, () => c.toggleLowDetail()))),
      card("Shortcuts",
        row("Open page in about:blank", "Hides this tab's address from the browser history.", btn("Open", () => { close(); c.aboutBlank(); })),
        row("Upload wallpaper", "Use your own picture on the home page.", btn("Choose file…", () => { close(); c.uploadPicture(); }))),
    ],
    appearance: () => {
      const sw = h("div", { class: "set-swatches" });
      for (const [name, hex] of Object.entries(c.ACCENTS)) {
        const b = h("button", { type: "button", class: "set-swatch", title: name, "aria-label": name, "aria-pressed": String(c.state.settings.accent === name), style: `background:${hex}` });
        b.onclick = () => { c.state.settings.accent = name; save(); document.documentElement.dataset.accent = name;
          for (const x of sw.children) x.setAttribute("aria-pressed", String(x === b)); };
        sw.append(b);
      }
      const grid = h("div", { class: "set-walls" });
      const cur = c.state.settings.wallpaper || "";
      const tile = (id, name, css, img) => {
        const t = h("button", { type: "button", class: "set-wall", "data-id": id, "aria-pressed": String(cur === id), "aria-label": name + " wallpaper" },
          h("span", { class: "set-wall-art", style: img ? `background:url("${img}") center/cover` : css ? `background:${css}` : "" }), h("em", {}, name));
        t.onclick = () => { c.state.settings.wallpaper = id; save(); c.applyWallpaper(id);
          for (const x of grid.children) x.setAttribute("aria-pressed", String(x === t)); };
        return t;
      };
      grid.append(tile("", "Default aurora", "", ""));
      const custom = c.LS.get("customWall", null);
      if (custom) grid.append(tile("custom", "Your upload", "", custom));
      for (const w of c.WALLPAPERS) grid.append(tile(w.id, w.name, w.css));
      const q = h("input", { class: "set-search", type: "search", placeholder: `Search ${c.WALLPAPERS.length} wallpapers…`, "aria-label": "Search wallpapers" });
      q.oninput = () => { const s = q.value.trim().toLowerCase();
        for (const x of grid.children) x.hidden = !!s && !x.getAttribute("aria-label").toLowerCase().includes(s); };
      const S = c.state.settings;
      return [card("Accent colour", row("Highlights and focus rings", "", sw)),
        card("Display",
          row("Background brightness", "Dim the aurora if it's too bright, or lift it on dark screens.", slider(40, 120, 5, S.bright ?? 100, "%", (v) => pref("bright", v))),
          row("Glass blur", "Blur behind the nav pill, search bar and panels. Lower is faster.", slider(0, 30, 2, S.blur ?? 14, "px", (v) => pref("blur", v))),
          row("Sparkles", "Floating stars over the background.", toggle(S.sparkles !== false, (v) => pref("sparkles", v))),
          row("Animations", "Background drift and transitions.", toggle(S.motion !== false, (v) => pref("motion", v))),
          row("Reset display", "Back to the default look.", btn("Reset", () => { for (const k of ["bright", "blur", "sparkles", "motion", "hat"]) delete S[k]; save(); c.applyPrefs(S); openSettings(c, "appearance"); }))),
        card("Wallpaper", h("div", { class: "set-wall-head" }, q, btn("Upload…", () => { close(); c.uploadPicture(); })), grid)];
    },
    home: () => {
      const S = c.state.settings;
      return [card("Home page",
        row("Santa hat on the logo", "Seasonal decoration. Shows automatically in December.", toggle(S.hat ?? (document.documentElement.dataset.season === "xmas"), (v) => pref("hat", v))),
        row("User count", "Show how many people are using HALO, top right.", toggle(S.userpill !== false, (v) => pref("userpill", v))),
        row("Favorites row", "Show your saved sites as tiles under the search bar.", toggle(S.favs !== false, (v) => pref("favs", v))))];
    },
    shortcuts: () => [card("Keyboard shortcuts", ...[
      ["New tab", "Ctrl / ⌘ + T"], ["Close tab", "Ctrl / ⌘ + W"], ["Focus the address bar", "Ctrl / ⌘ + L"],
      ["Close panels and settings", "Esc"]].map(([a, k]) => row(a, "", h("kbd", { class: "set-kbd" }, k))))],
    network: () => {
      const s = c.state.settings, eng = c.proxyEngine();
      let pick = eng;
      const pkState = h("span", { class: "set-val" }, "Checking…");
      const pkRow = h("div", { class: "set-row-ctl" }, pkState, btn("Check again", async () => {
        pkState.textContent = "Checking…";
        await refreshPk(true);
      }));
      const refreshPk = async (fresh) => {
        const st = c.checkProxyKit ? await c.checkProxyKit(fresh) : null;
        if (!st) { pkState.textContent = "Unknown"; return; }
        pkState.textContent = st.configured ? "Key configured" : st.offline ? "Status unreachable" : "Key missing";
      };
      refreshPk(false);
      const cur = s.wisp || "";
      const curKey = (cur === "" || cur === "auto" || c.state.wispList.includes(cur)) ? cur : "custom";
      const custom = h("input", { class: "set-input", type: "url", placeholder: "wss://your-wisp-server.example/wisp/", value: curKey === "custom" ? cur : "", hidden: curKey !== "custom", autocomplete: "off", spellcheck: "false" });
      const sel = select([["auto", "Auto (fastest listed server)"], ["", "Built-in (this site, limited)"],
        ...c.state.wispList.map((u) => [u, c.hostOf(u)]), ["custom", "Custom address…"]], curKey, (v) => { custom.hidden = v !== "custom"; });
      const out = h("pre", { class: "set-out" });
      const testBtn = btn("Test servers", async () => {
        if (!c.state.wispList.length) { out.textContent = "No servers listed in wisp-servers.json."; return; }
        testBtn.disabled = true; out.textContent = "Testing…";
        const res = await Promise.all(c.state.wispList.map(async (u) => [u, await c.probeWisp(u)]));
        res.sort((a, b) => (a[1] ?? 1e9) - (b[1] ?? 1e9));
        out.textContent = res.map(([u, ms]) => (ms === null ? "✗ " : "✓ ") + c.hostOf(u) + (ms === null ? "" : "  ·  " + ms + " ms")).join("\n");
        testBtn.disabled = false;
      });
      const saveNet = btn("Save and reload", () => {
        const v = sel.value === "custom" ? custom.value.trim() : sel.value;
        if (sel.value === "custom" && !c.validWisp(v)) { c.toast("Use a ws:// or wss:// address."); return; }
        if (/^ws:\/\//i.test(v) && location.protocol === "https:" && !/^ws:\/\/(localhost|127\.0\.0\.1)/i.test(v)) { c.toast("This page is HTTPS, so the server must be wss://."); return; }
        s.wisp = v; save(); location.reload();
      }, "primary");
      const cards = [
        card("Proxy engine",
          row("Engine", "ProxyKit loads pages through the ProxyKit API from this site's Worker — one engine for every device, nothing to pre-warm. Scramjet and Ultraviolet are the older in-browser engines; try one if a site breaks. Open tabs close when you switch.",
            segmented([["proxykit", "ProxyKit"], ["scramjet", "Scramjet"], ["ultraviolet", "Ultraviolet"]], eng, (v) => { pick = v; })),
          row("Apply", "Reloads HALO with the chosen engine.", btn("Save and reload", () => {
            if (pick === eng) { c.toast("Already using " + engineLabel(eng) + "."); return; }
            s.proxy = pick; save(); location.reload(); }, "primary"))),
        card("ProxyKit API",
          h("div", { class: "set-row" },
            h("div", { class: "set-row-text" }, h("b", {}, "API key"), h("small", {}, "The key is stored only in this site's Cloudflare Worker, as the secret PROXYKIT_KEY. It is never sent to your browser or shown on this page.")),
            pkRow),
          row("Where to add it", "Cloudflare dashboard → Workers & Pages → this Worker → Settings → Variables and Secrets → add a secret named PROXYKIT_KEY. Locally, put PROXYKIT_KEY=your_key in a .dev.vars file in the project root (or run: npx wrangler secret put PROXYKIT_KEY).",
            h("span", { class: "set-val" }, "Worker secret")),
          row("Limits", "ProxyKit handles HTTP(S) pages and requests. WebSocket-only features (some live chats and real-time games) and sites that refuse proxies may not work.",
            h("span", { class: "set-val" }, "HTTP(S) only"))),
      ];
      if (eng !== "proxykit") {
        cards.push(card("Connection (Wisp server)",
          row("Server", "Third-party servers see which hosts you connect to (HTTPS content stays encrypted) and can be slow or vanish.", sel),
          h("div", { class: "set-stack" }, custom, out), h("div", { class: "set-actions" }, testBtn, saveNet)));
      } else {
        // ProxyKit does not use a Wisp server. Pick Scramjet or Ultraviolet above and save to get the Wisp controls back.
        cards.push(card("Connection (Wisp server)",
          h("p", { class: "set-note" }, "ProxyKit does not need a Wisp server. If you switch to Scramjet or Ultraviolet, the server picker appears here after the reload.")));
      }
      cards.push(card("Troubleshooting", row("Reset proxy engine", "Removes the older engine's service worker and caches and starts fresh. Fixes most stuck pages.",
        btn("Reset", async () => { try { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); } catch {} location.reload(); }, "danger"))));
      return cards;
    },
    privacy: () => [
      card("Your data", h("p", { class: "set-note" }, "HALO stores history, bookmarks and settings only in this browser. Nothing is sent to an account."),
        row("Clear history", `${c.state.history.length} page${c.state.history.length === 1 ? "" : "s"} stored.`,
          btn("Clear", () => { c.state.history = []; c.LS.set("history", []); c.toast("History cleared."); openSettings(c, "privacy"); }, "danger")),
        row("Clear bookmarks", `${c.state.bookmarks.length} saved.`,
          btn("Clear", () => { c.state.bookmarks = []; c.LS.set("bookmarks", []); c.render(); c.toast("Bookmarks cleared."); openSettings(c, "privacy"); }, "danger")),
        row("Back up settings", "Download your settings, bookmarks and history as a file.", btn("Export", () => {
          const data = { v: 1, settings: c.state.settings, bookmarks: c.state.bookmarks, history: c.state.history };
          const a = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })), download: "halo-backup.json" });
          document.body.append(a); a.click(); a.remove(); })),
        row("Restore from backup", "Load a file you exported before. Replaces your current settings.", btn("Import…", () => {
          const f = h("input", { type: "file", accept: "application/json" });
          f.onchange = async () => { try { const d = JSON.parse(await f.files[0].text());
            if (d.settings) c.LS.set("settings", d.settings); if (Array.isArray(d.bookmarks)) c.LS.set("bookmarks", d.bookmarks);
            if (Array.isArray(d.history)) c.LS.set("history", d.history); location.reload(); } catch { c.toast("That file isn't a HALO backup."); } };
          f.click(); })),
        row("Reset all settings", "Restores defaults (keeps history and bookmarks) and reloads.",
          btn("Reset", () => { c.LS.set("settings", {}); location.reload(); }, "danger"))),
    ],
    about: () => [
      card("HALO Browser",
        row("Proxy engine", "", h("span", { class: "set-val" }, engineLabel(c.proxyEngine()))),
        row("Status", "", h("span", { class: "set-val" }, c.state.engine.phase === "ready" ? "Running" : c.state.engine.phase === "error" ? "Offline" : "Starting…")),
        row("Connected through", "", h("span", { class: "set-val" }, c.proxyEngine() === "proxykit" ? "ProxyKit API (this site's Worker)" : c.state.wispUsed ? c.hostOf(c.state.wispUsed) : "this site")),
        row("Pages opened", "", h("span", { class: "set-val" }, String(c.state.history.length)))),
    ],
  };
  const cats = [["general", "General", "i-gear"], ["appearance", "Appearance", "i-sun"], ["home", "Home page", "i-home"],
    ["network", "Proxy & network", "i-globe"], ["privacy", "Privacy & data", "i-shield"], ["shortcuts", "Shortcuts", "i-sliders"], ["about", "About", "i-doc"]];
  const show = (id) => {
    for (const b of nav.querySelectorAll("button")) b.setAttribute("aria-current", String(b.dataset.id === id));
    body.replaceChildren(h("h2", {}, cats.find((x) => x[0] === id)[1]), ...pages[id]());
    body.scrollTop = 0;
  };
  const find = h("input", { class: "set-search set-find", type: "search", placeholder: "Search settings…", "aria-label": "Search settings" });
  find.oninput = () => {
    const q = find.value.trim().toLowerCase(); if (!q) return show(nav.querySelector('[aria-current="true"]')?.dataset.id || "general");
    const hits = [];
    for (const [id] of cats) if (id !== "appearance" || true) for (const sec of pages[id]()) for (const r of sec.querySelectorAll(".set-row")) if (r.textContent.toLowerCase().includes(q)) hits.push(r);
    body.replaceChildren(h("h2", {}, hits.length ? "Results" : "No settings match"), hits.length ? h("section", { class: "set-card" }, ...hits) : null);
  };
  nav.append(h("h1", {}, "Settings"), find);
  for (const [id, label, icon] of cats) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const use = document.createElementNS("http://www.w3.org/2000/svg", "use"); use.setAttribute("href", "#" + icon); svg.append(use);
    const b = h("button", { type: "button", "data-id": id }, svg, h("span", {}, label)); b.onclick = () => show(id); nav.append(b);
  }
  root.append(nav, h("div", { class: "set-main" }, h("button", { class: "set-x", "aria-label": "Close settings", onclick: close }, "✕"), body));
  root.addEventListener("mousedown", (e) => { if (e.target === root) close(); });
  document.getElementById("workspace").append(root);
  show(pages[start] ? start : "general");
}
