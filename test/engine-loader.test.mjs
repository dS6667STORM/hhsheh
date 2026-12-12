import test from "node:test";
import assert from "node:assert/strict";
import { ENGINE_SCRIPTS, loadEngineFiles, shouldDeferEngine } from "../public/js/engine-loader.js";

function fakeDoc(failFirst = new Set()) {
  const added = [], seen = new Set();
  return { added, createElement: () => ({ remove() {} }), head: { appendChild(s) {
    added.push(s.src);
    const fail = failFirst.has(s.src) && !seen.has(s.src); seen.add(s.src);
    queueMicrotask(() => (fail ? s.onerror() : s.onload()));
  } } };
}

test("scripts load once, in order, and only for the chosen engine", async () => {
  const doc = fakeDoc();
  await loadEngineFiles("scramjet", doc);
  assert.deepEqual(doc.added, ENGINE_SCRIPTS.scramjet);
  await loadEngineFiles("scramjet", doc);
  assert.equal(doc.added.length, ENGINE_SCRIPTS.scramjet.length, "second call reuses the first load");
  const uv = fakeDoc(); await loadEngineFiles("ultraviolet", uv); assert.deepEqual(uv.added, []);
});

test("a single failed script is retried once", async () => {
  const f = "/libcurl/index.js", doc = fakeDoc(new Set([f]));
  // use a fresh engine key by calling with a different document after the cache above: failures are not cached
  const { loadEngineFiles: load } = await import("../public/js/engine-loader.js?retry");
  await load("scramjet", doc);
  assert.equal(doc.added.filter((s) => s === f).length, 2);
});

test("Save-Data and 2G connections defer the engine", () => {
  assert.equal(shouldDeferEngine({ connection: { saveData: true } }), true);
  assert.equal(shouldDeferEngine({ connection: { effectiveType: "2g" } }), true);
  assert.equal(shouldDeferEngine({ connection: { effectiveType: "slow-2g" } }), true);
  assert.equal(shouldDeferEngine({ connection: { effectiveType: "4g" } }), false);
  assert.equal(shouldDeferEngine({}), false);
});
