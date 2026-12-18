import test from 'node:test';
import assert from 'node:assert/strict';
import { clampRect, cascadeRect, snapZone, snapRect, resizeRect, isDoubleTap, serializeLayout, sanitizeLayout, BAR, MIN_W, MIN_H, KEEP } from '../public/js/os-layout.js';

const VW = 1024, VH = 768, DOCK = 66, AH = VH - DOCK; // iPad landscape, with the real 66px dock

test('snapRect: halves cover the whole width, even on odd widths, and stop above the dock', () => {
  const l = snapRect('left', VW, VH, DOCK), r = snapRect('right', VW, VH, DOCK);
  assert.deepEqual(l, { x: 0, y: 0, w: 512, h: AH });
  assert.equal(l.x + l.w, r.x);
  assert.equal(r.x + r.w, VW);
  const odd = [snapRect('left', 1001, VH, DOCK), snapRect('right', 1001, VH, DOCK)];
  assert.equal(odd[0].w + odd[1].w, 1001);
  assert.equal(snapRect('left', VW, VH, DOCK).y + snapRect('left', VW, VH, DOCK).h, VH - DOCK, 'bottom edge sits on the dock, not under it');
  assert.deepEqual(snapRect('max', VW, VH, DOCK), { x: 0, y: 0, w: VW, h: AH });
});

test('snapZone: top edge maximises, side edges tile, the middle does nothing', () => {
  assert.equal(snapZone(500, 0, VW), 'max');
  assert.equal(snapZone(500, 5, VW), 'max');
  assert.equal(snapZone(500, 6, VW), null);
  assert.equal(snapZone(0, 300, VW), 'left');
  assert.equal(snapZone(11, 300, VW), 'left');
  assert.equal(snapZone(12, 300, VW), null);
  assert.equal(snapZone(VW - 1, 300, VW), 'right');
  assert.equal(snapZone(VW - 12, 300, VW), null);
  assert.equal(snapZone(0, 0, VW), 'max', 'a top corner maximises');
});

test('clampRect: title bar stays reachable and the window fits the screen', () => {
  const off = clampRect({ x: -5000, y: -40, w: 600, h: 400 }, VW, VH, DOCK);
  assert.equal(off.y, 0);
  assert.equal(off.x, KEEP - 600, 'KEEP px of the window stay on screen on the left');
  const right = clampRect({ x: 5000, y: 5000, w: 600, h: 400 }, VW, VH, DOCK);
  assert.equal(right.x, VW - KEEP);
  assert.equal(right.y, AH - BAR, 'title bar stays above the dock');
  const huge = clampRect({ x: 0, y: 0, w: 5000, h: 5000 }, VW, VH, DOCK);
  assert.equal(huge.w, VW); assert.equal(huge.h, AH);
  const tiny = clampRect({ x: 0, y: 0, w: 10, h: 10 }, VW, VH, DOCK);
  assert.equal(tiny.w, MIN_W); assert.equal(tiny.h, MIN_H);
});

test('clampRect: garbage in, usable rectangle out', () => {
  const r = clampRect({ x: NaN, y: undefined, w: 'wide', h: null }, VW, VH, DOCK);
  for (const v of Object.values(r)) assert.ok(Number.isFinite(v));
  assert.ok(r.w >= MIN_W && r.h >= MIN_H);
});

test('clampRect: a screen smaller than the minimum size never produces a window bigger than the screen', () => {
  const r = clampRect({ x: 0, y: 0, w: 900, h: 900 }, 280, 400, 66);
  assert.equal(r.w, 280); assert.equal(r.h, 334);
});

test('cascadeRect: steps 28px, wraps after six, and always fits the screen', () => {
  const a = cascadeRect(0, VW, VH, DOCK), b = cascadeRect(1, VW, VH, DOCK);
  assert.deepEqual(a, { x: 110, y: 24, w: 768, h: Math.round(VH * 0.7) });
  assert.equal(b.x - a.x, 28); assert.equal(b.y - a.y, 28);
  assert.deepEqual(cascadeRect(6, VW, VH, DOCK), a);
  const small = cascadeRect(5, 800, 500, DOCK);
  assert.ok(small.y <= 500 - DOCK - BAR && small.x <= 800 - KEEP);
});

test('resizeRect: the opposite edge stays put', () => {
  const s = { x: 100, y: 100, w: 500, h: 400 };
  const e = resizeRect(s, 'e', 50, 999, VW, VH, DOCK);
  assert.deepEqual([e.x, e.y, e.w, e.h], [100, 100, 550, 400], 'east ignores dy');
  const w = resizeRect(s, 'w', -40, 0, VW, VH, DOCK);
  assert.equal(w.x + w.w, 600, 'west keeps the right edge');
  assert.equal(w.w, 540);
  const n = resizeRect(s, 'n', 0, -30, VW, VH, DOCK);
  assert.equal(n.y + n.h, 500, 'north keeps the bottom edge');
  const se = resizeRect(s, 'se', 20, 30, VW, VH, DOCK);
  assert.deepEqual([se.x, se.y, se.w, se.h], [100, 100, 520, 430]);
  const nw = resizeRect(s, 'nw', 10, 10, VW, VH, DOCK);
  assert.deepEqual([nw.x + nw.w, nw.y + nw.h], [600, 500]);
});

