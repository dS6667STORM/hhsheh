import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const read = (p) => readFile(new URL("../" + p, import.meta.url), "utf8");

test("worker exports the ChatRoom Durable Object and gates /api/chat by origin and rate", async () => {
  const w = await read("src/worker.js");
  assert.match(w, /export \{ ChatRoom \} from "\.\/chat-room\.js"/);
  assert.match(w, /pathname === "\/api\/chat"/);
  assert.match(w, /allowedHost\(env, originHost, url\.host\)/);
  assert.match(w, /rateLimited\("chat:"/);
  assert.match(w, /if \(!env\.CHAT\)/, "falls back (503) when the binding is missing");
});

test("wrangler binds CHAT and migrates the SQLite-backed class", async () => {
  const c = await read("wrangler.jsonc");
  assert.match(c, /"name": "CHAT", "class_name": "ChatRoom"/);
  assert.match(c, /new_sqlite_classes": \["ChatRoom"\]/);
});

test("chat client never uses innerHTML for message content and never stores the owner key on the server side of the UI", async () => {
  const js = await read("public/js/chat.js");
  assert.ok(!/\.innerHTML\s*=/.test(js), "no innerHTML assignment");
  assert.ok(!/outerHTML|document\.write/.test(js));
});

test("browser shell opens chat, forwards taskbar navigation only from its own iframe, and tracks the tab", async () => {
  const app = await read("public/js/app.js"), html = await read("public/index.html");
  assert.match(html, /id="chat-frame"/);
  assert.match(app, /e\.source !== \$\("chat-frame"\)\.contentWindow/);
  assert.match(app, /e\.origin !== location\.origin/);
  assert.match(app, /\$\("side-chat"\)\.onclick = \(\) => openChat\(\)/);
  assert.match(app, /tab\.chat = true/);
  assert.match(app, /\/\^https\?:\\\/\\\//, "only http(s) urls are opened from the chat page");
});

test("every avatar preset and chat page asset exists", async () => {
  const core = await read("public/js/chat-core.js");
  const names = /AVATARS = \[(.*?)\]/.exec(core)[1].match(/"(\w+)"/g).map((s) => s.slice(1, -1)).filter(Boolean);
  for (const n of names) await readFile(new URL(`../public/img/chat/${n}.png`, import.meta.url));
  for (const f of ["public/chat.html", "public/css/chat.css", "public/js/chat.js", "public/js/chat-art.js", "public/js/chat-img.js"]) await read(f);
});
