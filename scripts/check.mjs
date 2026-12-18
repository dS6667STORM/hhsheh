// Sanity check: required runtime files exist after prepare:assets.
import { existsSync, readFileSync } from "node:fs";

const required = [
  "public/index.html",
  "public/sw.js",
  "public/js/app.js",
  "public/js/wisp-picker.js",
  "public/js/hybrid-transport.js",
  "public/js/selftest.js",
  "public/js/util.js",
  "public/js/proxy-health.js",
  "public/js/sw-isolation.js",
  "public/js/engine-loader.js",
  "public/js/allowlists.js",
  "public/js/wallpapers.js",
  "public/js/free-models.js",
  "public/js/games-core.js",
  "public/games/index.json", // run `npm run games` to rebuild index + shards
  "public/games/shards/0.json",
  "public/js/cache-policy.js", // imported by sw.js: if it is missing the service worker fails to install
  "public/_headers",
  "public/css/halo.css",
  "public/scramjet/scramjet.js",
  "public/scramjet/scramjet.wasm",
  "public/controller/controller.api.js",
  "public/controller/controller.inject.js",
  "public/controller/controller.sw.js",
  "public/libcurl/index.js",
];
// Every local icon that icons.js falls back to must exist, or a blocked icon CDN leaves broken images (npm run icons).
const iconsSrc = readFileSync(new URL("../public/js/icons.js", import.meta.url), "utf8");
for (const m of iconsSrc.matchAll(/fallback:\s*"(\/img\/icons\/[\w-]+\.\w+)"/g)) required.push("public" + m[1]);
for (const f of ["public/js/os.js", "public/js/os-shell.js", "public/js/os-layout.js", "public/js/os-pin.js", "public/js/os-store.js", "public/os-classic.html"]) required.push(f);
const missing = required.filter((f) => !existsSync(new URL(`../${f}`, import.meta.url)));
if (missing.length) {
  console.error("Missing files:\n" + missing.map((m) => " - " + m).join("\n"));
  console.error("\nRun `npm install` then `npm run prepare:assets`.");
  console.error("Scramjet's dist layout can change between versions; inspect node_modules/@mercuryworkshop/*/dist.");
  process.exit(1);
}
// Unpinned runtime packages mean the next deploy can ship a different, untested Scramjet build.
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const loose = Object.entries(pkg.dependencies || {}).filter(([, v]) => !/^\d+\.\d+\.\d+$/.test(v));
if (loose.length) {
  const msg = `unpinned dependencies (${loose.map(([n, v]) => `${n}@${v}`).join(", ")}). Run \`npm install && npm run pin\`.`;
  // `npm run deploy` passes --strict: never ship an untested proxy engine build.
  if (process.argv.includes("--strict")) { console.error("error: " + msg); process.exit(1); }
  console.warn("warning: " + msg);
}
console.log("check ok");
