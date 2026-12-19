// One-tap self-test for the Connection report. No DOM: every outside thing is passed in, so it runs in Node tests.
//   runSelfTest(deps, onStep?) -> { ok, steps: [{ name, ok, ms, detail }], text }
// deps: { fetch, openSocket(url) -> Promise<void>, transport (HybridClient or null), swRegistered() -> Promise<bool>, now() }
const T = (p, ms, label) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error(label + " timed out after " + ms / 1000 + " s")), ms))]);

export async function runSelfTest(deps, onStep = () => {}) {
  const now = deps.now || Date.now, steps = [];
  const step = async (name, fn) => {
    const t0 = now(); let ok = false, detail = "";
    try { detail = (await fn()) || ""; ok = true; } catch (e) { detail = String(e?.message || e).slice(0, 160); }
    const s = { name, ok, ms: now() - t0, detail }; steps.push(s); onStep(s);
  };
  const viaWorker = async (url, accept = "*/*") => {
    const r = await T(deps.fetch("/fetch-proxy", { method: "POST", credentials: "omit", headers: { "x-halo-url": url, "x-halo-method": "GET", "x-halo-headers": JSON.stringify([["accept", accept]]) } }), 15000, "Worker fallback");
    const status = r.headers.get("x-halo-status");
    if (!status) throw new Error("Worker refused: HTTP " + r.status);
    return { status: Number(status), type: JSON.parse(r.headers.get("x-halo-resp-headers") || "[]").find((h) => h[0].toLowerCase() === "content-type")?.[1] || "" };
  };
  const viaEngine = async (url, accept) => {
    if (!deps.transport) throw new Error("engine not started (open any page first)");
    const before = deps.transport.recent?.length || 0;
    const r = await T(deps.transport.request(new URL(url), "GET", null, accept ? [["accept", accept]] : [], undefined), 25000, "Engine request");
    r.body?.cancel?.().catch(() => {});
    const route = deps.transport.recent?.[0]?.route || "?";
    if (!(r.status >= 200 && r.status < 400)) throw new Error("HTTP " + r.status);
    return `HTTP ${r.status} via ${route}` + (before === deps.transport.recent?.length ? "" : "");
  };

  await step("Worker is up", async () => { const r = await T(deps.fetch("/healthz", { cache: "no-store" }), 8000, "healthz"); if (!r.ok) throw new Error("HTTP " + r.status); const j = await r.json(); return "mode: " + j.mode; });
  await step("Service worker registered", async () => { if (!(await deps.swRegistered())) throw new Error("not registered (needs https and a reload)"); });
  await step("Wisp websocket opens", async () => { await T(deps.openSocket(), 10000, "Wisp socket"); });
  await step("Worker HTTP fallback (example.com)", async () => { const r = await viaWorker("https://example.com/"); if (r.status !== 200) throw new Error("HTTP " + r.status); return "HTTP 200"; });
  await step("Image path (Google logo)", async () => { const r = await viaWorker("https://www.gstatic.com/images/branding/product/1x/googleg_48dp.png", "image/png,image/*"); if (r.status !== 200 || !/^image\//i.test(r.type)) throw new Error(`HTTP ${r.status} ${r.type}`); return "image/png"; });
  await step("Page through the engine (example.com)", () => viaEngine("https://example.com/", "text/html"));
  await step("Google through the engine", () => viaEngine("https://www.google.com/", "text/html"));
  await step("YouTube through the engine", () => viaEngine("https://www.youtube.com/", "text/html"));
  await step("YouTube thumbnails (i.ytimg.com)", () => viaEngine("https://i.ytimg.com/vi/dQw4w9WgXcQ/default.jpg", "image/avif,image/webp,*/*"));

  const ok = steps.every((s) => s.ok);
  const text = (ok ? "ALL PASSED" : `${steps.filter((s) => !s.ok).length} FAILED`) + "\n" + steps.map((s) => `${s.ok ? "PASS" : "FAIL"}  ${s.name}  (${s.ms} ms)${s.detail ? "  " + s.detail : ""}`).join("\n");
  return { ok, steps, text };
}
