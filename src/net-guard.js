// Which hosts the built-in Worker Wisp server may never connect to.
//
// Same rules as Deploy/wisp-node/safe-net.mjs (test/net-guard.test.mjs checks they agree; this one
// also refuses the deprecated ::a.b.c.d form, which nothing legitimate uses), but
// without node:net. Every spelling of an address is first canonicalised by the WHATWG URL parser,
// so "2130706433", "0x7f.1", "0177.0.0.1" and "127.1" all become "127.0.0.1" before the range check,
// and IPv6 is expanded to eight groups so "0:0::1", "::ffff:7f00:1" and "[::1]" can't slip past.

const V4_BLOCKED = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["224.0.0.0", 3],
].map(([a, bits]) => [v4ToInt(a), bits]);

function v4ToInt(a) {
  const p = a.split(".").map(Number);
  return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3];
}

function v4Blocked(a) {
  const n = v4ToInt(a);
  return V4_BLOCKED.some(([base, bits]) => (bits === 0 ? true : (n >>> (32 - bits)) === (base >>> (32 - bits))));
}

// "[::ffff:7f00:1]" (canonical URL form) -> eight 16-bit numbers, or null.
function v6Groups(h) {
  h = h.replace(/^\[|\]$/g, "");
  let tail = [];
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(h);
  if (v4) {
    const n = v4ToInt(v4[1]);
    tail = [n >>> 16, n & 0xffff];
    h = h.slice(0, -v4[1].length) + "x";
  }
  const parts = h.split("::");
  if (parts.length > 2) return null;
  const side = (s) => (s ? s.split(":").filter((x) => x !== "x" && x !== "") : []);
  const left = side(parts[0]), right = side(parts[1] ?? "");
  const fill = 8 - tail.length - left.length - right.length;
  if (parts.length === 1 ? fill !== 0 : fill < 0) return null;
  const g = [...left, ...Array(parts.length === 2 ? fill : 0).fill("0"), ...right].map((x) => parseInt(x, 16));
  const all = [...g, ...tail];
  return all.length === 8 && all.every((x) => Number.isInteger(x) && x >= 0 && x <= 0xffff) ? all : null;
}

function v6Blocked(g) {
  const zeroTo = (i) => g.slice(0, i).every((x) => x === 0);
  if (zeroTo(8)) return true;                                  // ::
  if (zeroTo(7) && g[7] === 1) return true;                    // ::1
  if ((g[0] & 0xfe00) === 0xfc00) return true;                 // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true;                 // fe80::/10 link local
  if ((g[0] & 0xff00) === 0xff00) return true;                 // ff00::/8 multicast
  const embedded = `${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`;
  if (zeroTo(5) && g[5] === 0xffff) return v4Blocked(embedded); // ::ffff:a.b.c.d (IPv4-mapped)
  if (zeroTo(6)) return v4Blocked(embedded);                    // ::a.b.c.d (deprecated IPv4-compatible)
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0)) return v4Blocked(embedded); // NAT64
  return false;
}

export function blockedHost(host) {
  let h = String(host || "").trim().toLowerCase().replace(/\.+$/, "");
  if (!h) return true;
  // Bare IPv6 (as Wisp clients send it) needs brackets for the URL parser.
  if (h.includes(":") && !h.startsWith("[")) h = `[${h}]`;
  let canon;
  try { canon = new URL(`http://${h}/`).hostname; } catch { return true; } // unparseable: refuse
  canon = canon.replace(/\.+$/, "");
  if (canon === "localhost" || /\.(localhost|local|internal)$/.test(canon)) return true;
  if (canon.startsWith("[")) {
    const g = v6Groups(canon);
    return g ? v6Blocked(g) : true;
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(canon)) return v4Blocked(canon);
  return false; // an ordinary hostname; Cloudflare resolves it and refuses private targets itself
}
