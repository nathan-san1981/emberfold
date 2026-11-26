
// ---- founding, the season, goals ----
R.newGame = function (c, seed) {
  return { v: 1, rng: (seed | 0) || 1, n: 0, turn: 0, step: "setup", seats: { A: { joined: false } }, config: { opts: {}, diff: "standard", preset: "balanced", name: "Emberfold", mode: "endless" },
    people: [], blds: [], goods: {}, cleared: {}, seeds: {}, depl: { forest: 1, game: 1 }, nextId: 1, nextB: 1, chapter: 0, chapterAt: [], miles: [],
    mods: {}, card: null, cards: [], seen: [], report: null, trader: null, festUntil: -1, festYear: 0, log: [], chron: [], fx: [], over: null,
    stats: { deaths: 0, births: 0, weddings: 0, grown: 0, repelled: 0, festivals: 0, planks: 0, crafted: {}, built: {}, firstOf: {}, healthy: 0, reliefs: 0 } };
};
function presetOpts(c, id) { const p = c.game.presets[id] || c.game.presets.balanced; return Object.assign({}, p.set); }
function found(c, s, a) {
  const g = c.game;
  const opts = presetOpts(c, a.preset);
  for (const [k, v] of Object.entries(a.opts || {})) {
    const o = ix(c).opt[k]; if (!o) throw rule("That rule option is not understood.");
    if (!(v >= 0 && v < o.choices.length && v === Math.floor(v))) throw rule(`Pick a choice for ${o.name}.`);
    opts[k] = v;
  }
  s.config.opts = opts;
  s.config.preset = c.game.presets[a.preset] ? a.preset : "custom";
  s.config.diff = g.difficulty[a.diff] ? a.diff : "standard";
  s.config.mode = a.mode === "challenge" || a.mode === "short" ? a.mode : "endless";
  s.config.pace = a.pace === 2 ? 2 : 1;   // cards played each season
  if (s.config.mode === "challenge") s.config.years = (c.game.difficulty[s.config.diff] || {}).years || CHALLENGE_YEARS;   // Gentle gives two more years
  if (s.config.mode === "short") { s.config.years = SHORT_YEARS; s.config.chapters = SHORT_CHAPTERS; }   // a short story: 3 chapters, 6 years, an ending
  s.config.name = String(a.name || "Emberfold").replace(/[<>]/g, "").trim().slice(0, 30) || "Emberfold";
  const d = g.difficulty[s.config.diff];
  // the people who came over the pass
  const st = opt(c, s, "start");
  const couples = st === 0 ? 2 : st === 1 ? 3 : 5, kids = st === 0 ? 0 : st === 1 ? 2 : 5;
  const cps = [];
  for (let i = 0; i < couples; i++) {
    const fam = pick(s, g.names.fam.filter(f => !s.people.some(p => p.fam === f)));
    const age = 20 + Math.floor(rnd(s) * 18);
    const a1 = makePerson(c, s, { sex: "f", age: age + Math.floor(rnd(s) * 5) - 2, fam }), b1 = makePerson(c, s, { sex: "m", age: age + Math.floor(rnd(s) * 5) - 2, fam });
    if (st === 0 && i === 1) { b1.fam = pick(s, g.names.fam); a1.fam = b1.fam === a1.fam ? a1.fam : pick(s, g.names.fam); a1.face = portraitFor(c, s, a1); b1.face = portraitFor(c, s, b1); }   // two strangers: their own looks
    else { a1.spouse = b1.id; b1.spouse = a1.id; cps.push([a1, b1]); }
  }
  for (let i = 0; i < kids; i++) { const [m, f] = cps[i % cps.length]; makePerson(c, s, { age: 4 + Math.floor(rnd(s) * 9), fam: m.fam, parents: [m.id, f.id] }); }
  foundCast(c, s, cps);
  // the cart
  const mult = [1.5, 1, 0.6][opt(c, s, "cart")] * d.cart * (st === 2 ? 1.6 : st === 0 ? 0.6 : 1);
  for (const [k, n] of Object.entries(g.start.cart)) add(s, k, Math.round(n * mult));
  // a few shelters and a first field
  for (let i = 0; i < g.start.shelters + (st === 2 ? 2 : 0); i++) s.blds.push({ k: "b" + s.nextB++, t: "shelter", area: "green", plot: i, bp: 0, age: 0 });
  for (let i = 0; i < g.start.fields; i++) s.blds.push({ k: "b" + s.nextB++, t: "field", area: "meadow", plot: i, bp: 0, age: 0, crop: "grain", q: 0, carry: 0 });
  assignHomes(c, s);
  for (const p of s.people) lift(s, p, 1, 2);
  chron(s, `${s.people.filter(isAdult).length} settlers and ${s.people.filter(p => !isAdult(p)).length} children came over the pass and founded ${s.config.name}.`, "found");
  s.step = "plan";
  dealHand(c, s);
  s.card = null; s.seen = [{ id: "founding", text: "The founders crest the pass and see the valley for the first time.", out: "" }];
}

