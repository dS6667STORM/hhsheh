// Tiny wrapper around localStorage for HALO OS settings. Safari private mode and blocked storage throw on access,
// so every call is guarded: a failure just means "nothing saved", never a broken desktop.
const PREFIX = "halo-os-";

export const read = (key) => { try { return localStorage.getItem(PREFIX + key); } catch { return null; } };
export const write = (key, value) => { try { localStorage.setItem(PREFIX + key, value); return true; } catch { return false; } };
export const drop = (key) => { try { localStorage.removeItem(PREFIX + key); } catch { /* nothing to do */ } };
