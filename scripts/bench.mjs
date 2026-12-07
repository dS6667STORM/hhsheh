// bench.mjs - real before/after benchmark for HALO BROWSER (Node 18+, no dependencies).
//
//   node bench.mjs run  --base https://your-halo.example --paths /,/app.js,/big.bin \
//                       --runs 20 --concurrency 6 --out before.json
//   node bench.mjs compare before.json after.json
//
// Measures against YOUR deployment, over YOUR network: TTFB (time to response headers),
// total time, download throughput, error rate, and behaviour under parallel load.
// Run it before and after each change. Numbers are only comparable from the same
// machine and network, at similar times of day.

import { writeFileSync, readFileSync } from "node:fs";

const args = process.argv.slice(2);
const cmd = args.shift();
const opt = (name, dflt) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : dflt;
};

const pct = (arr, p) => {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
const r1 = (x) => (x == null ? null : Math.round(x * 10) / 10);

async function timeOne(url) {
  const t0 = performance.now();
  try {
    const res = await fetch(url, { redirect: "follow", headers: { "accept-encoding": "gzip, br" } });
    const ttfb = performance.now() - t0;
    let bytes = 0;
    for await (const chunk of res.body) bytes += chunk.length;
    const total = performance.now() - t0;
    return { ok: res.status < 500, status: res.status, ttfb, total, bytes, cache: res.headers.get("x-halo-cache") };
  } catch (e) {
    return { ok: false, status: 0, ttfb: null, total: performance.now() - t0, bytes: 0, error: String(e.message || e) };
  }
}

async function pool(tasks, concurrency) {
  const out = new Array(tasks.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      for (;;) {
        const i = next++;
        if (i >= tasks.length) return;
        out[i] = await tasks[i]();
      }
    }),
  );
  return out;
}

function summarize(samples) {
  const good = samples.filter((s) => s.ok);
  const ttfb = good.map((s) => s.ttfb);
  const total = good.map((s) => s.total);
  const dl = good.filter((s) => s.bytes >= 16_384 && s.total - s.ttfb > 5);
  const kbps = dl.map((s) => s.bytes / 1024 / ((s.total - s.ttfb) / 1000));
  return {
    n: samples.length,
    errorRate: r1(((samples.length - good.length) / samples.length) * 100),
    ttfbMs: { p50: r1(pct(ttfb, 50)), p95: r1(pct(ttfb, 95)) },
    totalMs: { p50: r1(pct(total, 50)), p95: r1(pct(total, 95)) },
    throughputKBps: { p50: r1(pct(kbps, 50)) },
    cacheHits: samples.filter((s) => s.cache === "HIT").length,
  };
}

async function run() {
  const base = opt("base");
  if (!base) throw new Error("--base is required");
  const paths = opt("paths", "/").split(",");
  const runs = Number(opt("runs", 20));
  const conc = Number(opt("concurrency", 6));
  const out = opt("out");
  const result = { base, when: new Date().toISOString(), runs, concurrency: conc, paths: {} };

  for (const p of paths) {
    const url = new URL(p, base).toString();
    await timeOne(url); // warm-up (DNS, TLS) - discarded, so we measure steady state
    const cold = await timeOne(url);
    const seq = [];
    for (let i = 0; i < runs; i++) seq.push(await timeOne(url));
    const par = await pool(Array.from({ length: runs }, () => () => timeOne(url)), conc);
    result.paths[p] = { firstAfterWarmup: { ttfbMs: r1(cold.ttfb), totalMs: r1(cold.total) }, sequential: summarize(seq), parallel: summarize(par) };
    console.log(`${p}\n  sequential ttfb p50=${result.paths[p].sequential.ttfbMs.p50}ms p95=${result.paths[p].sequential.ttfbMs.p95}ms  errors=${result.paths[p].sequential.errorRate}%`);
    console.log(`  parallel(${conc}) ttfb p50=${result.paths[p].parallel.ttfbMs.p50}ms p95=${result.paths[p].parallel.ttfbMs.p95}ms  errors=${result.paths[p].parallel.errorRate}%`);
  }
  if (out) { writeFileSync(out, JSON.stringify(result, null, 2)); console.log(`saved ${out}`); }
}

function compare() {
  const [a, b] = args.map((f) => JSON.parse(readFileSync(f, "utf8")));
  const d = (x, y) => (x == null || y == null || x === 0 ? "n/a" : `${(((y - x) / x) * 100).toFixed(1)}%`);
  for (const p of Object.keys(a.paths)) {
    if (!b.paths[p]) continue;
    const A = a.paths[p], B = b.paths[p];
    console.log(p);
    console.log(`  seq ttfb p50 ${A.sequential.ttfbMs.p50} -> ${B.sequential.ttfbMs.p50} ms (${d(A.sequential.ttfbMs.p50, B.sequential.ttfbMs.p50)})`);
    console.log(`  seq ttfb p95 ${A.sequential.ttfbMs.p95} -> ${B.sequential.ttfbMs.p95} ms (${d(A.sequential.ttfbMs.p95, B.sequential.ttfbMs.p95)})`);
    console.log(`  par total p95 ${A.parallel.totalMs.p95} -> ${B.parallel.totalMs.p95} ms (${d(A.parallel.totalMs.p95, B.parallel.totalMs.p95)})`);
    console.log(`  throughput p50 ${A.sequential.throughputKBps.p50} -> ${B.sequential.throughputKBps.p50} KB/s (${d(A.sequential.throughputKBps.p50, B.sequential.throughputKBps.p50)})`);
    console.log(`  errors ${A.sequential.errorRate}% -> ${B.sequential.errorRate}%`);
  }
  console.log("Negative % on latency is better; positive % on throughput is better. Small differences are noise unless runs are high and repeated.");
}

if (cmd === "run") await run();
else if (cmd === "compare") compare();
else console.log("usage: node bench.mjs run --base URL [--paths /a,/b] [--runs 20] [--concurrency 6] [--out f.json]\n       node bench.mjs compare before.json after.json");
