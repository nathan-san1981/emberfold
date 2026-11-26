
// ---- a season's work (no dice: the screens run this on a copy to show the forecast) ----
const SEASONF = [0.6, 1.25, 1.6, 0];                       // how much the fields give in each season
const TOOL_JOBS = { farm: 1, forage: 1, labour: 1, build: 1, craft: 1 };
function made(rep, g, n) { if (n) rep.made[g] = r2((rep.made[g] || 0) + n); }
function used(rep, g, n) { if (n) rep.used[g] = r2((rep.used[g] || 0) + n); }
function jobSkill(c, s, p) {
  if (p.job === "build") return "build";
  if (p.job === "guard") return "forage";
  if (p.job === "heal") return "heal";
  const b = bld(s, p.job); if (!b) return null;
  return bdef(c, b).skill || null;
}
function doWork(c, s, rep) {
  const se = season(s), M = s.mods;
  const workers = s.people.filter(p => p.job !== "idle" && canWork(p) && !p.sick && !p.refuse);
  const toolUsers = workers.filter(p => TOOL_JOBS[jobSkill(c, s, p)]).length;
  const cover = toolUsers ? Math.min(1, has(s, "tools") / toolUsers) : 1;
  const gearF = opt(c, s, "gear") === 1 ? 0.6 + 0.4 * cover : 0.85 + 0.15 * cover;
  rep.toolCover = r2(cover);
  // builders: 3 points each a season, spent on the oldest unfinished work first
  let bp = 0;
  for (const p of workers) if (p.job === "build") bp += 3 * workMult(c, s, p, "build") * gearF;
  rep.bp = r2(bp);
  for (const b of s.blds) {
    if (b.bp <= 0 || bp <= 0) continue;
    const use = Math.min(b.bp, bp); b.bp = r2(b.bp - use); bp -= use;
    if (b.bp <= 0.001) {
      b.bp = 0;
      if (b.t === "_clear") { s.cleared[b.area] = (s.cleared[b.area] || 0) + 1; s.blds = s.blds.filter(x => x !== b); rep.lines.push(`Land was cleared in ${ix(c).area[b.area].name}.`); }
      else { rep.built.push(b.t); s.stats.built[b.t] = (s.stats.built[b.t] || 0) + 1; fx(s, { k: "built", t: b.t }); if (!s.stats.firstOf[b.t]) { s.stats.firstOf[b.t] = s.turn + 1; chron(s, `The first ${bdef(c, b).name.toLowerCase()} was finished.`, "build"); } }
    }
  }
  s.blds = s.blds.filter(b => b.t !== "_clear" || b.bp > 0);
  // depletion of the forest and the game (option)
  const depl = opt(c, s, "deplete") === 1;
  const forestUse = s.people.filter(p => { const b = bld(s, p.job); return b && (b.t === "woodcutter"); }).length;
  const gameUse = s.people.filter(p => { const b = bld(s, p.job); return b && (b.t === "hunter" || b.t === "forager"); }).length;
  // workplaces
  const wear = [0, 1, 1.6][opt(c, s, "wear")];
  const gath = {};
  const got = (g, n) => { if (n > 0) { gath[g] = (gath[g] || 0) + n; made(rep, g, n); } };
  for (const b of s.blds) {
    if (!isDone(b)) continue;
    const d = bdef(c, b); if (!d.workers) continue;
    const ws = workersAt(s, b.k).filter(p => workers.includes(p)); if (!ws.length) continue;
    const pow = ws.reduce((t, p) => t + workMult(c, s, p, d.skill) * (1 + homeBonus(c, s, p, b)), 0) * (TOOL_JOBS[d.skill] ? gearF : 1) * (1 + storeBonus(c, s, b));
    if (d.kind === "farm") {
      let pts = [12, 10, 8][opt(c, s, "harvest")] * SEASONF[se] * pow;
      if (b.area === "river") pts *= 1.2;
      if (se === 0 && M.latespring) pts = 0;
      if (se === 2 && M.harvest) pts *= 1.5;
      if (M.drought) pts *= M.drought;
      if (b.blight) { pts = 0; b.blight = 0; }
      const crop = b.crop || "grain";
      got(crop, r2(crop === "grain" ? pts : crop === "veg" ? pts * 1.2 : pts * 0.5));
    } else if (d.kind === "gather") {
      if (b.t === "orchard") { if (se === 2 && b.age >= 8) got("fruit", r2(10 * pow)); continue; }
      const base = c.cards.gather[b.t][se];
      let k = pow;
      if ((b.t === "hunter" || b.t === "forager") && M.hunt) k *= M.hunt;
      if (b.t === "dock" && M.fish) k *= M.fish;
      if (depl && (b.t === "hunter" || b.t === "forager")) k *= s.depl.game;
      if (depl && b.t === "woodcutter") k *= s.depl.forest;
      if (b.t === "mine" && b.shut) { b.shut = 0; continue; }
      for (const [g, n] of Object.entries(base)) got(g, r2(n * k));
    } else if (d.kind === "shop") {
      const r = ix(c).rec[b.r] || (ix(c).recBy[b.t] || [])[0]; if (!r) continue;
      b.r = r.id;
      let n = r.max * pow + (b.carry || 0);
      let whole = Math.floor(n + 1e-9); b.carry = r2(n - whole);
      if (b.q > 0) whole = Math.min(whole, b.q);
      for (const [g, q] of Object.entries(r.in)) whole = Math.min(whole, Math.floor((has(s, g) + 1e-9) / q));
      if (whole <= 0) { if (Object.keys(r.in).some(g => has(s, g) < r.in[g])) rep.idleShops.push(b.t); continue; }
      for (const [g, q] of Object.entries(r.in)) { add(s, g, -q * whole); used(rep, g, q * whole); }
      for (const [g, q] of Object.entries(r.out)) { add(s, g, q * whole); made(rep, g, q * whole); s.stats.crafted[g] = s.turn; if (g === "planks") s.stats.planks += q * whole; }
    }
  }
  // gathered and grown goods arrive after the workshops have used this season's stock
  for (const [g, n] of Object.entries(gath)) add(s, g, n);
  if (depl) {
    s.depl.forest = r2(clamp(s.depl.forest + 0.08 - Math.max(0, forestUse - 4) * 0.05, 0.3, 1));
    s.depl.game = r2(clamp(s.depl.game + 0.08 - Math.max(0, gameUse - 4) * 0.05, 0.3, 1));
  }
  // tools wear out with use
  if (toolUsers && wear) { const w = r2(Math.min(has(s, "tools"), toolUsers * 0.03 * wear)); add(s, "tools", -w); used(rep, "tools", w); }
  for (const b of s.blds) if (isDone(b)) b.age++;
}