const CHALLENGE_YEARS = 12, SHORT_YEARS = 6, SHORT_CHAPTERS = 3;
// how many chapters this village plays to an ending (a short story stops after three)
const chapterGoal = (c, s) => s.config.mode === "short" ? (s.config.chapters || SHORT_CHAPTERS) : c.game.chapters.length;
// the village score: people, chapters, milestones, and (in a challenge) every season to spare when the last chapter is done
function scoreOf(c, s) {
  const parts = [["People", s.people.length, 10], ["Chapters done", s.chapter, 150], ["Milestones", s.miles.length, 50]];
  if (s.result && s.result.won && s.config.mode === "challenge") parts.push(["Seasons to spare", Math.max(0, s.config.years * 4 - s.result.turn), 20]);
  return { parts, total: parts.reduce((t, x) => t + x[1] * x[2], 0) };
}
// finishing a chapter brings a reward: newcomers over the pass and a cart of goods
function chapterGift(c, s, ch, rep) {
  const g = ch.gift; if (!g) return;
  const who = [];
  for (const f of g.families || []) {
    const freeFam = c.game.names.fam.filter(x => !s.people.some(p => p.fam === x)), fam = pick(s, freeFam.length ? freeFam : c.game.names.fam);
    const age = 20 + Math.floor(rnd(s) * 12);
    const a = makePerson(c, s, { sex: "f", age, fam }), b = makePerson(c, s, { sex: "m", age: age + Math.floor(rnd(s) * 4), fam });
    a.spouse = b.id; b.spouse = a.id; who.push(a, b);
    for (let i = 0; i < (f.kids || 0); i++) who.push(makePerson(c, s, { age: 3 + Math.floor(rnd(s) * 9), fam, parents: [a.id, b.id] }));
  }
  for (const [k, n] of Object.entries(g.goods || {})) add(s, k, n);
  for (const p of who) lift(s, p, 2, 2);
  const goods = Object.entries(g.goods || {}).map(([k, n]) => `${n} ${ix(c).good[k].name.toLowerCase()}`).join(", ");
  const line = `${ch.reward}${who.length ? ` ${who.map(p => p.name).join(", ")} ${who.length > 1 ? "join" : "joins"} the village.` : ""}${goods ? ` They bring ${goods}.` : ""}`;
  chron(s, line, "gift"); if (rep) rep.lines.push(line);
}

