// HALO Chat client. Talks to the shared room over a WebSocket (/api/chat); if that is not reachable it runs the very same
// room logic (chat-core.js) locally in this page, so the UI always works. ?demo=1 loads the design preview content.
import { ChatCore, MemoryStore, mediaUrl, CHANNELS, VOICE, COLORS, AVATARS, QUICK_REACTIONS, SYNC, MAX_TEXT, MAX_BIO, BANNERS, MAX_PRIV, MAX_PRIV_MEMBERS, chanOf, mentions, publicId, isOnlyEmoji } from "/js/chat-core.js";
import { sceneURL } from "/js/chat-art.js";
import { bgOf, isImgRef, imgUrl, openCropper, blobToDataURL, SIZES, MAX_PICK, GIF_DIRECT_MAX } from "/js/chat-img.js";

const $ = (id) => document.getElementById(id);
const qs = new URLSearchParams(location.search);
const DEMO = qs.has("demo"), FORCE_LOCAL = qs.has("local");
const LS = {
  get(k, d) { try { const v = localStorage.getItem("halo:chat:" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem("halo:chat:" + k, JSON.stringify(v)); } catch {} },
};
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function ico(name, cls) { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); if (cls) s.setAttribute("class", cls); const u = document.createElementNS("http://www.w3.org/2000/svg", "use"); u.setAttribute("href", "#i-" + name); s.appendChild(u); return s; }
const inFrame = window.parent !== window;
const toParent = (msg) => { try { window.parent.postMessage({ halo: true, ...msg }, location.origin); } catch {} };

/* ---------- state ---------- */
const S = {
  you: null, members: [], msgs: {}, more: {}, unread: {}, mention: {}, seen: LS.get("seen", {}),
  ch: LS.get("ch", "general"), reply: null, typing: new Map(), visible: true, stick: true, newBelow: 0,
  bell: LS.get("bell", true), sound: LS.get("sound", true), membersOpen: LS.get("members", true),
  mode: "connecting", closed: LS.get("closed", {}), mic: false, deaf: false, loading: false, nameRe: null,
  convs: {}, upMax: 0, att: null, card: null,
};
let pendingProfile = null;   // profile edits to send once a re-sign-in (owner key change) has finished
// A saved private channel or DM is only known once the server has answered, so keep its id until then.
if (!chanOf(S.ch) && !/^(dm|pc)_/.test(S.ch)) S.ch = "general";

/* ---------- conversations: shared channels, DMs, private channels ---------- */
const convOf = (id) => chanOf(id) || S.convs[id] || null;
const otherOf = (c) => c?.members?.find((m) => m.pid !== S.you?.pid) || null;
const personOf = (pid, fallback) => S.members.find((m) => m.pid === pid) || fallback || null;
function labelOf(id) {
  const c = convOf(id);
  if (c?.kind === "dm") return "@" + (personOf(otherOf(c)?.pid, otherOf(c))?.name || "someone");
  return "#" + (c?.kind === "private" ? c.name : id);
}
const nameOf = (id) => labelOf(id).slice(1);
// Who may delete or pin other people's messages here (the server enforces this too).
const canMod = (ch) => { const c = S.convs[ch]; return !c ? !!S.you?.owner : c.kind === "private" && c.owner === S.you?.pid; };
const canPin = (ch) => S.convs[ch]?.kind === "dm" || canMod(ch);
const fmtSize = (n) => n >= 1048576 ? (n / 1048576).toFixed(n >= 10485760 ? 0 : 1) + " MB" : n >= 1024 ? Math.round(n / 1024) + " KB" : n + " B";
const fileUrl = (f) => `/api/chat/file/${f.id}/${encodeURIComponent(f.name)}`;

/* ---------- small helpers ---------- */
let toastT;
function toast(text) { const t = $("toast"); t.textContent = text; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 2600); }
function hexMix(hex, amt) { const n = parseInt(hex.slice(1), 16); const f = (c) => Math.max(0, Math.min(255, Math.round(amt >= 0 ? c + (255 - c) * amt : c * (1 + amt)))); return "#" + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => f(c).toString(16).padStart(2, "0")).join(""); }
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
const clock = (ts) => new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
function when(ts) {
  const now = Date.now();
  if (sameDay(ts, now)) return "Today at " + clock(ts);
  if (sameDay(ts, now - 864e5)) return "Yesterday at " + clock(ts);
  return new Date(ts).toLocaleDateString([], { month: "numeric", day: "numeric", year: "numeric" }) + " " + clock(ts);
}
const dayLabel = (ts) => sameDay(ts, Date.now()) ? "Today" : sameDay(ts, Date.now() - 864e5) ? "Yesterday" : new Date(ts).toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", year: "numeric" });
const tsOf = (id) => Number(String(id).slice(0, 13)) || 0;
function blip() {
  if (!S.sound) return;
  try {
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
    const c = (blip.c ||= new A()); const o = c.createOscillator(), g = c.createGain();
    o.type = "sine"; o.frequency.setValueAtTime(740, c.currentTime); o.frequency.exponentialRampToValueAtTime(1180, c.currentTime + 0.09);
    g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.exponentialRampToValueAtTime(0.12, c.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.22);
    o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + 0.25);
  } catch {}
}

/* ---------- avatars ---------- */
function avatarEl(u, size = "md", dot) {
  const d = el("span", "av " + size);
  const letter = () => {   // the coloured initial: used when there is no picture, or the picture can't be loaded
    const c = u.color || COLORS[0];
    d.style.background = `linear-gradient(145deg,${hexMix(c, .3)},${c} 55%,${hexMix(c, -.4)})`;
    d.classList.remove("halo");
    if (!d.querySelector(".ltr")) d.prepend(el("b", "ltr", (u.name || "?").trim().charAt(0).toUpperCase()));
  };
  const custom = bgOf(u.avatar, "avatar");
  if (custom) {
    d.style.backgroundImage = custom;
    if (isImgRef(u.avatar)) { const probe = new Image(); probe.onerror = letter; probe.src = imgUrl(u.avatar, "avatar"); }
  } else if (u.avatar) { d.style.backgroundImage = `url(/img/chat/${u.avatar}.png)`; if (u.avatar === "halo") d.classList.add("halo"); }
  else letter();
  if (dot) d.appendChild(el("i", "st" + (dot === "off" ? " off" : "")));
  return d;
}
// Messages keep the name, colour and picture the author had when they wrote them. Show what they look like now (like Discord does).
function authorOf(m) {
  if (m.badge === "bot") return m;
  const live = S.you && m.pid === S.you.pid ? S.you : S.members.find((x) => x.pid === m.pid);
  return live ? { ...m, name: live.name, color: live.color, avatar: live.avatar, badge: live.badge } : m;
}
const looksSig = (list) => list.map((m) => [m.pid, m.name, m.color, m.avatar, m.badge].join("|")).join(";");
function refreshAuthors() {
  const box = $("msgs"), keep = atBottom(), t = box.scrollTop;
  renderAll(); if (keep) toBottom(); else box.scrollTop = t;
}
function badgeEl(b) {
  if (b === "crown") { const s = ico("crown", "bdg"); s.setAttribute("aria-label", "Owner"); return s; }
  if (b === "verified") { const s = ico("verified", "bdg"); s.setAttribute("aria-label", "Verified"); return s; }
  if (b === "bot") return el("span", "bot", "BOT");
  return null;
}

