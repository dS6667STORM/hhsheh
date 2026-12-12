import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { staleRegistrations, staleCaches, isolateEngines, swUrl, SW_VERSION, CACHE_PREFIX } from "../public/js/sw-isolation.js";
const reg = (path, log) => ({ active: { scriptURL: "https://halo.test" + path }, unregister: async () => { log.push(path); return true; } });

test("only the other engine's worker is stale", () => {
  const log = [], a = reg("/sw.js", log), b = reg("/uv-sw.js", log);
  assert.deepEqual(staleRegistrations([a, b], "scramjet"), [b]);
  assert.deepEqual(staleRegistrations([a, b], "ultraviolet"), [a]);
  assert.deepEqual(staleRegistrations([{ installing: null }], "scramjet"), []);
});

test("old cache versions go, other sites' caches stay", () => {
  const cur = CACHE_PREFIX + SW_VERSION;
  assert.deepEqual(staleCaches([cur, CACHE_PREFIX + "v2", "other-app"], cur), [CACHE_PREFIX + "v2"]);
});

test("isolateEngines removes the unused worker and caches", async () => {
  const log = [], deleted = [];
  const sw = { getRegistrations: async () => [reg("/sw.js", log), reg("/uv-sw.js", log)] };
  const caches = { keys: async () => [CACHE_PREFIX + "v2", CACHE_PREFIX + SW_VERSION, "x"], delete: async (n) => deleted.push(n) };
  await isolateEngines("ultraviolet", sw, caches);
  assert.deepEqual(log, ["/sw.js"]);
  assert.deepEqual(deleted, [CACHE_PREFIX + "v2", CACHE_PREFIX + SW_VERSION]);
  log.length = 0; deleted.length = 0;
  await isolateEngines("scramjet", sw, caches);
  assert.deepEqual(log, ["/uv-sw.js"]);
  assert.deepEqual(deleted, [CACHE_PREFIX + "v2"]);
});

test("the worker's cache name follows the registered version and old caches are purged", async () => {
  assert.equal(swUrl(), `/sw.js?v=${SW_VERSION}`);
  const sw = await readFile(new URL("../public/sw.js", import.meta.url), "utf8");
  assert.match(sw, /searchParams\.get\("v"\)/);
  assert.match(sw, /CACHE = CACHE_PREFIX \+ VERSION/);
  assert.match(sw, /dropOldCaches/);
  const app = await readFile(new URL("../public/js/app.js", import.meta.url), "utf8");
  assert.match(app, /updateViaCache: "none"/);
  const headers = await readFile(new URL("../public/_headers", import.meta.url), "utf8");
  assert.match(headers, /\/controller\/controller\.sw\.js\n\s+Cache-Control: no-cache/);
});

test("responses that set cookies are never stored", async () => {
  await import("../public/js/cache-policy.js");
  const { isStorable } = globalThis.HaloCachePolicy;
  assert.equal(isStorable(new Request("https://a.test/x.js"), new Response("x", { headers: { "set-cookie": "a=1" } }), 1e6), false);
});
