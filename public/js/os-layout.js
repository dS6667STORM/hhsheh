// Window geometry and saved-layout helpers for HALO OS. Pure functions, no DOM and no globals, so they can be
// unit-tested in Node (test/os-layout.test.mjs). os.js is the only caller.
//
// Every function takes the viewport size (vw, vh) and the dock height as arguments. "dock" is the space the
// taskbar takes at the bottom, measured by os.js from the real element, so snapping and maximising can never
// disagree with the taskbar again (they used to assume 52px while the taskbar had grown to 66px).

export const BAR = 34;            // title bar height
export const MIN_W = 300;         // keep equal to .win min-width in os.html
export const MIN_H = 220;         // keep equal to .win min-height in os.html
export const KEEP = 120;          // a window can never be dragged further than this from being fully off-screen sideways
export const SNAP_EDGE = 12;      // pointer distance from a screen edge that snaps a dragged window
export const DOUBLE_TAP_MS = 350;
export const DOUBLE_TAP_PX = 24;
export const LAYOUT_VERSION = 1;
export const MAX_SAVED = 40;

const num = (v, d) => (Number.isFinite(v) ? v : d);
// Like Math.min(Math.max(v, lo), hi), but when the range is empty (hi < lo) it resolves to lo instead of hi.
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));

export function workArea(vw, vh, dock) {
  return { w: Math.max(0, vw), h: Math.max(0, vh - dock) };
}

// Make a rectangle safe to show: no bigger than the work area, never smaller than the minimum size (unless the
// screen itself is smaller), and positioned so the title bar can always be grabbed.
export function clampRect(r, vw, vh, dock) {
  const a = workArea(vw, vh, dock);
  const w = clamp(Math.round(num(r.w, MIN_W)), Math.min(MIN_W, a.w), a.w);
  const h = clamp(Math.round(num(r.h, MIN_H)), Math.min(MIN_H, a.h), a.h);
  const x = clamp(Math.round(num(r.x, 0)), KEEP - w, a.w - KEEP);
  const y = clamp(Math.round(num(r.y, 0)), 0, a.h - BAR);
  return { x, y, w, h };
}

// Where a new window opens: the same cascade as before (110px in, 28px steps, wrapping every six), but fitted to
// the screen it opens on.
export function cascadeRect(index, vw, vh, dock) {
  const off = (Math.max(0, index) % 6) * 28;
  return clampRect({ x: 110 + off, y: 24 + off, w: Math.min(980, Math.round(vw * 0.75)), h: Math.round(vh * 0.7) }, vw, vh, dock);
}

// Which snap zone a pointer is in while dragging a title bar: top edge maximises, left/right edges tile.
export function snapZone(x, y, vw, edge = SNAP_EDGE) {
  if (y < edge / 2) return "max";
  if (x < edge) return "left";
  if (x > vw - edge) return "right";
  return null;
}

// The rectangle a zone fills. Left and right together cover the whole width, including on odd widths.
export function snapRect(zone, vw, vh, dock) {
  const a = workArea(vw, vh, dock), half = Math.floor(a.w / 2);
  if (zone === "left") return { x: 0, y: 0, w: half, h: a.h };
  if (zone === "right") return { x: half, y: 0, w: a.w - half, h: a.h };
  return { x: 0, y: 0, w: a.w, h: a.h };
}

// Resize from one of eight handles (n, s, e, w, ne, nw, se, sw). The edge opposite the one being dragged stays put,
// the window never shrinks below the minimum, and the dragged edge stops at the edge of the work area.
export function resizeRect(start, dir, dx, dy, vw, vh, dock) {
  const a = workArea(vw, vh, dock);
  let { x, y } = start;
  const right = start.x + start.w, bottom = start.y + start.h;
  let nr = right, nb = bottom;
  if (dir.includes("e")) nr = clamp(right + dx, start.x + MIN_W, a.w);
  if (dir.includes("w")) x = clamp(start.x + dx, Math.min(0, start.x), right - MIN_W);
  if (dir.includes("s")) nb = clamp(bottom + dy, start.y + MIN_H, a.h);
  if (dir.includes("n")) y = clamp(start.y + dy, 0, bottom - MIN_H);
  return { x: Math.round(x), y: Math.round(y), w: Math.round(nr - x), h: Math.round(nb - y) };
}

// Two taps close together in time and place (touch screens have no reliable dblclick on a title bar).
export function isDoubleTap(prev, cur) {
  return !!prev && cur.t - prev.t <= DOUBLE_TAP_MS && Math.hypot(cur.x - prev.x, cur.y - prev.y) <= DOUBLE_TAP_PX;
}

// ---- saved layout -------------------------------------------------------------------------------------------

const cleanRect = (r) => {
  if (!r || typeof r !== "object") return null;
  const { x, y, w, h } = r;
  return [x, y, w, h].every(Number.isFinite) && w > 0 && h > 0 ? { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) } : null;
};

// What gets stored. `windows` are the open windows, back to front.
export function serializeLayout(windows, front) {
  return JSON.stringify({
    v: LAYOUT_VERSION,
    front: front || null,
    wins: windows.map((w) => ({ name: w.name, rect: w.rect, prev: w.prev || null, snap: w.snap || null, max: !!w.max, min: !!w.min })),
  });
}

// Read it back defensively: storage can hold anything (an older version, hand edits, another site's junk).
// Unknown app names, duplicates and malformed rectangles are dropped. Returns null when there is nothing usable.
export function sanitizeLayout(raw, names) {
  let data = raw;
  if (typeof raw === "string") { try { data = JSON.parse(raw); } catch { return null; } }
  if (!data || typeof data !== "object" || data.v !== LAYOUT_VERSION || !Array.isArray(data.wins)) return null;
  const seen = new Set(), wins = [];
  for (const w of data.wins.slice(0, MAX_SAVED)) {
    if (!w || typeof w.name !== "string" || !names.includes(w.name) || seen.has(w.name)) continue;
    seen.add(w.name);
    wins.push({
      name: w.name,
      rect: cleanRect(w.rect),
      prev: cleanRect(w.prev),
      snap: w.snap === "left" || w.snap === "right" ? w.snap : null,
      max: w.max === true,
      min: w.min === true,
    });
  }
  if (!wins.length) return null;
  return { wins, front: typeof data.front === "string" && seen.has(data.front) ? data.front : null };
}
