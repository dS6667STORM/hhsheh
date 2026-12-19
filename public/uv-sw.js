// Ultraviolet service worker. Registered with scope /service/ only when the Ultraviolet engine is selected,
// so it never touches HALO's own pages or the Scramjet engine's worker at "/".
importScripts("/uv/uv.bundle.js");
importScripts("/uv-config.js");
importScripts(self.__uv$config.sw);

const uv = new UVServiceWorker();
const isProxied = (event) =>
  typeof uv.route === "function" ? uv.route(event) : event.request.url.startsWith(location.origin + self.__uv$config.prefix);

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  event.respondWith(isProxied(event) ? uv.fetch(event) : fetch(event.request));
});
