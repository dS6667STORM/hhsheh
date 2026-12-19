// HALO OS desktop tests in a real browser: windows, snapping, resizing (mouse and finger), saved layout, lock screen.
//
//   npm i -D playwright && npx playwright install chromium && npm run test:e2e
//
// Skips itself when Playwright is not installed. Chromium only: this checks the window manager's logic and layout, not
// iOS Safari itself, so the touch cases use Chromium's real touch input but still need one pass on an actual iPad.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

let pw = null;
try { pw = await import('playwright'); } catch { /* not installed */ }

const root = fileURLToPath(new URL('../../public/', import.meta.url));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
// Like Cloudflare's html_handling: /os-classic serves os-classic.html, / serves index.html.
const serve = () => new Promise((ok) => {
  const server = http.createServer(async (req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const tries = extname(p) ? [p] : [p, p + '.html'];
    for (const t of tries) {
      const file = normalize(join(root, t));
      if (!file.startsWith(root)) continue;
      let body;
      try { body = await readFile(file); } catch { continue; } // read first: headers must not go out for a file that is not there
      res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' }).end(body);
      return;
    }
    res.writeHead(404).end('not found');
  });
  server.listen(0, '127.0.0.1', () => ok(server));
});

const skip = !pw && 'playwright is not installed';
const server = skip ? null : await serve();
const browser = skip ? null : await pw.chromium.launch();
const base = skip ? '' : `http://127.0.0.1:${server.address().port}`;
after(async () => { await browser?.close(); server?.close(); });

async function desktop(opts = {}) {
  // reducedMotion: windows scale in over 180ms, and getBoundingClientRect includes that transform; measure the settled size.
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 }, reducedMotion: 'reduce', ...opts });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + '/os-classic', { waitUntil: 'load' });
  await page.waitForFunction(() => window.haloOS?.themes && document.querySelector('#icons button'));
  return { context, page, errors };
}
const rect = (page, name) => page.evaluate((n) => { const r = document.querySelector(`.win[aria-label="${n}"]`)?.getBoundingClientRect(); return r && { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom }; }, name);
const bar = (page, name) => page.locator(`.win[aria-label="${name}"] .bar`).boundingBox();
const dragBar = async (page, name, to) => {
  const b = await bar(page, name);
  await page.mouse.move(b.x + 60, b.y + b.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 12 });
  await page.mouse.up();
};

test('the home address opens the desktop, unlocked when no PIN is set', { skip }, async () => {
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const page = await context.newPage();
  await page.goto(base + '/');
  await page.waitForURL('**/os-classic');
  await page.waitForSelector('#icons button');
  assert.equal(await page.locator('#lock').isVisible(), false, 'no PIN, no lock screen at startup');
  assert.equal(await page.locator('.win').count(), 0, 'first visit starts with an empty desktop');
  await context.close();
});

test('a window opens above the taskbar; Terminal reaches the OS through parent.haloOS', { skip }, async () => {
  const { context, page, errors } = await desktop();
  await page.click('#icons button:has-text("Terminal")');
  await page.waitForSelector('.win[aria-label="Terminal"]');
  const frame = page.frameLocator('iframe[title="Terminal"]');
  await frame.locator('#in').fill('apps');
  await frame.locator('#in').press('Enter');
  await frame.locator('#out').filter({ hasText: 'Browser, Games' }).waitFor();
  await frame.locator('#in').fill('theme glass');
  await frame.locator('#in').press('Enter');
  await frame.locator('#out').filter({ hasText: 'Theme set.' }).waitFor();
  assert.equal(await page.evaluate(() => document.querySelector('footer').style.background !== ''), true, 'the theme command reached the shell');
  assert.deepEqual(errors, []);
  await context.close();
});

test('an app that focuses itself while loading does not jump in front of the window you opened last', { skip }, async () => {
  const { context, page } = await desktop();
  await page.evaluate(() => { haloOS.open('Terminal'); haloOS.open('Files'); }); // Terminal autofocuses its input once loaded
  await page.frameLocator('iframe[title="Terminal"]').locator('#in').waitFor();
  await page.waitForTimeout(900);                                                 // past the settling window
  assert.equal(await page.locator('#tasks .on').getAttribute('title'), 'Files');
  const z = (n) => page.evaluate((x) => Number(document.querySelector(`.win[aria-label="${x}"]`).style.zIndex), n);
  assert.ok((await z('Files')) > (await z('Terminal')));
  await page.reload({ waitUntil: 'load' });                                       // and a restored layout keeps its order too
  await page.frameLocator('iframe[title="Terminal"]').locator('#in').waitFor();
  await page.waitForTimeout(900);
  assert.equal(await page.locator('#tasks .on').getAttribute('title'), 'Files');
  await context.close();
});

