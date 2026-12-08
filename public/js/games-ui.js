// Games page: search, filters, favorites, recents. Opening a game is handed to app.js (onOpen),
// which loads it through the Scramjet proxy like any other address.
import { decodeCatalog, searchGames, hueOf } from "./games-core.js";

const PAGE = 120; // tiles drawn per batch; the full list is ~9000

export function createGamesUI({ root, LS, svgIcon, toast, onOpen }) {
  const $q = (s) => root.querySelector(s);
  const input = $q("#games-q"), sourceSel = $q("#games-source"), chips = $q("#games-chips");
  const meta = $q("#games-meta"), grid = $q("#games-grid"), more = $q("#games-more");

  const favs = new Set(LS.get("gamefavs", []));
  let recent = LS.get("gamerecent", []);
  const copyAt = LS.get("gamecopy", {}); // game name -> which copy (mirror) was used last
  let list = null, loadP = null, results = [], shown = 0, mode = "all", timer;

  function load() {
    return (loadP ||= fetch("/games/games.json")
      .then((r) => { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
      .then((cat) => { list = decodeCatalog(cat); fillSources(); })
      .catch((e) => { loadP = null; throw e; }));
  }

  function fillSources() {
    const count = new Map();
    for (const g of list) for (const s of new Set(g.copies.map((c) => c.source))) count.set(s, (count.get(s) || 0) + 1);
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
    if (g.image) {
      art.style.backgroundImage = `url("${g.image.replace(/["\\\\]/g, "")}")`;
      art.style.backgroundPosition = "center";
      art.style.backgroundSize = "cover";
      art.style.color = "transparent";
      art.setAttribute("aria-hidden", "true");
    }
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

    if (g.copies.length > 1) {
      const cp = document.createElement("button"); cp.className = "gcopies"; cp.textContent = "×" + g.copies.length;
      cp.title = "Doesn't load? Try another copy"; cp.setAttribute("aria-label", "Try another copy of " + g.name);
      cp.onclick = () => open(g, true);
      wrap.appendChild(cp);
    }
    return wrap;
  }

  function open(g, nextCopy) {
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