function resolveSeason(c, s) {
  const rep = s.report = { turn: s.turn, made: {}, used: {}, lines: [], stories: [], deaths: [], births: [], left: [], built: [], idleShops: [] };
  doWork(c, s, rep);
  upkeep(c, s, rep);
  health(c, s, rep);
  ageing(c, s, rep);
  families(c, s, rep);
  bonds(c, s, rep);
  stories(c, s, rep);
  assignHomes(c, s);
  moods(c, s, rep);
  breaks(c, s, rep);
  skills(c, s);
  if (s.trader && s.trader.until <= s.turn + 1) s.trader = null;
  const okSeason = s.people.every(p => !p.sick && !p.hurt);
  s.stats.healthy = okSeason ? s.stats.healthy + 1 : 0;
  if (season(s) === 3) s.stats.warmWinter = s.people.length >= 50 && rep.cold === 0 && rep.hungry === 0;
  s.turn++;
  s.mods = {};
  goals(c, s);
  darkTurn(c, s);
  if (s.config.auto !== false) { checkStreak(c, s); checkRequest(c, s); }
  if (!adultsOf(s).length) {
    if (opt(c, s, "losing") === 1) {
      s.stats.reliefs++;
      const fam = pick(s, c.game.names.fam);
      for (let i = 0; i < 3; i++) makePerson(c, s, { age: 22 + Math.floor(rnd(s) * 15), fam: i < 2 ? fam : undefined });
      add(s, "grain", 30); add(s, "firewood", 20); add(s, "coats", 3); add(s, "tools", 3);
      chron(s, "A relief party came over the pass to keep the village alive.", "relief");
      rep.lines.push("A relief party has come over the pass.");
    } else {
      s.over = { won: false, reason: `The last of the settlers are gone. ${s.config.name} lasted ${year(s) - 1} years and ${s.turn % 4} seasons.` };
      chron(s, s.over.reason, "lost"); fx(s, { k: "lost" }); s.step = "over"; s.card = null;
      return;
    }
  }
  // a village that loses too many of its people breaks up: below a share of its biggest size for two seasons running
  s.peak = Math.max(s.peak || 0, s.people.length);
  const bu = dget(c, s, "breakup", 0);
  if (bu && opt(c, s, "losing") !== 1 && s.peak >= 12) {
    const floor = Math.ceil(s.peak * bu), n = s.people.length;
    if (n < floor) {
      s.crumble = (s.crumble || 0) + 1;
      if (s.crumble >= 3) {
        s.over = { won: false, broke: true, reason: `${s.config.name} fell apart. With only ${n} of its ${s.peak} people left, the last families loaded their carts and went back over the pass. It lasted ${lasted(s)}.` };
        chron(s, s.over.reason, "lost"); fx(s, { k: "lost" }); s.step = "over"; s.card = null;
        return;
      }
      rep.lines.push(`⚠️ ${s.config.name} is falling apart: ${n} people left of ${s.peak} at its biggest. ${s.crumble === 1 ? `Get back to ${floor} within two seasons` : `This is the last season to get back to ${floor}`}, or the families will give up and leave.`);
    } else s.crumble = 0;
  }
  if ((s.config.mode === "challenge" || s.config.mode === "short") && !s.result && s.turn >= s.config.years * 4) {
    s.result = { won: false, turn: s.turn }; s.result.score = scoreOf(c, s).total;
    chron(s, s.config.mode === "short" ? `${s.config.years} years have passed: ${s.chapter} of ${chapterGoal(c, s)} chapters done.` : `The ${s.config.years} years of the challenge are over: ${s.chapter} of 5 chapters done. Score ${s.result.score}.`, "timeup");
    fx(s, { k: "timeup" });
  }
  if (season(s) === 0) chron(s, `Year ${year(s)} began with ${s.people.length} people.`, "year");
  startEvents(c, s);
}

