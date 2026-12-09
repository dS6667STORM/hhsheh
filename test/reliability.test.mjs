import test from 'node:test';
import { buildAllow } from '../public/js/extras.js';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const rd = (p) => readFile(new URL(p, import.meta.url), 'utf8');
const [worker, app, cinema] = await Promise.all([rd('../src/worker.js'), rd('../public/js/app.js'), rd('../public/cinema.html')]);

test('Worker falls back to the built-in Wisp when WISP_ORIGIN fails or hangs', () => {
  assert.match(worker, /res\.status === 101 && res\.webSocket\) return res;[\s\S]*?return acceptWisp\(env, request\)/);
  assert.match(worker, /setTimeout\(\(\) => r\(null\), 2000\)/);
});
test('Worker upstream calls retry once and never throw', () => {
  assert.match(worker, /async function fetchRetry\(/);
  assert.equal((worker.match(/await fetchRetry\(/g) || []).length, 3);
});
test('proxy start retries and stuck pages time out', () => {
  assert.match(app, /async function initProxy\(\) \{\s*for \(let i = 0; i < 3; i\+\+\)/);
  assert.match(app, /tab\.watchdog = setTimeout/);
  assert.match(app, /clearTimeout\(tab\.watchdog\)/);
});
test('Cinema retries API calls and offers Retry on a failed row', () => {
  assert.match(cinema, /async function getJSON\(/);
  assert.match(cinema, /'Retry'/);
});

test('client soft-reconnects on visibility/online and clears a dead Wisp winner', () => {
  assert.match(app, /async function softReconnect\(/);
  assert.match(app, /visibilitychange[\s\S]*?softReconnect\(\)/);
  assert.match(app, /window\.addEventListener\("online"/);
  assert.match(app, /LS\.set\("wispBest", null\)/);
});
test('iframe feature policies include media permissions for YouTube and games', () => {
  const allow = buildAllow([]);
  assert.match(allow, /autoplay \*; encrypted-media \*/);
  assert.match(allow, /picture-in-picture \*/);
  assert.match(app, /setAttribute\("allow", buildAllow\(/);
});
test('online presence endpoint and client heartbeat exist', () => {
  assert.match(worker, /async function handlePresence\(/);
  assert.match(worker, /\/api\/presence/);
  assert.match(worker, /PRESENCE_MAX_DEFAULT = 10_000/);
  assert.match(worker, /onlineNow >= maxOnline/);
  assert.match(app, /function startPresence\(/);
  assert.match(app, /\/api\/presence/);
  assert.match(app, /online-pill/);
  assert.match(app, /at capacity \(10,000 online\)/);
});
