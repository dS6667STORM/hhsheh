/* Wisp server picker: chooses a backend from MEASURED connection latency (time to the server's first
   Wisp packet), remembers results between visits, and avoids needless work and needless switching.

   - Probes in small waves instead of opening every listed server at once (a preferred server such
     as your own gets a head start); the first answer wins and the rest are cancelled.
   - Remembers a smoothed latency and failure count per server, so the next race tries known-fast
     servers first and leaves recently failing ones for last.
   - A stored winner is reused instantly. About once an hour a small re-check (best known + a couple
     of explorers) runs, and the stored winner only changes if a challenger is clearly faster
     (25% and at least 30 ms), or the current one is failing repeatedly.
   What it can't measure: throughput or time-to-first-byte of real sites. Those depend on the
   destination and are not visible from the browser at this layer. */
(function (root) {
  "use strict";

  // Mobile networks (and Safari backgrounding) need more patient probes and faster demotion
  // of dead servers. Desktop is tuned for the lowest possible time-to-first-Wisp-packet.
  const isMobileLike = typeof navigator !== "undefined" && (
    (navigator.maxTouchPoints > 0 && matchMedia("(pointer: coarse)").matches) ||
    /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || "")
  );
  const DEFAULTS = {
    // Desktop: larger waves + short delay = first answer arrives sooner.
    // Mobile: smaller waves + more patience = fewer dropped sockets on flaky radios.
    waveSize: isMobileLike ? 4 : 14,
    waveDelayMs: isMobileLike ? 400 : 45,
    probeTimeoutMs: isMobileLike ? 5000 : 1200,
    verifyTimeoutMs: isMobileLike ? 5500 : 1800,
    alpha: 0.4,                       // adapt quickly to a newly fast server
    failThreshold: isMobileLike ? 1 : 2,
    failBackoffMs: isMobileLike ? 2 * 3600e3 : 3 * 3600e3,
    bestTtlMs: 24 * 3600e3,
    recheckMs: isMobileLike ? 15 * 60e3 : 30 * 60e3,
    recheckTop: 3, recheckExplore: 3,
    switchRatio: 0.72, switchMinGainMs: 40,
  };
  const KEY_STATS = "wispStats";
  const KEY_BEST = "wispBest";

  function create(deps) {
    const { store, probe } = deps; // store: { get(key, default), set(key, value) }; probe(url, ms, cancels) -> ms | null
    const now = deps.now || (() => Date.now());
    const sleep = deps.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    const rng = deps.rng || Math.random;
    const o = Object.assign({}, DEFAULTS, deps.opts);

    const readStats = () => store.get(KEY_STATS, {}) || {};

    function record(url, ms) {
      const st = readStats();
      const s = st[url] || (st[url] = { ms: null, fails: 0, failedAt: 0, okAt: 0 });
      if (ms === null) { s.fails++; s.failedAt = now(); }
      else { s.ms = s.ms === null ? ms : s.ms + o.alpha * (ms - s.ms); s.fails = 0; s.okAt = now(); }
      store.set(KEY_STATS, st);
    }

    function prune(urls) {
      const keep = new Set(urls);
      const st = readStats();
      let changed = false;
      for (const u of Object.keys(st)) if (!keep.has(u)) { delete st[u]; changed = true; }
      if (changed) store.set(KEY_STATS, st);
    }

    // Known-fast first (by smoothed latency), never-tried next (list order), recently failing last.
    function rank(urls) {
      const st = readStats(), t = now();
      const key = (u) => {
        const s = st[u];
        if (!s) return [1, 0];
        if (s.fails >= o.failThreshold && t - s.failedAt < o.failBackoffMs) return [2, s.fails];
        return s.ms === null ? [1, 0] : [0, s.ms];
      };
      return urls.map((u, i) => [u, key(u), i])
        .sort((a, b) => a[1][0] - b[1][0] || a[1][1] - b[1][1] || a[2] - b[2])
        .map((x) => x[0]);
    }

    const safeProbe = (u, ms, cancels) => Promise.resolve().then(() => probe(u, ms, cancels)).catch(() => null);

    // Staged race. Resolves with { url, ms } for the first server to answer, or null if none do.
    async function race(urls, { prefer = [] } = {}) {
      const pre = prefer.filter((u) => urls.includes(u));
      const rest = rank(urls.filter((u) => !pre.includes(u)));
      const waves = [];
      if (pre.length) waves.push(pre);
      for (let i = 0; i < rest.length; i += o.waveSize) waves.push(rest.slice(i, i + o.waveSize));
      if (!waves.length) return null;

      const cancels = [];
      const idle = [];
      let winner = null, pending = 0, launchedAll = false, finish;
      const result = new Promise((r) => (finish = r));
      const whenIdle = () => (pending === 0 ? Promise.resolve() : new Promise((r) => idle.push(r)));

      const launch = (u) => {
        pending++;
        safeProbe(u, o.probeTimeoutMs, cancels).then((ms) => {
          pending--;
          if (pending === 0) for (const f of idle.splice(0)) f();
          if (winner) return; // cancelled or late: not a verdict on this server
          record(u, ms);
          if (ms !== null) { winner = { url: u, ms }; for (const c of cancels) c(); finish(winner); }
          else if (launchedAll && pending === 0) finish(null);
        });
      };

      for (let i = 0; i < waves.length && !winner; i++) {
        for (const u of waves[i]) launch(u);
        // Next wave starts after a short delay, or right away if everything launched so far already failed.
        if (i < waves.length - 1) await Promise.race([sleep(o.waveDelayMs), whenIdle(), result]);
      }
      launchedAll = true;
      if (!winner && pending === 0) finish(null);
      return result;
    }

    // Returns { url, source: "cached" | "race" | "none", needsRecheck }.
    async function choose(urls, opts = {}) {
      prune(urls);
      const t = now();
      const best = store.get(KEY_BEST, null);
      if (best && urls.includes(best.url) && t - best.at < o.bestTtlMs) {
        return { url: best.url, source: "cached", needsRecheck: t - (best.checkedAt ?? best.at) > o.recheckMs };
      }
      const r = await race(urls, opts);
      if (!r) return { url: "", source: "none", needsRecheck: false };
      store.set(KEY_BEST, { url: r.url, ms: r.ms, at: t, checkedAt: t });
      return { url: r.url, source: "race", needsRecheck: false };
    }

    // Quick background check of the stored winner. A failure clears it so the next load re-races.
    async function verify(url) {
      const ms = await safeProbe(url, o.verifyTimeoutMs, null);
      record(url, ms);
      const best = store.get(KEY_BEST, null);
      if (ms === null) { if (best && best.url === url) store.set(KEY_BEST, null); return false; }
      if (best && best.url === url) store.set(KEY_BEST, Object.assign({}, best, { checkedAt: now() }));
      return true;
    }

    const sample = (arr, n) => {
      const a = arr.slice();
      for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
      return a.slice(0, n);
    };

    // Small, quiet re-check. Applies from the next load; never changes the server used by this session.
    async function recheck(urls) {
      const best = store.get(KEY_BEST, null);
      if (!best || !urls.includes(best.url)) return { changed: false };
      const others = urls.filter((u) => u !== best.url);
      const top = rank(others).slice(0, o.recheckTop);
      const explore = sample(others.filter((u) => !top.includes(u)), o.recheckExplore);
      const cands = [best.url, ...top, ...explore];
      const res = await Promise.all(cands.map(async (u) => [u, await safeProbe(u, o.probeTimeoutMs, null)]));
      for (const [u, ms] of res) record(u, ms);

      const st = readStats(), t = now();
      const curOk = res[0][1] !== null;
      const curBad = !curOk && st[best.url].fails >= o.failThreshold;
      const curMs = curOk ? st[best.url].ms : Infinity;
      let pick = null;
      for (const [u, ms] of res.slice(1)) {
        if (ms === null) continue;
        const cms = st[u].ms;
        const clearlyBetter = curOk && cms <= curMs * o.switchRatio && curMs - cms >= o.switchMinGainMs;
        if ((curBad || clearlyBetter) && (!pick || cms < pick.ms)) pick = { url: u, ms: cms };
      }
      if (pick) { store.set(KEY_BEST, { url: pick.url, ms: pick.ms, at: t, checkedAt: t }); return { changed: true, url: pick.url }; }
      store.set(KEY_BEST, Object.assign({}, best, { checkedAt: t }));
      return { changed: false };
    }

    return { race, choose, verify, recheck, rank, record, stats: readStats };
  }

  root.HaloWispPicker = { create, DEFAULTS };
})(typeof globalThis !== "undefined" ? globalThis : self);
