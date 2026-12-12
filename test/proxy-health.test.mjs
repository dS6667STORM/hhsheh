import test from "node:test";
import assert from "node:assert/strict";
import { explainFailure, backendCandidates, createFailover } from "../public/js/proxy-health.js";

test("every failure kind has plain-language text and unknown kinds fall back", () => {
  for (const k of ["timeout", "backend", "offline", "engine", "nobackend", "site", "whatever"]) {
    const f = explainFailure(k, "x".repeat(500));
    assert.ok(f.title.length > 5 && f.hint.length > 10, k);
    assert.ok(f.detail.length <= 200);
  }
});

test("backendCandidates skips servers that already failed", () => {
  assert.deepEqual(backendCandidates(["a", "b", "c"], new Set(["b"])), ["a", "c"]);
  assert.deepEqual(backendCandidates(["a"], ["a"], "own"), ["own"]);
  assert.deepEqual(backendCandidates(null, null), []);
});

function harness({ raceResult, enabled = true, applyThrows = false }) {
  const store = new Map(); const said = []; const recorded = []; let applied = null; let raced = null;
  const deps = {
    enabled: () => enabled, getList: () => ["wss://a/", "wss://b/", "wss://c/"], getCurrent: () => "wss://a/", own: "",
    picker: { record: (u, ms) => recorded.push([u, ms]), race: async (urls) => { raced = urls; return raceResult; } },
    store: { get: (k, d) => (store.has(k) ? store.get(k) : d), set: (k, v) => store.set(k, v) },
    apply: async (u) => { if (applyThrows) throw new Error("boom"); applied = u; }, notify: (t) => said.push(t), now: () => 5,
  };
  return { f: createFailover(deps), store, said, recorded, get applied() { return applied; }, get raced() { return raced; } };
}

test("failover marks the dead server, races the others and switches to the winner", async () => {
  const h = harness({ raceResult: { url: "wss://c/", ms: 40 } });
  h.store.set("wispBest", { url: "wss://a/" });
  assert.equal(await h.f.run("backend"), "switched");
  assert.deepEqual(h.recorded, [["wss://a/", null]]);
  assert.deepEqual(h.raced, ["wss://b/", "wss://c/"]);
  assert.equal(h.applied, "wss://c/");
  assert.equal(h.store.get("wispBest").url, "wss://c/");
  assert.ok(h.said.some((t) => /reload/i.test(t)));
});

test("failover says so when nothing answers, and does nothing when disabled", async () => {
  const h = harness({ raceResult: null });
  assert.equal(await h.f.run(), "none");
  assert.ok(h.said.some((t) => /No proxy server is reachable/.test(t)));
  assert.equal(await harness({ raceResult: null, enabled: false }).f.run(), "off");
});

test("a failing apply() is reported, not thrown", async () => {
  const h = harness({ raceResult: { url: "wss://b/", ms: 10 }, applyThrows: true });
  assert.equal(await h.f.run(), "none");
});

test("the same dead server is never retried within a session", async () => {
  const h = harness({ raceResult: null });
  await h.f.run(); await h.f.run();
  assert.deepEqual(h.raced, ["wss://b/", "wss://c/"]);
  assert.ok(h.f.bad.has("wss://a/"));
});
