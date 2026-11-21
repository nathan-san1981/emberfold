
// ---- buildings and land ----
const bdef = (c, b) => ix(c).bld[b.t];
const isDone = b => b.bp <= 0;
const builtOf = (s, t) => s.blds.filter(b => b.t === t && b.bp <= 0);
const hasBuilt = (s, t) => s.blds.some(b => b.t === t && b.bp <= 0);
const bld = (s, k) => s.blds.find(b => b.k === k);
function opensOk(c, s, d) { return opt(c, s, "chapters") === 1 || d.opens <= s.chapter; }
function areaOpen(c, s, aid) { const a = ix(c).area[aid]; return Math.min(c.map.maxPlots, a.base + (s.cleared[aid] || 0) * c.map.clear.adds); }
function plotFree(s, aid, plot) { return !s.blds.some(b => b.area === aid && b.plot === plot); }
function freePlots(c, s, aid) { const out = []; for (let i = 0; i < areaOpen(c, s, aid); i++) if (plotFree(s, aid, i)) out.push(i); return out; }
function clearingIn(s, aid) { return s.blds.filter(b => b.t === "_clear" && b.area === aid).length; }
function bedsTotal(c, s) { return s.blds.filter(isDone).reduce((t, b) => t + (bdef(c, b) && bdef(c, b).beds || 0), 0); }
function workersAt(s, k) { return s.people.filter(p => p.job === k); }
function capacity(c, b) { const d = bdef(c, b); return d ? d.workers : 0; }
function defence(c, s) {
  let d = 0;
  for (const b of s.blds) if (isDone(b) && bdef(c, b) && bdef(c, b).def) d += bdef(c, b).def;
  for (const p of s.people) {
    if (!isAdult(p) || p.sick) continue;
    d += 0.25;
    if (p.job === "guard" && !tr(p, "timid")) d += 1 + (tr(p, "brave") ? 2 : 0);
    else if (tr(p, "brave")) d += 0.5;
  }
  if (s.goods.tools) d += Math.min(3, s.goods.tools / 10);
  return r2(d);
}
function storeCap(c, s) { return 300 + 200 * builtOf(s, "storehouse").length + 80 * builtOf(s, "cellar").length; }
function storeUsed(c, s) { return Object.entries(s.goods).reduce((t, [g, n]) => t + (g === "firewood" ? n / 3 : n), 0); }
function cropOk(c, s, crop) { return crop === "grain" || opt(c, s, "seeds") === 0 || s.seeds[crop]; }

// homes: families stay together; stone houses first, shelters last
function assignHomes(c, s) {
  const homes = s.blds.filter(b => isDone(b) && bdef(c, b).beds).sort((a, b) => bdef(c, b).beds - bdef(c, a).beds || (a.t === "shelter") - (b.t === "shelter"));
  const order = { stonehouse: 0, house: 1, shelter: 2 };
  homes.sort((a, b) => order[a.t] - order[b.t]);
  const free = homes.map(h => ({ h, left: bdef(c, h).beds }));
  const done = new Set();
  for (const p of s.people) p.home = null;
  const groups = [];
  for (const p of s.people) {
    if (done.has(p.id)) continue;
    const g = [p]; done.add(p.id);
    const sp = p.spouse && person(s, p.spouse); if (sp && !done.has(sp.id)) { g.push(sp); done.add(sp.id); }
    for (const q of s.people) if (!done.has(q.id) && !isAdult(q) && g.some(a => q.parents.includes(a.id))) { g.push(q); done.add(q.id); }
    groups.push(g);
  }
  groups.sort((a, b) => b.length - a.length);
  for (const g of groups) {
    let rest = g.slice();
    while (rest.length) {
      const f = free.find(x => x.left >= rest.length) || free.filter(x => x.left > 0).sort((a, b) => b.left - a.left)[0];
      if (!f) break;
      const n = Math.min(f.left, rest.length);
      for (const p of rest.slice(0, n)) p.home = f.h.k;
      f.left -= n; rest = rest.slice(n);
    }
  }
}