/* ---------- text rendering (DOM only, never innerHTML) ---------- */
// Pictures go through this site (/api/chat/img) so they load where giphy is blocked; direct link is the fallback.
const gifSrc = (u) => "/api/chat/img?u=" + encodeURIComponent(u);
function openUrl(url) { if (inFrame) toParent({ go: "url", url }); else window.open(url, "_blank", "noopener,noreferrer"); }
const INL = /(`[^`\n]+`)|(\*\*[\s\S]+?\*\*)|(\|\|[\s\S]+?\|\|)|(~~[\s\S]+?~~)|(\*[^*\n]+\*)|(https?:\/\/[^\s<>"']+)/g;
function mentionRe() {
  if (S.nameRe) return S.nameRe;
  const names = [...new Set([S.you?.name, ...S.members.map((m) => m.name)].filter(Boolean))].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return (S.nameRe = names.length ? new RegExp("@(" + names.join("|") + ")(?![\\w])", "gi") : /$^/g);
}
function plain(s, parent) {
  const re = mentionRe(); re.lastIndex = 0; let last = 0, m;
  while ((m = re.exec(s))) {
    if (m.index > 0 && /\w/.test(s[m.index - 1])) continue;
    if (m.index > last) parent.append(s.slice(last, m.index));
    parent.append(el("span", "mn" + (S.you && m[1].toLowerCase() === S.you.name.toLowerCase() ? " self" : ""), "@" + m[1]));
    last = m.index + m[0].length;
  }
  if (last < s.length) parent.append(s.slice(last));
}
function inline(s, parent, depth = 0) {
  let last = 0;
  for (const m of s.matchAll(INL)) {
    if (m.index > last) plain(s.slice(last, m.index), parent);
    const t = m[0];
    if (m[1]) parent.append(el("code", null, t.slice(1, -1)));
    else if (m[2] && depth < 3) { const b = el("b"); inline(t.slice(2, -2), b, depth + 1); parent.append(b); }
    else if (m[3] && depth < 3) { const sp = el("span", "sp"); inline(t.slice(2, -2), sp, depth + 1); sp.onclick = () => sp.classList.toggle("on"); parent.append(sp); }
    else if (m[4] && depth < 3) { const x = el("s"); inline(t.slice(2, -2), x, depth + 1); parent.append(x); }
    else if (m[5] && depth < 3) { const i = el("i"); inline(t.slice(1, -1), i, depth + 1); parent.append(i); }
    else if (m[6]) {
      const url = t.replace(/[.,!?;:)\]]+$/, ""); const a = el("a", null, url); a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer";
      a.onclick = (e) => { e.preventDefault(); openUrl(url); }; parent.append(a); if (url.length < t.length) parent.append(t.slice(url.length));
    } else parent.append(t);
    last = m.index + t.length;
  }
  if (last < s.length) plain(s.slice(last), parent);
}
// Lines that start with "> " become a quote block, like Discord.
function quoted(p, box) {
  let buf = [], q = false;
  const flush = () => {
    if (!buf.length) return;
    if (q) { const bq = el("blockquote"); inline(buf.map((l) => l.replace(/^>\s?/, "")).join("\n"), bq); box.append(bq); }
    else inline(buf.join("\n"), box);
    buf = [];
  };
  for (const ln of p.split("\n")) { const isQ = /^>(\s|$)/.test(ln); if (isQ !== q) { flush(); q = isQ; } buf.push(ln); }
  flush();
}
function renderText(text, sticker) {
  const box = el("div", "txt");
  const img = mediaUrl(text);
  if (img) { const i = el("img", "gif"); i.src = gifSrc(img); i.alt = "Shared image"; i.loading = "lazy"; i.referrerPolicy = "no-referrer"; i.onerror = () => { if (!i.dataset.direct) { i.dataset.direct = 1; i.src = img; } else i.replaceWith(el("a", null, img)); }; box.append(i); return box; }
  if (sticker || isOnlyEmoji(text) && [...text].length <= 3) { box.append(el("span", "big", text)); return box; }
  text.split(/```([\s\S]*?)```/g).forEach((p, i) => { if (i % 2) box.append(Object.assign(el("pre"), { textContent: p.replace(/^\n/, "") })); else quoted(p, box); });
  return box;
}

/* ---------- messages ---------- */
function embedEl(e) {
  const c = el("div", "embed" + (e.art ? "" : " noart")), l = el("div");
  const top = el("div", "e-top"); top.append(ico("halo"), el("span", null, e.title || "")); l.append(top);
  if (e.head) l.append(el("div", "e-head", e.head));
  if (e.items?.length) { const ul = el("ul", "e-list"); for (const t of e.items) { const li = el("li"); li.append(ico("check-box"), el("span", null, t)); ul.append(li); } l.append(ul); }
  if (e.link) { const a = el("button", "e-link"); a.type = "button"; a.append(el("span", null, e.link.label), ico("arrow")); a.onclick = () => e.link.ch ? openChannel(e.link.ch) : e.link.url && openUrl(e.link.url); l.append(a); }
  c.append(l);
  if (e.art) { const im = el("img", "e-art"); im.alt = ""; im.src = sceneURL({ w: 620, h: 420, seed: 5, mode: "update" }); c.append(im); }
  return c;
}
function fileEl(f) {
  if (f.img) {
    const b = el("button", "att-img"); b.type = "button"; b.setAttribute("aria-label", "Open image " + f.name);
    const i = el("img"); i.src = fileUrl(f); i.alt = f.name; i.loading = "lazy";
    i.onerror = () => b.replaceWith(el("div", "att-gone", "This image is no longer available."));
    b.append(i); b.onclick = (e) => { e.stopPropagation(); lightbox(f); }; return b;
  }
  const a = el("a", "att-file"); a.href = fileUrl(f); a.download = f.name; a.rel = "noopener";
  const t = el("span", "t"); t.append(el("b", null, f.name), el("small", null, fmtSize(f.size)));
  a.append(ico("file"), t, ico("download", "dl")); return a;
}
function lightbox(f) {
  const w = el("div", "mbody lb"); const i = el("img"); i.src = fileUrl(f); i.alt = f.name; w.append(i, el("p", null, f.name + " · " + fmtSize(f.size)));
  const b = el("div", "btns"), dl = el("a", "btn", "Download"); dl.href = fileUrl(f); dl.download = f.name;
  const c = el("button", "btn pri", "Close"); c.type = "button"; c.onclick = () => modal.close(); b.append(dl, c); w.append(b); openModal(w);
}
function renderMsg(m, prev) {
  const mine = S.you && m.pid === S.you.pid;
  const cont = prev && prev.pid === m.pid && !m.reply && !m.embed && !prev.embed && m.ts - prev.ts < 7 * 60e3 && sameDay(m.ts, prev.ts);
  const hit = !mine && S.you && mentions(m.text || "", S.you.name);
  const a = el("article", "msg" + (cont ? " cont" : "") + (m.pin ? " pinned" : "") + (hit ? " mention" : ""));
  a.dataset.id = m.id;
  a.append(el("span", "ts-hover", new Date(m.ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).replace(/\s?[AP]M/i, "")));
  const au = authorOf(m);
  const av = avatarEl(au, "lg"); av.classList.add("clickable"); av.onclick = () => profileCard(m.pid, av, m);
  a.append(av);
  const body = el("div", "body");
  if (m.reply) {
    const r = el("div", "reply"); r.append(el("b", null, m.reply.name), el("span", null, m.reply.text || "…")); r.onclick = () => jumpTo(m.reply.id); body.append(r);
  }
  const head = el("div", "head");
  const nm = el("span", "nm-u", au.name); nm.style.color = au.color || COLORS[0]; nm.onclick = () => profileCard(m.pid, nm, m);
  head.append(nm); const b = badgeEl(au.badge); if (b) head.append(b);
  head.append(Object.assign(el("time", null, when(m.ts)), { dateTime: new Date(m.ts).toISOString() }));
  body.append(head);
  if (m.text) {
    const t = renderText(m.text, m.sticker);
    if (m.edited) { const e = el("span", "edited", " (edited)"); e.title = "Edited " + when(m.edited); t.append(e); }
    body.append(t);
  }
  if (m.file) body.append(fileEl(m.file));
  if (m.embed) body.append(embedEl(m.embed));
  const keys = Object.keys(m.re || {});
  if (keys.length) {
    const row = el("div", "reacts");
    for (const k of keys) {
      const n = m.re[k].length, me = S.you && m.re[k].includes(S.you.pid);
      const b2 = el("button", "rx" + (me ? " mine" : "")); b2.type = "button"; b2.setAttribute("aria-pressed", String(!!me)); b2.setAttribute("aria-label", `${k} ${n}`);
      b2.append(el("i", null, k), el("span", null, String(n))); b2.onclick = () => react(m, k); row.append(b2);
    }
    const add = el("button", "rx add"); add.type = "button"; add.setAttribute("aria-label", "Add reaction"); add.append(ico("smile-plus")); add.onclick = (e) => reactMenu(m, add); row.append(add);
    body.append(row);
  }
  a.append(body);
  const tools = el("div", "tools");
  const tb = (name, label, fn) => { const x = el("button", "icon-btn"); x.type = "button"; x.title = label; x.setAttribute("aria-label", label); x.append(ico(name)); x.onclick = (e) => { e.stopPropagation(); fn(x); }; return x; };
  tools.append(tb("smile-plus", "Add reaction", (x) => reactMenu(m, x)), tb("reply", "Reply", () => startReply(m)), tb("dots", "More", (x) => moreMenu(m, x)));
  a.append(tools);
  // Touch screens have no hover: tapping a message toggles its action bar (reply, react, edit, delete via More).
  a.addEventListener("click", (e) => {
    if (!matchMedia("(hover: none)").matches || e.target.closest("a,button,img,.spoiler,.tools")) return;
    const open = a.classList.contains("tools-open");
    $("msgs").querySelectorAll(".msg.tools-open").forEach((n) => n.classList.remove("tools-open"));
    if (!open) a.classList.add("tools-open");
  });
  a.addEventListener("contextmenu", (e) => { if (e.target.closest("a,img")) return; e.preventDefault(); moreMenu(m, null, e); });
  return a;
}
function renderAll() {
  const box = $("msgs"); box.textContent = "";
  const list = S.msgs[S.ch] || [];
  if (S.more[S.ch]) { const o = el("button", "older", "Load older messages"); o.type = "button"; o.onclick = loadOlder; box.append(o); }
  if (!list.length) { const e = el("div", "empty"); const d = el("div"); d.append(el("b", null, S.convs[S.ch]?.kind === "dm" ? "This is the start of your chat with " + nameOf(S.ch) : "Welcome to " + labelOf(S.ch)), el("span", null, S.mode === "connecting" ? "Connecting…" : "No messages yet. Say something!")); e.append(d); box.append(e); return; }
  let prev = null;
  for (const m of list) {
    if (prev ? !sameDay(prev.ts, m.ts) : !sameDay(m.ts, Date.now())) box.append(el("div", "day", dayLabel(m.ts)));
    box.append(renderMsg(m, prev)); prev = m;
  }
}
function atBottom() { const b = $("msgs"); return b.scrollHeight - b.scrollTop - b.clientHeight < 90; }
function toBottom() { const b = $("msgs"); b.scrollTop = b.scrollHeight; S.stick = true; S.newBelow = 0; $("jump").hidden = true; }
function addMsg(m, live) {
  const list = (S.msgs[m.ch] ||= []);
  if (list.some((x) => x.id === m.id)) return;
  list.push(m); list.sort((a, b) => (a.id < b.id ? -1 : 1));
  if (list.length > 400) list.splice(0, list.length - 400);
  const mine = S.you && m.pid === S.you.pid;
  const hit = !mine && S.you && (mentions(m.text || "", S.you.name) || S.convs[m.ch]?.kind === "dm");   // a DM always counts as being addressed to you
  if (m.ch === S.ch) {
    const box = $("msgs"); const prev = list[list.indexOf(m) - 1] || null;
    box.querySelector(".empty")?.remove();
    const wasBottom = S.stick || atBottom();
    if (prev && !sameDay(prev.ts, m.ts)) box.append(el("div", "day", dayLabel(m.ts)));
    box.append(renderMsg(m, prev));
    if (mine || (wasBottom && S.visible)) toBottom();
    else if (live) { S.newBelow++; $("jump-text").textContent = S.newBelow > 1 ? `${S.newBelow} new messages` : "New message"; $("jump").hidden = false; }
    if (live && S.visible && !mine) markSeen();
    if (live && !S.visible && !mine) bump(m.ch, hit);
  } else if (live && !mine) bump(m.ch, hit);
  if (live && !mine && hit && S.bell) blip();
  if (live) S.typing.delete(m.pid);
}
function bump(ch, hit) { if (DEMO) return; S.unread[ch] = (S.unread[ch] || 0) + 1; if (hit) S.mention[ch] = true; renderChans(); notifyParent(); }
function markSeen() {
  const list = S.msgs[S.ch] || []; if (!list.length || DEMO) return;
  S.seen[S.ch] = list[list.length - 1].id; LS.set("seen", S.seen);
  if (S.unread[S.ch] || S.mention[S.ch]) { S.unread[S.ch] = 0; S.mention[S.ch] = false; renderChans(); notifyParent(); }
}
function notifyParent() { toParent({ chatUnread: Object.values(S.unread).reduce((a, b) => a + b, 0), mention: Object.values(S.mention).some(Boolean) }); }
function patchMsg(ch, id, fn) {
  const m = (S.msgs[ch] || []).find((x) => x.id === id); if (!m) return;
  fn(m);
  if (ch !== S.ch) return;
  const old = $("msgs").querySelector(`[data-id="${CSS.escape(id)}"]`);
  const list = S.msgs[ch]; if (old) old.replaceWith(renderMsg(m, list[list.indexOf(m) - 1] || null));
}
function jumpTo(id) {
  const n = $("msgs").querySelector(`[data-id="${CSS.escape(id)}"]`);
  if (!n) { toast("That message is further back."); return; }
  n.scrollIntoView({ block: "center", behavior: "smooth" }); n.classList.remove("flash"); void n.offsetWidth; n.classList.add("flash");
}
function loadOlder() {
  const list = S.msgs[S.ch] || []; if (!list.length || S.loading || !S.more[S.ch]) return;
  S.loading = true;
  const ch = S.ch;
  T.send({ t: "history", ch, before: list[0].id });
  // if the socket drops or the channel changes, don't leave the UI stuck loading
  setTimeout(() => { if (S.loading && S.ch === ch) S.loading = false; }, 8000);
}

/* ---------- channels / members / header ---------- */
function openChannel(id) {
  if (!convOf(id)) return;
  S.ch = id; LS.set("ch", id); S.reply = null; S.stick = true; S.newBelow = 0;
  $("win").classList.remove("drawer");
  renderChans(); renderHead(); renderAll(); toBottom(); markSeen(); renderReply(); renderAtt();
  if (!(S.msgs[id] || []).length) T.send({ t: "history", ch: id });
  restoreDraft();
}
function renderHead() {
  const c = convOf(S.ch) || {};
  const dm = c.kind === "dm", pv = c.kind === "private";
  $("top-name").textContent = nameOf(S.ch);
  $("top-topic").textContent = dm ? "Direct message" : pv ? `Private channel · ${c.members.length} member${c.members.length === 1 ? "" : "s"}` : (c.topic || "");
  document.querySelector(".top-hash use").setAttribute("href", dm ? "#i-at" : pv ? "#i-lock" : "#i-hash");
  $("btn-manage").hidden = !pv;
  const ro = c.ro && !(S.you?.owner); const inp = $("input");
  inp.disabled = !!ro; inp.placeholder = ro ? `${labelOf(S.ch)} is read-only` : `Message ${labelOf(S.ch)}…`;
  $("c-plus").disabled = !!ro;
}
function renderChans() {
  const box = $("chans"); box.textContent = "";
  const row = (c) => {
    const b = el("button", "ch" + (c.id === S.ch ? " active" : "") + (S.unread[c.id] ? " unread" : "")); b.type = "button";
    b.append(ico("hash", "hash"), ico(c.icon, "gl"), el("span", "nm", c.id));
    if (c.id === S.ch) b.append(ico("users", "who"));
    const n = S.unread[c.id] || 0;
    if (n) { const p = el("span", "pill" + (S.mention[c.id] || c.ro ? " red" : ""), n > 99 ? "99+" : String(n)); b.append(p); }
    b.onclick = () => openChannel(c.id); if (c.id === S.ch) b.setAttribute("aria-current", "page");
    return b;
  };
  const head = (label, key) => {
    const h = el("button", "cat" + (S.closed[key] ? " closed" : "")); h.type = "button"; h.setAttribute("aria-expanded", String(!S.closed[key]));
    h.append(ico("down", "caret"), el("span", null, label), ico("right", "nx"), ico("up", "end"));
    h.onclick = () => { S.closed[key] = !S.closed[key]; LS.set("closed", S.closed); renderChans(); }; return h;
  };
  const addRow = (icon, text, fn) => { const b = el("button", "ch add"); b.type = "button"; b.append(ico(icon, "gl"), el("span", "nm", text)); b.onclick = fn; return b; };
  const unreadPill = (id, red) => { const n = S.unread[id] || 0; return n ? el("span", "pill" + (red || S.mention[id] ? " red" : ""), n > 99 ? "99+" : String(n)) : null; };
  const convs = Object.values(S.convs);
  const privRow = (c) => {
    const b = el("button", "ch" + (c.id === S.ch ? " active" : "") + (S.unread[c.id] ? " unread" : "")); b.type = "button";
    b.append(ico("lock", "gl"), el("span", "nm", c.name)); const p = unreadPill(c.id); if (p) b.append(p);
    b.onclick = () => openChannel(c.id); if (c.id === S.ch) b.setAttribute("aria-current", "page"); return b;
  };
  const dmRow = (c) => {
    const o = personOf(otherOf(c)?.pid, otherOf(c)) || { name: "Unknown" };
    const b = el("button", "ch dm" + (c.id === S.ch ? " active" : "") + (S.unread[c.id] ? " unread" : "")); b.type = "button";
    b.append(avatarEl(o, "sm", o.online ? "on" : "off"), el("span", "nm", o.name)); const p = unreadPill(c.id, true); if (p) b.append(p);
    b.onclick = () => openChannel(c.id); if (c.id === S.ch) b.setAttribute("aria-current", "page"); return b;
  };
  for (const cat of CHANNELS) {
    box.append(head(cat.cat, cat.cat)); if (!S.closed[cat.cat]) cat.items.forEach((c) => box.append(row(c)));
    if (cat.cat === "Text channels") {
      box.append(head("Private channels", "priv"));
      if (!S.closed.priv) { convs.filter((c) => c.kind === "private").sort((a, b) => (a.name < b.name ? -1 : 1)).forEach((c) => box.append(privRow(c))); box.append(addRow("plus", "New private channel", () => newPrivModal())); }
      box.append(head("Direct messages", "dms"));
      if (!S.closed.dms) { convs.filter((c) => c.kind === "dm").forEach((c) => box.append(dmRow(c))); box.append(addRow("plus", "New message", () => newDmModal())); }
    }
  }
  box.append(head("Voice channels", "voice"));
  if (!S.closed.voice) VOICE.forEach((v) => {
    const b = el("button", "vc"); b.type = "button"; if (V.room === v) b.classList.add("active");
    const ppl = (S.voice?.[v] || []);
    b.append(ico(v === "Music" ? "note" : "speaker"), el("span", "nm", v));
    if (ppl.length) b.append(el("span", "ct", String(ppl.length)));
    b.title = V.room === v ? "Open call" : "Join voice"; b.onclick = () => (V.room === v ? voiceUI() : voiceJoin(v)); box.append(b);
    if (ppl.length) { const l = el("div", "vc-people"); for (const pid of ppl) { const p = personOf(pid) || { pid, name: "…" }; const r = el("div", "vc-p" + (V.speaking.has(pid) ? " speak" : "")); r.append(avatarEl(p, "sm"), el("span", null, p.name)); l.append(r); } box.append(l); }
  });
}
function renderMe() {
  const y = S.you; if (!y) return;
  const av = $("me-av"); const n = avatarEl(y, "md", "on"); av.replaceWith(n); n.id = "me-av"; n.classList.add("av-me");
  $("me-name").textContent = y.name; $("me-status").textContent = y.status || "Online";
}
function renderMembers() {
  const box = $("members"); box.textContent = "";
  const on = S.members.filter((m) => m.online), off = S.members.filter((m) => !m.online);
  const mk = (m) => {
    const b = el("button", "mem" + (m.online ? "" : " off")); b.type = "button";
    b.append(avatarEl(m, "md", m.online ? "on" : "off"));
    const t = el("span", "t"), n = el("span", "n"), nm = el("span", null, m.name); nm.style.color = m.color || COLORS[0]; n.append(nm);
    const bd = badgeEl(m.badge); if (bd) n.append(bd); t.append(n);
    if (m.online) t.append(el("small", null, m.status || "Online"));
    b.append(t); b.onclick = () => profileCard(m.pid, b, m); return b;
  };
  box.append(el("div", "m-h", `Online — ${on.length}`)); on.forEach((m) => box.append(mk(m)));
  if (off.length) { box.append(el("div", "m-h off", `Offline — ${off.length}`)); off.forEach((m) => box.append(mk(m))); }
  S.nameRe = null;
}

/* ---------- popovers ---------- */
const pop = $("pop");
function closePop() { pop.hidden = true; pop.textContent = ""; pop.className = "pop"; pop.onclose?.(); pop.onclose = null; }
function showPop(anchor, node, { align = "right", cls = "", at } = {}) {
  closePop(); pop.className = "pop " + cls; pop.append(node); pop.hidden = false;
  let r;
  if (at) r = { left: at.x, right: at.x, top: at.y, bottom: at.y, width: 0, height: 0 };
  else if (anchor && typeof anchor.getBoundingClientRect === "function") r = anchor.getBoundingClientRect();
  else r = { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight / 2, bottom: innerHeight / 2, width: 0, height: 0 };
  const w = pop.offsetWidth, h = pop.offsetHeight, vw = innerWidth, vh = innerHeight;
  let x = align === "right" ? r.right - w : r.left; x = Math.max(8, Math.min(x, vw - w - 8));
  let y = r.top - h - 8; if (y < 8) y = Math.min(r.bottom + 8, vh - h - 8);
  pop.style.left = x + "px"; pop.style.top = y + "px";
}
document.addEventListener("pointerdown", (e) => { if (!pop.hidden && !pop.contains(e.target) && !e.target.closest("[data-pop]")) closePop(); }, true);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") { if (!pop.hidden) closePop(); else if (S.edit) cancelEdit(); else if (S.reply) { S.reply = null; renderReply(); } } });
addEventListener("resize", closePop);
$("msgs").addEventListener("scroll", () => { closePop(); S.stick = atBottom(); if (S.stick) { S.newBelow = 0; $("jump").hidden = true; markSeen(); } if ($("msgs").scrollTop < 40 && S.more[S.ch]) loadOlder(); });

const EMOJI = {
  "😀": "😀😃😄😁😆😅😂🤣😊😇🙂😉😍🥰😘😋😛😜🤪🤔🤨😐😑😶🙄😏😮😪😴😌😎🤓😕🙁😢😭😤😠😡🤯😳🥵🥶😱😰🤗🤩🥳🤫🤭🫡",
  "👍": "👍👎👌✌️🤞🤟🤘👏🙌🤝🙏💪👀👋🤙☝️✋🫶❤️🧡💛💚💙💜🖤🤍💔💯✨🔥⭐🌟💥🎉🎊🎁🏆👑💎",
  "🎮": "🎮🕹️👾🎧🎵🎶🎤🎬📺📷💻📱🚀🛸🌈☀️🌙⛄❄️🌊🍕🍔🍟🌮🍿🍩🍪🍫🍦☕🧋🍎🍉⚽🏀🎯🎲",
  "🐶": "🐶🐱🐭🐹🐰🦊🐻🐼🐨🐯🦁🐮🐷🐸🐵🐔🐧🐦🦆🦉🐺🐴🦄🐝🦋🐢🐙🐬🐳🦈",
};
function emojiPicker(onPick) {
  const w = el("div"), tabs = el("div", "etabs"), grid = el("div", "egrid");
  const show = (k) => { grid.textContent = ""; [...tabs.children].forEach((t) => t.classList.toggle("on", t.dataset.k === k)); for (const e of [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(EMOJI[k])].map((x) => x.segment)) { const b = el("button", null, e); b.type = "button"; b.onclick = () => onPick(e); grid.append(b); } };
  for (const k of Object.keys(EMOJI)) { const b = el("button", null, k); b.type = "button"; b.dataset.k = k; b.onclick = () => show(k); tabs.append(b); }
  w.append(tabs, grid); w.style.width = "21rem"; show("😀"); return w;
}
function reactMenu(m, anchor) {
  const w = el("div"), q = el("div", "quick");
  for (const e of QUICK_REACTIONS) { const b = el("button", null, e); b.type = "button"; b.onclick = () => { closePop(); react(m, e); }; q.append(b); }
  const more = el("button", null, "➕"); more.type = "button"; more.setAttribute("aria-label", "More emoji");
  more.onclick = () => { showPop(anchor, emojiPicker((e) => { closePop(); react(m, e); }), { align: "left" }); };
  q.append(more); w.append(q); anchor.dataset.pop = 1; showPop(anchor, w, { align: "left" });
}
function react(m, emoji) { T.send({ t: "react", ch: m.ch, id: m.id, emoji }); }
function moreMenu(m, anchor, ev) {
  const w = el("div"); const row = (icon, text, fn, cls) => { const b = el("button", "row " + (cls || "")); b.type = "button"; b.append(ico(icon), el("span", null, text)); b.onclick = () => { closePop(); fn(); }; w.append(b); };
  row("reply", "Reply", () => startReply(m));
  if (m.text) row("copy", "Copy text", () => navigator.clipboard?.writeText(m.text).then(() => toast("Copied"), () => toast("Couldn't copy")));
  if (S.you && m.pid === S.you.pid && m.text && !m.embed) row("edit", "Edit message", () => startEdit(m));
  if (S.you && canPin(m.ch)) row("pin", m.pin ? "Unpin message" : "Pin message", () => {
    T.send({ t: "pin", ch: m.ch, id: m.id });
    toast(m.pin ? "Unpinned." : "Pinned.");
  });
  if (S.you && (m.pid === S.you.pid || canMod(m.ch))) row("trash", "Delete message", () => {
    if (S.reply?.id === m.id) { S.reply = null; renderReply(); }
    T.send({ t: "del", ch: m.ch, id: m.id });
  }, "danger");
  if (anchor) anchor.dataset.pop = 1;
  // context menu has no anchor element — position from the pointer event only
  if (!anchor && !ev) return;
  showPop(anchor, w, ev ? { at: { x: ev.clientX, y: ev.clientY }, align: "left" } : {});
}

/* ---------- composer ---------- */
const input = $("input");
const drafts = {};
function restoreDraft() { if (S.edit && S.edit.ch !== S.ch) { S.edit = null; renderEdit(); } input.value = drafts[S.ch] || ""; autosize(); }
function autosize() { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 144) + "px"; }
function renderReply() {
  const r = $("replying");
  r.hidden = !S.reply;
  if (!S.reply) return;
  $("replying-name").textContent = S.reply.name;
  const label = r.querySelector("span") || r;
  let snip = label.querySelector(".reply-snip");
  if (!snip) { snip = el("span", "reply-snip"); label.append(snip); }
  const t = (S.reply.text || "").replace(/\s+/g, " ").trim();
  snip.textContent = t ? " — " + (t.length > 60 ? t.slice(0, 57) + "…" : t) : "";
}
function startReply(m) {
  if (!m?.id) return;
  S.reply = { id: m.id, name: m.name, text: (m.text || m.file?.name || m.embed?.title || "").slice(0, 100) };
  renderReply();
  input.focus();
}
function mention(name) { if (input.disabled) return; const sp = /\s/.test(name) ? name : name; input.value += (input.value && !/\s$/.test(input.value) ? " " : "") + "@" + sp + " "; input.focus(); autosize(); }
function renderEdit() { $("editing").hidden = !S.edit; }
function startEdit(m) {
  if (!m?.id || !m.text || m.embed) return;
  if (!S.edit) S.draftBeforeEdit = input.value;
  S.edit = { id: m.id, ch: m.ch }; S.reply = null; renderReply(); renderEdit();
  input.value = m.text; autosize(); input.focus(); input.setSelectionRange(input.value.length, input.value.length);
}
function cancelEdit() {
  if (!S.edit) return;
  S.edit = null; renderEdit(); input.value = S.draftBeforeEdit || ""; S.draftBeforeEdit = ""; autosize();
}
$("editing-x").onclick = cancelEdit;
let sending = false, pendingDraft = null;
function send(text, extra = {}) {
  text = text.trim();
  const att = S.att && S.att.ch === S.ch && !S.edit ? S.att : null;
  if (!text && !att) return false;
  if (!S.you) { toast("Still connecting…"); return false; }
  if (input.disabled) { toast("This channel is read-only."); return false; }
  if (att && !att.id) { toast("Still uploading. One moment."); return false; }
  if (sending) return false;
  sending = true;
  try {
    if (S.edit) {
      const e = S.edit, orig = (S.msgs[e.ch] || []).find((x) => x.id === e.id);
      S.edit = null; renderEdit(); pendingDraft = S.draftBeforeEdit || ""; S.draftBeforeEdit = "";
      if (orig && orig.text !== text) T.send({ t: "edit", ch: e.ch, id: e.id, text });
      return true;
    }
    T.send({ t: "msg", ch: S.ch, text, reply: S.reply ? { id: S.reply.id } : undefined, file: att?.id, ...extra });
    S.reply = null; renderReply();
    if (att) { S.att = null; renderAtt(); }
    return true;
  } finally {
    // allow the next keystroke-submit a beat later so double-Enter under lag doesn't flood
    setTimeout(() => { sending = false; }, 280);
  }
}
$("composer").addEventListener("submit", (e) => { e.preventDefault(); if (send(input.value)) { input.value = pendingDraft || ""; pendingDraft = null; drafts[S.ch] = input.value; autosize(); } });
let lastTyping = 0;
input.addEventListener("input", () => {
  autosize(); drafts[S.ch] = input.value;
  if (input.value && Date.now() - lastTyping > 3000) { lastTyping = Date.now(); T.send({ t: "typing", ch: S.ch }); }
  mentionHelper();
});
input.addEventListener("keydown", (e) => {
  if (acOpen()) { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); acMove(e.key === "ArrowDown" ? 1 : -1); return; } if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); acPick(); return; } }
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("composer").requestSubmit(); }
  if (e.key === "ArrowUp" && !input.value) { const mine = [...(S.msgs[S.ch] || [])].reverse().find((x) => x.pid === S.you?.pid); if (mine && mine.text && !mine.embed) startEdit(mine); }
});
let ac = { items: [], i: 0 };
const acOpen = () => !pop.hidden && pop.classList.contains("ac");
function mentionHelper() {
  const pos = input.selectionStart, m = /(^|\s)@([\w. -]{0,20})$/.exec(input.value.slice(0, pos));
  if (!m) { if (acOpen()) closePop(); return; }
  const q = m[2].toLowerCase(); ac.items = S.members.filter((x) => x.name.toLowerCase().includes(q) && x.pid !== S.you?.pid).slice(0, 6); ac.i = 0; ac.start = pos - m[2].length - 1;
  if (!ac.items.length) { if (acOpen()) closePop(); return; }
  const w = el("div"); ac.items.forEach((u, i) => { const b = el("button", "row" + (i === 0 ? " sel" : "")); b.type = "button"; b.append(avatarEl(u, "sm"), el("span", null, u.name)); b.firstChild.style.cssText = "width:1.6rem;height:1.6rem;font-size:.8rem"; b.onmousedown = (e) => { e.preventDefault(); ac.i = i; acPick(); }; w.append(b); });
  showPop($("composer"), w, { align: "left", cls: "ac" });
}
function acMove(d) { ac.i = (ac.i + d + ac.items.length) % ac.items.length; [...pop.querySelectorAll(".row")].forEach((r, i) => r.classList.toggle("sel", i === ac.i)); }
function acPick() { const u = ac.items[ac.i]; if (!u) return; input.value = input.value.slice(0, ac.start) + "@" + u.name + " " + input.value.slice(input.selectionStart); closePop(); input.focus(); autosize(); }

$("c-emoji").dataset.pop = $("c-gif").dataset.pop = $("c-sticker").dataset.pop = $("c-plus").dataset.pop = 1;
$("c-emoji").onclick = (e) => { if (input.disabled) return; showPop($("c-emoji"), emojiPicker((em) => { input.setRangeText(em, input.selectionStart, input.selectionEnd, "end"); input.focus(); autosize(); }), { }); };
$("c-sticker").onclick = () => {
  if (input.disabled) return; const g = el("div", "stk");
  for (const s of ["🔥", "👑", "💙", "🚀", "🎉", "😂", "😎", "🥳", "👀", "💯", "🫡", "✨"]) { const b = el("button", null, s); b.type = "button"; b.onclick = () => { closePop(); send(s, { sticker: true }); }; g.append(b); }
  const w = el("div"); w.append(el("h4", null, "Stickers"), g); w.style.width = "20rem"; showPop($("c-sticker"), w);
};
$("c-gif").onclick = () => {
  if (input.disabled) return;
  const w = el("div"); w.style.width = "25rem";
  const f = el("form", "in"), q = el("input"); q.type = "search"; q.placeholder = "Search GIFs"; q.autocomplete = "off"; q.spellcheck = false;
  const go = el("button", "go", "Search"); go.type = "submit"; f.append(q, go);
  const grid = el("div", "gifs"), foot = el("p", "hint");
  w.append(el("h4", null, "GIFs"), f, grid, foot);
  let seq = 0, ctrl = null;
  const pickLink = (why) => {   // no search provider on this site: paste a link instead
    try { ctrl?.abort(); } catch {}
    grid.replaceChildren(); f.onsubmit = (e) => { e.preventDefault(); if (!mediaUrl(q.value)) { toast("Paste a Giphy, Imgur or Discord image link."); return; } closePop(); send(q.value.trim()); };
    q.type = "url"; q.placeholder = "Paste a GIF or image link"; go.textContent = "Send"; foot.textContent = why;
  };
  const load = async (term) => {
    const me = ++seq;
    try { ctrl?.abort(); } catch {}
    ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    grid.replaceChildren(el("div", "none", "Loading…"));
    foot.textContent = "";
    try {
      const r = await fetch("/api/chat/gifs?q=" + encodeURIComponent(term), ctrl ? { signal: ctrl.signal } : undefined);
      if (me !== seq) return;
      if (r.status === 503 || r.status === 404) return pickLink("GIF search isn't set up on this site yet. Paste a link from giphy.com instead.");
      const d = await r.json(); if (me !== seq) return;
      grid.replaceChildren();
      if (!d.results?.length) { grid.append(el("div", "none", "No GIFs found.")); return; }
      for (const g of d.results) {
        if (!g?.url || !g?.preview) continue;
        const b = el("button"); b.type = "button"; b.title = g.title || "GIF";
        const im = el("img"); im.src = gifSrc(g.preview); im.alt = g.title || "GIF"; im.loading = "lazy";
        b.append(im); b.onclick = () => { closePop(); send(g.url); }; grid.append(b);
      }
      foot.textContent = d.source ? "Powered by " + d.source : "";
    } catch (err) {
      if (me !== seq) return;
      if (err?.name === "AbortError") return;
      pickLink("Couldn't reach GIF search from here. Paste a GIF link instead.");
    }
  };
  f.onsubmit = (e) => { e.preventDefault(); load(q.value.trim()); };
  let t; q.addEventListener("input", () => { clearTimeout(t); t = setTimeout(() => load(q.value.trim()), 350); });
  showPop($("c-gif"), w, { cls: "gif-pop" });
  pop.onclose = () => { try { ctrl?.abort(); } catch {}; clearTimeout(t); };
  setTimeout(() => q.focus(), 30);
  if (DEMO) pickLink("Preview mode."); else load("");
};
$("c-gift").onclick = () => toast("Gifts are coming soon.");
$("c-plus").onclick = () => {
  const w = el("div"); const row = (icon, text, fn) => { const b = el("button", "row"); b.type = "button"; b.append(ico(icon), el("span", null, text)); b.onclick = () => { closePop(); fn(); }; w.append(b); };
  const wrap = (a, b2 = a) => { const s = input.selectionStart, e = input.selectionEnd; input.setRangeText(a + (input.value.slice(s, e) || "text") + b2, s, e, "select"); input.focus(); autosize(); };
  row("image", "Upload a file", () => $("c-file").click()); row("bold", "Bold", () => wrap("**")); row("eye-off", "Spoiler", () => wrap("||")); row("code", "Code", () => wrap("`")); row("at", "Mention someone", () => { input.value += (input.value && !/\s$/.test(input.value) ? " " : "") + "@"; input.focus(); mentionHelper(); });
  showPop($("c-plus"), w, { align: "left" });
};
/* ---------- file uploads ---------- */
const UP_ERR = { "too-big": "That file is too big.", "blocked-type": "Programs and scripts can't be sent here.", slow: "Slow down. Too many uploads.", "bad-secret": "Reload the chat and try again.", "no-user": "Reconnect to the chat and try again.", "uploads-off": "Uploads aren't turned on for this site.", empty: "That file is empty.", "not-image": "That isn't a picture the chat can use. Try a PNG, JPEG, WebP or GIF.", "bad-kind": "That upload type isn't supported." };
function renderAtt() {
  const a = S.att, box = $("attach"); box.hidden = !(a && a.ch === S.ch); if (box.hidden) return;
  box.textContent = "";
  const lab = el("span"); lab.append(ico(a.img ? "image" : "file"), el("b", null, a.name), el("small", null, " " + fmtSize(a.size) + (a.id ? " · ready, press Enter to send" : ` · uploading ${Math.round((a.pct || 0) * 100)}%`)));
  const x = el("button", "icon-btn"); x.type = "button"; x.setAttribute("aria-label", "Remove attachment"); x.append(ico("x")); x.onclick = cancelAtt;
  box.append(lab, x);
}
function cancelAtt() { try { S.att?.xhr?.abort(); } catch {} S.att = null; renderAtt(); }
function xhrUpload(blob, name, att, onPct, kind) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest(); att.xhr = x;
    x.open("POST", "/api/chat/upload");
    x.setRequestHeader("X-Halo-Secret", S.secret); x.setRequestHeader("X-Halo-Name", encodeURIComponent(name)); x.setRequestHeader("Content-Type", "application/octet-stream"); if (kind) x.setRequestHeader("X-Halo-Kind", kind);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onPct(e.loaded / e.total); };
    x.onload = () => { let d = null; try { d = JSON.parse(x.responseText); } catch {} if (x.status === 200 && d?.id) resolve(d); else reject(Object.assign(new Error("upload"), { code: d?.error || (x.status === 413 ? "too-big" : "") })); };
    x.onerror = () => reject(Object.assign(new Error("network"), { code: "network" }));
    x.onabort = () => reject(Object.assign(new Error("cancelled"), { code: "cancelled" }));
    x.send(blob);
  });
}
// Phone photos are often bigger than the limit: shrink big pictures before sending them.
async function shrinkImage(blob) {
  try {
    const bmp = await createImageBitmap(blob), k = Math.min(1, 2048 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return (await new Promise((res) => c.toBlob(res, "image/jpeg", 0.85))) || blob;
  } catch { return blob; }
}
async function uploadFiles(list) {
  const f = list && list[0]; if (!f) return;
  if (!(T instanceof WsTransport)) return toast("File uploads need the live chat. This is a private room on your device.");
  if (!S.upMax) return toast("Uploads aren't turned on for this site.");
  if (input.disabled) return toast("This channel is read-only.");
  if (S.att && !S.att.id) return toast("Wait for the current upload to finish.");
  let blob = f, name = f.name || "pasted-image.png";
  if (blob.size > S.upMax && /^image\/(png|jpe?g|webp)$/.test(blob.type)) { blob = await shrinkImage(blob); name = name.replace(/\.[^.]+$/, "") + ".jpg"; }
  if (blob.size > S.upMax) return toast(`That file is ${fmtSize(blob.size)}. The limit here is ${fmtSize(S.upMax)}.`);
  const att = (S.att = { ch: S.ch, name, size: blob.size, img: /^image\//.test(blob.type), id: null, pct: 0 });
  renderAtt();
  try {
    const r = await xhrUpload(blob, name, att, (pc) => { att.pct = pc; if (S.att === att) renderAtt(); });
    if (S.att !== att) return;
    Object.assign(att, { id: r.id, name: r.name, size: r.size, img: r.img, pct: 1 }); delete att.xhr; renderAtt(); input.focus();
  } catch (e) {
    if (S.att === att) { S.att = null; renderAtt(); }
    if (e.code !== "cancelled") toast(UP_ERR[e.code] || "The upload failed. Check your connection and try again.");
  }
}
$("c-file").onchange = () => { uploadFiles([...$("c-file").files]); $("c-file").value = ""; };
input.addEventListener("paste", (e) => { const f = [...(e.clipboardData?.files || [])][0]; if (f) { e.preventDefault(); uploadFiles([f]); } });
{
  const main = $("main"); let depth = 0; const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  main.addEventListener("dragenter", (e) => { if (hasFiles(e)) { depth++; main.classList.add("drop"); } });
  main.addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; main.classList.remove("drop"); } });
  main.addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
  main.addEventListener("drop", (e) => { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; main.classList.remove("drop"); uploadFiles([...e.dataTransfer.files]); });
}
$("jump").onclick = () => { toBottom(); markSeen(); };
$("replying-x").onclick = () => { S.reply = null; renderReply(); };

