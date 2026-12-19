// ProxyKit-backed browser engine.
//
// The browser never talks to ProxyKit directly: every proxied request goes through this Worker, which adds the
// server-side ProxyKit key, translates the response, and rewrites links back through the same route. The key is
// read from env.PROXYKIT_KEY and is never sent to the page.
//
// Public proxy URL format:
//   /api/proxykit/p/https/example.com/some/path?x=1
// Relative links resolve inside that prefix, which keeps scripts, styles and images on the same host.

import { blockedHost } from "./net-guard.js";

export const PROXYKIT_API = "https://studykit.win/api/v1/fetch";
export const PROXYKIT_PREFIX = "/api/proxykit/p/";
export const PROXYKIT_STATUS_PATH = "/api/proxykit/status";
export const PROXYKIT_RUNTIME_PATH = "/api/proxykit/runtime.js";
export const PROXYKIT_KEY_NAME = "PROXYKIT_KEY";

const MAX_BODY = 10 * 1024 * 1024;
const API_TIMEOUT_MS = 45_000;
const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]);
const FORWARD_DIRECT = ["accept", "accept-language", "content-type", "user-agent", "range", "if-none-match", "if-modified-since", "cache-control"];
const DROP_RESP = /^(connection|keep-alive|transfer-encoding|content-length|content-encoding|upgrade|proxy-.*|cf-.*|alt-svc|strict-transport-security|content-security-policy|content-security-policy-report-only|x-frame-options|cross-origin-.*|x-content-type-options|permissions-policy|report-to|nel|set-cookie|pk-set-cookie|x-pk-.*|clear-site-data|link)$/i;
const API_CODES = new Set(["bad_url", "bad_request", "missing_key", "invalid_key", "blocked_address", "rate_limited", "upstream_error"]);

const cleanOrigin = (origin = "") => String(origin || "").replace(/\/+$/, "");

export function isHttpUrl(value) {
  try {
    const u = new URL(value);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password && Boolean(u.hostname);
  } catch { return false; }
}

// Target URL -> public /api/proxykit/p/ URL.
export function proxiedUrl(target, haloOrigin = "") {
  const u = target instanceof URL ? target : new URL(target);
  if (!/^https?:$/.test(u.protocol)) throw new Error("Only http and https can be proxied.");
  return `${cleanOrigin(haloOrigin)}${PROXYKIT_PREFIX}${u.protocol.slice(0, -1)}/${u.host}${u.pathname}${u.search}${u.hash}`;
}

// /api/proxykit/p/https/example.com/x + ?q=1 -> https://example.com/x?q=1
export function targetFromProxyPath(pathname, search = "") {
  const p = String(pathname || "");
  if (!p.startsWith(PROXYKIT_PREFIX)) return null;
  const rest = p.slice(PROXYKIT_PREFIX.length);
  const m = /^(https?)\/(.+)$/i.exec(rest);
  if (!m) return null;
  const scheme = m[1].toLowerCase();
  const hostPath = m[2];
  const slash = hostPath.indexOf("/");
  const host = slash < 0 ? hostPath : hostPath.slice(0, slash);
  if (!host || /[@\s]/.test(host)) return null;
  const path = slash < 0 ? "/" : hostPath.slice(slash);
  try {
    const u = new URL(`${scheme}://${host}${path}${search || ""}`);
    if (u.username || u.password || !u.hostname) return null;
    return u.href;
  } catch { return null; }
}

export function targetFromProxyUrl(value) {
  try {
    const u = new URL(value);
    const target = targetFromProxyPath(u.pathname, u.search);
    // The fragment never reaches the Worker; browsers keep it on the proxy URL. Carry it back when decoding.
    return target ? target + (u.hash || "") : null;
  } catch { return null; }
}