// ---- applying the player's plan (no dice: the screens run this too, to preview a plan) ----
const JOBS = ["idle", "build", "guard", "heal"];
function applyPlan(c, s, a) {
  // demolish first (frees plots and workers); a building not yet started gives back what it cost
  for (const k of [].concat(a.demolish || [])) {
    const b = bld(s, String(k)); if (!b) throw rule("That building is gone already.");
    const d = b.t === "_clear" ? { bp: c.map.clear.bp, cost: c.map.clear.cost } : bdef(c, b);
    if (b.bp > 0 && b.bp >= d.bp) for (const [g, n] of Object.entries(d.cost)) add(s, g, n);
    s.blds = s.blds.filter(x => x !== b);
    for (const p of s.people) if (p.job === b.k) p.job = "idle";
  }
  // new buildings and land clearing (paid now, built by builders over the coming seasons)
  const newB = [].concat(a.build || []);
  if (newB.length > 8) throw rule("Plan at most 8 new buildings a season.");
  for (const nb of newB) {
    const d = ix(c).bld[nb && nb.t]; if (!d) throw rule("Pick a building.");
    if (!opensOk(c, s, d)) throw rule(`${d.name} opens in a later chapter.`);
    if (!d.areas.includes(nb.area)) throw rule(`${d.name} cannot go in ${ix(c).area[nb.area] ? ix(c).area[nb.area].name : "that place"}.`);
    const plot = nb.plot | 0;
    if (plot < 0 || plot >= areaOpen(c, s, nb.area)) throw rule("That spot has not been cleared yet.");
    if (!plotFree(s, nb.area, plot)) throw rule("Something is already there.");
    if (!canPay(s, d.cost)) throw rule(`Not enough to build a ${d.name.toLowerCase()}.`);
    if (d.id === "pasture" && opt(c, s, "seeds") === 1 && !s.seeds.herd) throw rule("A pasture needs a herd from a trader first.");
    pay(s, d.cost);
    s.blds.push({ k: "b" + s.nextB++, t: d.id, area: nb.area, plot, bp: d.bp, age: 0, crop: d.id === "field" ? "grain" : undefined, r: undefined, q: 0, carry: 0 });
  }
  for (const aid of [].concat(a.clear || [])) {
    const A = ix(c).area[aid]; if (!A) throw rule("Pick a place to clear.");
    if (areaOpen(c, s, aid) + clearingIn(s, aid) * c.map.clear.adds >= c.map.maxPlots) throw rule(`${A.name} is as big as it gets.`);
    if (!canPay(s, c.map.clear.cost)) throw rule("Not enough wood to clear land.");
    pay(s, c.map.clear.cost);
    s.blds.push({ k: "b" + s.nextB++, t: "_clear", area: aid, plot: -1, bp: c.map.clear.bp, age: 0 });
  }
  // what the workshops make and what the fields grow
  for (const [k, o] of Object.entries(a.recipes || {})) {
    const b = bld(s, k); if (!b || !o) throw rule("That workshop is gone.");
    const r = ix(c).rec[o.r]; if (!r || r.shop !== b.t) throw rule("That workshop cannot make that.");
    b.r = r.id; b.q = Math.max(0, Math.min(99, o.q | 0));
  }
  for (const [k, crop] of Object.entries(a.crops || {})) {
    const b = bld(s, k); if (!b || b.t !== "field") throw rule("That is not a field.");
    if (!["grain", "veg", "flax"].includes(crop)) throw rule("Fields grow grain, vegetables or flax.");
    if (!cropOk(c, s, crop)) throw rule("You need seed from a trader first.");
    b.crop = crop;
  }
  // jobs
  for (const [pid, job] of Object.entries(a.jobs || {})) {
    const p = person(s, pid); if (!p) throw rule("That person is no longer in the village.");
    if (!canWork(p) && job !== "idle") throw rule(`${p.name} is too young to work.`);
    if (!isAdult(p) && (job === "build" || job === "guard" || job === "heal")) throw rule(`${p.name} is too young for that job.`);
    if (!JOBS.includes(job)) { const b = bld(s, job); if (!b || !isDone(b) || !capacity(c, b)) throw rule("That is not a place to work."); }
    if (p.job !== job) { p.moved = true; p.job = job; }
  }
  for (const b of s.blds) if (isDone(b) && capacity(c, b) && workersAt(s, b.k).length > capacity(c, b)) throw rule(`${bdef(c, b).name} has room for ${capacity(c, b)} workers.`);
  // a trade with the visiting trader
  if (a.trade) doTrade(c, s, a.trade);
}
function tradeRates(c, s) { const post = hasBuilt(s, "tradepost"); return { sell: post ? 0.8 : 0.6, buy: post ? 1.2 : 1.5 }; }
function doTrade(c, s, t) {
  if (!s.trader) throw rule("There is no trader here.");
  const give = t.give || {}, get = t.get || {};
  let gv = 0, wv = 0;
  for (const [g, n] of Object.entries(give)) { if (!ix(c).good[g] || n < 0 || n !== Math.floor(n)) throw rule("That trade is not understood."); if (has(s, g) < n) throw rule(`Not enough ${ix(c).good[g].name.toLowerCase()}.`); gv += n * value(c, g); }
  for (const [g, n] of Object.entries(get)) {
    if (n < 0 || n !== Math.floor(n)) throw rule("That trade is not understood.");
    if (g.startsWith("seed.") || g === "herd") { if (!s.trader.stock[g]) throw rule("The trader has none of that."); wv += s.trader.stock[g]; continue; }
    if (!ix(c).good[g] || (s.trader.stock[g] || 0) < n) throw rule("The trader does not have that much."); wv += n * value(c, g);
  }
  const R1 = tradeRates(c, s);
  if (gv * R1.sell + 1e-9 < wv * R1.buy) throw rule("The trader wants more for that.");
  for (const [g, n] of Object.entries(give)) add(s, g, -n);
  for (const [g, n] of Object.entries(get)) {
    if (g === "herd") { s.seeds.herd = true; delete s.trader.stock.herd; }
    else if (g.startsWith("seed.")) { s.seeds[g.slice(5)] = true; delete s.trader.stock[g]; }
    else { add(s, g, n); s.trader.stock[g] -= n; }
  }
  if (gv || wv) log(s, "You traded with the caravan.", "trade");
  if (gv || wv) fx(s, { k: "trade" });
}
