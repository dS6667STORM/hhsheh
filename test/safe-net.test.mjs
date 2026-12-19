import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import dns from "node:dns";
import { isPrivateIp, createSafeLookup } from "../Deploy/wisp-node/safe-net.mjs";

test("isPrivateIp blocks every spelling of private/loopback/link-local", () => {
  const blocked = [
    "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254",
    "100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
    "::1", "::", "0:0:0:0:0:0:0:1", "::ffff:127.0.0.1", "::ffff:7f00:1",
    "fe80::1", "fe80::1%eth0", "fd00::1", "fc00::1", "ff02::1", "not-an-ip",
  ];
  for (const ip of blocked) assert.equal(isPrivateIp(ip), true, `${ip} should be blocked`);
});

test("isPrivateIp allows ordinary public addresses", () => {
  for (const ip of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.15.255.255", "172.32.0.1", "100.63.255.255", "2606:4700:4700::1111"]) {
    assert.equal(isPrivateIp(ip), false, `${ip} should be allowed`);
  }
});

test("isPrivateIp honours the test-only allowPrivate flag", () => {
  assert.equal(isPrivateIp("127.0.0.1", true), false);
});

// ---- createSafeLookup with a fake resolver ----
const fakeResolver = (table, calls = []) => (host, opts, cb) => {
  calls.push({ host, opts });
  setImmediate(() => {
    const a = table[host];
    if (!a) return cb(Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" }));
    cb(null, a.map((address) => ({ address, family: address.includes(":") ? 6 : 4 })));
  });
};
const call = (lookup, host, opts) => new Promise((res) => lookup(host, opts, (...args) => res(args)));

test("returns the array form when called with all:true (Node 20+ autoSelectFamily)", async () => {
  const lookup = createSafeLookup({ resolve: fakeResolver({ "a.test": ["93.184.216.34", "2606:2800::1"] }), isBlocked: isPrivateIp });
  const [err, addrs] = await call(lookup, "a.test", { all: true });
  assert.equal(err, null);
  assert.deepEqual(addrs.map((a) => a.address), ["93.184.216.34", "2606:2800::1"]);
});

test("returns (address, family) when called without all", async () => {
  const lookup = createSafeLookup({ resolve: fakeResolver({ "a.test": ["93.184.216.34"] }), isBlocked: isPrivateIp });
  const [err, address, family] = await call(lookup, "a.test", {});
  assert.deepEqual([err, address, family], [null, "93.184.216.34", 4]);
});

test("caches answers and shares one in-flight lookup between parallel connections", async () => {
  const calls = [];
  const lookup = createSafeLookup({ resolve: fakeResolver({ "a.test": ["93.184.216.34"] }, calls), isBlocked: isPrivateIp });
  await Promise.all(Array.from({ length: 20 }, () => call(lookup, "a.test", { all: true })));
  assert.equal(calls.length, 1, "20 parallel lookups -> 1 DNS query");
  await call(lookup, "a.test", { all: true });
  assert.equal(calls.length, 1, "later lookup served from cache");
});

test("cache expires after the TTL", async () => {
  let t = 0;
  const calls = [];
  const lookup = createSafeLookup({ resolve: fakeResolver({ "a.test": ["93.184.216.34"] }, calls), isBlocked: isPrivateIp, ttlMs: 1000, now: () => t });
  await call(lookup, "a.test", {});
  t = 999; await call(lookup, "a.test", {});
  assert.equal(calls.length, 1);
  t = 1001; await call(lookup, "a.test", {});
  assert.equal(calls.length, 2);
});

test("refuses a host if ANY answer is private (DNS rebinding / mixed answers)", async () => {
  const lookup = createSafeLookup({ resolve: fakeResolver({ "evil.test": ["93.184.216.34", "10.0.0.5"], "lo.test": ["127.0.0.1"] }), isBlocked: isPrivateIp });
  for (const host of ["evil.test", "lo.test"]) {
    const [err] = await call(lookup, host, { all: true });
    assert.equal(err && err.code, "EBLOCKED", host);
  }
});

test("failures are cached briefly, and the cache is bounded", async () => {
  const calls = [];
  const lookup = createSafeLookup({ resolve: fakeResolver({}, calls), isBlocked: isPrivateIp, maxEntries: 2 });
  await call(lookup, "nope.test", {}); await call(lookup, "nope.test", {});
  assert.equal(calls.length, 1, "negative answer cached");
  for (const h of ["a.test", "b.test", "c.test"]) await call(lookup, h, {});
  await call(lookup, "nope.test", {});
  assert.equal(calls.length, 5, "oldest entry was evicted and looked up again");
});

// ---- the real thing: net.connect through the lookup on this Node version ----
function echoServer() {
  return new Promise((res) => { const s = net.createServer((c) => c.end("hi")).listen(0, () => res(s)); });
}
const connectOnce = (opts) => new Promise((res) => {
  const s = net.connect(opts);
  let out = "";
  s.on("data", (d) => (out += d));
  s.on("close", () => res({ out }));
  s.on("error", (e) => res({ err: e }));
});

test("net.connect to a HOSTNAME works through the lookup (regression: ERR_INVALID_IP_ADDRESS on Node 22)", async () => {
  const srv = await echoServer();
  let queries = 0;
  const lookup = createSafeLookup({ resolve: (h, o, cb) => { queries++; dns.lookup(h, o, cb); }, isBlocked: () => false });
  const port = srv.address().port;
  const r1 = await connectOnce({ host: "localhost", port, lookup });
  const r2 = await connectOnce({ host: "localhost", port, lookup });
  srv.close();
  assert.equal(r1.err, undefined, r1.err && r1.err.message);
  assert.equal(r1.out, "hi");
  assert.equal(r2.out, "hi");
  assert.equal(queries, 1, "second connection reused the cached answer");
});

test("net.connect to localhost is refused with the real private-IP rules", async () => {
  const srv = await echoServer();
  const lookup = createSafeLookup({ isBlocked: isPrivateIp });
  const r = await connectOnce({ host: "localhost", port: srv.address().port, lookup });
  srv.close();
  assert.equal(r.err && r.err.code, "EBLOCKED");
});
