// Games page: search, filters, favorites, recents. Opening a game is handed to app.js (onOpen),
// which loads it through the Scramjet proxy like any other address.
import { decodeIndex, applyShard, shardOf, searchGames, hueOf } from "./games-core.js";

const PAGE = 120; // tiles drawn per batch; the full list is ~77,000

export function createGamesUI({ root, LS, svgIcon, toast, onOpen }) {
  const $q = (s) => root.querySelector(s);
  const input = $q("#games-q"), sourceSel = $q("#games-source"), chips = $q("#games-chips");
  const meta = $q("#games-meta"), grid = $q("#games-grid"), more = $q("#games-more");

  const favs = new Set(LS.get("gamefavs", []));
  let recent = LS.get("gamerecent", []);
  const copyAt = LS.get("gamecopy", {}); // game name -> which copy (mirror) was used last
  let list = null, index = null, loadP = null, results = [], shown = 0, mode = "all", timer;
  const shardP = new Map(); // shard number -> Promise (links + cover art for 128 games)

  const getJson = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });

  // Only the search index loads up front; links and art come in small shards as tiles appear.
  function load() {
    return (loadP ||= getJson("/games/index.json")
      .then((idx) => { index = idx; list = decodeIndex(idx); fillSources(); })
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

  // Cover art is filled in when a tile scrolls near the screen.
  function paintArt(art, g) {
    if (!g.image) return;
    art.style.backgroundImage = `url("${g.image.replace(/["\\\\]/g, "")}")`;
    art.style.backgroundPosition = "center";
    art.style.backgroundSize = "cover";
    art.style.color = "transparent";
    art.setAttribute("aria-hidden", "true");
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

  function refresh() {
    if (!list) return;
    const only = mode === "favs" ? favs : mode === "recent" ? new Set(recent) : null;
    results = searchGames(list, { q: input.value, source: sourceSel.value, genre: mode === "emu" ? "emulator" : "", only });
    if (mode === "recent" && !input.value.trim()) results.sort((a, b) => recent.indexOf(a.name) - recent.indexOf(b.name));
    shown = 0; grid.textContent = ""; root.scrollTop = 0;
    draw();
    meta.textContent = results.length
      ? `${results.length.toLocaleString()} game${results.length === 1 ? "" : "s"}`
      : mode === "favs" ? "No favorites yet. Tap the star on a game." : mode === "recent" ? "Nothing played yet." : "No games match.";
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
    art.textContent = (g.name.match(/[A-Za-z0-9]/) || ["?"])[0].toUpperCase();
    art.style.background = `hsl(${hueOf(g.name)} 55% 42%)`;
    if (g.copies) paintArt(art, g);
    else if (artObs) { artFor.set(art, g); artObs.observe(art); }
    const label = document.createElement("span"); label.className = "glabel"; label.textContent = g.name;
    btn.append(art, label);
    btn.onclick = () => open(g, false);
    wrap.appendChild(btn);

    const star = document.createElement("button"); star.className = "gstar" + (favs.has(g.name) ? " on" : "");
    star.setAttribute("aria-label", "Favorite " + g.name); star.appendChild(svgIcon("star"));
    star.onclick = () => {
      if (favs.has(g.name)) favs.delete(g.name); else favs.add(g.name);
      LS.set("gamefavs", [...favs]);
      if (mode === "favs") refresh(); else star.classList.toggle("on", favs.has(g.name));
    };
    wrap.appendChild(star);

    if (g.copyCount > 1) {
      const cp = document.createElement("button"); cp.className = "gcopies"; cp.textContent = "×" + g.copyCount;
      cp.title = "Doesn't load? Try another copy"; cp.setAttribute("aria-label", "Try another copy of " + g.name);
      cp.onclick = () => open(g, true);
      wrap.appendChild(cp);
    }
    return wrap;
  }

  async function open(g, nextCopy) {
    try { await ensureGame(g); }
    catch { toast("Couldn't load that game's link. Check your connection and try again."); return; }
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
    if (!list) meta.textContent = "Loading games…";
    try { await load(); }
    catch { meta.textContent = "Couldn't load the game list. Reload and try again."; return; }
    refresh();
    if (matchMedia("(hover:hover)").matches) input.focus({ preventScroll: true });
  }

  input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(refresh, 120); });
  $q("#games-form").onsubmit = (e) => { e.preventDefault(); input.blur(); };
  sourceSel.onchange = refresh;
  chips.onclick = (e) => {
    const b = e.target.closest(".chip"); if (!b) return;
    mode = b.dataset.mode;
    for (const c of chips.children) c.setAttribute("aria-pressed", String(c === b));
    refresh();
  };
  more.onclick = draw;
  if ("IntersectionObserver" in window) new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting) && !more.hidden) draw(); }, { rootMargin: "400px" }).observe(more);

  return { show, load };
}
