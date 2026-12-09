import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const rd = (p) => readFile(new URL(p, import.meta.url), 'utf8');
const [html, app, worker, cinema] = await Promise.all([rd('../public/index.html'), rd('../public/js/app.js'), rd('../src/worker.js'), rd('../public/cinema.html')]);

test('Movies sidebar button opens aether.st through the proxy (built-in Cinema page is not wired in)', () => {
  assert.match(html, /id="side-movies"[^>]*>[\s\S]*?<span>Movies<\/span>/);
  assert.match(app, /navigate\(tab, "https:\/\/aether\.st\/", "Movies"\)/);
  assert.match(app, /cmd\.name === "movies" \|\| cmd\.name === "cinema"/);
});

test('cinema page is Netflix-style: nav, billboard, rails, modal, player', () => {
  for (const s of ['class="logo"', "E('div','hero')", "'rail'", 'openModal', 'function play', 'My List']) assert.ok(cinema.includes(s), s);
});

test('cinema page never holds a TMDB key and only calls the same-origin proxy', () => {
  assert.doesNotMatch(cinema + app, /api_key=|TMDB_API_KEY|api\.themoviedb\.org/i);
  assert.match(cinema, /\/api\/movies\/tmdb\?/);
  assert.match(cinema, /\/api\/movies\/poster\?path=/);
});

test('Worker TMDB proxy uses the server-side secret and an allowlist', () => {
  assert.match(worker, /\/api\/movies\/tmdb/);
  assert.match(worker, /TMDB_PATHS\.some/);
  assert.match(worker, /Bearer \$\{env\.TMDB_READ_ACCESS_TOKEN\}/);
});

test('Internet Archive server uses the Worker lookup and archive.org embeds', () => {
  assert.match(worker, /\/api\/movies\/archive/);
  assert.match(cinema, /\/api\/movies\/archive\?title=/);
  assert.match(cinema, /https:\/\/archive\.org\/embed\//);
});

test('proxy is fast: background cache writes, coalescing, slim payloads, browser caching', () => {
  assert.match(worker, /ctx\.waitUntil\(cache\.put/);
  assert.doesNotMatch(worker, /await cache\.put/);
  assert.match(worker, /function slim\(/);
  assert.match(worker, /async function coalesce\(/);
  assert.match(worker, /stale-while-revalidate/);
  assert.match(cinema, /AP=new Map\(\)/);
});

test('posters load direct from the TMDB CDN and fall back to the Worker proxy', () => {
  assert.match(cinema, /https:\/\/image\.tmdb\.org\/t\/p\//);
  assert.match(cinema, /DIRECT=false/);
  assert.match(cinema, /px=\(p,s\)=>`\/api\/movies\/poster/);
});

test('cinema inline script parses', () => {
  const js = /<script>([\s\S]*)<\/script>/.exec(cinema)[1];
  assert.doesNotThrow(() => new Function(js));
});