test('resizeRect: minimum size, work-area limits, and no drift past the dock', () => {
  const s = { x: 100, y: 100, w: 500, h: 400 };
  const tiny = resizeRect(s, 'se', -9999, -9999, VW, VH, DOCK);
  assert.equal(tiny.w, MIN_W); assert.equal(tiny.h, MIN_H);
  const tinyW = resizeRect(s, 'nw', 9999, 9999, VW, VH, DOCK);
  assert.equal(tinyW.w, MIN_W); assert.equal(tinyW.h, MIN_H);
  assert.equal(tinyW.x + tinyW.w, 600); assert.equal(tinyW.y + tinyW.h, 500);
  const big = resizeRect(s, 'se', 9999, 9999, VW, VH, DOCK);
  assert.equal(big.x + big.w, VW); assert.equal(big.y + big.h, AH, 'bottom stops at the dock');
  const up = resizeRect(s, 'n', 0, -9999, VW, VH, DOCK);
  assert.equal(up.y, 0);
});

test('isDoubleTap: close in time and place only', () => {
  const t = (ms, x = 100, y = 10) => ({ t: ms, x, y });
  assert.equal(isDoubleTap(null, t(0)), false);
  assert.equal(isDoubleTap(t(0), t(300)), true);
  assert.equal(isDoubleTap(t(0), t(400)), false);
  assert.equal(isDoubleTap(t(0), t(200, 140, 10)), false);
  assert.equal(isDoubleTap(t(0), t(200, 110, 18)), true);
});

const NAMES = ['Browser', 'Games', 'Files'];
const rect = (x = 10, y = 10, w = 400, h = 300) => ({ x, y, w, h });

test('layout round trip keeps order, flags and rectangles', () => {
  const wins = [
    { name: 'Games', rect: rect(), prev: null, snap: null, max: false, min: true },
    { name: 'Browser', rect: rect(0, 0, 512, 700), prev: rect(50, 60, 800, 500), snap: 'left', max: false, min: false },
    { name: 'Files', rect: rect(), max: true },
  ];
  const back = sanitizeLayout(serializeLayout(wins, 'Browser'), NAMES);
  assert.deepEqual(back.wins.map((w) => w.name), ['Games', 'Browser', 'Files'], 'back-to-front order survives');
  assert.equal(back.front, 'Browser');
  assert.equal(back.wins[0].min, true);
  assert.equal(back.wins[1].snap, 'left');
  assert.deepEqual(back.wins[1].prev, rect(50, 60, 800, 500));
  assert.equal(back.wins[2].max, true);
});

test('sanitizeLayout rejects anything it does not understand', () => {
  assert.equal(sanitizeLayout(null, NAMES), null);
  assert.equal(sanitizeLayout('not json', NAMES), null);
  assert.equal(sanitizeLayout('{"v":2,"wins":[]}', NAMES), null, 'unknown version');
  assert.equal(sanitizeLayout('{"v":1,"wins":"x"}', NAMES), null);
  assert.equal(sanitizeLayout(JSON.stringify({ v: 1, wins: [{ name: 'Hacked', rect: rect() }] }), NAMES), null, 'unknown app');
});

test('sanitizeLayout drops duplicates, bad rectangles and bad flags without throwing', () => {
  const raw = JSON.stringify({
    v: 1, front: 'Nope',
    wins: [
      { name: 'Browser', rect: { x: 'a', y: 1, w: 2, h: 3 }, snap: 'diagonal', max: 'yes', min: 1 },
      { name: 'Browser', rect: rect() },
      { name: 'Games', rect: { x: 1, y: 1, w: -5, h: 10 } },
      null, 7, { name: 5 },
    ],
  });
  const out = sanitizeLayout(raw, NAMES);
  assert.deepEqual(out.wins.map((w) => w.name), ['Browser', 'Games']);
  assert.equal(out.wins[0].rect, null); assert.equal(out.wins[0].snap, null);
  assert.equal(out.wins[0].max, false); assert.equal(out.wins[0].min, false);
  assert.equal(out.wins[1].rect, null);
  assert.equal(out.front, null);
});

test('sanitizeLayout caps how many windows it will restore', () => {
  const many = Array.from({ length: 500 }, (_, i) => ({ name: `App${i}`, rect: rect() }));
  const names = many.map((m) => m.name);
  assert.equal(sanitizeLayout({ v: 1, wins: many }, names).wins.length, 40);
});
