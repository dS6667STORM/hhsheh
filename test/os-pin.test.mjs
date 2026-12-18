import test from 'node:test';
import assert from 'node:assert/strict';
import { makePin, checkPin, validPin, delayAfter } from '../public/js/os-pin.js';

const legacy = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].join('.');

test('a PIN is stored salted and never as typed', async () => {
  const a = await makePin('2468', 1000), b = await makePin('2468', 1000);
  assert.match(a, /^v2:1000:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/);
  assert.ok(!a.includes('2468'));
  assert.notEqual(a, b, 'a fresh salt each time, so equal PINs do not look equal');
});

test('right PIN unlocks, wrong PIN does not', async () => {
  const stored = await makePin('2468', 1000);
  assert.equal((await checkPin('2468', stored)).ok, true);
  assert.equal((await checkPin('2469', stored)).ok, false);
  assert.equal((await checkPin('', stored)).ok, false);
  assert.equal((await checkPin(undefined, stored)).ok, false);
});

test('no PIN set means nothing to check', async () => {
  assert.equal((await checkPin('', '')).ok, true);
  assert.equal((await checkPin('x', null)).ok, true);
});

test('an old unsalted PIN still unlocks and is offered an upgrade', async () => {
  const old = await legacy('13579');
  const good = await checkPin('13579', old);
  assert.equal(good.ok, true);
  assert.match(good.upgrade, /^v2:/);
  assert.equal((await checkPin('13579', good.upgrade)).ok, true, 'the upgraded value works');
  assert.deepEqual(await checkPin('00000', old), { ok: false });
});

test('a damaged stored value fails closed instead of throwing', async () => {
  for (const bad of ['v2:', 'v2:abc:def:ghi', 'v2:0:AAAA:AAAA', 'v2:99999999999:AAAA:AAAA', 'v2:1000::']) {
    assert.equal((await checkPin('2468', bad)).ok, false, bad);
  }
});

test('validPin: 4 to 64 characters', () => {
  assert.equal(validPin('123'), false);
  assert.equal(validPin('1234'), true);
  assert.equal(validPin('x'.repeat(64)), true);
  assert.equal(validPin('x'.repeat(65)), false);
  assert.equal(validPin(1234), false);
});

test('delayAfter: free for two mistakes, then doubling, capped at 30 s', () => {
  assert.deepEqual([0, 1, 2].map(delayAfter), [0, 0, 0]);
  assert.deepEqual([3, 4, 5, 6].map(delayAfter), [1000, 2000, 4000, 8000]);
  assert.equal(delayAfter(50), 30000);
});
