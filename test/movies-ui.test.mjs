import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const app = await readFile(new URL('../public/js/app.js', import.meta.url), 'utf8');
const css = await readFile(new URL('../public/css/halo.css', import.meta.url), 'utf8');

test('HALO Movies is present in the main navigation and app viewport', () => {
  assert.match(html, /id="side-movies"[^>]*>[\s\S]*?HALO Movies/);
  assert.match(html, /id="movies" class="movies hidden"/);
  assert.match(html, /id="movies-loading"/);
});

test('movie and player destinations use the same Scramjet navigation function as browser pages', () => {
  assert.match(app, /function openMoviePage\(url,title\)[\s\S]*?navigate\(t,url,title\)/);
  assert.match(app, /movies-player-form[\s\S]*?openMoviePage\(v,"HALO Player"\)/);
  assert.match(app, /movies-search-form[\s\S]*?searchMoviePosters\(v\)/);
});

test('movies section is a responsive Netflix-inspired dark cinematic layout', () => {
  assert.match(css, /HALO Movies cinematic interface/);
  assert.match(css, /\.movies-feature/);
  assert.match(css, /\.movies-loading\.show/);
  assert.match(css, /@media\(max-width:600px\)/);
});


test('movie search and poster requests use same-origin Worker proxy endpoints', async () => {
  const worker = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.match(app, /fetch\(`\/api\/movies\/search\?q=/);
  assert.match(app, /\/api\/movies\/poster\?path=/);
  assert.match(worker, /api\/movies\/search/);
  assert.match(worker, /api\/movies\/poster/);
  assert.match(worker, /env\.TMDB_API_KEY/);
  assert.doesNotMatch(app, /TMDB_API_KEY|api_key=/i);
});

test('movie player still opens through Scramjet navigation', () => {
  assert.match(app, /function openMoviePage\(url,title\)[\s\S]*?navigate\(t,url,title\)/);
  assert.match(app, /movies-player-form[\s\S]*?openMoviePage\(v,"HALO Player"\)/);
});
