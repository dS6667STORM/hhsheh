// scripts/copy-assets.mjs
// Copies the Scramjet browser bundles from node_modules into public/, using the layout
// documented in Scramjet's "Install into an existing app" guide (Option B, no bundler):
//   public/scramjet/    <- @mercuryworkshop/scramjet/dist
//   public/controller/  <- @mercuryworkshop/scramjet-controller/dist
//   public/libcurl/     <- @mercuryworkshop/libcurl-transport/dist
//
// Packages are located by reading node_modules on disk (not require.resolve), so a package's
// "exports" map can never cause ERR_PACKAGE_PATH_NOT_EXPORTED.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const TARGETS = [
  {
    pkg: "@mercuryworkshop/scramjet",
    out: "public/scramjet",
    files: ["scramjet.js", "scramjet.wasm"],
  },
  {
    pkg: "@mercuryworkshop/scramjet-controller",
    out: "public/controller",
    files: ["controller.api.js", "controller.inject.js", "controller.sw.js"],
  },
  {
    pkg: "@mercuryworkshop/libcurl-transport",
    out: "public/libcurl",
    files: ["index.js"],
  },
];

// Look in node_modules, then one level of nested node_modules (npm/bun may nest a dependency
// such as the scramjet core under the controller instead of hoisting it).
function findPackageDir(name) {
  const rel = name.split("/");
  const roots = [path.join(repoRoot, "node_modules")];
  const scan = (nm) => {
    let entries = [];
    try { entries = fs.readdirSync(nm, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith(".")) continue;
      if (e.name.startsWith("@")) {
        for (const s of fs.readdirSync(path.join(nm, e.name), { withFileTypes: true })) {
          if (s.isDirectory()) roots.push(path.join(nm, e.name, s.name, "node_modules"));
        }
      } else {
        roots.push(path.join(nm, e.name, "node_modules"));
      }
    }
  };
  scan(roots[0]);
  for (const root of roots) {
    const candidate = path.join(root, ...rel);
    if (fs.existsSync(path.join(candidate, "package.json"))) return candidate;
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
  try { return fs.readdirSync(dir).join(", "); } catch { return "(unreadable)"; }
}

for (const { pkg, out, files } of TARGETS) {
  const pkgDir = findPackageDir(pkg);
  const distDir = path.join(pkgDir, "dist");
  const outDir = path.resolve(repoRoot, out);

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  if (fs.existsSync(distDir)) fs.cpSync(distDir, outDir, { recursive: true });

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

// Ultraviolet (optional second engine, chosen in Settings). Missing packages only produce a warning, so a
// Scramjet-only install still builds. /uv-config.js and /uv-sw.js live in public/ and are not touched here.
const OPTIONAL = [
  { pkg: "@titaniumnetwork-dev/ultraviolet", out: "public/uv", files: ["uv.bundle.js", "uv.sw.js", "uv.handler.js", "uv.client.js"] },
  { pkg: "@mercuryworkshop/bare-mux", out: "public/baremux", files: ["index.js", "worker.js"] },
];
for (const { pkg, out, files } of OPTIONAL) {
  try {
    const pkgDir = findPackageDir(pkg);
    const distDir = path.join(pkgDir, "dist");
    const outDir = path.resolve(repoRoot, out);
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });
    if (fs.existsSync(distDir)) fs.cpSync(distDir, outDir, { recursive: true });
    for (const file of files) {
      const target = path.join(outDir, file);
      if (fs.existsSync(target)) continue;
      const found = searchFile(pkgDir, file);
      if (!found) throw new Error(`could not find "${file}"`);
      fs.copyFileSync(found, target);
    }
    console.log(`Copied ${pkg} -> ${out} (${files.join(", ")})`);
  } catch (err) {
    console.warn(`warning: ${pkg} not copied (${err.message}). The Ultraviolet engine will not work until it is installed.`);
  }
}