// eating, firewood, coats and spoilage
function upkeep(c, s, rep) {
  const se = season(s), M = s.mods;
  // food: everyone eats; whoever goes short is hungry
  const need = s.people.reduce((t, p) => t + eats(p), 0);
  const got = takeFood(c, s, need);
  rep.ate = got; rep.need = need; rep.short = r2(need - got);
  const hungryN = rep.short > 0 ? Math.min(s.people.length, Math.ceil(rep.short / 1.5)) : 0;
  const order = s.people.slice().sort((a, b) => (isAdult(a) - isAdult(b)) || a.id.localeCompare(b.id, "en", { numeric: true }));
  const hungry = new Set(order.reverse().slice(0, hungryN).map(p => p.id));
  for (const p of s.people) p.hunger = hungry.has(p.id) ? p.hunger + 1 : 0;
  rep.hungry = hungryN;
  // firewood: each lived-in home burns some; winters burn most
  assignHomes(c, s);
  const wmul = se === 3 ? [0.7, 1, 1.5][opt(c, s, "winter")] * winterMul(c, s) * (M.hardwinter ? 1.5 : 1) * (M.mildwinter ? 0.5 : 1) : 1;
  let burnt = 0; const coldHomes = new Set();
  for (const b of s.blds) {
    if (!isDone(b) || !bdef(c, b).beds) continue;
    if (!s.people.some(p => p.home === b.k)) continue;
    const want = r2(bdef(c, b).fire[se] * wmul);
    const t = Math.min(want, has(s, "firewood"));
    add(s, "firewood", -t); burnt += t;
    if (t + 0.01 < want) coldHomes.add(b.k);
  }
  rep.burnt = r2(burnt); rep.coldHomes = coldHomes.size;
  for (const p of s.people) p.cold = 0;
  if (se === 3) {
    for (const p of s.people) if (!p.home || coldHomes.has(p.home)) p.cold = 1;
    // coats: one each for the winter
    const coats = has(s, "coats"), short = Math.max(0, s.people.length - Math.floor(coats));
    rep.coatsShort = short;
    if (short) {
      const bare = s.people.slice().sort((a, b) => (a.age - b.age)).reverse().slice(0, short);
      for (const p of bare) p.cold = Math.min(1, p.cold + (opt(c, s, "gear") === 1 ? 0.5 : 0.25));
    }
    const wear = [0, 1, 1.6][opt(c, s, "wear")];
    const w = r2(Math.min(coats, s.people.length * 0.25 * wear)); add(s, "coats", -w); used(rep, "coats", w);
  } else if (se !== 1) {
    for (const p of s.people) if (!p.home) p.cold = 0.5;          // sleeping out in spring and autumn is miserable, not deadly
  }
  rep.cold = s.people.filter(p => p.cold >= 1).length;
  // spoilage of fresh food
  const wear = [0, 1, 1.4][opt(c, s, "wear")];
  const rate = Math.min(hasBuilt(s, "cellar") ? 0.1 : 0.25, ...s.blds.filter(isDone).map(b => (bdef(c, b) || {}).spoil).filter(x => x != null)) * wear;
  let sp = 0;
  for (const g of c.game.foods) { if (ix(c).good[g].keeps) continue; const n = r2(has(s, g) * rate); if (n > 0) { add(s, g, -n); sp += n; } }
  rep.spoiled = r2(sp);
  // storage limit
  if (opt(c, s, "storage") === 1) {
    let over = storeUsed(c, s) - storeCap(c, s);
    if (over > 0) {
      rep.lostOver = r2(over);
      const piles = Object.keys(s.goods).sort((a, b) => has(s, b) - has(s, a));
      for (const g of piles) { if (over <= 0) break; const k = g === "firewood" ? 3 : 1; const t = Math.min(has(s, g) * 0.5, over * k); add(s, g, -t); over -= t / k; }
    }
  }
}
