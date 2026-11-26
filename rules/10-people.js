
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

// faces fit the age: young (under 30), middle (30-49), old (50+); children small (under 8) or big (8-13);
// nobody shares a face if it can be helped. A family shares one look (portraitLook: face -> look A-J, painted as
// one family at every age): a child takes the look of the parent whose name it carries, anyone else the look their
// surname already has here; a new family gets a look nobody else has. When a look has no free face of the right
// age, a grown-up takes the next age in the look, then (and a child at once) a face outside the looks, then anything free.
const ageBand = age => age < 30 ? "y" : age < 50 ? "m" : "o";
const kidBand = age => age < 8 ? "s" : "b";
const lookOf = (c, f) => (c.game.portraitLook || {})[f] || "";
function familyLook(c, s, p) {
  const L = c.game.portraitLook || {}; if (!Object.keys(L).length) return "";
  const ps = (p.parents || []).map(id => person(s, id)).filter(Boolean);
  for (const q of ps.filter(q => q.fam === p.fam).concat(ps)) if (lookOf(c, q.face)) return lookOf(c, q.face);
  const n = {};
  for (const q of s.people) if (q !== p && q.fam === p.fam && lookOf(c, q.face)) n[lookOf(c, q.face)] = (n[lookOf(c, q.face)] || 0) + 1;
  const best = Object.keys(n).sort((x, y) => n[y] - n[x] || (x < y ? -1 : 1))[0];
  if (best) return best;
  const taken = new Set(s.people.filter(q => q !== p).map(q => lookOf(c, q.face)).filter(Boolean));
  const open = [...new Set(Object.values(L))].sort().filter(l => !taken.has(l));
  return open.length ? pick(s, open) : "";
}
function portraitFor(c, s, p) {
  const P = c.game.portraits, adult = isAdult(p), list = adult ? P[p.sex] : P[p.sex === "f" ? "girl" : "boy"];
  const used = new Set(s.people.filter(q => q !== p).map(q => q.face));
  const free = list.filter(f => !used.has(f));
  const BA = c.game.portraitAge || {}, BK = c.game.portraitKid || {};
  const band = f => adult ? BA[f] : BK[f];
  const want = adult ? ageBand(p.age) : kidBand(p.age), near = adult ? (want === "m" ? ["y", "o"] : ["m"]) : [];
  const fits = f => !band(f) || band(f) === want;                       // a face with no age band fits anyone
  const look = familyLook(c, s, p);
  const taken = new Set(s.people.filter(q => q !== p).map(q => lookOf(c, q.face)).filter(Boolean));
  const inLook = free.filter(f => look && lookOf(c, f) === look), noLook = free.filter(f => !lookOf(c, f));
  const pools = adult    // a grown-up may take the next age in the family look; a child's face always fits its age
    ? [inLook.filter(f => band(f) === want), inLook.filter(f => near.includes(band(f))), noLook.filter(fits)]
    : [inLook.filter(f => band(f) === want), noLook.filter(fits)];
  pools.push(free.filter(f => !taken.has(lookOf(c, f)) && band(f) === want));
  if (adult && Object.keys(BA).length) pools.push(free.filter(f => BA[f] === want), free.filter(f => near.includes(BA[f])), list.filter(f => BA[f] === want));
  if (!adult && Object.keys(BK).length) pools.push(free.filter(fits));
  for (const pool of pools) if (pool.length) return pick(s, pool);
  return pick(s, free.length ? free : list);
}
// someone whose face no longer fits their age (a child growing, or an old save) gets a fitting one when there is one
function refitFace(c, s, p) {
  const adult = isAdult(p), B = adult ? c.game.portraitAge || {} : c.game.portraitKid || {};
  if (!Object.keys(B).length || !B[p.face]) { if (adult && Object.keys(B).length) p.face = portraitFor(c, s, p); return; }
  const want = adult ? ageBand(p.age) : kidBand(p.age);
  if (B[p.face] === want) return;
  const used = new Set(s.people.filter(q => q !== p).map(q => q.face));
  const pool = c.game.portraits[adult ? p.sex : p.sex === "f" ? "girl" : "boy"];
  const freeFit = pool.some(f => B[f] === want && !used.has(f)), farOff = (B[p.face] === "y" && want === "o") || (B[p.face] === "o" && want === "y");
  if (!freeFit && !farOff) return;
  const f = portraitFor(c, s, p);
  if (B[f] === want || farOff) p.face = f;      // only ever a better fit: no flipping between two wrong ones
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
// friendships and falling-outs remember why and when (shown on the person's page)
function relNote(s, a, b, why) { a.rel = a.rel || {}; b.rel = b.rel || {}; const n = { why: why || "", t: s.turn }; a.rel[b.id] = n; b.rel[a.id] = n; }
function befriend(s, a, b, why) { if (a === b || a.friends.includes(b.id)) return; a.feuds = a.feuds.filter(x => x !== b.id); b.feuds = b.feuds.filter(x => x !== a.id); a.friends = a.friends.concat(b.id).slice(-3); b.friends = b.friends.concat(a.id).slice(-3); relNote(s, a, b, why); }
function feud(s, a, b, why) { if (a === b || a.feuds.includes(b.id)) return; a.friends = a.friends.filter(x => x !== b.id); b.friends = b.friends.filter(x => x !== a.id); a.feuds = a.feuds.concat(b.id).slice(-2); b.feuds = b.feuds.concat(a.id).slice(-2); relNote(s, a, b, why); }
function makeUp(s, a, b, why) { a.feuds = a.feuds.filter(x => x !== b.id); b.feuds = b.feuds.filter(x => x !== a.id); relNote(s, a, b, why); }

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
