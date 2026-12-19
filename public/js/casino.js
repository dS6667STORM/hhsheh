const $ = (s) => document.querySelector(s), n = (x) => Number(x).toLocaleString();
const nums = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i));
// id: [name, symbol, rule, picks]
const G = {
  plinko:["Plinko","●","Drop the ball. The edges pay up to 30×."], coin:["Coin Flip","◐","Call it right for 1.96×.",["Heads","Tails"]],
  dice:["Dice","⚄","Roll 1–100 above your line. Higher lines pay more.",["25","50","75"]], limbo:["Limbo","∞","Win your target if the multiplier reaches it.",["1.5","2","5","10"]],
  roulette:["Roulette","◉","Red or black 2×, green 36×.",["Red","Black","Green"]], slots:["Slots","7","A pair pays 1.3×, three alike 16×."],
  baccarat:["Two-Card Baccarat","♠","Closest to 9. Player or Banker 1.95×, Tie 9×.",["Player","Banker","Tie"]], war:["Card War","A","Higher card wins 1.96×. A tie returns your bet."],
  wheel:["Wheel","✺","Up to 5×."], spin:["Lucky Spin","✦","Up to 15×."], jackpot:["Jackpot Wheel","♛","Rare hits up to 100×."],
  scratch:["Scratch Card","▦","One scratch, up to 10×."], multiplier:["Multiplier","×","Every round returns 0.2× to 10×."],
  treasure:["Treasure Hunt","◆","Nine chests: one pays 5.8×, two pay 1.5×.",nums(1,9)], color:["Color Prediction","◍","Red or Green 2.1×, Violet 9.5×.",["Red","Green","Violet"]],
  horses:["Horse Racing","♞","Ace 2.75×, Baron 3.85×, Comet 4.8×, Duke 8×, Echo 12×.",["Ace","Baron","Comet","Duke","Echo"]],
  rps:["Rock Paper Scissors","✌","Win 1.94×. A tie returns your bet.",["Rock","Paper","Scissors"]], number:["Number Guess","?","Guess 1–10 for 9.7×.",nums(1,10)],
  seven:["Lucky Seven","Ⅶ","Two dice. Under or Over 2.3×, Seven 5.8×.",["Under","Seven","Over"]], sicbo:["Sic Bo","⚅","Big or Small 1.95×. Triples lose.",["Small","Big"]],
  chuck:["Chuck-a-Luck","⚂","Three dice: 1 match 2×, 2 pay 3×, 3 pay 10×.",nums(1,6)],
};
let me = null, game, pick;
async function api(path, body) {
  const r = await fetch("/api/casino/" + path, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({ error: "Casino is unavailable." }));
  if (!r.ok || d.error) throw new Error(d.error);
  return d;
}
const el = (tag, text, props) => Object.assign(document.createElement(tag), { textContent: text }, props);
function setMe(m) {
  me = m;
  $("#who").replaceChildren(el("button", m ? `${m.name}: ${n(m.bal)} credits (sign out)` : "Sign in", { className: m ? "" : "gold", onclick: async () => { if (!me) return $("#auth").showModal(); await api("signout", {}); setMe(null); } }));
  const s = $("#stats");
  if (!m) return s.replaceChildren(el("p", "Sign in to see your stats."));
  s.replaceChildren(...[["Balance", n(m.bal)], ["Total wagered", n(m.wagered)], ["Total winnings", n(m.won)], ["Biggest win", n(m.best)], ["Games played", n(m.plays)], ["Favorite game", G[m.favorite]?.[0] || "None yet"]].map(([a, b]) => el("p", `${a}: ${b}`)),
    ...m.recent.map((r) => el("p", `${G[r.game][0]}: bet ${n(r.stake)}, got ${n(r.pay)}`)));
}
async function board() {
  if ($("#board").hidden || document.hidden) return;
  const rows = await api(`leaders?p=${$("#period").value}&by=${$("#by").value}`).catch(() => []);
  const tr = (cells, tag = "td", cls = "") => { const r = el("tr", "", { className: cls }); r.append(...cells.map((c) => el(tag, c))); return r; };
  $("#rows").replaceChildren(tr(["#", "Player", "Balance", "Winnings", "Biggest win"], "th"), ...rows.map((u, i) => tr([i + 1, u.name, n(u.bal), n(u.won), n(u.best)], "td", i < 3 ? "top" : "")));
}
function open(id) {
  game = id; pick = null;
  const [name, , rule, picks = []] = G[id];
  $("#table h2").textContent = name; $("#table .rule").textContent = rule; $("#table .err").textContent = "";
  $("#stage").className = ""; $("#stage").innerHTML = haloIcon(id, 64);
  $("#picks").replaceChildren(...picks.map((p) => el("button", p, { onclick: (e) => { pick = p; for (const b of $("#picks").children) b.classList.toggle("on", b === e.target); } })));
  $("#table").showModal();
}
async function drop(path) {
  let x = 150;
  const pts = [[x, 8], ...path.map((d, i) => [(x += d ? 11 : -11), 26 + i * 15])];
  const pegs = path.map((_, r) => Array.from({ length: r + 1 }, (_, i) => `<circle cx="${150 - r * 11 + i * 22}" cy="${20 + r * 15}" r="2" fill="#8a7440"/>`).join("")).join("");
  $("#stage").innerHTML = `<svg viewBox="0 0 300 205">${pegs}<circle id="ball" r="6" fill="#f6e2a4" cx="150" cy="8"/></svg>`;
  const ball = $("#ball");
  for (const [cx, cy] of pts) { ball.setAttribute("cx", cx); ball.setAttribute("cy", cy); await new Promise((r) => setTimeout(r, 90)); }
}
$("#play").onclick = async () => {
  if (!me) { $("#table").close(); return $("#auth").showModal(); }
  const stage = $("#stage"), id = game;
  $("#play").disabled = true; $("#table .err").textContent = ""; stage.className = "spin";
  try {
    const r = await api("play", { game: id, pick, stake: Math.floor(+$("#stake").value) });
    if (id === "plinko") { stage.className = ""; await drop(r.extra); } else await new Promise((f) => setTimeout(f, 500));
    if (game === id) {
      stage.className = r.pay > r.stake ? "win" : "";
      stage.replaceChildren(el("div", r.text), el("small", r.pay > r.stake ? `You won ${n(r.pay - r.stake)}` : r.pay === r.stake ? "Bet returned" : `You lost ${n(r.stake - r.pay)}`));
    }
    setMe(r.me);
  } catch (e) { stage.className = ""; $("#table .err").textContent = e.message; }
  $("#play").disabled = false;
};
$("#auth form").onsubmit = async (e) => {
  e.preventDefault();
  try { setMe(await api(e.submitter.value, Object.fromEntries(new FormData(e.target)))); e.target.reset(); $("#auth").close(); }
  catch (x) { $("#auth .err").textContent = x.message; }
};
for (const b of document.querySelectorAll(".x")) b.onclick = () => b.closest("dialog").close();
for (const b of document.querySelectorAll("nav button")) b.onclick = () => { for (const s of document.querySelectorAll("main section")) s.hidden = s.id !== b.dataset.v; board(); };
$("#period").onchange = $("#by").onchange = board;
setInterval(board, 10000);
$("#grid").append(...Object.entries(G).map(([id, g]) => { const b = el("button", "", { onclick: () => open(id) }); b.append(el("b", "", { innerHTML: haloIcon(id, 46) }), el("span", g[0])); return b; }));
setMe(null); api("me").then(setMe).catch(() => {});
