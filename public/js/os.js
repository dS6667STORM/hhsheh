// HALO OS window manager: desktop icons, Start menu, taskbar, and the windows themselves.
// Geometry and saved-layout rules live in os-layout.js (unit-tested). os-shell.js adds wallpapers, themes, the
// right-click menu and the lock screen on top of this.
import { BAR, clampRect, cascadeRect, snapZone, snapRect, resizeRect, isDoubleTap, serializeLayout, sanitizeLayout } from "/js/os-layout.js";
import { read, write } from "/js/os-store.js";

export const VERSION = "8.0";
export const APPS = [["Browser", "🌐", "/?app=browser"], ["Games", "🎮", "/?app=games"], ["Casino", "♛", "/casino"], ["Chat", "💬", "/chat"], ["Cinema", "🎬", "/?app=cinema"], ["AI", "✦", "/ai"], ["Music", "🎵", "/?app=music"], ["Bookmarks", "★", "/?app=bookmarks"], ["History", "🕘", "/?app=history"], ["Privacy", "🛡", "/?app=privacy"], ["Settings", "⚙", "/?app=settings"], ["Files", "📁", "/files"], ["Terminal", "⌨", "/terminal"], ["Explorer", "📁", "/explorer.html", "▰", "#f6c445,#c98a12"], ["YouTube", "", "/?app=browser&go=" + encodeURIComponent("https://youtube.com"), "▶", "#e5383b,#8e1b2f"],["Discord", "", "/?app=browser&go=" + encodeURIComponent("https://discord.com/app"), "☺", "#6674f4,#343b9c"],["Spotify", "", "/?app=browser&go=" + encodeURIComponent("https://open.spotify.com"), "≋", "#22b45a,#0d5c33"],["Netflix", "", "/?app=browser&go=" + encodeURIComponent("https://netflix.com"), "▮", "#b3202a,#2a0a10"],["Roblox", "", "/?app=browser&go=" + encodeURIComponent("https://roblox.com"), "◆", "#8b93a7,#3c4254"],["Minecraft", "", "/?app=browser&go=" + encodeURIComponent("https://minecraft.net"), "▦", "#5c9e3f,#6b4a2b"],["Steam", "", "/?app=browser&go=" + encodeURIComponent("https://store.steampowered.com"), "⚙︎", "#2a6f9e,#0d2137"]];
export const icon = (name, size) => { const a = APPS.find((x) => x[0] === name); return a?.[3] ? `<b class="tile" style="--s:${size || 40}px;background:linear-gradient(145deg,${a[4]})">${a[3]}</b>` : haloIcon(name, size); };
const NAMES = APPS.map((a) => a[0]);
const DIRS = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

const $ = (s) => document.querySelector(s);
const make = (tag, html, props = {}) => Object.assign(document.createElement(tag), { innerHTML: html, ...props });
const narrow = () => matchMedia("(max-width:700px)").matches; // phones: CSS makes every window full screen

const desk = $("#desk"), menu = $("#menu"), footer = $("footer"), tasks = $("#tasks"), snapBox = $("#snap");
const open = {};
let z = 0, cascade = 0, DOCK = 66, lastTap = null;

// The dock is whatever the taskbar really occupies (it grows with the iPhone home-indicator inset), so windows,
// maximise and snap all use the same number. It is also published as --dock for the CSS.
function syncDock() {
  DOCK = Math.round(innerHeight - footer.getBoundingClientRect().top + 6);
  document.documentElement.style.setProperty("--dock", DOCK + "px");
}
const view = () => [innerWidth, innerHeight, DOCK];
const fit = (r) => clampRect(r, ...view());

// ---- saving ------------------------------------------------------------------------------------------------
// Positions are saved (debounced) whenever something changes, and flushed when the tab goes to the background,
// which on iOS is the last reliable moment before the page can be discarded.
let timer = 0;
const ordered = () => Object.values(open).sort((p, q) => p.z - q.z);
function flush() {
  clearTimeout(timer);
  const list = ordered();
  write("layout", serializeLayout(list, list.filter((a) => !a.min).at(-1)?.name));
}
const save = () => { clearTimeout(timer); timer = setTimeout(flush, 150); };
addEventListener("pagehide", flush);
document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });

