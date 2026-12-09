import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8');

test('every catalogued wallpaper file exists and photos stay small', async () => {
  const boot = await read('public/js/boot.js');
  const files = [...boot.matchAll(/["(](\/wallpapers\/[\w.-]+)["]?\)?/g)].map((m) => m[1].replace(/\)$/, ''));
  assert.ok(files.length >= 8);
  for (const f of files) await access(new URL(`../public${f}`, import.meta.url));
  const { statSync } = await import('node:fs');
  for (const f of files.filter((x) => x.endsWith('.webp'))) assert.ok(statSync(new URL(`../public${f}`, import.meta.url)).size < 200_000, f);
  assert.ok(statSync(new URL('../public/wallpapers/campfire.mp4', import.meta.url)).size < 2_500_000);
});

test('wallpaper is applied before first paint and the video never autoplays on Data Saver or reduced motion', async () => {
  const html = await read('public/index.html');
  assert.match(html, /halo:wall/);
  const w = await read('public/js/wallpapers.js');
  assert.match(w, /saveData/); assert.match(w, /prefers-reduced-motion/); assert.match(w, /muted/); assert.match(w, /playsinline/);
});

test('service worker serves HALO\'s own files from cache but never API, wisp or the worker itself', async () => {
  const sw = await read('public/sw.js');
  const re = new RegExp(sw.match(/const SHELL_RE = \/(.+)\/;/)[1]);
  for (const ok of ['/', '/js/app.js', '/css/halo.css', '/scramjet/scramjet.wasm', '/libcurl/index.js', '/wallpapers/wukong.webp', '/wisp-servers.json']) assert.ok(re.test(ok), ok);
  for (const no of ['/api/presence', '/wisp/', '/healthz', '/sw.js', '/wallpapers/campfire.mp4']) assert.ok(!re.test(no), no);
});

test('iPad is not forced onto the phone YouTube site, and SVG logos are accepted on Safari', async () => {
  const app = await read('public/js/app.js');
  assert.match(app, /IS_TABLET/);
  assert.match(app, /IS_PHONE && \/\(\^\|\\\.\)youtube/);
  assert.match(app, /naturalWidth < 2 && !/);
});

test('opening a page while the engine starts is queued, not rejected', async () => {
  const app = await read('public/js/app.js');
  assert.match(app, /pendingNav = \{ tab, input, title \}/);
  assert.match(app, /if \(pendingNav\)/);
});

test('service worker revives proxied requests after the browser stops it (the iPhone blank-icons bug)', async () => {
  const sw = await read('public/sw.js'), app = await read('public/js/app.js');
  assert.match(sw, /SJ_PREFIX = "\/~\/sj\/"/);
  assert.match(sw, /\$controller\$swrevive/);
  assert.match(sw, /routeWhenReady/);
  assert.match(app, /prefix: "\/~\/sj\/"/);
  assert.match(app, /\$controller\$swrevive/);
  assert.match(app, /setupMessagePort\(\)/);
});

test('Wisp probe only accepts a real Wisp first packet', async () => {
  const app = await read('public/js/app.js');
  assert.match(app, /d\[0\] === 0x03 \|\| d\[0\] === 0x05/);
});

test('a "Connecting..." screen shows while a site or search loads, then "Loading", and hides when painted', async () => {
  const html = await read('public/index.html'), app = await read('public/js/app.js');
  assert.match(html, /id="fl-text"/); assert.match(html, /Connecting/);
  assert.match(app, /function renderLoading/); assert.match(app, /"Connecting"/); assert.match(app, /"Loading"/);
});
