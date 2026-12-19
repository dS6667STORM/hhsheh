// Writes the local fallback logos in public/img/icons/ from the line-art and colours already defined in
// public/js/icons.js. icons.js asks a CDN for brand marks first and falls back to these files, so they are what
// people see when that CDN is blocked (school and work networks often do), slow, or offline.
//
//   npm run icons
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const src = readFileSync(new URL("../public/js/icons.js", import.meta.url), "utf8");
const win = {};
// icons.js keeps its tables private inside an IIFE; expose them for this one evaluation only.
new Function("window", src.replace("window.haloIcon =", "window.__d = { P, HUE, CUSTOM }; window.haloIcon ="))(win);
const { P, HUE, CUSTOM } = win.__d;

const out = new URL("../public/img/icons/", import.meta.url);
mkdirSync(out, { recursive: true });
let n = 0;
for (const [name, item] of Object.entries(CUSTOM)) {
  const file = item.fallback?.match(/\/img\/icons\/([\w-]+\.svg)$/)?.[1];
  if (!file) continue;
  // Apps get a coloured tile with white line art; the Start button stays gold on charcoal like the taskbar.
  const tile = HUE[name] || "#2a2418", ink = HUE[name] ? "#fff" : "#f6e2a4";
  writeFileSync(new URL(file, out), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="48" height="48" role="img" aria-label="${name}">
<defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".28"/><stop offset=".5" stop-color="#fff" stop-opacity=".06"/><stop offset=".5" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".22"/></linearGradient></defs>
<rect width="48" height="48" rx="13" fill="${tile}"/><rect width="48" height="48" rx="13" fill="url(#s)"/>
<g transform="translate(10 10) scale(1.1667)" fill="none" stroke="${ink}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${P[name] || P.File}"/></g>
</svg>
`);
  n++;
}
console.log(`Wrote ${n} icons to public/img/icons/`);
