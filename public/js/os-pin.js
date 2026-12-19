// PIN for the HALO OS lock screen.
//
// This is a screen lock for the desktop shell, not account security: the PIN lives in this browser's storage, so
// anyone who can open dev tools can remove it, and it does not protect a device, a chat account or the proxy.
// What it does do properly: the PIN is never stored as typed. It is salted and run through PBKDF2 (v2 format), and
// repeated wrong guesses are slowed down. PINs saved by older versions (a bare SHA-256 digest) still unlock and are
// upgraded to v2 on the next successful unlock.

const enc = new TextEncoder();
export const ITERATIONS = 120_000;
export const MIN_LENGTH = 4;
export const MAX_LENGTH = 64;

const toB64 = (bytes) => btoa(String.fromCharCode(...bytes));
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(pin, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}

const sameBytes = (a, b) => {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
};

export const validPin = (pin) => typeof pin === "string" && pin.length >= MIN_LENGTH && pin.length <= MAX_LENGTH;

export async function makePin(pin, iterations = ITERATIONS) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `v2:${iterations}:${toB64(salt)}:${toB64(await derive(pin, salt, iterations))}`;
}

const legacyDigest = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s)))].join(".");

// -> { ok, upgrade }. `upgrade` is a v2 value to store when an old-format PIN was just typed correctly.
export async function checkPin(pin, stored) {
  if (!stored) return { ok: true };
  if (typeof pin !== "string") return { ok: false };
  if (stored.startsWith("v2:")) {
    const [, it, salt, hash] = stored.split(":");
    const iterations = Number(it);
    if (!Number.isInteger(iterations) || iterations < 1 || iterations > 2_000_000 || !salt || !hash) return { ok: false };
    try { return { ok: sameBytes(await derive(pin, fromB64(salt), iterations), fromB64(hash)) }; } catch { return { ok: false }; }
  }
  if ((await legacyDigest(pin)) === stored) return { ok: true, upgrade: validPin(pin) ? await makePin(pin) : undefined };
  return { ok: false };
}

// Milliseconds to wait before the next try: free for the first two mistakes, then 1 s, 2 s, 4 s ... capped at 30 s.
export const delayAfter = (failures) => (failures < 3 ? 0 : Math.min(30, 2 ** (failures - 3)) * 1000);
