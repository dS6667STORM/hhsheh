// Small, startup-critical helpers (theme + iframe permissions). Kept separate so the larger tools
// module (extras.js) can load after the first paint.
export const THEMES = {
  graphite: {},
  midnight: { "--bg": "#0e1118", "--chrome": "#131722", "--surface": "#1b2130", "--surface-2": "#242b3d", "--line": "#2b3347" },
  forest: { "--bg": "#0f1712", "--chrome": "#14201a", "--surface": "#1d2c24", "--surface-2": "#263a2f", "--line": "#2d4338" },
  black: { "--bg": "#000000", "--chrome": "#0a0a0a", "--surface": "#161616", "--surface-2": "#202020", "--line": "#2a2a2a" },
};
// Buttons use near-black text on the accent, so dark accents are refused.
export function readableAccent(h) {
  if (!/^#[0-9a-f]{6}$/i.test(h || "")) return false;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.2;
}
export function applyTheme(root, t = {}) {
  const set = (k, v) => (v ? root.style.setProperty(k, v) : root.style.removeProperty(k));
  const p = THEMES[t.preset] || {};
  for (const k of ["--bg", "--chrome", "--surface", "--surface-2", "--line"]) set(k, p[k]);
  set("--accent", readableAccent(t.accent) ? t.accent : "");
  root.classList.toggle("calm", !!t.calm);
}

const PERMS = [["camera", "Camera"], ["microphone", "Microphone"], ["geolocation", "Location"], ["display-capture", "Screen sharing"], ["payment", "Payments"], ["usb", "USB devices"], ["clipboard-read", "Clipboard reading"]];
const BASE = "fullscreen *; autoplay *; encrypted-media *; picture-in-picture *; clipboard-write *; accelerometer *; gyroscope *; web-share *; xr-spatial-tracking *";
export const PERMISSIONS = PERMS;
export const buildAllow = (off = []) => BASE + PERMS.filter(([k]) => !off.includes(k)).map(([k]) => "; " + k + " *").join("");

/* ---------- wallpapers (catalogue + apply; tiny so it can run at startup) ---------- */
// `img` is a CSS <image> value. Photos live in /wallpapers (compressed webp, thumbnails ~15 KB);
// the live wallpaper is a 1.3 MB muted loop that is only fetched when selected.
const G = (css) => css;
export const WALLS = [
  { id: "none", name: "Default", thumb: "", img: "" },
  { id: "wukong", name: "Frozen lake", img: "url(/wallpapers/wukong.webp)", thumb: "/wallpapers/wukong-thumb.webp", dim: 0.22 },
  { id: "moonlit-tree", name: "Moonlit tree", img: "url(/wallpapers/moonlit-tree.webp)", thumb: "/wallpapers/moonlit-tree-thumb.webp", dim: 0.2 },
  { id: "campfire", name: "Snowy campfire (live)", img: "url(/wallpapers/campfire.webp)", thumb: "/wallpapers/campfire-thumb.webp", video: "/wallpapers/campfire.mp4", poster: "/wallpapers/campfire.webp", dim: 0.3 },
  { id: "aurora", name: "Aurora", dim: 0.1, img: G("radial-gradient(60% 50% at 20% 20%,rgba(44,245,184,.55),transparent 62%),radial-gradient(55% 55% at 85% 30%,rgba(122,92,255,.55),transparent 62%),linear-gradient(160deg,#04141f,#0a2a3a 55%,#10122b)") },
  { id: "sunset", name: "Sunset", dim: 0.1, img: G("radial-gradient(70% 50% at 50% 105%,rgba(255,170,60,.85),transparent 65%),linear-gradient(180deg,#1a0f3a 0%,#7a2a6a 48%,#ff6a4a 100%)") },
  { id: "ocean", name: "Deep ocean", dim: 0.1, img: G("radial-gradient(60% 60% at 70% 10%,rgba(60,216,255,.4),transparent 60%),linear-gradient(180deg,#031a2e,#06375a 55%,#021018)") },
  { id: "ember", name: "Ember", dim: 0.1, img: G("radial-gradient(55% 55% at 25% 90%,rgba(255,90,40,.6),transparent 62%),radial-gradient(45% 45% at 85% 15%,rgba(255,180,60,.3),transparent 60%),linear-gradient(160deg,#140806,#2b0d08 60%,#0b0403)") },
  { id: "mono", name: "Graphite", dim: 0, img: G("radial-gradient(70% 60% at 50% 0%,rgba(255,255,255,.12),transparent 60%),linear-gradient(180deg,#1b1b1e,#0a0a0b)") },
];
const WALL_VARS = ["--wall-img", "--wall-dim", "--wall-blur", "--wall-scale"];
export function applyWall(root, w) {
  if (!w || !w.id || w.id === "none") {
    delete root.dataset.wall;
    for (const k of WALL_VARS) root.style.removeProperty(k);
    return;
  }
  root.dataset.wall = w.id;
  root.style.setProperty("--wall-img", w.img || "none");
  root.style.setProperty("--wall-dim", String(w.dim ?? 0.25));
  root.style.setProperty("--wall-blur", (w.blur || 0) + "px");
  root.style.setProperty("--wall-scale", String(1.02 + (w.blur || 0) * 0.006));
  if (w.id === "custom") import("/js/wallpapers.js").then((m) => m.loadCustom(root)).catch(() => {});
}
