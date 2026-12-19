import test from "node:test";
import assert from "node:assert/strict";
import { ChatCore, MemoryStore, dmId, isDmId, isPrivId, cleanChanName, cleanFileName, sniffImage, cleanBio, MAX_PRIV } from "../public/js/chat-core.js";

// A MemoryStore that also keeps uploaded-file records, like the Durable Object does.
class FileStore extends MemoryStore {
  constructor() { super(); this.f = {}; }
  async fileMeta(id) { return this.f[id] || null; }
  async markFile(id, conv) { this.f[id].used = conv; }
  async dropFile(id) { delete this.f[id]; }
}
function room(extra = {}) {
  let t = 1_700_000_000_000;
  const conns = [];
  const store = new FileStore();
  const core = new ChatCore({ store, ownerKey: "owner-key-owner-key-1", now: () => t, peers: () => conns, uploadMax: 4096, ...extra });
  const join = async (name, more = {}) => {
    const c = { got: [], gone: false, info: null, send(o) { this.got.push(o); } };
    conns.push(c);
    await core.hello(c, { secret: (name + "-secret-0123456789").padEnd(24, "x"), name, ...more });
    return c;
  };
  const last = (c, type) => [...c.got].reverse().find((o) => o.t === type);
  const all = (c, type) => c.got.filter((o) => o.t === type);
  return { core, store, join, last, all, conns, tick: (ms) => (t += ms) };
}
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

test("id helpers: DM ids are symmetric and only well-formed ids are accepted", () => {
  const a = "a".repeat(16), b = "b".repeat(16);
  assert.equal(dmId(a, b), dmId(b, a));
  assert.ok(isDmId(dmId(a, b)) && !isDmId("dm_x_y") && !isDmId("general"));
  assert.ok(isPrivId("pc_abcde12345") && !isPrivId("pc_ABCDE12345") && !isPrivId("pc_short"));
});

