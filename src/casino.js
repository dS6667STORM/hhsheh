// HALO CASINO: play-money only. All outcomes and balances are decided here.
import { DurableObject } from "cloudflare:workers";
const START = 10000, WEEK = 7 * 864e5;
const rnd = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
const int = (n) => Math.floor(rnd() * n);
const hex = (a) => [...new Uint8Array(a)].map((b) => b.toString(16).padStart(2, "0")).join("");
const sha = async (s) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
async function hash(pw, salt) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 100000 }, k, 256));
}
const weighted = (rows) => { let r = rnd() * rows.reduce((s, x) => s + x[1], 0); return (rows.find((x) => (r -= x[1]) < 0) || rows[0])[0]; };
const table = (rows) => () => { const m = weighted(rows); return [m, `${m}×`]; };
const card = () => 2 + int(13), face = (c) => ({ 11: "J", 12: "Q", 13: "K", 14: "A" })[c] || c;
const die = () => 1 + int(6);
// id: (pick) => [multiplier, text, extra]
const GAMES = {
  coin: (p) => { const r = rnd() < 0.5 ? "Heads" : "Tails"; return [r === p ? 1.96 : 0, r]; },
  dice: (p) => { const r = 1 + int(100), t = +p; return [r > t ? 98 / (100 - t) : 0, `${r}`]; },
  limbo: (p) => { const r = Math.floor(98 / (1 - rnd())) / 100; return [r >= +p ? +p : 0, `${r.toFixed(2)}×`]; },
  roulette: (p) => { const n = int(37), c = !n ? "Green" : [1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36].includes(n) ? "Red" : "Black"; return [c === p ? (n ? 2 : 36) : 0, `${n} ${c}`]; },
  plinko: () => { const path = Array.from({ length: 12 }, () => int(2)), k = path.reduce((a, b) => a + b); const m = [30,8,3,1.6,1.2,.7,.4,.7,1.2,1.6,3,8,30][k]; return [m, `${m}×`, path]; },
  rps: (p) => { const o = ["Rock","Paper","Scissors"], h = int(3), d = (o.indexOf(p) - h + 3) % 3; return [d === 1 ? 1.94 : d === 0 ? 1 : 0, `House: ${o[h]}`]; },
  number: (p) => { const r = 1 + int(10); return [r === +p ? 9.7 : 0, `${r}`]; },
  baccarat: (p) => { const v = () => Math.min(1 + int(13), 10) % 10, a = (v() + v()) % 10, b = (v() + v()) % 10, w = a > b ? "Player" : b > a ? "Banker" : "Tie"; return [p === w ? (w === "Tie" ? 9 : 1.95) : w === "Tie" ? 1 : 0, `Player ${a}, Banker ${b}`]; },
  war: () => { const a = card(), b = card(); return [a > b ? 1.96 : a === b ? 1 : 0, `You ${face(a)}, house ${face(b)}`]; },
  slots: () => { const s = ["7","★","♦","♣","♥","♠"], r = [int(6), int(6), int(6)], n = new Set(r).size; return [n === 1 ? 16 : n === 2 ? 1.3 : 0, r.map((i) => s[i]).join(" ")]; },
  wheel: table([[0,47],[1.2,25],[2,20],[3,6],[5,2]]),
  spin: table([[0,60],[1,18],[2,14],[5,7],[15,1]]),
  jackpot: table([[0,905],[5,75],[20,15],[50,4],[100,1]]),
  scratch: table([[0,58],[1,18],[2,16],[4,6],[10,2]]),
  multiplier: table([[.2,42],[.8,29],[1.5,20],[3,9],[10,1]]),
  treasure: (p) => { const c = [5.8,1.5,1.5,0,0,0,0,0,0]; for (let i = 8; i; i--) { const j = int(i + 1); [c[i], c[j]] = [c[j], c[i]]; } const m = c[+p - 1]; return [m, m ? `${m}× chest` : "Empty chest"]; },
  color: (p) => { const r = weighted([["Red",45],["Green",45],["Violet",10]]); return [r === p ? (r === "Violet" ? 9.5 : 2.1) : 0, r]; },
  horses: (p) => { const o = [["Ace",35,2.75],["Baron",25,3.85],["Comet",20,4.8],["Duke",12,8],["Echo",8,12]], w = weighted(o.map((h) => [h, h[1]])); return [w[0] === p ? w[2] : 0, `${w[0]} wins`]; },
  seven: (p) => { const a = die(), b = die(), s = a + b, w = s < 7 ? "Under" : s > 7 ? "Over" : "Seven"; return [p === w ? (w === "Seven" ? 5.8 : 2.3) : 0, `${a} + ${b} = ${s}`]; },
  sicbo: (p) => { const d = [die(), die(), die()], s = d[0] + d[1] + d[2], w = new Set(d).size === 1 ? "Triple" : s > 10 ? "Big" : "Small"; return [p === w ? 1.95 : 0, `${d.join(" ")} (${s})`]; },
  chuck: (p) => { const d = [die(), die(), die()], n = d.filter((x) => x === +p).length; return [[0,2,3,10][n], d.join(" ")]; },
};
const PICKS = { coin:["Heads","Tails"], dice:["25","50","75"], limbo:["1.5","2","5","10"], roulette:["Red","Black","Green"], rps:["Rock","Paper","Scissors"], number:["1","2","3","4","5","6","7","8","9","10"], baccarat:["Player","Banker","Tie"], treasure:["1","2","3","4","5","6","7","8","9"], color:["Red","Green","Violet"], horses:["Ace","Baron","Comet","Duke","Echo"], seven:["Under","Seven","Over"], sicbo:["Small","Big"], chuck:["1","2","3","4","5","6"] };