/* ---------- header actions ---------- */
function applyBell() { $("btn-bell").replaceChildren(ico(S.bell ? "bell" : "bell-off")); $("btn-bell").title = S.bell ? "Mention alerts on" : "Mention alerts off"; }
$("btn-bell").onclick = () => { S.bell = !S.bell; LS.set("bell", S.bell); applyBell(); toast(S.bell ? "You'll hear a sound when someone @mentions you." : "Mention alerts are off."); };
$("btn-pins").dataset.pop = 1;
$("btn-pins").onclick = () => { T.send({ t: "pins", ch: S.ch }); };
function showPins(msgs) {
  const w = el("div", "res"); w.append(el("h4", null, `Pinned in ${labelOf(S.ch)}`));
  if (!msgs.length) w.append(el("div", "none", "Nothing is pinned here yet."));
  for (const m of msgs.slice().reverse()) { const b = el("button", "hit"); b.type = "button"; b.append(el("b", null, m.name), el("span", null, m.text || m.file?.name || m.embed?.title || "")); b.onclick = () => { closePop(); jumpTo(m.id); }; w.append(b); }
  showPop($("btn-pins"), w);
}
function applyMembers() {
  const small = matchMedia("(max-width:1180px)").matches, w = $("win");
  if (small) { w.classList.remove("no-members"); } else { w.classList.toggle("no-members", !S.membersOpen); w.classList.remove("members-open"); }
}
$("btn-members").onclick = () => {
  if (matchMedia("(max-width:1180px)").matches) $("win").classList.toggle("members-open");
  else { S.membersOpen = !S.membersOpen; LS.set("members", S.membersOpen); applyMembers(); }
};
matchMedia("(max-width:1180px)").addEventListener("change", applyMembers);
$("btn-drawer").onclick = () => $("win").classList.toggle("drawer");
$("win").insertAdjacentHTML("beforeend", '<div class="scrim" id="scrim"></div>'); $("scrim").onclick = () => $("win").classList.remove("drawer");
$("main").addEventListener("pointerdown", () => $("win").classList.remove("members-open"));
$("btn-help").onclick = () => helpModal();
$("browse").onclick = () => { $("win").classList.add("drawer"); $("chans").scrollTo({ top: 0, behavior: "smooth" }); toast("Pick a channel from the list."); };
$("srv-menu").onclick = () => { const w = el("div"); const row = (icon, text, fn) => { const b = el("button", "row"); b.type = "button"; b.append(ico(icon), el("span", null, text)); b.onclick = () => { closePop(); fn(); }; w.append(b); }; row("users", "Edit your profile", () => profileModal()); row("help", "Help & formatting", helpModal); row("check-box", "Mark all channels as read", () => { for (const c of Object.keys(S.msgs)) { const l = S.msgs[c]; if (l.length) S.seen[c] = l[l.length - 1].id; } LS.set("seen", S.seen); S.unread = {}; S.mention = {}; renderChans(); notifyParent(); }); $("srv-menu").dataset.pop = 1; showPop($("srv-menu"), w, { align: "right" }); };