test("sanitisers: channel names, file names, bio, image sniffing", () => {
  assert.equal(cleanChanName("  My Cool Room!! "), "my-cool-room");
  assert.equal(cleanChanName("x".repeat(40)).length, 24);
  assert.equal(cleanFileName("../../etc/pass\u202ewd.txt"), "_.._etc_passwd.txt");   // no slashes survive
  assert.equal(cleanFileName('a"b<c>.png'), "a_b_c_.png");
  assert.equal(cleanFileName("   "), "file");
  assert.ok(cleanFileName("n".repeat(200) + ".pdf").endsWith(".pdf") && cleanFileName("n".repeat(200) + ".pdf").length <= 80);
  assert.equal(cleanBio("hi\n\nthere " + "z".repeat(400)).length, 300);
  assert.equal(sniffImage(PNG), "image/png");
  assert.equal(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
  assert.equal(sniffImage(new TextEncoder().encode("<svg onload=alert(1)>")), "");
  assert.equal(sniffImage(new TextEncoder().encode("GIF89a....")), "image/gif");
});

test("a DM opens for both people, is private to them and survives a reconnect", async () => {
  const r = room();
  const a = await r.join("Nova"), b = await r.join("Dreamer"), c = await r.join("Legend");
  const bPid = r.last(b, "ready").you.pid, aPid = r.last(a, "ready").you.pid;
  await r.core.handle(a, { t: "dm", pid: bPid });
  const opened = r.last(a, "conv");
  assert.equal(opened.open, true);
  assert.deepEqual(opened.conv.members.map((m) => m.pid).sort(), [aPid, bPid].sort());
  assert.equal(r.last(b, "conv").conv.id, opened.conv.id);       // the other person is told, without being pulled in
  assert.ok(!r.last(b, "conv").open);
  assert.equal(r.last(c, "conv"), undefined);                      // a third person hears nothing
  await r.core.handle(a, { t: "msg", ch: opened.conv.id, text: "psst" });
  assert.equal(r.last(b, "msg").m.text, "psst");
  assert.equal(r.last(c, "msg")?.m.text === "psst", false);
  // the outsider can neither read nor write it
  await r.core.handle(c, { t: "history", ch: opened.conv.id });
  assert.equal(r.last(c, "history"), undefined);
  await r.core.handle(c, { t: "msg", ch: opened.conv.id, text: "intruder" });
  assert.equal(r.last(c, "err").code, "no-channel");
  assert.equal((await r.store.page(opened.conv.id, null)).length, 1);
  // reconnect: the DM and its history come back in ready, with an unread count for the other person
  const b2 = await r.join("Dreamer");
  const ready = r.last(b2, "ready");
  assert.equal(ready.convs.length, 1);
  assert.equal(ready.convs[0].msgs[0].text, "psst");
  assert.equal(ready.convs[0].unread, 1);
  assert.equal(ready.convs[0].mention, true);
});

test("DM edge cases: not yourself, not someone unknown, not a malformed id", async () => {
  const r = room();
  const a = await r.join("Nova");
  const me = r.last(a, "ready").you.pid;
  for (const pid of [me, "f".repeat(16), "nope", undefined]) { await r.core.handle(a, { t: "dm", pid }); assert.equal(r.last(a, "err").code, "no-user"); }
  assert.equal(r.last(a, "conv"), undefined);
});

test("the site owner cannot read, delete from or pin in someone else's DM", async () => {
  const r = room();
  const owner = await r.join("Boss", { key: "owner-key-owner-key-1" }), a = await r.join("Nova"), b = await r.join("Dreamer");
  const bPid = r.last(b, "ready").you.pid;
  await r.core.handle(a, { t: "dm", pid: bPid });
  const id = r.last(a, "conv").conv.id;
  await r.core.handle(a, { t: "msg", ch: id, text: "secret" });
  const mid = r.last(a, "msg").m.id;
  for (const t of ["history", "pins"]) await r.core.handle(owner, { t, ch: id });
  await r.core.handle(owner, { t: "del", ch: id, id: mid });
  await r.core.handle(owner, { t: "pin", ch: id, id: mid });
  assert.equal(r.last(owner, "history"), undefined);
  assert.equal((await r.store.get(id, mid)).text, "secret");
  assert.ok(!(await r.store.get(id, mid)).pin);
  // either member can pin; only the author can delete
  await r.core.handle(b, { t: "pin", ch: id, id: mid });
  assert.equal(r.last(a, "pin").pin, true);
  await r.core.handle(b, { t: "del", ch: id, id: mid });
  assert.ok(await r.store.get(id, mid));
  await r.core.handle(a, { t: "del", ch: id, id: mid });
  assert.equal(await r.store.get(id, mid), null);
});

test("private channels: create, invite, post, only members see it", async () => {
  const r = room();
  const a = await r.join("Nova"), b = await r.join("Dreamer"), c = await r.join("Legend");
  const bPid = r.last(b, "ready").you.pid, cPid = r.last(c, "ready").you.pid;
  await r.core.handle(a, { t: "newpriv", name: "Secret Club!", invite: [bPid, "zz", bPid, "e".repeat(16)] });
  const made = r.last(a, "conv");
  assert.equal(made.conv.name, "secret-club");
  assert.equal(made.conv.kind, "private");
  assert.equal(made.conv.members.length, 2);       // creator + Dreamer; duplicates and strangers dropped
  assert.equal(made.open, true);
  assert.ok(!r.last(b, "conv").open);
  assert.equal(r.last(c, "conv"), undefined);
  const id = made.conv.id;
  await r.core.handle(b, { t: "msg", ch: id, text: "hello club" });
  assert.equal(r.last(a, "msg").m.text, "hello club");
  assert.equal(r.last(c, "msg")?.m.text === "hello club", false);
  await r.core.handle(c, { t: "msg", ch: id, text: "let me in" });
  assert.equal(r.last(c, "err").code, "no-channel");
  // only the creator invites
  await r.core.handle(b, { t: "invite", ch: id, pid: cPid });
  assert.equal(r.last(b, "err").code, "not-owner");
  await r.core.handle(a, { t: "invite", ch: id, pid: cPid });
  assert.equal(r.last(c, "conv").conv.id, id);
  assert.equal(r.last(c, "conv").conv.msgs[0].text, "hello club");   // the new member gets the history
  await r.core.handle(c, { t: "msg", ch: id, text: "thanks" });
  assert.equal(r.last(a, "msg").m.text, "thanks");
  // the creator may delete others' messages, members may not
  const theirs = r.last(a, "msg").m.id;
  await r.core.handle(b, { t: "del", ch: id, id: theirs });
  assert.ok(await r.store.get(id, theirs));
  await r.core.handle(a, { t: "del", ch: id, id: theirs });
  assert.equal(await r.store.get(id, theirs), null);
});

test("private channels: kick, leave, creator cannot leave, delete removes it for everyone", async () => {
  const r = room();
  const a = await r.join("Nova"), b = await r.join("Dreamer"), c = await r.join("Legend");
  const aPid = r.last(a, "ready").you.pid, bPid = r.last(b, "ready").you.pid, cPid = r.last(c, "ready").you.pid;
  await r.core.handle(a, { t: "newpriv", name: "club", invite: [bPid, cPid] });
  const id = r.last(a, "conv").conv.id;
  await r.core.handle(b, { t: "kick", ch: id, pid: cPid });
  assert.equal(r.last(b, "err").code, "not-owner");
  await r.core.handle(a, { t: "kick", ch: id, pid: cPid });
  assert.deepEqual(r.last(c, "convgone"), { t: "convgone", id, why: "removed" });
  await r.core.handle(c, { t: "msg", ch: id, text: "still here?" });
  assert.equal(r.last(c, "err").code, "no-channel");
  assert.equal((await r.core.convsOf(cPid)).includes(id), false);
  await r.core.handle(a, { t: "leave", ch: id });
  assert.equal(r.last(a, "err").code, "owner-stays");
  await r.core.handle(b, { t: "leave", ch: id });
  assert.equal(r.last(b, "convgone").why, "left");
  assert.deepEqual((await r.core.getConv(id)).members, [aPid]);
  await r.core.handle(b, { t: "delpriv", ch: id });
  assert.equal(r.last(b, "err").code, "no-channel");
  await r.core.handle(a, { t: "delpriv", ch: id });
  assert.equal(r.last(a, "convgone").why, "deleted");
  assert.equal(await r.core.getConv(id), null);
  assert.deepEqual(await r.core.convsOf(aPid), []);
});

test("a person can only create a limited number of private channels", async () => {
  const r = room();
  const a = await r.join("Nova");
  for (let i = 0; i < MAX_PRIV; i++) { await r.core.handle(a, { t: "newpriv", name: "room" + i }); r.tick(1000); assert.equal(r.last(a, "conv").conv.name, "room" + i); }
  const n = r.all(a, "conv").length;
  await r.core.handle(a, { t: "newpriv", name: "one-too-many" });
  assert.equal(r.last(a, "err").code, "limit");
  assert.equal(r.all(a, "conv").length, n);
  await r.core.handle(a, { t: "newpriv", name: "!" });
  assert.equal(r.last(a, "err").code, "bad-name");
});

test("typing, reactions and edits in a DM reach only its two members", async () => {
  const r = room();
  const a = await r.join("Nova"), b = await r.join("Dreamer"), c = await r.join("Legend");
  await r.core.handle(a, { t: "dm", pid: r.last(b, "ready").you.pid });
  const id = r.last(a, "conv").conv.id;
  await r.core.handle(a, { t: "msg", ch: id, text: "hi" });
  const mid = r.last(a, "msg").m.id;
  r.tick(3000);
  await r.core.handle(a, { t: "typing", ch: id });
  await r.core.handle(b, { t: "react", ch: id, id: mid, emoji: "🔥" });
  r.tick(3000);
  await r.core.handle(a, { t: "edit", ch: id, id: mid, text: "hi there" });
  assert.ok(r.last(b, "typing") && r.last(b, "react") && r.last(b, "edit").text === "hi there");
  assert.ok(!r.last(c, "typing") && !r.last(c, "react") && !r.last(c, "edit"));
});

test("whois returns a profile card with bio and join date", async () => {
  const r = room();
  const a = await r.join("Nova"), b = await r.join("Dreamer");
  await r.core.handle(a, { t: "profile", name: "Nova", bio: "I like <b>games</b>\nand cats" });
  assert.equal(r.last(a, "you").you.bio, "I like <b>games</b> and cats");
  await r.core.handle(b, { t: "whois", pid: r.last(a, "ready").you.pid });
  const p = r.last(b, "whois").p;
  assert.equal(p.name, "Nova"); assert.equal(p.online, true); assert.equal(p.bio, "I like <b>games</b> and cats");
  assert.ok(p.joined > 0);
  await r.core.handle(b, { t: "whois", pid: "nobody" });
  assert.equal(r.last(b, "err").code, "no-user");
});

test("uploads: prepareUpload checks the sender, size, type, rate and trusts bytes not the file's claimed type", async () => {
  const r = room();
  const a = await r.join("Nova");
  const secret = "Nova-secret-0123456789".padEnd(24, "x");
  const ok = await r.core.prepareUpload(secret, "pic.png", PNG.buffer);
  assert.deepEqual({ ...ok, pid: undefined }, { pid: undefined, name: "pic.png", type: "image/png", size: 12, kind: "" });
  assert.equal((await r.core.prepareUpload(secret, "evil.png", new TextEncoder().encode("<svg onload=alert(1)>").buffer)).type, "application/octet-stream");
  assert.equal((await r.core.prepareUpload(secret, "notes.txt", new TextEncoder().encode("hello").buffer)).type, "application/octet-stream");
  assert.equal((await r.core.prepareUpload(secret, "run.exe", new Uint8Array(5).buffer)).err, "blocked-type");
  assert.equal((await r.core.prepareUpload(secret, "big.bin", new Uint8Array(5000).buffer)).err, "too-big");
  assert.equal((await r.core.prepareUpload(secret, "e.txt", new Uint8Array(0).buffer)).err, "empty");
  assert.equal((await r.core.prepareUpload("short", "a.txt", new Uint8Array(5).buffer)).err, "bad-secret");
  assert.equal((await r.core.prepareUpload("stranger-secret-123456789", "a.txt", new Uint8Array(5).buffer)).err, "no-user");
  const off = new ChatCore({ store: new FileStore(), peers: () => [] });
  assert.equal((await off.prepareUpload(secret, "a.txt", new Uint8Array(5).buffer)).err, "uploads-off");
  for (let i = 0; i < 20; i++) await r.core.prepareUpload(secret, "a.txt", new Uint8Array(5).buffer);
  assert.equal((await r.core.prepareUpload(secret, "a.txt", new Uint8Array(5).buffer)).err, "slow");
  r.tick(61_000);
  assert.ok(!(await r.core.prepareUpload(secret, "a.txt", new Uint8Array(5).buffer, Date.now() + 61_000 * 2)).err);
});

test("a message can carry an uploaded file, once, and only the uploader's", async () => {
  const r = room();
  const a = await r.join("Nova"), b = await r.join("Dreamer");
  const aPid = r.last(a, "ready").you.pid;
  const rec = (id, pid, o = {}) => (r.store.f[id] = { id, pid, name: "cat.png", type: "image/png", size: 99, ts: 1, used: "", ...o });
  const id1 = "1".repeat(32), id2 = "2".repeat(32);
  rec(id1, aPid); rec(id2, "someone-else");
  await r.core.handle(a, { t: "msg", ch: "general", text: "", file: id1 });
  const m = r.last(b, "msg").m;
  assert.deepEqual(m.file, { id: id1, name: "cat.png", size: 99, type: "image/png", img: true });
  assert.equal(m.text, "");
  assert.equal(r.store.f[id1].used, "general");
  r.tick(1000);
  await r.core.handle(a, { t: "msg", ch: "chat", text: "again", file: id1 });      // already used
  assert.equal(r.last(a, "err").code, "bad-file");
  r.tick(1000);
  await r.core.handle(a, { t: "msg", ch: "chat", text: "stolen", file: id2 });     // not mine
  assert.equal(r.last(a, "err").code, "bad-file");
  r.tick(1000);
  await r.core.handle(a, { t: "msg", ch: "chat", text: "x", file: "../../etc" });   // not an id
  assert.equal(r.last(a, "err").code, "bad-file");
  // deleting the message deletes the file
  await r.core.handle(a, { t: "del", ch: "general", id: m.id });
  assert.equal(r.store.f[id1], undefined);
});

test("files in a DM are announced only to the DM", async () => {
  const r = room();
  const a = await r.join("Nova"), b = await r.join("Dreamer"), c = await r.join("Legend");
  await r.core.handle(a, { t: "dm", pid: r.last(b, "ready").you.pid });
  const id = r.last(a, "conv").conv.id, aPid = r.last(a, "ready").you.pid;
  r.store.f["3".repeat(32)] = { id: "3".repeat(32), pid: aPid, name: "a.pdf", type: "application/octet-stream", size: 10, ts: 1, used: "" };
  await r.core.handle(a, { t: "msg", ch: id, text: "here", file: "3".repeat(32) });
  assert.equal(r.last(b, "msg").m.file.name, "a.pdf");
  assert.equal(r.last(b, "msg").m.file.img, false);
  assert.equal(r.last(c, "msg")?.m.file, undefined);
});

test("profile pictures: only your own upload, made for that purpose, and the old one is removed", async () => {
  const r = room();
  const a = await r.join("Nova"), b = await r.join("Mia");
  const secretA = ("Nova-secret-0123456789").padEnd(24, "x");
  // upload checks for a profile picture
  assert.equal((await r.core.prepareUpload(secretA, "a.png", PNG.buffer, undefined, "avatar")).kind, "avatar");
  assert.equal((await r.core.prepareUpload(secretA, "a.txt", new TextEncoder().encode("hello").buffer, undefined, "avatar")).err, "not-image");
  assert.equal((await r.core.prepareUpload(secretA, "a.png", PNG.buffer, undefined, "wallpaper")).err, "bad-kind");
  const rec = (id, pid, kind, extra = {}) => (r.store.f[id] = { id, pid, name: "x.png", type: "image/png", size: 12, ts: 1, used: "", kind, ...extra });
  const pidA = a.info.pid, pidB = b.info.pid;
  const id1 = "1".repeat(32), id2 = "2".repeat(32), id3 = "3".repeat(32), idB = "b".repeat(32);
  rec(id1, pidA, "avatar"); rec(id2, pidA, "avatar"); rec(id3, pidA, "banner"); rec(idB, pidB, "avatar");
  // somebody else's picture, or a banner used as an avatar, is refused
  await r.core.handle(a, { t: "profile", avatar: "img:" + idB });
  assert.equal(r.last(a, "you").you.avatar, "");
  await r.core.handle(a, { t: "profile", avatar: "img:" + id3 });
  assert.equal(r.last(a, "you").you.avatar, "");
  // a made-up reference is refused too
  await r.core.handle(a, { t: "profile", avatar: "img:" + "9".repeat(32) });
  assert.equal(r.last(a, "you").you.avatar, "");
  // own avatar works and is kept for good
  await r.core.handle(a, { t: "profile", avatar: "img:" + id1, banner: "img:" + id3 });
  const you = r.last(a, "you").you;
  assert.equal(you.avatar, "img:" + id1); assert.equal(you.banner, "img:" + id3);
  assert.equal(r.store.f[id1].used, "profile");
  // replacing it deletes the old file; switching to a preset deletes it as well
  await r.core.handle(a, { t: "profile", avatar: "img:" + id2 });
  assert.ok(!r.store.f[id1] && r.store.f[id2]);
  await r.core.handle(a, { t: "profile", avatar: "nova", banner: "" });
  assert.equal(r.last(a, "you").you.avatar, "nova"); assert.ok(!r.store.f[id2] && !r.store.f[id3]);
  // a profile picture can never be attached to a chat message
  rec(id1, pidA, "avatar");
  await r.core.handle(a, { t: "msg", ch: "general", text: "hi", file: id1 });
  assert.equal(r.last(a, "err").code, "bad-file");
  // whois shows the picture to other people
  await r.core.handle(a, { t: "profile", avatar: "img:" + id1 });
  await r.core.handle(b, { t: "whois", pid: pidA });
  assert.equal(r.last(b, "whois").p.avatar, "img:" + id1);
});

test("profile pictures: the local room (no file store) accepts only small image data URLs", async () => {
  const store = new MemoryStore(); const me = { got: [], gone: false, info: null, send(o) { this.got.push(o); } };
  const core = new ChatCore({ store, peers: () => [me] });
  await core.hello(me, { secret: "local-secret-0123456789", name: "Solo" });
  const ok = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
  await core.handle(me, { t: "profile", avatar: ok });
  assert.equal(me.got.filter((o) => o.t === "you").pop().you.avatar, ok);
  await core.handle(me, { t: "profile", avatar: "data:text/html;base64,PHNjcmlwdD4=" });
  assert.equal(me.got.filter((o) => o.t === "you").pop().you.avatar, ok);
  await core.handle(me, { t: "profile", avatar: "javascript:alert(1)" });
  assert.equal(me.got.filter((o) => o.t === "you").pop().you.avatar, ok);
});
