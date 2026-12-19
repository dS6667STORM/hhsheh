// Pure helpers for the Games page (no DOM): catalogue decoding, search, HTML tweak.
// An ES module so the browser and `npm test` use the same code.

export const normalize = (s) => {
  const lower = String(s).toLowerCase();
  const n = lower.normalize("NFKD").replace(/[^a-z0-9]+/g, "");
  return n || lower.replace(/\s+/g, "");
};

export function hueOf(str) { let h = 0; for (const c of str) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }

// Full catalogue -> [{ id, name, norm, words, source, sources, genre, image, copyCount, copies: [{ url, source }] }]
// (already sorted A-Z). Used by the build and tests; the browser loads the split form below.
export function decodeCatalog(cat) {
  const { sources, prefixes, genres, games } = cat;
  return games.map((r, id) => {
    const [name, s, p, suffix, gi, alts, image] = r;
    const copies = [{ url: prefixes[p] + suffix, source: sources[s] }];
    if (alts) for (let i = 0; i + 2 < alts.length; i += 3) copies.push({ url: prefixes[alts[i + 1]] + alts[i + 2], source: sources[alts[i]] });
    return {
      ...entry(id, name, sources[s], genres[gi] || "", copies.map((c) => c.source)),
      image: safeImage(image), hasArt: !!safeImage(image), copyCount: copies.length, copies,
    };
  });
}

const safeImage = (u) => (typeof u === "string" && /^https:\/\//i.test(u) ? u : "");
function entry(id, name, source, genre, all) {
  return { id, name, norm: normalize(name), words: name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean), source, sources: [...new Set(all)], genre };
}

// Split catalogue, as written by scripts/build-games.mjs:
//   /games/index.json        { v: 2, shardSize, shards, sources, genres, games: [[name, source, genre, [altSources]?], ...] }
//   /games/shards/<k>.json   { prefixes, games: [[prefix, suffix, [altSource, altPrefix, altSuffix, ...], image], ...] }
// The index (names, sources, genres) is all search and filters need; links and cover art for game
// k*shardSize .. (k+1)*shardSize-1 are fetched only when one of those tiles is shown or opened.
export function decodeIndex(idx) {
  const { sources, genres, games } = idx;
  return games.map(([name, s, gi, alts, art], id) => {
    const all = [sources[s], ...(alts || []).map((a) => sources[a])];
    // art (5th field) = 1 when the catalogue has a cover image for this game, so browsing can show those first.
    return { ...entry(id, name, sources[s], genres[gi] || "", all), image: "", hasArt: !!art, copyCount: all.length, copies: null };
  });
}

export const shardOf = (id, shardSize) => Math.floor(id / shardSize);

// Fills in copies (links) and image for one shard's games. Returns the number of games filled.
export function applyShard(list, k, shard, shardSize, sources) {
  const { prefixes, games } = shard;
  let n = 0;
  games.forEach(([p, suffix, alts, image], j) => {
    const g = list[k * shardSize + j];
    if (!g) return;
    const copies = [{ url: prefixes[p] + suffix, source: g.source }];
    if (alts) for (let i = 0; i + 2 < alts.length; i += 3) copies.push({ url: prefixes[alts[i + 1]] + alts[i + 2], source: sources[alts[i]] });
    g.copies = copies; g.copyCount = copies.length; g.image = safeImage(image); g.hasArt = !!g.image; n++;
  });
  return n;
}

// Filters by source / genre / a Set of names, then by query. With a query, best matches come first:
// 0 = name starts with it, 1 = a word starts with it, 2 = it appears somewhere. Punctuation is ignored
// ("1v1lol" finds "1v1.LOL"). Without a query the A-Z order is kept.
export function searchGames(list, { q = "", source = "", genre = "", only = null } = {}) {
  let out = list;
  if (source) out = out.filter((g) => g.sources.includes(source));
  if (genre) out = out.filter((g) => g.genre === genre);
  if (only) out = out.filter((g) => only.has(g.name));
  const tokens = String(q).toLowerCase().split(/\s+/).map(normalize).filter(Boolean);
  if (!tokens.length) return out;
  const joined = tokens.join("");
  const scored = [];
  for (const g of out) {
    if (!tokens.every((t) => g.norm.includes(t))) continue;
    const score = g.norm.startsWith(joined) ? 0 : g.words.some((w) => normalize(w).startsWith(tokens[0])) ? 1 : 2;
    scored.push([score, g]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1].id - b[1].id);
  return scored.map((x) => x[1]);
}

// Display order for the library when nothing is typed.
//   "popular" (default): games with real cover art first, then games hosted by several collections, curated (genre-tagged) ones next, real titles
//                        before one-character / symbol-only entries. Ties keep A-Z order.
//   "az": A-Z, with titles that start with a letter ahead of numbers and symbols.
// Searching keeps its own relevance order; this is only for browsing.
const startsWithLetter = (n) => /^[a-z]/i.test(String(n).trim());
export function sortGames(list, how = "popular") {
  const out = list.slice();
  if (how === "az") return out.sort((a, b) => startsWithLetter(b.name) - startsWithLetter(a.name) || a.id - b.id);
  const score = (g) => (g.hasArt ? 24 : 0) + (g.copyCount || 1) * 10 + (g.genre ? 6 : 0) + (startsWithLetter(g.name) ? 4 : 0) - (g.norm.length < 3 ? 12 : 0);
  return out.sort((a, b) => score(b) - score(a) || a.id - b.id);
}

// jsDelivr may serve .html files as plain text. If a game page arrives that way, the app re-writes it as a real
// document; this adds a <base> so the game's relative files (./assets/x.js) still load from the same folder.
export function prepareHtml(source, pageUrl) {
  if (/<base[\s>]/i.test(source)) return source;
  let dir;
  try { dir = new URL(".", pageUrl).href; } catch { return source; }
  const tag = `<base href="${dir.replace(/"/g, "&quot;")}">`;
  if (/<head[^>]*>/i.test(source)) return source.replace(/<head[^>]*>/i, (m) => m + tag);
  if (/<html[^>]*>/i.test(source)) return source.replace(/<html[^>]*>/i, (m) => m + "<head>" + tag + "</head>");
  return tag + source;
}

export const isJsdelivrHtml = (u) => {
  try { const x = new URL(u); return x.hostname === "cdn.jsdelivr.net" && /\.html?$/i.test(x.pathname); } catch { return false; }
};

// Address-bar commands: "halo//games", "halo://games", "halo//games slope" (or "halo//games/slope").
// Returns { name, arg } for anything that starts with halo//, otherwise null.
export function parseCommand(input) {
  const m = /^halo:?\/\/([a-z0-9-]*)(?:[\/\s]+(.*))?$/i.exec(String(input).trim());
  return m ? { name: m[1].toLowerCase(), arg: (m[2] || "").trim() } : null;
}
