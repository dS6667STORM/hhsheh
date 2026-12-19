// Phone-shaped browser tests: iPhone and Android viewports, touch, and a tab that goes to the background and returns.
//
//   npm i -D playwright && npx playwright install chromium webkit && npm run test:e2e
//
// Skips itself when Playwright is not installed. iPhone runs on WebKit when it is installed (closest to Safari
// without a device), otherwise on Chromium with iPhone dimensions; Android runs on Chromium with Pixel dimensions.
// This is emulation: it catches layout and script bugs on phone screens, not real iOS memory pressure.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

let pw = null;
try { pw = await import('playwright'); } catch { /* not installed */ }

const root = fileURLToPath(new URL('../../public/', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };
const serve = () => new Promise((ok) => {
  const server = http.createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
      const file = normalize(join(root, p)); if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end('not found'); }
  });
  server.listen(0, '127.0.0.1', () => ok(server));
});

const phones = [['iPhone 13', 'webkit'], ['Pixel 7', 'chromium']];
for (const [device, engine] of phones) {
  test(`${device}: boots, no sideways scroll, report opens, survives going to the background`, { skip: !pw && 'playwright is not installed' }, async (t) => {
    const external = process.env.E2E_BASE, server = external ? null : await serve();
    const base = external || `http://127.0.0.1:${server.address().port}`;
    let browser;
    try { browser = await pw[engine].launch(); } catch { browser = await pw.chromium.launch(); }   // WebKit not installed: Chromium with the phone's size
    t.after(async () => { await browser?.close(); server?.close(); });
    const ctx = await browser.newContext({ ...pw.devices[device] });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));

    await page.goto(base + '/?standalone=1', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#url', { state: 'attached' });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, `page is ${overflow}px wider than the screen`);

    // Connection report: the toggle can be tapped and shows the route rows.
    await page.evaluate(() => document.getElementById('report-toggle')?.click());
    await page.waitForSelector('#rep-routes', { state: 'attached' });
    await page.waitForSelector('#rep-selftest', { state: 'attached' });
    assert.ok(await page.evaluate(() => !document.getElementById('report-body').hidden), 'report opens');

    // Background and return: the page is hidden (what iOS does when you switch apps) and shown again.
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pagehide'));
    });
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('pageshow'));
    });
    await page.waitForTimeout(300);
    assert.ok(await page.locator('#url').count() > 0, 'UI still present after returning');
    assert.deepEqual(errors, [], 'no uncaught page errors');
  });
}
