// One place for every "which hosts may this feature touch" rule. No DOM, no Cloudflare APIs, so the browser,
// the Worker and the tests all import the same lists (test/allowlists.test.mjs).
//
//   MEDIA     pictures that may show inline in chat AND that /api/chat/img will fetch for the browser
//   TMDB      the one host the poster route (/api/movies/poster) fetches from
//   GIPHY_API the one host GIF search calls
// Private/loopback targets for the Wisp proxy and the game-art lookup are a different kind of rule (a block list,
// not an allow list) and live in src/net-guard.js, which is tested against Deploy/wisp-node/safe-net.mjs.

export const MEDIA_HOSTS = /^(?:media\d?|c|i)\.giphy\.com$|^i\.imgur\.com$|^cdn\.discordapp\.com$|^media\.discordapp\.net$|^upload\.wikimedia\.org$|^(?:media\d?|c)\.tenor\.com$/;
export const TMDB_IMAGE_HOST = "image.tmdb.org";
export const GIPHY_API_HOST = "api.giphy.com";
export const TENOR_API_HOST = "g.tenor.com";

// https only, no credentials, default port, host on the list. Returns a URL or null.
export function allowedHttps(str, hostOk) {
  try {
    const u = new URL(String(str).trim());
    if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return null;
    return hostOk(u.hostname) ? u : null;
  } catch { return null; }
}

export const isMediaHost = (h) => MEDIA_HOSTS.test(h);
export const safeMediaUrl = (str) => allowedHttps(str, isMediaHost);

// A chat message that is just one allowed image link.
export function mediaUrl(text) {
  const t = String(text).trim(); if (!/^https:\/\/\S+$/.test(t)) return null;
  const u = safeMediaUrl(t); if (!u) return null;
  return /giphy|tenor/.test(u.hostname) || /\.(gif|png|jpe?g|webp)$/i.test(u.pathname) ? u.href : null;
}
