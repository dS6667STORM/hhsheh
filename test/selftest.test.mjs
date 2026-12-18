import test from "node:test";
import assert from "node:assert/strict";
import { runSelfTest } from "../public/js/selftest.js";

const good = (over = {}) => ({
  fetch: async (u, init) => u === "/healthz" ? Response.json({ mode: "builtin" })
    : new Response("x", { headers: { "x-halo-status": "200", "x-halo-resp-headers": JSON.stringify([["content-type", /gstatic/.test(init.headers["x-halo-url"]) ? "image/png" : "text/html"]]) } }),
  openSocket: async () => {}, swRegistered: async () => true,
  transport: { recent: [{ route: "wisp" }], request: async () => ({ status: 200, body: null }) }, ...over,
});

test("everything works: all steps pass and the report says so", async () => {
  const seen = []; const r = await runSelfTest(good(), (s) => seen.push(s.name));
  assert.equal(r.ok, true); assert.equal(r.steps.length, 9); assert.equal(seen.length, 9); assert.match(r.text, /^ALL PASSED/);
});
test("a failing YouTube step is named in the report; other steps still run", async () => {
  const d = good({ transport: { recent: [], request: async (u) => { if (/youtube\.com\/$/.test(u.href)) throw new Error("blocked"); return { status: 200 }; } } });
  const r = await runSelfTest(d); assert.equal(r.ok, false);
  assert.deepEqual(r.steps.filter((s) => !s.ok).map((s) => s.name), ["YouTube through the engine"]);
  assert.match(r.text, /FAIL  YouTube through the engine.*blocked/); assert.match(r.text, /^1 FAILED/);
});
test("no engine, refused Worker, dead socket and 4xx are reported as failures, never thrown", async () => {
  const r = await runSelfTest(good({ transport: null, openSocket: async () => { throw new Error("closed"); }, fetch: async () => new Response("no", { status: 403 }), swRegistered: async () => false }));
  assert.equal(r.ok, false); assert.ok(r.steps.every((s) => !s.ok)); assert.equal(r.steps.length, 9);
});
