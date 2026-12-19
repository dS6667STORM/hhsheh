// scripts/build-games.mjs
// Turns data/all_games.csv (one entry per game) and data/all_games_full.csv (every mirror of every game)
// into data/games.json (the full catalogue, not deployed) and splits it into what the Games page loads:
// public/games/index.json (names/sources/genres for search) + public/games/shards/<k>.json (links, art).
// Without the CSVs it re-splits the existing data/games.json.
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
const FULL_OUT = path.join(root, "data/games.json");
const PUB = path.join(root, "public/games");
export const SHARD_SIZE = 128; // ~3-4 KB per shard after compression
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

// Full catalogue -> { index, shards[] } (see decodeIndex / applyShard in public/js/games-core.js).
// Each shard has its own small prefix table so it can be decoded on its own.
export function splitCatalog(cat, shardSize = SHARD_SIZE) {
  const index = { v: 2, shardSize, shards: Math.ceil(cat.games.length / shardSize), sources: cat.sources, genres: cat.genres, games: [] };
  const shards = [];
  for (let k = 0; k < index.shards; k++) {
    const pMap = new Map(), prefixes = [];
    const P = (i) => { let j = pMap.get(i); if (j === undefined) { j = prefixes.length; prefixes.push(cat.prefixes[i]); pMap.set(i, j); } return j; };
    const games = cat.games.slice(k * shardSize, (k + 1) * shardSize).map((r) => {
      const [name, s, p, suffix, gi, alts = [], image = ""] = r;
      const altSrc = [], shardAlts = [];
      for (let i = 0; i + 2 < alts.length; i += 3) { altSrc.push(alts[i]); shardAlts.push(alts[i], P(alts[i + 1]), alts[i + 2]); }
      const art = /^https:\/\//i.test(image || "") ? 1 : 0; // lets the browser show games with cover art first
      index.games.push(art ? [name, s, gi, altSrc.length ? altSrc : 0, 1] : altSrc.length ? [name, s, gi, altSrc] : [name, s, gi]);
      return [P(p), suffix, shardAlts, image];
    });
    shards.push({ prefixes, games });
  }
  return { index, shards };
}

export function writeSplit(cat, dir = PUB) {
  const { index, shards } = splitCatalog(cat);
  const shardDir = path.join(dir, "shards");
  fs.rmSync(shardDir, { recursive: true, force: true });
  fs.mkdirSync(shardDir, { recursive: true });
  fs.writeFileSync(path.join(dir, "index.json"), JSON.stringify(index));
  shards.forEach((s, k) => fs.writeFileSync(path.join(shardDir, `${k}.json`), JSON.stringify(s)));
  fs.rmSync(path.join(dir, "games.json"), { force: true }); // the old single-file catalogue
  return { index, shards };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let cat;
  if (fs.existsSync(MAIN)) {
    const main = parseCsv(fs.readFileSync(MAIN, "utf8"));
    const full = fs.existsSync(FULL) ? parseCsv(fs.readFileSync(FULL, "utf8")) : [];
    const built = buildCatalog(main, full);
    cat = built.cat;
    fs.mkdirSync(path.dirname(FULL_OUT), { recursive: true });
    fs.writeFileSync(FULL_OUT, JSON.stringify(cat));
    console.log(`data/games.json: ${cat.games.length} games, ${cat.sources.length} sources (dropped ${built.dropped} junk rows)`);
  } else {
    cat = JSON.parse(fs.readFileSync(FULL_OUT, "utf8"));
    console.log(`No CSVs in data/; re-splitting data/games.json (${cat.games.length} games)`);
  }
  const { index, shards } = writeSplit(cat);
  const kb = Math.round(fs.statSync(path.join(PUB, "index.json")).size / 1024);
  console.log(`public/games/index.json: ${kb} KB, ${shards.length} shards of ${index.shardSize}`);
}
