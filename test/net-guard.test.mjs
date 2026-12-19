import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { blockedHost } from "../src/net-guard.js";
import { isPrivateIp } from "../Deploy/wisp-node/safe-net.mjs";

test("Worker guard blocks every spelling of loopback and private addresses", () => {
  for (const h of [
    "127.0.0.1", "2130706433", "0x7f000001", "0x7f.1", "0177.0.0.1", "127.1", "127.0.0.1.",
    "10.1.2.3", "167772161", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254",
    "100.64.0.1", "0.0.0.0", "0", "224.0.0.1", "255.255.255.255",
    "::1", "[::1]", "0:0:0:0:0:0:0:1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "ff02::1",
    "::ffff:127.0.0.1", "::ffff:7f00:1", "[::ffff:10.0.0.1]", "::127.0.0.1", "::2", "64:ff9b::7f00:1",
    "localhost", "LOCALHOST.", "foo.localhost", "printer.local", "metadata.google.internal",
    "", "exa mple.com", "[::1",
  ]) assert.equal(blockedHost(h), true, h);
});

test("Worker guard allows public hosts and addresses", () => {
  for (const h of [
    "example.com", "www.youtube.com", "8.8.8.8", "1.1.1.1", "172.32.0.1", "100.128.0.1",
    "2606:4700:4700::1111", "[2001:4860:4860::8888]", "::ffff:8.8.8.8", "64:ff9b::808:808",
  ]) assert.equal(blockedHost(h), false, h);
});

test("Worker guard and Node Wisp server agree on literal IP addresses", () => {
  const samples = [];
  for (let a = 0; a < 256; a += 3) for (const b of [0, 15, 16, 31, 32, 63, 64, 127, 128, 168, 254, 255]) samples.push(`${a}.${b}.1.2`);
  samples.push("::", "::1", "fc00::", "fbff::1", "fe80::", "febf::1", "fec0::1", "ff00::", "2001:db8::1",
    "::ffff:127.0.0.1", "::ffff:8.8.8.8", "::ffff:192.168.0.1");
  for (const ip of samples) assert.equal(blockedHost(ip), isPrivateIp(ip), ip);
});

test("the Worker Wisp server uses the shared guard and sane flow-control defaults", () => {
  const wisp = fs.readFileSync(new URL("../src/wisp.js", import.meta.url), "utf8");
  assert.match(wisp, /import \{ blockedHost \} from "\.\/net-guard\.js"/);
  assert.doesNotMatch(wisp, /function blockedHost/);
  assert.match(wisp, /int\(env\.WISP_BUFFER, 128\)/);
  const node = fs.readFileSync(new URL("../Deploy/wisp-node/server.mjs", import.meta.url), "utf8");
  assert.match(node, /process\.env\.WISP_BUFFER \|\| "128"/);
});
