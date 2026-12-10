// scripts/import-games.mjs
// Merges extra entries (data/yahiazakiz_entries.json: [{name, source, type, genre, url, thumb}]) into
// data/games.json, then re-splits public/games/index.json + shards.
//   - a title already in the catalogue gets the new links as extra copies (max 4, new sources first)
//   - a title that is not in the catalogue is added as a new game
//   - debris names ("?", "[!] COMMENTS", "**Console / Arcade**") and non-http links are skipped
//
//   node scripts/import-games.mjs [entries.json]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeSplit } from "./build-games.mjs";
import { normalize } from "../public/js/games-core.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FULL = path.join(root, "data/games.json");
const SRC = path.resolve(process.argv[2] || path.join(root, "data/yahiazakiz_entries.json"));
const MAX_COPIES = 4;
const JUNK = /\ufffd|ï¿½|^[?\s]*$|^\[!\]|^\*\*/;
const sortKey = (n) => n.toLowerCase().replace(/^[^a-z0-9]+/, "");

const cat = JSON.parse(fs.readFileSync(FULL, "utf8"));
const entries = JSON.parse(fs.readFileSync(SRC, "utf8"));
const { sources, prefixes, genres, games } = cat;

const index = (arr, map, v) => { let i = map.get(v); if (i === undefined) { i = arr.length; arr.push(v); map.set(v, i); } return i; };
const sMap = new Map(sources.map((v, i) => [v, i])), pMap = new Map(prefixes.map((v, i) => [v, i])), gMap = new Map(genres.map((v, i) => [v, i]));
const pack = (url) => { const i = url.lastIndexOf("/") + 1; return [index(prefixes, pMap, url.slice(0, i)), url.slice(i)]; };
const unpack = (p, s) => prefixes[p] + s;

// Lookups: exact name, then punctuation-insensitive name.
const byName = new Map(), byNorm = new Map();
const urlsOf = new Map(); // game row -> Set(url)
const allUrls = new Set(); // every link already in the catalogue
for (const g of games) {
  if (!byName.has(g[0])) byName.set(g[0], g);
  const n = normalize(g[0]); if (!byNorm.has(n)) byNorm.set(n, g);
  const set = new Set([unpack(g[2], g[3])]);
  const alts = g[5] || [];
  for (let i = 0; i + 2 < alts.length; i += 3) set.add(unpack(alts[i + 1], alts[i + 2]));
  urlsOf.set(g, set);
  for (const u of set) allUrls.add(u);
}

const clean = (u) => u.replace(/[\u200b-\u200d\u2060\ufeff]/g, "").trim();
const stats = { added: 0, copies: 0, thumbs: 0, skippedJunk: 0, skippedNoUrl: 0, skippedDup: 0, full: 0 };
const pending = new Map(); // game row -> [{source, url}] candidates, applied after pass 0/1 ordering

for (const e of entries) {
  const name = String(e.name || "").trim();
  const url = clean(String(e.url || ""));
  if (!name || JUNK.test(name)) { stats.skippedJunk++; continue; }
  if (!/^https?:\/\//i.test(url)) { stats.skippedNoUrl++; continue; }
  const source = String(e.source || "Yahiazakiz").trim();
  const thumb = /^https:\/\//i.test(e.thumb || "") ? e.thumb : "";
  const genre = e.type === "emulator" ? "emulator" : (genres.includes(String(e.genre).toLowerCase()) ? String(e.genre).toLowerCase() : "");

  let g = byName.get(name) || byNorm.get(normalize(name));
  if (!g) {
    if (allUrls.has(url)) { stats.skippedDup++; continue; } // same page already listed under another title
    allUrls.add(url);
    const [p, s] = pack(url);
    g = [name, index(sources, sMap, source), p, s, index(genres, gMap, genre)];
    if (thumb) g.push([], thumb);
    games.push(g);
    byName.set(name, g); byNorm.set(normalize(name), g); urlsOf.set(g, new Set([url]));
    stats.added++;
    continue;
  }
  if (thumb && !g[6]) { while (g.length < 6) g.push([]); g[6] = thumb; stats.thumbs++; }
  if (urlsOf.get(g).has(url)) { stats.skippedDup++; continue; }
  if (!pending.has(g)) pending.set(g, []);
  pending.get(g).push({ source, url });
}

// Add extra copies: prefer sources the game does not have yet, then anything, up to MAX_COPIES in total.
for (const [g, cands] of pending) {
  const alts = g[5] ? g[5] : (g.length < 6 ? (g.push([]), g[5]) : g[5]);
  const have = new Set([sources[g[1]]]);
  for (let i = 0; i < alts.length; i += 3) have.add(sources[alts[i]]);
  const seen = urlsOf.get(g);
  for (const pass of [0, 1]) {
    for (const c of cands) {
      if (alts.length / 3 >= MAX_COPIES - 1) break;
      if (seen.has(c.url) || (pass === 0 && have.has(c.source))) continue;
      const [ap, as] = pack(c.url);
      alts.push(index(sources, sMap, c.source), ap, as);
      seen.add(c.url); have.add(c.source); stats.copies++;
    }
  }
}
// A row with no alts and no thumb must stay 5 long (decoders accept 6 with [] but keep the file lean).
for (const g of games) if (g.length === 6 && !g[5].length) g.length = 5;

games.sort((a, b) => sortKey(a[0]).localeCompare(sortKey(b[0]), "en", { numeric: true }) || a[0].localeCompare(b[0]));
stats.full = games.length;

fs.writeFileSync(FULL, JSON.stringify(cat));
const { index: idx, shards } = writeSplit(cat);
console.log(JSON.stringify(stats));
console.log(`public/games/index.json: ${Math.round(fs.statSync(path.join(root, "public/games/index.json")).size / 1024)} KB, ${shards.length} shards of ${idx.shardSize}`);
