import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { MEDIA_HOSTS, TMDB_IMAGE_HOST, GIPHY_API_HOST, allowedHttps, safeMediaUrl, mediaUrl } from "../public/js/allowlists.js";
import * as core from "../public/js/chat-core.js";
const rd = (p) => readFile(new URL("../" + p, import.meta.url), "utf8");

test("chat-core re-exports the one shared media allowlist", () => {
  assert.equal(core.MEDIA_HOSTS, MEDIA_HOSTS);
  assert.equal(core.safeMediaUrl, safeMediaUrl);
  assert.equal(core.mediaUrl, mediaUrl);
});

test("allowedHttps enforces https, no credentials, default port and the host rule", () => {
  const ok = (h) => h === "good.test";
  assert.ok(allowedHttps("https://good.test/a", ok));
  for (const bad of ["http://good.test/a", "https://u:p@good.test/", "https://good.test:8443/", "https://evil.test/", "nope", ""]) assert.equal(allowedHttps(bad, ok), null, bad);
});

test("the Worker uses the shared constants instead of its own copies", async () => {
  assert.equal(TMDB_IMAGE_HOST, "image.tmdb.org"); assert.equal(GIPHY_API_HOST, "api.giphy.com");
  const [worker, gif, chatCore] = await Promise.all([rd("src/worker.js"), rd("src/gif.js"), rd("public/js/chat-core.js")]);
  assert.match(worker, /allowlists\.js/); assert.doesNotMatch(worker, /https:\/\/image\.tmdb\.org/);
  assert.match(gif, /allowlists\.js/); assert.doesNotMatch(gif, /https:\/\/api\.giphy\.com/);
  assert.doesNotMatch(chatCore, /\^i\\\.imgur/, "chat-core must not define its own host regex");
});
