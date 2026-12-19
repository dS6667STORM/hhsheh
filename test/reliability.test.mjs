import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
const rd = (p) => readFile(new URL(p, import.meta.url), 'utf8');
const [worker, app, cinema] = await Promise.all([rd('../src/worker.js'), rd('../public/js/app.js'), rd('../public/cinema.html')]);

test('home shortcuts open AI, games, and bookmarks', async () => {
  const html = await rd('../public/index.html');
  const buttons = Object.fromEntries(['home-ai', 'home-library', 'home-links'].map(id => {
    assert.match(html, new RegExp(`id="${id}"`));
    return [id, {}];
  }));
  const opened = [];
  const context = vm.createContext({
    $: id => buttons[id],
    openAI: () => opened.push('ai'),
    openGames: () => opened.push('games'),
    openPanel: kind => opened.push(kind),
  });
  const start = app.indexOf('$("home-ai").onclick');
  const end = app.indexOf('$("customize").onclick', start);
  assert.ok(start >= 0 && end > start);
  vm.runInContext(app.slice(start, end), context);
  for (const id of Object.keys(buttons)) buttons[id].onclick();
  assert.deepEqual(opened, ['ai', 'games', 'bookmarks']);
});

test('Worker falls back to the built-in Wisp when WISP_ORIGIN fails or hangs', () => {
  assert.match(worker, /res\.status === 101 && res\.webSocket\) return res;[\s\S]*?return acceptWisp\(env, request\)/);
  assert.match(worker, /setTimeout\(\(\) => r\(null\), 2000\)/);
});
test('Worker upstream calls retry once and never throw', () => {
  assert.match(worker, /async function fetchRetry\(/);
  assert.equal((worker.match(/await fetchRetry\(/g) || []).length, 3);
});
test('proxy start retries and stuck pages time out', () => {
  assert.match(app, /async function initProxyAttempts\(\) \{\s*for \(let i = 0; i < 3; i\+\+\)/);
  assert.match(app, /tab\.watchdog = setTimeout/);
  assert.match(app, /clearTimeout\(tab\.watchdog\)/);
});

function reconnectHarness(probe) {
  const listeners = {};
  const state = { ready: true, wispUsed: 'wss://server.test/wisp/', tabs: [{ frame: {} }], pages: 1 };
  const navigator = { onLine: true };
  const document = { visibilityState: 'visible', addEventListener: (name, fn) => { listeners[name] = fn; } };
  const window = { addEventListener: (name, fn) => { listeners[name] = fn; } };
  let warmCount = 0, cleared = 0, restarts = 0;
  const context = vm.createContext({
    state, navigator, document, window, location: { protocol: 'https:', host: 'halo.test' },
    Date: { now: () => 100000 }, lastWarm: 0, probeWisp: probe,
    warmUp: () => { warmCount++; context.lastWarm = 100000; },
    LS: { get: () => ({ url: state.wispUsed }), set: () => { cleared++; } },
    toast: () => {}, setEngine: () => {}, initProxy: async () => { restarts++; }, checkWisp: () => {},
    proxyEngine: () => 'scramjet', // this harness covers the legacy Wisp reconnect path
  });
  const start = app.indexOf('let lastReconnect =');
  const end = app.indexOf('// A failed start', start);
  assert.ok(start >= 0 && end > start);
  vm.runInContext(app.slice(start, end), context);
  return { listeners, state, navigator, get warmCount() { return warmCount; }, get cleared() { return cleared; }, get restarts() { return restarts; } };
}

test('returning after a long background period probes even when warm-up runs', async () => {
  let probes = 0;
  const h = reconnectHarness(async () => { probes++; return 10; });
  h.listeners.visibilitychange();
  await new Promise(setImmediate);
  assert.equal(probes, 1);
  assert.equal(h.warmCount, 2);
});

test('network change during a probe schedules a fresh probe and ignores the stale result', async () => {
  const pending = [];
  const h = reconnectHarness(() => new Promise(resolve => pending.push(resolve)));
  h.listeners.visibilitychange();
  h.navigator.onLine = false;
  h.listeners.offline();
  h.navigator.onLine = true;
  h.listeners.online();
  pending[0](null);
  await new Promise(setImmediate);
  assert.equal(h.cleared, 0);
  assert.equal(pending.length, 2);
  pending[1](10);
  await new Promise(setImmediate);
  assert.equal(h.cleared, 0);
});

test('a failed connection restarts when previous pages are closed', async () => {
  const h = reconnectHarness(async () => null);
  h.state.tabs = [{ frame: null }];
  h.listeners.online();
  await new Promise(setImmediate);
  assert.equal(h.cleared, 1);
  assert.equal(h.restarts, 1);
});

test('concurrent engine retries share the same initialization', async () => {
  let finish, starts = 0;
  const state = { ready: false };
  const context = vm.createContext({
    state, setTimeout,
    initProxyOnce: () => { starts++; return new Promise(resolve => { finish = () => { state.ready = true; resolve(); }; }); },
  });
  const start = app.indexOf('let initPromise =');
  const end = app.indexOf('async function initProxyOnce()', start);
  assert.ok(start >= 0 && end > start);
  vm.runInContext(app.slice(start, end), context);
  const a = context.initProxy(), b = context.initProxy();
  assert.equal(a, b);
  assert.equal(starts, 1);
  finish();
  await Promise.all([a, b]);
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
  assert.match(app, /autoplay \*; encrypted-media \*/);
  assert.match(app, /picture-in-picture \*/);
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
