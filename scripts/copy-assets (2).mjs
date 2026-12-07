// scripts/copy-assets.mjs
// Copies the Scramjet / bare-mux / epoxy browser bundles from node_modules into public/.
//
// Packages are located by reading node_modules on disk instead of using require.resolve(),
// so a package's "exports" map can never cause ERR_PACKAGE_PATH_NOT_EXPORTED.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// What to copy. `files` are the files the app needs; they are verified after copying.
const TARGETS = [
  {
    pkg: "@mercuryworkshop/scramjet",
    out: "public/scram",
    files: ["scramjet.all.js", "scramjet.sync.js", "scramjet.wasm.wasm"],
  },
  {
    pkg: "@mercuryworkshop/bare-mux",
    out: "public/baremux",
    files: ["index.mjs", "worker.js"],
  },
  {
    pkg: "@mercuryworkshop/epoxy-transport",
    out: "public/epoxy",
    files: ["index.mjs"],
  },
];

function findPackageDir(name) {
  let dir = repoRoot;
  while (true) {
    const candidate = path.join(dir, "node_modules", ...name.split("/"));
    if (fs.existsSync(path.join(candidate, "package.json"))) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(`Package "${name}" is not in node_modules. Run the install step first.`);
}

// Find a file by name anywhere inside a package (skips nested node_modules).
function searchFile(dir, filename) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules") continue;
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name === filename) return full;
    if (entry.isDirectory()) {
      const hit = searchFile(full, filename);
      if (hit) return hit;
    }
  }
  return null;
}

function listDir(dir) {
  try {
    return fs.readdirSync(dir).join(", ");
  } catch {
    return "(unreadable)";
  }
}

for (const { pkg, out, files } of TARGETS) {
  const pkgDir = findPackageDir(pkg);
  const distDir = path.join(pkgDir, "dist");
  const outDir = path.resolve(repoRoot, out);

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  // 1) copy the whole dist/ folder when it exists
  if (fs.existsSync(distDir)) {
    fs.cpSync(distDir, outDir, { recursive: true });
  }

  // 2) make sure every required file is present; look for it elsewhere in the package if not
  for (const file of files) {
    const target = path.join(outDir, file);
    if (fs.existsSync(target)) continue;
    const found = searchFile(pkgDir, file);
    if (!found) {
      throw new Error(
        `${pkg}: could not find "${file}". Package root contains: ${listDir(pkgDir)}` +
          (fs.existsSync(distDir) ? `; dist contains: ${listDir(distDir)}` : "")
      );
    }
    fs.copyFileSync(found, target);
  }

  console.log(`Copied ${pkg} -> ${out} (${files.join(", ")})`);
}
