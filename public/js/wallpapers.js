// 100 built-in wallpapers for the home page. Each one is a CSS background generated from a small recipe,
// so there are no image files to download, nothing to break offline, and no layout shift.
// Pure data + functions (no DOM): unit-tested in test/wallpapers.test.mjs.

// [name, hue A, hue B] : 20 colourways x 5 styles = 100 wallpapers.
const WAYS = [
  ["Deep Ocean", 215, 185], ["Midnight", 250, 275], ["Forest", 150, 120], ["Ember", 15, 40],
  ["Rose", 335, 300], ["Aurora", 165, 270], ["Dusk", 285, 20], ["Glacier", 195, 220],
  ["Lime", 95, 150], ["Graphite", 220, 230],
  ["Emerald", 140, 165], ["Sunset", 20, 335], ["Sakura", 340, 320], ["Neon", 300, 185], ["Crimson", 355, 10],
  ["Teal", 178, 200], ["Royal", 235, 265], ["Mocha", 28, 18], ["Ice", 200, 185], ["Nebula", 270, 215],
];
const hsl = (h, s, l, a = 1) => `hsl(${h} ${s}% ${l}% / ${a})`;

// Five looks. Graphite is desaturated so the set includes calm neutrals.
const STYLES = [
  ["Glow", (a, b, s) => `radial-gradient(ellipse at 50% 40%, ${hsl(a, s, 26, .85)}, transparent 62%), linear-gradient(135deg, ${hsl(a, s, 6)}, ${hsl(b, s, 12)})`],
  ["Horizon", (a, b, s) => `linear-gradient(180deg, ${hsl(a, s, 7)} 0%, ${hsl(a, s, 20)} 55%, ${hsl(b, s, 34)} 100%)`],
  ["Mesh", (a, b, s) => `radial-gradient(at 15% 20%, ${hsl(a, s, 30, .9)}, transparent 45%), radial-gradient(at 85% 25%, ${hsl(b, s, 28, .85)}, transparent 45%), radial-gradient(at 50% 90%, ${hsl((a + b) / 2, s, 22, .9)}, transparent 55%), ${hsl(a, s, 6)}`],
  ["Beam", (a, b, s) => `linear-gradient(115deg, transparent 30%, ${hsl(b, s, 30, .35)} 48%, transparent 66%), linear-gradient(160deg, ${hsl(a, s, 8)}, ${hsl(a, s, 17)} 60%, ${hsl(b, s, 10)})`],
  ["Spotlight", (a, b, s) => `radial-gradient(circle at 75% 15%, ${hsl(b, s, 36, .75)}, transparent 38%), radial-gradient(circle at 20% 85%, ${hsl(a, s, 24, .8)}, transparent 46%), linear-gradient(200deg, ${hsl(a, s, 5)}, ${hsl(b, s, 9)})`],
];

export const WALLPAPERS = WAYS.flatMap(([way, a, b]) => STYLES.map(([style, make]) => {
  const sat = way === "Graphite" ? 12 : 70;
  return { id: `${way}-${style}`.toLowerCase().replace(/\s+/g, "-"), name: `${way} ${style}`, css: make(a, b, sat) };
}));

export const wallpaperById = (id) => WALLPAPERS.find((w) => w.id === id) || null;
