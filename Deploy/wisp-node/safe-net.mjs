// Network safety + DNS speed for the Wisp server.
//
// 1. isPrivateIp(): one place that decides which addresses a client may never reach.
//    Uses net.BlockList so every spelling of an address is covered (expanded IPv6, IPv4-mapped
//    IPv6 in dotted or hex form), instead of string prefix checks.
// 2. createSafeLookup(): a `lookup` function for net.connect() that
//      - works with BOTH callback shapes. Node 20+ calls lookup with { all: true } (autoSelectFamily)
//        and expects an array; older code paths expect (address, family);
//      - refuses the connection if ANY answer is private/loopback (DNS-rebinding defence);
//      - caches answers briefly and shares one in-flight lookup between parallel connections,
//        so a page that opens 20 connections to one host does one DNS query, not 20.
import net from "node:net";
import dns from "node:dns";

const BLOCKED = new net.BlockList();
for (const [addr, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["224.0.0.0", 3],
]) BLOCKED.addSubnet(addr, bits, "ipv4");
// No ::ffff:0:0/96 rule on purpose: BlockList already checks IPv4-mapped IPv6 addresses (::ffff:127.0.0.1,
// ::ffff:7f00:1) against the IPv4 rules above, and a /96 rule would match every IPv4 address.
for (const [addr, bits] of [
  ["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8],
]) BLOCKED.addSubnet(addr, bits, "ipv6");

export function isPrivateIp(ip, allowPrivate = false) {
  if (allowPrivate) return false;
  try {
    const bare = String(ip).split("%")[0]; // drop IPv6 zone id (fe80::1%eth0)
    const v = net.isIP(bare);
    if (!v) return true; // not an IP at all: never allow
    return BLOCKED.check(bare, v === 6 ? "ipv6" : "ipv4");
  } catch {
    return true; // anything we can't parse is refused
  }
}

export function createSafeLookup({
  resolve = dns.lookup,
  isBlocked,
  ttlMs = 60_000,
  negativeTtlMs = 5_000,
  maxEntries = 2000,
  now = Date.now,
} = {}) {
  if (typeof isBlocked !== "function") throw new TypeError("isBlocked is required");
  const cache = new Map();    // key -> { at, ttl, addrs | err }
  const inflight = new Map(); // key -> Promise<entry>

  const store = (key, entry) => {
    cache.delete(key);
    cache.set(key, entry);
    while (cache.size > maxEntries) cache.delete(cache.keys().next().value);
  };

  const fresh = (host, family, hints) =>
    new Promise((done) => {
      resolve(host, { family, hints, all: true }, (err, addrs) => {
        if (err) return done({ err, ttl: negativeTtlMs });
        if (!addrs || !addrs.length) {
          return done({ err: Object.assign(new Error(`ENOTFOUND ${host}`), { code: "ENOTFOUND", hostname: host }), ttl: negativeTtlMs });
        }
        if (addrs.some((a) => isBlocked(a.address))) {
          return done({ err: Object.assign(new Error("blocked address"), { code: "EBLOCKED", hostname: host }), ttl: negativeTtlMs });
        }
        done({ addrs, ttl: ttlMs });
      });
    });

  return function lookup(host, opts, cb) {
    if (typeof opts === "function") { cb = opts; opts = {}; }
    opts = opts || {};
    const family = opts.family === "IPv4" ? 4 : opts.family === "IPv6" ? 6 : opts.family | 0;
    const key = String(host).toLowerCase() + "|" + family;

    const reply = (e) => {
      if (e.err) return process.nextTick(cb, e.err);
      const addrs = e.addrs.map((a) => ({ address: a.address, family: a.family }));
      if (opts.all) process.nextTick(cb, null, addrs);
      else process.nextTick(cb, null, addrs[0].address, addrs[0].family);
    };

    const hit = cache.get(key);
    if (hit && now() - hit.at < hit.ttl) return reply(hit);

    let p = inflight.get(key);
    if (!p) {
      p = fresh(host, family, opts.hints).then((e) => {
        e.at = now();
        store(key, e);
        inflight.delete(key);
        return e;
      });
      inflight.set(key, p);
    }
    p.then(reply);
  };
}