const search = $("search");
search.dataset.pop = 1;
search.addEventListener("input", () => {
  const q = search.value.trim().toLowerCase(); if (!q) { closePop(); return; }
  const hits = (S.msgs[S.ch] || []).filter((m) => (m.text || "").toLowerCase().includes(q) || m.name.toLowerCase().includes(q)).slice(-30).reverse();
  const w = el("div", "res");
  if (!hits.length) w.append(el("div", "none", `No matches in ${labelOf(S.ch)}`));
  for (const m of hits) {
    const b = el("button", "hit"); b.type = "button"; b.append(el("b", null, m.name + " · " + when(m.ts)));
    const s = el("span"); const t = m.text || ""; const i = t.toLowerCase().indexOf(q);
    if (i < 0) s.textContent = t; else { s.append(t.slice(Math.max(0, i - 20), i), Object.assign(el("mark"), { textContent: t.slice(i, i + q.length) }), t.slice(i + q.length, i + 80)); }
    b.append(s); b.onclick = () => { closePop(); search.value = ""; jumpTo(m.id); }; w.append(b);
  }
  showPop($("search-box"), w, { align: "right" }); pop.classList.add("res-pop");
});
search.addEventListener("keydown", (e) => { if (e.key === "Escape") { search.value = ""; closePop(); search.blur(); } if (e.key === "Enter") pop.querySelector(".hit")?.click(); });
addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); search.focus(); } });

