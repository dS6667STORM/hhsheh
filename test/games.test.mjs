import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { decodeCatalog, decodeIndex, applyShard, shardOf, searchGames, sortGames, prepareHtml, isJsdelivrHtml, normalize, parseCommand } from "../public/js/games-core.js";
import { parseCsv, buildCatalog, splitCatalog } from "../scripts/build-games.mjs";

const csv = (rows) => rows.map((r) => r.join(",")).join("\r\n") + "\r\n";
const HEAD = ["name", "url", "source", "kind", "genre", "thumb"];

test("parseCsv handles quotes, commas, CRLF", () => {
  const rows = parseCsv('name,url\r\n"Hello, ""World""",https://x/y.html\r\nB,https://x/z.html\r\n');
  assert.deepEqual(rows, [{ name: 'Hello, "World"', url: "https://x/y.html" }, { name: "B", url: "https://x/z.html" }]);
});

const main = parseCsv(csv([HEAD,
  ["-3", "https://cdn.jsdelivr.net/gh/a/b@main/minus3.html", "A", "arcade", "", ""],
  ["OvO", "https://cdn.jsdelivr.net/gh/a/b@main/ovo.html", "A", "arcade", "platformer", ""],
  ["Slope", "https://cdn.jsdelivr.net/gh/a/b@main/slope.html", "A", "arcade", "", ""],
  ["Moto X3M", "https://x.example/m/index.html", "B", "arcade", "", ""],
  ["Azahar (Emulator)", "https://x.example/emu.html", "B", "emulator", "", ""],
  ["?", "https://x.example/q.html", "B", "arcade", "", ""],
  ["1V1.LOL", "https://x.example/1v1/index.html", "B", "arcade", "", ""],
])); 
const full = parseCsv(csv([HEAD,
  ["Slope", "https://cdn.jsdelivr.net/gh/a/b@main/slope.html", "A", "arcade", "", ""],
  ["Slope", "https://other.example/s/index.html", "C", "arcade", "", ""],
  ["Slope", "https://other.example/s2/index.html", "C", "arcade", "", ""],
  ["Slope", "https://third.example/slope.html", "D", "arcade", "", ""],
]));
const { cat, dropped } = buildCatalog(main, full);
const list = decodeCatalog(cat);

test("build drops junk names and keeps the rest A-Z (leading punctuation ignored)", () => {
  assert.equal(dropped, 1);
  assert.deepEqual(list.map((g) => g.name), ["1V1.LOL", "-3", "Azahar (Emulator)", "Moto X3M", "OvO", "Slope"]);
});

test("catalogue round-trips URLs and keeps up to 4 copies, preferring new sources", () => {
  const slope = list.find((g) => g.name === "Slope");
  assert.equal(slope.copies[0].url, "https://cdn.jsdelivr.net/gh/a/b@main/slope.html");
  assert.equal(slope.copies.length, 4);
  assert.deepEqual(slope.copies.map((c) => c.source), ["A", "C", "D", "C"]);
  assert.equal(list.find((g) => g.name === "OvO").copies[0].url, "https://cdn.jsdelivr.net/gh/a/b@main/ovo.html");
});

test("search ignores punctuation and ranks prefix matches first", () => {
  assert.equal(searchGames(list, { q: "1v1lol" })[0].name, "1V1.LOL");
  assert.equal(searchGames(list, { q: "ovo" })[0].name, "OvO");
  assert.deepEqual(searchGames(list, { q: "x3m moto" }).map((g) => g.name), ["Moto X3M"]);
  assert.equal(searchGames(list, { q: "zzzz" }).length, 0);
  const ranked = searchGames([...list, ...decodeCatalog({ sources: ["A"], prefixes: ["https://q/"], genres: [""], games: [["Big Slope Run", 0, 0, "a.html", 0]] }).map((g) => ({ ...g, id: 99 }))], { q: "slope" });
  assert.deepEqual(ranked.map((g) => g.name), ["Slope", "Big Slope Run"]);
});

