// Pure helpers for the Games page (no DOM): catalogue decoding, search, HTML tweak.
// An ES module so the browser and `npm test` use the same code.

export const normalize = (s) => {
  const lower = String(s).toLowerCase();
  const n = lower.normalize("NFKD").replace(/[^a-z0-9]+/g, "");
  return n || lower.replace(/\s+/g, "");
};

export function hueOf(str) { let h = 0; for (const c of str) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }

// games.json -> [{ id, name, norm, words, source, genre, copies: [{ url, source }] }]  (already sorted A-Z)
export function decodeCatalog(cat) {
  const { sources, prefixes, genres, games } = cat;
  return games.map((r, id) => {
    const [name, s, p, suffix, gi, alts, image] = r;
    const copies = [{ url: prefixes[p] + suffix, source: sources[s] }];
    if (alts) for (let i = 0; i + 2 < alts.length; i += 3) copies.push({ url: prefixes[alts[i + 1]] + alts[i + 2], source: sources[alts[i]] });
    return {
      id, name, norm: normalize(name),
      words: name.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean),
      source: sources[s], genre: genres[gi] || "", image: typeof image === "string" && /^https:\/\//i.test(image) ? image : "", copies,
    };
  });
}

// Filters by source / genre / a Set of names, then by query. With a query, best matches come first:
// 0 = name starts with it, 1 = a word starts with it, 2 = it appears somewhere. Punctuation is ignored
// ("1v1lol" finds "1v1.LOL"). Without a query the A-Z order is kept.
export function searchGames(list, { q = "", source = "", genre = "", only = null } = {}) {
  let out = list;
  if (source) out = out.filter((g) => g.copies.some((c) => c.source === source));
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
