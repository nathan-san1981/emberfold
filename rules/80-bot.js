
// ---- the helper: suggests a whole season plan (used by the "Fill jobs" button, the try-out sim and the tests) ----
const BUILD_ORDER = ["woodcutter", "woodshed", "forager", "quarry", "hunter", "storehouse", "sawmill", "tannery", "weaver", "dock", "cellar", "claypit", "kiln",
  "smokehouse", "well", "mine", "smelter", "smithy", "apothecary", "healer", "school", "hall", "bakery", "stones", "tradepost", "tower", "brewery", "tavern",
  "palisade", "pasture", "orchard", "keep"];
function spotFor(c, s, d, taken) {
  for (const aid of d.areas) {
    for (let i = 0; i < areaOpen(c, s, aid); i++) if (plotFree(s, aid, i) && !taken.has(aid + ":" + i)) return { area: aid, plot: i };
  }
  return null;
}
function botPlan(c, s0, onlyJobs) {
  const s = clone(s0); s.fx = []; s.log = []; s.chron = [];
  const plan = { jobs: {}, build: [], clear: [], recipes: {}, crops: {} };
  const se = season(s), pop = s.people.length;
  const adults = s.people.filter(isAdult);
  const hands = s.people.filter(canWork);
  const need = s.people.reduce((t, p) => t + eats(p), 0);
  if (!onlyJobs) {
    const taken = new Set();
    const queue = () => s.blds.filter(b => b.bp > 0).reduce((t, b) => t + b.bp, 0);
    const want = [];
    for (const t of ["woodcutter", "woodshed"].concat(s.turn >= 1 ? ["quarry"] : [])) if (!s.blds.some(b => b.t === t)) want.push(t);
    const homesN = s.blds.filter(b => bdef(c, b) && bdef(c, b).beds).length;
    if (s.blds.filter(b => b.t === "woodshed").length < 1 + Math.floor(homesN / 7)) want.push("woodshed");
    const beds = s.blds.filter(b => b.t === "house" || b.t === "stonehouse").reduce((t, b) => t + bdef(c, b).beds, 0);
    if (beds < pop + 1 && s.blds.some(b => b.t === "woodcutter")) want.push(opensOk(c, s, ix(c).bld.stonehouse) && has(s, "planks") >= 6 && has(s, "stone") >= 20 && pop > 30 && !(s.chapter === 4 && !hasBuilt(s, "keep")) ? "stonehouse" : "house");
    if (bedsTotal(c, s) < pop && !canPay(s, ix(c).bld.house.cost)) want.push("shelter");
    const focus = s.chapter === 1 ? ["storehouse", "sawmill"].concat(s.blds.filter(b => b.t === "house").length < 3 ? ["house"] : []) : s.chapter === 2 ? ["claypit", "kiln", "hunter", "tannery", "weaver", "forager", "smithy", "apothecary", "mine", "smelter"] : s.chapter === 3 ? ["hall", "school"].concat(s.people.length + 4 > bedsTotal(c, s) ? ["house"] : []) : s.chapter >= 4 ? ["keep", "tower"] : [];
    if (s.chapter === 4 && s.blds.filter(b => b.t === "quarry").length < 2) want.push("quarry");
    for (const t of focus) if (!s.blds.some(b => b.t === t)) want.push(t);
    if (opt(c, s, "storage") === 1 && storeUsed(c, s) > storeCap(c, s) * 0.8 && !s.blds.some(b => b.t === "storehouse" && b.bp > 0)) want.unshift("storehouse");
    const firstOptional = want.length;
    const fields = s.blds.filter(b => b.t === "field").length;
    if (fields < Math.ceil(need / 9)) want.push("field");
    for (const t of BUILD_ORDER) {
      if (t === "woodshed") continue;
    if (s.blds.some(b => b.t === t) && !(t === "woodcutter" && pop > 14 && s.blds.filter(b => b.t === t).length < 2) && !(t === "forager" && pop > 18 && s.blds.filter(b => b.t === t).length < 2) && !(t === "dock" && pop > 22 && s.blds.filter(b => b.t === t).length < 2)) continue;
      if (t === "school" && !s.people.some(p => !isAdult(p))) continue;
      if (t === "keep" && pop < 30) continue;
      if ((t === "stones" || t === "well") && pop < 15) continue;
      if (t === "pasture" && opt(c, s, "seeds") === 1 && !s.seeds.herd) continue;
      if (["tower", "palisade"].includes(t) && year(s) < 3) continue;
      want.push(t);
    }
    // a second house a little early when families are growing
    if (pop >= 10 && beds < pop + 4 && !want.includes("house") && has(s, "wood") >= 30) want.push("house");
    let budget = Math.max(2, Math.floor(adults.length / 3));
    // goods set aside for an essential building we cannot pay for yet, so extras do not eat them
    const reserve = {};
    const fits = cost => Object.entries(cost).every(([g, n]) => has(s, g) - (reserve[g] || 0) >= n - 1e-9);
    for (let wi = 0; wi < want.length; wi++) {
      const t = want[wi];
      if (budget <= 0 || queue() > Math.max(14, adults.length * 3)) break;
      const d = ix(c).bld[t]; if (!d || !opensOk(c, s, d)) continue;
      if (!(wi < firstOptional ? canPay(s, d.cost) : fits(d.cost))) { if (wi < firstOptional && Object.keys(d.cost).every(g => ["wood", "stone", "clay", "planks"].includes(g) || has(s, g) >= d.cost[g])) for (const [g, n] of Object.entries(d.cost)) reserve[g] = (reserve[g] || 0) + n; continue; }
      const sp = spotFor(c, s, d, taken);
      if (!sp) {
        const aid = d.areas[0];
        if (!plan.clear.length && !clearingIn(s, aid) && areaOpen(c, s, aid) < c.map.maxPlots && canPay(s, c.map.clear.cost)) { plan.clear.push(aid); pay(s, c.map.clear.cost); s.blds.push({ k: "_tmp", t: "_clear", area: aid, plot: -1, bp: 10 }); }
        continue;
      }
      taken.add(sp.area + ":" + sp.plot);
      plan.build.push({ t, area: sp.area, plot: sp.plot });
      pay(s, d.cost); s.blds.push({ k: "_tmp" + plan.build.length, t, area: sp.area, plot: sp.plot, bp: d.bp });
      budget--;
    }
  }
  // shelters go once there are real houses for everyone
  if (!onlyJobs) {
    const houseBeds = s.blds.filter(b => isDone(b) && (b.t === "house" || b.t === "stonehouse")).reduce((t, b) => t + bdef(c, b).beds, 0);
    const sh = s.blds.find(b => b.t === "shelter" && b.k[0] === "b");
    if (sh && houseBeds >= pop + 2) { plan.demolish = [sh.k]; s.blds = s.blds.filter(b => b !== sh); }
  }
  // jobs: slots in order of need, each filled by the best free person for it
  const done = s.blds.filter(isDone), slots = [];
  const queueBp = s.blds.filter(b => b.bp > 0).reduce((t, b) => t + b.bp, 0);
  const foodSeasons = foodStock(c, s) / Math.max(1, need);
  const homes = s.blds.filter(b => isDone(b) && bdef(c, b).beds).length;
  const fireNeed = homes * 4;
  const fc = forecast(c, s0), fireShort = has(s, "firewood") < fc.fireToWinter * 1.1;
  const slot = (job, skill, n) => { for (let i = 0; i < n; i++) slots.push([job, skill]); };
  const of = t => done.filter(b => b.t === t);
  const sick = s.people.filter(p => p.sick || p.hurt).length;
  if (sick) slot(of("healer")[0] ? of("healer")[0].k : "heal", "heal", of("healer")[0] ? 1 : Math.ceil(sick / 3));
  const lowFood = foodSeasons < 2, richFood = foodSeasons > 3.5;
  if (fireShort && has(s, "wood") >= 4) for (const b of of("woodshed")) slot(b.k, "craft", se >= 1 ? 2 : 1);
  if (se !== 3) for (const b of of("field")) slot(b.k, "farm", 1);
  const plankNeed = (s.chapter === 1 && s.stats.planks < 10) || (s.chapter >= 2 && has(s, "planks") < [0, 0, 16, 34, 32][Math.min(4, s.chapter)]);
  if (plankNeed && has(s, "wood") >= 2) for (const b of of("sawmill")) slot(b.k, "craft", s.chapter >= 2 ? 2 : 1);
  if (queueBp > 0) slot("build", "build", Math.min(4, Math.ceil(queueBp / 6)));
  // keep a tool for most workers: smithy, then iron, then ore
  if (has(s, "tools") < hands.length * 0.8) {
    for (const b of of("smithy")) if (has(s, "iron") >= 1) slot(b.k, "craft", has(s, "tools") < hands.length * 0.4 ? 2 : 1);
    if (has(s, "iron") < 2) { for (const b of of("smelter")) if (has(s, "ore") >= 3) slot(b.k, "craft", 1); if (has(s, "ore") < 6) for (const b of of("mine")) slot(b.k, "labour", 2); }
  }
  if (s.chapter === 2) {                 // Made Here: tools, coats and medicine
    const madeG = g => s.stats.crafted[g] != null && s.stats.crafted[g] >= (s.chapterAt[s.chapterAt.length - 1] || 0) - 1;
    if (!madeG("tools")) {
      for (const b of of("smithy")) if (has(s, "iron") >= 1) slot(b.k, "craft", 1);
      if (has(s, "iron") < 1) { for (const b of of("smelter")) slot(b.k, "craft", 1); if (has(s, "ore") < 3) for (const b of of("mine")) slot(b.k, "labour", 2); }
    }
    if (!madeG("coats")) for (const b of of("weaver")) {
      const r = has(s, "leather") >= 2 ? "coat_leather" : has(s, "cloth") >= 3 ? "coat_cloth" : has(s, "flax") >= 4 ? "cloth" : "coat_leather";
      plan.recipes[b.k] = { r, q: 0 };
      if (r !== "coat_leather" || has(s, "leather") >= 2) slot(b.k, "craft", 1);
      else { if (has(s, "hides") >= 1) for (const t of of("tannery")) slot(t.k, "craft", 1); else for (const h of of("hunter")) slot(h.k, "forage", 2); }
    }
    if (!madeG("medicine") && !of("apothecary").length && has(s, "pots") < 1) { for (const k of of("kiln")) slot(k.k, "craft", 1); for (const k of of("claypit")) slot(k.k, "labour", 1); }
    if (!madeG("medicine")) for (const b of of("apothecary")) {
      plan.recipes[b.k] = { r: "medicine", q: 0 };
      if (has(s, "pots") >= 1 && has(s, "herbs") >= 2) slot(b.k, "craft", 1);
      if (has(s, "pots") < 1) { for (const k of of("kiln")) slot(k.k, "craft", 1); if (has(s, "clay") < 3) for (const k of of("claypit")) slot(k.k, "labour", 1); }
      if (has(s, "herbs") < 2) for (const f of of("forager")) slot(f.k, "forage", 1);
    }
    // the buildings for it need clay and pots
    if (!s.blds.some(b => b.t === "apothecary") && has(s, "pots") < 2) { for (const k of of("kiln")) slot(k.k, "craft", 1); if (has(s, "clay") < 6) for (const k of of("claypit")) slot(k.k, "labour", 2); }
    if (!s.blds.some(b => b.t === "smelter") && has(s, "clay") < 6) for (const k of of("claypit")) slot(k.k, "labour", 2);
  }
  if (se !== 3 && !richFood) for (const b of of("field")) slot(b.k, "farm", 1);
  for (const b of of("dock")) slot(b.k, "forage", lowFood ? 2 : 1);
  if (lowFood) { for (const b of of("forager")) slot(b.k, "forage", se === 3 ? 1 : 2); for (const b of of("hunter")) slot(b.k, "forage", 2); }
  for (const b of of("woodcutter").slice(0, 1)) slot(b.k, "labour", has(s, "wood") < 40 ? 3 : 2);
  if (s.chapter >= 1 && has(s, "stone") < 25) for (const b of of("quarry").slice(0, 1)) slot(b.k, "labour", 2);
  if (has(s, "stone") < 30) for (const b of of("quarry").slice(0, 1)) slot(b.k, "labour", 1);
  if (has(s, "firewood") < fireNeed * 2 && has(s, "wood") >= 4) for (const b of of("woodshed")) slot(b.k, "craft", has(s, "firewood") < fireNeed ? 2 : 1);
  if (queueBp > 0) slot("build", "build", Math.min(6, Math.ceil(queueBp / 4)));
  if (s.chapter >= 4 && year(s) >= 3) slot("guard", "forage", Math.min(4, Math.floor(adults.length / 6)));
  if (s.chapter === 4 && !hasBuilt(s, "keep")) {          // gathering for the keep
    if (has(s, "stone") < 80) for (const b of of("quarry")) slot(b.k, "labour", 3);
    if (has(s, "iron") < 12) { for (const b of of("smelter")) if (has(s, "ore") >= 3) slot(b.k, "craft", 2); for (const b of of("mine")) slot(b.k, "labour", 3); }
  }
  const coatsShort = has(s, "coats") < pop * 1.2;
  if (has(s, "stone") < 20) for (const b of of("quarry")) slot(b.k, "labour", 1);
  if (coatsShort && has(s, "hides") < 4) for (const b of of("hunter")) slot(b.k, "forage", 1);
  if (coatsShort && has(s, "hides") >= 1) for (const b of of("tannery")) slot(b.k, "craft", 1);
  if (coatsShort && (has(s, "leather") >= 2 || has(s, "cloth") >= 3 || has(s, "flax") >= 4)) for (const b of of("weaver")) { slot(b.k, "craft", 1); plan.recipes[b.k] = { r: has(s, "leather") >= 2 ? "coat_leather" : has(s, "cloth") >= 3 ? "coat_cloth" : "cloth", q: 0 }; }
  if (has(s, "planks") < 12 && has(s, "wood") > 20) for (const b of of("sawmill")) slot(b.k, "craft", 1);
  if (!richFood) { for (const b of of("forager")) slot(b.k, "forage", se === 3 ? 0 : 1); for (const b of of("hunter")) slot(b.k, "forage", 1); }
  if (has(s, "hides") < 6) for (const b of of("hunter")) slot(b.k, "forage", 1);
  if (has(s, "wood") < 80) for (const b of of("woodcutter")) slot(b.k, "labour", 3);
  if (has(s, "coats") < pop * 1.3) for (const b of of("weaver")) { slot(b.k, "craft", 1); plan.recipes[b.k] = { r: has(s, "leather") >= 2 ? "coat_leather" : has(s, "cloth") >= 3 ? "coat_cloth" : "cloth", q: 0 }; }
  if (has(s, "coats") < pop * 1.3 || has(s, "leather") < 6) for (const b of of("tannery")) slot(b.k, "craft", 1);
  if (has(s, "tools") < adults.length * 1.2) { for (const b of of("smithy")) slot(b.k, "craft", 1); for (const b of of("smelter")) slot(b.k, "craft", 1); for (const b of of("mine")) slot(b.k, "labour", 2); }
  if (has(s, "medicine") < 4 || has(s, "poultice") < 4) for (const b of of("apothecary")) { slot(b.k, "craft", 1); plan.recipes[b.k] = { r: has(s, "pots") >= 1 && has(s, "medicine") < 4 ? "medicine" : "poultice", q: 0 }; }
  if (has(s, "herbs") < 6) for (const b of of("forager")) if (se === 3) slot(b.k, "forage", 1);
  if (has(s, "planks") < 30) for (const b of of("sawmill")) slot(b.k, "craft", 1);
  if (has(s, "stone") < 40) for (const b of of("quarry")) slot(b.k, "labour", has(s, "stone") < 15 ? 2 : 1);
  if (has(s, "clay") < 15) for (const b of of("claypit")) slot(b.k, "labour", 1);
  if (has(s, "pots") < 8) for (const b of of("kiln")) slot(b.k, "craft", 1);
  if (s.people.some(p => !isAdult(p) && p.age >= 5)) for (const b of of("school")) slot(b.k, "heal", 1);
  for (const b of of("smokehouse")) { if (has(s, "meat") + has(s, "fish") >= 8) { slot(b.k, "craft", 1); plan.recipes[b.k] = { r: has(s, "meat") >= has(s, "fish") ? "smoke_meat" : "smoke_fish", q: 0 }; } }
  for (const b of of("bakery")) if (has(s, "grain") >= 20) slot(b.k, "craft", 1);
  for (const b of of("pasture")) slot(b.k, "farm", 1);
  for (const b of of("orchard")) slot(b.k, "farm", 1);
  for (const b of of("brewery")) if (has(s, "grain") > 40 && has(s, "ale") < pop) slot(b.k, "craft", 1);
  for (const b of of("tavern")) if (has(s, "ale") > 4) slot(b.k, "craft", 1);
  // everyone left over: more food, wood and stone
  for (const b of of("woodcutter")) slot(b.k, "labour", 3);
  if (!richFood) for (const b of of("field")) if (se !== 3) slot(b.k, "farm", 2);
  for (const b of of("hunter")) slot(b.k, "forage", 2);
  for (const b of of("quarry")) slot(b.k, "labour", 3);
  if (s.blds.some(b => b.bp > 0)) slot("build", "build", 3);
  const free = hands.filter(p => !p.refuse).slice();
  const count = {};
  for (const [job, skill] of slots) {
    if (!free.length) break;
    const b = bld(s, job);
    if (b && (count[job] || 0) >= capacity(c, b)) continue;
    free.sort((x, y) => workMult(c, s, y, skill) - workMult(c, s, x, skill) || (x.job === job ? -1 : y.job === job ? 1 : 0));
    const p = (["build", "guard", "heal"].includes(job) ? free.filter(isAdult) : free).find(q => !q.sick) || (["build", "guard", "heal"].includes(job) ? free.find(isAdult) : free[0]);
    if (!p) continue;
    free.splice(free.indexOf(p), 1);
    plan.jobs[p.id] = job; count[job] = (count[job] || 0) + 1;
  }
  // anyone still free goes wherever there is room (gathering first), then building
  const ORDER = ["field", "woodcutter", "quarry", "dock", "hunter", "forager", "claypit", "sawmill", "woodshed", "mine", "pasture", "orchard"];
  const spare = done.filter(b => capacity(c, b) && !(b.t === "field" && se === 3)).sort((a, b) => (ORDER.indexOf(a.t) + 1 || 99) - (ORDER.indexOf(b.t) + 1 || 99));
  for (const p of free.slice()) {
    if (p.sick) continue;
    if (s.blds.some(b => b.bp > 0) && isAdult(p)) continue;
    const b = spare.find(x => (count[x.k] || 0) < capacity(c, x) && (ORDER.includes(x.t) || bdef(c, x).kind !== "shop"));
    if (!b) continue;
    plan.jobs[p.id] = b.k; count[b.k] = (count[b.k] || 0) + 1; free.splice(free.indexOf(p), 1);
  }
  for (const p of free) plan.jobs[p.id] = s.blds.some(b => b.bp > 0) && isAdult(p) ? "build" : "idle";
  for (const p of hands) if (p.refuse) plan.jobs[p.id] = "idle";
  // fields: grain, with vegetables and flax once there are three or more
  const fl = of("field");
  fl.forEach((b, i) => { const want = fl.length >= 3 && i === 1 && cropOk(c, s, "veg") ? "veg" : fl.length >= 4 && i === 2 && hasBuilt(s, "weaver") && has(s, "flax") < 30 && cropOk(c, s, "flax") ? "flax" : "grain"; if (b.crop !== want) plan.crops[b.k] = want; });
  // keep the house plan honest: tmp keys never leave this function
  return plan;
}
function botChoice(c, s) {
  const card = s.card; if (!card) return null;
  const pop = s.people.length, fs = foodStock(c, s) / Math.max(1, s.people.reduce((t, p) => t + eats(p), 0));
  const k = (() => {
    switch (card.id) {
      case "raiders": return defence(c, s) >= (card.str || raidStrength(c, s)) ? "fight" : fs > 3 ? "pay" : "pay";
      case "wolves": return "drive";
      case "bear": return adultsOf(s).length >= 5 ? "fight" : "let";
      case "cough": return "close";
      case "fire": return foodStock(c, s) > 60 ? "stores" : "building";
      case "drought": return "water";
      case "blight": return "burn";
      case "cavein": return "dig";
      case "wanderer": return fs > 2 ? "take" : "send";
      case "refugees": return fs > 2.5 ? "take" : "give";
      case "healer": return s.people.filter(p => p.sick).length >= 2 ? "cure" : "no";
      case "journeyman": return "teach";
      case "lostchild": return "adopt";
      case "wedding": return fs > 3 ? "feast" : "toast";
      case "festival": return foodStock(c, s) > 40 || (!s.stats.festivals && foodStock(c, s) >= 20) ? "hold" : "skip";   // the chapter goal: hold it as soon as there is food for it
    }
    return card.choices[0];
  })();
  return card.choices.includes(k) ? k : card.choices[0];
}
R.bot = function (c, s) {
  if (s.over) return null;
  if (s.step === "setup") return { type: "found", preset: "balanced", diff: "standard" };
  if (s.step === "event") return { type: "choose", k: botChoice(c, s) };
  return Object.assign({ type: "season" }, botPlan(c, s, false));
};
R.suggestJobs = function (c, s) { return botPlan(c, s, true).jobs; };
