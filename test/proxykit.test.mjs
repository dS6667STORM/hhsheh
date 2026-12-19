import test from "node:test";
import assert from "node:assert/strict";
import {
  PROXYKIT_PREFIX, PROXYKIT_API, PROXYKIT_STATUS_PATH, PROXYKIT_RUNTIME_PATH,
  proxiedUrl, targetFromProxyPath, targetFromProxyUrl, proxyReference,
  rewriteHtml, rewriteCss, rewriteJs,
  cookiePrefix, cookieHeaderFor, splitSetCookies, rewriteSetCookie, setCookiesFromResponse,
  handleProxyKit, escapedProxyRedirect,
} from "../src/proxykit.js";

const HALO = "https://halo.test";
const enc = (target) => proxiedUrl(target, HALO);

test("proxy URL paths round-trip http/https targets, including ports and queries", () => {
  const targets = ["https://example.com/", "http://example.com/a/b?x=1&y=2", "https://example.com:8443/p?q=a%20b#frag", "https://xn--bcher-kva.example/"];
  for (const t of targets) {
    const p = enc(t);
    assert.ok(p.startsWith(HALO + PROXYKIT_PREFIX));
    assert.equal(targetFromProxyUrl(p), new URL(t).href);
  }
  assert.equal(targetFromProxyPath("/api/proxykit/p/https/example.com"), "https://example.com/");
  assert.equal(targetFromProxyPath("/api/proxykit/p/ftp/example.com/"), null);
  assert.equal(targetFromProxyPath("/api/proxykit/p/https/user:pw@example.com/"), null);
  assert.equal(targetFromProxyPath("/elsewhere"), null);
});

test("references resolve against the real site and stay unproxied when they should", () => {
  const base = "https://site.example/dir/page.html";
  assert.equal(proxyReference("img/a.png", base, HALO), enc("https://site.example/dir/img/a.png"));
  assert.equal(proxyReference("/root.js", base, HALO), enc("https://site.example/root.js"));
  assert.equal(proxyReference("//cdn.example/x.css", base, HALO), enc("https://cdn.example/x.css"));
  assert.equal(proxyReference("https://other.example/a?b=1", base, HALO), enc("https://other.example/a?b=1"));
  for (const leave of ["#top", "data:image/png;base64,xx", "javascript:void(0)", "mailto:a@b.c", "blob:abc", "wss://socket.example/"]) {
    assert.equal(proxyReference(leave, base, HALO), leave, leave);
  }
});

test("HTML rewriting covers links, assets, srcset, inline CSS, style blocks, base, refresh and integrity", () => {
  const base = "https://site.example/dir/page.html?x=1";
  const html = `<!doctype html><html><head><base href="/app/"><link rel="stylesheet" href="a.css" integrity="sha384-abc" crossorigin>
  <style>.hero{background:url('/img/hero.png')} @import "more.css";</style></head>
  <body style="background:url(bg.jpg)"><a href="/next?q=2">next</a><a href="#part">jump</a>
  <img srcset="/a.png 1x, b.png 2x" src="pic.png"><form action="/search"><button formaction="/go">go</button></form>
  <script src="//cdn.example/lib.js" integrity="sha384-xyz"></script><meta http-equiv="refresh" content="5; url=/after"></body></html>`;
  const out = rewriteHtml(html, base, HALO);
  assert.match(out, new RegExp(`<base href="${HALO}${PROXYKIT_PREFIX}`));
  assert.ok(out.includes(`href="${enc("https://site.example/app/a.css")}"`));
  assert.ok(!out.includes("integrity="));
  assert.ok(out.includes(`url("${enc("https://site.example/img/hero.png")}")`));
  // <base href="/app/"> applies to later relative URLs too (and to style blocks / attributes).
  assert.ok(out.includes(`@import "${enc("https://site.example/app/more.css")}"`));
  assert.ok(out.includes(`url("${enc("https://site.example/app/bg.jpg")}")`), "inline style resolves against the base");
  assert.ok(out.includes(`href="${enc("https://site.example/next?q=2")}"`));
  assert.ok(out.includes('href="#part"'));
  assert.ok(out.includes(`${enc("https://site.example/a.png")} 1x, ${enc("https://site.example/app/b.png")} 2x`));
  assert.ok(out.includes(`action="${enc("https://site.example/search")}"`));
  assert.ok(out.includes(`formaction="${enc("https://site.example/go")}"`));
  assert.ok(out.includes(`src="${enc("https://cdn.example/lib.js")}"`));
  assert.ok(out.includes(`url=${enc("https://site.example/after")}`));
  assert.ok(out.includes(`<script>window.__HALO_PK__=`));
  assert.ok(out.includes(`<script src="${PROXYKIT_RUNTIME_PATH}"></script>`));
  // running it twice must not double-prefix links
  const twice = rewriteHtml(out, base, HALO);
  assert.ok(!twice.includes(`${PROXYKIT_PREFIX}${PROXYKIT_PREFIX}`));
});