export const restoreOn = () => read("restore") !== "0";
export const setRestore = (on) => { write("restore", on ? "1" : "0"); };

// ---- window state ------------------------------------------------------------------------------------------
function place(a) {
  Object.assign(a.win.style, { left: a.rect.x + "px", top: a.rect.y + "px", width: a.rect.w + "px", height: a.rect.h + "px" });
}
function paint(a) {
  const full = a.max || !!a.snap;
  a.win.classList.toggle("max", a.max);
  a.win.classList.toggle("snap", !!a.snap);
  a.maxBtn.textContent = full ? "❐" : "▢";
  a.maxBtn.setAttribute("aria-label", full ? "Restore" : "Maximize");
  place(a);
}
const isFront = (a) => !a.win.hidden && a.task.classList.contains("on");
// A window restored minimised stays unloaded until it is first shown. While a frame loads it is "settling": apps such as
// Terminal focus their own input on load, and that must not pull a background window in front of the one you opened last.
function load(a) {
  if (a.loaded) return;
  a.loaded = true;
  a.settling = true;
  const done = () => { a.settling = false; };
  a.frame.addEventListener("load", () => setTimeout(done, 600), { once: true });
  setTimeout(done, 10000);
  a.frame.src = a.url;
}

function renumber() { z = 0; for (const a of ordered()) a.win.style.zIndex = a.z = ++z; }
function front(a) {
  a.min = false;
  a.win.hidden = false;
  load(a);
  if (z > 50000) renumber(); // the taskbar sits at 100000; never let windows climb over it
  a.win.style.zIndex = a.z = ++z;
  for (const x of Object.values(open)) x.task.classList.toggle("on", x === a);
  save();
}
function focusNext() {
  const next = Object.values(open).filter((x) => !x.min).sort((p, q) => q.z - p.z)[0];
  if (next) front(next);
}
function minimize(a) {
  a.min = true;
  a.win.hidden = true;
  a.task.classList.remove("on");
  focusNext();
  save();
}
function close(a) {
  a.win.remove();
  a.task.remove();
  delete open[a.name];
  focusNext();
  save();
}

// A maximised or snapped window goes back to the free-floating rectangle it had before.
function unfix(a) {
  if (a.prev) a.rect = fit(a.prev);
  a.prev = null; a.snap = null; a.max = false;
  paint(a);
  save();
}
function snapTo(a, zone) {
  if (zone === "max") { a.max = true; a.snap = null; }
  else {
    a.prev ||= { ...a.rect };
    a.snap = zone; a.max = false;
    a.rect = snapRect(zone, ...view());
  }
  paint(a);
  save();
}
const toggleMax = (a) => (a.max || a.snap ? unfix(a) : snapTo(a, "max"));

// Drag a maximised or snapped window by its title bar and it comes loose, with the grab point kept under the pointer.
function pullOut(a, px, py) {
  const cur = a.max ? { x: 0, y: 0, w: innerWidth, h: innerHeight - DOCK } : a.rect;
  const free = a.prev || a.rect;
  const frac = cur.w ? Math.min(Math.max((px - cur.x) / cur.w, 0), 1) : 0.5;
  a.max = false; a.snap = null; a.prev = null;
  a.rect = fit({ ...free, x: px - frac * free.w, y: py - Math.min(Math.max(py - cur.y, 0), BAR / 2) });
  paint(a);
}

function showSnap(zone) {
  if (!zone) return snapBox.classList.remove("on");
  const r = snapRect(zone, ...view());
  Object.assign(snapBox.style, { left: r.x + "px", top: r.y + "px", width: r.w + "px", height: r.h + "px" });
  snapBox.classList.add("on");
}