/* ---------- user panel ---------- */
$("me-user").onclick = $("btn-gear").onclick = () => profileModal();
$("btn-mic").onclick = () => { if (!V.room) return voiceJoin("General"); voiceMute(); };
$("btn-deaf").onclick = () => { S.deaf = !S.deaf; const b = $("btn-deaf"); b.replaceChildren(ico(S.deaf ? "headphones-off" : "headphones")); b.setAttribute("aria-pressed", String(S.deaf)); b.title = S.deaf ? "Chat sounds are muted. Click to turn them on" : "Mute chat sounds"; S.sound = S.deaf ? false : LS.get("sound", true); applyVolume(); toast(S.deaf ? "Chat sounds muted." : "Chat sounds on."); };


/* ---------- voice calls (WebRTC mesh, signalled over the chat socket) ---------- */
const V = { room: null, stream: null, peers: new Map(), speaking: new Set(), muted: false, deaf: false, ui: null, ctx: null };
const ICE = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }, { urls: "stun:stun1.l.google.com:19302" }] };
async function voiceJoin(room) {
  if (!(T instanceof WsTransport)) return toast("Voice needs the live chat server. Local rooms can't call.");
  if (V.room) voiceLeave(true);
  try { V.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch { return toast("Microphone blocked. Allow it in your browser to join voice."); }
  V.room = room; V.muted = false; V.deaf = false; watch(S.you?.pid, V.stream);
  T.send({ t: "vjoin", room }); renderChans(); voiceUI(); toast("Joined " + room);
}
function voiceLeave(quiet) {
  for (const [, p] of V.peers) { try { p.pc.close(); } catch {} p.audio?.remove(); }
  V.peers.clear(); V.stream?.getTracks().forEach((t) => t.stop()); V.stream = null; V.speaking.clear();
  if (V.room) T?.send({ t: "vleave" }); V.room = null; V.ui?.remove(); V.ui = null; renderChans(); if (!quiet) toast("Left voice");
}
function voiceMute() { V.muted = !V.muted; V.stream?.getAudioTracks().forEach((t) => (t.enabled = !V.muted)); voiceRender(); }
function voiceDeafen() { V.deaf = !V.deaf; for (const [, p] of V.peers) if (p.audio) p.audio.muted = V.deaf; if (V.deaf && !V.muted) voiceMute(); voiceRender(); }
function watch(pid, stream) {
  try {
    V.ctx = V.ctx || new (window.AudioContext || window.webkitAudioContext)(); const an = V.ctx.createAnalyser(); an.fftSize = 512; V.ctx.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.frequencyBinCount); let last = false;
    const tick = () => { if (!stream.active) { V.speaking.delete(pid); return; } an.getByteFrequencyData(buf); const lvl = buf.reduce((a, b) => a + b, 0) / buf.length; const on = lvl > 14 && !(pid === S.you?.pid && V.muted); if (on !== last) { last = on; on ? V.speaking.add(pid) : V.speaking.delete(pid); voiceRender(); } setTimeout(tick, 120); };
    tick();
  } catch {}
}
function mkPeer(pid, initiator) {
  const pc = new RTCPeerConnection(ICE), rec = { pc, audio: null, pending: [] }; V.peers.set(pid, rec);
  V.stream.getTracks().forEach((t) => pc.addTrack(t, V.stream));
  pc.onicecandidate = (e) => { if (e.candidate) T.send({ t: "vsig", to: pid, data: { c: e.candidate } }); };
  pc.ontrack = (e) => { if (!rec.audio) { rec.audio = new Audio(); rec.audio.autoplay = true; rec.audio.muted = V.deaf; document.body.append(rec.audio); watch(pid, e.streams[0]); } rec.audio.srcObject = e.streams[0]; voiceRender(); };
  pc.onconnectionstatechange = () => { if (["failed", "closed"].includes(pc.connectionState)) { rec.audio?.remove(); V.peers.delete(pid); voiceRender(); } };
  if (initiator) pc.createOffer().then((o) => pc.setLocalDescription(o)).then(() => T.send({ t: "vsig", to: pid, data: { d: pc.localDescription } })).catch(() => {});
  return rec;
}
function voicePeers(list) { if (V.room) for (const pid of list) if (!V.peers.has(pid)) mkPeer(pid, true); }
async function voiceSig(from, data) {
  if (!V.room || !data) return;
  try {
    let rec = V.peers.get(from);
    if (data.d) {
      if (data.d.type === "offer") { if (rec) { try { rec.pc.close(); } catch {} V.peers.delete(from); } rec = mkPeer(from, false); await rec.pc.setRemoteDescription(data.d); for (const c of rec.pending.splice(0)) await rec.pc.addIceCandidate(c); const a = await rec.pc.createAnswer(); await rec.pc.setLocalDescription(a); T.send({ t: "vsig", to: from, data: { d: rec.pc.localDescription } }); }
      else if (rec) { await rec.pc.setRemoteDescription(data.d); for (const c of rec.pending.splice(0)) await rec.pc.addIceCandidate(c); }
    } else if (data.c && rec) { rec.pc.remoteDescription ? await rec.pc.addIceCandidate(data.c) : rec.pending.push(data.c); }
  } catch {}
}
function voiceUI() {
  if (!V.room) return; if (!V.ui) { V.ui = el("div", "vcall"); document.body.append(V.ui); } V.ui.classList.remove("mini"); voiceRender();
}
function voiceRender() {
  const u = V.ui; if (!u || !V.room) return; u.textContent = "";
  const head = el("div", "vc-head"); head.append(el("b", null, V.room), el("span", null, (S.voice?.[V.room] || []).length + " in call"));
  const min = el("button", "vc-x", "–"); min.title = "Minimise"; min.onclick = () => { u.classList.toggle("mini"); }; head.append(min); u.append(head);
  const grid = el("div", "vc-grid"), ids = S.voice?.[V.room] || [S.you?.pid];
  for (const pid of ids) {
    const p = personOf(pid) || (pid === S.you?.pid ? S.you : { pid, name: "…" }), t = el("div", "vc-tile" + (V.speaking.has(pid) ? " speak" : ""));
    t.append(avatarEl(p, "lg"), el("span", "vc-name", (pid === S.you?.pid ? "You" : p.name) + (pid === S.you?.pid && V.muted ? " 🔇" : ""))); grid.append(t);
  }
  u.append(grid);
  const bar = el("div", "vc-bar"), b = (t, fn, cls, tip) => { const x = el("button", "vc-b " + (cls || ""), t); x.type = "button"; x.title = tip; x.onclick = fn; bar.append(x); };
  b(V.muted ? "Unmute" : "Mute", voiceMute, V.muted ? "off" : "", "Microphone"); b(V.deaf ? "Undeafen" : "Deafen", voiceDeafen, V.deaf ? "off" : "", "Deafen"); b("Leave", () => voiceLeave(), "end", "Leave call");
  u.append(bar);
  const mb = $("btn-mic"); if (mb) mb.classList.toggle("muted", V.muted);
}
addEventListener("beforeunload", () => { try { voiceLeave(true); } catch {} });

