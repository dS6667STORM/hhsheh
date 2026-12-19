// HALO emerald silk background: twinkling gold/white sparkles on a canvas over the SVG silk.
// Static (one frame) in Low Detail Mode, with reduced motion, or when the tab is hidden.
(() => {
  const root = document.documentElement;
  const now = new Date();
  // Santa hat on the logo through December and the first week of January.
  if (now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 6)) root.dataset.season = "xmas";

  const cv = document.getElementById("sparkles");
  if (!cv || !cv.getContext) return;
  const ctx = cv.getContext("2d");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let W = 0, H = 0, dpr = 1, stars = [], raf = 0, last = 0;

  const rand = (a, b) => a + Math.random() * (b - a);
  function build() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = cv.clientWidth; H = cv.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(110, (W * H) / 9000));
    stars = Array.from({ length: n }, () => {
      const big = false; // plain soft dots only, like the reference
      return {
        x: Math.random() * W, y: Math.random() * H,
        r: big ? rand(1.6, 2.8) : rand(0.35, 1.2),
        big, warm: false,
        ph: Math.random() * Math.PI * 2, sp: rand(0.4, 1.6),
        vy: rand(-3, -0.5), vx: rand(-1.5, 1.5),
      };
    });
  }
  function draw(t) {
    ctx.clearRect(0, 0, W, H);
    for (const s of stars) {
      const a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 0.001 * s.sp + s.ph));
      const col = s.warm ? "255,226,160" : "255,255,255";
      if (s.big) {
        const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r * 6);
        g.addColorStop(0, `rgba(${col},${0.9 * a})`); g.addColorStop(0.25, `rgba(${col},${0.35 * a})`); g.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s.x, s.y, s.r * 6, 0, Math.PI * 2); ctx.fill();
        // four-point glint
        ctx.strokeStyle = `rgba(${col},${0.55 * a})`; ctx.lineWidth = 0.8;
        const L = s.r * 7 * a;
        ctx.beginPath(); ctx.moveTo(s.x - L, s.y); ctx.lineTo(s.x + L, s.y); ctx.moveTo(s.x, s.y - L); ctx.lineTo(s.x, s.y + L); ctx.stroke();
      }
      ctx.fillStyle = `rgba(${col},${a})`;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
    }
  }
  const still = () => reduce.matches || root.dataset.lowdetail === "1" || document.hidden;
  function tick(t) {
    const dt = Math.min(0.05, (t - (last || t)) / 1000); last = t;
    for (const s of stars) {
      s.y += s.vy * dt; s.x += s.vx * dt;
      if (s.y < -8) { s.y = H + 8; s.x = Math.random() * W; }
      if (s.x < -8) s.x = W + 8; else if (s.x > W + 8) s.x = -8;
    }
    draw(t);
    raf = still() ? 0 : requestAnimationFrame(tick);
  }
  function start() {
    cancelAnimationFrame(raf); raf = 0; last = 0;
    if (still()) draw(4000); else raf = requestAnimationFrame(tick);
  }
  let rt;
  addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { build(); start(); }, 150); });
  document.addEventListener("visibilitychange", start);
  new MutationObserver(start).observe(root, { attributes: true, attributeFilter: ["data-lowdetail"] });
  build(); start();
})();