test('clicking into a background window raises it', { skip }, async () => {
  const { context, page } = await desktop();
  await page.evaluate(() => { haloOS.open('Terminal'); haloOS.open('Files'); });
  await page.frameLocator('iframe[title="Terminal"]').locator('#in').waitFor();
  await page.waitForTimeout(900);
  assert.equal(await page.locator('#tasks .on').getAttribute('title'), 'Files');
  await page.mouse.click(122, 300);                                               // the strip of Terminal's frame that Files does not cover
  await page.waitForFunction(() => document.querySelector('#tasks .on')?.title === 'Terminal');
  await context.close();
});

test('snapping to the left edge fills the left half and stops above the taskbar', { skip }, async () => {
  const { context, page } = await desktop();
  await page.evaluate(() => haloOS.open('Files'));
  await page.waitForSelector('.win[aria-label="Files"]');
  await dragBar(page, 'Files', { x: 2, y: 300 });
  const r = await rect(page, 'Files');
  const footerTop = await page.evaluate(() => document.querySelector('footer').getBoundingClientRect().top);
  assert.equal(Math.round(r.x), 0);
  assert.equal(Math.round(r.w), 512);
  assert.equal(Math.round(r.y), 0);
  assert.ok(r.bottom <= footerTop, `window bottom ${r.bottom} must not reach the taskbar at ${footerTop}`);
  assert.equal(Math.round(r.bottom), 768 - 66, 'bottom edge equals the measured dock');
  await context.close();
});

test('dragging to the top edge maximises; dragging it away restores the old size; double-click toggles', { skip }, async () => {
  const { context, page } = await desktop();
  await page.evaluate(() => haloOS.open('Files'));
  await page.waitForSelector('.win[aria-label="Files"]');
  const before = await rect(page, 'Files');
  await dragBar(page, 'Files', { x: 500, y: 1 });
  let r = await rect(page, 'Files');
  assert.deepEqual([Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.bottom)], [0, 0, 1024, 702]);
  await dragBar(page, 'Files', { x: 600, y: 300 });
  r = await rect(page, 'Files');
  assert.equal(Math.round(r.w), Math.round(before.w), 'back to the size it had before maximising');
  assert.equal(await page.locator('.win.max').count(), 0);
  const b = await bar(page, 'Files');
  await page.mouse.dblclick(b.x + 80, b.y + b.height / 2);
  assert.equal(await page.locator('.win.max').count(), 1, 'double-click maximises');
  const b2 = await bar(page, 'Files');
  await page.mouse.dblclick(b2.x + 80, b2.y + b2.height / 2);
  assert.equal(await page.locator('.win.max').count(), 0, 'and restores');
  await context.close();
});

test('a window cannot be dragged out of reach', { skip }, async () => {
  const { context, page } = await desktop();
  await page.evaluate(() => haloOS.open('Files'));
  await page.waitForSelector('.win[aria-label="Files"]');
  await dragBar(page, 'Files', { x: 1020, y: 760 });
  const r = await rect(page, 'Files');
  assert.ok(r.x <= 1024 - 120, `at least 120px stay on screen (x=${r.x})`);
  assert.ok(r.y + 34 <= 768 - 66, `title bar stays above the taskbar (y=${r.y})`);
  await context.close();
});