/* ---------- modals ---------- */
const modal = $("modal");
function openModal(node) { modal.textContent = ""; modal.append(node); modal.classList.toggle("wide", !!node.dataset?.wide); if (!modal.open) modal.showModal(); }
modal.addEventListener("click", (e) => { if (e.target === modal && !modal.dataset.lock) modal.close(); });
modal.addEventListener("close", () => { delete modal.dataset.lock; });
modal.addEventListener("cancel", (e) => { if (modal.dataset.lock) e.preventDefault(); });
/* ---------- profile card, direct messages, private channels ---------- */
function profileCard(pid, anchor, known) {
  if (!pid) return;
  S.card = { pid, anchor, info: known || personOf(pid) || { pid, name: "…" } };
  drawCard(null);
  T?.send({ t: "whois", pid });
}
const BADGE_LABEL = { crown: "Owner", verified: "Verified", bot: "Bot" };
function setBanner(node, p) {
  const bg = bgOf(p.banner, "banner"), c = p.color || COLORS[0];
  node.style.backgroundColor = hexMix(c, -.5);
  if (bg) { node.style.backgroundImage = bg; node.style.backgroundSize = "cover"; node.style.backgroundPosition = "center"; }
  else node.style.background = p.banner || `linear-gradient(135deg,${c},#1b2140)`;
}
// The profile card: used for other people, for yourself, and as the live preview in the profile editor.
function profileCardNode(p, { online, full, preview } = {}) {
  const w = el("div", "pcard" + (preview ? " preview" : "")), ban = el("div", "pc-banner"); setBanner(ban, p); w.append(ban);
  const av = avatarEl(p, "lg", online ? "on" : "off"); av.classList.add("pc-av"); w.append(av);
  const body = el("div", "pc-body"), n = el("div", "pc-name"), nm = el("b", null, p.name || "…"); nm.style.color = p.color || ""; n.append(nm);
  const bd = badgeEl(p.badge); if (bd) n.append(bd);
  body.append(n, el("small", "pc-sub", [p.pronouns, p.status || (online ? "Online" : "Offline")].filter(Boolean).join(" • ")));
  if (BADGE_LABEL[p.badge]) { const chips = el("div", "pc-chips"); chips.append(el("span", "chip " + p.badge, BADGE_LABEL[p.badge])); body.append(chips); }
  const box = el("div", "pc-box"); box.append(el("h5", null, "About me"));
  const bio = el("p", "pc-bio"); if (full || preview) { if (p.bio) inline(p.bio, bio); else { bio.textContent = "No bio yet."; bio.classList.add("empty"); } } else bio.textContent = "Loading…";
  box.append(bio);
  if (p.joined) box.append(el("h5", null, "Member since"), el("p", "pc-since", new Date(p.joined).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" })));
  body.append(box); w.append(body); return w;
}
function drawCard(full) {
  const c = S.card; if (!c) return;
  const live = personOf(c.pid), p = { ...c.info, ...(live || {}), ...(full || {}) };
  if (c.pid === S.you?.pid) Object.assign(p, S.you);
  const online = full ? full.online : !!live?.online;
  const w = profileCardNode(p, { online, full: !!full });
  const row = el("div", "pc-btns"), btn = (t, fn, cls) => { const b = el("button", "btn " + (cls || ""), t); b.type = "button"; b.onclick = () => { closePop(); fn(); }; row.append(b); };
  if (c.pid === S.you?.pid) btn("Edit profile", () => profileModal(), "pri");
  else { btn("Message", () => T.send({ t: "dm", pid: c.pid }), "pri"); if (!input.disabled) btn("Mention", () => mention(p.name)); }
  w.querySelector(".pc-body").append(row);
  showPop(c.anchor?.isConnected ? c.anchor : null, w, { align: "left", cls: "pcard-pop" });
  S.card = c; pop.onclose = () => { S.card = null; };
}
function pickList(people, onPick, empty) {
  const list = el("div", "pick");
  if (!people.length) list.append(el("div", "none", empty));
  for (const m of people) { const b = el("button", "pick-row"); b.type = "button"; b.append(avatarEl(m, "sm", m.online ? "on" : "off"), el("span", null, m.name)); const bd = badgeEl(m.badge); if (bd) b.append(bd); b.onclick = () => onPick(m, b); list.append(b); }
  return list;
}
function newDmModal() {
  const w = el("div", "mbody"); w.append(el("h2", null, "New message"));
  const q = el("input"); q.type = "text"; q.placeholder = "Find someone"; q.autocomplete = "off"; q.spellcheck = false; q.setAttribute("aria-label", "Find someone");
  const box = el("div"); w.append(q, box);
  const draw = () => { const t = q.value.trim().toLowerCase(); box.replaceChildren(pickList(S.members.filter((m) => m.pid !== S.you?.pid && m.name.toLowerCase().includes(t)), (m) => { modal.close(); T.send({ t: "dm", pid: m.pid }); }, S.members.length > 1 ? "No one matches." : "No one else has joined yet.")); };
  q.oninput = draw; draw();
  const b = el("div", "btns"), c = el("button", "btn", "Cancel"); c.type = "button"; c.onclick = () => modal.close(); b.append(c); w.append(b);
  openModal(w); setTimeout(() => q.focus(), 40);
}
function newPrivModal() {
  const f = el("form"); f.append(el("h2", null, "New private channel"), el("p", null, `Only the people you add can see it. You can create up to ${MAX_PRIV}.`));
  const name = el("input"); name.type = "text"; name.maxLength = 24; name.required = true; name.placeholder = "for example: study-group"; name.autocomplete = "off"; name.spellcheck = false;
  const l = el("label", null, "Channel name"); l.append(name); f.append(l);
  const chosen = new Set();
  const pick = pickList(S.members.filter((m) => m.pid !== S.you?.pid), (m, b) => { if (chosen.has(m.pid)) chosen.delete(m.pid); else if (chosen.size < MAX_PRIV_MEMBERS - 1) chosen.add(m.pid); b.setAttribute("aria-pressed", String(chosen.has(m.pid))); b.classList.toggle("on", chosen.has(m.pid)); }, "No one else has joined yet. You can add people later.");
  const l2 = el("label", null, "Add people (optional)"); l2.append(pick); f.append(l2);
  const err = el("div", "err"); f.append(err);
  const btns = el("div", "btns"), c = el("button", "btn", "Cancel"); c.type = "button"; c.onclick = () => modal.close();
  const ok = el("button", "btn pri", "Create channel"); ok.type = "submit"; btns.append(c, ok); f.append(btns);
  f.onsubmit = (e) => { e.preventDefault(); if (name.value.replace(/[^a-z0-9]/gi, "").length < 2) { err.textContent = "Use at least 2 letters or numbers."; return; } T.send({ t: "newpriv", name: name.value, invite: [...chosen] }); modal.close(); };
  openModal(f); setTimeout(() => name.focus(), 40);
}
function manageModal() {
  const c = S.convs[S.ch]; if (c?.kind !== "private") return;
  const mine = c.owner === S.you?.pid;
  const w = el("div", "mbody"); w.append(el("h2", null, "#" + c.name), el("p", null, mine ? "You created this channel. Only its members can see it." : "Only its members can see this channel."));
  const list = el("div", "pick");
  for (const m of c.members) {
    const row = el("div", "pick-row static"), pm = personOf(m.pid, m);
    row.append(avatarEl(pm, "sm", pm.online ? "on" : "off"), el("span", null, pm.name + (m.pid === c.owner ? " · creator" : m.pid === S.you?.pid ? " · you" : "")));
    if (mine && m.pid !== S.you.pid) { const x = el("button", "btn danger", "Remove"); x.type = "button"; x.onclick = () => { T.send({ t: "kick", ch: c.id, pid: m.pid }); modal.close(); }; row.append(x); }
    list.append(row);
  }
  w.append(list);
  if (mine && c.members.length < MAX_PRIV_MEMBERS) {
    const others = S.members.filter((m) => !c.members.some((x) => x.pid === m.pid));
    if (others.length) { w.append(el("h3", null, "Add people")); w.append(pickList(others, (m) => { T.send({ t: "invite", ch: c.id, pid: m.pid }); modal.close(); }, "")); }
  }
  const b = el("div", "btns");
  const danger = el("button", "btn danger", mine ? "Delete channel" : "Leave channel"); danger.type = "button";
  danger.onclick = () => { if (!danger.dataset.sure) { danger.dataset.sure = 1; danger.textContent = mine ? "Click again to delete for everyone" : "Click again to leave"; return; } T.send({ t: mine ? "delpriv" : "leave", ch: c.id }); modal.close(); };
  const close = el("button", "btn pri", "Close"); close.type = "button"; close.onclick = () => modal.close(); b.append(danger, close); w.append(b);
  openModal(w);
}
$("btn-manage").onclick = manageModal;

function profileModal(first) {
  const cur = S.you || LS.get("profile") || {};
  const st = { name: cur.name || "", color: cur.color || COLORS[Math.floor(Math.random() * COLORS.length)], avatar: cur.avatar || "", banner: cur.banner || "",
    status: cur.status || "", pronouns: cur.pronouns || "", bio: cur.bio || "" };
  let busy = 0;
  const f = el("form", "pe" + (first ? " first" : "")); if (!first) f.dataset.wide = "1";
  const main = el("div", "pe-main"), side = el("div", "pe-side"), cropHost = el("div", "pe-crop");
  main.append(el("h2", null, first ? "Welcome to HALO Chat" : "Edit your profile"), el("p", null, first ? "Pick a name so people know who you are. You can add a photo, banner and bio after you join." : "This is how you appear to everyone in the chat."));
  const lab = (t, node, extra) => { const l = el("label", null, t); if (extra) l.append(extra); l.append(node); return l; };
  const input1 = (value, max, ph) => { const i = el("input"); i.type = "text"; i.maxLength = max; i.value = value; i.placeholder = ph; i.autocomplete = "off"; i.spellcheck = false; return i; };
  const name = input1(st.name, 20, "Display name"); name.required = true;
  const prev = el("div", "pe-prev");
  const redraw = () => { prev.replaceChildren(profileCardNode({ ...st, name: st.name.trim() || "Your name", badge: S.you?.badge || "", joined: S.you?.joined }, { online: true, preview: true })); };
  const sw = el("div", "sw"), avs = el("div", "avs");
  const drawSw = () => { sw.textContent = ""; for (const c of COLORS) { const b = el("button"); b.type = "button"; b.style.background = c; b.setAttribute("aria-label", "Colour " + c); b.setAttribute("aria-pressed", String(c === st.color)); b.onclick = () => { st.color = c; drawSw(); drawAv(); redraw(); }; sw.append(b); } };
  const drawAv = () => {
    avs.textContent = "";
    for (const a of AVATARS) {
      const btn = el("button"); btn.type = "button"; btn.setAttribute("aria-label", a ? "Avatar " + a : "Letter avatar"); btn.setAttribute("aria-pressed", String(a === st.avatar));
      if (a) btn.style.backgroundImage = `url(/img/chat/${a}.png)`; else { btn.style.background = `linear-gradient(145deg,${hexMix(st.color, .3)},${st.color} 55%,${hexMix(st.color, -.4)})`; btn.textContent = (st.name || "?").charAt(0).toUpperCase(); }
      btn.onclick = () => { st.avatar = a; drawAv(); drawPics(); redraw(); }; avs.append(btn);
    }
  };
  name.addEventListener("input", () => { st.name = name.value; drawAv(); drawPics(); redraw(); });
  main.append(lab("Display name", name));

  // --- picture + banner uploads (after joining) ---
  const pics = el("div", "pe-pics"), save = el("button", "btn pri", first ? "Join the chat" : "Save changes"); save.type = "submit";
  const setBusy = (d) => { busy += d; save.disabled = busy > 0; save.textContent = busy > 0 ? "Uploading…" : first ? "Join the chat" : "Save changes"; };
  async function putImage(kind, blob) {
    setBusy(1);
    try {
      if (T instanceof WsTransport) { const r = await xhrUpload(blob, kind + (blob.type === "image/gif" ? ".gif" : ".jpg"), {}, () => {}, kind); st[kind] = "img:" + r.id; }
      else st[kind] = await blobToDataURL(blob);
    } catch (e) { toast(UP_ERR[e.code] || "The upload failed. Check your connection and try again."); }
    finally { setBusy(-1); drawPics(); redraw(); }
  }
  function chooseImage(kind) {
    const inp = el("input"); inp.type = "file"; inp.accept = "image/png,image/jpeg,image/webp,image/gif";
    inp.onchange = async () => {
      const file = inp.files[0]; if (!file) return;
      if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) return toast("Pick a PNG, JPEG, WebP or GIF picture.");
      if (file.size > MAX_PICK) return toast("That picture is too big. Pick one under 25 MB.");
      const local = !(T instanceof WsTransport); let blob = null;
      if (file.type === "image/gif" && !local && file.size <= GIF_DIRECT_MAX) blob = file;   // animated pictures are kept as they are
      else {
        const [w, h] = SIZES[kind][local ? "local" : "live"], c = openCropper(file, { w, h, round: kind === "avatar" });
        cropHost.replaceChildren(c.el); f.classList.add("cropping");
        blob = await c.done; cropHost.replaceChildren(); f.classList.remove("cropping");
      }
      if (blob) await putImage(kind, blob);
    };
    inp.click();
  }
  const drawPics = () => {
    pics.textContent = "";
    const ban = el("div", "pe-ban"); setBanner(ban, st);
    const bb = el("button", "pe-ban-btn", "Change banner"); bb.type = "button"; bb.prepend(ico("image")); bb.onclick = () => chooseImage("banner"); ban.append(bb);
    const av = avatarEl({ ...st, name: st.name || "?" }, "lg"); av.classList.add("pe-av");
    const ab = el("button", "pe-av-btn"); ab.type = "button"; ab.setAttribute("aria-label", "Change profile picture"); ab.append(ico("image")); ab.onclick = () => chooseImage("avatar");
    const avWrap = el("div", "pe-av-wrap"); avWrap.append(av, ab);
    const acts = el("div", "pe-acts");
    const mk = (t, fn, cls) => { const b = el("button", "btn sm " + (cls || ""), t); b.type = "button"; b.onclick = fn; return b; };
    acts.append(mk("Upload picture", () => chooseImage("avatar"), "pri"));
    if (isImgRef(st.avatar) || st.avatar.startsWith("data:")) acts.append(mk("Remove picture", () => { st.avatar = ""; drawAv(); drawPics(); redraw(); }));
    if (st.banner && !BANNERS.includes(st.banner)) acts.append(mk("Remove banner", () => { st.banner = ""; drawPics(); redraw(); }));
    const hd = el("div", "pe-head"); hd.append(avWrap, acts);
    const gr = el("div", "sw bans"); for (const g of BANNERS) { const b = el("button"); b.type = "button"; b.style.background = g || "#2b3350"; b.setAttribute("aria-pressed", String(g === st.banner)); b.setAttribute("aria-label", g ? "Banner colour" : "No banner"); b.onclick = () => { st.banner = g; drawPics(); redraw(); }; gr.append(b); }
    pics.append(ban, hd, el("span", "pe-sub", "Or pick a banner colour"), gr);
  };
  if (!first) { main.append(pics); drawPics(); }

  if (!first) {
    const status = input1(st.status, 24, "Online"); status.oninput = () => { st.status = status.value; redraw(); };
    const pron = input1(st.pronouns, 20, "they/them"); pron.oninput = () => { st.pronouns = pron.value; redraw(); };
    const two = el("div", "pe-two"); two.append(lab("Status", status), lab("Pronouns", pron)); main.append(two);
    const bio = el("textarea"); bio.rows = 4; bio.maxLength = MAX_BIO; bio.value = st.bio; bio.placeholder = "Tell people about yourself. **bold**, *italic* and links work."; bio.autocomplete = "off";
    const cnt = el("small", "pe-count", `${bio.value.length}/${MAX_BIO}`);
    bio.oninput = () => { st.bio = bio.value; cnt.textContent = `${bio.value.length}/${MAX_BIO}`; redraw(); };
    main.append(lab("About me", bio, cnt));
  }
  drawSw(); drawAv();
  main.append(lab("Name colour", sw), lab(first ? "Avatar" : "Or use a built-in avatar", avs));
  const adv = el("details"); adv.append(el("summary", null, "Owner key (optional)")); const key = el("input"); key.type = "password"; key.autocomplete = "off"; key.placeholder = "Only if you run this site"; key.value = LS.get("key", ""); adv.append(key); if (!DEMO) main.append(adv);
  const err = el("div", "err"); main.append(err);
  const btns = el("div", "btns"); if (!first) { const c = el("button", "btn", "Cancel"); c.type = "button"; c.onclick = () => modal.close(); btns.append(c); }
  btns.append(save); main.append(btns);
  if (!first) { side.append(el("h3", "pe-cap", "Preview"), prev); } else { side.append(prev); }
  redraw();
  f.append(main, side, cropHost);
  f.onsubmit = (e) => {
    e.preventDefault(); if (busy) return; const n = name.value.replace(/\s+/g, " ").trim();
    if (n.length < 2) { err.textContent = "Names need at least 2 characters."; name.focus(); return; }
    const p = { name: n, color: st.color, avatar: st.avatar, status: st.status.trim() };
    if (!first) { p.bio = st.bio.trim(); p.pronouns = st.pronouns.trim(); p.banner = st.banner; }
    const k = key.value.trim(); const keyChanged = !DEMO && k !== LS.get("key", ""); LS.set("key", k);
    LS.set("profile", p); modal.close();
    if (first) { startSession(); } else if (keyChanged) { pendingProfile = p; T.hello(); } else T.send({ t: "profile", ...p });
  };
  if (first) modal.dataset.lock = "1";
  openModal(f); setTimeout(() => name.focus(), 40);
}
function helpModal() {
  const w = el("div", "mbody"); w.append(el("h2", null, "HALO Chat help"));
  const l = el("div", "help-list");
  const line = (k, t) => { const d = el("div"); d.append(el("span", "kbd", k), " " + t); l.append(d); };
  line("Enter", "send · Shift+Enter for a new line"); line("Ctrl K", "search this channel"); line("↑", "reply to your last message"); line("Esc", "close menus or cancel a reply");
  line("**bold**", "bold text"); line("*italic*", "italic text"); line("||spoiler||", "hidden until clicked"); line("`code`", "inline code"); line("@name", "mention someone");
  w.append(l, el("p", null, "Be kind. Don't share personal information. Messages in a shared room can be seen by everyone."));
  const b = el("div", "btns"), c = el("button", "btn pri", "Got it"); c.onclick = () => modal.close(); b.append(c); w.append(b); openModal(w);
}

/* ---------- transports ---------- */
function helloData() {
  const p = LS.get("profile", {});
  return { t: "hello", secret: S.secret, name: p.name, color: p.color, avatar: p.avatar, status: p.status, key: LS.get("key", "") || undefined, seen: S.seen };
}
class WsTransport {
  constructor() { this.tries = 0; this.opened = false; this.gen = 0; }
  connect() {
    return new Promise((resolve) => {
      let done = false; const fin = (ok) => { if (!done) { done = true; resolve(ok); } };
      const gen = ++this.gen;
      try { this.ws = new WebSocket((location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/api/chat"); } catch { fin(false); return; }
      const ws = this.ws;
      const t = setTimeout(() => { if (this.gen === gen && !this.opened) { try { ws.close(); } catch {} fin(false); } }, 5000);
      ws.onopen = () => {
        if (this.gen !== gen) return;
        clearTimeout(t); this.opened = true; this.tries = 0;
        this.hello();
        clearInterval(this.ping);
        this.ping = setInterval(() => { try { if (this.ws === ws && ws.readyState === 1) ws.send("ping"); } catch {} }, 25000);
        fin(true);
      };
      ws.onmessage = (e) => { if (this.gen !== gen) return; if (e.data === "pong") return; try { onMsg(JSON.parse(e.data)); } catch {} };
      ws.onclose = () => {
        if (this.gen !== gen) return;
        clearInterval(this.ping); clearTimeout(t); fin(false);
        if (this.opened) this.retry();
      };
      ws.onerror = () => {};
    });
  }
  retry() {
    setState("reconnecting");
    this.opened = false;
    const d = Math.min(15000, 1000 * 2 ** this.tries++) + Math.random() * 500;
    setTimeout(() => {
      this.connect().then((ok) => { if (!ok && !this.opened) this.retry(); });
    }, d);
  }
  hello() { this.send(helloData()); }
  send(o) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(o)); else if (o.t !== "typing") toast("You're offline. Reconnecting…"); }
}
class LocalTransport {
  constructor() {
    this.store = new MemoryStore(DEMO ? {} : LS.get("local", {}));
    if (!DEMO) { let t; this.store.onChange = () => { clearTimeout(t); t = setTimeout(() => LS.set("local", this.store.snapshot()), 400); }; }
    this.me = { got: [], gone: false, info: null, send: (o) => queueMicrotask(() => onMsg(o)) };
    this.peers = [this.me];
    this.core = new ChatCore({ store: this.store, ownerKey: "local-room", ownerBadge: DEMO, peers: () => this.peers });
  }
  async connect() { if (DEMO) await demoSeed(this); await this.hello(); return true; }
  async hello() { const h = helloData(); h.key = "local-room"; if (DEMO) { h.name = "YahiaZaki"; h.avatar = "halo"; h.status = "Playing HALO OS"; h.color = COLORS[0]; h.seen = {}; } await this.core.hello(this.me, h); }
  send(o) { if (o.t === "typing") return; this.core.handle(this.me, o).catch(() => {}); }
}
async function demoSeed(tr) {
  const today = new Date(); today.setSeconds(0, 0);
  const at = (h, m) => { const d = new Date(today); d.setHours(h, m, 0, 0); return d.getTime(); };
  const mk = (pid, name, avatar, badge, color = COLORS[0]) => ({ pid, name, avatar, badge, color, status: "", seen: Date.now(), owner: badge === "crown" });
  S.secret = S.secret || "demo-secret-demo-secret-1234";
  const mePid = await publicId(S.secret);
  const U = { me: mk(mePid, "YahiaZaki", "halo", "crown"), nova: mk("d-nova", "Nova", "nova", "verified"), gp: mk("d-gp", "GamingPro", "gamingpro", "crown"), dr: mk("d-dr", "Dreamer", "dreamer", ""), lg: mk("d-lg", "Legend", "legend", ""), u1: mk("d-u1", "User123", "user123", "") };
  U.lg.seen = U.u1.seen = Date.now() - 36e5;
  for (const u of Object.values(U)) await tr.store.saveUser(u);
  await tr.store.setMeta("seeded", 1);
  const likes = (n, ...extra) => [...extra, ...Array.from({ length: n - extra.length }, (_, i) => "x" + i)];
  const add = (id, ch, u, ts, text, over = {}) => tr.store.add({ id: String(ts).padStart(13, "0") + id, ch, ts, pid: u.pid, name: u.name, color: u.color, avatar: u.avatar, badge: u.badge, text, reply: null, embed: null, re: {}, ...over });
  await add("a", "general", U.me, at(21, 41), "Welcome to HALO OS! 👑\nThis is the new chat UI, now fully like Discord!", { re: { "💙": likes(128) } });
  await add("b", "general", U.nova, at(21, 42), "Looks amazing fr! 😍", { re: { "💙": likes(42) } });
  await add("c", "general", U.gp, at(21, 43), "", { badge: "bot", embed: { title: "HALO OS Update", head: "Version 2.0.0 is now live!", items: ["New UI improvements", "Discord-like chat", "More wallpapers"], link: { label: "View Details" }, art: "update" } });
  await add("d", "general", U.dr, at(21, 45), "This chat is so clean 🔥", { re: { "💙": likes(5) } });
  tr.peers.push(...[U.nova, U.gp, U.dr].map((u) => ({ gone: false, info: { pid: u.pid, name: u.name, color: u.color, avatar: u.avatar, status: "", badge: u.badge }, send() {} })));
  const orig = tr.core.hello.bind(tr.core); // keep the sidebar badges from the design preview
  S.unread = { announcements: 2, updates: 1, general: 12 }; S.mention = { announcements: true, general: true };
  tr.core.hello = orig;
}

let T = null;
function setState(mode) {
  S.mode = mode; const n = $("note");
  if (mode === "reconnecting") { n.className = "banner-note"; n.textContent = "Connection lost. Reconnecting…"; n.hidden = false; }
  else if (mode === "local") { n.className = "banner-note"; n.hidden = DEMO; n.textContent = "Live chat isn't reachable from here, so this is a private room on your device. Others can't see these messages."; }
  else n.hidden = true;
}
function onMsg(d) {
  switch (d.t) {
    case "ready": {
      S.you = d.you; S.members = d.members; S.nameRe = null; setState(T instanceof LocalTransport ? "local" : "live");
      S.upMax = d.upMax || 0; S.convs = {};
      for (const c of d.convs || []) {
        S.convs[c.id] = { id: c.id, kind: c.kind, name: c.name, owner: c.owner, members: c.members };
        S.msgs[c.id] = c.msgs; S.more[c.id] = c.msgs.length >= SYNC;
        if (!DEMO) { S.unread[c.id] = c.id === S.ch && S.visible ? 0 : c.unread; S.mention[c.id] = c.id === S.ch && S.visible ? false : c.mention; }
      }
      if (!convOf(S.ch)) S.ch = "general";
      for (const [ch, v] of Object.entries(d.chans)) {
        S.msgs[ch] = v.msgs; S.more[ch] = v.msgs.length >= SYNC;
        if (!DEMO) { S.unread[ch] = ch === S.ch && S.visible ? 0 : v.unread; S.mention[ch] = ch === S.ch && S.visible ? false : v.mention; }
      }
      renderMe(); renderMembers(); renderChans(); renderHead(); renderAll(); toBottom(); markSeen(); notifyParent(); restoreDraft(); renderAtt();
      if (pendingProfile) { T.send({ t: "profile", ...pendingProfile }); pendingProfile = null; }
      break;
    }
    case "you": { const was = looksSig([S.you || {}]); S.you = d.you; S.nameRe = null; renderMe(); renderHead(); renderMembers(); if (looksSig([S.you]) !== was) refreshAuthors(); break; }
    case "presence": { const was = looksSig(S.members); S.members = d.members; S.nameRe = null; renderMembers(); renderChans(); renderHead(); if (looksSig(S.members) !== was) refreshAuthors(); break; }
    case "conv": {
      const c = d.conv, known = !!S.convs[c.id];
      S.convs[c.id] = { id: c.id, kind: c.kind, name: c.name, owner: c.owner, members: c.members };
      if (c.msgs && !S.msgs[c.id]) { S.msgs[c.id] = c.msgs; S.more[c.id] = c.msgs.length >= SYNC; }
      if (!known && !d.open && c.kind === "private") { const l = c.msgs?.[c.msgs.length - 1]; if (l) { S.seen[c.id] = l.id; LS.set("seen", S.seen); } toast(`You were added to #${c.name}.`); }
      renderChans();
      if (d.open) openChannel(c.id); else if (c.id === S.ch) renderHead();
      break;
    }
    case "convgone": {
      const was = S.convs[d.id];
      delete S.convs[d.id]; delete S.msgs[d.id]; delete S.unread[d.id]; delete S.mention[d.id]; delete S.more[d.id];
      if (S.ch === d.id) openChannel("general"); else renderChans();
      toast(d.why === "removed" ? `You were removed from #${was?.name}.` : d.why === "deleted" ? `#${was?.name} was deleted.` : `You left #${was?.name}.`);
      notifyParent(); break;
    }
    case "voice": S.voice = d.rooms || {}; renderChans(); voiceRender(); break;
    case "vpeers": voicePeers(d.peers || []); break;
    case "vsig": voiceSig(d.from, d.data); break;
    case "whois": if (S.card?.pid === d.p.pid) drawCard(d.p); break;
    case "msg": addMsg(d.m, true); break;
    case "react": patchMsg(d.ch, d.id, (m) => (m.re = d.re || {})); break;
    case "edit": patchMsg(d.ch, d.id, (m) => { m.text = d.text; m.edited = d.edited; m.sticker = !!d.sticker; }); break;
    case "pin": patchMsg(d.ch, d.id, (m) => (m.pin = !!d.pin)); break;
    case "del": {
      const l = S.msgs[d.ch];
      if (l) { const i = l.findIndex((m) => m.id === d.id); if (i >= 0) l.splice(i, 1); }
      if (S.reply?.id === d.id) { S.reply = null; renderReply(); }
      if (d.ch === S.ch) {
        const n = $("msgs").querySelector(`[data-id="${CSS.escape(d.id)}"]`);
        if (n) {
          const next = n.nextElementSibling, prev = n.previousElementSibling;
          n.remove();
          // rebuild neighbors so continued-message styling stays correct after a mid-thread delete
          if (next?.classList.contains("msg") || prev?.classList.contains("msg")) renderAll();
          if (S.stick) toBottom();
        }
      }
      break;
    }
    case "clear": S.msgs[d.ch] = []; S.more[d.ch] = false; if (d.ch === S.ch) renderAll(); break;
    case "history": {
      if (d.ch === S.ch) S.loading = false;
      const list = (S.msgs[d.ch] ||= []);
      const fresh = (d.msgs || []).filter((m) => m?.id && !list.some((x) => x.id === m.id));
      list.unshift(...fresh);
      S.more[d.ch] = !!(d.more && fresh.length > 0);
      if (d.ch === S.ch) {
        const b = $("msgs"), h = b.scrollHeight, t = b.scrollTop;
        renderAll();
        b.scrollTop = t + (b.scrollHeight - h);
      }
      break;
    }
    case "pins": showPins(d.msgs); break;
    case "typing": { S.typing.set(d.pid, { name: d.name, ch: d.ch, until: Date.now() + 5000 }); renderTyping(); break; }
    case "notice": toast(d.text); break;
    case "err":
      if (d.code === "no-user" && S.card) { drawCard({ bio: "" }); break; }
      toast({ "not-owner": "Only the channel's creator can do that.", "owner-stays": "The creator can't leave. Delete the channel instead.", "no-user": "That person isn't available.", limit: "You've reached the limit for that.", "bad-name": "Use at least 2 letters or numbers for the name.", "bad-file": "That upload couldn't be attached. Try uploading it again.",  readonly: "That channel is read-only.", slow: "Slow down a little.", dup: "You just sent that.", "no-channel": "Unknown channel.", server: "Something went wrong. Try again.", "bad-secret": "Couldn't sign you in. Reload and try again." }[d.code] || "Something went wrong."); break;
  }
}
function renderTyping() {
  const now = Date.now();
  for (const [pid, t] of S.typing) if (t.until <= now) S.typing.delete(pid);
  const names = [...S.typing.values()].filter((t) => t.ch === S.ch).map((t) => t.name);
  const box = $("typing"); box.textContent = "";
  if (!names.length) return;
  const b = (n) => Object.assign(el("b"), { textContent: n });
  if (names.length === 1) box.append(b(names[0]), " is typing…");
  else if (names.length === 2) box.append(b(names[0]), " and ", b(names[1]), " are typing…");
  else box.append("Several people are typing…");
}
setInterval(renderTyping, 1500);

/* ---------- boot ---------- */
async function startSession() {
  setState("connecting");
  if (DEMO || FORCE_LOCAL) { T = new LocalTransport(); await T.connect(); return; }
  const ws = new WsTransport(); T = ws;
  if (!(await ws.connect())) { try { ws.ws?.close(); } catch {} T = new LocalTransport(); await T.connect(); }
}
function boot() {
  S.secret = LS.get("secret", null);
  if (!S.secret) { const a = new Uint8Array(24); crypto.getRandomValues(a); S.secret = [...a].map((x) => x.toString(16).padStart(2, "0")).join(""); LS.set("secret", S.secret); }
  $("wall").style.backgroundImage = `url("${sceneURL({ w: 1600, h: 900, seed: 11, mode: "wall" })}")`;
  $("banner-img").src = sceneURL({ w: 640, h: 200, seed: 3, mode: "banner" });
  applyBell(); applyMembers(); applyVolume(); renderChans(); renderHead();
  if (DEMO) { startSession(); return; }
  if (!LS.get("profile", null)) profileModal(true); else startSession();
}

/* ---------- taskbar + rail ---------- */
function go(target, extra) {
  if (target === "chat") { toast("You're in HALO Chat."); return; }
  if (target === "music") return toParent({ go: "url", url: "https://music.youtube.com" }), inFrame || window.open("https://music.youtube.com", "_blank", "noopener");
  if (target === "video") return toParent({ go: "url", url: "https://www.youtube.com" }), inFrame || window.open("https://www.youtube.com", "_blank", "noopener");
  if (inFrame) toParent({ go: target, ...extra }); else if (target === "home" || target === "newtab") location.href = "/";
  else toast("Open HALO to use this.");
}
for (const b of document.querySelectorAll("[data-go]")) b.addEventListener("click", () => go(b.dataset.go));
let installEvt; addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; });
for (const b of document.querySelectorAll("[data-act]")) b.addEventListener("click", () => {
  if (b.dataset.act === "newroom") newPrivModal();
  if (b.dataset.act === "install") { if (installEvt) { installEvt.prompt(); installEvt = null; } else toast("Use your browser menu → Add to Home Screen."); }
});
$("tb-search").onsubmit = (e) => { e.preventDefault(); const q = $("tb-q").value.trim(); if (!q) return; $("tb-q").value = ""; if (inFrame) toParent({ go: "search", q }); else window.open("https://duckduckgo.com/?q=" + encodeURIComponent(q), "_blank", "noopener"); };
function applyVolume() { $("tray-vol").replaceChildren(ico(S.sound ? "volume" : "volume-x")); }
$("tray-vol").onclick = () => { S.sound = !S.sound; LS.set("sound", S.sound); applyVolume(); toast(S.sound ? "Chat sounds on" : "Chat sounds off"); };
function tick() {
  const d = new Date(); $("clock-t").textContent = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  $("clock-d").textContent = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
}
tick(); setInterval(tick, 15000);
function net() { $("tray-wifi").replaceChildren(Object.assign(document.createElementNS("http://www.w3.org/2000/svg", "use"), {})); $("tray-wifi").firstChild.setAttribute("href", navigator.onLine ? "#i-wifi" : "#i-wifi-off"); }
addEventListener("online", net); addEventListener("offline", net); net();
if (navigator.getBattery) navigator.getBattery().then((b) => { $("tray-batt").style.display = ""; $("tray-batt").parentElement.title = ""; }).catch(() => {}); else $("tray-batt").style.display = "none";

// The browser shell tells us when this tab is on screen, so unread counts stay honest while it is hidden.
addEventListener("message", (e) => {
  if (e.origin !== location.origin || !e.data?.halo) return;
  if ("visible" in e.data) { S.visible = !!e.data.visible; if (S.visible) { markSeen(); if (S.stick) toBottom(); } }
  if (e.data.channel && chanOf(e.data.channel)) openChannel(e.data.channel);
});
document.addEventListener("visibilitychange", () => { if (!inFrame) { S.visible = document.visibilityState === "visible"; if (S.visible) markSeen(); } });
boot();
