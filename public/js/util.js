// Pure helpers shared by the UI. No DOM and no globals, so they can be unit-tested in Node (test/util.test.mjs).

export const SEARCH = {
  duckduckgo: "https://html.duckduckgo.com/html/?q=%s",       // no-JS results page: loads far faster through the proxy
  "duckduckgo-full": "https://duckduckgo.com/?q=%s",           // the full JavaScript site
  bing: "https://www.bing.com/search?q=%s",
  brave: "https://search.brave.com/search?q=%s",
};

export function hueOf(str) { let h = 0; for (const c of str) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
export function letterOf(str) { return (str || "?").replace(/^www\./, "").charAt(0).toUpperCase(); }
export function hostOf(url) { try { return new URL(url).hostname; } catch { return url; } }

// Only http(s) URLs are ever handed to the proxy.
export function sanitize(u) {
  try {
    const url = new URL(u);
    if (!["http:", "https:"].includes(url.protocol)) return null;
    return url.toString();
  } catch { return null; }
}

// Address-bar text -> URL to open: a full URL, a bare host, or a search for `engine`.
export function toUrl(input, engine = "duckduckgo") {
  const v = String(input ?? "").trim();
  if (!v) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v)) return sanitize(v);
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3})(:\d+)?([\/?#].*)?$/i.test(v)) return sanitize("http://" + v);
  if (/^[^\s]+\.[a-z]{2,}(:\d+)?([\/?#].*)?$/i.test(v)) return sanitize("https://" + v);
  return (SEARCH[engine] || SEARCH.duckduckgo).replace("%s", encodeURIComponent(v));
}

export function withTimeout(promise, ms, msg) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(msg)), ms); })])
    .finally(() => clearTimeout(t));
}

export const validWisp = (u) => /^wss?:\/\/[^\s]+$/i.test(u);
export const normWisp = (u) => (u.endsWith("/") ? u : u + "/");
