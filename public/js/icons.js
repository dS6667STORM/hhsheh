// HALO icon set: original 24×24 line logos. app tiles get their own colour.
(() => {
  const C = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
  const box = "M4 4h16v16H4z", ring = C(12, 12, 9), dot = (x, y) => `M${x} ${y}h.01`;
  const spade = "M12 3C9 8 4 10 4 14a4 4 0 0 0 7 2l-2 5h6l-2-5a4 4 0 0 0 7-2c0-4-5-6-8-11z";
  const P = {
    Browser: ring + "M3 12h18M12 3c-4 4-4 14 0 18M12 3c4 4 4 14 0 18",
    Games: "M7 7h10a5 5 0 0 1 4 8c-1 4-4 3-6 0H9c-2 3-5 4-6 0a5 5 0 0 1 4-8zM7 10v4M5 12h4" + dot(16, 11) + dot(18, 13),
    Casino: "M4 18h16M4 18L3 7l5 4 4-7 4 7 5-4-1 11", Chat: "M4 4h16v12H10l-6 5z", Cinema: "M3 9h18v11H3zM3 9l1-4 17-1v3L3 9M8 5l3 3M14 4l3 3",
    AI: "M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z", Music: "M9 18V5l11-2v13" + C(6, 18, 3) + C(17, 16, 3), Bookmarks: "M6 3h12v18l-6-4-6 4z",
    History: ring + "M12 7v5l4 2", Privacy: "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM9 12l2 2 4-4",
    Settings: C(12, 12, 3) + "M12 2v4M12 18v4M2 12h4M18 12h4M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3", Files: "M3 6h6l2 3h10v11H3z", Terminal: box + "M7 9l3 3-3 3M12 15h5",
    Start: ring + C(12, 12, 4), Lock: "M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3", Folder: "M3 6h6l2 3h10v11H3z", File: "M6 3h8l4 4v14H6zM14 3v4h4",
    plinko: dot(12, 4) + dot(9, 9) + dot(15, 9) + dot(6, 14) + dot(12, 14) + dot(18, 14) + C(9, 19, 2), coin: ring + C(12, 12, 5) + "M12 9v6",
    dice: box + dot(8, 8) + dot(12, 12) + dot(16, 16), limbo: "M3 20l6-7 4 3 8-11M15 5h6v6", roulette: ring + C(12, 12, 3) + "M12 3v6M12 15v6M3 12h6M15 12h6",
    slots: "M3 5h18v14H3zM9 5v14M15 5v14M5 10h2M11 12h2M17 14h2", baccarat: spade, war: "M5 4l14 14M19 4L5 18M3 16l5 5M21 16l-5 5",
    wheel: ring + "M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4", spin: "M20 12a8 8 0 1 1-3-6M17 2v5h-5", jackpot: "M7 4h10v5a5 5 0 0 1-10 0zM7 6H3c0 4 2 5 4 5M17 6h4c0 4-2 5-4 5M12 14v5M8 20h8",
    scratch: "M3 6h18v12H3zM7 14l3-4 2 4 3-4 2 4", multiplier: ring + "M8 8l8 8M16 8l-8 8", treasure: "M3 10h18v10H3zM3 10a5 5 0 0 1 5-5h8a5 5 0 0 1 5 5M11 10h2v4h-2z",
    color: C(9, 9, 5) + C(15, 9, 5) + C(12, 15, 5), horses: "M6 21V8a6 6 0 0 1 12 0v13M6 21h3V9a3 3 0 0 1 6 0v12h3", rps: "M6 6a3 3 0 1 0 .1 0M8 11l12 8M8 17L20 5", number: "M9 4L7 20M17 4l-2 16M4 9h17M3 15h17",
    seven: "M5 4h14L9 20", sicbo: "M3 8h8v8H3zM13 4h8v8h-8zM13 14h7v7h-7z", chuck: "M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10",
  };
  const HUE = { Browser:"#2563c9", Games:"#7446c4", Casino:"#8a6512", Chat:"#178a5b", Cinema:"#b5352f", AI:"#1c7f93", Music:"#b83b78", Bookmarks:"#c2701c", History:"#4a5a78", Privacy:"#2c7a3d", Settings:"#585c64", Files:"#b88a16", Terminal:"#26282c" };
  // Your own artwork: put image files in /img/icons/ and list them here, e.g. { Browser: "/img/icons/browser.png" }.
  // Real third-party brand marks are loaded from the Simple Icons CDN.
  // Local HALO artwork remains as a fallback if the CDN is unavailable.
  const CUSTOM = {
    Browser: { src: "https://cdn.simpleicons.org/googlechrome/4285F4", fallback: "/img/icons/browser.svg" },
    Games: { src: "https://cdn.simpleicons.org/xbox/107C10", fallback: "/img/icons/games.svg" },
    Chat: { src: "https://cdn.simpleicons.org/discord/5865F2", fallback: "/img/icons/chat.svg" },
    Cinema: { src: "https://cdn.simpleicons.org/youtube/FF0000", fallback: "/img/icons/cinema.svg" },
    AI: { src: "https://cdn.simpleicons.org/openai/FFFFFF", fallback: "/img/icons/ai.svg" },
    Music: { src: "https://cdn.simpleicons.org/spotify/1DB954", fallback: "/img/icons/music.svg" },
    Files: { src: "https://cdn.simpleicons.org/googledrive/4285F4", fallback: "/img/icons/files.svg" },
    Privacy: { src: "https://cdn.simpleicons.org/duckduckgo/DE5833", fallback: "/img/icons/privacy.svg" },
    // HALO-native/system utilities keep their own icons rather than borrowing unrelated brands.
    Casino: { fallback: "/img/icons/casino.svg" },
    Bookmarks: { fallback: "/img/icons/bookmarks.svg" },
    History: { fallback: "/img/icons/history.svg" },
    Settings: { fallback: "/img/icons/settings.svg" },
    Terminal: { fallback: "/img/icons/terminal.svg" },
    Start: { fallback: "/img/icons/start.svg" }
  };
  window.haloIcon = (name, size = 24) => {
    const svg = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[name] || P.File}"/></svg>`;
    if (CUSTOM[name]) {
      const item = CUSTOM[name];
      if (item.src) {
        return `<img src="${item.src}" alt="${name} logo" width="${size * 1.8}" height="${size * 1.8}" style="object-fit:contain;vertical-align:middle" onerror="this.onerror=null;this.src='${item.fallback}'">`;
      }
      return `<img src="${item.fallback}" alt="" width="${size * 1.8}" height="${size * 1.8}" style="object-fit:contain;vertical-align:middle">`;
    }
    return HUE[name] ? `<span style="display:inline-grid;place-items:center;width:${size * 1.8}px;height:${size * 1.8}px;border-radius:28%;background:linear-gradient(180deg,#fff6 0,#fff1 48%,#0000 50%,#0003),${HUE[name]};box-shadow:inset 0 1px 0 #fff8,inset 0 -2px 4px #0005,0 3px 8px #0007;color:#fff;vertical-align:middle">${svg}</span>` : svg;
  };
})();
