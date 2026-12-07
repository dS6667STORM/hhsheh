// scripts/copy-assets.mjs
// Drop-in replacement. Finds the package folder directly on disk, so it is not
// affected by the package's "exports" map (the cause of ERR_PACKAGE_PATH_NOT_EXPORTED).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ====== EDIT THESE TWO LINES ======
const PACKAGE_NAME = "CHANGE-ME";      // the dependency your old pkgDist() looked up, e.g. "some-package" or "@scope/pkg"
const DEST_DIR = "public/assets";      // where your old script copied files to (relative to repo root)
// ==================================

// Optional: sub-folder inside the package to copy from. Most use "dist".
const SOURCE_SUBDIR = "dist";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

// Walk up from the repo root looking for node_modules/<name>/package.json.
// Reading the file system directly bypasses the "exports" restriction.
function findPackageDir(name, startDir = repoRoot) {
  let dir = startDir;
  while (true) {
    const candidate = path.join(dir, "node_modules", name);
    if (fs.existsSync(path.join(candidate, "package.json"))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(
    `Could not find "${name}" in node_modules. Did the install step run, and is PACKAGE_NAME correct?`
  );
}

function pkgDist(name, sub = SOURCE_SUBDIR) {
  const dir = path.join(findPackageDir(name), sub);
  if (!fs.existsSync(dir)) {
    throw new Error(`"${sub}" folder not found inside ${name} (looked in ${dir}).`);
  }
  return dir;
}

if (PACKAGE_NAME === "CHANGE-ME") {
  throw new Error("Set PACKAGE_NAME at the top of scripts/copy-assets.mjs");
}

const src = pkgDist(PACKAGE_NAME);
const dest = path.resolve(repoRoot, DEST_DIR);

fs.mkdirSync(dest, { recursive: true });
fs.cpSync(src, dest, { recursive: true });

console.log(`Copied ${src} -> ${dest}`);