test("filters: source, emulators, favorites set", () => {
  assert.deepEqual(searchGames(list, { source: "C" }).map((g) => g.name), ["Slope"]);
  assert.deepEqual(searchGames(list, { genre: "emulator" }).map((g) => g.name), ["Azahar (Emulator)"]);
  assert.deepEqual(searchGames(list, { only: new Set(["OvO", "nope"]) }).map((g) => g.name), ["OvO"]);
  assert.equal(searchGames(list, { q: "" }).length, list.length);
});

test("normalize falls back for non-latin names", () => {
  assert.equal(normalize("1V1.LOL"), "1v1lol");
  assert.equal(normalize("宇宙 游戏"), "宇宙游戏");
});

test("prepareHtml adds a <base> for the game's folder, once", () => {
  const url = "https://cdn.jsdelivr.net/gh/a/b@main/g/index.html";
  assert.match(prepareHtml("<!doctype html><head><title>x</title></head>", url), /<head><base href="https:\/\/cdn\.jsdelivr\.net\/gh\/a\/b@main\/g\/">/);
  assert.match(prepareHtml("<html><body>hi</body></html>", url), /<html><head><base href=/);
  assert.match(prepareHtml("<canvas></canvas>", url), /^<base href=/);
  const withBase = "<head><base href='/x/'></head>";
  assert.equal(prepareHtml(withBase, url), withBase);
  assert.equal(prepareHtml("<head></head>", "not a url"), "<head></head>");
});

test("isJsdelivrHtml", () => {
  assert.ok(isJsdelivrHtml("https://cdn.jsdelivr.net/gh/a/b@main/x.html"));
  assert.ok(!isJsdelivrHtml("https://cdn.jsdelivr.net/gh/a/b@main/x.js"));
  assert.ok(!isJsdelivrHtml("https://example.com/x.html"));
});

test("split index + shards decode to exactly the full catalogue", () => {
  const { index, shards } = splitCatalog(cat, 2);
  assert.equal(shards.length, Math.ceil(cat.games.length / 2));
  const lazy = decodeIndex(index);
  // Before any shard: searchable and filterable, with copy counts, but no links yet.
  assert.deepEqual(lazy.map((g) => g.name), list.map((g) => g.name));
  assert.deepEqual(searchGames(lazy, { source: "C" }).map((g) => g.name), ["Slope"]);
  assert.equal(lazy.find((g) => g.name === "Slope").copyCount, 4);
  assert.equal(lazy[0].copies, null);
  shards.forEach((sh, k) => applyShard(lazy, k, sh, index.shardSize, index.sources));
  assert.deepEqual(lazy, list);
  assert.equal(shardOf(5, 2), 2);
});

// data/games.json is the full source catalogue. It is not deployed and may be absent from a copy of the project
// (e.g. a zip); the tests that need it skip instead of crashing the whole file.
const shippedPath = new URL("../data/games.json", import.meta.url);
const hasShipped = fs.existsSync(shippedPath);
const shipped = hasShipped ? JSON.parse(fs.readFileSync(shippedPath, "utf8")) : null;
const shippedIndex = JSON.parse(fs.readFileSync(new URL("../public/games/index.json", import.meta.url), "utf8"));

test("the catalogue source data/games.json is valid and decodes", { skip: !hasShipped && "data/games.json not present" }, () => {
  const real = decodeCatalog(shipped);
  assert.ok(real.length > 70000, "HALO OS games are merged into the browser catalog");
  for (const g of real) { assert.ok(g.name); assert.match(g.copies[0].url, /^(https?:\/\/|halo-local:\/games\/halo-os-packs\/)/); }
  assert.ok(real.some((g) => g.source.startsWith("HALO OS · ")), "imported games retain their HALO OS source");
  assert.ok(real.some((g) => g.image.startsWith("https://")), "available cover art is retained");
  assert.ok(real.some((g) => g.name === "Dominum Games" && g.copies[0].url.startsWith("halo-local:")), "embedded HALO OS game hubs are bundled locally");
  assert.equal(searchGames(real, { q: "slope" })[0].norm.startsWith("slope"), true);
});

