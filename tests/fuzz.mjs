// Random player choices (not the helper's): hunts for rules or screen-helper crashes that are not ordinary "you can't do that" errors.
//   node tests/fuzz.mjs [villages] [seasons]
import { R, content as c } from "./sim.mjs";
const N = +(process.argv[2] || 300), SEASONS = +(process.argv[3] || 80);
let seed = 7, crashes = 0, rejected = 0, moves = 0;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const pick = a => a[Math.floor(rnd() * a.length)];
const G = c.game, B = c.cards.buildings, REC = c.cards.recipes, GOODS = c.cards.goods.map(g => g.id);
const seen = new Map();
function crash(where, e, s, a) {
  const key = where + ": " + (e && e.message);
  if (!seen.has(key)) { seen.set(key, 1); console.log("CRASH", key, "\n ", (e && e.stack || "").split("\n").slice(1, 4).join("\n  "), "\n  action:", JSON.stringify(a).slice(0, 400), "turn", s && s.turn); }
  crashes++;
}
function randomOpts() { const o = {}; for (const x of G.options) if (rnd() < 0.5) o[x.id] = Math.floor(rnd() * x.choices.length); return o; }
function randomPlan(s, v) {
  const base = rnd() < 0.6 ? R.bot(c, s) : { type: "season" };
  const a = base.type === "season" ? JSON.parse(JSON.stringify(base)) : { type: "season" };
  const places = ["idle", "build", "guard", "heal"].concat(s.blds.map(b => b.k));
  if (rnd() < 0.7) { a.jobs = a.jobs || {}; for (const p of s.people) if (rnd() < 0.3) a.jobs[p.id] = pick(places); }
  if (rnd() < 0.4) { a.build = (a.build || []).concat([{ t: pick(B).id, area: pick(c.map.areas).id, plot: Math.floor(rnd() * 26) - 1 }]); }
  if (rnd() < 0.1) a.clear = [pick(c.map.areas).id];
  if (rnd() < 0.3 && s.blds.length) { const b = pick(s.blds); const rs = REC.filter(r => r.shop === b.t); if (rs.length) a.recipes = { [b.k]: { r: pick(rs).id, q: Math.floor(rnd() * 30) } }; }
  if (rnd() < 0.2) { const f = s.blds.find(b => b.t === "field"); if (f) a.crops = { [f.k]: pick(["grain", "veg", "flax"]) }; }
  if (rnd() < 0.05 && s.blds.length) a.demolish = [pick(s.blds).k];
  if (rnd() < 0.3 && s.trader) {
    const st = Object.keys(s.trader.stock || {});
    a.trade = { give: { [pick(GOODS)]: Math.floor(rnd() * 20) }, get: st.length ? { [pick(st)]: Math.floor(rnd() * 5) } : {} };
  }
  return a;
}
for (let i = 0; i < N; i++) {
  let s = R.newGame(c, 5000 + i * 31);
  s = R.apply(c, s, { type: "join" }, "A");
  s = R.apply(c, s, { type: "found", preset: pick(["storyteller", "balanced", "homesteader", "custom"]), diff: pick(Object.keys(G.difficulty)), opts: randomOpts(), name: "Fuzz" }, "A");
  for (let t = 0; t < SEASONS * 3 && !s.over && s.turn < SEASONS; t++) {
    let v;
    try { v = R.view(c, s, "A"); } catch (e) { crash("view", e, s, null); break; }
    let a;
    if (s.step === "event") a = { type: "choose", k: pick(s.card.choices) };
    else if (s.step === "plan" && s.turn % 4 === 0 && rnd() < 0.1) a = { type: "opts", opts: randomOpts(), diff: pick(Object.keys(G.difficulty)) };
    else a = randomPlan(s, v);
    if (a.type === "season") { try { R.ui.withPlan(c, v, a); } catch (e) { if (!(e && e.rule)) crash("withPlan", e, s, a); } }
    try { s = R.apply(c, s, a, "A"); moves++; }
    catch (e) { if (e && e.rule) { rejected++; if (a.type === "season" && rnd() < 0.5) { try { s = R.apply(c, s, R.bot(c, s), "A"); } catch (e2) { crash("apply bot", e2, s, null); break; } } continue; } crash("apply " + a.type, e, s, a); break; }
  }
}
console.log(`${N} villages, ${moves} moves, ${rejected} refused (normal), ${crashes} crashes, ${seen.size} different`);
process.exit(crashes ? 1 : 0);
