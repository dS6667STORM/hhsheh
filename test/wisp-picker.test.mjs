import test from "node:test";
import assert from "node:assert/strict";

await import("../public/js/wisp-picker.js");
const { create } = globalThis.HaloWispPicker;

// localStorage-like store that round-trips through JSON, so accidental mutation bugs show up.
function makeStore() {
  const data = {};
  return {
    data,
    get: (k, d) => (k in data ? JSON.parse(data[k]) : d),
    set: (k, v) => { data[k] = JSON.stringify(v); },
  };
}

// latency map: url -> ms to answer, or null/undefined to fail after 20ms.
function world(latency, opts = {}) {
  const log = { started: [], cancelled: [] };
  const store = opts.store || makeStore();
  let t = opts.t0 ?? 1_000_000;
  const probe = (url, timeout, cancels) => new Promise((resolve) => {
    log.started.push(url);
    const L = latency[url];
    let done = false, timer;
    const end = (v) => { if (done) return; done = true; clearTimeout(timer); resolve(v); };
    if (cancels) cancels.push(() => { if (!done) log.cancelled.push(url); end(null); });
    timer = setTimeout(() => end(L == null ? null : L), L == null ? 20 : L);
  });
  const picker = create({ store, probe, now: () => t, rng: () => 0.5, opts: { waveDelayMs: 30, ...opts.picker } });
  return { picker, store, log, advance: (ms) => (t += ms), now: () => t };
}

test("first server to answer wins and the rest are cancelled", async () => {
  const w = world({ a: 60, b: 15, c: 90 });
  const r = await w.picker.race(["a", "b", "c"]);
  assert.equal(r.url, "b");
  assert.deepEqual(w.log.cancelled.sort(), ["a", "c"]);
});

test("probes in waves: a fast first wave means later servers are never opened", async () => {
  const urls = ["u1", "u2", "u3", "u4", "u5", "u6"];
  const w = world({ u1: 5, u2: 40, u3: 40, u4: 40, u5: 40, u6: 40 }, { picker: { waveSize: 2, waveDelayMs: 100 } });
  const r = await w.picker.race(urls);
  assert.equal(r.url, "u1");
  assert.deepEqual(w.log.started, ["u1", "u2"], "only the first wave was opened");
});

test("a preferred server gets a head start and, if fast, wins alone", async () => {
  const w = world({ own: 20, x: 5, y: 5 }, { picker: { waveDelayMs: 100 } });
  const r = await w.picker.race(["own", "x", "y"], { prefer: ["own"] });
  assert.equal(r.url, "own");
  assert.deepEqual(w.log.started, ["own"]);
});

test("a slow preferred server loses to a faster listed one", async () => {
  const w = world({ own: 300, x: 10 }, { picker: { waveDelayMs: 40 } });
  const r = await w.picker.race(["own", "x"], { prefer: ["own"] });
  assert.equal(r.url, "x");
  assert.deepEqual(w.log.cancelled, ["own"]);
});

test("when everything fails the race ends with null, without waiting out the wave delay", async () => {
  const w = world({}, { picker: { waveSize: 1, waveDelayMs: 5000 } });
  const t0 = Date.now();
  const r = await w.picker.race(["a", "b", "c"]);
  assert.equal(r, null);
  assert.ok(Date.now() - t0 < 1000, "moved straight to the next wave after each failure");
});

test("an empty list returns null instead of hanging", async () => {
  assert.equal(await world({}).picker.race([]), null);
});

test("ranking: known-fast first, never-tried next, repeatedly failing last", () => {
  const w = world({});
  w.picker.record("a", 100); w.picker.record("b", 20);
  w.picker.record("c", null); w.picker.record("c", null); // two failures -> demoted
  assert.deepEqual(w.picker.rank(["a", "b", "c", "d"]), ["b", "a", "d", "c"]);
});

test("one failure alone does not demote a server", () => {
  const w = world({});
  w.picker.record("a", 100); w.picker.record("a", null);
  assert.deepEqual(w.picker.rank(["z", "a"]), ["a", "z"]);
});

