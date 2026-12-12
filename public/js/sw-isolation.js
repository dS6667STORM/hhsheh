// Keeps the two proxy engines (and their caches) from stepping on each other, so a refresh always starts clean.
//   Scramjet registers /sw.js (scope "/"); Ultraviolet registers /uv-sw.js (scope "/service/").
//   Only the selected engine's worker should exist. Pure parts are exported for tests (test/sw-isolation.test.mjs).

// Bump when the bundled proxy engine files change. It becomes part of the worker URL and of the cache name,
// so pages rewritten by an older engine are never served by a newer one.
export const SW_VERSION = "3";
export const CACHE_PREFIX = "halo-assets-";
export const SCRAMJET_SW = "/sw.js";
export const UV_SW = "/uv-sw.js";

const scriptOf = (reg) => {
  const w = reg && (reg.active || reg.waiting || reg.installing);
  try { return w ? new URL(w.scriptURL).pathname : ""; } catch { return ""; }
};

// Which registrations belong to the engine that is NOT selected.
export function staleRegistrations(regs, engine) {
  const other = engine === "ultraviolet" ? SCRAMJET_SW : UV_SW;
  return regs.filter((r) => scriptOf(r) === other);
}

// Cache names that are not the current version's.
export function staleCaches(names, current) {
  return names.filter((n) => n.startsWith(CACHE_PREFIX) && n !== current);
}

export const swUrl = () => `${SCRAMJET_SW}?v=${SW_VERSION}`;

export async function isolateEngines(engine, sw = navigator.serviceWorker, cacheStorage = globalThis.caches) {
  try {
    const regs = await sw.getRegistrations();
    await Promise.all(staleRegistrations(regs, engine).map((r) => r.unregister().catch(() => false)));
  } catch {}
  try {
    if (!cacheStorage) return;
    const names = await cacheStorage.keys();
    // Ultraviolet doesn't use the asset cache at all, so drop every version; Scramjet keeps only the current one.
    const drop = engine === "ultraviolet" ? names.filter((n) => n.startsWith(CACHE_PREFIX)) : staleCaches(names, CACHE_PREFIX + SW_VERSION);
    await Promise.all(drop.map((n) => cacheStorage.delete(n)));
  } catch {}
}
