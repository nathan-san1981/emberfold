// A new player who just takes the 👉 suggested card (or, when no card is marked, the first card on screen that can be played).
// Reports where villages spend their years and which chapter goals stay open.  node tests/newplayer.mjs [villages] [diff] [mode]
import { R, content as c } from "./sim.mjs";
const N = +(process.argv[2] || 20), diff = process.argv[3] || "standard", mode = process.argv[4] || "challenge";
const ok = (s, cd) => R.ui.cardInfo(c, s, cd).ok;
const POL = {
  smart: (s, idx) => { const t = idx.find(k => s.hand[k].tip); return t != null ? t : idx.slice().sort((a, b) => (s.hand[a].rank ?? 9) - (s.hand[b].rank ?? 9))[0]; },
  tipfirst: (s, idx) => { const t = idx.find(k => s.hand[k].tip); return t != null ? t : idx[0]; },
  tiplast: (s, idx) => { const t = idx.find(k => s.hand[k].tip); return t != null ? t : idx[idx.length - 1]; },
};
for (const [name, pol] of Object.entries(POL).filter(([n]) => !process.env.POLS || process.env.POLS.split(",").includes(n))) {
  let won = 0, lost = 0, ch = 0, tips = 0, plays = 0, mseen = 0, mtaken = 0, mslain = 0, mnights = 0; const yrs = [0, 0, 0, 0, 0], open = {}, worst = [0, 0, 0, 0, 0], wy = [];
  for (let i = 0; i < N; i++) {
    let s = R.newGame(c, 1000 + i * 7919);
    s = R.apply(c, s, { type: "join" }, "A"); s = R.apply(c, s, { type: "found", preset: "balanced", diff, mode }, "A");
    let g = 0; const at = [0];
    while (!s.over && !s.result && g++ < 600 && s.turn < 64) {
      let a = R.bot(c, s);
      if (s.step === "plan") { const idx = s.hand.map((cd, k) => k).filter(k => ok(s, s.hand[k])); const k = idx.length ? pol(s, idx) : undefined; if (k != null) { plays++; if (s.hand[k].tip) tips++; } a = { type: "season", card: k }; }
      const c0 = s.chapter; s = R.apply(c, s, a, "A"); if (s.chapter > c0) at.push(s.turn);
    }
    mseen += Object.keys(s.monSeen || {}).length; mtaken += (s.graves || []).filter(g => /taken by/.test(g.why)).length; mslain += (s.stats.slain || 0); mnights += s.nights || 0;
    if (s.over) lost++; if (s.result && s.result.won) { won++; wy.push(s.result.turn / 4); }
    ch += s.chapter;
    if (process.env.SLOW) { const y = ((at[3] || s.turn) - (at[2] || s.turn)) / 4; if (y >= +process.env.SLOW) console.log(`   slow chapter 3: village ${i} (seed ${1000 + i * 7919}) ${y} years`); }
    at.push(s.turn); for (let k = 0; k < at.length - 1 && k < 5; k++) { const y = (at[k + 1] - at[k]) / 4; yrs[k] += y; worst[k] = Math.max(worst[k], y); }
    if (!(s.result && s.result.won)) for (const [txt, done] of R.ui.chapterProgress(c, s)) if (!done) { const key = (s.chapter + 1) + ": " + txt.replace(/\(.*\)/, "").trim(); open[key] = (open[key] || 0) + 1; }
  }
  console.log(`${diff}/${mode} ${name.padEnd(8)} | won ${won}/${N}${wy.length ? " avg yr " + (wy.reduce((a, b) => a + b, 0) / wy.length).toFixed(1) : ""} | chapters ${(ch / N).toFixed(1)} | lost ${lost} | 👉 on ${Math.round(100 * tips / Math.max(1, plays))}% of plays | yrs per ch ${yrs.map(y => (y / N).toFixed(1)).join("/")} (worst ${worst.join("/")})`);
  console.log(`   monsters: ${(mseen / N).toFixed(1)} kinds seen, ${(mnights / N).toFixed(1)} night attacks, ${mslain} slain, ${mtaken} people taken (all villages)`);
  console.log("   open goals: " + (Object.entries(open).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, n]) => `${n}x ${k}`).join("; ") || "none"));
}
