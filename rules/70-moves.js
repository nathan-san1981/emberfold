
// ---- the engine's entry points ----
R.whoActs = function (c, s) { return s.over ? [] : ["A"]; };
R.apply = function (c, state, a, by) {
  if (state.over) throw rule("This village is gone.");
  if (by !== "A") throw rule("Pick a seat.");
  if (!a || typeof a.type !== "string") throw rule("That move is not understood.");
  const s = clone(state);
  s.fx = []; s.n++;
  if (a.type === "join") { if (s.seats.A.joined) throw rule("You have already joined."); s.seats.A.joined = true; return s; }
  if (!s.seats.A.joined) throw rule("Join the game first.");
  if (a.type === "found") { if (s.step !== "setup") throw rule("The village is already founded."); found(c, s, a); return s; }
  if (s.step === "setup") throw rule("Found the village first.");
  if (a.type === "choose") {
    if (s.step !== "event" || !s.card) throw rule("There is no card to answer.");
    if (!s.card.choices.includes(a.k)) throw rule("Pick one of the choices on the card.");
    const card = s.cards.shift();
    resolveEvent(c, s, card, a.k); card.chose = a.k;
    s.seen.push(card);
    nextCard(c, s);
    return s;
  }
  if (a.type === "redeal") { if (s.step !== "plan") throw rule("Not now."); reroll(c, s); return s; }
  if (a.type === "opts") {
    if (s.step !== "plan" || season(s) !== 0) throw rule("Rules can be changed at the start of spring.");
    for (const [k, v] of Object.entries(a.opts || {})) {
      const o = ix(c).opt[k]; if (!o) throw rule("That rule option is not understood.");
      if (c.game.fixedOptions.includes(k)) throw rule(`${o.name} is fixed once the village is founded.`);
      if (!(v >= 0 && v < o.choices.length && v === Math.floor(v))) throw rule(`Pick a choice for ${o.name}.`);
      s.config.opts[k] = v;
    }
    if (a.diff && c.game.difficulty[a.diff]) s.config.diff = a.diff;
    s.config.preset = "custom";
    log(s, "The village rules were changed.", "rules");
    return s;
  }
  if (a.type === "season") {
    if (s.step === "event") throw rule("Answer the event card first.");
    if (s.step !== "plan") throw rule("Not now.");
    if (JSON.stringify(a).length > 30000) throw rule("That plan is too big to send.");
    applyPlan(c, s, a);
    s.played = null;
    if (a.card != null) {
      const cd = (s.hand || [])[a.card | 0]; if (!cd) throw rule("Pick one of your cards.");
      playCard(c, s, cd);
      if (s.config.pace === 2 && a.card2 != null && (a.card2 | 0) !== (a.card | 0)) {
        const cd2 = s.hand[a.card2 | 0]; if (!cd2) throw rule("Pick one of your cards.");
        const p1 = s.played; playCard(c, s, cd2);
        s.played = Object.assign({}, p1, { card2: cd2, lines: p1.lines.concat(s.played.lines), roll: p1.roll != null ? p1.roll : s.played.roll, need: p1.need != null ? p1.need : s.played.need });
      }
    }
    // the village runs itself: anyone the player did not place this season gets a job from the helper
    if (s.config.auto !== false) {
      const mine = new Set(Object.keys(a.jobs || {}));
      const bp = botPlan(c, s, true), sug = bp.jobs;
      // how much the helper does depends on the difficulty: "full" runs everything; "plain" moves people between jobs
      // but leaves workshops and fields as they are once set; "fill" only finds work for people who have none
      const hm = dget(c, s, "helper", "full");
      for (const [k, o] of Object.entries(bp.recipes || {})) if (!(a.recipes || {})[k]) { const b = bld(s, k); if (b && (hm === "full" || !b.r)) { b.r = o.r; b.q = o.q || 0; } }
      for (const [k, crop] of Object.entries(bp.crops || {})) if (!(a.crops || {})[k]) { const b = bld(s, k); if (b && (hm === "full" || !b.crop) && cropOk(c, s, crop)) b.crop = crop; }
      const was = {}; for (const p of s.people) was[p.id] = p.job;
      const jobOk = p => { if (!p.job || p.job === "idle") return false; if (JOBS.includes(p.job)) return isAdult(p); const b = bld(s, p.job); return !!(b && isDone(b) && capacity(c, b)); };
      for (const p of s.people) {
        if (mine.has(p.id) || !sug[p.id] || !canWork(p)) continue;
        if (p.pin && jobOk(p) && !p.sick && sug[p.id] !== "guard") continue;      // the player's own pick: keep it (unless the village needs guards)
        if (p.pin && !jobOk(p)) p.pin = false;           // their workplace is gone: the helper takes over
        if (hm !== "fill" || !p.job || p.job === "idle") { if (p.job !== sug[p.id]) p.job = sug[p.id]; }
      }
      for (const b of s.blds) if (isDone(b) && capacity(c, b) && workersAt(s, b.k).length > capacity(c, b)) {
        const ws = workersAt(s, b.k).sort((x, y) => (y.pin ? 1 : 0) - (x.pin ? 1 : 0) || (mine.has(y.id) ? 1 : 0) - (mine.has(x.id) ? 1 : 0));
        for (const p of ws.slice(capacity(c, b))) p.job = "idle";
      }
      const jn = k => !k || k === "idle" ? "no job" : k === "build" ? "building" : k === "guard" ? "guard" : k === "heal" ? "healing" : (bld(s, k) ? bdef(c, bld(s, k)).name.toLowerCase() : "no job");
      s._jobMoves = s.people.filter(p => !mine.has(p.id) && was[p.id] !== p.job && was[p.id] !== undefined && canWork(p)).map(p => {
        const fb = bld(s, was[p.id]);
        const why = p.job === "guard" && was[p.id] !== "guard" ? "to guard the village" : fb && fb.t === "field" && season(s) === 3 ? "no farming in winter" : p.sick ? "sick" : was[p.id] === "idle" ? "had no job" : "needed more";
        return { name: p.name, from: jn(was[p.id]), to: jn(p.job), why };
      });
    }
    s.hand = null;
    s.seen = [];
    const moves = s._jobMoves || []; delete s._jobMoves;
    resolveSeason(c, s);
    if (s.report) s.report.jobMoves = moves;
    if (s.played && s.report) s.report.played = s.played;
    return s;
  }
  throw rule("That move is not understood.");
};
R.resign = function (c, state, seat, why) {
  const s = clone(state); s.fx = [];
  s.over = { won: false, reason: why || `The settlers of ${s.config.name} packed up and left the valley.` }; s.step = "over"; s.card = null;
  return s;
};
R.summary = function (c, s) {
  if (s.over) return { line: s.over.reason, winner: null, reason: s.over.reason };
  if (s.step === "setup") return { line: "Choosing the village rules", winner: null, reason: "" };
  return { line: `${s.config.name} · ${c.game.seasons[season(s)]}, year ${year(s)} · ${s.people.length} people`, winner: null, reason: "" };
};
R.view = function (c, s, seat) {
  const v = clone(s);
  delete v.rng;
  v.you = seat; v.joined = s.seats.A.joined ? ["A"] : []; v.toMove = R.whoActs(c, s);
  v.year = year(s); v.season = season(s); v.canRedeal = s.rerollUsed !== year(s);
  if (s.request) v.request = Object.assign({ done: requestDone(c, s, s.request), left: s.request.by - s.turn + 1 }, s.request);
  if (s.step !== "setup") { v.forecast = forecast(c, s); v.chapterGoals = chapterProgress(c, s); v.defence = defence(c, s); v.beds = bedsTotal(c, s); v.storeCap = storeCap(c, s); v.storeUsed = r2(storeUsed(c, s)); }
  if (s.card && s.card.id === "raiders" && !hasBuilt(s, "tower")) { v.card = Object.assign({}, s.card); delete v.card.str; }
  return v;
};
R.legal = function (c, s, seat) {
  if (s.over) return [];
  if (!s.seats.A.joined) return [{ type: "join" }];
  if (s.step === "setup") return [{ type: "found", preset: "balanced", diff: "standard" }];
  if (s.step === "event") return s.card.choices.map(k => ({ type: "choose", k }));
  return [{ type: "season" }];
};
// random play (the engine's fuzz test) must end: nobody is given work, so the village slowly fails
R.randomAction = function (c, s, seat, rndf) {
  const l = R.legal(c, s, seat); if (!l.length) return null;
  if (s.step === "plan") { const jobs = {}; for (const p of s.people) jobs[p.id] = "idle"; return { type: "season", jobs }; }
  return l[Math.floor((rndf ? rndf() : 0) * l.length)];
};
R.validateContent = function (c) {
  const out = [];
  try {
    for (const k of ["options", "presets", "chapters", "traits", "skills", "difficulty", "start", "foods"]) if (!c.game[k]) out.push(`game.${k} is missing`);
    for (const b of c.cards.buildings) { for (const g of Object.keys(b.cost)) if (!ix(c).good[g]) out.push(`${b.id}: unknown good ${g}`); for (const a of b.areas) if (!ix(c).area[a]) out.push(`${b.id}: unknown area ${a}`); }
    for (const r of c.cards.recipes) { if (!ix(c).bld[r.shop]) out.push(`${r.id}: unknown shop`); for (const g of Object.keys(Object.assign({}, r.in, r.out))) if (!ix(c).good[g]) out.push(`${r.id}: unknown good ${g}`); }
    for (const [k, list] of Object.entries(c.cards.gather)) { if (!ix(c).bld[k]) out.push(`gather: unknown building ${k}`); if (list.length !== 4) out.push(`gather ${k}: needs 4 seasons`); }
    for (const p of Object.values(c.game.presets)) for (const k of Object.keys(p.set)) if (!ix(c).opt[k]) out.push(`preset: unknown option ${k}`);
    if (c.game.options.length !== 30) out.push("there should be 30 rule options");
  } catch (e) { out.push(String(e.message)); }
  return out;
};

