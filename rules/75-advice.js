// ---- "Do this next": the most useful thing to do right now, for the screens ----
// Works on a view with the plan applied (planned buildings are in s.blds with work left). Each piece of advice says what
// to do, why, and where to go: { text, why, go } with go = { build, area, plot } | { clear } | { bld, hl } | { tab, hl } | { end }.
const MAKER = { wood: "woodcutter", stone: "quarry", clay: "claypit", ore: "mine", planks: "sawmill", iron: "smelter", tools: "smithy", hides: "hunter",
  leather: "tannery", coats: "weaver", cloth: "weaver", herbs: "forager", pots: "kiln", medicine: "apothecary", poultice: "apothecary", firewood: "woodshed",
  grain: "field", meat: "hunter", fish: "dock" };
const RECIPE_FOR = { coats: "coat_leather", cloth: "cloth", medicine: "medicine", poultice: "poultice" };
function advice(c, s) {
  if (!s || s.over || s.step !== "plan") return [];
  const out = [], seen = new Set();
  const say = (a, pri) => { if (!a) return; const key = a.text; if (seen.has(key)) return; seen.add(key); a.pri = pri; out.push(a); };
  const name = t => ix(c).bld[t].name.toLowerCase();
  const gname = g => ix(c).good[g].name.toLowerCase();
  const all = t => s.blds.filter(b => b.t === t);
  const built = t => s.blds.filter(b => b.t === t && isDone(b));
  const planned = t => s.blds.some(b => b.t === t && b.bp > 0);
  const builders = s.people.filter(p => p.job === "build").length;
  const f = s.forecast || forecast(c, s);
  const se = season(s), SE = c.game.seasons;
  const taken = new Set();
  function spot(t) {
    const d = ix(c).bld[t];
    for (const aid of d.areas) for (const i of freePlots(c, s, aid)) if (!taken.has(aid + i)) { taken.add(aid + i); return { area: aid, plot: i }; }
    return null;
  }
  // build t (or say what is missing to build it)
  function build(t, why, depth = 0) {
    const d = ix(c).bld[t];
    if (!opensOk(c, s, d)) return null;
    if (all(t).length) {
      if (planned(t) && !builders) return { text: "Give someone the Building job", why: `The ${name(t)} is planned, but nobody is building it.`, go: { tab: "work", hl: "work-build" } };
      return null;
    }
    if (t === "pasture" && opt(c, s, "seeds") === 1 && !s.seeds.herd) return null;
    if (canPay(s, d.cost)) {
      const sp = spot(t);
      if (sp) return { text: `Build a ${name(t)}`, why, go: { build: t, area: sp.area, plot: sp.plot } };
      const aid = d.areas[0];
      if (clearingIn(s, aid)) return null;
      if (canPay(s, c.map.clear.cost) && areaOpen(c, s, aid) < c.map.maxPlots) return { text: `Clear land in ${ix(c).area[aid].name}`, why: `There is no free spot for a ${name(t)}. ${why}`, go: { clear: aid } };
      return null;
    }
    if (depth > 3) return null;
    for (const [g, n] of Object.entries(d.cost)) if (has(s, g) < n) {
      const a = make(g, `A ${name(t)} needs ${n} ${gname(g)} (you have ${Math.floor(has(s, g))}).`, depth + 1);
      if (a) return a;
    }
    return null;
  }
  // get more of good g flowing
  function make(g, why, depth = 0) {
    const t = MAKER[g]; if (!t) return null;
    const list = built(t);
    if (!list.length) return build(t, why, depth);
    const b = list.find(x => workersAt(s, x.k).length) || list[0];
    const d = bdef(c, b);
    const want = RECIPE_FOR[g];
    const auto = s.config.auto !== false && dget(c, s, "helper", "full") === "full", autoJobs = s.config.auto !== false && dget(c, s, "helper", "full") !== "fill";
    if (!auto && d.kind === "shop" && want && (b.r || (ix(c).recBy[t] || [])[0].id) !== want && !(g === "coats" && b.r === "coat_cloth"))
      return { text: `Set the ${name(t)} to make ${ix(c).rec[want].name.toLowerCase()}`, why, go: { bld: b.k, hl: "recipe-" + want } };
    if (!autoJobs && !workersAt(s, b.k).length) return { text: `Put someone to work in the ${name(t)}`, why, go: { bld: b.k, hl: "work-" + b.k } };
    if (d.kind === "shop" && depth <= 3) {
      const r = ix(c).rec[auto ? (want || b.r) : (b.r || want)] || (ix(c).recBy[t] || [])[0];
      for (const [ig, n] of Object.entries(r.in)) if (has(s, ig) < n) { const a = make(ig, `The ${name(t)} needs ${gname(ig)} to make ${gname(g)}.`, depth + 1); if (a) return a; }
    }
    return null;
  }
  const idle = s.people.filter(p => canWork(p) && p.job === "idle" && !p.sick && !p.refuse).length;
  const pop = s.people.length;
  // 1. the basics: wood and firewood
  if (!all("woodcutter").length) say(build("woodcutter", "Everything is built from wood."), 10);
  if (!all("woodshed").length) say(build("woodshed", "Homes burn firewood every season, and winter burns the most."), 11);
  // 2. this season's trouble
  if (f.short > 0) {
    const fields = built("field").filter(b => workersAt(s, b.k).length < bdef(c, b).workers);
    if (se !== 3 && fields.length && idle) say({ text: "Put more people in the fields", why: `Food will run short this season (${Math.floor(f.ate)} of ${f.need}).`, go: { tab: "work", hl: "work-" + fields[0].k } }, 5);
    else say(make(se === 3 ? (all("dock").length ? "fish" : "meat") : "grain", `Food will run short this season (${Math.floor(f.ate)} of ${f.need}).`, 0) || { text: "Find more food", why: `Food will run short this season. Hunters, fishers and foragers work in winter too.`, go: { tab: "work", hl: "" } }, 5);
  }
  if (f.coldHomes) say(make("firewood", `${f.coldHomes} home${f.coldHomes > 1 ? "s" : ""} will run out of firewood this season.`, 0), 6);
  // 3. people without work
  if (s.blds.some(b => b.bp > 0) && !builders) say({ text: "Give someone the Building job", why: "New buildings only go up when people build them.", go: { tab: "work", hl: "work-build" } }, 20);
  const open = s.blds.filter(isDone).reduce((t, b) => t + Math.max(0, capacity(c, b) - workersAt(s, b.k).length), 0) + (s.blds.some(b => b.bp > 0) ? 99 : 0);
  if (idle && open) say({ text: `Give ${idle} ${idle === 1 ? "person" : "people"} a job`, why: "People without a job gather nothing. Suggest jobs fills them in for you.", go: { tab: "work", hl: "suggest" } }, 21);
  else if (idle) say(build2(f.foodSeasons < 3 ? "field" : has(s, "stone") < 30 ? "quarry" : "woodcutter", `${idle} ${idle === 1 ? "person has" : "people have"} nothing to do: every workplace is full.`), 22);
  // 4. getting ready for winter
  if (se <= 2 && has(s, "firewood") + Math.max(0, f.delta.firewood || 0) * (3 - se) < f.fireToWinter)
    say(make("firewood", `Before winter is over the homes need about ${Math.ceil(f.fireToWinter)} firewood; you have ${Math.floor(has(s, "firewood"))}.`, 0) ||
      (built("woodshed").length * 2 > built("woodshed").reduce((t, b) => t + workersAt(s, b.k).length, 0) ? null : build2("woodshed", "One woodshed is not enough to keep everyone warm.")), 30);
  if (se >= 1 && se <= 2) {
    const need = f.need * (se === 1 ? 2 : 1.5);
    if (foodStock(c, s) < need) say({ text: "Store food for the winter", why: `Fields give nothing in winter. Aim for about ${Math.ceil(need)} food in store (you have ${Math.floor(foodStock(c, s))}).`, go: { tab: "work", hl: built("field")[0] ? "work-" + built("field")[0].k : "suggest" } }, 31);
  }
  if (se <= 2 && year(s) >= 2 && has(s, "coats") < pop) say(make("coats", `Everyone needs a coat for the winter: ${Math.floor(has(s, "coats"))} coats for ${pop} people.`, 0), 32);
  if (f.homeless) say(build(canPay(s, ix(c).bld.house.cost) ? "house" : "shelter", `${f.homeless} ${f.homeless === 1 ? "person has" : "people have"} no bed.`, 0) || build2("house", `${f.homeless} people have no bed.`), 33);
  if (opt(c, s, "storage") === 1 && storeUsed(c, s) > storeCap(c, s) * 0.85 && !planned("storehouse")) say(build2("storehouse", `The stores are nearly full (${Math.round(storeUsed(c, s))} of ${storeCap(c, s)}); anything over is lost.`), (["wood", "stone", "ore", "clay"].reduce((t, g) => t + has(s, g), 0) > storeUsed(c, s) * 0.4 && s.chapter >= 3) ? 58 : 34);   // mostly heaps of wood and stone late on: a chapter goal comes first
  if (opt(c, s, "gear") === 1 && f.toolCover < 0.7 && opensOk(c, s, ix(c).bld.smithy)) say(make("tools", "Workers without a tool get much less done.", 0), 35);
  const sick = s.people.filter(p => p.sick || p.hurt).length;
  if (sick && !s.people.some(p => p.job === "heal" || (bld(s, p.job) && bld(s, p.job).t === "healer"))) say({ text: "Give someone the Healing job", why: `${sick} ${sick === 1 ? "person is" : "people are"} sick or hurt. Untended, they may die.`, go: { tab: "work", hl: "work-heal" } }, 7);
  // 5. the chapter goals
  const goal = (text, why, go) => ({ text, why, go });
  const more = (n, why) => {
    const free = bedsTotal(c, s) + s.blds.filter(b => b.bp > 0 && bdef(c, b) && bdef(c, b).beds).reduce((t, b) => t + bdef(c, b).beds, 0) - pop;
    if (free < 3) return build2("house", `${why} Families only grow when there are free beds.`);
    return goal(`Wait for the village to grow (${pop} of ${n})`, "Couples have children when there are free beds, and newcomers sometimes ask to join.", null);
  };
  switch (s.chapter) {
    case 0: if (year(s) === 1) say(goal(`Get through the first winter`, se === 3 ? "Fields rest in winter. Keep everyone fed and warm until spring." : `${SE[se]} now. Fill the stores with food and firewood before winter comes.`, null), 90); break;
    case 1: {
      if (houses(s) + all("house").filter(b => b.bp > 0).length < 3) say(build2("house", "Chapter goal: 3 houses."), 50);
      if (!all("storehouse").length) say(build("storehouse", "Chapter goal: a storehouse.", 0), 51);
      if (s.stats.planks < 10) say(make("planks", `Chapter goal: 10 planks made (${Math.floor(s.stats.planks)} so far).`, 0), 52);
      if (bedsTotal(c, s) < pop) say(build2("house", "Chapter goal: everyone has a bed."), 53);
      if (pop < 12) say(more(12, "Chapter goal: 12 people."), 54);
      break;
    }
    case 2:
      for (const [g, w] of [["tools", "smithy"], ["coats", "weaver"], ["medicine", "apothecary"]]) if (!madeSince(s, g)) say(make(g, `Chapter goal: make ${gname(g)} in the village.`, 0) || madeStep(g, w), 50);
      break;
    case 3:
      if (!all("hall").length) say(build("hall", "Chapter goal: a meeting hall. It cheers everyone and allows festivals.", 0), 50);
      if (!all("school").length) say(build("school", "Chapter goal: a schoolhouse.", 0), 51);
      if (!s.stats.festivals && hasBuilt(s, "hall")) say(goal("Hold a harvest festival in autumn", se === 2 ? "Answer Hold the festival on the card." : "With a meeting hall, every autumn brings the festival card. Keep 15 food spare for it.", null), 52);
      if (pop < 25) say(more(25, "Chapter goal: 25 people."), 53);
      break;
    case 4:
      if (!all("keep").length) say(build("keep", "Chapter goal: the stone keep.", 0) || keepStep(), 50);
      if (pop < 35) say(more(35, "Chapter goal: 35 people."), 51);
      if (!s.stats.repelled && opt(c, s, "raiders") > 0 && hasBuilt(s, "keep")) say(goal("Put people on guard", "Chapter goal: drive off a raid. Raiders will come to test the keep; guards and the keep add to your defence.", { tab: "work", hl: "work-guard" }), 52);
      break;
  }
  // when there is nothing to build or fetch for a "make it here" goal: say plainly what is still missing, so the step is never a mystery
  function madeStep(g, t) {
    const R0 = (ix(c).recBy[t] || []).find(r => r.out[g]); if (!R0) return null;
    const why = `Chapter goal: make ${gname(g)} in the village.`;
    if (!all(t).length) {
      const d = ix(c).bld[t], miss = Object.entries(d.cost).filter(([k, n]) => has(s, k) < n).map(([k, n]) => `${n} ${gname(k)} (you have ${Math.floor(has(s, k))})`);
      return { text: `Get ready to build a ${name(t)}`, why: `${why} It costs ${Object.entries(d.cost).map(([k, n]) => n + " " + gname(k)).join(", ")}.${miss.length ? " Still missing: " + miss.join(", ") + "." : " No free spot: clear land in " + ix(c).area[d.areas[0]].name + "."}`, go: null };
    }
    if (planned(t)) return { text: `Wait for the ${name(t)} to be finished`, why: `${why} Builders are putting it up.`, go: null };
    const miss = Object.entries(R0.in).filter(([k, n]) => has(s, k) < n);
    if (miss.length) { const [k, n] = miss[0], src = MAKER[k], card = GOOD_PARTY[k] ? { id: "party", k: GOOD_PARTY[k] } : src && built(src).length && ix(c).bld[src].kind === "shop" ? { id: "rush", t: src } : null; return { card, text: `The ${name(t)} needs ${gname(k)}`, why: `${why} ${R0.name} takes ${n} ${gname(k)} a batch (you have ${Math.floor(has(s, k))}).${src && ix(c).bld[src] ? ` ${ix(c).bld[src].name}s make it.` : " Traders sell it."}`, go: null }; }
    return { text: `The ${name(t)} makes ${gname(g)} this season`, why: `${why} It has what it needs; the helper puts someone to work there.`, go: null };
  }
  // the keep's iron (or other cost) when nothing above has a step: the concrete next thing, with a card for it
  function keepStep() {
    const d = ix(c).bld.keep; if (!opensOk(c, s, d)) return null;
    for (const [g, n] of Object.entries(d.cost)) if (has(s, g) < n && MAKER[g]) { const a = madeStep(g, MAKER[g]); if (a) { a.why = `Chapter goal: the stone keep needs ${n} ${gname(g)} (you have ${Math.floor(has(s, g))}). ` + a.why.replace(/^Chapter goal: make [^.]*\. /, ""); return a; } }
    return null;
  }
  // build even when one already exists (a second woodshed, another house)
  function build2(t, why) {
    const d = ix(c).bld[t]; if (!opensOk(c, s, d)) return null;
    if (planned(t)) return builders ? null : { text: "Give someone the Building job", why: `The ${name(t)} is planned, but nobody is building it.`, go: { tab: "work", hl: "work-build" } };
    if (canPay(s, d.cost)) { const sp = spot(t); if (sp) return { text: `Build a ${name(t)}`, why, go: { build: t, area: sp.area, plot: sp.plot } }; }
    for (const [g, n] of Object.entries(d.cost)) if (has(s, g) < n) { const a = make(g, `A ${name(t)} needs ${n} ${gname(g)} (you have ${Math.floor(has(s, g))}). ${why}`, 1); if (a) return a; }
    return null;
  }
  // the helper's share of the work is not advised: jobs unless it only fills empty hands, workshops only when it runs everything
  { const hm = s.config.auto === false ? "none" : dget(c, s, "helper", "full");
    for (let i = out.length - 1; i >= 0; i--) { const g = out[i].go || {}; const job = g.tab === "work" || (g.bld && /^work-/.test(g.hl || "")), rec = g.bld && /^recipe-/.test(g.hl || "");
      if ((job && hm !== "fill" && hm !== "none") || (rec && hm === "full")) out.splice(i, 1); } }
  out.sort((a, b) => a.pri - b.pri);
  if (!out.some(a => a.go)) out.unshift({ text: `Ready: end ${SE[se].toLowerCase()}`, why: out[0] ? `${out[0].text}: ${out[0].why}` : "Everything important has a plan. The season plays out, then an event card is drawn.", go: { end: true }, pri: 0 });
  return out;
}
