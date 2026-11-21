
// ---- people ----
const ADULT = 14, ELDER = 60;
const isAdult = p => p.age >= ADULT;
const HELPER = 10;                     // children from 10 can lend a hand at half pace
const canWork = p => p.age >= HELPER;
const tr = (p, t) => p.traits.includes(t);
const OPP = { hardworking: "lazy", lazy: "hardworking", careful: "clumsy", clumsy: "careful", hardy: "sickly", sickly: "hardy", cheerful: "gloomy",
  gloomy: "cheerful", brave: "timid", timid: "brave", bigeater: "lighteater", lighteater: "bigeater" };
const SKILL_TRAIT = { farm: "greenfingered", forage: "keeneyed", labour: "strong", build: "strong", craft: "deft", heal: "gentle" };
const SKILLS = ["farm", "forage", "labour", "build", "craft", "heal"];
const person = (s, id) => s.people.find(p => p.id === id);

// faces fit the age: young (under 30), middle (30-49), old (50+); nobody shares a face if it can be helped
const ageBand = age => age < 30 ? "y" : age < 50 ? "m" : "o";
function portraitFor(c, s, p) {
  const P = c.game.portraits, list = isAdult(p) ? P[p.sex] : P[p.sex === "f" ? "girl" : "boy"];
  const used = new Set(s.people.filter(q => q !== p).map(q => q.face));
  const free = list.filter(f => !used.has(f));
  const BA = c.game.portraitAge || {};
  if (isAdult(p) && Object.keys(BA).length) {
    const want = ageBand(p.age), near = want === "m" ? ["y", "o"] : ["m"];
    for (const pool of [free.filter(f => BA[f] === want), free.filter(f => near.includes(BA[f])), list.filter(f => BA[f] === want)]) if (pool.length) return pick(s, pool);
  }
  return pick(s, free.length ? free : list);
}
// a grown-up whose face no longer fits their age (or an old save) gets a fitting one
function refitFace(c, s, p) {
  const BA = c.game.portraitAge || {};
  if (!isAdult(p) || !Object.keys(BA).length || BA[p.face] === ageBand(p.age)) return;
  const used = new Set(s.people.filter(q => q !== p).map(q => q.face)), want = ageBand(p.age);
  const freeFit = c.game.portraits[p.sex].some(f => BA[f] === want && !used.has(f)), farOff = (BA[p.face] === "y" && want === "o") || (BA[p.face] === "o" && want === "y");
  if (freeFit || farOff) p.face = portraitFor(c, s, p);
}
function rollTraits(c, s, n) {
  const out = [];
  for (let tries = 0; out.length < n && tries < 40; tries++) {
    const t = pick(s, c.game.traits).id;
    if (out.includes(t) || out.includes(OPP[t])) continue;
    out.push(t);
  }
  return out;
}
function makePerson(c, s, o) {
  const g = c.game, sex = o.sex || (chance(s, 0.5) ? "f" : "m");
  const used = new Set(s.people.map(p => p.name));
  const pool = g.names[sex].filter(n => !used.has(n));
  const p = { id: "p" + s.nextId++, name: pick(s, pool.length ? pool : g.names[sex]), fam: o.fam || pick(s, g.names.fam), sex, age: o.age,
    traits: rollTraits(c, s, [1, 2, 3][opt(c, s, "traits")]), sk: { farm: 0, forage: 0, labour: 0, build: 0, craft: 0, heal: 0 }, xp: {},
    calling: opt(c, s, "callings") ? pick(s, SKILLS) : null, job: "idle", mood: 6, sick: 0, hurt: 0, hunger: 0, grief: 0, cold: 0,
    spouse: null, parents: o.parents || [], friends: [], feuds: [], marks: 0, schooled: false, native: !!o.native, born: s.turn,
    misery: 0, lift: 0, liftUntil: -1, refuse: 0, moved: false, face: "" };
  if (isAdult(p)) {
    const n = p.age >= 30 ? 3 : 2;
    for (let i = 0; i < n; i++) p.sk[pick(s, SKILLS)] += 1;
    if (p.calling) p.sk[p.calling] = Math.min(5, p.sk[p.calling] + 1);
  }
  p.face = portraitFor(c, s, p);
  s.people.push(p);
  return p;
}
const fullName = p => p.name + " " + p.fam;
function skillLevel(p, skill) { return Math.min(6, (p.sk[skill] || 0) + (tr(p, SKILL_TRAIT[skill]) ? 1 : 0)); }