test('resizing with the mouse keeps the opposite corner fixed and respects the minimum size', { skip }, async () => {
  const { context, page } = await desktop();
  await page.evaluate(() => haloOS.open('Files'));
  await page.waitForSelector('.win[aria-label="Files"]');
  const before = await rect(page, 'Files');
  const se = await page.locator('.win[aria-label="Files"] .rz[data-d="se"]').boundingBox();
  await page.mouse.move(se.x + 7, se.y + 7);
  await page.mouse.down();
  await page.mouse.move(se.x + 7 - 90, se.y + 7 - 60, { steps: 8 });
  await page.mouse.up();
  let r = await rect(page, 'Files');
  assert.equal(Math.round(r.x), Math.round(before.x));
  assert.equal(Math.round(r.w), Math.round(before.w) - 90);
  assert.equal(Math.round(r.h), Math.round(before.h) - 60);
  const nw = await page.locator('.win[aria-label="Files"] .rz[data-d="nw"]').boundingBox();
  await page.mouse.move(nw.x + 7, nw.y + 7);
  await page.mouse.down();
  await page.mouse.move(nw.x + 900, nw.y + 700, { steps: 8 });
  await page.mouse.up();
  r = await rect(page, 'Files');
  assert.ok(r.w >= 300 && r.h >= 220, `never smaller than 300x220 (got ${r.w}x${r.h})`);
  await context.close();
});

test('resizing with a finger works (this is what the old CSS resize handle could not do on iPad)', { skip }, async () => {
  const { context, page } = await desktop({ hasTouch: true });
  await page.evaluate(() => haloOS.open('Files'));
  await page.waitForSelector('.win[aria-label="Files"]');
  const before = await rect(page, 'Files');
  const se = await page.locator('.win[aria-label="Files"] .rz[data-d="se"]').boundingBox();
  const cdp = await context.newCDPSession(page);
  const x0 = se.x + se.width / 2, y0 = se.y + se.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
  for (let i = 1; i <= 10; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + 8 * i, y: y0 + 5 * i }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const r = await rect(page, 'Files');
  assert.equal(Math.round(r.w), Math.round(before.w) + 80);
  assert.equal(Math.round(r.h), Math.round(before.h) + 50);
  await context.close();
});

test('open windows, their positions, snap state and order come back after a reload', { skip }, async () => {
  const { context, page, errors } = await desktop();
  await page.evaluate(() => { haloOS.open('Files'); haloOS.open('Terminal'); });
  await page.waitForSelector('.win[aria-label="Terminal"]');
  await dragBar(page, 'Files', { x: 1022, y: 300 });                   // snap Files to the right half
  const terminalBefore = await rect(page, 'Terminal');
  await dragBar(page, 'Terminal', { x: 400, y: 260 });                 // move Terminal somewhere specific
  const moved = await rect(page, 'Terminal');
  assert.notDeepEqual(moved, terminalBefore);
  await page.reload({ waitUntil: 'load' });                            // no waiting: the pagehide flush has to save it
  await page.waitForSelector('.win[aria-label="Terminal"]');
  assert.equal(await page.locator('.win').count(), 2);
  const files = await rect(page, 'Files'), term = await rect(page, 'Terminal');
  assert.equal(await page.locator('.win[aria-label="Files"].snap').count(), 1, 'still snapped');
  assert.equal(Math.round(files.x), 512);
  assert.equal(Math.round(term.x), Math.round(moved.x));
  assert.equal(Math.round(term.y), Math.round(moved.y));
  assert.equal(await page.locator('#tasks .on').getAttribute('title'), 'Terminal', 'the same window is in front');
  assert.deepEqual(errors, []);
  await context.close();
});

test('the layout is saved even if the page goes away right after a change (before the 150 ms debounce)', { skip }, async () => {
  const { context, page } = await desktop();
  await page.evaluate(() => { haloOS.open('Files'); location.reload(); });    // same task: only the pagehide flush can save this
  await page.waitForLoadState('load');
  await page.waitForSelector('.win[aria-label="Files"]');
  assert.equal(await page.locator('.win').count(), 1);
  await context.close();
});

test('a window restored as minimised does not load until it is opened', { skip }, async () => {
  const { context, page } = await desktop();
  await page.evaluate(() => { haloOS.open('Files'); haloOS.open('Terminal'); });
  await page.waitForSelector('.win[aria-label="Terminal"]');
  await page.click('#tasks button[title="Files"]');                     // front it, then minimise it with a second click
  await page.click('#tasks button[title="Files"]');
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.win[aria-label="Terminal"]');
  const frameSrc = () => page.evaluate(() => document.querySelector('iframe[title="Files"]').getAttribute('src'));
  assert.equal(await page.locator('.win[aria-label="Files"]').isHidden(), true);
  assert.equal(await frameSrc(), null, 'no network for a window nobody is looking at');
  await page.click('#tasks button[title="Files"]');
  assert.equal(await page.locator('.win[aria-label="Files"]').isVisible(), true);
  assert.equal(await frameSrc(), '/files');
  await context.close();
});