// what the coming season looks like if nothing goes wrong (work and upkeep run on a copy; no dice are rolled)
function forecast(c, s0) {
  const s = clone(s0); s.rng = 1; s.fx = []; s.log = []; s.chron = [];
  const rep = { turn: s.turn, made: {}, used: {}, lines: [], stories: [], deaths: [], births: [], left: [], built: [], idleShops: [] };
  s.report = rep;
  const before = Object.assign({}, s.goods);
  doWork(c, s, rep); upkeep(c, s, rep);
  const after = s.goods, delta = {};
  for (const g of new Set(Object.keys(before).concat(Object.keys(after)))) { const d = r2((after[g] || 0) - (before[g] || 0)); if (Math.abs(d) >= 0.01) delta[g] = d; }
  // the winter ahead: firewood, coats and food from now until spring
  const se = season(s0), toWinter = (3 - se + 4) % 4;
  const homes = s0.blds.filter(b => isDone(b) && bdef(c, b).beds && s0.people.some(p => p.home === b.k));
  const wfire = homes.reduce((t, b) => t + bdef(c, b).fire[3], 0) * [0.7, 1, 1.5][opt(c, s0, "winter")] * winterMul(c, s0) * (s0.mods.hardwinter ? 1.5 : 1) * (s0.mods.mildwinter ? 0.5 : 1);
  const fireBefore = homes.reduce((t, b) => { let x = 0; for (let i = 0; i < toWinter; i++) x += bdef(c, b).fire[(se + i) % 4]; return t + x; }, 0);
  const need = s0.people.reduce((t, p) => t + eats(p), 0);
  return { delta, made: rep.made, used: rep.used, built: rep.built, bp: rep.bp, ate: rep.ate, need, short: rep.short, burnt: rep.burnt, coldHomes: rep.coldHomes,
    coatsShort: rep.coatsShort || 0, spoiled: rep.spoiled, lostOver: rep.lostOver || 0, toolCover: rep.toolCover, idleShops: rep.idleShops,
    foodSeasons: need ? r2(foodStock(c, s0) / need) : 99, winterFire: r2(wfire), fireToWinter: r2(fireBefore + wfire), coatsNeed: s0.people.length, toWinter,
    homeless: Math.max(0, s0.people.length - bedsTotal(c, s0)) };
}
// the Story / Homestead meter for a set of options
R.lean = function (c, opts) {
  let S = 0, H = 0;
  for (const o of c.game.options) { const v = opts[o.id] == null ? o.def : opts[o.id]; const l = o.choices[v].lean; if (l === "S") S++; else if (l === "H") H++; }
  return { story: S, home: H, pct: S + H ? Math.round(100 * S / (S + H)) : 50 };
};
R.presetOpts = presetOpts;
R.CHALLENGE_YEARS = CHALLENGE_YEARS;
