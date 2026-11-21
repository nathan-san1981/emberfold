// How close do villages come to failing? Card-only players, one card a season, 12 years.
import { R, content as c } from "./sim.mjs";
const N = +(process.argv[2] || 100);
const ok = (s, cd) => R.ui.cardInfo(c, s, cd).ok;
for (const diff of (process.env.DIFFS || "gentle,standard,harsh").split(",")) for (const how of (process.env.HOWS || "bot,tip,rand,none").split(",")) {
  let warned = 0, saved = 0, lost = 0, broke = 0, lostYear = [], hungry = 0, cold = 0, coats = 0, bad = 0, seasons = 0, minPop = [], deathsBy = {}, endFood = [], maxShort = 0, raids = 0, raidLost = 0, left = 0;
  for (let i = 0; i < N; i++) {
    let s = R.newGame(c, 1000 + i * 7919);
    s = R.apply(c, s, { type: "join" }, "A");
    s = R.apply(c, s, { type: "found", preset: "balanced", diff }, "A");
    let mp = 99, moves = 0, w = false;
    while (!s.over && s.turn < 48 && moves < 800) {
      let a;
      if (s.step === "plan" && how === "bot") a = R.bot(c, s);
      else if (s.step === "plan") {
        const idx = s.hand.map((cd, k) => k).filter(k => ok(s, s.hand[k]));
        let k = idx[0];
        if (how === "tip") { const t = idx.find(k => s.hand[k].tip); k = t != null ? t : idx.sort((a, b) => (s.hand[a].rank ?? 9) - (s.hand[b].rank ?? 9))[0]; }
        if (how === "rand") k = idx[(s.turn * 13 + i * 7) % idx.length];
        a = how === "none" ? { type: "season" } : { type: "season", card: k };
      } else a = R.bot(c, s);
      const t0 = s.turn; s = R.apply(c, s, a, "A"); moves++;
      if (s.turn > t0 && s.report) {
        const r = s.report; seasons++;
        if (r.short > 0) hungry++; if (r.coldHomes) cold++; if (r.coatsShort > 0) coats++;
        if (r.short > 0 || r.coldHomes || r.deaths.length) bad++;
        maxShort = Math.max(maxShort, r.short || 0);
        if (r.left) left += r.left.length;
        mp = Math.min(mp, s.people.length); if ((s.crumble || 0) >= 1) w = true;
      }
    }
    minPop.push(mp); if (w) { warned++; if (!s.over) saved++; } if (s.over) { lost++; if (s.over.broke) broke++; lostYear.push(Math.ceil(s.turn / 4)); }
    for (const g of s.graves || []) { const w = String(g.why || "?").replace(/[A-Z][a-z]+/g, "X").slice(0, 28); deathsBy[w] = (deathsBy[w] || 0) + 1; }
  }
  const avg = a => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1);
  console.log(`${diff} ${how}: LOST ${lost}/${N}${lost ? ` (${broke} broke up, avg year ${avg(lostYear)})` : ""} | warned ${warned}, pulled back ${saved} | bad seasons ${(100 * bad / seasons).toFixed(0)}% (hungry ${(100 * hungry / seasons).toFixed(0)}%, cold homes ${(100 * cold / seasons).toFixed(0)}%, no coats ${(100 * coats / seasons).toFixed(0)}%) | lowest people avg ${avg(minPop)}, worst ${Math.min(...minPop)} | left ${left}`);
  console.log("   deaths:", JSON.stringify(Object.entries(deathsBy).sort((a, b) => b[1] - a[1]).slice(0, 8)));
}