test("the deployed index + shards are up to date with data/games.json (run `npm run games` if not)", { skip: !hasShipped && "data/games.json not present" }, () => {
  const { index, shards } = splitCatalog(shipped);
  assert.deepEqual(shippedIndex, index);
  assert.equal(fs.readdirSync(new URL("../public/games/shards/", import.meta.url)).length, shards.length);
  for (const k of [0, Math.floor(shards.length / 2), shards.length - 1]) {
    assert.deepEqual(JSON.parse(fs.readFileSync(new URL(`../public/games/shards/${k}.json`, import.meta.url), "utf8")), shards[k]);
  }
  assert.ok(!fs.existsSync(new URL("../public/games/games.json", import.meta.url)), "the 10 MB single-file catalogue is no longer deployed");
});

test("the index the browser downloads first stays small", () => {
  const bytes = fs.statSync(new URL("../public/games/index.json", import.meta.url)).size;
  assert.ok(bytes < 3 * 1024 * 1024, `index.json is ${bytes} bytes`);
  for (const f of fs.readdirSync(new URL("../public/games/shards/", import.meta.url))) {
    assert.ok(fs.statSync(new URL(`../public/games/shards/${f}`, import.meta.url)).size < 64 * 1024, f);
  }
});

test("the Games page loads the index first and fetches links/art per shard", () => {
  const ui = fs.readFileSync(new URL("../public/js/games-ui.js", import.meta.url), "utf8");
  assert.match(ui, /getJson\("\/games\/index\.json"\)/);
  assert.match(ui, /`\/games\/shards\/\$\{k\}\.json`/);
  assert.match(ui, /await ensureGame\(g\)/);
  assert.doesNotMatch(ui, /games\.json"/);
  // Links are not loaded until a shard arrives, so nothing outside open()/ensureGame may read g.copies unguarded.
  const fill = ui.slice(ui.indexOf("function fillSources"), ui.indexOf("function refresh"));
  assert.match(fill, /g\.sources/);
  assert.doesNotMatch(fill, /g\.copies/);
  assert.match(ui, /g\.copyCount > 1/);
});

test("parseCommand: halo//games in its spellings, with an optional search", () => {
  assert.deepEqual(parseCommand("halo//games"), { name: "games", arg: "" });
  assert.deepEqual(parseCommand("  HALO://Games  "), { name: "games", arg: "" });
  assert.deepEqual(parseCommand("halo//games slope"), { name: "games", arg: "slope" });
  assert.deepEqual(parseCommand("halo//games/moto x3m"), { name: "games", arg: "moto x3m" });
  assert.deepEqual(parseCommand("halo//nope"), { name: "nope", arg: "" });
  assert.equal(parseCommand("games"), null);
  assert.equal(parseCommand("https://halo.example/games"), null);
  assert.equal(parseCommand("halo browser review"), null);
});

test("every Game Library launch is handed to the Scramjet navigation path", () => {
  const app = fs.readFileSync(new URL("../public/js/app.js", import.meta.url), "utf8");
  const ui = fs.readFileSync(new URL("../public/js/games-ui.js", import.meta.url), "utf8");
  // Game tiles hand the selected URL to app.js; app.js navigates only through
  // the initialized Scramjet controller/frame, never window.open or a raw iframe src.
  assert.match(ui, /onOpen\(g, launchUrl\)/);
  assert.match(app, /onOpen:\s*\(game, url\)\s*=>\s*\{\s*const t = currentTab\(\);\s*if \(t\) navigate\(t, url, game\.name\);\s*\}/);
  assert.match(app, /tab\.frame = state\.controller\.createFrame\(tab\.iframe\)/);
  assert.match(app, /tab\.frame\.go\(url\)/);
  assert.doesNotMatch(ui, /window\.open\s*\(/);
});

test("sortGames: popular puts multi-collection, curated, real-titled games first; junk names sink; az puts letters before numbers", () => {
  const g = (id, name, copyCount, genre = "") => ({ id, name, norm: name.toLowerCase().replace(/[^a-z0-9]/g, ""), copyCount, genre });
  const list = [g(0, "?", 1), g(1, "1", 1), g(2, "Aardvark", 1), g(3, "Slope", 4), g(4, "Zed", 1, "arcade")];
  assert.deepEqual(sortGames(list, "popular").map((x) => x.name), ["Slope", "Zed", "Aardvark", "?", "1"]);
  assert.deepEqual(sortGames(list, "az").map((x) => x.name), ["Aardvark", "Slope", "Zed", "?", "1"]);
  assert.equal(list[0].name, "?", "input list is not mutated");
});
