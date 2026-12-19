import test from "node:test";
import assert from "node:assert/strict";
import { ChatCore, MemoryStore, cleanName, cleanText, validEmoji, isOnlyEmoji, mentions, publicId, CHANNEL_IDS } from "../public/js/chat-core.js";

function room(ownerKey = "owner-key-owner-key-1") {
  let t = 1_700_000_000_000;
  const conns = [];
  const core = new ChatCore({ store: new MemoryStore(), ownerKey, now: () => t, peers: () => conns });
  const join = async (name, extra = {}) => {
    const c = { got: [], gone: false, info: null, send(o) { this.got.push(o); } };
    conns.push(c);
    await core.hello(c, { secret: (name + "-secret-0123456789").slice(0, 40).padEnd(20, "x"), name, ...extra });
    return c;
  };
  const last = (c, type) => [...c.got].reverse().find((o) => o.t === type);
  return { core, join, last, conns, tick: (ms) => (t += ms) };
}

test("sanitisers strip control characters, bidi tricks and over-long input", () => {
  assert.equal(cleanName("  A\u202eB\u200bC   D  "), "ABC D");
  assert.equal(cleanName("x".repeat(60)).length, 20);
  assert.equal(cleanText("hi\u0000\u202e there\n\n\n\n\nbye"), "hi there\n\nbye");
  assert.equal(cleanText("y".repeat(5000)).length, 1000);
});

test("emoji validation accepts emoji and rejects words, digits and html", () => {
  assert.ok(validEmoji("💙") && validEmoji("👍🏽") && validEmoji("❤️"));
  assert.ok(!validEmoji("a") && !validEmoji("1") && !validEmoji("<b>") && !validEmoji("") && !validEmoji("💙 x"));
  assert.ok(isOnlyEmoji("🔥") && isOnlyEmoji("🔥🔥") && !isOnlyEmoji("hi 🔥"));
});

test("mentions match whole names only", () => {
  assert.ok(mentions("hey @Nova!", "Nova") && mentions("@nova hi", "Nova"));
  assert.ok(!mentions("hey @Novaa", "Nova") && !mentions("mail a@nova.com", "Nova"));
});

test("public ids are stable and do not reveal the secret", async () => {
  const a = await publicId("secret-secret-secret-1");
  assert.equal(a, await publicId("secret-secret-secret-1"));
  assert.match(a, /^[0-9a-f]{16}$/);
  assert.ok(!a.includes("secret"));
});

test("hello seeds the room, returns every channel and lists the member", async () => {
  const { join, last } = room();
  const a = await join("Nova");
  const ready = last(a, "ready");
  assert.equal(ready.you.name, "Nova");
  assert.deepEqual(Object.keys(ready.chans), CHANNEL_IDS);
  assert.ok(ready.chans.general.msgs.length >= 1 && ready.chans.announcements.msgs[0].embed);
  assert.ok(ready.members.some((m) => m.name === "Nova" && m.online));
});

test("messages reach everyone as plain text (the client escapes it) and carry the sender's identity", async () => {
  const r = room();
  const a = await r.join("Nova"), b = await r.join("Dreamer");
  await r.core.handle(a, { t: "msg", ch: "general", text: "hello <b>world</b>" });
  const m = r.last(b, "msg").m;
  assert.equal(m.text, "hello <b>world</b>");
  assert.equal(m.name, "Nova");
  assert.equal(m.pid, a.info.pid);
  assert.ok(!("secret" in m));
});

test("full flow: send, reply, react toggle, delete rules", async () => {
  const r = room();
  const a = await r.join("Nova"), b = await r.join("Dreamer");
  const send = (c, ch, text, extra = {}) => r.core.handle(c, { t: "msg", ch, text, ...extra });
  await send(a, "general", "first");
  const m1 = r.last(b, "msg").m;
  r.tick(2000);
  await send(b, "general", "re: first", { reply: { id: m1.id } });
  const m2 = r.last(a, "msg").m;
  assert.equal(m2.reply.name, "Nova");
  assert.equal(m2.reply.text, "first");

  await r.core.handle(b, { t: "react", ch: "general", id: m1.id, emoji: "💙" });
  assert.deepEqual(r.last(a, "react").re["💙"], [b.info.pid]);
  await r.core.handle(b, { t: "react", ch: "general", id: m1.id, emoji: "💙" });
  assert.deepEqual(r.last(a, "react").re, {});
  await r.core.handle(b, { t: "react", ch: "general", id: m1.id, emoji: "<script>" });
  assert.deepEqual(r.last(a, "react").re, {});

  await r.core.handle(b, { t: "del", ch: "general", id: m1.id });       // not yours
  assert.ok(!r.last(a, "del"));
  await r.core.handle(a, { t: "del", ch: "general", id: m1.id });       // yours
  assert.equal(r.last(b, "del").id, m1.id);
});

