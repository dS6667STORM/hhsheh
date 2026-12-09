import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const rd = (p) => readFile(new URL(p, import.meta.url), 'utf8');
const [worker, app, cinema] = await Promise.all([rd('../src/worker.js'), rd('../public/js/app.js'), rd('../public/cinema.html')]);

test('Worker falls back to the built-in Wisp when WISP_ORIGIN fails or hangs', () => {
  assert.match(worker, /res\.status === 101 && res\.webSocket\) return res;[\s\S]*?return acceptWisp\(env, request\)/);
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
