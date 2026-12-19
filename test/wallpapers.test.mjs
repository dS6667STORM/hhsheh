import test from 'node:test';
import assert from 'node:assert/strict';
import { WALLPAPERS, wallpaperById } from '../public/js/wallpapers.js';

test('there are 100 wallpapers with unique ids, names and backgrounds', () => {
  assert.equal(WALLPAPERS.length, 100);
  for (const k of ['id', 'name', 'css']) assert.equal(new Set(WALLPAPERS.map((w) => w[k])).size, 100, k);
});

test('every wallpaper is a safe CSS background built only from gradients', () => {
  for (const w of WALLPAPERS) {
    assert.match(w.id, /^[a-z0-9-]+$/);
    assert.doesNotMatch(w.css, /url\(|;|\{|\}|expression|javascript/i, w.id);
    assert.match(w.css, /gradient\(/, w.id);
    assert.doesNotMatch(w.css, /NaN|undefined/, w.id);
  }
});

test('wallpaperById finds a wallpaper and returns null for unknown ids', () => {
  assert.equal(wallpaperById(WALLPAPERS[7].id), WALLPAPERS[7]);
  for (const bad of ['nope', '', null, undefined]) assert.equal(wallpaperById(bad), null);
});
