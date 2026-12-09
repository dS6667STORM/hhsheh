// Wallpaper picker, live-wallpaper player and "use my own picture". Loaded only when a wallpaper is
// set or the Customize panel is opened, so it never slows a plain start.
import { WALLS, applyWall } from "/js/boot.js";

const DB = "halo-wallpaper", STORE = "files";
const idb = () => new Promise((res, rej) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const idbGet = async (k) => { const db = await idb(); return new Promise((res) => { const q = db.transaction(STORE).objectStore(STORE).get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); };
const idbPut = async (k, v) => { const db = await idb(); return new Promise((res, rej) => { const t = db.transaction(STORE, "readwrite"); t.objectStore(STORE).put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); };

let customUrl = "";
export async function loadCustom(root) {
  try {
    const blob = await idbGet("custom");
    if (!blob) return;
    if (customUrl) URL.revokeObjectURL(customUrl);
    customUrl = URL.createObjectURL(blob);
    root.style.setProperty("--wall-img", `url(${customUrl})`);
  } catch {}
}

// Shrinks a picked picture to <=1920px JPEG so it stays small and fast.
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("encode failed"))), "image/jpeg", 0.82));
}

/* ---- live wallpaper (muted looping video behind the start page) ---- */
let vid = null, io = null;
export function syncVideo(LS) {
  const w = LS.get("wall", null);
  const calm = document.documentElement.classList.contains("calm") || matchMedia("(prefers-reduced-motion: reduce)").matches;
  const saver = navigator.connection && navigator.connection.saveData;
  const want = w && w.video && !calm && !saver;
  if (!want) { if (vid) { io && io.disconnect(); vid.remove(); vid = null; } return; }
  if (vid && vid.dataset.src === w.video) return;
  if (vid) { io && io.disconnect(); vid.remove(); }
  const host = document.getElementById("wall");
  if (!host) return;
  vid = document.createElement("video");
  vid.className = "wall-video"; vid.dataset.src = w.video;
  vid.muted = true; vid.loop = true; vid.autoplay = true; vid.playsInline = true; vid.preload = "auto";
  for (const a of ["muted", "playsinline", "webkit-playsinline", "disablepictureinpicture"]) vid.setAttribute(a, "");
  if (w.poster) vid.poster = w.poster;   // the still frame shows instantly; the video fades in once it plays
  vid.addEventListener("playing", () => vid && vid.classList.add("live"), { once: true });
  vid.src = w.video;
  host.insertBefore(vid, host.querySelector(".wall-dim"));
  vid.play().catch(() => {});
  // Only play while the start page is on screen (saves battery when a site is open).
  io = new IntersectionObserver(([e]) => { if (!vid) return; if (e.isIntersecting) vid.play().catch(() => {}); else vid.pause(); });
  io.observe(host);
}

export function wallpaperField({ LS, toast }) {
  const wrap = document.createElement("div"); wrap.className = "field wall-field";
  const label = document.createElement("label"); label.textContent = "Wallpaper";
  const grid = document.createElement("div"); grid.className = "wall-grid";
  const cur = () => LS.get("wall", { id: "none" });
  const save = (w) => { LS.set("wall", w); applyWall(document.documentElement, w); syncVideo(LS); mark(); };
  const mark = () => { const id = cur().id; for (const b of grid.children) b.setAttribute("aria-pressed", String(b.dataset.id === id)); };

  const tile = (id, name, bg) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "wall-tile"; b.dataset.id = id; b.title = name;
    b.setAttribute("aria-label", name);
    if (bg) b.style.backgroundImage = bg;
    const s = document.createElement("span"); s.textContent = name; b.appendChild(s);
    return b;
  };
  for (const w of WALLS) {
    const b = tile(w.id, w.name, w.thumb ? `url(${w.thumb})` : w.img || "");
    if (w.id === "none") b.classList.add("none");
    b.onclick = () => { const o = cur(); save({ id: w.id, img: w.img, video: w.video, poster: w.poster, dim: w.dim ?? 0.25, blur: o.blur || 0 }); };
    grid.appendChild(b);
  }
  const mine = tile("custom", "My picture", "");
  mine.classList.add("custom");
  const file = document.createElement("input"); file.type = "file"; file.accept = "image/*"; file.hidden = true;
  mine.onclick = () => file.click();
  file.onchange = async () => {
    const f = file.files && file.files[0]; if (!f) return;
    try {
      await idbPut("custom", await shrink(f));
      const o = cur(); save({ id: "custom", img: "none", dim: o.id === "custom" ? o.dim : 0.25, blur: o.blur || 0 });
      await loadCustom(document.documentElement);
      toast("Wallpaper set. It's stored only in this browser.");
    } catch { toast("That picture couldn't be used. Try a JPG or PNG."); }
    file.value = "";
  };
  grid.appendChild(mine);

  const slider = (text, key, max, step, scale) => {
    const l = document.createElement("label"); l.className = "wall-slider"; l.append(text + " ");
    const r = document.createElement("input"); r.type = "range"; r.min = 0; r.max = max; r.step = step;
    r.value = String((cur()[key] ?? (key === "dim" ? 0.25 : 0)) * scale);
    r.oninput = () => { const o = cur(); if (o.id === "none") return; save({ ...o, [key]: Number(r.value) / scale }); };
    l.appendChild(r); return l;
  };
  wrap.append(label, grid, slider("Dim", "dim", 80, 1, 100), slider("Blur", "blur", 24, 1, 1), file);
  mark();
  return wrap;
}
