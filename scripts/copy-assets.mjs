// Copies Scramjet, bare-mux and epoxy runtime files from node_modules into public/.
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const root = new URL("..", import.meta.url).pathname;

function pkgDist(name) {
  const pkgJson = require.resolve(`${name}/package.json`);
  const dist = join(dirname(pkgJson), "dist");
  if (!existsSync(dist)) throw new Error(`No dist/ folder found for ${name} at ${dist}`);
  return dist;
}

const targets = [
  ["@mercuryworkshop/scramjet", "public/scram"],
  ["@mercuryworkshop/bare-mux", "public/baremux"],
  ["@mercuryworkshop/epoxy-transport", "public/epoxy"],
];

for (const [pkg, out] of targets) {
  const dest = join(root, out);
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  cpSync(pkgDist(pkg), dest, { recursive: true });
  console.log(`copied ${pkg} -> ${out}`);
}
