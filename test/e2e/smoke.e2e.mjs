// End-to-end smoke test in a real browser.
//
//   npm i -D playwright && npx playwright install chromium && npm run test:e2e
//
// Skips itself (does not fail) when Playwright is not installed, so `npm test` stays dependency-free.
// It serves public/ with a tiny static server, so it needs no Cloudflare account. It checks that the app boots,
// the UI is wired up and the game library loads. To also load a page THROUGH the proxy, point it at a running
// `wrangler dev` (which has the /wisp/ route):  E2E_BASE=http://localhost:8787 E2E_PROXY=1 npm run test:e2e
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

let chromium = null;
try { ({ chromium } = await import('playwright')); } catch { /* not installed */ }

const root = fileURLToPath(new URL('../../public/', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml' };

function serve() {
  const server = http.createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const file = normalize(join(root, p));
      if (!file.startsWith(root)) { res.writeHead(403).end(); return; }
      const body = await readFile(file);
      res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end('not found'); }
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}

test('HALO boots, wires its UI and loads the game library', { skip: !chromium && 'playwright is not installed' }, async (t) => {
  const external = process.env.E2E_BASE;
  const server = external ? null : await serve();
  const base = external || `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); server?.close(); });

  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#sidebar');
  await page.waitForSelector('#url');

  await page.click('#new-tab');
  assert.ok((await page.locator('#side-tabs > *').count()) >= 1, 'a tab appears after New tab');

  await page.click('#side-games');
  await page.waitForFunction(() => document.body.innerText.length > 200, null, { timeout: 15000 });

  assert.deepEqual(errors, [], 'no uncaught page errors on boot');

  if (process.env.E2E_PROXY) {
    await page.fill('#url', 'https://example.com');
    await page.press('#url', 'Enter');
    const frame = await page.waitForSelector('iframe', { timeout: 30000 });
    const inner = await frame.contentFrame();
    await inner.waitForSelector('text=Example Domain', { timeout: 45000 });
  }
});