test("CSS and JavaScript rewriting resolves root-relative, relative and external module specifiers", () => {
  const css = `.a{background:url(../i/a.png)} @font-face{src:url("/f.woff2")} @import "/x.css"; @import url(https://cdn.example/y.css);`;
  const c = rewriteCss(css, "https://site.example/css/main.css", HALO);
  assert.ok(c.includes(`url("${enc("https://site.example/i/a.png")}")`));
  assert.ok(c.includes(`url("${enc("https://site.example/f.woff2")}")`));
  assert.ok(c.includes(`@import "${enc("https://site.example/x.css")}"`));
  assert.ok(c.includes(`url("${enc("https://cdn.example/y.css")}")`));

  const js = `import x from "/x.js"; import "./y.js"; import("z.js"); import("https://cdn.example/m.js"); import pkg from "pkg";
  export { a } from '../a.js'; const w = new Worker("/worker.js"); importScripts("/w2.js"); const s = "import '/not-code.js'";`;
  const j = rewriteJs(js, "https://site.example/assets/main.js", HALO);
  assert.ok(j.includes(`from "${enc("https://site.example/x.js")}"`));
  assert.ok(j.includes(`import "${enc("https://site.example/assets/y.js")}"`));
  assert.ok(j.includes(`import("${enc("https://site.example/assets/z.js")}")`));
  assert.ok(j.includes(`import("${enc("https://cdn.example/m.js")}")`));
  assert.ok(j.includes(`from "pkg"`));
  assert.ok(j.includes(`from '${enc("https://site.example/a.js")}'`));
  assert.ok(j.includes(`new Worker("${enc("https://site.example/worker.js")}")`));
  assert.ok(j.includes(`importScripts("${enc("https://site.example/w2.js")}")`));
});

test("cookie translation: only the target host's prefixed cookies are forwarded, in their original names", () => {
  const host = "example.com";
  const p = cookiePrefix(host);
  const header = `halo_session=secret; ${p}sid=abc%201; ${cookiePrefix("other.com")}sid=wrong; ${p}theme=dark`;
  assert.equal(cookieHeaderFor(header, host), "sid=abc%201; theme=dark");
  assert.equal(cookieHeaderFor("halo_session=secret", host), "");
  const out = rewriteSetCookie("sid=abc; Domain=.example.com; Path=/app; HttpOnly; SameSite=None; Secure; Expires=Wed, 21 Oct 2030 07:28:00 GMT; Partitioned", host, true);
  assert.ok(out.startsWith(`${p}sid=abc; Path=${PROXYKIT_PREFIX}; HttpOnly; SameSite=None; Secure;`));
  assert.ok(!/Domain|Partitioned|Path=\/app/.test(out));
  assert.match(rewriteSetCookie("a=1; SameSite=None; Secure", host, false), /SameSite=Lax/);
  assert.ok(!/Secure/.test(rewriteSetCookie("a=1; SameSite=None; Secure", host, false)));
  const split = splitSetCookies("a=1; Expires=Wed, 21 Oct 2030 07:28:00 GMT; Path=/, b=2; Path=/");
  assert.equal(split.length, 2);
  const res = new Response("ok", { headers: { "pk-set-cookie": "a=1; Path=/, b=2; Path=/" } });
  assert.deepEqual(setCookiesFromResponse(res, host, true).map((x) => x.split("=")[0]), [`${p}a`, `${p}b`]);
});

function fakeEnv(key = "pk_test_secret") { return { PROXYKIT_KEY: key }; }
const call = (target, { method = "GET", headers = {}, body, env = fakeEnv(), fetchImpl, rateLimited } = {}) => {
  const request = new Request(enc(target), { method, headers, body });
  return handleProxyKit(request, env, {}, { fetchImpl, rateLimited, clientIp: () => "1.2.3.4" });
};

test("status endpoint reports configuration without exposing the key; runtime endpoint is served from assets", async () => {
  for (const configured of [true, false]) {
    const r = await handleProxyKit(new Request(HALO + PROXYKIT_STATUS_PATH), { PROXYKIT_KEY: configured ? "pk_live_supersecret" : "" });
    const j = await r.json();
    assert.equal(j.configured, configured);
    assert.equal(j.engine, "proxykit");
    assert.equal(j.keyEnv, "PROXYKIT_KEY");
    assert.ok(!JSON.stringify(j).includes("supersecret"));
  }
  const env = { ASSETS: { fetch: async () => new Response("globalThis.x=1;", { headers: { "content-type": "text/plain" } }) } };
  const r = await handleProxyKit(new Request(HALO + PROXYKIT_RUNTIME_PATH), env);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /javascript/);
});

