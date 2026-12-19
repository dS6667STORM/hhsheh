// HALO Games inside the PS5 Emu: the whole HALO catalogue, played through the HALO proxy in this same window.
import { decodeIndex, applyShard, shardOf, searchGames, sortGames, hueOf } from "/js/games-core.js";
const $ = (s) => document.querySelector(s), PAGE = 90;
const view = $("#halo-view"), grid = $("#halo-grid"), q = $("#halo-q"), meta = $("#halo-meta"), more = $("#halo-more");
const frame = $("#halo-frame"), play = $("#halo-play");
let list, index, results = [], shown = 0, timer;
const shards = new Map();
const getJson = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
const shard = (g) => g.copies ? Promise.resolve() : (shards.get(shardOf(g.id, index.shardSize)) || (() => {
  const k = shardOf(g.id, index.shardSize);
  const p = getJson(`/games/shards/${k}.json`).then((s) => applyShard(list, k, s, index.shardSize, index.sources));
  shards.set(k, p); return p; })());
async function load() {
  if (list) return;
  meta.textContent = "Loading HALO games…";
  index = await getJson("/games/index.json"); list = decodeIndex(index);
  run();
}
function run() {
  results = sortGames(searchGames(list, { q: q.value }), "popular"); shown = 0; grid.innerHTML = "";
  meta.textContent = results.length.toLocaleString() + " games"; draw();
}
function draw() {
  for (const g of results.slice(shown, shown + PAGE)) {
    const c = document.createElement("div"); c.className = "halo-card"; c.tabIndex = 0;
    c.style.background = `linear-gradient(145deg,hsl(${hueOf(g.name)} 60% 32%),hsl(${(hueOf(g.name) + 50) % 360} 60% 14%))`;
    c.innerHTML = `<span class="halo-logo"></span><b></b><small></small>`; c.children[0].textContent = initials(g.name); c.children[1].textContent = g.name; c.children[2].textContent = g.genre || g.source || "Game";
    c.onclick = () => launch(g); c.onkeydown = (e) => e.key === "Enter" && launch(g);
    grid.append(c);
    shard(g).then(() => art(g, c)).catch(() => {});
  }
  shown += PAGE; more.hidden = shown >= results.length;
}
const initials = (n) => { const w = n.match(/[A-Za-z0-9]+/g) || ["?"]; return (w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 2)).toUpperCase(); };
const cache = {};
const testImg = (u) => new Promise((ok) => { if (!u) return ok(""); if (u in cache) return ok(cache[u]); const im = new Image(); im.referrerPolicy = "no-referrer"; im.onload = () => ok((cache[u] = im.naturalWidth > 1 ? u : "")); im.onerror = () => ok((cache[u] = "")); im.src = u; setTimeout(() => ok(""), 8000); });
async function art(g, c) {   // catalogue image -> the Worker's lookup of the game page's icon -> keep the generated logo
  let u = await testImg(g.image);
  if (!u) { try { const r = await fetch("/api/games/art?u=" + encodeURIComponent(g.copies[0].url)); u = r.ok ? await testImg((await r.json()).image) : ""; } catch {} }
  if (u) { c.style.background = `linear-gradient(#0006,#000b),url("${u.replace(/"/g, "%22")}") center/cover`; c.children[0].style.display = "none"; }
}
async function launch(g) {
  try { await shard(g); } catch { return; }
  const url = g.copies?.[0]?.url; if (!url || !/^https:\/\//.test(url)) return alert("No playable link for this game.");
  $("#halo-now").textContent = g.name;
  frame.src = "/?app=browser&go=" + encodeURIComponent(url);   // HALO Browser in this window: everything goes through the proxy
  play.style.display = "flex";
}
window.haloClose = () => { play.style.display = "none"; frame.src = "about:blank"; };
q.oninput = () => { clearTimeout(timer); timer = setTimeout(run, 200); };
more.onclick = draw;
const base = window.switchTab;
window.switchTab = function (t) {
  if (t !== "halo") { view.style.display = "none"; return base(t); }
  document.querySelectorAll(".tab").forEach((el) => el.classList.toggle("active", el.dataset.id === "halo"));
  view.style.display = "flex"; load().catch(() => (meta.textContent = "Couldn't load HALO games."));
};

const startQ = new URLSearchParams(location.search).get("q");
if (startQ) addEventListener("load", () => { q.value = startQ; setTimeout(() => window.switchTab("halo"), 900); });