function dragBar(a, e) {
  if (e.button > 0 || e.target.closest("button") || narrow()) return;
  const sx = e.clientX, sy = e.clientY;
  let dragging = false, ox = 0, oy = 0;
  a.bar.setPointerCapture(e.pointerId);
  const move = (m) => {
    if (!dragging) {
      if (Math.hypot(m.clientX - sx, m.clientY - sy) < 4) return; // a tap is not a drag (needed for double-tap to maximise)
      dragging = true;
      document.body.classList.add("drag");
      if (a.max || a.snap) pullOut(a, sx, sy);
      ox = sx - a.rect.x; oy = sy - a.rect.y;
    }
    a.rect = fit({ ...a.rect, x: m.clientX - ox, y: m.clientY - oy });
    place(a);
    showSnap(snapZone(m.clientX, m.clientY, innerWidth));
  };
  const end = (u) => {
    a.bar.removeEventListener("pointermove", move);
    a.bar.removeEventListener("pointerup", end);
    a.bar.removeEventListener("pointercancel", end);
    document.body.classList.remove("drag");
    showSnap(null);
    if (dragging) {
      const zone = u.type === "pointerup" ? snapZone(u.clientX, u.clientY, innerWidth) : null;
      if (zone) snapTo(a, zone); else save();
    } else if (u.type === "pointerup") {
      const tap = { a, t: u.timeStamp, x: u.clientX, y: u.clientY };
      if (lastTap?.a === a && isDoubleTap(lastTap, tap)) { lastTap = null; toggleMax(a); } else lastTap = tap;
    }
  };
  a.bar.addEventListener("pointermove", move);
  a.bar.addEventListener("pointerup", end);
  a.bar.addEventListener("pointercancel", end);
}

// Eight resize handles. Pointer events, so it works with a finger or Apple Pencil as well as a mouse (the old
// CSS `resize: both` handle does not exist on iOS Safari).
function dragHandle(a, dir, e) {
  if (e.button > 0 || a.max || narrow()) return;
  e.preventDefault();
  front(a);
  const handle = e.currentTarget, sx = e.clientX, sy = e.clientY, start = { ...a.rect };
  let started = false;
  handle.setPointerCapture(e.pointerId);
  const move = (m) => {
    if (!started) {
      if (Math.hypot(m.clientX - sx, m.clientY - sy) < 3) return;
      started = true;
      document.body.classList.add("drag");
      a.prev = null; a.snap = null; // resizing by hand replaces a snap
      paint(a);
    }
    a.rect = resizeRect(start, dir, m.clientX - sx, m.clientY - sy, ...view());
    place(a);
  };
  const end = () => {
    handle.removeEventListener("pointermove", move);
    handle.removeEventListener("pointerup", end);
    handle.removeEventListener("pointercancel", end);
    document.body.classList.remove("drag");
    if (started) save();
  };
  handle.addEventListener("pointermove", move);
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
}

// ---- launching ---------------------------------------------------------------------------------------------
export function launch(app, saved) {
  menu.hidden = true;
  const [name, , url] = app;
  if (open[name]) return front(open[name]);
  const win = make("div", `<div class="bar"><span>${icon(name, 14)} ${name}</span><button aria-label="Minimize">–</button><button aria-label="Maximize">▢</button><button class="c" aria-label="Close">✕</button></div><iframe title="${name}" allow="fullscreen; autoplay; clipboard-write; microphone; camera"></iframe>`, { className: "win" });
  win.setAttribute("role", "region");
  win.setAttribute("aria-label", name);
  const [minBtn, maxBtn, closeBtn] = win.querySelectorAll(".bar button");
  const task = make("button", icon(name, 24), { title: name, className: "open" });
  task.setAttribute("aria-label", name);
  const a = open[name] = { name, url, win, task, maxBtn, bar: win.querySelector(".bar"), frame: win.querySelector("iframe"), rect: null, prev: null, snap: null, max: false, min: false, loaded: false, settling: false, z: 0 };

  if (saved) {
    a.snap = saved.snap; a.max = saved.max; a.min = saved.min;
    a.prev = saved.prev && fit(saved.prev);
    a.rect = a.snap ? snapRect(a.snap, ...view()) : saved.rect ? fit(saved.rect) : cascadeRect(cascade++, ...view());
  } else a.rect = cascadeRect(cascade++, ...view());

  minBtn.onclick = () => minimize(a);
  maxBtn.onclick = () => toggleMax(a);
  closeBtn.onclick = () => close(a);
  task.onclick = () => (isFront(a) ? minimize(a) : front(a));
  win.onpointerdown = () => { if (!isFront(a)) front(a); };
  a.bar.onpointerdown = (e) => dragBar(a, e);
  for (const dir of DIRS) {
    const h = make("div", "", { className: "rz" });
    h.dataset.d = dir;
    h.onpointerdown = (e) => dragHandle(a, dir, e);
    win.append(h);
  }

  paint(a);
  desk.append(win);
  tasks.append(task);
  if (a.min) { win.hidden = true; a.z = ++z; win.style.zIndex = a.z; save(); } // restored minimised: no frame loaded yet
  else front(a);
}

