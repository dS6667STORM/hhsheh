import test from 'node:test';
import assert from 'node:assert/strict';
import { toUrl, sanitize, hostOf, hueOf, letterOf, withTimeout, validWisp, normWisp, SEARCH } from '../public/js/util.js';

test('toUrl: full URLs, bare hosts, IPs and localhost', () => {
  assert.equal(toUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.equal(toUrl('example.com'), 'https://example.com/');
  assert.equal(toUrl('example.com:8080/x'), 'https://example.com:8080/x');
  assert.equal(toUrl('localhost:3000'), 'http://localhost:3000/');
  assert.equal(toUrl('192.168.1.1'), 'http://192.168.1.1/');
});

test('toUrl: anything else is a search on the chosen engine, URL-encoded', () => {
  assert.equal(toUrl('cats & dogs', 'bing'), 'https://www.bing.com/search?q=cats%20%26%20dogs');
  assert.equal(toUrl('hello world', 'nope'), SEARCH.duckduckgo.replace('%s', 'hello%20world'));
});

test('toUrl: empty / whitespace / non-string input gives null, never throws', () => {
  for (const v of ['', '   ', null, undefined]) assert.equal(toUrl(v), null);
});

test('non-http(s) schemes are never opened: sanitize refuses them, toUrl refuses or turns them into a search', () => {
  for (const u of ['javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd', 'ftp://x.com', 'blob:https://x.com/1', 'chrome://settings'])
    assert.equal(sanitize(u), null, u);
  for (const u of ['file:///etc/passwd', 'ftp://x.com', 'chrome://settings']) assert.equal(toUrl(u), null, u);
  // No "//" after the scheme: treated as plain text and searched, so the scheme is never navigated to.
  for (const u of ['javascript:alert(1)', 'data:text/html,hi']) assert.ok(toUrl(u).startsWith(SEARCH.duckduckgo.replace('%s', '')), u);
  assert.equal(sanitize('not a url'), null);
  assert.equal(sanitize('http://ok.test'), 'http://ok.test/');
});

test('hostOf / letterOf / hueOf', () => {
  assert.equal(hostOf('https://sub.example.com/x'), 'sub.example.com');
  assert.equal(hostOf('garbage'), 'garbage');
  assert.equal(letterOf('www.zebra.com'), 'Z');
  assert.equal(letterOf(''), '?');
  assert.equal(hueOf('abc'), hueOf('abc'));
  assert.ok(hueOf('anything at all') >= 0 && hueOf('anything at all') < 360);
});

test('withTimeout resolves fast promises and rejects slow ones', async () => {
  assert.equal(await withTimeout(Promise.resolve(7), 50, 'x'), 7);
  await assert.rejects(withTimeout(new Promise(() => {}), 10, 'too slow'), /too slow/);
});

test('validWisp / normWisp', () => {
  assert.ok(validWisp('wss://a.example/wisp/') && validWisp('ws://localhost:4200'));
  assert.ok(!validWisp('https://a.example') && !validWisp('wss://has space'));
  assert.equal(normWisp('wss://a.example/wisp'), 'wss://a.example/wisp/');
  assert.equal(normWisp('wss://a.example/wisp/'), 'wss://a.example/wisp/');
});
