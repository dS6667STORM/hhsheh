import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { diagnose, sanitizeImport } from '../public/js/extras.js';

const rd = (p) => readFile(new URL(p, import.meta.url), 'utf8');
const base = { online: true, enginePhase: 'ready', wispConfigured: true, rtt: 80 };

test('diagnose reports a clean connection as OK', () => {
  assert.deepEqual(diagnose(base).map((x) => x[0]), ['ok']);
});
test('diagnose explains offline, engine failure, no backend and high latency', () => {
  const r = diagnose({ online: false, enginePhase: 'error', engineDetail: 'wasm', wispConfigured: false, rtt: 900 });
  assert.deepEqual(r.map((x) => x[0]), ['bad', 'bad', 'warn', 'warn']);
  assert.match(r[1][1], /Retry engine/);
});
test('settings import never changes the proxy server', () => {
  const d = sanitizeImport(JSON.stringify({ app: 'halo', data: { settings: { engine: 'bing', wisp: 'wss://evil.example/', junk: 1 } } }));
  assert.deepEqual(d.settings, { engine: 'bing' });
});
test('settings import rejects foreign files and non-http links', () => {
  assert.equal(sanitizeImport('not json'), null);
  assert.equal(sanitizeImport(JSON.stringify({ data: {} })), null);
  const d = sanitizeImport(JSON.stringify({ app: 'halo', data: { bookmarks: [{ url: 'javascript:alert(1)' }, { url: 'https://a.example', title: 'A' }] } }));
  assert.deepEqual(d.bookmarks, [{ url: 'https://a.example', title: 'A' }]);
});
test('extras are wired into the app', async () => {
  const [app, html] = await Promise.all([rd('../public/js/app.js'), rd('../public/index.html')]);
  assert.match(app, /import\("\/js\/extras\.js"\)/);
  assert.match(app, /import \{ buildAllow, applyTheme, applyWall \} from "\/js\/boot\.js"/);
  assert.match(app, /halo:tabclosed/);
  assert.match(app, /initExtras\(\{/);
  assert.match(html, /id="side-tools"|id="side-settings"/);
});

import { translateUrl, originalUrl, buildPagePrompt, applyTheme, readableAccent } from '../public/js/extras.js';

test('translateUrl builds a translate.goog address and originalUrl reverses it', () => {
  const u = translateUrl('https://en.wikipedia.org/wiki/Cat?x=1', 'es');
  assert.match(u, /^https:\/\/en-wikipedia-org\.translate\.goog\/wiki\/Cat\?x=1&_x_tr_sl=auto&_x_tr_tl=es/);
  assert.equal(originalUrl(u), 'https://en.wikipedia.org/wiki/Cat?x=1');
  assert.equal(originalUrl(translateUrl('https://my-site.example.com/', 'fr')), 'https://my-site.example.com/');
});
test('translateUrl refuses ports, already-translated pages and bad language codes', () => {
  assert.equal(translateUrl('http://localhost:3000/', 'es'), null);
  assert.equal(translateUrl('https://a-b.translate.goog/', 'es'), null);
  assert.equal(translateUrl('https://example.com/', 'es&evil=1'), null);
  assert.equal(originalUrl('https://example.com/'), null);
});
test('page prompt carries the task, address and caps the text', () => {
  const p = buildPagePrompt('summary', { title: 'T', url: 'https://x.example/', text: 'a'.repeat(20000) });
  assert.match(p, /^Summarize/); assert.match(p, /https:\/\/x\.example\//); assert.ok(p.length < 8400);
  assert.match(buildPagePrompt('question', { title: '', url: '', text: 'x' }, 'Who wrote it?'), /^Who wrote it\?/);
});
test('theme applies surfaces, only readable accents, and reduced motion', () => {
  const vars = new Map(), cls = new Set();
  const root = { style: { setProperty: (k, v) => vars.set(k, v), removeProperty: (k) => vars.delete(k) }, classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) } };
  applyTheme(root, { preset: 'midnight', accent: '#ff8800', calm: true });
  assert.equal(vars.get('--bg'), '#0e1118'); assert.equal(vars.get('--accent'), '#ff8800'); assert.ok(cls.has('calm'));
  applyTheme(root, { preset: 'graphite', accent: '#101010' });
  assert.equal(vars.has('--bg'), false); assert.equal(vars.has('--accent'), false); assert.equal(cls.has('calm'), false);
  assert.equal(readableAccent('red'), false);
});
test('tab groups show in the tab strip', async () => {
  const app = await rd('../public/js/app.js');
  assert.match(app, /groupColor\(t\.group\)/);
});

import { buildAllow, cleanHome, validProfileWisp, groupBookmarks } from '../public/js/extras.js';

test('iframe permissions: everything on by default, switched-off features are removed', () => {
  assert.match(buildAllow([]), /camera \*; microphone \*; geolocation \*/);
  const a = buildAllow(['camera', 'geolocation']);
  assert.doesNotMatch(a, /camera|geolocation/); assert.match(a, /microphone \*/); assert.match(a, /autoplay \*/);
});
test('homepage settings are trimmed and only http(s) addresses are kept', () => {
  assert.deepEqual(cleanHome({ text: '  My Start Page That Is Too Long ', placeholder: 'x', url: 'javascript:alert(1)' }), { text: 'My Start Page Th', placeholder: 'x', url: '' });
  assert.equal(cleanHome({ url: 'https://example.com/a' }).url, 'https://example.com/a');
});
test('proxy profiles accept only auto, built-in or ws(s) addresses (wss on https pages)', () => {
  for (const ok of ['auto', '', 'wss://w.example/wisp/', 'ws://localhost:8080/']) assert.ok(validProfileWisp(ok, true), ok);
  for (const bad of ['http://x.example', 'ws://w.example/', 'wss://', 'javascript:1', 5, 'wss://a b']) assert.ok(!validProfileWisp(bad, true), String(bad));
  assert.ok(validProfileWisp('ws://w.example/', false));
});
test('bookmark folders group, keep empty folders and put unfiled first; import keeps folder names', () => {
  const g = groupBookmarks([{ url: 'a', folder: 'Work' }, { url: 'b' }, { url: 'c', folder: 'Fun' }], ['Empty']);
  assert.deepEqual(g.map((x) => x.folder), ['', 'Empty', 'Fun', 'Work']);
  const d = sanitizeImport(JSON.stringify({ app: 'halo', data: { bookmarks: [{ url: 'https://a.example', title: 'A', folder: ' Work ' }] } }));
  assert.equal(d.bookmarks[0].folder, 'Work');
});
