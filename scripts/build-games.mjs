// scripts/build-games.mjs
// Turns data/all_games.csv (one entry per game) and data/all_games_full.csv (every mirror of every game)
// into public/games/games.json, a compact catalogue the Games page loads.
//
//   npm run games
//
// Format (see public/js/games-core.js decodeCatalog):
//   { v, sources[], prefixes[], genres[], games: [[name, source, prefix, suffix, genre, [alts...]], ...] }
// A URL is stored as prefix + suffix (everything up to the last "/" is shared by many games).
// alts is a flat list of [source, prefix, suffix] triples: up to MAX_COPIES - 1 other copies of the same game.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAIN = path.join(root, "data/all_games.csv");
const FULL = path.join(root, "data/all_games_full.csv");
const OUT = path.join(root, "public/games/games.json");
const MAX_COPIES = 4;

// Names that are scraping debris rather than games (mojibake, "?", "[!] COMMENTS").
const JUNK = /\ufffd|ï¿½|^[?\s]*$|^\[!\]/;

export function parseCsv(text) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  const head = rows.shift().map((h) => h.trim());
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])));
}

const sortKey = (n) => n.toLowerCase().replace(/^[^a-z0-9]+/, "");

export function buildCatalog(mainRows, fullRows) {
  const sources = [], prefixes = [], genres = [""];
  const idx = (arr, map, v) => { let i = map.get(v); if (i === undefined) { i = arr.length; arr.push(v); map.set(v, i); } return i; };
  const sMap = new Map(), pMap = new Map(), gMap = new Map([["", 0]]);
  const split = (url) => { const i = url.lastIndexOf("/") + 1; return [url.slice(0, i), url.slice(i)]; };
  const pack = (url) => { const [p, s] = split(url); return [idx(prefixes, pMap, p), s]; };

  const byName = new Map();
  for (const r of fullRows) {
    if (!byName.has(r.name)) byName.set(r.name, []);
    byName.get(r.name).push(r);
  }

  const games = [];
  let dropped = 0;
  for (const r of mainRows) {
    r.url = r.url.replace(/[\u200b-\u200d\u2060\ufeff]/g, ""); // zero-width characters break links
    const name = r.name.trim();
    if (!name || JUNK.test(name) || !/^(https?:\/\/|halo-local:\/games\/halo-os-packs\/)/i.test(r.url)) { dropped++; continue; }
    const genre = r.kind === "emulator" ? "emulator" : r.genre;
    const [p, s] = pack(r.url);
    // Other copies: different URL, prefer ones from sources we don't already have.
    const seenUrl = new Set([r.url]), seenSrc = new Set([r.source]);
    const alts = [];
    const cands = (byName.get(r.name) || []).filter((x) => /^https?:\/\//i.test(x.url));
    for (const pass of [0, 1]) {
      for (const x of cands) {
        if (alts.length / 3 >= MAX_COPIES - 1) break;
        if (seenUrl.has(x.url) || (pass === 0 && seenSrc.has(x.source))) continue;
        seenUrl.add(x.url); seenSrc.add(x.source);
        const [ap, as] = pack(x.url);
        alts.push(idx(sources, sMap, x.source), ap, as);
      }
    }
    const row = [name, idx(sources, sMap, r.source), p, s, idx(genres, gMap, genre)];
    const thumb = /^https:\/\//i.test(r.thumb || "") ? r.thumb : "";
    if (alts.length || thumb) row.push(alts);
    if (thumb) row.push(thumb);
    games.push(row);
  }
  games.sort((a, b) => sortKey(a[0]).localeCompare(sortKey(b[0]), "en", { numeric: true }) || a[0].localeCompare(b[0]));
  return { cat: { v: 1, sources, prefixes, genres, games }, dropped };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const main = parseCsv(fs.readFileSync(MAIN, "utf8"));
  const full = fs.existsSync(FULL) ? parseCsv(fs.readFileSync(FULL, "utf8")) : [];
  const { cat, dropped } = buildCatalog(main, full);
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(cat));
  const kb = Math.round(fs.statSync(OUT).size / 1024);
  console.log(`games.json: ${cat.games.length} games, ${cat.sources.length} sources, ${cat.prefixes.length} prefixes, ${kb} KB (dropped ${dropped} junk rows)`);
}
