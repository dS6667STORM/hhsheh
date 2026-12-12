import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ChatCore, MemoryStore } from "../public/js/chat-core.js";
import { guardedFetch } from "../src/game-art.js";

function room() {
  let t = 1_700_000_000_000; const conns = [];
  const core = new ChatCore({ store: new MemoryStore(), ownerKey: "owner-key-owner-key-1", now: () => t, peers: () => conns });
  const join = async (name, extra = {}) => {
    const c = { got: [], gone: false, info: null, send(o) { this.got.push(o); } };
    conns.push(c);
    await core.hello(c, { secret: (name + "-secret-0123456789").padEnd(20, "x"), name, ...extra });
    return c;
  };
  return { core, join, tick: (ms) => (t += ms), last: (c, type) => [...c.got].reverse().find((o) => o.t === type) };
}

test("an author can edit their own message and everyone sees the edit", async () => {
  const r = room(); const a = await r.join("Alice"), b = await r.join("Bob");
  await r.core.handle(a, { t: "msg", ch: "general", text: "helo" });
  const m = r.last(b, "msg").m;
  r.tick(1000);
  await r.core.handle(a, { t: "edit", ch: "general", id: m.id, text: "  hello  " });
  const e = r.last(b, "edit");
  assert.equal(e.text, "hello"); assert.ok(e.edited > m.ts);
  assert.equal((await r.core.store.get("general", m.id)).text, "hello");
});

test("nobody else can edit it, not even by guessing the id, and bad edits are ignored", async () => {
  const r = room(); const a = await r.join("Alice"), b = await r.join("Bob");
  await r.core.handle(a, { t: "msg", ch: "general", text: "mine" });
  const m = r.last(a, "msg").m;
  r.tick(1000);
  await r.core.handle(b, { t: "edit", ch: "general", id: m.id, text: "hacked" });
  await r.core.handle(a, { t: "edit", ch: "general", id: m.id, text: "   " });
  await r.core.handle(a, { t: "edit", ch: "general", id: m.id, text: "mine" });
  await r.core.handle(a, { t: "edit", ch: "nope", id: m.id, text: "x" });
  assert.equal((await r.core.store.get("general", m.id)).text, "mine");
  assert.equal(r.last(a, "edit"), undefined);
});

test("bot embeds can't be edited and edited text is still sanitised and length-capped", async () => {
  const r = room(); const a = await r.join("Alice");
  await r.core.handle(a, { t: "msg", ch: "general", text: "x" });
  const m = r.last(a, "msg").m; r.tick(1000);
  await r.core.handle(a, { t: "edit", ch: "general", id: m.id, text: "a\u202eb" + "y".repeat(2000) });
  const text = (await r.core.store.get("general", m.id)).text;
  assert.ok(!/\u202e/.test(text)); assert.ok(text.length <= 1000);
  const seeded = (await r.core.store.page("announcements", null, 5))[0];
  await r.core.handle(a, { t: "edit", ch: "announcements", id: seeded.id, text: "pwn" });
  assert.notEqual((await r.core.store.get("announcements", seeded.id)).text, "pwn");
});

test("the chat page offers Edit only on your own text and shows the (edited) marker; voice controls are honest", async () => {
  const js = await readFile(new URL("../public/js/chat.js", import.meta.url), "utf8");
  const html = await readFile(new URL("../public/chat.html", import.meta.url), "utf8");
  assert.match(js, /m\.pid === S\.you\.pid && m\.text && !m\.embed\) row\("edit"/);
  assert.match(js, /t: "edit"/); assert.match(js, /case "edit": patchMsg/); assert.match(js, /\(edited\)/);
  assert.doesNotMatch(js, /S\.mic = !S\.mic/, "the mic button must not pretend to toggle a microphone");
  assert.match(html, /id="btn-mic"[^>]*aria-disabled="true"/);
  assert.match(js, /soon-tag/);
});

test("game-art re-checks every redirect hop against the block list", async () => {
  const seq = [
    { status: 302, headers: new Headers({ location: "https://ok.example/next" }) },
    { status: 200, headers: new Headers() },
  ];
  const urls = []; const doFetch = async (u) => { urls.push(u); return seq.shift(); };
  const r = await guardedFetch("https://start.example/", {}, 3, doFetch);
  assert.equal(r.status, 200); assert.deepEqual(urls, ["https://start.example/", "https://ok.example/next"]);
  const evil = async () => ({ status: 302, headers: new Headers({ location: "https://169.254.169.254/latest" }) });
  assert.equal(await guardedFetch("https://start.example/", {}, 3, evil), null);
  assert.equal(await guardedFetch("http://start.example/", {}, 3, evil), null);
});

test("phone shell: bottom nav, safe-area padding and a zoomable viewport", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const css = await readFile(new URL("../public/css/halo.css", import.meta.url), "utf8");
  assert.match(html, /id="mobile-nav"/);
  for (const go of ["side-home", "side-movies", "side-games", "side-ai", "side-chat", "side-bookmarks"]) assert.match(html, new RegExp(`data-go="${go}"`));
  assert.doesNotMatch(html, /user-scalable=no|maximum-scale/);
  assert.match(css, /\.mobile-nav\{display:flex;position:fixed/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
});
