// Loads the heavy proxy files (Scramjet ~230 KB + wasm 580 KB + libcurl ~2 MB, or Ultraviolet) only when the engine
// is about to start, in order, once. The home page, Chat, Games, AI and Cinema never wait for them.
// Pure enough to test in Node with a fake `document` (test/engine-loader.test.mjs).

export const ENGINE_SCRIPTS = {
  // Order matters: scramjet.js defines what controller.api.js builds on; libcurl is the transport.
  scramjet: ["/scramjet/scramjet.js", "/controller/controller.api.js", "/libcurl/index.js"],
  // Ultraviolet's own loader (js/uv-engine.js) fetches its files, so nothing extra is needed here.
  ultraviolet: [],
};

const inflight = new Map();

function addScript(doc, src) {
  return new Promise((resolve, reject) => {
    const s = doc.createElement("script");
    s.src = src; s.async = false; // async=false keeps execution in insertion order
    s.onload = () => resolve(src);
    s.onerror = () => { try { s.remove(); } catch {} reject(new Error(`${src} did not load.`)); };
    doc.head.appendChild(s);
  });
}

// Resolves when every file of `engine` has run. A failed load is retried once, and a failure is never cached,
// so pressing "Retry engine" tries the network again.
export function loadEngineFiles(engine, doc = globalThis.document) {
  const files = ENGINE_SCRIPTS[engine] || [];
  if (!files.length) return Promise.resolve();
  if (inflight.has(engine)) return inflight.get(engine);
  const run = async () => {
    for (const src of files) {
      try { await addScript(doc, src); } catch { await addScript(doc, src); }
    }
  };
  const p = run().catch((e) => { inflight.delete(engine); throw e; });
  inflight.set(engine, p);
  return p;
}

// Save-Data or a 2G link: don't spend the user's data until they actually open a page.
export function shouldDeferEngine(nav = globalThis.navigator) {
  const c = nav && nav.connection;
  return Boolean(c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || "")));
}
