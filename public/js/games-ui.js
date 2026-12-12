// Games page: search, filters, favorites, recents. Opening a game is handed to app.js (onOpen),
// which loads it through the Scramjet proxy like any other address.
import { decodeIndex, applyShard, shardOf, searchGames, sortGames, hueOf } from "./games-core.js";

const PAGE = 120; // tiles drawn per batch; the full list is ~77,000

export function createGamesUI({ root, LS, svgIcon, toast, onOpen }) {
  const $q = (s) => root.querySelector(s);
  const input = $q("#games-q"), sourceSel = $q("#games-source"), chips = $q("#games-chips");
  const shelf = $q("#games-shelf"), meta = $q("#games-meta"), grid = $q("#games-grid"), more = $q("#games-more");
  const sortSel = $q("#games-sort"), genresEl = $q("#games-genres"), empty = $q("#games-empty");
  const freeBtn = $q("#games-free"), freePanel = $q("#games-free-panel");

  const favs = new Set(LS.get("gamefavs", []));
  let recent = LS.get("gamerecent", []);
  const copyAt = LS.get("gamecopy", {});
  sortSel.value = LS.get("gamesort", "popular") === "az" ? "az" : "popular"; // game name -> which copy (mirror) was used last
  let list = null, index = null, loadP = null, results = [], shown = 0, mode = "all", genre = "", timer;
  const shardP = new Map(); // shard number -> Promise (links + cover art for 128 games)

  const getJson = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });

  // Only the search index loads up front; links and art come in small shards as tiles appear.
  function load() {
    return (loadP ||= getJson("/games/index.json")
      .then((idx) => { index = idx; list = decodeIndex(idx); fillSources(); fillGenres(); fillStats(); })
      .catch((e) => { loadP = null; throw e; }));
  }

  function ensureShard(k) {
    let p = shardP.get(k);
    if (!p) {
      p = getJson(`/games/shards/${k}.json`)
        .then((shard) => { applyShard(list, k, shard, index.shardSize, index.sources); })
        .catch((e) => { shardP.delete(k); throw e; });
      shardP.set(k, p);
    }
    return p;
  }
  const ensureGame = (g) => (g.copies ? Promise.resolve() : ensureShard(shardOf(g.id, index.shardSize)));

  // ---- cover art -------------------------------------------------------------------------------------------
  // Order: the catalogue's image -> the Worker's lookup (/api/games/art: page icon / social image) -> generated cover.
  // Every image is test-loaded first, so a broken link never leaves a blank tile. Results are remembered per game.
  const artCache = LS.get("gameart", {});
  let artDirty = 0;
  const remember = (id, url) => {
    artCache[id] = url;
    if (++artDirty % 25 === 0) { const ks = Object.keys(artCache); if (ks.length > 4000) for (const k of ks.slice(0, 1500)) delete artCache[k]; LS.set("gameart", artCache); }
  };
  addEventListener("pagehide", () => { try { LS.set("gameart", artCache); } catch {} });
  const tryImg = (u) => new Promise((res) => {
    if (!u) return res("");
    const im = new Image(); im.referrerPolicy = "no-referrer"; im.decoding = "async";
    im.onload = () => res(im.naturalWidth > 1 ? u : ""); im.onerror = () => res("");
    im.src = u; setTimeout(() => res(""), 9000);
  });
  let active = 0; const waiting = [];
  const slot = () => new Promise((go) => { const run = () => { active++; go(() => { active--; waiting.shift()?.(); }); }; active < 4 ? run() : waiting.push(run); });
  async function lookup(g) {
    const page = g.copies && g.copies.find((c) => /^https:/i.test(c.url));
    if (!page) return "";
    const done = await slot();
    try { const r = await fetch("/api/games/art?u=" + encodeURIComponent(page.url)); return r.ok ? ((await r.json()).image || "") : ""; }
    catch { return ""; } finally { done(); }
  }
  async function resolveArt(g) {
    if (artCache[g.id] !== undefined && (artCache[g.id] || !g.image)) return artCache[g.id];
    let u = await tryImg(g.image);
    if (!u) u = await tryImg(await lookup(g));
    remember(g.id, u); return u;
  }
  const initials = (n) => { const w = n.match(/[A-Za-z0-9]+/g) || ["?"]; return (w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 2)).toUpperCase(); };
  // Puts the cover on a tile. Wide covers fill the tile. Square icons / logos are shown whole on a blurred copy of
  // themselves instead of being cropped, so every game's real logo stays readable.
  function paintArt(art, g) {
    resolveArt(g).then((u) => {
      if (!u || art.classList.contains("has-img")) return;
      const im = new Image();
      im.alt = ""; im.decoding = "async"; im.referrerPolicy = "no-referrer"; im.className = "gimg"; im.draggable = false;
      im.onload = () => {
        const wide = im.naturalWidth / Math.max(1, im.naturalHeight) >= 1.3;
        art.classList.add("has-img"); art.classList.toggle("is-icon", !wide);
        art.prepend(im);
        if (!wide) { // the blurred backdrop must sit *behind* the logo, so it goes in front of it in the DOM order
          const bg = document.createElement("span"); bg.className = "gbg";
          bg.style.backgroundImage = `url("${u.replace(/["\\]/g, "")}")`;
          art.prepend(bg);
        }
        requestAnimationFrame(() => im.classList.add("in"));
      };
      im.onerror = () => { artCache[g.id] = ""; };
      im.src = u;
    });
  }
  const artFor = new WeakMap();
  const artObs = "IntersectionObserver" in window
    ? new IntersectionObserver((es) => {
        for (const e of es) {
          if (!e.isIntersecting) continue;
          artObs.unobserve(e.target);
          const g = artFor.get(e.target);
          if (g) ensureGame(g).then(() => paintArt(e.target, g), () => {});
        }
      }, { root, rootMargin: "300px" })
    : null;

  function fillSources() {
    const count = new Map();
    for (const g of list) for (const s of g.sources) count.set(s, (count.get(s) || 0) + 1);
    sourceSel.textContent = "";
    const all = document.createElement("option"); all.value = ""; all.textContent = "All sources"; sourceSel.appendChild(all);
    for (const [s, n] of [...count].sort((a, b) => b[1] - a[1])) {
      const o = document.createElement("option"); o.value = s; o.textContent = `${s} (${n})`; sourceSel.appendChild(o);
    }
  }

  const cap = (t) => t[0].toUpperCase() + t.slice(1);
  function fillGenres() {
    const count = new Map();
    for (const g of list) if (g.genre) count.set(g.genre, (count.get(g.genre) || 0) + 1);
    genresEl.textContent = "";
    // Genres are only set on curated titles, so these chips are a "best of" view, not a full taxonomy.
    for (const [gn] of [...count].sort((a, b) => b[1] - a[1])) {
      const b = document.createElement("button"); b.className = "chip"; b.dataset.genre = gn; b.setAttribute("aria-pressed", "false");
      b.textContent = gn === "emulator" ? "Emulators" : cap(gn); genresEl.appendChild(b);
    }
  }
  function fillStats() {
    const a = $q("#games-stat-count"), b = $q("#games-stat-sources");
    if (a) a.textContent = `${list.length.toLocaleString()} games`;
    if (b && index?.sources) b.textContent = `${index.sources.length.toLocaleString()} collections`;
  }

  function skeleton(n = 18) {
    grid.textContent = ""; empty.hidden = true; more.hidden = true;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < n; i++) {
      const d = document.createElement("div"); d.className = "gskel"; d.setAttribute("aria-hidden", "true");
      d.append(Object.assign(document.createElement("span"), { className: "gskel-art" }), Object.assign(document.createElement("span"), { className: "gskel-line" }), Object.assign(document.createElement("span"), { className: "gskel-line short" }));
      frag.appendChild(d);
    }
    grid.appendChild(frag);
  }

  function showEmpty() {
    const typed = input.value.trim();
    const [title, text] = mode === "favs" ? ["No favorites yet", "Tap the star on any game and it will wait for you here."]
      : mode === "recent" ? ["Nothing played yet", "Games you open show up here so you can jump back in."]
      : typed ? [`No games match “${typed.slice(0, 40)}”`, "Check the spelling, try fewer words, or switch the collection back to All."]
      : ["No games here", "Try another collection or filter."];
    empty.textContent = "";
    const ic = document.createElement("div"); ic.className = "games-empty-ic"; ic.appendChild(svgIcon(mode === "favs" ? "star" : "search"));
    const h = document.createElement("h3"); h.textContent = title;
    const p = document.createElement("p"); p.textContent = text;
    empty.append(ic, h, p);
    if (typed || sourceSel.value || genre) {
      const b = document.createElement("button"); b.className = "btn ghost"; b.textContent = "Clear search and filters";
      b.onclick = () => { input.value = ""; sourceSel.value = ""; setFilter("all", ""); };
      empty.appendChild(b);
    }
    empty.hidden = false;
  }

  function refresh() {
    if (!list) return;
    artObs?.disconnect(); // tiles from the previous view are gone; stop watching them
    const only = mode === "favs" ? favs : mode === "recent" ? new Set(recent) : null;
    results = searchGames(list, { q: input.value, source: sourceSel.value, genre, only });
    const browsing = !input.value.trim();
    if (mode === "recent" && browsing) results.sort((a, b) => recent.indexOf(a.name) - recent.indexOf(b.name));
    else if (browsing && mode !== "recent") results = sortGames(results, sortSel.value);
    shown = 0; grid.textContent = ""; root.scrollTop = 0;
    empty.hidden = true;
    drawShelf();
    draw();
    if (!results.length) showEmpty();
    meta.textContent = results.length
      ? `${results.length.toLocaleString()} game${results.length === 1 ? "" : "s"}${browsing && mode === "all" && !genre && !sourceSel.value ? (sortSel.value === "az" ? " · A to Z" : " · most popular first") : ""}`
      : "";
  }

  function setFilter(m, gn) {
    mode = m; genre = gn;
    for (const c of chips.querySelectorAll(".chip")) {
      const on = c.dataset.genre ? c.dataset.genre === gn && m === "all" : c.dataset.mode === m && !gn;
      c.setAttribute("aria-pressed", String(on));
    }
    refresh();
  }

  function drawShelf() {
    if (!shelf) return;
    const by = new Map(list.map((g) => [g.name, g]));
    const items = mode === "all" && !input.value.trim() && !sourceSel.value ? recent.map((n) => by.get(n)).filter(Boolean).slice(0, 12) : [];
    shelf.hidden = !items.length; shelf.textContent = "";
    if (!items.length) return;
    const h = document.createElement("h2"); h.textContent = "Continue playing";
    const row = document.createElement("div"); row.className = "gshelf-row";
    for (const g of items) row.appendChild(tile(g));
    shelf.append(h, row);
  }

  function draw() {
    const frag = document.createDocumentFragment();
    for (const g of results.slice(shown, shown + PAGE)) frag.appendChild(tile(g));
    shown = Math.min(results.length, shown + PAGE);
    grid.appendChild(frag);
    more.hidden = shown >= results.length;
  }

  function tile(g) {
    const wrap = document.createElement("div"); wrap.className = "gtile-wrap";
    const btn = document.createElement("button"); btn.className = "gtile"; btn.title = g.name; btn.setAttribute("aria-label", "Play " + g.name);
    const art = document.createElement("span"); art.className = "gart";
    const ini = document.createElement("span"); ini.className = "gini"; ini.textContent = initials(g.name); art.appendChild(ini);
    const hue = hueOf(g.name);
    art.style.setProperty("--g1", `hsl(${hue} 55% 30%)`); art.style.setProperty("--g2", `hsl(${(hue + 48) % 360} 55% 12%)`);
    if (g.copies) paintArt(art, g);
    else if (artObs) { artFor.set(art, g); artObs.observe(art); }
    const play = document.createElement("i"); play.className = "gplay"; play.appendChild(svgIcon("play")); art.appendChild(play);
    const label = document.createElement("span"); label.className = "glabel"; label.textContent = g.name;
    const sub = document.createElement("span"); sub.className = "gsub";
    sub.textContent = g.genre ? cap(g.genre) : g.source.replace(/^HALO OS · /, "");
    btn.append(art, label, sub);
    btn.onclick = () => open(g, false, btn);
    wrap.appendChild(btn);

    const star = document.createElement("button"); star.className = "gstar" + (favs.has(g.name) ? " on" : "");
    star.title = "Favorite"; star.setAttribute("aria-label", "Favorite " + g.name); star.setAttribute("aria-pressed", String(favs.has(g.name))); star.appendChild(svgIcon("star"));
    star.onclick = () => {
      if (favs.has(g.name)) favs.delete(g.name); else favs.add(g.name);
      LS.set("gamefavs", [...favs]);
      if (mode === "favs") refresh(); else { star.classList.toggle("on", favs.has(g.name)); star.setAttribute("aria-pressed", String(favs.has(g.name))); }
    };
    wrap.appendChild(star);

    if (g.copyCount > 1) {
      const cp = document.createElement("button"); cp.className = "gcopies"; cp.textContent = g.copyCount + " copies";
      cp.title = "Doesn't load? Try another copy"; cp.setAttribute("aria-label", "Try another copy of " + g.name);
      cp.onclick = () => open(g, true, btn);
      wrap.appendChild(cp);
    }
    return wrap;
  }

  async function open(g, nextCopy, btn) {
    btn?.classList.add("is-loading");
    try { await ensureGame(g); }
    catch { toast("Couldn't load that game's link. Check your connection and try again."); return; }
    finally { btn?.classList.remove("is-loading"); }
    let i = (copyAt[g.name] || 0) % g.copies.length;
    if (nextCopy) i = (i + 1) % g.copies.length;
    copyAt[g.name] = i; LS.set("gamecopy", copyAt);
    recent = [g.name, ...recent.filter((n) => n !== g.name)].slice(0, 24);
    LS.set("gamerecent", recent);
    if (nextCopy) toast(`Copy ${i + 1} of ${g.copies.length} · ${g.copies[i].source}`);
    const target = g.copies[i].url;
    const launchUrl = target.startsWith("halo-local:")
      ? new URL(target.slice("halo-local:".length), location.origin).href
      : target;
    onOpen(g, launchUrl);
  }

  async function show(query) {
    if (typeof query === "string") input.value = query;
    if (!list) { meta.textContent = "Loading games…"; skeleton(); }
    try { await load(); }
    catch {
      grid.textContent = ""; meta.textContent = "";
      empty.textContent = "";
      const h = document.createElement("h3"); h.textContent = "Couldn't load the game list";
      const p = document.createElement("p"); p.textContent = "Check your connection and try again.";
      const b = document.createElement("button"); b.className = "btn"; b.textContent = "Try again"; b.onclick = () => show();
      empty.append(h, p, b); empty.hidden = false; return;
    }
    refresh();
    if (matchMedia("(hover:hover)").matches) input.focus({ preventScroll: true });
  }

  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(refresh, 120); });
  $q("#games-form").onsubmit = (e) => { e.preventDefault(); input.blur(); };
  sourceSel.onchange = refresh;
  sortSel.onchange = () => { LS.set("gamesort", sortSel.value); refresh(); };
  chips.onclick = (e) => {
    const b = e.target.closest(".chip"); if (!b) return;
    // Clicking the active genre chip turns it off again.
    if (b.dataset.genre) setFilter("all", b.getAttribute("aria-pressed") === "true" ? "" : b.dataset.genre);
    else setFilter(b.dataset.mode, "");
  };
  freeBtn.onclick = () => {
    const open = freePanel.hidden;
    freePanel.hidden = !open; freeBtn.setAttribute("aria-expanded", String(open));
  };
  // "/" jumps to the search box (like most sites), Escape clears it. Only while the library is on screen.
  root.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && document.activeElement === input && input.value) { input.value = ""; refresh(); e.preventDefault(); }
  });
  addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || root.classList.contains("hidden")) return;
    const t = e.target; if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    e.preventDefault(); input.focus();
  });
  more.onclick = draw;
  if ("IntersectionObserver" in window) new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting) && !more.hidden) draw(); }, { rootMargin: "400px" }).observe(more);

  return { show, load };
}
