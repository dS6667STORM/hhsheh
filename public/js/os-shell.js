// HALO OS shell: wallpapers, themes, the right-click / long-press menu and the lock screen.
// (Replaces os-extra.js. Window snapping moved into os.js, next to the rest of the window manager.)
import { tidy, restoreOn, setRestore } from "/js/os.js";
import { read, write, drop } from "/js/os-store.js";
import { makePin, checkPin, validPin, delayAfter, MIN_LENGTH, MAX_LENGTH } from "/js/os-pin.js";

const WALLS = { halo: `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#040823"/><stop offset=".6" stop-color="#3b2a78"/><stop offset=".67" stop-color="#b57ab8"/><stop offset=".68" stop-color="#27215f"/><stop offset="1" stop-color="#050a24"/></linearGradient><linearGradient id="r"><stop stop-color="#2b7bff"/><stop offset="1" stop-color="#c77dff"/></linearGradient></defs><path fill="url(#s)" d="M0 0h1600v900H0z"/><path stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-dasharray="0 137" opacity=".7" d="M0 40H1600M60 130H1600M20 230H1600M90 310H1600"/><path fill="#252c6b" d="M0 610L190 470 300 540 470 420 640 560 780 500 930 590 1090 450 1210 530 1370 390 1600 560V610Z"/><path fill="#aab4ee" opacity=".55" d="M470 420l60 50-35-8-28 20-30-22zM1370 390l75 56-42-10-32 25-36-28z"/><path fill="#080d2c" d="M0 540L180 615H540L250 640 0 700ZM1600 500L1340 610H1060L1390 640 1600 690Z"/><path stroke="#b9a6ff" stroke-width="3" stroke-dasharray="90 60 30 120" opacity=".25" d="M300 660h1000M420 705h760M350 760h900M500 820h600"/><path fill="#060a22" d="M0 640l14 -45 14 45zM26 648l14 -62 14 62zM52 656l14 -79 14 79zM78 640l14 -56 14 56zM104 648l14 -73 14 73zM130 656l14 -50 14 50zM156 640l14 -67 14 67zM182 648l14 -84 14 84zM208 656l14 -61 14 61zM234 640l14 -78 14 78zM260 648l14 -55 14 55zM1330 635l14 -50 14 50zM1356 642l14 -73 14 73zM1382 649l14 -51 14 51zM1408 656l14 -74 14 74zM1434 635l14 -52 14 52zM1460 642l14 -75 14 75zM1486 649l14 -53 14 53zM1512 656l14 -76 14 76zM1538 635l14 -54 14 54zM1564 642l14 -77 14 77zM1590 649l14 -55 14 55zM0 640H310L0 690ZM1600 640H1330L1600 690Z"/><path fill="#aab4ee" opacity=".55" d="M1090 450l55 40-35-6-25 24-30-18zM190 470l48 36-30-8-28 22-26-20z"/><ellipse cx="800" cy="390" rx="190" ry="62" transform="rotate(-24 800 390)" fill="none" stroke="url(#r)" stroke-width="12"/><text x="800" y="470" text-anchor="middle" fill="#dfe4ff" font-family="Segoe UI,sans-serif" font-size="58" letter-spacing="18">HALO OS</text></svg>')}") center/cover`, gold: "radial-gradient(120% 60% at 80% 110%,#8a6a2acc,#0000 60%),radial-gradient(90% 70% at 10% -10%,#31405c,#0000 65%),linear-gradient(160deg,#141a26,#0d0b09)", space: "radial-gradient(1px 1px at 20px 30px,#fff,#0000) 0 0/90px 110px,#05040f", ocean: "linear-gradient(#0b3d5c,#021019)", sunset: "linear-gradient(#3b1c56,#c2553f 60%,#e8a552)", neon: "linear-gradient(135deg,#12002b,#7a0f6e,#043a5c)", minimal: "#171615" };
const THEMES = { dark: "#0a1033e0", midnight: "#0b1026e8", amoled: "#000", glass: "#ffffff1a", crimson: "#2a0a0ee8" };