export class Casino extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql; this.hits = new Map();
    this.sql.exec(`CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE, salt TEXT, pw TEXT, bal INTEGER, wagered INTEGER DEFAULT 0, won INTEGER DEFAULT 0, best INTEGER DEFAULT 0, plays INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS sessions(t TEXT PRIMARY KEY, uid INTEGER, exp INTEGER);
      CREATE TABLE IF NOT EXISTS bets(uid INTEGER, at INTEGER, game TEXT, stake INTEGER, pay INTEGER);
      CREATE INDEX IF NOT EXISTS bets_at ON bets(at); CREATE INDEX IF NOT EXISTS bets_uid ON bets(uid)`);
  }
  q(s, ...a) { return this.sql.exec(s, ...a).toArray(); }
  limited(key, max) { const now = Date.now(); let h = this.hits.get(key); if (!h || now > h.until) this.hits.set(key, (h = { n: 0, until: now + 60000 })); return ++h.n > max; }
  me(u) {
    const [x] = this.q("SELECT name,bal,wagered,won,best,plays FROM users WHERE id=?", u);
    x.recent = this.q("SELECT game,stake,pay FROM bets WHERE uid=? ORDER BY at DESC LIMIT 8", u);
    x.favorite = this.q("SELECT game FROM bets WHERE uid=? GROUP BY game ORDER BY COUNT(*) DESC LIMIT 1", u)[0]?.game || null;
    return x;
  }
  async fetch(req) {
    const url = new URL(req.url), route = url.pathname.split("/").pop();
    const out = (d, status = 200, h = {}) => Response.json(d, { status, headers: { "Cache-Control": "no-store", ...h } });
    const fail = (error, status = 400) => out({ error }, status);
    if (route === "leaders") {
      const span = { day: 864e5, week: WEEK }[url.searchParams.get("p")];
      const by = { bal: "bal", won: "won", best: "best" }[url.searchParams.get("by")] || "bal";
      return out(span
        ? this.q(`SELECT u.name, u.bal, SUM(MAX(b.pay-b.stake,0)) won, MAX(b.pay-b.stake,0) best FROM bets b JOIN users u ON u.id=b.uid WHERE b.at>? GROUP BY u.id ORDER BY ${by} DESC LIMIT 100`, Date.now() - span)
        : this.q(`SELECT name,bal,won,best FROM users ORDER BY ${by} DESC LIMIT 100`));
    }
    const token = /(?:^|; )hc=([a-f0-9]{64})/.exec(req.headers.get("Cookie") || "")?.[1];
    const t = token ? await sha(token) : "";
    const uid = this.q("SELECT uid FROM sessions WHERE t=? AND exp>?", t, Date.now())[0]?.uid;
    if (route === "me") return uid ? out(this.me(uid)) : fail("Sign in to play.", 401);
    if (req.method !== "POST" || req.headers.get("Origin") !== url.origin) return fail("Request refused.", 403);
    const b = await req.json().catch(() => ({}));
    const cookie = (v, age) => ({ "Set-Cookie": `hc=${v}; Path=/api/casino; HttpOnly; SameSite=Strict; Max-Age=${age}${url.protocol === "https:" ? "; Secure" : ""}` });
    if (route === "signup" || route === "signin") {
      if (this.limited("auth:" + req.headers.get("CF-Connecting-IP"), 10)) return fail("Too many tries. Wait a minute.", 429);
      const name = String(b.name || ""), pw = String(b.password || "");
      if (!/^\w{3,16}$/.test(name)) return fail("Username: 3–16 letters, numbers or _.");
      if (pw.length < 8 || pw.length > 100) return fail("Password needs at least 8 characters.");
      let [u] = this.q("SELECT id,salt,pw FROM users WHERE name=?", name);
      if (route === "signup") {
        if (u) return fail("That username is taken.");
        const salt = crypto.randomUUID(), h = await hash(pw, salt);
        try { [u] = this.q("INSERT INTO users(name,salt,pw,bal) VALUES(?,?,?,?) RETURNING id", name, salt, h, START); }
        catch { return fail("That username is taken."); }
      } else if (!u || (await hash(pw, u.salt)) !== u.pw) return fail("Wrong username or password.", 401);
      const fresh = hex(crypto.getRandomValues(new Uint8Array(32)));
      this.q("INSERT INTO sessions VALUES(?,?,?)", await sha(fresh), u.id, Date.now() + WEEK);
      return out(this.me(u.id), 200, cookie(fresh, WEEK / 1000));
    }
    if (route === "signout") { this.q("DELETE FROM sessions WHERE t=?", t); return out({}, 200, cookie("", 0)); }
    if (!uid) return fail("Sign in to play.", 401);
    if (route === "play") {
      const game = Object.hasOwn(GAMES, b.game) && GAMES[b.game], stake = b.stake;
      if (!game || (PICKS[b.game] && !PICKS[b.game].includes(b.pick))) return fail("Choose an option first.");
      if (!Number.isInteger(stake) || stake < 10) return fail("Minimum bet is 10.");
      if (stake > this.q("SELECT bal FROM users WHERE id=?", uid)[0].bal) return fail("Not enough credits.");
      if (this.limited("play:" + uid, 120)) return fail("Slow down a moment.", 429);
      const [m, text, extra] = game(b.pick), pay = Math.floor(stake * m), net = Math.max(pay - stake, 0);
      this.q("UPDATE users SET bal=bal-?+?, wagered=wagered+?, won=won+?, best=MAX(best,?), plays=plays+1 WHERE id=?", stake, pay, stake, net, net, uid);
      this.q("INSERT INTO bets VALUES(?,?,?,?,?)", uid, Date.now(), b.game, stake, pay);
      return out({ text, pay, stake, extra, me: this.me(uid) });
    }
    return fail("Not found.", 404);
  }
}
