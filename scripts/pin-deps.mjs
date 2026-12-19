// scripts/pin-deps.mjs
// Replaces "latest" / ranges in package.json with the exact versions installed in node_modules,
// so the next `npm install` (and every deploy) gets the same Scramjet / libcurl builds you tested.
//
//   npm install && npm run pin
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkgPath = path.join(root, "package.json");
const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
let changed = 0;
for (const field of ["dependencies", "devDependencies"]) {
  for (const name of Object.keys(pkg[field] || {})) {
    const installed = path.join(root, "node_modules", ...name.split("/"), "package.json");
    if (!fs.existsSync(installed)) { console.error(`! ${name} is not installed; run npm install first`); process.exitCode = 1; continue; }
    const { version } = JSON.parse(fs.readFileSync(installed, "utf8"));
    if (pkg[field][name] !== version) { console.log(`${name}: ${pkg[field][name]} -> ${version}`); pkg[field][name] = version; changed++; }
  }
}
if (changed) fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + "\n");
console.log(changed ? `Pinned ${changed} package(s). Commit package.json and package-lock.json.` : "Already pinned.");
