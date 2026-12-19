// HALO Chat core. Pure logic with no DOM and no Cloudflare APIs, so the very same code runs in
//   - src/chat-room.js   (Durable Object: live chat for everyone on the site), and
//   - public/js/chat.js  (in-browser local room, used when the live room is unreachable or in ?demo=1).
// Everything the server accepts from a client is validated here; the browser never decides who is an owner,
// what a badge is, or what a message looks like.

export const MAX_TEXT = 1000;
export const MAX_BIO = 300;
export const PROFILE_KINDS = ["avatar", "banner"];   // what a profile picture upload may be for
export const PROFILE_IMG_MAX = 1.5 * 1024 * 1024;     // a profile picture or banner is capped at 1.5 MB
export const isImgRef = (v) => typeof v === "string" && /^img:[0-9a-f]{32}$/.test(v);
export const imgRefId = (v) => String(v).slice(4);
// Local room only (no server to keep files): a small picture can ride along as a data URL.
export const isLocalImg = (v) => typeof v === "string" && v.length <= 90000 && /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+\/=]+$/.test(v);
export const BANNERS = ["", "linear-gradient(135deg,#5865f2,#8b5cf6)", "linear-gradient(135deg,#f093fb,#f5576c)", "linear-gradient(135deg,#4facfe,#00f2fe)", "linear-gradient(135deg,#43e97b,#38f9d7)", "linear-gradient(135deg,#fa709a,#fee140)", "linear-gradient(135deg,#0f2027,#2c5364)", "linear-gradient(135deg,#ff9a56,#ff3d6e)", "linear-gradient(135deg,#232526,#6b6f7a)", "linear-gradient(135deg,#c471f5,#fa71cd)", "linear-gradient(135deg,#1e3c72,#2a5298 50%,#7e57c2)"];
export const cleanPronouns = (s) => String(s || "").replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 20);
export const MAX_PRIV = 5;            // private channels one person may create
export const MAX_PRIV_MEMBERS = 25;   // people in one private channel
export const MAX_CONVS = 100;         // DMs + private channels one person can have
export const UPLOAD_PER_MIN = 8;      // uploads one person may start per minute
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
// Files that run code when opened. Chat will not carry them (the download link is a plain attachment either way).
export const BLOCKED_EXT = /\.(exe|bat|cmd|com|scr|msi|msp|dll|js|mjs|vbs|vbe|wsf|ps1|jar|apk|lnk|hta|reg|sh|appimage|dmg|pkg)$/i;
export const isDmId = (id) => typeof id === "string" && /^dm_[0-9a-f]{16}_[0-9a-f]{16}$/.test(id);
export const isPrivId = (id) => typeof id === "string" && /^pc_[a-z0-9]{10}$/.test(id);
export const isFileId = (id) => typeof id === "string" && /^[0-9a-f]{32}$/.test(id);
export const dmId = (a, b) => "dm_" + [a, b].sort().join("_");
export function randomId(len, alphabet = "abcdefghijklmnopqrstuvwxyz0123456789") {
  const a = new Uint8Array(len); crypto.getRandomValues(a);
  return [...a].map((x) => alphabet[x % alphabet.length]).join("");
}
export const randomHex = (bytes) => { const a = new Uint8Array(bytes); crypto.getRandomValues(a); return [...a].map((x) => x.toString(16).padStart(2, "0")).join(""); };
export const KEEP = 300;     // messages kept per channel
export const SYNC = 25;      // messages sent per channel when a client connects
export const PAGE = 40;      // messages per "load older" page

export const CHANNELS = [
  { cat: "Information", items: [
    { id: "announcements", icon: "megaphone", ro: true, topic: "Official news from the HALO team" },
    { id: "rules", icon: "book", ro: true, topic: "Be kind. Keep it clean." },
    { id: "updates", icon: "scroll", ro: true, topic: "What's new in HALO" },
  ] },
  { cat: "Text channels", items: [
    { id: "general", icon: "megaphone", topic: "Talk about anything here!" },
    { id: "chat", icon: "hash", topic: "Off-topic and casual chat" },
    { id: "memes", icon: "mask", topic: "Memes, jokes and fun stuff" },
    { id: "media", icon: "mask", topic: "Share links, clips and art" },
    { id: "support", icon: "mask", topic: "Need a hand? Ask here" },
  ] },
];
export const VOICE = ["General", "Gaming", "Chill Room", "Music"];
export const CHANNEL_IDS = CHANNELS.flatMap((c) => c.items.map((i) => i.id));
export const chanOf = (id) => CHANNELS.flatMap((c) => c.items).find((i) => i.id === id) || null;

