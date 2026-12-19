// HALO + TMDB on Cloudflare, in one command.
//   npm run tmdb                      check your TMDB key, then store it as a Worker secret
//   npm run tmdb -- test  <site-url>  call your deployed Worker and report speed + cache status
//   npm run tmdb -- warm  <site-url>  pre-load the home-page rows into Cloudflare's edge cache
// Your key never goes into the repo: it is sent straight to `wrangler secret put`.
// Get a free key at https://www.themoviedb.org/settings/api (use the long "API Read Access Token").
import { spawnSync } from "node:child_process";
import readline from "node:readline/promises";

const [cmd = "setup", site] = process.argv.slice(2);
const ROWS = ["/trending/all/week", "/movie/popular", "/tv/popular", "/movie/top_rated", "/tv/top_rated",
  "/movie/now_playing", "/movie/upcoming", "/tv/on_the_air", "/tv/airing_today"];

async function check(token) {
  const v3 = /^[a-f0-9]{32}$/i.test(token);
  const r = await fetch("https://api.themoviedb.org/3/authentication" + (v3 ? `?api_key=${token}` : ""),
    { headers: v3 ? {} : { Authorization: `Bearer ${token}` } });
  return { ok: r.ok, v3, status: r.status };
}

async function setup() {
  let token = (process.env.TMDB_TOKEN || "").trim();
  if (!token) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    token = (await rl.question("Paste your TMDB Read Access Token (or v3 API key): ")).trim();
    rl.close();
  }
  if (!token) { console.error("No key given."); process.exit(1); }
  process.stdout.write("Checking with TMDB… ");
  const res = await check(token).catch((e) => ({ ok: false, status: e.message }));
  if (!res.ok) { console.error(`rejected (${res.status}). Copy the key again from themoviedb.org/settings/api.`); process.exit(1); }
  console.log("valid.");
  const name = res.v3 ? "TMDB_API_KEY" : "TMDB_READ_ACCESS_TOKEN";
  const out = spawnSync("npx", ["wrangler", "secret", "put", name], { input: token, stdio: ["pipe", "inherit", "inherit"], shell: process.platform === "win32" });
  if (out.status !== 0) process.exit(out.status || 1);
  console.log(`\nSaved ${name} on your Worker. Next: npm run deploy, then  npm run tmdb -- warm https://<your-site>`);
}

async function hit(base, path) {
  const t = performance.now();
  const r = await fetch(`${base}/api/movies/tmdb?path=${encodeURIComponent(path)}`);
  const ms = Math.round(performance.now() - t);
  return { path, status: r.status, ms, cache: r.headers.get("cf-cache-status") || r.headers.get("x-halo-cache") || "-" };
}

async function run(mode) {
  if (!site) { console.error(`Usage: npm run tmdb -- ${mode} https://your-site.workers.dev`); process.exit(1); }
  const base = site.replace(/\/+$/, "");
  const paths = mode === "test" ? ROWS.slice(0, 3) : ROWS;
  for (const p of paths) {
    const a = await hit(base, p);
    const b = mode === "test" ? await hit(base, p) : null;   // second call shows the cached time
    console.log(`${a.status} ${String(a.ms).padStart(5)}ms  ${p}` + (b ? `  → again ${b.ms}ms (${b.cache})` : ""));
    if (a.status === 500 || a.status === 503) { console.error("Worker says TMDB is not configured. Run: npm run tmdb"); process.exit(1); }
  }
  console.log(mode === "warm" ? "\nWarmed. First visitors now get the rows from the edge cache." : "\nDone.");
}

if (cmd === "setup") await setup();
else if (cmd === "test" || cmd === "warm") await run(cmd);
else { console.error("Commands: setup (default), test <url>, warm <url>"); process.exit(1); }
