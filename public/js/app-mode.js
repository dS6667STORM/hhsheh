// "/" opens HALO OS; /?app=name shows one part of the old home page as its own app.
// Any other query string (for example /?standalone=1) opens the full browser page on its own, with no redirect:
// that is the address the browser e2e tests use, and a bookmark for anyone who wants the browser without the desktop.
(() => {
  const app = new URLSearchParams(location.search).get("app");
  if (!app) { if (location.pathname === "/" && !location.hash && !location.search && top === self) location.replace("/os"); return; }
  const open = { games: "side-games", music: "side-music", bookmarks: "open-bookmarks", history: "open-history", settings: "side-settings", privacy: "side-privacy" }[app];
  let css = '#sidebar,#mobile-nav,a[href="/os"],a[href="/casino"]{display:none!important}';
  if (app === "browser" || app === "music" || app === "cinema") css += "#open-ai,#open-games,#open-bookmarks,#open-history,#open-settings,#bookmark,#online-pill,.top-float,.dash-status,.dcard,.dstats,#report,#quick-row{display:none!important}";
  else css += "header.strip{display:none!important}";
  document.head.append(Object.assign(document.createElement("style"), { textContent: css }));
  if (app === "cinema") addEventListener("load", () => { document.getElementById("url").value = "https://halo-cinema222.yahwizaki123456.workers.dev"; document.getElementById("url-form").requestSubmit(); });
  const go = new URLSearchParams(location.search).get("go");
  if (app === "browser" && go?.startsWith("https://")) addEventListener("load", () => { document.getElementById("url").value = go; document.getElementById("url-form").requestSubmit(); });
  if (open) addEventListener("load", () => document.getElementById(open)?.click());
})();