// how much one person gets done in a job using a skill (1 = an ordinary unskilled adult)
function workMult(c, s, p, skill) {
  if (!canWork(p) || p.sick || p.refuse) return 0;
  let m = 1 + 0.15 * skillLevel(p, skill);
  if (!isAdult(p)) m *= 0.5;
  if (tr(p, "hardworking")) m *= 1.2;
  if (tr(p, "lazy")) m *= 0.8;
  if (tr(p, "careful") && skill === "craft") m *= 1.1;
  if (p.hurt) m *= 0.5;
  if (p.age >= ELDER) m *= 0.6;
  if (p.mood <= 2) m *= 0.75; else if (p.mood >= 8) m *= 1.1;
  if (p.marks) m *= Math.max(0.5, 1 - 0.1 * p.marks);
  if (opt(c, s, "schooling") === 1 && p.native && !p.schooled) m *= 0.75;
  if (s.mods.halfwork) m *= 0.5;
  return m;
}
function eats(p) { if (!isAdult(p)) return 1; return Math.max(1, 2 + (tr(p, "bigeater") ? 1 : 0) - (tr(p, "lighteater") ? 1 : 0)); }
function gainXp(c, s, p, skill) {
  if (!skill || !isAdult(p)) return;
  const add1 = (p.calling === skill ? 2 : 1) * (tr(p, "quick") ? 2 : 1);
  p.xp[skill] = (p.xp[skill] || 0) + add1;
  const need = 4 * ((p.sk[skill] || 0) + 1);
  if (p.sk[skill] < 5 && p.xp[skill] >= need) { p.xp[skill] -= need; p.sk[skill]++; log(s, `${p.name} got better at ${c.game.skills.find(k => k.id === skill).name.toLowerCase()}.`, "skill"); }
}
function lift(s, p, v, seasons) { p.lift = v; p.liftUntil = s.turn + seasons; }
function related(a, b) {
  return a.parents.includes(b.id) || b.parents.includes(a.id) || (a.parents.length && a.parents.some(x => b.parents.includes(x)));
}
function befriend(s, a, b) { if (a === b || a.friends.includes(b.id)) return; a.feuds = a.feuds.filter(x => x !== b.id); b.feuds = b.feuds.filter(x => x !== a.id); a.friends = a.friends.concat(b.id).slice(-3); b.friends = b.friends.concat(a.id).slice(-3); }
function feud(s, a, b) { if (a === b || a.feuds.includes(b.id)) return; a.friends = a.friends.filter(x => x !== b.id); b.friends = b.friends.filter(x => x !== a.id); a.feuds = a.feuds.concat(b.id).slice(-2); b.feuds = b.feuds.concat(a.id).slice(-2); }

// someone dies or leaves: grief for family and friends, jobs and homes freed
function removePerson(c, s, p, how) {
  s.people = s.people.filter(q => q !== p);
  const griefT = s.blds.some(b => b.t === "stones" && b.bp <= 0) ? 2 : 4;
  for (const q of s.people) {
    if (how === "died" && (q.spouse === p.id || q.parents.includes(p.id) || p.parents.includes(q.id) || q.friends.includes(p.id))) q.grief = Math.max(q.grief, tr(q, "warm") ? Math.ceil(griefT / 2) : griefT);
    if (q.spouse === p.id) q.spouse = null;
    q.friends = q.friends.filter(x => x !== p.id); q.feuds = q.feuds.filter(x => x !== p.id);
  }
  if (how === "died") { s.stats.deaths++; s.report.deaths.push(p.name); fx(s, { k: "death", who: p.name }); }
  else s.report.left.push(p.name);
}
function kill(c, s, p, why) {
  if (!s.people.includes(p)) return;
  chron(s, `${fullName(p)} died${why ? " " + why : ""}, aged ${Math.floor(p.age)}.`, "death");
  removePerson(c, s, p, "died");
}
function canDie(c, s, p, cause) {         // the "can children die" option
  if (isAdult(p)) return true;
  const o = opt(c, s, "childdeath");
  return o === 2 || (o === 1 && cause === "sickness");
}