function lasted(s) { const y = year(s) - 1, q = s.turn % 4, pl = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`; return y && q ? `${pl(y, "year")} and ${pl(q, "season")}` : y ? pl(y, "year") : pl(q, "season"); }
function goals(c, s) {
  const pop = s.people.length;
  const ch = c.game.chapters[s.chapter];
  if (ch && chapterDone(c, s, s.chapter)) {
    s.chapter++; s.chapterAt.push(s.turn);
    chron(s, `Chapter done: ${ch.name}.`, "chapter"); fx(s, { k: "chapter", id: ch.id });
    s.report.lines.push(`Chapter done: ${ch.name}!${opt(c, s, "chapters") === 0 && s.chapter < c.game.chapters.length ? " New buildings are open." : ""}`);
    if (s.chapter < c.game.chapters.length) chapterGift(c, s, ch, s.report);
    s.report.chapter = { i: s.chapter - 1, id: ch.id, story: chapterStory(c, s, ch) };
    if (s.config.mode === "short" && s.chapter >= chapterGoal(c, s) && !s.result) {
      s.result = { won: true, turn: s.turn, short: true }; s.result.score = scoreOf(c, s).total;
      chron(s, `${s.config.name} came through its first ${chapterGoal(c, s)} chapters in ${lasted(s)}.`, "won"); fx(s, { k: "won" });
    }
    if (s.chapter >= c.game.chapters.length && s.config.mode === "challenge" && !s.result) {
      s.result = { won: true, turn: s.turn }; const md = medalOf(c, s); if (md) s.result.medal = md.id;
      s.result.score = scoreOf(c, s).total;
      chron(s, `${s.config.name} finished all five chapters in ${year(s) - 1} years and ${season(s)} seasons. Score ${s.result.score}.`, "won");
      fx(s, { k: "won" });
    }
  }
  const M = [["p50", pop >= 50], ["p75", pop >= 75], ["p100", pop >= 100], ["y10", year(s) > 10], ["y25", year(s) > 25], ["y50", year(s) > 50], ["y100", year(s) > 100],
    ["elder", s.people.some(p => p.native && p.age >= ELDER)],
    ["gens", s.people.some(p => p.parents.some(id => { const q = person(s, id); return q && q.parents.some(j => person(s, j)); }))],
    ["allshops", c.cards.buildings.filter(b => b.kind === "shop").every(b => s.blds.some(x => x.t === b.id && isDone(x) && workersAt(s, x.k).length))],
    ["healthy", s.stats.healthy >= 4 && pop >= 10], ["warm", !!s.stats.warmWinter]];
  for (const [id, ok] of M) if (ok && !s.miles.includes(id)) {
    s.miles.push(id); const m = c.game.milestones.find(x => x.id === id);
    chron(s, `Milestone: ${m.name}.`, "milestone"); fx(s, { k: "milestone", id }); s.report.lines.push(`Milestone: ${m.name}!`);
  }
}
const houses = s => s.blds.filter(b => (b.t === "house" || b.t === "stonehouse") && isDone(b)).length;
// "made here": made at least once since this chapter began
const madeSince = (s, g) => s.stats.crafted[g] != null && s.stats.crafted[g] >= (s.chapterAt.length ? s.chapterAt[s.chapterAt.length - 1] - 1 : 0);
function chapterDone(c, s, i) {
  const pop = s.people.length, made = g => madeSince(s, g);
  switch (i) {
    case 0: return s.turn >= 4 && pop >= 6;
    case 1: return pop >= 12 && bedsTotal(c, s) >= pop && houses(s) >= 3 && hasBuilt(s, "storehouse") && s.stats.planks >= 10;
    case 2: return made("tools") && made("coats") && made("medicine");
    case 3: return pop >= 25 && hasBuilt(s, "hall") && hasBuilt(s, "school") && s.stats.festivals > 0;
    case 4: return pop >= 35 && hasBuilt(s, "keep") && (s.stats.repelled > 0 || opt(c, s, "raiders") === 0);
  }
  return false;
}
// what each chapter goal looks like right now, for the screens
function chapterProgress(c, s) {
  const i = s.chapter, pop = s.people.length, made = g => madeSince(s, g);
  switch (i) {
    case 0: return [[`Reach the spring of year 2`, s.turn >= 4], [`Keep at least 6 people alive (${pop})`, pop >= 6]];
    case 1: return [[`12 people (${pop})`, pop >= 12], [`Everyone has a bed (${bedsTotal(c, s)} beds)`, bedsTotal(c, s) >= pop], [`3 houses (${houses(s)})`, houses(s) >= 3], ["A storehouse", hasBuilt(s, "storehouse")], [`10 planks made (${Math.floor(s.stats.planks)})`, s.stats.planks >= 10]];
    case 2: return [["Make tools (smithy)", made("tools")], ["Make coats (weaver)", made("coats")], ["Make medicine (apothecary)", made("medicine")]];
    case 3: return [[`25 people (${pop})`, pop >= 25], ["A meeting hall", hasBuilt(s, "hall")], ["A schoolhouse", hasBuilt(s, "school")], ["Hold a harvest festival", s.stats.festivals > 0]];
    case 4: return [[`35 people (${pop})`, pop >= 35], ["The stone keep", hasBuilt(s, "keep")], [opt(c, s, "raiders") === 0 ? "Drive off a raid (no raiders in this village)" : "Drive off a raid", s.stats.repelled > 0 || opt(c, s, "raiders") === 0]];
  }
  return [];
}