test('"Reopen windows at startup: Off" starts with an empty desktop', { skip }, async () => {
  const { context, page } = await desktop();
  await page.evaluate(() => haloOS.open('Files'));
  await page.waitForSelector('.win[aria-label="Files"]');
  await page.mouse.click(960, 650, { button: 'right' });       // bare desktop, clear of the window
  await page.click('#ctx button:has-text("Reopen windows at startup: On")');
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#icons button');
  assert.equal(await page.locator('.win').count(), 0);
  await context.close();
});

const touch = async (context, page, x, y, holdMs) => {
  const cdp = await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await page.waitForTimeout(holdMs);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
};

test('touch: a long press on the bare desktop opens the menu (Safari sends no right-click); a tap or a press on an icon does not', { skip }, async () => {
  const { context, page } = await desktop({ hasTouch: true });
  await touch(context, page, 960, 650, 120);                                      // a tap
  assert.equal(await page.locator('#ctx').isVisible(), false);
  await touch(context, page, 960, 650, 800);                                      // a hold
  await page.locator('#ctx').waitFor({ state: 'visible' });
  const box = await page.locator('#ctx').boundingBox();
  assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 1024 && box.y + box.height <= 768, 'menu stays on screen');
  await page.waitForTimeout(500);                                                 // finger is up by now, and the menu is still there: the release click did not trigger an item
  assert.equal(await page.locator('#ctx').isVisible(), true, 'lifting the finger does not press the item under it');
  const wall = () => page.evaluate(() => document.body.style.background);
  const before = await wall();
  await page.locator('#ctx button', { hasText: 'Next wallpaper' }).tap();         // a real tap on an item still works
  await page.locator('#ctx').waitFor({ state: 'hidden' });
  assert.notEqual(await wall(), before, 'the tapped item ran');
  const icon = await page.locator('#icons button').first().boundingBox();
  await touch(context, page, icon.x + 40, icon.y + 40, 800);                      // a hold on an icon launches it on release, and must not also open the menu
  assert.equal(await page.locator('#ctx').isVisible(), false);
  await context.close();
});

test('right-click menu: Tidy windows puts snapped and moved windows back on the default cascade', { skip }, async () => {
  const { context, page } = await desktop();
  await page.evaluate(() => { haloOS.open('Files'); haloOS.open('Terminal'); });
  await page.waitForSelector('.win[aria-label="Terminal"]');
  await dragBar(page, 'Files', { x: 1022, y: 300 });                              // snapped to the right half
  await dragBar(page, 'Terminal', { x: 330, y: 320 });                            // moved somewhere else
  assert.equal(await page.locator('.win.snap').count(), 1);
  await page.mouse.click(54, 60, { button: 'right' });                            // right-click on a desktop icon: the menu is for the whole desktop
  await page.click('#ctx button:has-text("Tidy windows")');
  assert.equal(await page.locator('.win.snap').count(), 0);
  const [a, b] = [await rect(page, 'Files'), await rect(page, 'Terminal')];
  assert.deepEqual([a.x, a.y, b.x, b.y].sort((p, q) => p - q), [110, 24, 138, 52].sort((p, q) => p - q), 'back on the default cascade');
  await context.close();
});

test('windows are pulled back on screen when the screen gets smaller', { skip }, async () => {
  const { context, page } = await desktop();
  await page.evaluate(() => haloOS.open('Files'));
  await page.waitForSelector('.win[aria-label="Files"]');
  await dragBar(page, 'Files', { x: 960, y: 560 });
  await page.setViewportSize({ width: 820, height: 600 });
  await page.waitForFunction(() => { const r = document.querySelector('.win[aria-label="Files"]').getBoundingClientRect(); return r.x <= 820 - 120 && r.y + 34 <= 600 - 66; });
  await context.close();
});