// Resolve any reference found in HTML/CSS/JS against the page's real URL, then wrap it in the proxy path.
export function proxyReference(raw, baseUrl, haloOrigin = "") {
  if (raw == null) return raw;
  const s = String(raw).trim();
  if (!s || s.startsWith("#")) return raw;
  if (/^(data|blob|javascript|mailto|tel|sms|about|magnet|chrome|file|ftp):/i.test(s)) return raw;
  if (/^wss?:/i.test(s)) return raw; // ProxyKit is HTTP-only; WebSockets are not tunnelled.
  if (s.startsWith(PROXYKIT_PREFIX)) return raw;
  try {
    const halo = haloOrigin ? new URL(haloOrigin) : null;
    if (halo && /^https?:\/\//i.test(s)) {
      const abs = new URL(s);
      if (abs.origin === halo.origin && abs.pathname.startsWith(PROXYKIT_PREFIX)) return s;
    }
    const u = new URL(s, baseUrl);
    if (u.protocol !== "http:" && u.protocol !== "https:") return raw;
    return proxiedUrl(u, haloOrigin);
  } catch { return raw; }
}

export function rewriteCss(css, baseUrl, haloOrigin = "") {
  let out = String(css);
  out = out.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s"']*))\s*\)/gi, (match, d, s, u) => {
    const raw = d ?? s ?? u;
    const next = proxyReference(raw, baseUrl, haloOrigin);
    if (next === raw) return match;
    return `url("${String(next).replace(/"/g, '\\"')}")`;
  });
  // @import "x.css" (the url(...) form is already handled above).
  out = out.replace(/(@import\s+)(["'])([^"'\r\n]+)\2/gi, (match, pre, q, raw) => {
    const next = proxyReference(raw, baseUrl, haloOrigin);
    return next === raw ? match : `${pre}${q}${next}${q}`;
  });
  return out;
}