test("read-only channels need the owner key; pins, commands and clear are owner-only", async () => {
  const r = room();
  const user = await r.join("Nova");
  const owner = await r.join("Boss", { key: "owner-key-owner-key-1" });
  const fake = await r.join("Faker", { key: "wrong-key" });
  assert.ok(owner.info.owner && !user.info.owner && !fake.info.owner);
  assert.equal(owner.info.badge, "crown");

  await r.core.handle(user, { t: "msg", ch: "announcements", text: "hi" });
  assert.equal(r.last(user, "err").code, "readonly");
  await r.core.handle(fake, { t: "msg", ch: "announcements", text: "hi" });
  assert.equal(r.last(fake, "err").code, "readonly");
  await r.core.handle(owner, { t: "msg", ch: "announcements", text: "Real news" });
  assert.equal(r.last(user, "msg").m.text, "Real news");

  const id = r.last(user, "msg").m.id;
  await r.core.handle(user, { t: "pin", ch: "announcements", id });
  assert.ok(!r.last(user, "pin"));
  await r.core.handle(owner, { t: "pin", ch: "announcements", id });
  assert.equal(r.last(user, "pin").pin, true);

  await r.core.handle(owner, { t: "msg", ch: "general", text: "/verify Nova" });
  assert.equal(r.last(owner, "notice").text, "Nova is now verified.");
  assert.equal(user.info.badge, "verified");
  await r.core.handle(user, { t: "msg", ch: "general", text: "/clear" });  // a normal message for non-owners
  assert.equal(r.last(owner, "msg").m.text, "/clear");
});

test("slow-mode and duplicate guards", async () => {
  const r = room();
  const a = await r.join("Nova");
  await r.core.handle(a, { t: "msg", ch: "chat", text: "one" });
  r.tick(2000);
  await r.core.handle(a, { t: "msg", ch: "chat", text: "one" });
  assert.equal(r.last(a, "err").code, "dup");
  for (let i = 0; i < 8; i++) { r.tick(400); await r.core.handle(a, { t: "msg", ch: "chat", text: "spam " + i }); }
  assert.equal(r.last(a, "err").code, "slow");
});

test("names are unique among people online, reserved names are protected, ids can't be spoofed", async () => {
  const r = room();
  const a = await r.join("Nova");
  const c2 = { got: [], gone: false, info: null, send(o) { this.got.push(o); } };
  r.conns.push(c2);
  await r.core.hello(c2, { secret: "another-secret-123456", name: "nova" });
  assert.equal(c2.info.name, "nova 2");
  const bot = await r.join("HALO Bot");
  assert.equal(bot.info.name, "HALO Bot_");
  const short = { got: [], gone: false, info: null, send(o) { this.got.push(o); } };
  await r.core.hello(short, { secret: "short", name: "x" });
  assert.equal(short.got[0].code, "bad-secret");
});

test("profile changes validate colour, avatar and name, and update presence", async () => {
  const r = room();
  const a = await r.join("Nova"), b = await r.join("Dreamer");
  await r.core.handle(a, { t: "profile", name: "Nova X", color: "#ff7ab8", avatar: "nova", status: "Playing HALO" });
  assert.equal(a.info.name, "Nova X");
  const p = r.last(b, "presence").members.find((m) => m.name === "Nova X");
  assert.equal(p.color, "#ff7ab8"); assert.equal(p.status, "Playing HALO");
  await r.core.handle(a, { t: "profile", color: "red", avatar: "../../etc/passwd" });
  assert.equal(a.info.color, "#ff7ab8"); assert.equal(a.info.avatar, "nova");
});

test("history pages older messages and unread counts use the last seen id", async () => {
  const r = room();
  const a = await r.join("Nova");
  for (let i = 0; i < 12; i++) { r.tick(2500); await r.core.handle(a, { t: "msg", ch: "chat", text: "m" + i }); }
  const all = await r.core.store.page("chat", null, 100);
  assert.equal(all.length, 12);
  await r.core.handle(a, { t: "history", ch: "chat", before: all[5].id });
  assert.deepEqual(r.last(a, "history").msgs.map((m) => m.text), ["m0", "m1", "m2", "m3", "m4"]);
  const b = await r.join("Dreamer", { seen: { chat: all[8].id } });
  assert.equal(r.last(b, "ready").chans.chat.unread, 3);
});

test("a store keeps only the newest KEEP messages per channel", async () => {
  const s = new MemoryStore();
  for (let i = 0; i < 320; i++) await s.add({ id: String(i).padStart(5, "0"), ch: "chat", text: "x" });
  const p = await s.page("chat", null, 1000);
  assert.equal(p.length, 300);
  assert.equal(p[0].id, "00020");
});
