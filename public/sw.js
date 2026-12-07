/* HALO BROWSER service worker - routes proxied requests through Scramjet. */
importScripts("/scram/scramjet.all.js");

const { ScramjetServiceWorker } = $scramjetLoadWorker();
const scramjet = new ScramjetServiceWorker();

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  event.respondWith(
    (async () => {
      await scramjet.loadConfig();
      if (scramjet.route(event)) {
        try {
          return await scramjet.fetch(event);
        } catch (err) {
          return new Response(errorPage(event.request.url, String(err && err.message || err)), {
            status: 502,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        }
      }
      return fetch(event.request);
    })()
  );
});

function esc(s) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function errorPage(url, message) {
  return `<!doctype html><meta charset="utf-8"><title>Can't load page</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#050805;color:#e8ffd0;font:16px system-ui}
.c{max-width:520px;padding:32px;border:1px solid #b6ff3c55;border-radius:20px;background:#0c120a;box-shadow:0 0 40px #b6ff3c22}
h1{color:#b6ff3c;margin:0 0 8px}code{color:#b6ff3c;word-break:break-all}</style>
<div class="c"><h1>This page couldn't load</h1><p>HALO couldn't reach <code>${esc(url)}</code>.</p>
<p>${esc(message)}</p><p>The site may be down, blocking proxies, or use features Scramjet doesn't support yet.</p></div>`;
}