test("missing key returns a clear error page and never calls ProxyKit", async () => {
  let called = false;
  const r = await call("https://example.com/", { env: {}, fetchImpl: async () => { called = true; return new Response("x"); }, headers: { "sec-fetch-dest": "document" } });
  assert.equal(r.status, 503);
  assert.equal(called, false);
  const text = await r.text();
  assert.match(text, /PROXYKIT_KEY/);
  assert.match(text, /ProxyKit/);
  assert.match(r.headers.get("content-type"), /text\/html/);
});

test("GET document is fetched via the ProxyKit API with the server-side bearer key and rewritten", async () => {
  let seen;
  const body = `<!doctype html><html><head><title>Example &amp; Co</title></head><body><a href="/about">About</a><img src="logo.png"><script>fetch('/api/data')</script></body></html>`;
  const fetchImpl = async (url, init) => {
    seen = { url, init };
    return new Response(body, { headers: { "content-type": "text/html; charset=utf-8", "x-pk-final-url": "https://example.com/home/", "x-pk-redirects": "1" } });
  };
  const r = await call("https://example.com/", {
    headers: { "sec-fetch-dest": "document", "accept": "text/html", "user-agent": "Test UA", "cookie": `halo_session=do-not-leak; ${cookiePrefix("example.com")}sid=abc`, "referer": enc("https://example.com/prev") },
    fetchImpl,
  });
  assert.equal(r.status, 200);
  const api = new URL(seen.url);
  assert.equal(api.origin + api.pathname, PROXYKIT_API);
  assert.equal(api.searchParams.get("url"), "https://example.com/");
  assert.equal(api.searchParams.get("format"), "raw");
  assert.equal(api.searchParams.get("redirect"), "follow");
  assert.equal(seen.init.headers.get("authorization"), "Bearer pk_test_secret");
  assert.equal(seen.init.headers.get("pk-forward-cookie"), "sid=abc");
  assert.equal(seen.init.headers.get("accept"), "text/html");
  assert.equal(seen.init.headers.get("user-agent"), "Test UA");
  assert.equal(seen.init.headers.get("pk-forward-referer"), "https://example.com/prev");
  const text = await r.text();
  assert.match(r.headers.get("content-type"), /text\/html; charset=utf-8/);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.ok(text.includes(`href="${enc("https://example.com/about")}"`));
  assert.ok(text.includes(`src="${enc("https://example.com/home/logo.png")}"`), "relative URLs resolve against x-pk-final-url");
  assert.ok(text.includes('fetch(\'/api/data\')'), "inline JS is left to the runtime");
  assert.ok(text.includes("window.__HALO_PK__"));
  assert.ok(!text.includes("pk_test_secret"), "key never reaches the page");
  assert.equal(r.headers.get("x-content-type-options"), "nosniff");
});

test("POST forwards method, content type, site headers and body; cookies from ProxyKit are re-scoped to this origin", async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url, init, body: new TextDecoder().decode(init.body) };
    return new Response("{\"ok\":true}", { status: 201, headers: { "content-type": "application/json", "x-pk-final-url": "https://api.example.com/submit", "pk-set-cookie": "sid=new; Domain=.example.com; Path=/; HttpOnly; Secure; SameSite=Lax" } });
  };
  const r = await call("https://api.example.com/submit", {
    method: "POST",
    headers: { "content-type": "application/json", "sec-fetch-dest": "empty", "sec-fetch-mode": "cors", "x-requested-with": "fetch", "authorization": "Bearer site-token" },
    body: JSON.stringify({ a: 1 }),
    fetchImpl,
  });
  assert.equal(r.status, 201);
  assert.equal(seen.init.method, "POST");
  assert.equal(seen.body, '{"a":1}');
  assert.equal(seen.init.headers.get("authorization"), "Bearer pk_test_secret");
  assert.equal(seen.init.headers.get("pk-forward-authorization"), "Bearer site-token");
  assert.equal(seen.init.headers.get("pk-forward-origin"), "https://api.example.com");
  assert.equal(seen.init.headers.get("pk-forward-x-requested-with"), "fetch");
  assert.equal(await r.text(), '{"ok":true}');
  const cookies = r.headers.getSetCookie();
  assert.equal(cookies.length, 1);
  assert.match(cookies[0], new RegExp(`^${cookiePrefix("api.example.com")}sid=new; Path=${PROXYKIT_PREFIX}; HttpOnly; Secure; SameSite=Lax$`));
});