const paint = () => {
  document.body.style.background = WALLS[read("wallpaper")] || WALLS.halo;
  for (const e of document.querySelectorAll("footer,#menu")) e.style.background = THEMES[read("theme")] || THEMES.dark;
};
const next = (kind, table) => {
  const keys = Object.keys(table);
  window.haloOS.set(kind, keys[(keys.indexOf(read(kind) || keys[0]) + 1) % keys.length]);
};

// Terminal reads these through parent.haloOS (os.js created the object and the open() / apps / version parts).
Object.assign(window.haloOS, {
  walls: Object.keys(WALLS), themes: Object.keys(THEMES), tidy,
  set(kind, v) { if (!Object.hasOwn(kind === "theme" ? THEMES : WALLS, v)) return false; write(kind, v); paint(); return true; },
});

const menu = document.querySelector("#menu");
const el = (tag, text, props) => Object.assign(document.createElement(tag), { textContent: text }, props);

// ---- lock screen -------------------------------------------------------------------------------------------
const lock = el("div", "", { hidden: true });
lock.id = "lock";
const time = el("div", ""), date = el("div", ""), err = el("div", ""), note = el("small", "This locks HALO OS only, not your device.");
const pin = el("input", "", { type: "password", inputMode: "numeric", placeholder: "PIN", autocomplete: "off", maxLength: MAX_LENGTH });
pin.setAttribute("aria-label", "PIN");
const unlockBtn = el("button", "Unlock");
err.setAttribute("role", "alert");
time.className = "lock-time"; date.className = "lock-date";
lock.append(time, date, pin, unlockBtn, err, note);

let failures = 0, waitUntil = 0, waitTimer = 0;
const hasPin = () => !!read("pin");
const desk = document.querySelector("#desk");
function showLock() {
  menu.hidden = true;
  lock.hidden = false;
  desk.inert = true;
  pin.value = err.textContent = "";
  pin.hidden = !hasPin();
  if (hasPin()) pin.focus({ preventScroll: true }); else unlockBtn.focus({ preventScroll: true });
}
function setBusy(ms) {
  clearInterval(waitTimer);
  waitUntil = Date.now() + ms;
  const update = () => {
    const left = Math.ceil((waitUntil - Date.now()) / 1000);
    const busy = left > 0;
    unlockBtn.disabled = pin.disabled = busy;
    if (busy) err.textContent = `Too many tries. Wait ${left}s.`;
    else { clearInterval(waitTimer); if (/Too many/.test(err.textContent)) err.textContent = ""; pin.focus({ preventScroll: true }); }
  };
  if (ms > 0) { update(); waitTimer = setInterval(update, 250); }
}
async function tryUnlock() {
  if (Date.now() < waitUntil) return;
  const stored = read("pin");
  const result = await checkPin(pin.value, stored);
  if (!result.ok) {
    failures++;
    err.textContent = "Wrong PIN";
    pin.value = "";
    setBusy(delayAfter(failures));
    return;
  }
  if (result.upgrade) write("pin", result.upgrade); // an older, unsalted PIN is re-saved in the stronger format
  failures = 0;
  lock.hidden = true;
  desk.inert = false;
}
unlockBtn.onclick = tryUnlock;
pin.onkeydown = (e) => { if (e.key === "Enter") tryUnlock(); };

// `inert` on the desktop stops clicks, touches and Tab reaching it, but a script inside an app's frame can still call
// focus() on its own input (Terminal does, on load), and focus would then leave the PIN box. Put it back.
const guard = () => {
  if (lock.hidden || lock.contains(document.activeElement)) return;
  const target = pin.hidden ? unlockBtn : pin;
  if (!target.disabled) target.focus({ preventScroll: true });
};
addEventListener("blur", () => setTimeout(guard));
setInterval(guard, 250);

const tickLock = () => {
  const d = new Date();
  time.textContent = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  date.textContent = d.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" });
};

