import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeFrameUrl, makeUvFrame } from '../public/js/uv-engine.js';

const cfg = { prefix: '/service/', encodeUrl: (u) => encodeURIComponent(u), decodeUrl: (u) => decodeURIComponent(u) };

test('decodeFrameUrl returns the real address behind a proxied URL', () => {
  const real = 'https://example.com/a?b=1';
  assert.equal(decodeFrameUrl('https://halo.example/service/' + encodeURIComponent(real), cfg), real);
  assert.equal(decodeFrameUrl('https://halo.example/other/page', cfg), '');
  assert.equal(decodeFrameUrl('https://halo.example/service/%E0%A4%A', cfg), '');
});

test('UV frame navigates through the prefix and exposes back/forward/reload/url', () => {
  const calls = [];
  const iframe = { src: '', contentWindow: { history: { back: () => calls.push('back'), forward: () => calls.push('fwd') }, location: { href: 'https://h/service/' + encodeURIComponent('https://x.com/'), reload: () => calls.push('reload') } } };
  const f = makeUvFrame(iframe, cfg);
  f.go('https://x.com/');
  assert.equal(iframe.src, '/service/' + encodeURIComponent('https://x.com/'));
  f.back(); f.forward(); f.reload();
  assert.deepEqual(calls, ['back', 'fwd', 'reload']);
  assert.equal(f.url, 'https://x.com/');
});