test("HTML fetched as data (not a document) is returned untouched; CSS/JS assets are rewritten", async () => {
  const fake = (ct, body) => async () => new Response(body, { headers: { "content-type": ct, "x-pk-final-url": "https://site.example/a/b" } });
  const fragment = await call("https://site.example/frag", { headers: { "sec-fetch-dest": "empty", "sec-fetch-mode": "cors" }, fetchImpl: fake("text/html", '<a href="/x">x</a>') });
  assert.equal(await fragment.text(), '<a href="/x">x</a>');
  const css = await call("https://site.example/a/s.css", { headers: { "sec-fetch-dest": "style" }, fetchImpl: fake("text/css", "body{background:url(/i.png)}") });
  assert.ok((await css.text()).includes(`url("${enc("https://site.example/i.png")}")`));
  const js = await call("https://site.example/a/m.js", { headers: { "sec-fetch-dest": "script" }, fetchImpl: fake("text/javascript", 'import x from "./x.js";') });
  assert.ok((await js.text()).includes(`from "${enc("https://site.example/a/x.js")}"`));
  assert.match(js.headers.get("content-type"), /javascript/);
});

test("ProxyKit API errors map to friendly statuses instead of being mistaken for the site's own 401/429", async () => {
  const json = (status, obj, headers = {}) => async () => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", ...headers } });
  const cases = [
    [401, { code: "invalid_key" }, 502, "invalid_key"],
    [429, { code: "rate_limited" }, 429, "rate_limited"],
    [403, { error: { code: "blocked_address" } }, 403, "blocked_address"],
    [504, { code: "upstream_error" }, 504, "upstream_error"],
    [400, { code: "bad_url" }, 400, "bad_url"],
  ];
  for (const [up, payload, want, code] of cases) {
    const r = await call("https://example.com/", { headers: { "sec-fetch-dest": "document" }, fetchImpl: json(up, payload) });
    assert.equal(r.status, want, code);
    const text = await r.text();
    assert.match(text, /This page couldn't be opened/);
    assert.ok(text.includes(code));
  }
  // A genuine 401 from the destination site (has x-pk-final-url) must pass through as the page's own response.
  const site = await call("https://example.com/private", { headers: { "sec-fetch-dest": "document" }, fetchImpl: json(401, { code: "invalid_key" }, { "x-pk-final-url": "https://example.com/private" }) });
  assert.equal(site.status, 401);
  assert.match(await site.text(), /invalid_key/);
  // Non-document callers get JSON errors.
  const j = await call("https://example.com/x", { headers: { "sec-fetch-dest": "empty", "sec-fetch-mode": "cors" }, fetchImpl: json(429, { code: "rate_limited" }) });
  assert.equal(j.status, 429);
  assert.equal((await j.json()).error, "rate_limited");
});

test("private targets, unsupported methods, >10 MB bodies and cross-site subresource abuse are refused before calling ProxyKit", async () => {
  const never = async () => { throw new Error("must not call ProxyKit"); };
  for (const t of ["http://127.0.0.1/", "https://10.0.0.1/", "https://localhost/", "https://169.254.169.254/latest", "https://[::1]/"]) {
    assert.ok((await call(t, { fetchImpl: never })).status >= 400, t);
  }
  assert.equal((await call("https://example.com/", { method: "OPTIONS", fetchImpl: never })).status, 405);
  assert.equal((await call("https://example.com/", { method: "POST", body: "x", headers: { "content-length": String(11 * 1024 * 1024) }, fetchImpl: never })).status, 413);
  assert.equal((await call("https://example.com/x", { headers: { "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors" }, fetchImpl: never })).status, 403);
  assert.equal((await call("https://example.com/", { fetchImpl: never, rateLimited: () => true })).status, 429);
});

test("root-relative URLs that escaped a proxied page redirect to the same path on the same target site", () => {
  const req = (path, referer, method = "GET") => new Request(HALO + path, { method, headers: referer ? { referer } : {} });
  const r = escapedProxyRedirect(req("/login?next=1", enc("https://site.example/account/page")));
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location"), `${PROXYKIT_PREFIX}https/site.example/login?next=1`);
  const post = escapedProxyRedirect(req("/submit", enc("https://site.example/form"), "POST"));
  assert.equal(post.status, 307);
  assert.equal(escapedProxyRedirect(req("/login", enc("https://site.example/").replace(HALO, "https://other.test"))), null);
  assert.equal(escapedProxyRedirect(req("/login", HALO + "/some/page")), null);
  assert.equal(escapedProxyRedirect(req("/login", "")), null);
});
