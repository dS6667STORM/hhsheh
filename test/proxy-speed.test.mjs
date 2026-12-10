import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const app = await readFile(new URL('../public/js/app.js', import.meta.url), 'utf8');
const util = await readFile(new URL('../public/js/util.js', import.meta.url), 'utf8');

test('default search uses the no-JS DuckDuckGo page; the full site stays selectable', () => {
  assert.match(util, /duckduckgo: "https:\/\/html\.duckduckgo\.com\/html\/\?q=%s"/);
  assert.match(util, /"duckduckgo-full": "https:\/\/duckduckgo\.com\/\?q=%s"/);
  assert.match(util, /SEARCH\[engine\] \|\| SEARCH\.duckduckgo/);
});

test('engine warm-up runs once the controller is ready and respects Data Saver', () => {
  assert.match(app, /setEngine\("ready"\);\s*warmUp\(\);/);
  assert.match(app, /function warmUp\(\)[\s\S]*?saveData/);
  assert.match(app, /function warmOne\(origin\)[\s\S]*?createFrame\(ifr\)\.go\(/);
});

test('warm-up covers favorites and most-visited sites using tiny robots.txt requests, and re-runs on return', () => {
  assert.match(app, /function warmHosts\(\)[\s\S]*?state\.favorites\.forEach[\s\S]*?state\.history/);
  assert.match(app, /origin \+ "\/robots\.txt"/);
  assert.match(app, /visibilitychange[\s\S]*?warmUp\(\)/);
});