test("a demoted server is tried again after the back-off", () => {
  const w = world({}, { picker: { failBackoffMs: 1000 } });
  w.picker.record("c", null); w.picker.record("c", null);
  assert.deepEqual(w.picker.rank(["c", "d"]), ["d", "c"]);
  w.advance(1001);
  assert.deepEqual(w.picker.rank(["c", "d"]), ["c", "d"]);
});

test("a stored winner is reused instantly with no probes, and flagged for re-check after an hour", async () => {
  const w = world({ a: 10, b: 10 });
  const first = await w.picker.choose(["a", "b"]);
  assert.equal(first.source, "race");
  w.log.started.length = 0;
  const again = await w.picker.choose(["a", "b"]);
  assert.deepEqual([again.url, again.source, again.needsRecheck], [first.url, "cached", false]);
  assert.equal(w.log.started.length, 0);
  w.advance(3600e3 + 1);
  assert.equal((await w.picker.choose(["a", "b"])).needsRecheck, true);
});

test("a stored winner that left the list, or is a day old, triggers a new race", async () => {
  const w = world({ a: 10, b: 30 });
  await w.picker.choose(["a", "b"]);
  w.log.started.length = 0;
  assert.equal((await w.picker.choose(["b"])).source, "race", "winner no longer listed");
  w.advance(25 * 3600e3);
  assert.equal((await w.picker.choose(["b"])).source, "race", "expired");
});

test("stats for servers removed from the list are dropped", async () => {
  const w = world({ a: 10, b: 10 });
  await w.picker.choose(["a", "b"]);
  await w.picker.choose(["a"]);
  assert.deepEqual(Object.keys(w.picker.stats()), ["a"]);
});

function withBest(latency, bestUrl, bestMs, extra = {}) {
  const w = world(latency, extra);
  w.picker.record(bestUrl, bestMs);
  w.store.set("wispBest", { url: bestUrl, ms: bestMs, at: w.now(), checkedAt: w.now() });
  return w;
}

test("re-check does NOT switch for a small improvement (no flapping)", async () => {
  const w = withBest({ a: 100, b: 90 }, "a", 100);
  const r = await w.picker.recheck(["a", "b"]);
  assert.equal(r.changed, false);
  assert.equal(w.store.get("wispBest").url, "a");
});

test("re-check does NOT switch when the gain is under the minimum, even if proportionally large", async () => {
  const w = withBest({ a: 40, b: 20 }, "a", 40); // 50% faster but only 20 ms
  assert.equal((await w.picker.recheck(["a", "b"])).changed, false);
});

test("re-check switches to a clearly faster server", async () => {
  const w = withBest({ a: 100, b: 50 }, "a", 100);
  const r = await w.picker.recheck(["a", "b"]);
  assert.deepEqual([r.changed, r.url], [true, "b"]);
  assert.equal(w.store.get("wispBest").url, "b");
});

test("re-check leaves a merely-slow-once current server alone, but replaces one that keeps failing", async () => {
  const w = withBest({ a: null, b: 200 }, "a", 100);
  assert.equal((await w.picker.recheck(["a", "b"])).changed, false, "first failure is tolerated");
  const r = await w.picker.recheck(["a", "b"]);
  assert.deepEqual([r.changed, r.url], [true, "b"], "second consecutive failure triggers a switch");
});

test("verify clears the stored winner when it stops answering", async () => {
  const w = withBest({ a: null }, "a", 100);
  assert.equal(await w.picker.verify("a"), false);
  assert.equal(w.store.get("wispBest"), null);
});

test("verify keeps the stored winner when it answers", async () => {
  const w = withBest({ a: 10 }, "a", 100);
  assert.equal(await w.picker.verify("a"), true);
  assert.equal(w.store.get("wispBest").url, "a");
});

test("a probe that throws counts as a failure instead of crashing the race", async () => {
  const store = makeStore();
  const picker = create({ store, probe: () => { throw new Error("boom"); }, opts: { waveDelayMs: 5 } });
  assert.equal(await picker.race(["a", "b"]), null);
});
