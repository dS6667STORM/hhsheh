// Injected into every HTML page opened through the ProxyKit engine (see src/proxykit.js).
// Static links are already rewritten by the Worker; this runtime catches URLs created later by page scripts.
(function () {
  "use strict";
  var cfg = window.__HALO_PK__;
  if (!cfg || !cfg.prefix) return;

  var PREFIX = cfg.prefix;
  var ORIGIN = location.origin;
  var PARENT_ORIGIN = cfg.parentOrigin || ORIGIN;
  var state = { target: cfg.target, host: cfg.host || "" };
  var nativeOpen = window.open;
  var URL_ATTRS = ["href", "src", "action", "poster", "data", "formaction", "background", "cite", "longdesc", "manifest", "ping", "codebase", "srcset", "imagesrcset"];

  function safeUrl(raw, base) {
    try { return new URL(raw, base || state.target); } catch (e) { return null; }
  }
  function isProxyPath(pathname) { return typeof pathname === "string" && pathname.indexOf(PREFIX) === 0; }

  function targetOfProxyUrl(abs) {
    var u = safeUrl(abs, location.href);
    if (!u || u.origin !== ORIGIN || !isProxyPath(u.pathname)) return null;
    var m = /^(https?)\/(.+)$/i.exec(u.pathname.slice(PREFIX.length));
    if (!m) return null;
    var hostPath = m[2], slash = hostPath.indexOf("/");
    var host = slash < 0 ? hostPath : hostPath.slice(0, slash);
    var path = slash < 0 ? "/" : hostPath.slice(slash);
    var x = safeUrl(m[1].toLowerCase() + "://" + host + path + u.search);
    return x ? x.href : null;
  }

  // Any URL the page might mean -> the /api/proxykit/p/ URL the browser must request.
  function toProxy(input, base) {
    if (input == null) return input;
    var raw = String(input);
    if (!raw || raw.charAt(0) === "#") return input;
    if (/^(data|blob|javascript|about|mailto|tel|sms|magnet|chrome|file|ftp):/i.test(raw)) return input;
    if (/^wss?:/i.test(raw)) return input;
    var direct = safeUrl(raw, location.href);
    if (direct && direct.origin === ORIGIN && isProxyPath(direct.pathname)) return direct.href;
    var u = safeUrl(raw, base || state.target);
    if (!u) return input;
    // A root-relative path accidentally resolved against the Halo origin: reinterpret it against the real site.
    if (u.origin === ORIGIN) {
      u = safeUrl(u.pathname + u.search + u.hash, state.target);
      if (!u) return input;
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") return input;
    return ORIGIN + PREFIX + u.protocol.slice(0, -1) + "/" + u.host + u.pathname + u.search + u.hash;
  }

  // Raw / already-proxied URL -> real target URL (or null when it is not an http(s) address).
  function toTarget(input) {
    if (input == null) return null;
    var raw = String(input);
    if (!raw || raw.charAt(0) === "#") return null;
    if (/^(data|blob|javascript|about|mailto|tel|sms|magnet|chrome|file|ftp):/i.test(raw)) return null;
    var direct = safeUrl(raw, location.href);
    if (direct && direct.origin === ORIGIN && isProxyPath(direct.pathname)) return targetOfProxyUrl(direct.href);
    var t = safeUrl(raw, state.target);
    return t && (t.protocol === "http:" || t.protocol === "https:") ? t.href : null;
  }

  function post(message) {
    try {
      if (window.parent && window.parent !== window) {
        message.source = "halo-proxykit";
        window.parent.postMessage(message, PARENT_ORIGIN);
      }
    } catch (e) {}
  }
  function notify(type) {
    post({ type: type, url: state.target, title: document.title || "" });
  }
  function askOpen(url) {
    if (window.parent && window.parent !== window) post({ type: "open", url: url });
    else nativeOpen.call(window, toProxy(url), "_blank", "noopener");
  }

  /* ---------- URL attributes (static + dynamically inserted DOM) ---------- */
  function rewriteSrcset(raw) {
    if (raw.indexOf("data:") >= 0) return raw;
    return raw.split(",").map(function (part) {
      var t = part.trim(); if (!t) return t;
      var m = /^(\S+)([\s\S]*)$/.exec(t); if (!m) return t;
      return toProxy(m[1]) + m[2];
    }).join(", ");
  }
  function rewriteAttr(el, name) {
    var raw;
    try { raw = el.getAttribute(name); } catch (e) { return; }
    if (raw == null) return;
    var next;
    if (name === "srcset" || name === "imagesrcset") next = rewriteSrcset(raw);
    else if (name === "ping") next = raw.split(/\s+/).map(function (x) { return toProxy(x); }).join(" ");
    else next = toProxy(raw);
    if (next !== raw) {
      try { el.setAttribute(name, next); } catch (e) {}
    }
  }
  function fixElement(el) {
    if (!el || el.nodeType !== 1) return;
    for (var i = 0; i < URL_ATTRS.length; i++) if (el.hasAttribute && el.hasAttribute(URL_ATTRS[i])) rewriteAttr(el, URL_ATTRS[i]);
    if (!el.querySelectorAll) return;
    var found = el.querySelectorAll("[href],[src],[action],[poster],[data],[srcset],[imagesrcset],[ping],[background],[cite],[longdesc],[manifest],[formaction],[codebase]");
    for (var j = 0; j < found.length; j++) {
      var node = found[j];
      for (var k = 0; k < URL_ATTRS.length; k++) if (node.hasAttribute(URL_ATTRS[k])) rewriteAttr(node, URL_ATTRS[k]);
    }
  }
  function startObserver() {
    var root = document.documentElement;
    if (!root || typeof MutationObserver === "undefined") return;
    fixElement(root);
    var mo = new MutationObserver(function (mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.type === "attributes" && m.target && m.target.nodeType === 1) rewriteAttr(m.target, m.attributeName);
        for (var j = 0; j < m.addedNodes.length; j++) {
          var n = m.addedNodes[j];
          if (n.nodeType === 1) {
            fixElement(n);
            // A dynamically inserted <base> changes relative URL parsing; keep it on the proxy path.
            if (n.tagName === "BASE" && n.hasAttribute("href")) rewriteAttr(n, "href");
          }
        }
      }
    });
    mo.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: URL_ATTRS });
  }

  /* ---------- click / form handling ---------- */
  document.addEventListener("click", function (e) {
    var el = e.target;
    while (el && el.nodeType === 1 && !(el.tagName === "A" && el.hasAttribute("href"))) el = el.parentElement;
    if (!el || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var raw = el.getAttribute("href");
    if (!raw || raw.charAt(0) === "#") return;
    var proxied = toProxy(raw);
    if (proxied !== raw) el.setAttribute("href", proxied);
    if (el.hasAttribute("download")) return;
    var targetAttr = (el.getAttribute("target") || "").toLowerCase();
    if (targetAttr && targetAttr !== "_self" && targetAttr !== "_top" && targetAttr !== "_parent") {
      var real = toTarget(raw);
      if (real) { e.preventDefault(); askOpen(real); }
    }
  }, true);

  document.addEventListener("submit", function (e) {
    var form = e.target;
    if (!form || form.tagName !== "FORM" || e.defaultPrevented) return;
    var method = (form.getAttribute("method") || "get").toLowerCase();
    var action = form.getAttribute("action");
    if (method !== "get") {
      // POST/PUT/etc: point the action at the proxy (empty action already submits to the current proxy URL).
      if (action != null) form.setAttribute("action", toProxy(action));
      return;
    }
    // GET forms replace the query string; do that on the real target URL, not on the proxy URL.
    e.preventDefault();
    var target = toTarget(action) || state.target;
    var u = safeUrl(target);
    if (!u) return;
    u.search = "";
    try {
      var fd;
      try { fd = new FormData(form, e.submitter || undefined); } catch (err) { fd = new FormData(form); }
      var params = new URLSearchParams();
      fd.forEach(function (value, key) { if (typeof value === "string") params.append(key, value); });
      u.search = params.toString();
    } catch (err) {}
    location.href = toProxy(u.href);
  }, true);

  /* ---------- fetch / XHR / beacon / window.open ---------- */
  if (typeof window.fetch === "function") {
    var nativeFetch = window.fetch;
    window.fetch = function (input, init) {
      try {
        if (typeof Request !== "undefined" && input instanceof Request) {
          var logical = input.url;
          if (!targetOfProxyUrl(logical)) {
            var su = safeUrl(logical, location.href);
            if (su && su.origin === ORIGIN && !isProxyPath(su.pathname)) logical = su.pathname + su.search + su.hash;
          }
          var proxyUrl = toProxy(logical);
          if (init) {
            var baseReq = new Request(proxyUrl, input);
            return nativeFetch.call(this, new Request(baseReq, init));
          }
          return nativeFetch.call(this, new Request(proxyUrl, input));
        }
        return nativeFetch.call(this, toProxy(input), init);
      } catch (err) {
        // Never break the page: fall through to the native implementation if a Request could not be cloned.
        try { return nativeFetch.call(this, typeof input === "string" ? toProxy(input) : input, init); }
        catch (err2) { return Promise.reject(err2); }
      }
    };
  }

  if (window.XMLHttpRequest && XMLHttpRequest.prototype) {
    var nativeXhrOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      var args = Array.prototype.slice.call(arguments);
      args[1] = toProxy(url);
      return nativeXhrOpen.apply(this, args);
    };
  }

  if (navigator.sendBeacon) {
    var nativeBeacon = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = function (url, data) { return nativeBeacon(toProxy(url), data); };
  }

  window.open = function (url, target, features) {
    if (url == null || url === "") return nativeOpen.apply(window, arguments);
    var real = toTarget(url);
    if (!real) return nativeOpen.apply(window, arguments);
    if (window.parent && window.parent !== window) { askOpen(real); return null; }
    return nativeOpen.call(window, toProxy(real), target || "_blank", features);
  };

  /* ---------- history / SPA navigation ---------- */
  function patchHistory(name) {
    var orig = history[name];
    if (typeof orig !== "function") return;
    history[name] = function (stateArg, title, url) {
      var args = Array.prototype.slice.call(arguments);
      if (url != null && url !== "") {
        var real = toTarget(url);
        if (real) {
          state.target = real;
          args[2] = toProxy(real);
          setTimeout(function () { notify("navigate"); }, 0);
        }
      }
      return orig.apply(this, args);
    };
  }
  patchHistory("pushState");
  patchHistory("replaceState");

  function syncFromLocation() {
    var t = targetOfProxyUrl(location.href);
    if (t) { state.target = t; notify("navigate"); }
  }
  window.addEventListener("popstate", syncFromLocation);
  window.addEventListener("hashchange", syncFromLocation);

  /* ---------- document.cookie: hide the per-site cookie prefix from page scripts ---------- */
  try {
    var cookiePrefix = cfg.cookiePrefix || "";
    var desc = Object.getOwnPropertyDescriptor(Document.prototype, "cookie");
    if (cookiePrefix && desc && desc.get && desc.set) {
      Object.defineProperty(document, "cookie", {
        configurable: true,
        enumerable: true,
        get: function () {
          var all = desc.get.call(document);
          if (!all) return "";
          return all.split(/;\s*/).filter(function (part) {
            return part.indexOf(cookiePrefix) === 0;
          }).map(function (part) {
            return part.slice(cookiePrefix.length);
          }).join("; ");
        },
        set: function (value) {
          var s = String(value), semi = s.indexOf(";");
          var pair = semi < 0 ? s : s.slice(0, semi);
          var attrs = semi < 0 ? "" : s.slice(semi);
          var eq = pair.indexOf("=");
          if (eq < 0) return;
          var name = pair.slice(0, eq).trim();
          if (name.indexOf(cookiePrefix) === 0) name = name.slice(cookiePrefix.length);
          attrs = attrs.replace(/;\s*domain=[^;]*/gi, "");
          if (/;\s*path=/i.test(attrs)) attrs = attrs.replace(/;\s*path=[^;]*/gi, "; path=" + PREFIX);
          else attrs += "; path=" + PREFIX;
          desc.set.call(document, cookiePrefix + name + pair.slice(eq) + attrs);
        }
      });
    }
  } catch (e) {}

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { startObserver(); setTimeout(function () { notify("ready"); }, 0); });
  } else {
    startObserver();
    setTimeout(function () { notify("ready"); }, 0);
  }
})();
