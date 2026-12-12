import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';

const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8');

test('every element id that app.js and games-ui.js look up exists in index.html', async () => {
  const html = await read('public/index.html');
  const js = (await read('public/js/app.js')) + (await read('public/js/games-ui.js'));
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  const used = new Set([...js.matchAll(/\$\("([^"]+)"\)/g)].map((m) => m[1]));
  for (const m of js.matchAll(/\$q\("#([^"]+)"\)/g)) used.add(m[1]);
  // "brand" is looked up on purpose behind a null guard
  const missing = [...used].filter((i) => !ids.has(i) && i !== 'brand');
  assert.deepEqual(missing, []);
  assert.match(js, /const brandEl = \$\("brand"\); if \(brandEl\)/);
});

test('every bundled halo-local game hub points at a file that exists', async (t) => {
  let raw;
  try { raw = await read('data/games.json'); } catch { return t.skip('data/games.json not present'); }
  const cat = JSON.parse(raw);
  const local = new Set(cat.prefixes.map((p, i) => (p.startsWith('halo-local:') ? i : -1)).filter((i) => i >= 0));
  const urls = [];
  for (const g of cat.games) {
    if (local.has(g[2])) urls.push(cat.prefixes[g[2]] + g[3]);
    for (let i = 0; g[5] && i + 2 < g[5].length; i += 3) if (local.has(g[5][i + 1])) urls.push(cat.prefixes[g[5][i + 1]] + g[5][i + 2]);
  }
  assert.ok(urls.length >= 5);
  for (const u of urls) {
    assert.doesNotMatch(u, /[\u200b-\u200d\ufeff]/, `invisible character in ${u}`);
    await access(new URL(`../public${u.slice('halo-local:'.length)}`, import.meta.url));
  }
});

test('worker has no hardcoded API credentials and survives an invalid Origin header', async () => {
  const worker = await read('src/worker.js');
  assert.doesNotMatch(worker, /eyJ[A-Za-z0-9_-]{20,}\./, 'JWT-looking token committed in source');
  assert.match(worker, /try \{ originHost = origin \? new URL\(origin\)\.host : ""; \} catch/);
});

test('opening Games clears the Movies flag so the two panes cannot overlap', async () => {
  assert.match(await read('public/js/app.js'), /tab\.games = true; tab\.movies = false;/);
});

test('Settings can switch between Scramjet and Ultraviolet and the choice is used at start-up', async () => {
  const app = await read('public/js/app.js');
  assert.match(app, /Proxy engine/);
  assert.match(app, /\["ultraviolet", "Ultraviolet"\]/);
  assert.match(app, /proxyEngine\(\) === "ultraviolet"/);
  assert.match(app, /startUltraviolet\(\{ wisp: wispP \}\)/);
  assert.match(await read('public/uv-sw.js'), /scope|__uv\$config/);
});

test('engine speed settings: only the chosen engine is fetched, Scramjet source maps are off, Ultraviolet starts in parallel', async () => {
  const html = await read('public/index.html');
  const app = await read('public/js/app.js');
  assert.match(html, /__haloUv/);
  assert.doesNotMatch(html, /document\.write\(/, 'proxy bundles are loaded lazily by js/engine-loader.js, not by the HTML');
  assert.doesNotMatch(html, /rel="preload"[^>]*(libcurl|controller\.api|scramjet\.wasm)/);
  assert.match(app, /loadEngineFiles\(useUv \? "ultraviolet" : "scramjet"\)/);
  assert.match(app, /scramjetConfig: \{ flags: \{ sourcemaps: false \} \}/);
  assert.match(app, /startUltraviolet\(\{ wisp: wispP \}\)/);
  assert.match(await read('package.json'), /"update-engines"/);
});

test('the HALO AI iframe allows screen capture (otherwise Screen share is blocked inside HALO)', async () => {
  const html = await read('public/index.html');
  const tag = html.match(/<iframe id="ai-frame"[^>]*>/)[0];
  assert.match(tag, /allow="[^"]*display-capture \*/);
});