test('a snapped window follows the screen size', { skip }, async () => {
  const { context, page } = await desktop();
  await page.evaluate(() => haloOS.open('Files'));
  await page.waitForSelector('.win[aria-label="Files"]');
  await dragBar(page, 'Files', { x: 2, y: 300 });
  await page.setViewportSize({ width: 800, height: 700 });
  await page.waitForFunction(() => { const r = document.querySelector('.win[aria-label="Files"]').getBoundingClientRect(); return Math.round(r.width) === 400 && Math.round(r.bottom) === 700 - 66; });
  await context.close();
});

test('lock screen: appears at startup with a PIN, slows wrong guesses, unlocks with the right one', { skip }, async () => {
  const { context, page, errors } = await desktop();
  const stored = await page.evaluate(async () => (await import('/js/os-pin.js')).makePin('2468', 1000));
  await page.evaluate((v) => localStorage.setItem('halo-os-pin', v), stored);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#lock', { state: 'visible' });
  assert.equal(await page.locator('#lock input').isVisible(), true);
  for (const wrong of ['0000', '1111']) { await page.fill('#lock input', wrong); await page.press('#lock input', 'Enter'); await page.locator('#lock [role=alert]').filter({ hasText: 'Wrong PIN' }).waitFor(); }
  assert.equal(await page.locator('#lock input').isDisabled(), false, 'two misses cost nothing');
  await page.fill('#lock input', '2222'); await page.press('#lock input', 'Enter');
  await page.locator('#lock input:disabled').waitFor();                   // the third miss starts the wait
  assert.match(await page.locator('#lock [role=alert]').innerText(), /Wait \d+s/);
  await page.locator('#lock input:enabled').waitFor({ timeout: 4000 });
  await page.fill('#lock input', '2468');
  await page.press('#lock input', 'Enter');
  await page.locator('#lock').waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('lock screen: the desktop behind it is inert, and an app that grabs focus is made to give it back to the PIN box', { skip }, async () => {
  const { context, page } = await desktop();
  await page.evaluate(() => haloOS.open('Terminal'));
  await page.frameLocator('iframe[title="Terminal"]').locator('#in').waitFor();
  const stored = await page.evaluate(async () => (await import('/js/os-pin.js')).makePin('2468', 1000));
  await page.evaluate((v) => localStorage.setItem('halo-os-pin', v), stored);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#lock', { state: 'visible' });
  const input = page.frameLocator('iframe[title="Terminal"]').locator('#in');
  await input.waitFor();
  assert.equal(await page.evaluate(() => document.querySelector('#desk').inert), true, 'desktop is inert while locked');
  // Even a script inside the app (it focuses its own input on load) must not be able to pull focus out of the lock screen.
  await input.evaluate((el) => el.focus());
  await page.waitForFunction(() => !!document.activeElement.closest('#lock'), null, { timeout: 2000 }); // put back within a poll
  await page.keyboard.type('2468');
  assert.equal(await input.inputValue(), '', 'nothing typed into the app behind the lock');
  await page.keyboard.press('Enter');
  await page.locator('#lock').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => document.querySelector('#desk').inert), false, 'and usable again once unlocked');
  await context.close();
});

test('an old unsalted PIN still unlocks, and is quietly re-saved in the new format', { skip }, async () => {
  const { context, page } = await desktop();
  const old = await page.evaluate(async () => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('13579')))].join('.'));
  await page.evaluate((v) => localStorage.setItem('halo-os-pin', v), old);
  await page.reload({ waitUntil: 'load' });
  await page.fill('#lock input', '13579');
  await page.press('#lock input', 'Enter');
  await page.locator('#lock').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => localStorage.getItem('halo-os-pin')?.startsWith('v2:'));
  await context.close();
});

test('phone-sized screens: windows fill the screen above the taskbar and there are no resize handles', { skip }, async () => {
  const { context, page } = await desktop({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await page.evaluate(() => haloOS.open('Files'));
  await page.waitForSelector('.win[aria-label="Files"]');
  const r = await rect(page, 'Files');
  const footerTop = await page.evaluate(() => document.querySelector('footer').getBoundingClientRect().top);
  assert.equal(Math.round(r.w), 390);
  assert.ok(r.bottom <= footerTop);
  assert.equal(await page.locator('.win .rz').first().isVisible(), false);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no sideways scroll');
  await context.close();
});
