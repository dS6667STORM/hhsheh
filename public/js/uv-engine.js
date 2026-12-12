// Ultraviolet engine for HALO Browser. Used instead of Scramjet when Settings > Proxy engine is "Ultraviolet".
// It returns an object shaped like Scramjet's controller (createFrame(iframe) -> { go, back, forward, reload, url })
// so tabs, games and Cinema-adjacent code in app.js do not need to know which engine is running.
//
// Files it needs (copied by `npm run prepare:assets` from @titaniumnetwork-dev/ultraviolet and @mercuryworkshop/bare-mux):
//   /uv/uv.bundle.js  /uv/uv.sw.js  /uv/uv.handler.js  /uv/uv.client.js  /baremux/index.js  /baremux/worker.js
// and from this repo: /uv-config.js, /uv-sw.js, /libcurl/index.mjs.

export const UV_FILES = ["/uv/uv.bundle.js", "/baremux/index.js"];

// The address shown in the bar for a proxied page: everything after the prefix, decoded.
export function decodeFrameUrl(href, cfg) {
  const i = String(href).indexOf(cfg.prefix);
  if (i < 0) return "";
  try { return cfg.decodeUrl(String(href).slice(i + cfg.prefix.length)); } catch { return ""; }
}

export function makeUvFrame(iframe, cfg) {
  const win = () => iframe.contentWindow;
  return {
    go(url) { iframe.src = cfg.prefix + cfg.encodeUrl(url); },
    back() { win().history.back(); },
    forward() { win().history.forward(); },
    reload() { win().location.reload(); },
    get url() { try { return decodeFrameUrl(win().location.href, cfg); } catch { return ""; } },
  };
}

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src; s.onload = resolve;
    s.onerror = () => reject(new Error(`${src} did not load.`));
    document.head.appendChild(s);
  });
}

async function activeWorker(reg, ms) {
  if (reg.active) return reg.active;
  const sw = reg.installing || reg.waiting;
  if (!sw) throw new Error("The Ultraviolet service worker did not install.");
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("The Ultraviolet service worker never became active.")), ms);
    sw.addEventListener("statechange", () => {
      if (sw.state === "activated") { clearTimeout(t); resolve(); }
      else if (sw.state === "redundant") { clearTimeout(t); reject(new Error("The Ultraviolet service worker failed to install.")); }
    });
    if (sw.state === "activated") { clearTimeout(t); resolve(); }
  });
  return reg.active;
}

// `wisp` may be a string or a promise of one: files load and the worker registers while the Wisp server is still
// being chosen, and only the final setTransport waits for it.
export async function startUltraviolet({ wisp, timeout = 15000 }) {
  if (!("serviceWorker" in navigator)) throw new Error("This browser blocks service workers (HTTPS is required).");
  // A missing file is served as the site's index.html (status 200), so check what actually loaded.
  const missing = "Ultraviolet files are missing. Run `npm install` then `npm run prepare:assets`, and redeploy.";
  try {
    await Promise.all(UV_FILES.map(loadScript));          // independent files: load them together
    await loadScript("/uv-config.js");                     // needs uv.bundle.js (Ultraviolet.codec)
  } catch (e) { throw new Error(`${e.message} ${missing}`); }
  if (!window.Ultraviolet || !window.__uv$config) throw new Error(missing);
  if (!(window.BareMux && window.BareMux.BareMuxConnection)) throw new Error("Bare-Mux did not load. " + missing);
  const cfg = window.__uv$config;

  const reg = await navigator.serviceWorker.register("/uv-sw.js", { scope: cfg.prefix });
  await activeWorker(reg, timeout);

  const connection = new window.BareMux.BareMuxConnection("/baremux/worker.js");
  await connection.setTransport("/libcurl/index.mjs", [{ wisp: await wisp }]);
  return {
    engine: "ultraviolet",
    createFrame: (iframe) => makeUvFrame(iframe, cfg),
    // Move to another Wisp server while the worker keeps running (used by the automatic backend fallback).
    setWisp: (url) => connection.setTransport("/libcurl/index.mjs", [{ wisp: url }]),
  };
}