function jsSpecifier(raw, baseUrl, haloOrigin) {
  if (!raw) return raw;
  // Root-relative, relative and absolute URLs are always safe to wrap. A bare-looking specifier such as
  // "chunk.js" is a relative URL in browsers, while "react" may be an import-map entry, so only wrap the former.
  if (!/^(\/|\.{1,2}\/|https?:\/\/)/i.test(raw) && !/^[\w@./-]+\.(m?js|css|json|wasm)([?#].*)?$/i.test(raw)) return raw;
  return proxyReference(raw, baseUrl, haloOrigin);
}

export function rewriteJs(js, baseUrl, haloOrigin = "") {
  let out = String(js);
  // import ... from "./x.js" / export ... from "/x.js"
  out = out.replace(/(\bfrom\s*)(["'])([^"'\r\n]+)\2/g, (m, pre, q, spec) => `${pre}${q}${jsSpecifier(spec, baseUrl, haloOrigin)}${q}`);
  // import "./x.js"
  out = out.replace(/(\bimport\s*)(["'])([^"'\r\n]+)\2/g, (m, pre, q, spec) => `${pre}${q}${jsSpecifier(spec, baseUrl, haloOrigin)}${q}`);
  // import("./x.js")
  out = out.replace(/(\bimport\s*\(\s*)(["'])([^"'\r\n]+)\2/g, (m, pre, q, spec) => `${pre}${q}${jsSpecifier(spec, baseUrl, haloOrigin)}${q}`);
  // new Worker("./worker.js") / new SharedWorker("/worker.js")
  out = out.replace(/(\bnew\s+(?:Shared)?Worker\s*\(\s*)(["'])([^"'\r\n]+)\2/g, (m, pre, q, spec) => `${pre}${q}${jsSpecifier(spec, baseUrl, haloOrigin)}${q}`);
  // importScripts("/x.js")
  out = out.replace(/(\bimportScripts\s*\(\s*)(["'])([^"'\r\n]+)\2/g, (m, pre, q, spec) => `${pre}${q}${jsSpecifier(spec, baseUrl, haloOrigin)}${q}`);
  return out;
}

const URL_ATTR_RE = /\b(href|src|action|poster|data|formaction|background|cite|longdesc|manifest|ping|codebase)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
const SRCSET_RE = /\b(srcset|imagesrcset)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const STYLE_ATTR_RE = /(\bstyle\s*=\s*)(["'])([\s\S]*?)\2/gi;
const STYLE_BLOCK_RE = /(<style\b[^>]*>)([\s\S]*?)(<\/style\s*>)/gi;
const INTEGRITY_RE = /\s+integrity\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi;
const META_REFRESH_RE = /<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/gi;

function rewriteSrcset(value, baseUrl, haloOrigin) {
  if (value.includes("data:")) return value;
  return value.split(",").map((part) => {
    const trimmed = part.trim();
    if (!trimmed) return trimmed;
    const m = /^(\S+)([\s\S]*)$/.exec(trimmed);
    if (!m) return trimmed;
    return proxyReference(m[1], baseUrl, haloOrigin) + m[2];
  }).join(", ");
}

const inlineJson = (value) => JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

// Rewrite a full HTML document. `baseUrl` is the final target URL (after redirects), not the halo URL.
export function rewriteHtml(html, baseUrl, haloOrigin = "", config = {}) {
  const base = new URL(baseUrl).href;
  let out = String(html);

  // A document's first <base href> changes how every later relative URL resolves. Work out that effective base
  // from the original markup before rewriting anything (a root-relative base such as "/app/" stays on the target).
  let effectiveBase = base;
  const baseTag = /<base\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(out);
  if (baseTag) {
    const rawBase = (baseTag[1] ?? baseTag[2] ?? baseTag[3] ?? "").trim();
    try { effectiveBase = new URL(rawBase, base).href; } catch {}
  }

  // Integrity hashes describe the site's original bytes; we necessarily change the text, so drop them.
  out = out.replace(INTEGRITY_RE, "");

  // <base href="..."> must point at the proxy path, just like every other URL.
  out = out.replace(URL_ATTR_RE, (match, attr, d, s, u) => {
    const raw = d ?? s ?? u;
    const isPing = attr.toLowerCase() === "ping";
    const next = isPing ? raw.split(/\s+/).map((x) => proxyReference(x, effectiveBase, haloOrigin)).join(" ") : proxyReference(raw, effectiveBase, haloOrigin);
    if (next === raw) return match;
    const quote = d != null ? '"' : s != null ? "'" : (String(next).includes(" ") ? '"' : "");
    return `${attr}=${quote}${next}${quote}`;
  });
  out = out.replace(SRCSET_RE, (match, attr, d, s) => {
    const q = d != null ? '"' : "'";
    const raw = d ?? s;
    return `${attr}=${q}${rewriteSrcset(raw, effectiveBase, haloOrigin)}${q}`;
  });
  out = out.replace(STYLE_ATTR_RE, (match, pre, q, css) => `${pre}${q}${rewriteCss(css, effectiveBase, haloOrigin)}${q}`);
  out = out.replace(STYLE_BLOCK_RE, (match, open, css, close) => `${open}${rewriteCss(css, effectiveBase, haloOrigin)}${close}`);
  out = out.replace(META_REFRESH_RE, (tag) => tag.replace(/(content\s*=\s*)(["'])([\s\S]*?)\2/i, (m, pre, q, content) => {
    const next = content.replace(/(url\s*=\s*)([^;]+)/i, (mm, p, raw) => {
      const value = raw.trim().replace(/^["']|["']$/g, "");
      return p + proxyReference(value, effectiveBase, haloOrigin);
    });
    return `${pre}${q}${next}${q}`;
  }));

  const cfg = {
    prefix: PROXYKIT_PREFIX,
    target: base,
    base: effectiveBase,
    host: new URL(base).host,
    cookiePrefix: cookiePrefix(new URL(base).host),
    ...config,
  };
  const boot = `<script>window.__HALO_PK__=${inlineJson(cfg)};</script><script src="${PROXYKIT_RUNTIME_PATH}"></script>`;
  if (/<head\b[^>]*>/i.test(out)) out = out.replace(/<head\b[^>]*>/i, (m) => m + boot);
  else if (/<html\b[^>]*>/i.test(out)) out = out.replace(/<html\b[^>]*>/i, (m) => m + `<head>${boot}</head>`);
  else if (/<!doctype[^>]*>/i.test(out)) out = out.replace(/<!doctype[^>]*>/i, (m) => m + boot);
  else out = boot + out;
  return out;
}

/* ---------- cookie translation ----------
   The browser only sends Halo's own cookies to this origin. Target cookies are stored under a per-host prefix
   (__pk_<hex host>_<name>) with Path=/api/proxykit/p/, then filtered back into a target Cookie header. */
const hex = (s) => [...new TextEncoder().encode(String(s).toLowerCase())].map((b) => b.toString(16).padStart(2, "0")).join("");
export const cookiePrefix = (host) => `__pk_${hex(host)}_`;

export function cookieHeaderFor(header, host) {
  const prefix = cookiePrefix(host);
  const out = [];
  for (const part of String(header || "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    if (!name.startsWith(prefix)) continue;
    const original = name.slice(prefix.length);
    if (!original) continue;
    out.push(`${original}=${part.slice(i + 1).trim()}`);
  }
  return out.join("; ");
}

// ProxyKit returns cookies in pk-set-cookie (one or several, possibly comma-joined by the runtime's Headers).
export function splitSetCookies(value) {
  if (!value) return [];
  return String(value).split(/,(?=\s*[!#$%&'*+\-.^_`|~0-9A-Za-z]+=)/).map((x) => x.trim()).filter(Boolean);
}

export function rewriteSetCookie(sc, host, haloIsHttps = true) {
  const parts = String(sc || "").split(";");
  const pair = parts.shift() || "";
  const eq = pair.indexOf("=");
  if (eq <= 0) return null;
  const name = pair.slice(0, eq).trim();
  const value = pair.slice(eq + 1).trim();
  if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name)) return null;
  const attrs = [];
  let sameSiteNone = false;
  for (const rawAttr of parts) {
    const attr = rawAttr.trim();
    if (!attr) continue;
    const lower = attr.toLowerCase();
    if (lower.startsWith("domain=")) continue; // host-only on the Halo origin; the name prefix carries the host
    if (lower.startsWith("path=")) continue;   // all proxied cookies share the proxy prefix path
    if (lower.startsWith("partitioned")) continue;
    if (lower === "secure") { if (haloIsHttps) attrs.push("Secure"); continue; }
    if (lower.startsWith("samesite=")) { if (lower.includes("none")) sameSiteNone = true; attrs.push(attr); continue; }
    attrs.push(attr);
  }
  if (sameSiteNone && !haloIsHttps) {
    const i = attrs.findIndex((a) => /^samesite=/i.test(a));
    if (i >= 0) attrs[i] = "SameSite=Lax";
  }
  // Expires/Max-Age stay as the site sent them.
  return [`${cookiePrefix(host)}${name}=${value}`, "Path=" + PROXYKIT_PREFIX, ...attrs].join("; ");
}

export function setCookiesFromResponse(apiRes, host, haloIsHttps) {
  const out = [];
  let raws = [];
  try { if (typeof apiRes.headers.getSetCookie === "function") raws = apiRes.headers.getSetCookie().filter((x) => /^(pk-set-cookie|set-cookie)\s*:/i.test(x)); } catch {}
  // getSetCookie only returns set-cookie values on some runtimes, so read pk-set-cookie explicitly as well.
  for (const key of ["pk-set-cookie", "set-cookie"]) {
    const v = apiRes.headers.get(key);
    if (v) raws.push(...splitSetCookies(v));
  }
  for (const raw of raws) {
    const cleaned = raw.replace(/^(?:pk-set-cookie|set-cookie)\s*:\s*/i, "");
    const rewritten = rewriteSetCookie(cleaned, host, haloIsHttps);
    if (rewritten) out.push(rewritten);
  }
  return out;
}

/* ---------- error handling ---------- */

class ProxyError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function friendlyError(code) {
  switch (code) {
    case "missing_key": return [503, "ProxyKit is not configured. Add the PROXYKIT_KEY secret to this Worker (or to .dev.vars for local development), then reload."];
    case "invalid_key": return [502, "ProxyKit rejected the API key. Check that PROXYKIT_KEY holds a valid, active key."];
    case "rate_limited": return [429, "ProxyKit's rate limit was reached. Wait a minute and try again."];
    case "blocked_address": return [403, "ProxyKit blocked that address because it points to a private or local network."];
    case "bad_url": case "bad_request": return [400, "That address is not valid. Enter a full http:// or https:// address."];
    case "upstream_error": return [502, "ProxyKit could not reach that site, or the site took too long to answer."];
    default: return [502, "ProxyKit could not load that page."];
  }
}

async function apiError(apiRes) {
  if (!["400", "401", "403", "429", "502", "504"].includes(String(apiRes.status))) return null;
  // A normal proxied reply carries x-pk-final-url. Missing it plus a known JSON error code means the API itself failed.
  if (apiRes.headers.get("x-pk-final-url")) return null;
  const ct = apiRes.headers.get("content-type") || "";
  if (!/json/i.test(ct)) return null;
  let data = null;
  try { data = await apiRes.clone().json(); } catch { return null; }
  const candidates = [data?.code, data?.error?.code, typeof data?.error === "string" ? data.error : null];
  const code = candidates.find((c) => typeof c === "string" && API_CODES.has(c));
  if (!code) return null;
  return { code, status: apiRes.status };
}

function errorResponse(status, code, message, wantsHtml) {
  if (wantsHtml) {
    const safe = String(message).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>HALO Browser - ${code}</title><style>
      :root{color-scheme:dark}*{box-sizing:border-box}html,body{height:100%;margin:0;background:#000;color:#fff;font:15px/1.55 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
      main{min-height:100%;display:grid;place-items:center;padding:28px;text-align:center}article{max-width:560px}
      .code{font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:#8b8b8b;margin-bottom:14px}
      h1{margin:0 0 12px;font-size:clamp(28px,5vw,46px);line-height:1.08;font-weight:600;letter-spacing:-.02em}
      p{margin:0 0 26px;color:#b9b9b9}button{height:46px;padding:0 24px;border-radius:999px;border:1px solid #fff;background:#fff;color:#000;font:inherit;font-weight:600;cursor:pointer}
      button:hover{background:#d8d8d8}</style></head><body><main><article><div class="code">HALO Browser · ProxyKit · ${String(code).replace(/[^a-z0-9_]/gi, "")}</div>
      <h1>This page couldn't be opened</h1><p>${safe}</p><button onclick="location.reload()">Try again</button></article></main></body></html>`;
    return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
  }
  return new Response(JSON.stringify({ error: code, message }), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

/* ---------- request forwarding ---------- */

function isDocumentRequest(request) {
  const dest = (request.headers.get("sec-fetch-dest") || "").toLowerCase();
  const mode = (request.headers.get("sec-fetch-mode") || "").toLowerCase();
  if (dest) return ["document", "iframe", "frame", "embed", "object"].includes(dest);
  if (mode) return mode === "navigate";
  // Non-browser calls (tests, curl) get document semantics for GET/HEAD.
  return ["GET", "HEAD"].includes(request.method);
}

function refererTarget(request, target) {
  const raw = request.headers.get("referer");
  if (!raw) return "";
  try {
    const ref = new URL(raw);
    const own = new URL(request.url);
    if (ref.origin === own.origin && ref.pathname.startsWith(PROXYKIT_PREFIX)) return targetFromProxyPath(ref.pathname, ref.search) || "";
    return ref.href;
  } catch { return ""; }
}

function forwardHeaders(request, target) {
  const h = new Headers();
  for (const name of FORWARD_DIRECT) {
    const v = request.headers.get(name);
    if (v) h.set(name, v);
  }
  const cookie = cookieHeaderFor(request.headers.get("cookie") || "", target.host);
  if (cookie) h.set("pk-forward-cookie", cookie);
  const xrw = request.headers.get("x-requested-with");
  if (xrw) h.set("pk-forward-x-requested-with", xrw);
  const auth = request.headers.get("authorization");
  if (auth) h.set("pk-forward-authorization", auth);
  const ref = refererTarget(request, target);
  if (ref) h.set("pk-forward-referer", ref);
  if (!["GET", "HEAD"].includes(request.method) || request.headers.get("origin")) h.set("pk-forward-origin", target.origin);
  return h;
}

function decodeText(buffer, contentType) {
  const m = /charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType || "");
  const label = (m && m[1]) || "utf-8";
  try { return new TextDecoder(label).decode(buffer); } catch { return new TextDecoder("utf-8").decode(buffer); }
}

function responseHeaders(apiRes, { text = false, forceNoStore = false } = {}) {
  const h = new Headers();
  apiRes.headers.forEach((v, k) => { if (!DROP_RESP.test(k)) h.set(k, v); });
  if (forceNoStore) h.set("cache-control", "no-store");
  if (text) h.set("content-type", "text/html; charset=utf-8");
  h.set("x-content-type-options", "nosniff");
  h.set("referrer-policy", "no-referrer");
  return h;
}

// Main entry for /api/proxykit/*.
export async function handleProxyKit(request, env, ctx = {}, deps = {}) {
  const url = new URL(request.url);
  const { fetchImpl = fetch, rateLimited = () => false, clientIp = () => "unknown" } = deps;

  if (url.pathname === PROXYKIT_STATUS_PATH) {
    const configured = Boolean(env.PROXYKIT_KEY && String(env.PROXYKIT_KEY).trim());
    return new Response(JSON.stringify({ configured, engine: "proxykit", provider: "ProxyKit", api: "https://studykit.win", keyEnv: PROXYKIT_KEY_NAME }), {
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  }

  if (url.pathname === PROXYKIT_RUNTIME_PATH) {
    try {
      const assetUrl = new URL("/js/proxykit-runtime.js", url.origin);
      const res = await env.ASSETS.fetch(new Request(assetUrl, { method: "GET" }));
      const h = new Headers(res.headers);
      h.set("content-type", "application/javascript; charset=utf-8");
      h.set("cache-control", "public, max-age=300");
      return new Response(res.body, { status: res.status, headers: h });
    } catch {
      return new Response("// runtime unavailable", { status: 503, headers: { "content-type": "application/javascript" } });
    }
  }

  if (!url.pathname.startsWith(PROXYKIT_PREFIX)) {
    return new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });
  }

  const wantsHtml = isDocumentRequest(request);
  const fail = (status, code, message) => errorResponse(status, code, message, wantsHtml);

  // A browser page on another site should not be able to spend this deployment's ProxyKit quota with fetch/XHR.
  const site = (request.headers.get("sec-fetch-site") || "").toLowerCase();
  const mode = (request.headers.get("sec-fetch-mode") || "").toLowerCase();
  if (site === "cross-site" && mode !== "navigate") return fail(403, "cross_site", "Cross-site requests to the proxy are not allowed.");

  if (!ALLOWED_METHODS.has(request.method)) return fail(405, "bad_request", "That HTTP method is not supported by the browser proxy.");
  const targetHref = targetFromProxyPath(url.pathname, url.search);
  if (!targetHref) return fail(400, "bad_url", "The proxied address is not valid.");
  let target;
  try { target = new URL(targetHref); } catch { return fail(400, "bad_url", "The proxied address is not valid."); }
  if (target.protocol !== "https:" && target.protocol !== "http:") return fail(400, "bad_url", "Only http and https addresses can be opened.");
  if (blockedHost(target.hostname)) return fail(403, "blocked_address", "Private and local network addresses cannot be opened through the proxy.");

  const limit = parseInt(env.PROXYKIT_RATE_PER_MINUTE || "1500", 10);
  if (rateLimited("pk:" + clientIp(request), Number.isFinite(limit) ? limit : 1500)) {
    return fail(429, "rate_limited", "This browser has made too many proxy requests in the last minute. Wait a moment and try again.");
  }

  const key = String(env.PROXYKIT_KEY || "").trim();
  if (!key) return fail(503, "missing_key", friendlyError("missing_key")[1]);

  const hasBody = !["GET", "HEAD"].includes(request.method);
  let body;
  if (hasBody) {
    const declared = Number(request.headers.get("content-length") || 0);
    if (declared > MAX_BODY) return fail(413, "too_large", "That upload is larger than ProxyKit's 10 MB request limit.");
    try { body = await request.arrayBuffer(); } catch { return fail(400, "bad_request", "The request body could not be read."); }
    if (body.byteLength > MAX_BODY) return fail(413, "too_large", "That upload is larger than ProxyKit's 10 MB request limit.");
  }

  const api = new URL(PROXYKIT_API);
  api.searchParams.set("url", target.href);
  api.searchParams.set("format", "raw");
  api.searchParams.set("redirect", "follow");
  api.searchParams.set("timeout", "30000");

  const headers = forwardHeaders(request, target);
  headers.set("authorization", `Bearer ${key}`);

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), API_TIMEOUT_MS);
  let apiRes;
  try {
    apiRes = await fetchImpl(api.toString(), { method: request.method, headers, body: hasBody ? body : undefined, redirect: "follow", signal: ctl.signal });
  } catch (err) {
    clearTimeout(timer);
    return fail(ctl.signal.aborted ? 504 : 502, "upstream_error", ctl.signal.aborted ? "ProxyKit did not answer in time. Try again." : "HALO could not reach ProxyKit. Check the Worker's network connection and try again.");
  }
  clearTimeout(timer);

  const apiErr = await apiError(apiRes);
  if (apiErr) {
    const [status, message] = friendlyError(apiErr.code);
    return fail(apiErr.code === "upstream_error" && apiErr.status === 504 ? 504 : status, apiErr.code, message);
  }

  let finalUrl = target.href;
  const reported = apiRes.headers.get("x-pk-final-url");
  if (reported) {
    // Only use a sane http(s) URL as the rewriting base.
    const safe = proxyReference(reported, target.href, ""); // resolves relative; returns raw if not http(s)
    if (safe === reported && isHttpUrl(reported)) finalUrl = reported;
    else if (/^https?:\/\//i.test(reported) && isHttpUrl(reported)) finalUrl = reported;
  }
  const finalU = new URL(finalUrl);

  const ct = apiRes.headers.get("content-type") || "";
  const mime = ct.split(";")[0].trim().toLowerCase();
  const nullBody = apiRes.status === 204 || apiRes.status === 205 || apiRes.status === 304 || request.method === "HEAD";
  const sets = setCookiesFromResponse(apiRes, target.host, url.protocol === "https:");

  const finish = (res) => {
    for (const c of sets) res.headers.append("set-cookie", c);
    return res;
  };

  const isHtml = mime === "text/html" || mime === "application/xhtml+xml";
  const isCss = mime === "text/css";
  const isJs = /^(text|application)\/(x-)?(java|ecma)script$/i.test(mime) || mime === "application/x-javascript";

  // Rewrite documents and code. A fetch()/XHR for an HTML fragment is returned untouched so innerHTML still works.
  const rewriteDoc = isHtml && wantsHtml;
  if (!nullBody && (rewriteDoc || isCss || isJs)) {
    let text;
    try { text = decodeText(await apiRes.arrayBuffer(), ct); } catch { return fail(502, "upstream_error", "The site returned a body that could not be read."); }
    const h = responseHeaders(apiRes, { text: rewriteDoc, forceNoStore: rewriteDoc });
    if (isCss) h.set("content-type", "text/css; charset=utf-8");
    if (isJs) h.set("content-type", "application/javascript; charset=utf-8");
    let out;
    if (rewriteDoc) out = rewriteHtml(text, finalUrl, url.origin, { parentOrigin: url.origin, finalUrl });
    else if (isCss) out = rewriteCss(text, finalUrl, url.origin);
    else out = rewriteJs(text, finalUrl, url.origin);
    return finish(new Response(out, { status: apiRes.status, headers: h }));
  }

  const h = responseHeaders(apiRes, { forceNoStore: isHtml || apiRes.status >= 300 });
  return finish(new Response(nullBody ? null : apiRes.body, { status: apiRes.status, headers: h }));
}

// True when a request is a root-relative URL that escaped a proxied page (for example location.href = "/login").
// The Worker redirects it to the matching proxied URL using the referring page's target origin.
export function escapedProxyRedirect(request) {
  if (!["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"].includes(request.method)) return null;
  const ref = request.headers.get("referer");
  if (!ref) return null;
  let refUrl, own;
  try { refUrl = new URL(ref); own = new URL(request.url); } catch { return null; }
  if (refUrl.origin !== own.origin) return null;
  const base = targetFromProxyPath(refUrl.pathname, refUrl.search);
  if (!base) return null;
  const u = new URL(base);
  const proxied = `${PROXYKIT_PREFIX}${u.protocol.slice(0, -1)}/${u.host}${own.pathname}${own.search}`;
  return new Response(null, { status: request.method === "GET" || request.method === "HEAD" ? 302 : 307, headers: { location: proxied, "cache-control": "no-store" } });
}
