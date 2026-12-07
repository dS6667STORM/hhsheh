import test from "node:test";
import assert from "node:assert/strict";

await import("../public/js/cache-policy.js");
const { neverCache, wantsFresh, isStorable, freshMs } = globalThis.HaloCachePolicy;

const req = (headers = {}, init = {}) => new Request("https://site.test/a.js", { headers, ...init });
const res = (headers = {}, status = 200) => new Response("x", { status, headers });
const MAX = 6 * 1024 * 1024;

test("stores an ordinary public asset", () => {
  assert.equal(isStorable(req(), res({ "content-type": "text/css", "cache-control": "public, max-age=3600" }), MAX), true);
  assert.equal(isStorable(req(), res({ "content-type": "image/png" }), MAX), true);
});

test("never stores authenticated requests", () => {
  assert.equal(isStorable(req({ authorization: "Bearer x" }), res(), MAX), false);
  assert.equal(neverCache(req({ authorization: "Bearer x" })), true);
  assert.equal(neverCache(req({ range: "bytes=0-10" })), true);
  assert.equal(neverCache(req()), false);
});

test("never stores private, revalidate-only or personalised responses", () => {
  for (const cc of ["private", "no-store", "no-cache", "public, max-age=0", "private, max-age=60"]) {
    assert.equal(isStorable(req(), res({ "cache-control": cc }), MAX), false, cc);
  }
  for (const vary of ["Cookie", "Authorization", "*", "Accept-Encoding, Cookie"]) {
    assert.equal(isStorable(req(), res({ vary }), MAX), false, vary);
  }
});

test("does not store errors, redirects, or oversized bodies", () => {
  assert.equal(isStorable(req(), res({}, 404), MAX), false);
  assert.equal(isStorable(req(), res({}, 302), MAX), false);
  assert.equal(isStorable(req(), res({ "content-length": String(MAX + 1) }), MAX), false);
  assert.equal(isStorable(req(), res({ "content-length": "1000" }), MAX), true);
});

test("freshness follows the origin's max-age when shorter than the default", () => {
  const day = 24 * 3600e3;
  assert.equal(freshMs(res({ "cache-control": "max-age=60" }), 6 * 3600e3), 60e3);
  assert.equal(freshMs(res({ "cache-control": "public, max-age=31536000" }), 6 * 3600e3), 6 * 3600e3);
  assert.equal(freshMs(res({}), day), day);
});

test("a page asking for fresh data skips the cache read", () => {
  assert.equal(wantsFresh(req({}, { cache: "reload" })), true);
  assert.equal(wantsFresh(req({}, { cache: "no-store" })), true);
  assert.equal(wantsFresh(req({}, { cache: "no-cache" })), true);
  assert.equal(wantsFresh(req()), false);
});