// Put every open window back on a fresh cascade (the right-click menu's "Tidy windows").
export function tidy() {
  cascade = 0;
  for (const a of ordered()) { a.prev = null; a.snap = null; a.max = false; a.rect = cascadeRect(cascade++, ...view()); paint(a); }
  save();
}

function restore() {
  if (!restoreOn()) return;
  const saved = sanitizeLayout(read("layout"), NAMES);
  if (!saved) return;
  for (const s of saved.wins) launch(APPS.find((x) => x[0] === s.name), s);
  const f = saved.front && open[saved.front];
  if (f && !f.min) front(f);
}

// ---- boot --------------------------------------------------------------------------------------------------
// Terminal and any other app inside a window reach the OS through parent.haloOS, so it exists before any window is made.
window.haloOS = { version: VERSION, apps: NAMES, open(name) { const app = APPS.find((x) => x[0].toLowerCase() === String(name).toLowerCase()); if (app) launch(app); return !!app; } };

const DESK = ["Explorer", "Browser", "YouTube", "Discord", "Spotify", "Netflix", "Roblox", "Minecraft", "Steam", "Games", "Files", "Cinema", "Music", "Bookmarks", "History"];
const byName = (n) => APPS.find((a) => a[0] === n);
for (const [box, list] of [["#icons", DESK.map(byName)], ["#grid", [...DESK.slice(1, 9).map(byName), byName("Games"), byName("Settings"), ...APPS.filter((a) => !DESK.slice(1, 10).includes(a[0]) && a[0] !== "Settings")]]]) for (const app of list) $(box).append(make("button", `<i>${icon(app[0])}</i>${app[0]}`, { onclick: () => launch(app) }));
$("#start").innerHTML = haloIcon("Start");
$("#start").onclick = () => { menu.hidden = !menu.hidden; };

// Anything that is not the menu closes it, including clicks into a window's frame (the page loses focus then).
addEventListener("pointerdown", (e) => { if (!menu.hidden && !e.target.closest("#menu,#start,#find")) menu.hidden = true; }, true);
addEventListener("keydown", (e) => { if (e.key === "Escape") menu.hidden = true; });
addEventListener("dragstart", (e) => e.preventDefault()); // belt and braces with the img CSS rule: no native drag ghost from icons

// A click inside an app's frame never reaches this page as a pointer event, so "which window did you click" is read from
// document.activeElement. The page's blur event only fires the first time focus enters any frame; moving focus from one
// frame straight into another fires nothing at all (checked in Chromium), so it is also polled.
function syncFocus() {
  if (document.hidden || desk.inert) return; // inert = the lock screen is up: nothing behind it may be raised
  const a = Object.values(open).find((x) => x.win.contains(document.activeElement));
  if (!a) return;
  menu.hidden = true;
  if (isFront(a)) return;
  if (a.settling) { ordered().filter((x) => !x.min).at(-1)?.frame.contentWindow?.focus(); return; } // autofocus on load, not a click: give focus back
  front(a);
}
addEventListener("blur", () => setTimeout(syncFocus));
setInterval(syncFocus, 250);

// Keep every window reachable when the screen changes (rotating an iPad, resizing a browser, an on-screen keyboard).
let pending = 0;
addEventListener("resize", () => {
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(() => {
    syncDock();
    if (narrow()) return; // phones show every window full screen; keep the desktop sizes for when it grows again
    for (const a of Object.values(open)) { a.rect = a.snap ? snapRect(a.snap, ...view()) : fit(a.rect); place(a); }
    save();
  });
});

const tick = () => { const d = new Date(); $("#clock").innerText = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) + "\n" + d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }); };
tick(); setInterval(tick, 10000);

syncDock();
restore();
