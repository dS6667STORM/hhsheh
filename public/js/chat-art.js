// Procedural snowy-mountain scenes for HALO Chat (server banner, update card, window wallpaper).
// Generated as SVG data URLs: sharp at any size, no image files to ship or break.

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Jagged ridge line from x=0..w using midpoint displacement; returns [[x,y],...].
function ridge(r, w, y, amp, detail = 6) {
  let pts = [[0, y + (r() - 0.5) * amp], [w, y + (r() - 0.5) * amp]];
  let spread = amp;
  for (let d = 0; d < detail; d++) {
    const next = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
      next.push(pts[i], [(x1 + x2) / 2, (y1 + y2) / 2 + (r() - 0.5) * spread]);
    }
    next.push(pts[pts.length - 1]); pts = next; spread *= 0.55;
  }
  return pts;
}
const path = (pts, h) => "M0 " + h + " L" + pts.map((p) => p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" L") + " L" + pts[pts.length - 1][0] + " " + h + " Z";

function pines(r, w, h, count, baseY, size, fill, snow, side) {
  let out = "";
  for (let i = 0; i < count; i++) {
    const x = side === "l" ? r() * w * 0.26 : side === "r" ? w - r() * w * 0.26 : r() * w;
    const s = size * (0.6 + r() * 0.7), y = baseY + (r() - 0.5) * h * 0.06;
    let tiers = "";
    for (let k = 0; k < 4; k++) {
      const ty = y - s * (0.28 * k), tw = s * (0.34 - 0.06 * k);
      tiers += `<path d="M${(x - tw).toFixed(1)} ${ty.toFixed(1)} L${x.toFixed(1)} ${(ty - s * 0.42).toFixed(1)} L${(x + tw).toFixed(1)} ${ty.toFixed(1)}Z" fill="${fill}"/>` +
        `<path d="M${(x - tw * 0.55).toFixed(1)} ${(ty - s * 0.16).toFixed(1)} L${x.toFixed(1)} ${(ty - s * 0.42).toFixed(1)} L${(x + tw * 0.2).toFixed(1)} ${(ty - s * 0.2).toFixed(1)}Z" fill="${snow}" opacity=".85"/>`;
    }
    out += tiers + `<rect x="${(x - s * 0.02).toFixed(1)}" y="${y.toFixed(1)}" width="${(s * 0.04).toFixed(1)}" height="${(s * 0.1).toFixed(1)}" fill="${fill}"/>`;
  }
  return out;
}

export function sceneSVG({ w = 640, h = 200, seed = 7, mode = "banner" } = {}) {
  const r = rng(seed);
  const night = mode === "wall";
  const sky = night ? ["#050b2e", "#0b1d6e", "#2147c9"] : ["#1534b8", "#4b6dff", "#a9bcff"];
  const far = ridge(r, w, h * 0.46, h * 0.62, 7), mid = ridge(r, w, h * 0.64, h * 0.4, 7), near = ridge(r, w, h * 0.86, h * 0.1, 5);
  let stars = "";
  for (let i = 0; i < (night ? 90 : 36); i++) stars += `<circle cx="${(r() * w).toFixed(0)}" cy="${(r() * h * 0.5).toFixed(0)}" r="${(r() * 1.3 + 0.3).toFixed(1)}" fill="#fff" opacity="${(0.25 + r() * 0.6).toFixed(2)}"/>`;
  const shade = (pts, op) => {
    let s = "";
    for (let i = 2; i < pts.length - 2; i += 3) {
      const [x, y] = pts[i];
      if (pts[i - 1][1] > y && pts[i + 1][1] > y) s += `<path d="M${x.toFixed(1)} ${y.toFixed(1)} L${pts[i + 1][0].toFixed(1)} ${pts[i + 1][1].toFixed(1)} L${(x + (pts[i + 1][0] - x) * 0.2).toFixed(1)} ${(y + (h - y) * 0.45).toFixed(1)}Z" fill="#0a1a78" opacity="${op}"/>`;
    }
    return s;
  };
  let ring = "";
  if (mode === "banner") ring = `<g transform="translate(${w / 2} ${h * 0.2}) rotate(-4)"><ellipse rx="${w * 0.085}" ry="${h * 0.075}" fill="none" stroke="#7fd0ff" stroke-width="${h * 0.034}" opacity=".35" filter="url(#bl)"/><ellipse rx="${w * 0.085}" ry="${h * 0.075}" fill="none" stroke="#d9f1ff" stroke-width="${h * 0.014}"/></g>`;
  let text = "";
  if (mode === "update") text = `<text x="${w / 2}" y="${h * 0.5}" text-anchor="middle" font-family="Inter,Segoe UI,system-ui,sans-serif" font-weight="700" font-size="${h * 0.19}" fill="#fff" letter-spacing="1">HALO OS</text><text x="${w / 2}" y="${h * 0.6}" text-anchor="middle" font-family="Inter,Segoe UI,system-ui,sans-serif" font-size="${h * 0.045}" fill="#dbe5ff" opacity=".85" letter-spacing="3">DREAM · PLAY · EXPLORE</text>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice"><defs>
<linearGradient id="sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky[0]}"/><stop offset=".55" stop-color="${sky[1]}"/><stop offset="1" stop-color="${sky[2]}"/></linearGradient>
<linearGradient id="sn" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".95"/><stop offset=".5" stop-color="#dfe8ff" stop-opacity=".35"/><stop offset="1" stop-color="#dfe8ff" stop-opacity="0"/></linearGradient>
<linearGradient id="fg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e6edff"/><stop offset="1" stop-color="#8ea6f7"/></linearGradient>
<filter id="bl"><feGaussianBlur stdDeviation="${Math.max(2, h * 0.02)}"/></filter></defs>
<rect width="${w}" height="${h}" fill="url(#sk)"/>${stars}
<path d="${path(far, h)}" fill="#4a66e0"/><path d="${path(far, h)}" fill="url(#sn)" opacity=".5"/>
<path d="${path(mid, h)}" fill="#2c46c4"/><path d="${path(mid, h)}" fill="url(#sn)" opacity=".4"/>
${pines(r, w, h, mode === "wall" ? 26 : 7, h * 0.9, h * 0.3, "#14308f", "#eaf0ff", "l")}${pines(r, w, h, mode === "wall" ? 26 : 7, h * 0.9, h * 0.3, "#14308f", "#eaf0ff", "r")}
<path d="${path(near, h)}" fill="url(#fg)"/>${ring}${text}</svg>`;
  return svg;
}

export const sceneURL = (opts) => "data:image/svg+xml;utf8," + encodeURIComponent(sceneSVG(opts));
