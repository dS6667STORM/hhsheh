// Sanity check: required runtime files exist after prepare:assets.
import { existsSync } from "node:fs";

const required = [
  "public/index.html",
  "public/sw.js",
  "public/js/app.js",
  "public/css/halo.css",
  "public/scram/scramjet.all.js",
  "public/baremux/worker.js",
];
const missing = required.filter((f) => !existsSync(new URL(`../${f}`, import.meta.url)));
if (missing.length) {
  console.error("Missing files:\n" + missing.map((m) => " - " + m).join("\n"));
  console.error("\nIf scram/baremux files are missing, run `npm install` then `npm run prepare:assets`.");
  console.error("Scramjet's dist layout can change between versions; inspect node_modules/@mercuryworkshop/scramjet/dist.");
  process.exit(1);
}
console.log("check ok");