async function changePin() {
  if (hasPin()) {
    const current = prompt("Current PIN");
    if (current === null) return;
    if (!(await checkPin(current, read("pin"))).ok) return alert("That is not the current PIN.");
  }
  const p = prompt(`New PIN, ${MIN_LENGTH} to ${MAX_LENGTH} characters (leave empty to remove the PIN)`);
  if (p === null) return;
  if (p === "") return drop("pin");
  if (!validPin(p)) return alert(`A PIN needs ${MIN_LENGTH} to ${MAX_LENGTH} characters.`);
  write("pin", await makePin(p));
}

// ---- right-click / long-press menu ---------------------------------------------------------------------------
const ctx = el("div", "", { hidden: true });
ctx.id = "ctx";
const renderCtx = () => {
  ctx.replaceChildren();
  const item = (label, fn) => ctx.append(el("button", label, { onclick: () => { if (guardPointer !== null || performance.now() < guardUntil) return; ctx.hidden = true; fn(); } }));
  item("Next wallpaper", () => next("wallpaper", WALLS));
  item("Next theme", () => next("theme", THEMES));
  item("Tidy windows", tidy);
  item(`Reopen windows at startup: ${restoreOn() ? "On" : "Off"}`, () => setRestore(!restoreOn()));
  item(hasPin() ? "Change or remove PIN" : "Set PIN", changePin);
  item("Lock", showLock);
};
// Lifting a finger after a long press makes the browser click whatever is under it, and the menu has just opened there.
// So a menu opened while a finger is down opens a little to the side, and ignores the click that belongs to that press.
let touchId = null, guardPointer = null, guardUntil = 0;
const lift = (e) => {
  if (e.pointerId === touchId) touchId = null;
  if (e.pointerId === guardPointer) { guardPointer = null; guardUntil = performance.now() + 350; }
};
addEventListener("pointerup", lift, true);
addEventListener("pointercancel", lift, true);
function showCtx(x, y) {
  renderCtx();
  guardPointer = touchId;
  const off = touchId === null ? 0 : 16;
  ctx.hidden = false;
  ctx.style.left = Math.max(4, Math.min(x + off, innerWidth - ctx.offsetWidth - 4)) + "px";
  ctx.style.top = Math.max(4, Math.min(y + off, innerHeight - ctx.offsetHeight - 4)) + "px";
}
const onDesktop = (t) => !t.closest(".win,footer,input,button,#ctx,#lock,#menu"); // a long press on an icon would launch it on release, so only bare desktop counts

addEventListener("contextmenu", (e) => {
  if (e.target.closest(".win,footer,input")) return;
  e.preventDefault();
  showCtx(e.clientX, e.clientY);
});
// iPad and iPhone Safari never send "contextmenu" for a long press on a page, so the same menu opens on a half-second hold.
let hold = 0;
addEventListener("pointerdown", (e) => {
  if (e.pointerType !== "mouse") touchId = e.pointerId;
  if (!ctx.contains(e.target)) ctx.hidden = true;
  clearTimeout(hold);
  if (e.pointerType === "mouse" || !onDesktop(e.target)) return;
  const x = e.clientX, y = e.clientY;
  const cancel = (m) => { if (m.type !== "pointermove" || Math.hypot(m.clientX - x, m.clientY - y) > 8) { clearTimeout(hold); removeEventListener("pointermove", cancel); removeEventListener("pointerup", cancel); removeEventListener("pointercancel", cancel); } };
  addEventListener("pointermove", cancel); addEventListener("pointerup", cancel); addEventListener("pointercancel", cancel);
  hold = setTimeout(() => { removeEventListener("pointermove", cancel); removeEventListener("pointerup", cancel); removeEventListener("pointercancel", cancel); showCtx(x, y); }, 550);
});
addEventListener("keydown", (e) => { if (e.key === "Escape") ctx.hidden = true; });

document.querySelector("#lockbtn").onclick = showLock;
document.body.append(ctx, lock);
tickLock(); setInterval(tickLock, 10000);
paint();
if (hasPin()) showLock(); // the desktop starts locked only when you have set a PIN; "Lock" is always in the Start menu and right-click menu
