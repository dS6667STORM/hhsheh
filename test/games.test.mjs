import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { decodeCatalog, searchGames, prepareHtml, isJsdelivrHtml, normalize, parseCommand } from "../public/js/games-core.js";
import { parseCsv, buildCatalog } from "../scripts/build-games.mjs";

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

test("the shipped public/games/games.json is valid and decodes", () => {
  const real = decodeCatalog(JSON.parse(fs.readFileSync(new URL("../public/games/games.json", import.meta.url), "utf8")));
  assert.ok(real.length > 8000);
  for (const g of real) { assert.ok(g.name); assert.match(g.copies[0].url, /^https?:\/\//); }
  assert.equal(searchGames(real, { q: "slope" })[0].norm.startsWith("slope"), true);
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
