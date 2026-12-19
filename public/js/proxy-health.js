// Proxy failure handling that doesn't touch the DOM, so it can be unit-tested in Node (test/proxy-health.test.mjs).
//   explainFailure(kind, detail) -> { title, hint }  plain-language text for the failure banner
//   backendCandidates(list, bad, own) -> servers worth trying next (never one that already failed this session)
//   createFailover({ ... }) -> failover(reason): marks the current Wisp server bad, races the others,
//                              switches the live engine to the winner, and says what happened.

const TEXT = {
  timeout: { title: "This page is taking too long", hint: "The proxy server may be slow or down. HALO can try a different server." },
  backend: { title: "The proxy server stopped answering", hint: "HALO is switching to another server. Reload the page once it says it has switched." },
  offline: { title: "You're offline", hint: "Check your internet connection. HALO retries when the network is back." },
  engine: { title: "The proxy engine didn't start", hint: "Reload, or switch the Proxy engine in Settings if this keeps happening." },
  nobackend: { title: "No proxy server is reachable", hint: "Every server we tried is down or blocked on this network. Try again later, or add your own in Settings > Wisp server." },
  site: { title: "That site wouldn't load", hint: "The site may block proxies. Try reloading, or open a different page." },
};

export function explainFailure(kind, detail = "") {
  const t = TEXT[kind] || TEXT.site;
  return { title: t.title, hint: t.hint, detail: String(detail || "").slice(0, 200) };
}

export function backendCandidates(list, bad, own = "") {
  const dead = bad instanceof Set ? bad : new Set(bad || []);
  const urls = Array.isArray(list) ? list.filter((u) => !dead.has(u)) : [];
  if (own && !dead.has(own) && !urls.includes(own)) urls.unshift(own);
  return urls;
}

// deps: { picker, getList(), getCurrent(), own, apply(url) -> Promise, notify(text), store }
// apply() swaps the live engine onto the new Wisp URL. Returns "switched" | "none" | "busy" | "off".
export function createFailover(deps) {
  const bad = new Set();
  let busy = false;
  return {
    bad,
    async run(reason = "backend") {
      if (busy) return "busy";
      if (!deps.enabled()) return "off";
      busy = true;
      const current = deps.getCurrent();
      try {
        bad.add(current);
        deps.picker.record(current, null);
        const best = deps.store.get("wispBest", null);
        if (best && best.url === current) deps.store.set("wispBest", null);
        const urls = backendCandidates(deps.getList(), bad, deps.own);
        deps.notify(explainFailure(reason).title + ". Looking for another server…");
        const r = urls.length ? await deps.picker.race(urls) : null;
        if (!r) { deps.notify(explainFailure("nobackend").title + "."); return "none"; }
        await deps.apply(r.url);
        const t = deps.now ? deps.now() : Date.now();
        deps.store.set("wispBest", { url: r.url, ms: r.ms, at: t, checkedAt: t });
        deps.notify("Switched to another server. Reload the page to continue.");
        return "switched";
      } catch (e) {
        deps.notify(explainFailure("backend").title + ".");
        return "none";
      } finally { busy = false; }
    },
  };
}