export const COLORS = ["#3ec6ff", "#7aa2ff", "#a58bff", "#ff7ab8", "#ff9f5a", "#ffd25a", "#5be39a", "#4fe3d6"];
export const AVATARS = ["", "halo", "nova", "dreamer", "gamingpro", "legend", "user123"];
export const BADGES = ["", "crown", "verified", "bot"];
export const QUICK_REACTIONS = ["💙", "😂", "🔥", "👍", "😍", "😮", "🎉", "👀"];

// Image hosts whose links show as pictures in chat live in allowlists.js (shared with the Worker's image proxy,
// so what the page shows and what the proxy will fetch can never drift apart).
export { MEDIA_HOSTS, safeMediaUrl, mediaUrl } from "./allowlists.js";

const RESERVED = new Set(["halo", "halo bot", "admin", "administrator", "moderator", "system", "everyone", "here"]);

/* ---------- sanitising ---------- */
export function cleanName(s) {
  return String(s ?? "").normalize("NFKC")
    .replace(/[\p{C}\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069]/gu, "")
    .replace(/\s+/g, " ").trim().slice(0, 20);
}
export function cleanStatus(s) { return cleanName(s).slice(0, 24); }
export function cleanText(s) {
  return String(s ?? "").replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, MAX_TEXT);
}
export function validEmoji(e) {
  return typeof e === "string" && e.length > 0 && e.length <= 16 && /\p{Extended_Pictographic}/u.test(e) && !/[\p{L}\p{N}\s]/u.test(e);
}
export function isOnlyEmoji(s) {
  const t = String(s).trim();
  if (!t || t.length > 24) return false;
  return /^(?:\p{Extended_Pictographic}[\u{fe0f}\u{200d}\u{1f3fb}-\u{1f3ff}]*)+$/u.test(t);
}
export function cleanBio(s) { return cleanText(s).replace(/\n+/g, " ").slice(0, MAX_BIO); }
// Private channel names: lower-case letters, digits and dashes, like a Discord channel.
export function cleanChanName(s) {
  return String(s ?? "").normalize("NFKC").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 24).replace(/-+$/g, "");
}
// File names are shown and used in download links: no paths, quotes, control or bidi characters.
export function cleanFileName(s) {
  let n = String(s ?? "").normalize("NFKC")
    .replace(/[\p{C}\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069]/gu, "")
    .replace(/[\\/:*?"<>|]+/g, "_").replace(/\s+/g, " ").trim().replace(/^\.+/, "");
  if (n.length > 80) { const dot = n.lastIndexOf("."); const ext = dot > 0 && n.length - dot <= 10 ? n.slice(dot) : ""; n = n.slice(0, 80 - ext.length) + ext; }
  return n || "file";
}
// The browser's idea of a file's type is never trusted: pictures are recognised by their first bytes.
export function sniffImage(u8) {
  const at = (i, ...b) => b.every((x, k) => u8[i + k] === x);
  if (u8.length >= 8 && at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (u8.length >= 3 && at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (u8.length >= 6 && at(0, 0x47, 0x49, 0x46, 0x38) && (u8[4] === 0x37 || u8[4] === 0x39) && u8[5] === 0x61) return "image/gif";
  if (u8.length >= 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "image/webp";
  return "";
}
export const mentions = (text, name) => !!name && new RegExp("(^|[^\\w])@" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\w])", "i").test(text);

export async function publicId(secret) {
  const bytes = new TextEncoder().encode("halo-chat:" + secret);
  const h = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(h)].slice(0, 8).map((x) => x.toString(16).padStart(2, "0")).join("");
}
function sameSecret(a, b) {
  a = String(a); b = String(b);
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}
const pub = (i) => ({ pid: i.pid, name: i.name, color: i.color, avatar: i.avatar, status: i.status || "", badge: i.badge || "" });

/* ---------- in-memory store (also the local-room store) ---------- */
export class MemoryStore {
  constructor(snap = {}) { this.m = snap.m || {}; this.u = snap.u || {}; this.k = snap.k || {}; this.onChange = null; }
  snapshot() { return { m: this.m, u: this.u, k: this.k }; }
  _c() { try { this.onChange?.(); } catch {} }
  _ch(ch) { return (this.m[ch] ||= []); }
  async add(m) { const a = this._ch(m.ch); a.push(m); if (a.length > KEEP) a.splice(0, a.length - KEEP); this._c(); }
  async get(ch, id) { return this._ch(ch).find((x) => x.id === id) || null; }
  async save() { this._c(); }
  async del(ch, id) { const a = this._ch(ch); const i = a.findIndex((x) => x.id === id); if (i >= 0) a.splice(i, 1); this._c(); }
  async page(ch, before, limit = PAGE) {
    const a = this._ch(ch); let end = a.length;
    if (before) { end = a.findIndex((x) => x.id >= before); if (end < 0) end = a.length; }
    return a.slice(Math.max(0, end - limit), end);
  }
  async clear(ch) { this.m[ch] = []; this._c(); }
  async pins(ch) { return this._ch(ch).filter((x) => x.pin); }
  async user(pid) { return this.u[pid] || null; }
  async saveUser(u) { this.u[u.pid] = u; this._c(); }
  async users(limit = 40) { return Object.values(this.u).sort((a, b) => b.seen - a.seen).slice(0, limit); }
  async meta(k) { return this.k[k]; }
  async setMeta(k, v) { this.k[k] = v; this._c(); }
}

/* ---------- the room ---------- */
export class ChatCore {
  // peers(): the host returns the live connections. Each connection is { send(obj), info, gone?, save?() }.
  constructor({ store, ownerKey = "", now = () => Date.now(), peers = () => [], ownerBadge = true, uploadMax = 0 }) {
    this.uploadMax = uploadMax; this.upAt = new Map();
    this.ownerBadge = ownerBadge; this.store = store; this.ownerKey = String(ownerKey || ""); this.now = now; this.peers = peers; this.seq = 0;
    this.limits = new WeakMap();
  }
  online() { return this.peers().filter((c) => c.info?.pid && !c.gone); }
  broadcast(obj, only) { for (const c of this.online()) if (!only || only(c)) c.send(obj); }
  nextId() { return String(this.now()).padStart(13, "0") + (this.seq++ % 1296).toString(36).padStart(2, "0"); }

  badgeOf(u) { return u.owner && this.ownerBadge ? "crown" : u.badge || ""; }

  uniqueName(name, pid) {
    const taken = new Set(this.online().filter((c) => c.info.pid !== pid).map((c) => c.info.name.toLowerCase()));
    let n = name, i = 1;
    while (taken.has(n.toLowerCase())) n = name.slice(0, 17) + " " + ++i;
    return n;
  }

  /* ---- conversations: the fixed channels, plus DMs and private channels that only their members can reach ---- */
  async convsOf(pid) { return (await this.store.meta("ucv:" + pid)) || []; }
  async addConv(pid, id) { const l = await this.convsOf(pid); if (!l.includes(id)) { l.push(id); await this.store.setMeta("ucv:" + pid, l); } }
  async dropConv(pid, id) { const l = await this.convsOf(pid); if (l.includes(id)) await this.store.setMeta("ucv:" + pid, l.filter((x) => x !== id)); }
  async getConv(id) {
    const s = chanOf(id); if (s) return { id, kind: "channel", ro: !!s.ro, members: null, owner: null };
    if (!isDmId(id) && !isPrivId(id)) return null;
    return (await this.store.meta("conv:" + id)) || null;
  }
  // The one gate every read, write and broadcast goes through: null unless this connection may use the conversation.
  async access(conn, id) {
    const c = await this.getConv(id);
    if (!c || (c.members && !c.members.includes(conn.info.pid))) return null;
    return c;
  }
  scope(c) { return c.members ? (x) => c.members.includes(x.info.pid) : undefined; }
  sendTo(pid, obj) { for (const c of this.online()) if (c.info.pid === pid) c.send(obj); }
  async convView(c) {
    const members = [];
    for (const pid of c.members) { const u = await this.store.user(pid); if (u) members.push(pub({ ...u, badge: this.badgeOf(u) })); }
    return { id: c.id, kind: c.kind, name: c.name || "", owner: c.owner || null, members };
  }
  async convFull(c) { return { ...(await this.convView(c)), msgs: await this.store.page(c.id, null, SYNC) }; }
  async refreshConv(c) { const v = await this.convView(c); for (const pid of c.members) this.sendTo(pid, { t: "conv", conv: v }); }

  async seedIfEmpty() {
    if (await this.store.meta("seeded")) return;
    await this.store.setMeta("seeded", 1);
    const bot = { pid: "halo-bot", name: "HALO Bot", color: "#3ec6ff", avatar: "halo", badge: "bot" };
    const t = this.now();
    const put = async (ch, off, text, embed) => this.store.add({ id: this.nextId(), ch, ts: t + off, ...bot, text, reply: null, embed: embed || null, re: {} });
    await put("announcements", 0, "", {
      title: "HALO Update", head: "HALO Chat is now live!", art: "update",
      items: ["A brand-new chat UI", "Channels, reactions and replies", "Live member list"],
      link: { label: "View details", ch: "updates" },
    });
    await put("rules", 0, "**Welcome to HALO Chat.** A few simple rules:\n1. Be kind and respectful to everyone.\n2. No spam, no flooding, no advertising.\n3. Keep it clean: no hate, harassment or adult content.\n4. Never share personal information about yourself or others.");
    await put("updates", 0, "**HALO Chat 1.0**\n• Discord-style channels, replies and reactions\n• Live members list with online status\n• Works on phones and desktop");
    await put("general", 1, "Welcome to HALO Chat! 👑\nPick a name, say hi, and make yourself at home.");
  }

  async members() {
    const on = new Map();
    for (const c of this.online()) on.set(c.info.pid, { ...pub(c.info), online: true });
    const off = (await this.store.users(40)).filter((u) => !on.has(u.pid)).map((u) => ({ pid: u.pid, name: u.name, color: u.color, avatar: u.avatar, status: "", badge: this.badgeOf(u), online: false }));
    return [...on.values(), ...off];
  }
  voiceDrop(pid) { for (const set of (this.voice || new Map()).values()) set.delete(pid); }
  voiceState() { const rooms = {}; for (const [r, set] of (this.voice || new Map())) if (set.size) rooms[r] = [...set]; this.broadcast({ t: "voice", rooms }); }
  async presence() { this.broadcast({ t: "presence", members: await this.members() }); }

  async hello(conn, d) {
    const secret = String(d?.secret || "");
    if (secret.length < 16 || secret.length > 80) { conn.send({ t: "err", code: "bad-secret" }); return; }
    const pid = await publicId(secret);
    const u = (await this.store.user(pid)) || { pid, name: "", color: COLORS[0], avatar: "", status: "", badge: "", owner: false, seen: 0, joined: 0, bio: "" };
    if (!u.joined) u.joined = this.now();
    let name = cleanName(d.name) || u.name;
    if (name.length < 2) name = "Guest" + pid.slice(0, 4);
    const owner = !!this.ownerKey && typeof d.key === "string" && sameSecret(d.key, this.ownerKey);
    if (RESERVED.has(name.toLowerCase()) && !owner) name = name + "_";
    name = this.uniqueName(name, pid);
    if (owner) u.owner = true;
    Object.assign(u, {
      name, seen: this.now(),
      color: COLORS.includes(d.color) ? d.color : (u.color || COLORS[0]),
      avatar: isImgRef(u.avatar) || isLocalImg(u.avatar) ? u.avatar : AVATARS.includes(d.avatar) ? d.avatar : (u.avatar || ""),
      status: "status" in d ? cleanStatus(d.status) : (u.status || ""),
    });
    await this.store.saveUser(u);
    conn.info = { ...pub(u), badge: this.badgeOf(u), owner };
    conn.save?.();
    await this.seedIfEmpty();
    const seen = d.seen && typeof d.seen === "object" ? d.seen : {};
    const chans = {};
    for (const id of CHANNEL_IDS) {
      const msgs = await this.store.page(id, null, SYNC);
      const after = msgs.filter((m) => m.id > String(seen[id] || ""));
      chans[id] = { msgs, unread: seen[id] ? after.filter((m) => m.pid !== pid).length : 0, mention: after.some((m) => m.pid !== pid && mentions(m.text || "", name)) };
    }
    const convs = [];
    for (const id of await this.convsOf(pid)) {
      const c = await this.getConv(id); if (!c || !c.members?.includes(pid)) continue;
      const msgs = await this.store.page(id, null, SYNC);
      const after = msgs.filter((m) => m.pid !== pid && m.id > String(seen[id] || ""));
      convs.push({ ...(await this.convView(c)), msgs, unread: after.length, mention: after.length > 0 && c.kind === "dm" || after.some((m) => mentions(m.text || "", name)) });
    }
    conn.send({ t: "ready", you: { ...pub(conn.info), owner, bio: u.bio || "", banner: u.banner || "", pronouns: u.pronouns || "", joined: u.joined || 0 }, members: await this.members(), chans, convs, upMax: this.uploadMax });
    await this.presence();
  }


  // Profile pictures and banners. The client uploads the picture first (kind=avatar|banner) and then names it here as "img:<id>".
  // The server only accepts a picture this same person uploaded for this same purpose, and removes the one it replaces.
  async setProfileImage(u, field, v) {
    const kind = field, old = u[field] || "";
    if (v === old) return;
    let next = null;
    if (v === "" || (field === "avatar" ? AVATARS.includes(v) : BANNERS.includes(v))) next = v;
    else if (isImgRef(v) && this.store.fileMeta) {
      const f = await this.store.fileMeta(imgRefId(v));
      if (f && f.pid === u.pid && f.kind === kind && IMAGE_TYPES.includes(f.type)) { await this.store.markFile(f.id, "profile"); next = v; }
    } else if (isLocalImg(v) && !this.store.fileMeta) next = v;
    if (next === null) return;
    u[field] = next;
    if (isImgRef(old) && old !== next && this.store.dropFile) { try { await this.store.dropFile(imgRefId(old)); } catch {} }
  }

  rateOk(conn, text) {
    const now = this.now();
    const s = this.limits.get(conn) || { at: [], last: "", lastAt: 0 };
    s.at = s.at.filter((x) => now - x < 10_000);
    if (s.at.length >= 6 || (s.at.length && now - s.at[s.at.length - 1] < 350)) { this.limits.set(conn, s); return "slow"; }
    if (s.last === text && now - s.lastAt < 30_000) return "dup";
    s.at.push(now); s.last = text; s.lastAt = now; this.limits.set(conn, s);
    return "";
  }

  async handle(conn, d) {
    if (!conn.info?.pid || !d || typeof d !== "object") return;
    const me = conn.info;
    switch (d.t) {
      case "msg": return this.onMsg(conn, d);
      case "react": {
        const { m, conv } = await this.msgOf(conn, d); if (!m || !validEmoji(d.emoji)) return;
        const list = m.re[d.emoji] || [];
        const i = list.indexOf(me.pid);
        if (i >= 0) list.splice(i, 1);
        else { if (!(d.emoji in m.re) && Object.keys(m.re).length >= 12) return; list.push(me.pid); }
        if (list.length) m.re[d.emoji] = list; else delete m.re[d.emoji];
        await this.store.save(m);
        return this.broadcast({ t: "react", ch: m.ch, id: m.id, re: m.re }, this.scope(conv));
      }
      case "del": {
        const { m, conv } = await this.msgOf(conn, d); if (!m || !(m.pid === me.pid || this.canModerate(conv, me))) return;
        await this.store.del(m.ch, m.id);
        if (m.file) await this.store.dropFile?.(m.file.id);
        return this.broadcast({ t: "del", ch: m.ch, id: m.id }, this.scope(conv));
      }
      case "edit": {
        // Only the author can edit, only their own text messages (never bot embeds), and the server re-validates the text.
        const { m, conv } = await this.msgOf(conn, d); if (!m || m.pid !== me.pid || m.embed) return;
        if (conv.ro && !me.owner) return;
        const text = cleanText(d.text);
        if (!text || text === m.text) return;
        const bad = this.rateOk(conn, "edit:" + m.id + text);
        if (bad) return conn.send({ t: "err", code: bad });
        m.text = text; m.edited = this.now(); m.sticker = !!m.sticker && isOnlyEmoji(text);
        await this.store.save(m);
        return this.broadcast({ t: "edit", ch: m.ch, id: m.id, text: m.text, edited: m.edited, sticker: m.sticker }, this.scope(conv));
      }
      case "pin": {
        const { m, conv } = await this.msgOf(conn, d); if (!m || !(conv.kind === "dm" || this.canModerate(conv, me))) return;
        m.pin = !m.pin; await this.store.save(m);
        return this.broadcast({ t: "pin", ch: m.ch, id: m.id, pin: !!m.pin }, this.scope(conv));
      }
      case "pins": {
        const conv = await this.access(conn, d.ch); if (!conv) return;
        return conn.send({ t: "pins", ch: conv.id, msgs: await this.store.pins(conv.id) });
      }
      case "history": {
        const conv = await this.access(conn, d.ch); if (!conv) return;
        const msgs = await this.store.page(conv.id, typeof d.before === "string" ? d.before : null, PAGE);
        return conn.send({ t: "history", ch: conv.id, msgs, more: msgs.length >= PAGE });
      }
      case "typing": {
        const conv = await this.access(conn, d.ch); if (!conv) return;
        const now = this.now();
        if (now - (conn.typedAt || 0) < 2000) return;
        conn.typedAt = now;
        const only = this.scope(conv);
        return this.broadcast({ t: "typing", ch: conv.id, pid: me.pid, name: me.name }, (c) => c !== conn && (!only || only(c)));
      }
      case "profile": {
        const u = await this.store.user(me.pid); if (!u) return;
        const name = cleanName(d.name);
        if (name.length >= 2 && name !== me.name && !(RESERVED.has(name.toLowerCase()) && !me.owner)) u.name = this.uniqueName(name, me.pid);
        if (COLORS.includes(d.color)) u.color = d.color;
        if ("avatar" in d) await this.setProfileImage(u, "avatar", d.avatar);
        if ("status" in d) u.status = cleanStatus(d.status);
        if ("bio" in d) u.bio = cleanBio(d.bio);
        if ("banner" in d) await this.setProfileImage(u, "banner", d.banner);
        if ("pronouns" in d) u.pronouns = cleanPronouns(d.pronouns);
        await this.store.saveUser(u);
        conn.info = { ...conn.info, ...pub({ ...u, badge: this.badgeOf(u) }) };
        conn.save?.();
        conn.send({ t: "you", you: { ...pub(conn.info), owner: me.owner, bio: u.bio || "", banner: u.banner || "", pronouns: u.pronouns || "", joined: u.joined || 0 } });
        return this.presence();
      }
      case "vjoin": {
        const room = VOICE.includes(d.room) ? d.room : null; if (!room) return;
        this.voice = this.voice || new Map();
        for (const [r, set] of this.voice) set.delete(me.pid);
        const set = this.voice.get(room) || new Set(); const others = [...set].filter((x) => x !== me.pid);
        set.add(me.pid); this.voice.set(room, set);
        conn.send({ t: "vpeers", room, peers: others });
        return this.voiceState();
      }
      case "vleave": { this.voiceDrop(me.pid); return this.voiceState(); }
      case "vsig": {
        const to = String(d.to || ""); if (JSON.stringify(d.data || "").length > 12000) return;
        const inRoom = [...(this.voice || new Map()).values()].some((st) => st.has(me.pid) && st.has(to)); if (!inRoom) return;
        for (const c of this.online()) if (c.info.pid === to) c.send({ t: "vsig", from: me.pid, data: d.data });
        return;
      }
      case "whois": {
        const u = await this.store.user(String(d.pid || "")); if (!u) return conn.send({ t: "err", code: "no-user" });
        return conn.send({ t: "whois", p: { ...pub({ ...u, badge: this.badgeOf(u) }), bio: u.bio || "", banner: u.banner || "", pronouns: u.pronouns || "", joined: u.joined || 0, online: this.online().some((o) => o.info.pid === u.pid) } });
      }
      case "dm": return this.onDm(conn, d);
      case "newpriv": return this.onNewPriv(conn, d);
      case "invite": return this.onInvite(conn, d);
      case "kick": return this.onKick(conn, d);
      case "leave": return this.onKick(conn, { ...d, pid: me.pid });
      case "delpriv": return this.onDelPriv(conn, d);
    }
  }

  // Who may delete or pin other people's messages: the site owner in the shared channels, the creator in a private channel, nobody in a DM.
  canModerate(conv, me) { return conv.kind === "channel" ? !!me.owner : conv.kind === "private" && conv.owner === me.pid; }

  async msgOf(conn, d) {
    const conv = await this.access(conn, d.ch);
    if (!conv || typeof d.id !== "string") return {};
    const m = await this.store.get(conv.id, d.id);
    return m ? { m, conv } : {};
  }

  async onMsg(conn, d) {
    const me = conn.info;
    const conv = await this.access(conn, d.ch);
    if (!conv) return conn.send({ t: "err", code: "no-channel" });
    if (conv.ro && !me.owner) return conn.send({ t: "err", code: "readonly" });
    const text = cleanText(d.text);
    if (!text && !d.file) return;
    if (text.startsWith("/") && me.owner && conv.kind === "channel" && !d.file && (await this.command(conn, conv.id, text))) return;
    const bad = this.rateOk(conn, conv.id + (text || String(d.file)));
    if (bad) return conn.send({ t: "err", code: bad });
    let file = null;
    if (d.file) { file = await this.takeFile(conn, d.file, conv.id); if (!file) return conn.send({ t: "err", code: "bad-file" }); }
    let reply = null;
    if (d.reply && typeof d.reply.id === "string") {
      const r = await this.store.get(conv.id, d.reply.id);
      if (r) reply = { id: r.id, name: r.name, text: (r.text || (r.file ? r.file.name : "") || (r.embed ? r.embed.title : "")).slice(0, 100) };
    }
    const m = { id: this.nextId(), ch: conv.id, ts: this.now(), pid: me.pid, name: me.name, color: me.color, avatar: isLocalImg(me.avatar) ? "" : me.avatar, badge: me.badge, text, reply, embed: null, sticker: !!d.sticker && isOnlyEmoji(text), re: {} };
    if (file) m.file = file;
    await this.store.add(m);
    this.broadcast({ t: "msg", m }, this.scope(conv));
  }

  /* ---- files ---- */
  // Called by the host (Durable Object) for POST /api/chat/upload: decides whether these bytes may be stored and what they are.
  async prepareUpload(secret, rawName, bytes, now = this.now(), kind = "") {
    secret = String(secret || "");
    if (!this.uploadMax) return { err: "uploads-off", status: 503 };
    if (secret.length < 16 || secret.length > 80) return { err: "bad-secret", status: 401 };
    const pid = await publicId(secret);
    if (!(await this.store.user(pid))) return { err: "no-user", status: 401 };
    const at = (this.upAt.get(pid) || []).filter((x) => now - x < 60_000);
    if (at.length >= UPLOAD_PER_MIN) { this.upAt.set(pid, at); return { err: "slow", status: 429 }; }
    const size = bytes.byteLength;
    if (!size) return { err: "empty", status: 400 };
    if (size > this.uploadMax) return { err: "too-big", status: 413 };
    const name = cleanFileName(rawName);
    if (BLOCKED_EXT.test(name)) return { err: "blocked-type", status: 415 };
    at.push(now); this.upAt.set(pid, at);
    const type = sniffImage(new Uint8Array(bytes, 0, Math.min(16, size))) || "application/octet-stream";
    if (kind) {   // profile picture / banner: must be a real picture and small
      if (!PROFILE_KINDS.includes(kind)) return { err: "bad-kind", status: 400 };
      if (!IMAGE_TYPES.includes(type)) return { err: "not-image", status: 415 };
      if (size > PROFILE_IMG_MAX) return { err: "too-big", status: 413 };
    }
    return { pid, name, type, size, kind };
  }
  // Attaches an uploaded file to a message: it must exist, belong to the sender and not be used yet.
  async takeFile(conn, id, convId) {
    if (!isFileId(id) || !this.store.fileMeta) return null;
    const f = await this.store.fileMeta(id);
    if (!f || f.pid !== conn.info.pid || f.used || f.kind) return null;
    await this.store.markFile(id, convId);
    return { id, name: f.name, size: f.size, type: f.type, img: IMAGE_TYPES.includes(f.type) };
  }

  /* ---- direct messages and private channels ---- */
  // Creating conversations has its own small allowance, so starting a DM never eats into the message rate limit.
  actOk(pid, now = this.now()) {
    const at = (this.upAt.get("act:" + pid) || []).filter((x) => now - x < 60_000);
    if (at.length >= 10) { this.upAt.set("act:" + pid, at); return false; }
    at.push(now); this.upAt.set("act:" + pid, at); return true;
  }
  async onDm(conn, d) {
    const me = conn.info, pid = String(d.pid || "");
    if (!/^[0-9a-f]{16}$/.test(pid) || pid === me.pid || !(await this.store.user(pid))) return conn.send({ t: "err", code: "no-user" });
    const id = dmId(me.pid, pid);
    let c = await this.getConv(id), fresh = false;
    if (!c) {
      if ((await this.convsOf(me.pid)).length >= MAX_CONVS || (await this.convsOf(pid)).length >= MAX_CONVS) return conn.send({ t: "err", code: "limit" });
      if (!this.actOk(me.pid)) return conn.send({ t: "err", code: "slow" });
      c = { id, kind: "dm", name: "", owner: null, members: [me.pid, pid].sort(), ts: this.now() };
      await this.store.setMeta("conv:" + id, c);
      await this.addConv(me.pid, id); await this.addConv(pid, id);
      fresh = true;
    }
    const full = await this.convFull(c);
    conn.send({ t: "conv", conv: full, open: true });
    if (fresh) this.sendTo(pid, { t: "conv", conv: full });
  }

  async onNewPriv(conn, d) {
    const me = conn.info;
    const name = cleanChanName(d.name);
    if (name.length < 2) return conn.send({ t: "err", code: "bad-name" });
    if (!this.actOk(me.pid)) return conn.send({ t: "err", code: "slow" });
    const mine = await this.convsOf(me.pid);
    if (mine.length >= MAX_CONVS) return conn.send({ t: "err", code: "limit" });
    let owned = 0;
    for (const id of mine) if (isPrivId(id) && (await this.getConv(id))?.owner === me.pid) owned++;
    if (owned >= MAX_PRIV) return conn.send({ t: "err", code: "limit" });
    const members = [me.pid];
    for (const pid of Array.isArray(d.invite) ? d.invite.slice(0, MAX_PRIV_MEMBERS) : []) {
      if (typeof pid === "string" && /^[0-9a-f]{16}$/.test(pid) && !members.includes(pid) && members.length < MAX_PRIV_MEMBERS && (await this.store.user(pid))) members.push(pid);
    }
    const c = { id: "pc_" + randomId(10), kind: "private", name, owner: me.pid, members, ts: this.now() };
    await this.store.setMeta("conv:" + c.id, c);
    for (const pid of members) await this.addConv(pid, c.id);
    const full = await this.convFull(c);
    for (const pid of members) this.sendTo(pid, { t: "conv", conv: full, open: pid === me.pid });
  }

  async ownedPriv(conn, id) {
    const c = isPrivId(id) ? await this.getConv(id) : null;
    if (!c || !c.members.includes(conn.info.pid)) { conn.send({ t: "err", code: "no-channel" }); return null; }
    return c;
  }
  async onInvite(conn, d) {
    const c = await this.ownedPriv(conn, d.ch); if (!c) return;
    if (c.owner !== conn.info.pid) return conn.send({ t: "err", code: "not-owner" });
    const pid = String(d.pid || "");
    if (!/^[0-9a-f]{16}$/.test(pid) || !(await this.store.user(pid))) return conn.send({ t: "err", code: "no-user" });
    if (c.members.includes(pid)) return;
    if (c.members.length >= MAX_PRIV_MEMBERS || (await this.convsOf(pid)).length >= MAX_CONVS) return conn.send({ t: "err", code: "limit" });
    c.members.push(pid); await this.store.setMeta("conv:" + c.id, c); await this.addConv(pid, c.id);
    await this.refreshConv(c);
    this.sendTo(pid, { t: "conv", conv: await this.convFull(c) });
  }
  // Creator removes someone, or a member leaves (leave is kick with your own id). The creator cannot leave: they delete the channel.
  async onKick(conn, d) {
    const c = await this.ownedPriv(conn, d.ch); if (!c) return;
    const pid = String(d.pid || ""), me = conn.info.pid;
    if (pid === c.owner) return conn.send({ t: "err", code: "owner-stays" });
    if (pid !== me && c.owner !== me) return conn.send({ t: "err", code: "not-owner" });
    if (!c.members.includes(pid)) return;
    c.members = c.members.filter((x) => x !== pid);
    await this.store.setMeta("conv:" + c.id, c); await this.dropConv(pid, c.id);
    this.sendTo(pid, { t: "convgone", id: c.id, why: pid === me ? "left" : "removed" });
    await this.refreshConv(c);
  }
  async onDelPriv(conn, d) {
    const c = await this.ownedPriv(conn, d.ch); if (!c) return;
    if (c.owner !== conn.info.pid) return conn.send({ t: "err", code: "not-owner" });
    await this.store.clear(c.id);
    await this.store.setMeta("conv:" + c.id, null);
    for (const pid of c.members) { await this.dropConv(pid, c.id); this.sendTo(pid, { t: "convgone", id: c.id, why: "deleted" }); }
  }

  async command(conn, ch, text) {
    const [cmd, ...rest] = text.slice(1).split(/\s+/);
    const arg = cleanName(rest.join(" "));
    const note = (s) => conn.send({ t: "notice", text: s });
    if (cmd === "clear") { await this.store.clear(ch); this.broadcast({ t: "clear", ch }); return true; }
    if (cmd === "verify" || cmd === "unverify") {
      const all = await this.store.users(200);
      const u = all.find((x) => x.name.toLowerCase() === arg.toLowerCase());
      if (!u) { note(`No member named "${arg}".`); return true; }
      u.badge = cmd === "verify" ? "verified" : "";
      await this.store.saveUser(u);
      for (const c of this.online()) if (c.info.pid === u.pid) { c.info.badge = this.badgeOf(u); c.save?.(); }
      note(cmd === "verify" ? `${u.name} is now verified.` : `${u.name} is no longer verified.`);
      await this.presence();
      return true;
    }
    note("Commands: /verify name, /unverify name, /clear");
    return true;
  }

  async leave(conn) {
    conn.gone = true;
    if (conn.info?.pid) { this.voiceDrop(conn.info.pid); this.voiceState();
      const u = await this.store.user(conn.info.pid);
      if (u) { u.seen = this.now(); await this.store.saveUser(u); }
    }
    await this.presence();
  }
}
