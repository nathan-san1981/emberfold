// Is there one habit that always wins? Plays card-only villages with players who each favour one kind of card.
//   node tests/policies.mjs [villages] [diff]
import { R, content as c } from "./sim.mjs";
const N = +(process.argv[2] || 100), diff = process.argv[3] || "standard";
// try-out tuning: RAT=0.3 sets this difficulty's builder rations, BU=0.6 its break-up line
if (process.env.RAT) c.game.difficulty[diff].rations = +process.env.RAT;
if (process.env.BU) c.game.difficulty[diff].breakup = +process.env.BU;
const ok = (s, cd) => R.ui.cardInfo(c, s, cd).ok;
const FOODK = ["meat", "fish", "fruit"];
export const role = cd => cd.id === "build" || cd.id === "clear" ? "build"
  : (cd.id === "party" && FOODK.includes(cd.k)) || cd.id === "rush" ? "supply"
  : cd.id === "party" ? "material"
  : cd.id === "gamble" || cd.id === "rare" ? "chance" : "folk";
const prefer = order => (s, idx) => idx.slice().sort((a, b) => order.indexOf(role(s.hand[a])) - order.indexOf(role(s.hand[b])) || (s.hand[a].rank ?? 9) - (s.hand[b].rank ?? 9))[0];
const POL = {
  smart: (s, idx) => { const t = idx.find(k => s.hand[k].tip); return t != null ? t : idx.slice().sort((a, b) => (s.hand[a].rank ?? 9) - (s.hand[b].rank ?? 9))[0]; },
  builder: prefer(["build", "material", "supply", "chance", "folk"]),
  hoarder: prefer(["supply", "material", "build", "folk", "chance"]),
  people: prefer(["folk", "chance", "supply", "build", "material"]),
  gambler: prefer(["chance", "folk", "build", "supply", "material"]),
  thinker: (s, idx) => {   // food first when it is short, then build, then whatever the village needs most
    const need = s.people.reduce((t, p) => t + R.ui.eats(p), 0), food = R.ui.foodStock(c, s);
    const by = r => idx.filter(k => r.includes(role(s.hand[k]))).sort((a, b) => (s.hand[a].rank ?? 9) - (s.hand[b].rank ?? 9))[0];
    if (s.hand.some(cd => cd.id === "rally") && idx.includes(s.hand.findIndex(cd => cd.id === "rally"))) return s.hand.findIndex(cd => cd.id === "rally");
    if (food < need * 2.5) { const k = by(["supply"]); if (k != null) return k; }
    const b = by(["build"]); if (b != null) return b;
    return idx.slice().sort((a, b) => (s.hand[a].rank ?? 9) - (s.hand[b].rank ?? 9))[0];
  },
  random: (s, idx, i) => idx[(s.turn * 13 + i * 7) % idx.length],
};
for (const [name, pol] of Object.entries(POL).filter(([n]) => !process.env.POLS || process.env.POLS.split(",").includes(n))) {
  let lost = 0, ch = 0, pop = 0, dead = 0, won = 0, wy = [];
  for (let i = 0; i < N; i++) {
    let s = R.newGame(c, 1000 + i * 7919);
    s = R.apply(c, s, { type: "join" }, "A"); s = R.apply(c, s, { type: "found", preset: "balanced", diff, mode: "challenge" }, "A");
    let g = 0;
    while (!s.over && !s.result && g++ < 600) {
      let a = R.bot(c, s);
      if (s.step === "plan") { const idx = s.hand.map((cd, k) => k).filter(k => ok(s, s.hand[k])); a = { type: "season", card: idx.length ? pol(s, idx, i) : undefined }; }
      s = R.apply(c, s, a, "A");
    }
    if (s.over) lost++; if (s.result && s.result.won) { won++; wy.push(s.result.turn / 4); }
    ch += s.chapter; pop += s.over ? 0 : s.people.length; dead += (s.graves || []).length;
  }
  console.log(`${diff} ${name.padEnd(8)} | won ${String(won).padStart(3)}/${N}${wy.length ? " avg yr " + (wy.reduce((a, b) => a + b, 0) / wy.length).toFixed(1) : ""} | chapters ${(ch / N).toFixed(1)} | lost ${lost} | people ${(pop / N).toFixed(0)} | deaths ${(dead / N).toFixed(1)}`);
}
