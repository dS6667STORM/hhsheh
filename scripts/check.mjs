// Sanity check: required runtime files exist after prepare:assets.
import { existsSync } from "node:fs";

const required = [
  "public/index.html",
  "public/sw.js",
  "public/js/app.js",
  "public/js/wisp-picker.js",
  "public/js/boot.js",
  "public/js/extras.js",
  "public/js/wallpapers.js",
  "public/wallpapers/campfire.mp4",
  "public/wallpapers/wukong.webp",
  "public/wallpapers/moonlit-tree.webp",
  "public/js/games-core.js",
  "public/js/games-ui.js",
  "public/games/games.json", // run `npm run games` to rebuild it from data/*.csv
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
const missing = required.filter((f) => !existsSync(new URL(`../${f}`, import.meta.url)));
if (missing.length) {
  console.error("Missing files:\n" + missing.map((m) => " - " + m).join("\n"));
  console.error("\nRun `npm install` then `npm run prepare:assets`.");
  console.error("Scramjet's dist layout can change between versions; inspect node_modules/@mercuryworkshop/*/dist.");
  process.exit(1);
}
console.log("check ok");
