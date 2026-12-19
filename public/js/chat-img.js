// Profile pictures and banners: how a stored reference becomes a picture, plus a small drag-and-zoom cropper.
// Kept apart from chat.js so the rules are easy to test and chat.js stays readable.

export const IMG_REF = /^img:[0-9a-f]{32}$/;
export const isImgRef = (v) => typeof v === "string" && IMG_REF.test(v);
export const isDataImg = (v) => typeof v === "string" && /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v);
export const imgUrl = (ref, name = "image") => `/api/chat/file/${ref.slice(4)}/${name}`;

// CSS background-image value for a stored avatar/banner, or "" when it is a preset or a gradient.
export function bgOf(v, name) {
  if (isImgRef(v)) return `url("${imgUrl(v, name)}")`;
  if (isDataImg(v)) return `url("${v}")`;
  return "";
}

// Sizes: what the picture is saved as (live chat) and, in the on-device room, a smaller size that fits in storage.
export const SIZES = {
  avatar: { live: [256, 256], local: [128, 128] },
  banner: { live: [960, 320], local: [480, 160] },
};
export const MAX_PICK = 25 * 1024 * 1024;   // refuse to even open a file bigger than this
export const GIF_DIRECT_MAX = 1.5 * 1024 * 1024;

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

async function decode(file) {
  try { const b = await createImageBitmap(file); return { img: b, w: b.width, h: b.height, close: () => b.close?.() }; } catch {}
  const url = URL.createObjectURL(file);
  try {
    const im = new Image(); im.src = url; await im.decode();
    return { img: im, w: im.naturalWidth, h: im.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (e) { URL.revokeObjectURL(url); throw e; }
}

// Shows a picture the person can drag and zoom inside a frame of the final shape. `done` resolves with a JPEG Blob, or null if cancelled.
export function openCropper(file, { w, h, round = false, label = "Drag to position, scroll or use the slider to zoom" }) {
  const root = el("div", "crop");
  const note = el("p", "crop-note", label);
  const view = el("div", "crop-view" + (round ? " round" : "")); view.style.aspectRatio = `${w} / ${h}`;
  const cv = el("canvas"); cv.width = w; cv.height = h; view.append(cv);
  const zoom = el("input"); zoom.type = "range"; zoom.min = "1"; zoom.max = "4"; zoom.step = "0.01"; zoom.value = "1"; zoom.setAttribute("aria-label", "Zoom");
  const row = el("div", "crop-row"); row.append(el("span", "crop-ico", "−"), zoom, el("span", "crop-ico", "+"));
  const btns = el("div", "btns"), cancel = el("button", "btn", "Cancel"), ok = el("button", "btn pri", "Use this picture");
  cancel.type = ok.type = "button"; ok.disabled = true; btns.append(cancel, ok);
  root.append(note, view, row, btns);

  let resolve; const done = new Promise((r) => (resolve = r));
  let src = null, z = 1, cx = w / 2, cy = h / 2, base = 1;
  const ctx = cv.getContext("2d");
  const clamp = () => {   // the picture must always cover the frame
    const s = base * z, iw = src.w * s, ih = src.h * s;
    cx = Math.min(iw / 2, Math.max(w - iw / 2, cx)); cy = Math.min(ih / 2, Math.max(h - ih / 2, cy));
  };
  const draw = () => {
    if (!src) return; clamp();
    const s = base * z, iw = src.w * s, ih = src.h * s;
    ctx.fillStyle = "#14275c"; ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = "high"; ctx.drawImage(src.img, cx - iw / 2, cy - ih / 2, iw, ih);
  };
  const finish = (blob) => { try { src?.close(); } catch {} resolve(blob); };
  cancel.onclick = () => finish(null);
  ok.onclick = () => { ok.disabled = true; cv.toBlob((b) => finish(b), "image/jpeg", 0.9); };
  zoom.oninput = () => { z = +zoom.value; draw(); };
  view.addEventListener("wheel", (e) => { e.preventDefault(); z = Math.min(4, Math.max(1, z * (e.deltaY < 0 ? 1.08 : 0.92))); zoom.value = String(z); draw(); }, { passive: false });
  let drag = null;
  view.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, cx, cy }; view.setPointerCapture(e.pointerId); view.classList.add("grab"); });
  view.addEventListener("pointermove", (e) => {
    if (!drag) return; const k = w / view.clientWidth;
    cx = drag.cx + (e.clientX - drag.x) * k; cy = drag.cy + (e.clientY - drag.y) * k; draw();
  });
  const end = () => { drag = null; view.classList.remove("grab"); };
  view.addEventListener("pointerup", end); view.addEventListener("pointercancel", end);
  view.tabIndex = 0;
  view.addEventListener("keydown", (e) => {
    const step = 12, m = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (m) { e.preventDefault(); cx += m[0]; cy += m[1]; draw(); }
  });
  decode(file).then((d) => {
    src = d; base = Math.max(w / d.w, h / d.h); cx = w / 2; cy = h / 2; ok.disabled = false; draw();
  }).catch(() => { note.textContent = "That picture couldn't be opened. Try a PNG, JPEG, WebP or GIF."; note.classList.add("bad"); view.hidden = row.hidden = true; });
  return { el: root, done };
}

export function blobToDataURL(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
}
