// Emberfold: the rules. One file for the server and the browser, built from rules/*.js by build.mjs (or sync.sh).
// A solo village game: one turn is one season. The player sends one "season" move carrying the whole plan (jobs, builds,
// recipes, trades); the season then plays out and an event card is drawn. Deterministic from the seed in the state.
(function (root) {
"use strict";
const R = {};
R.SEATS = ["A"];
R.MIN_SEATS = 1;
R.VERSION = 1;

function rule(msg) { const e = new Error(msg); e.rule = true; return e; }
const clone = o => JSON.parse(JSON.stringify(o));

// ---- dice ----
function rnd(s) {
  let t = (s.rng = (s.rng + 0x6D2B79F5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const chance = (s, p) => rnd(s) < p;
const pick = (s, arr) => arr[Math.floor(rnd(s) * arr.length)];
function shuffle(s, arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd(s) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function weighted(s, items) {            // items: [[value, weight]]
  const tot = items.reduce((t, x) => t + x[1], 0); if (tot <= 0) return null;
  let r = rnd(s) * tot; for (const [v, w] of items) { if ((r -= w) < 0) return v; } return items[items.length - 1][0];
}
const r2 = x => Math.round(x * 100) / 100;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---- content lookups ----
const IX = new WeakMap();
function ix(c) {
  let x = IX.get(c);
  if (!x) {
    const by = arr => Object.fromEntries((arr || []).map(o => [o.id, o]));
    x = { good: by(c.cards.goods), bld: by(c.cards.buildings), rec: by(c.cards.recipes), ev: by(c.cards.events), trait: by(c.game.traits),
      opt: by(c.game.options), area: by(c.map.areas), story: by(c.cards.stories) };
    x.recBy = {}; for (const r of c.cards.recipes) (x.recBy[r.shop] = x.recBy[r.shop] || []).push(r);
    IX.set(c, x);
  }
  return x;
}
function opt(c, s, id) { const v = s.config.opts[id]; return v == null ? ix(c).opt[id].def : v; }
const year = s => 1 + Math.floor(s.turn / 4);
const season = s => s.turn % 4;
function log(s, t, k) { s.log.push({ t, k: k || "", n: s.turn }); if (s.log.length > 160) s.log.splice(0, s.log.length - 160); }
function chron(s, t, k) { s.chron.push({ t, n: s.turn, k: k || "" }); if (s.chron.length > 300) s.chron.splice(0, s.chron.length - 300); }
function fx(s, e) { s.fx.push(e); }

// ---- goods ----
const has = (s, g) => s.goods[g] || 0;
function add(s, g, n) { const v = r2((s.goods[g] || 0) + n); if (v <= 0.004) delete s.goods[g]; else s.goods[g] = v; }
const canPay = (s, cost) => Object.entries(cost).every(([g, n]) => has(s, g) >= n - 1e-9);
function pay(s, cost) { for (const [g, n] of Object.entries(cost)) add(s, g, -n); }
const value = (c, g) => (ix(c).good[g] ? ix(c).good[g].value : 1);
const isFood = (c, g) => ix(c).good[g] && ix(c).good[g].kind === "food";
const foodStock = (c, s) => c.game.foods.reduce((t, g) => t + has(s, g), 0);
function takeFood(c, s, n) {           // fresh food first; returns how much was taken
  let left = n;
  for (const g of c.game.foods) { if (left <= 0) break; const t = Math.min(left, has(s, g)); if (t > 0) { add(s, g, -t); left -= t; } }
  return r2(n - left);
}
function loseShare(c, s, share, foodOnly) {        // lose a share of the stores; returns what was lost
  const lost = {};
  for (const g of Object.keys(s.goods)) { if (foodOnly && !isFood(c, g)) continue; const n = Math.floor(has(s, g) * share); if (n > 0) { add(s, g, -n); lost[g] = n; } }
  return lost;
}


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


// ---- buildings and land ----
const bdef = (c, b) => ix(c).bld[b.t];
const isDone = b => b.bp <= 0;
const builtOf = (s, t) => s.blds.filter(b => b.t === t && b.bp <= 0);
const hasBuilt = (s, t) => s.blds.some(b => b.t === t && b.bp <= 0);
const bld = (s, k) => s.blds.find(b => b.k === k);
function opensOk(c, s, d) { return opt(c, s, "chapters") === 1 || d.opens <= s.chapter; }
function areaOpen(c, s, aid) { const a = ix(c).area[aid]; return Math.min(c.map.maxPlots, (a.plots || []).length, a.base + (s.cleared[aid] || 0) * c.map.clear.adds); }
// where things are on the map (plot x/y are % of the map picture); the cart on the Green is the first store
function posOf(c, b) { const a = ix(c).area[b.area]; const pt = a && a.plots && a.plots[b.plot]; return pt ? { x: pt.x * (c.map.aspect || 1.6), y: pt.y } : null; }
function storePos(c) { const st = c.map.store || { x: 50, y: 50 }; return { x: st.x * (c.map.aspect || 1.6), y: st.y }; }
function dist(a, b) { return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 999; }
const NEAR = { home: [[12, 0.2], [24, 0.1]], store: [[18, 0.1]] };   // within this distance: this bonus
function bandOf(d, rows) { for (const [r, v] of rows) if (d <= r) return v; return 0; }
function homeBonus(c, s, p, b) { const h = p.home && bld(s, p.home); return h && b ? bandOf(dist(posOf(c, h), posOf(c, b)), NEAR.home) * dget(c, s, "near", 1) : 0; }
function storeBonus(c, s, b) {
  const kind = bdef(c, b).kind; if (!["gather", "shop", "farm"].includes(kind)) return 0;
  const pb = posOf(c, b); let d = dist(pb, storePos(c));
  for (const x of s.blds) if (isDone(x) && (bdef(c, x) || {}).storePoint) d = Math.min(d, dist(pb, posOf(c, x)));
  let area = 0; for (const x of s.blds) if (isDone(x)) { const ab = (bdef(c, x) || {}).areaBonus; if (ab && ab[b.area]) area = Math.max(area, ab[b.area]); }
  return (bandOf(d, NEAR.store) + area) * dget(c, s, "near", 1);
}
// village places that cheer people who live within a short walk
function nearMood(c, s, p) {
  const h = p.home && bld(s, p.home); if (!h) return 0; let m = 0;
  for (const b of s.blds) { const d = isDone(b) && bdef(c, b); if (d && d.nearMood && dist(posOf(c, h), posOf(c, b)) <= NEAR.home[1][0]) m = Math.max(m, d.nearMood); }
  return m;
}
function plotFree(s, aid, plot) { return !s.blds.some(b => b.area === aid && b.plot === plot); }
function freePlots(c, s, aid) { const out = []; for (let i = 0; i < areaOpen(c, s, aid); i++) if (plotFree(s, aid, i)) out.push(i); return out; }
function clearingIn(s, aid) { return s.blds.filter(b => b.t === "_clear" && b.area === aid).length; }
function bedsTotal(c, s) { return s.blds.filter(isDone).reduce((t, b) => t + (bdef(c, b) && bdef(c, b).beds || 0), 0); }
function workersAt(s, k) { return s.people.filter(p => p.job === k); }
function capacity(c, b) { const d = bdef(c, b); return d ? d.workers : 0; }
function defence(c, s) {
  let d = 0;
  for (const b of s.blds) if (isDone(b) && bdef(c, b) && bdef(c, b).def) d += bdef(c, b).def;
  for (const g of c.cards.goods) if (g.defEach) d += g.defEach * Math.min(Math.floor(has(s, g.id)), s.people.filter(isAdult).length);
  for (const p of s.people) {
    if (!isAdult(p) || p.sick) continue;
    d += 0.25;
    if (p.job === "guard" && !tr(p, "timid")) d += 1 + (tr(p, "brave") ? 2 : 0);
    else if (tr(p, "brave")) d += 0.5;
  }
  if (s.goods.tools) d += Math.min(3, s.goods.tools / 10);
  return r2(d);
}
function storeCap(c, s) { return 300 + 200 * builtOf(s, "storehouse").length + 80 * builtOf(s, "cellar").length
    + s.blds.filter(isDone).reduce((t, b) => t + ((bdef(c, b) || {}).store || 0), 0)
    + c.cards.goods.reduce((t, g) => t + (g.storeAdd ? g.storeAdd * Math.floor(has(s, g.id)) : 0), 0); }
function storeUsed(c, s) { return Object.entries(s.goods).reduce((t, [g, n]) => t + (g === "firewood" ? n / 3 : n), 0); }
function cropOk(c, s, crop) { return crop === "grain" || opt(c, s, "seeds") === 0 || s.seeds[crop]; }

// homes: families stay together; stone houses first, shelters last
function assignHomes(c, s) {
  const homes = s.blds.filter(b => isDone(b) && bdef(c, b).beds).sort((a, b) => bdef(c, b).beds - bdef(c, a).beds || (a.t === "shelter") - (b.t === "shelter"));
  const rank = h => { const d = bdef(c, h); return d.homeRank != null ? d.homeRank : 2; };
  homes.sort((a, b) => rank(a) - rank(b));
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
    const wp = g.map(p => bld(s, p.job)).filter(Boolean).map(b => posOf(c, b)).filter(Boolean);
    const aim = wp.length ? { x: wp.reduce((t, q) => t + q.x, 0) / wp.length, y: wp.reduce((t, q) => t + q.y, 0) / wp.length } : storePos(c);
    const near = x => dist(posOf(c, x.h), aim);
    while (rest.length) {
      const fit = free.filter(x => x.left >= rest.length).sort((a, b) => rank(a.h) - rank(b.h) || near(a) - near(b));
      const f = fit[0] || free.filter(x => x.left > 0).sort((a, b) => b.left - a.left)[0];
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
  // the player can move chosen unfinished buildings to the front of the builders' queue (in the order given)
  const first = [].concat(a.first || []).map(String);
  if (first.length > 30) throw rule("Too many buildings to put first.");
  if (first.length) { const pick = first.map(k => bld(s, k)).filter((b, i, arr) => b && b.bp > 0 && arr.indexOf(b) === i); s.blds = pick.concat(s.blds.filter(b => !pick.includes(b))); }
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
    // a job the player changes sticks from season to season (the helper leaves it alone); "Suggest jobs" picks stay flexible
    if (p.job !== job) { p.moved = true; p.job = job; p.pin = ![].concat(a.unpin || []).map(String).includes(String(pid)); }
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


// ---- health, families, moods (dice from here on) ----
function health(c, s, rep) {
  const sickDeath = [0.015, 0.045, 0.11][opt(c, s, "sickness")];
  // cold and hunger make people ill
  for (const p of s.people) {
    if (p.cold >= 0.5 && !p.sick && season(s) === 3) { let ch = 0.2 * p.cold; if (tr(p, "hardy")) ch /= 2; if (tr(p, "sickly")) ch *= 2; if (chance(s, ch)) { p.sick = 2; rep.lines.push(`${p.name} took ill from the cold.`); } }
    if (p.hunger >= 2 && !p.sick && chance(s, 0.3)) p.sick = 2;
  }
  // healers tend who they can: the worst first
  let slots = 0;
  for (const p of s.people) {
    if (!isAdult(p) || p.sick || p.refuse) continue;
    if (p.job === "heal") slots += 3 * (1 + 0.1 * skillLevel(p, "heal"));
    const b = bld(s, p.job); if (b && b.t === "healer" && isDone(b)) slots += 6 * (1 + 0.1 * skillLevel(p, "heal"));
  }
  slots = Math.floor(slots);
  const patients = s.people.filter(p => p.sick || p.hurt).sort((a, b) => (b.sick * 2 + b.hurt) - (a.sick * 2 + a.hurt));
  rep.tended = 0; rep.untended = 0;
  for (const p of patients) {
    const tended = slots > 0; if (tended) { slots--; rep.tended++; } else rep.untended++;
    if (p.sick) {
      if (tended && has(s, "medicine") >= 1) { add(s, "medicine", -1); used(rep, "medicine", 1); p.sick = 0; continue; }
      const risk = tended ? sickDeath / 2 : sickDeath;
      if (canDie(c, s, p, "sickness") && chance(s, risk * (tr(p, "sickly") ? 1.5 : 1))) { kill(c, s, p, "of sickness"); continue; }
      p.sick = Math.max(0, p.sick - (tended ? 2 : 1));
    }
    if (p.hurt) {
      if (tended && has(s, "poultice") >= 1) { add(s, "poultice", -1); used(rep, "poultice", 1); p.hurt = 0; }
      else p.hurt = Math.max(0, p.hurt - 1);
      if (!p.hurt && p.badHurt) { p.badHurt = 0; if (opt(c, s, "marks") === 1 && chance(s, 0.5)) { p.marks++; rep.lines.push(`${p.name}'s injury left a lasting mark.`); } }
    }
  }
  for (const p of s.people.slice()) {
    if (p.hunger >= 3 && canDie(c, s, p, "hunger") && chance(s, 0.15)) kill(c, s, p, "of hunger");
  }
}
function hurt(c, s, p, bad) { p.hurt = Math.max(p.hurt, bad ? 3 : 2); if (bad) p.badHurt = 1; fx(s, { k: "hurt", who: p.name }); }

function ageing(c, s, rep) {
  const yrs = [1, 2, 4][opt(c, s, "ageing")] / 4;
  const school = s.blds.some(b => b.t === "school" && isDone(b) && workersAt(s, b.k).some(p => isAdult(p) && !p.sick));
  for (const p of s.people.slice()) {
    const was = isAdult(p);
    p.age = r2(p.age + yrs);
    refitFace(c, s, p);
    if (!isAdult(p) && p.age >= 6 && school) p.schooled = true;
    if (!was && isAdult(p)) {
      const n = (p.schooled ? 2 + (has(s, "books") >= 1 ? 1 : 0) : 0) + 1;
      for (let i = 0; i < n; i++) { const k = i === 0 && p.calling ? p.calling : pick(s, SKILLS); p.sk[k] = Math.min(5, p.sk[k] + 1); }
      p.face = portraitFor(c, s, p);
      chron(s, `${fullName(p)} has grown up.`, "grown");
      rep.lines.push(`${p.name} is grown up now and can work.`);
      s.stats.grown++;
    }
    if (p.age >= ELDER) {
      const risk = 0.004 + Math.pow((p.age - ELDER) / 40, 2) * 0.25;
      if (chance(s, risk)) { kill(c, s, p, "peacefully, of old age"); continue; }
    }
  }
}

function families(c, s, rep) {
  const adults = s.people.filter(p => isAdult(p) && p.age >= 18);
  // weddings
  for (const p of shuffle(s, adults)) {
    if (p.spouse || p.age > 55) continue;
    let ch = 0.03 * (tr(p, "warm") ? 2 : 1);
    if (!chance(s, ch * 2)) continue;
    const cands = adults.filter(q => q !== p && !q.spouse && q.age <= 55 && Math.abs(q.age - p.age) <= 12 && q.sex !== p.sex && !related(p, q) && !p.feuds.includes(q.id));
    if (!cands.length) continue;
    const q = cands.find(x => p.friends.includes(x.id)) || pick(s, cands);
    marry(c, s, p, q, rep);
  }
  // births
  const bedsFree = bedsTotal(c, s) - s.people.length;
  const bch = [0.06, 0.11, 0.18][opt(c, s, "births")];
  for (const f of s.people.filter(p => p.sex === "f" && p.spouse && p.age >= 18 && p.age <= 42)) {
    const m = person(s, f.spouse); if (!m) continue;
    if (opt(c, s, "housing") === 1) { const h = f.home && bld(s, f.home); if (!h || h.t === "shelter" || bedsFree < 1) continue; }
    else if (bedsFree < 0) continue;
    if (f.hunger || f.sick) continue;
    if (s.people.filter(p => !isAdult(p) && p.parents.includes(f.id) && p.age < 2).length) continue;
    if (!(f.babyDue && s.turn >= f.babyDue) && !chance(s, bch)) continue;
    f.babyDue = 0;
    const baby = makePerson(c, s, { age: 0, fam: chance(s, 0.5) ? m.fam : f.fam, parents: [f.id, m.id], native: true });
    rep.births.push(baby.name); s.stats.births++;
    chron(s, `${baby.name} ${baby.fam} was born to ${f.name} and ${m.name}.`, "birth");
    fx(s, { k: "birth", who: baby.name });
  }
}
function marry(c, s, p, q, rep) {
  p.spouse = q.id; q.spouse = p.id; befriend(s, p, q);
  lift(s, p, 2, 4); lift(s, q, 2, 4);
  chron(s, `${fullName(p)} and ${fullName(q)} were married.`, "wedding");
  if (rep) rep.lines.push(`${p.name} and ${q.name} were married.`);
  fx(s, { k: "wedding" }); s.stats.weddings++;
}

// fill {a} {b} {kid} {elder} {v} in story text with real villagers (given ones first, others picked at random)
function fillNames(c, s, t, who) {
  who = who || {}; const adults = s.people.filter(isAdult), kids = s.people.filter(p => !isAdult(p)), elders = adults.filter(p => p.age >= 50);
  const a = who.a || (adults.length ? pick(s, adults) : null), b = who.b || (adults.length > 1 ? pick(s, adults.filter(p => p !== a)) : null);
  const kid = who.kid || (kids.length ? pick(s, kids) : null), elder = who.elder || (elders.length ? pick(s, elders) : (adults.slice().sort((x, y) => y.age - x.age)[0] || null));
  return String(t || "").replace(/\{a\}/g, a ? a.name : "someone").replace(/\{b\}/g, b ? b.name : "a neighbour").replace(/\{kid\}/g, kid ? kid.name : "a child")
    .replace(/\{elder\}/g, elder ? elder.name : "the oldest settler").replace(/\{v\}/g, s.config.name);
}
function bonds(c, s, rep) {
  if (!opt(c, s, "bonds")) return;
  const adults = s.people.filter(isAdult);
  for (const p of adults) {
    if (!chance(s, 0.12)) continue;
    const near = adults.filter(q => q !== p && (q.home === p.home || q.job === p.job));
    if (!near.length) continue;
    const q = pick(s, near);
    const sour = (tr(p, "gloomy") || tr(p, "stubborn") ? 0.5 : 0.3) - (tr(p, "cheerful") ? 0.15 : 0);
    const wb = q.job === p.job && bld(s, p.job), where = wb ? `at the ${bdef(c, wb).name.toLowerCase()}` : q.home === p.home ? "under the same roof" : "at work";
    const FALL = [`argued over who works harder ${where}`, `a borrowed tool never came back`, `harsh words ${where}`, `a quarrel over the last of the bread`, `an old joke that went too far`, `who gets the warm spot by the fire`];
    const LIKE = [`working side by side ${where}`, `sharing the load ${where}`, `long talks ${where}`, `a kindness when it was needed`, `laughing at the same jokes ${where}`];
    if (chance(s, sour)) { if (!p.feuds.includes(q.id)) { feud(s, p, q, pick(s, FALL)); log(s, `${p.name} and ${q.name} have fallen out.`, "feud"); } }
    else if (!p.friends.includes(q.id)) { befriend(s, p, q, pick(s, LIKE)); log(s, `${p.name} and ${q.name} have become friends.`, "friend"); }
  }
  // kept apart (different home and work), people on bad terms often make up
  for (const p of adults) for (const id of p.feuds.slice()) {
    const q = person(s, id); if (!q || p.id > q.id) continue;
    const apart = p.home !== q.home && p.job !== q.job;
    if (apart && chance(s, tr(p, "stubborn") || tr(q, "stubborn") ? 0.1 : 0.22)) { makeUp(s, p, q, "made up after some time apart"); log(s, `${p.name} and ${q.name} have made up.`, "friend"); if (rep && rep.lines) rep.lines.push(`🤝 ${p.name} and ${q.name} made up after some time apart.`); }
  }
}

function stories(c, s, rep) {
  const n = opt(c, s, "stories"); if (!n || s.people.length < 10) return;
  const adults = s.people.filter(isAdult);
  for (let i = 0; i < n; i++) {
    const st = pick(s, c.cards.stories);
    let a, b;
    if (st.who === "two") { if (adults.length < 2) continue; [a, b] = shuffle(s, adults).slice(0, 2); }
    else if (st.who === "child") { const k = s.people.filter(p => !isAdult(p) && p.age >= 6); if (!k.length) continue; a = pick(s, k); }
    else if (st.who === "elder") { const e = adults.filter(p => p.age >= 50); if (!e.length) continue; a = pick(s, e); }
    else if (st.who === "worker") { const w = adults.filter(p => p.job !== "idle"); if (!w.length) continue; a = pick(s, w); }
    else if (st.who === "anyone") a = pick(s, s.people);
    else a = pick(s, adults);
    if (!a) continue;
    if ((st.fx === "friends" || st.fx === "feud") && !opt(c, s, "bonds")) continue;
    const job = (() => { const w = adults.filter(p => bld(s, p.job)); if (!w.length) return "builders"; const x = bld(s, pick(s, w).job); return bdef(c, x).name.toLowerCase() + " workers"; })();
    const text = fillNames(c, s, st.text, { a, b }).replace(/\{job\}/g, job);
    const [kind, g, q] = st.fx.split(":");
    if (kind === "friends") befriend(s, a, b, text);
    else if (kind === "feud") feud(s, a, b, text);
    else if (kind === "childskill") { const k = pick(s, SKILLS); a.sk[k] = Math.min(5, a.sk[k] + 1); }
    else if (kind === "elderstories") for (const k of s.people.filter(p => !isAdult(p))) lift(s, k, 1, 2);
    else if (kind === "skillup") { const sk = jobSkill(c, s, a); if (sk) a.sk[sk] = Math.min(5, a.sk[sk] + 1); }
    else if (kind === "moodminus") lift(s, a, -2, 2);
    else if (kind === "moodplus") lift(s, a, 2, 2);
    else if (kind === "moodall") for (const p of s.people) lift(s, p, 1, 1);
    else if (kind === "find") { add(s, g, +q); made(rep, g, +q); }
    else if (kind === "teach") { const best = SKILLS.slice().sort((x, y) => a.sk[y] - a.sk[x])[0]; if (b.sk[best] < a.sk[best]) b.sk[best]++; }
    rep.stories.push(text); log(s, text, "story");
  }
}

function moods(c, s, rep) {
  const hall = hasBuilt(s, "hall");
  const tavern = s.blds.some(b => b.t === "tavern" && isDone(b) && workersAt(s, b.k).length);
  // ale: half a mug each a season if there is enough to go round
  const adults = s.people.filter(isAdult);
  const ale = adults.length && has(s, "ale") >= adults.length * 0.5;
  if (ale) { add(s, "ale", -adults.length * 0.5); used(rep, "ale", adults.length * 0.5); }
  // comfort goods (candles, furniture, toys, books): enough to go round lifts mood, and some get used up
  const comfy = {};
  for (const g of c.cards.goods) {
    const cf = g.comfort; if (!cf || (cf.seasons && !cf.seasons.includes(season(s)))) continue;
    const who = cf.kids ? s.people.filter(p => !isAdult(p)) : s.people; if (!who.length) continue;
    const need = Math.ceil(who.length / cf.per);
    if (has(s, g.id) >= need) { const u = r2(need * (cf.use != null ? cf.use : 1)); add(s, g.id, -u); used(rep, g.id, u); comfy[g.id] = cf; }
  }
  const placeMood = s.blds.filter(isDone).reduce((t, b) => t + ((bdef(c, b) || {}).mood || 0), 0);
  const kidMood = s.blds.filter(isDone).reduce((t, b) => Math.max(t, (bdef(c, b) || {}).kidMood || 0), 0);
  const cheerHomes = new Set(s.people.filter(p => tr(p, "cheerful") && p.home).map(p => p.home));
  for (const p of s.people) {
    let m = 6;
    if (tr(p, "cheerful")) m += 1;
    if (tr(p, "gloomy")) m -= 1;
    if (p.home && cheerHomes.has(p.home) && !tr(p, "cheerful")) m += 1;
    const h = p.home && bld(s, p.home);
    if (!h) m -= 2; else if (h.t === "shelter") m -= 1; else m += (bdef(c, h) || {}).homeMood || 0;
    m += placeMood + nearMood(c, s, p) + (isAdult(p) ? 0 : kidMood);
    for (const cf of Object.values(comfy)) if (!cf.kids || !isAdult(p)) m += cf.mood;
    if (p.hunger) m -= 3;
    if (p.cold >= 1) m -= 2; else if (p.cold) m -= 1;
    if (p.sick) m -= 2; else if (p.hurt) m -= 1;
    if (p.grief > 0) { m -= 2; p.grief--; }
    if (opt(c, s, "bonds")) m += Math.min(2, p.friends.length) - Math.min(2, p.feuds.length);
    if (hall) m += 1;
    if (s.festUntil > s.turn) m += 2;
    if (ale && isAdult(p)) m += tavern ? 2 : 1;
    if (p.calling && jobSkill(c, s, p) === p.calling) m += 1;
    if (p.moved && tr(p, "stubborn")) m -= 1;
    if (p.scared > s.turn) m -= 1;
    if (p.liftUntil >= s.turn) m += p.lift;
    if (s.mods.mood) m += s.mods.mood;
    p.mood = clamp(m, 0, 10);
    p.moved = false;
  }
}

function breaks(c, s, rep) {
  const o = opt(c, s, "breaks");
  for (const p of s.people) p.refuse = 0;
  for (const p of s.people.slice()) {
    if (!isAdult(p)) continue;
    p.misery = p.mood <= 2 ? p.misery + 1 : 0;
    if (!p.misery || o === 0) continue;
    if (o === 1) { if (p.misery >= 2 && chance(s, 0.25)) leave(c, s, p, rep); continue; }
    const r = rnd(s);
    if (r < 0.15 && p.misery >= 2) leave(c, s, p, rep);
    else if (r < 0.4) { const q = pick(s, s.people.filter(x => x !== p && isAdult(x))); if (q && opt(c, s, "bonds")) { feud(s, p, q); rep.lines.push(`${p.name} picked a quarrel with ${q.name}.`); } }
    else if (r < 0.65) { p.refuse = 1; rep.lines.push(`${p.name} refuses to work next season.`); }
    else if (r < 0.8 && has(s, "ale") >= 1) { const t = Math.min(has(s, "ale"), 5); add(s, "ale", -t); rep.lines.push(`${p.name} drank ${Math.round(t)} ale from the store.`); }
  }
}
function leave(c, s, p, rep) {
  if (s.noLeave && s.turn < s.noLeave) return;   // the village swore to stay (the comeback card)
  const sp = p.spouse && person(s, p.spouse);
  const going = [p];
  if (sp && sp.mood <= 4) { going.push(sp); for (const k of s.people) if (!isAdult(k) && k.parents.includes(p.id)) going.push(k); }
  chron(s, `${going.map(fullName).join(", ")} left the valley${going.length > 1 ? " together" : ""}.`, "left");
  for (const q of going) removePerson(c, s, q, "left");
  fx(s, { k: "left" });
}
function skills(c, s) { for (const p of s.people) if (p.job !== "idle" && !p.sick && !p.refuse) gainXp(c, s, p, jobSkill(c, s, p)); }


// ---- event cards ----
const adultsOf = s => s.people.filter(isAdult);
function raidStrength(c, s) {
  const d = c.game.difficulty[s.config.diff] || c.game.difficulty.standard;
  let st = 4 + 0.5 * (year(s) - 1) + s.people.length / 4 + d.raid;
  if (opt(c, s, "raiders") === 2) st *= 1.4;
  return Math.round(st);
}
function eventOk(c, s, e) {
  const yr = year(s), pop = s.people.length;
  if (!e.seasons.includes(season(s))) return false;
  switch (e.id) {
    case "raiders": { const o = opt(c, s, "raiders"); return o > 0 && yr >= (o === 2 ? 2 : 3); }
    case "wolves": case "bear": return opt(c, s, "beasts") === 1;
    case "cavein": return hasBuilt(s, "mine") && s.people.some(p => { const b = bld(s, p.job); return b && b.t === "mine"; });
    case "festival": return hasBuilt(s, "hall") && s.festYear !== yr;
    case "wedding": return weddingPair(s) !== null;
    case "blight": return s.blds.some(b => b.t === "field" && isDone(b));
    case "trader": return !s.trader;
    case "accident": return s.people.some(p => isAdult(p) && p.job !== "idle" && !tr(p, "careful"));
    case "lostchild": return pop >= 6;
  }
  return true;
}
function weddingPair(s) {
  const a = s.people.filter(p => isAdult(p) && p.age >= 18 && p.age <= 55 && !p.spouse);
  for (const p of a) for (const q of a) if (p.sex === "f" && q.sex === "m" && Math.abs(p.age - q.age) <= 12 && !related(p, q) && !p.feuds.includes(q.id)) return [p.id, q.id];
  return null;
}
function eventWeight(c, s, e) {
  let w = 1;
  if ((s.recent || []).includes(e.id)) w *= 0.15;
  if (["fire", "storm", "drought", "blight"].includes(e.id)) w *= [0, 1, 2][opt(c, s, "disasters")];
  if (["wanderer", "refugees", "lostchild"].includes(e.id)) w *= [0.4, 1, 2][opt(c, s, "newcomers")];
  if (e.id === "trader") w *= [0.5, 1.4, 2.5][opt(c, s, "trade")] * (hasBuilt(s, "tradepost") ? 2 : 1);
  if (e.id === "raiders") w *= opt(c, s, "raiders") === 2 ? 2 : 1.2;
  if (e.id === "hardwinter" && opt(c, s, "winter") === 2) w *= 1.5;
  if (e.id === "mildwinter" && opt(c, s, "winter") === 0) w *= 1.5;
  return w;
}
function threatChance(c, s) {
  const d = c.game.difficulty[s.config.diff] || c.game.difficulty.standard;
  if (s.turn < 2) return 0;
  let p = d.threat + 0.08 * grim(c, s);
  const g = opt(c, s, "growth");
  if (g === 1) p += Math.min(0.2, s.people.length / 150);
  if (g === 2) p += 0.18 * Math.sin(s.turn / 3);
  return clamp(p, 0, 0.8);
}
function drawEvent(c, s) {
  const tp = threatChance(c, s);
  const dk = s.turn >= 3 && !(s.recent || []).slice(-2).some(id => (ix(c).ev[id] || {}).kind === "dilemma") ? 0.45 * dget(c, s, "dark", 1) : 0;
  const kinds = [["threat", tp], ["dilemma", (1 - tp) * dk], ["arrival", (1 - tp) * 0.3], ["good", (1 - tp) * 0.32], ["quiet", (1 - tp) * 0.2]];
  for (let tries = 0; tries < 6; tries++) {
    const kind = weighted(s, kinds);
    const list = c.cards.events.filter(e => e.kind === kind && eventOk(c, s, e)).map(e => [e.id, eventWeight(c, s, e)]).filter(x => x[1] > 0);
    const id = weighted(s, list);
    if (id) return id;
  }
  return "quiet";
}
// draw for the season just starting; a card with choices waits for the player
function startEvents(c, s) {
  s.card = null; s.cards = [];
  const n = 1 + (opt(c, s, "pace") === 1 && s.turn >= 4 && chance(s, 0.25) ? 1 : 0);
  for (let i = 0; i < n; i++) {
    const id = drawEvent(c, s);
    if (s.cards.some(x => x.id === id)) continue;
    s.recent = (s.recent || []).concat(id).slice(-3);
    s.cards.push(prepEvent(c, s, id));
  }
  // once the keep stands, raiders come to test it (the last chapter needs a raid driven off)
  if (s.chapter === 4 && hasBuilt(s, "keep") && !s.stats.repelled && !(s.monsters || []).some(m => m.k === "wyvern") && !(s.omen && s.omen.k === "wyvern") && opt(c, s, "raiders") > 0 && season(s) !== 3 && !s.cards.some(x => x.id === "raiders") && chance(s, s.config.diff === "gentle" ? 0.8 : 0.5)) {
    s.cards = [prepEvent(c, s, "raiders", true)].concat(s.cards.filter(x => ix(c).ev[x.id].kind !== "threat"));
  }
  dealHand(c, s);
  // with a meeting hall, every autumn brings the chance to hold a harvest festival
  const fest = ix(c).ev.festival;
  if (fest && season(s) === 2 && eventOk(c, s, fest) && !s.cards.some(x => x.id === "festival")) s.cards.push(prepEvent(c, s, "festival"));
  nextCard(c, s);
}
function prepEvent(c, s, id, keepTest) {
  const e = ix(c).ev[id], card = { id, text: e.text, choices: e.choices.map(x => x.k), out: "" };
  if (id === "raiders") { card.str = raidStrength(c, s); card.def = defence(c, s);
    // the keep's test: a band the keep can beat if everyone stands together
    if (keepTest) { card.test = true; const cap = s.config.diff === "gentle" ? 0.9 : 1.1; if (card.str > card.def * cap) card.str = Math.max(4, Math.round(card.def * cap)); card.text += card.str <= card.def ? " They have come to test the new keep. Stand together and the keep will hold." : " They have come to test the new keep. It will be close: more guards would help."; } card.text += hasBuilt(s, "tower") ? ` The watchtower saw them coming: about ${card.str} strong against your ${Math.round(card.def)}.` : ""; }
  if (id === "wedding") card.pair = weddingPair(s);
  if (id === "cavein") { const m = s.people.filter(p => { const b = bld(s, p.job); return b && b.t === "mine"; }); card.who = pick(s, m).id; card.text = `Part of the mine has fallen in, and ${person(s, card.who).name} is trapped.`; }
  if (id === "wanderer") { card.text += ""; }
  return card;
}
function nextCard(c, s) {
  while (s.cards.length) {
    const card = s.cards[0];
    if (card.choices.length) { s.card = card; s.step = "event"; fx(s, { k: "card", id: card.id }); return; }
    resolveEvent(c, s, card, null);
    s.cards.shift(); s.seen.push(card); fx(s, { k: "card", id: card.id });
  }
  s.card = null; s.step = "plan";
}
function someone(s, filter) { const l = s.people.filter(filter); return l.length ? pick(s, l) : null; }
function payValue(c, s, v) {          // pay a price in goods, most plentiful first
  const lost = {};
  const piles = Object.keys(s.goods).filter(g => g !== "firewood").sort((a, b) => has(s, b) * value(c, b) - has(s, a) * value(c, a));
  for (const g of piles) { if (v <= 0) break; const n = Math.min(Math.floor(has(s, g)), Math.ceil(v / value(c, g))); if (n > 0) { add(s, g, -n); lost[g] = n; v -= n * value(c, g); } }
  return v <= 0;
}
const lostText = (c, lost) => Object.entries(lost).filter(([, n]) => n > 0).map(([g, n]) => `${n} ${ix(c).good[g].name.toLowerCase()}`).join(", ") || "nothing much";
function resolveEvent(c, s, card, k) {
  const say = t => { card.out = t; log(s, t, "event"); };
  const M = s.mods, yr = year(s);
  switch (card.id) {
    case "raiders": {
      let str = card.str || raidStrength(c, s);
      const def = defence(c, s), keep = hasBuilt(s, "keep");
      const scare = () => { for (const p of s.people) if (tr(p, "timid")) p.scared = s.turn + 4; };
      if (k === "fight") {
        if (def >= str) {
          s.stats.repelled++; chron(s, `Raiders were driven off (${Math.round(def)} against ${str}).`, "raid");
          const h = keep ? null : someone(s, p => isAdult(p) && !p.sick && chance(s, 0.5)); if (h) hurt(c, s, h, false);
          say(`The village stood together and drove the raiders off${h ? `. ${h.name} was hurt in the fighting` : " without a scratch"}.`);
          fx(s, { k: "raid", won: true });
        } else {
          const lost = Object.assign(loseShare(c, s, 0.25, true), {});
          const n = keep ? 0 : 1 + Math.floor(rnd(s) * 3); const names = [];
          for (let i = 0; i < n; i++) { const p = someone(s, q => isAdult(q) && !q.hurt); if (p) { hurt(c, s, p, true); names.push(p.name); } }
          if (def < str / 2 && s.config.diff === "harsh") { const p = someone(s, q => isAdult(q)); if (p) kill(c, s, p, "defending the village"); }
          say(`The raiders were too many (${str} against ${Math.round(def)}). They took ${lostText(c, lost)}.${names.length ? ` ${names.join(" and ")} ${names.length > 1 ? "were" : "was"} badly hurt.` : ""}`);
          chron(s, "Raiders broke into the village.", "raid"); fx(s, { k: "raid", won: false });
        }
        scare();
      } else if (k === "pay") {
        const lost = loseShare(c, s, 0.15, false); say(`You paid them off with ${lostText(c, lost)}. They rode away.`);
      } else {
        const lost = loseShare(c, s, 0.35, true); s.mods.mood = (s.mods.mood || 0) - 1; scare();
        say(`Everyone hid in the woods. The raiders took ${lostText(c, lost)} and burned nothing.`);
      }
      break;
    }
    case "wolves":
      if (hasBuilt(s, "palisade")) { say("The wolves prowled outside the palisade, then gave up."); break; }
      if (k === "drive") { const p = someone(s, q => isAdult(q) && !q.sick); if (p && chance(s, 0.5)) { hurt(c, s, p, false); say(`The wolves were driven off. ${p.name} was bitten.`); } else say("The wolves were driven off."); }
      else { const t = Math.min(6, has(s, "meat")); add(s, "meat", -t); s.mods.mood = (s.mods.mood || 0) - 1; M.huntHalf = 1; say(`Everyone stayed in. The wolves took ${Math.round(t)} meat from the racks.`); }
      break;
    case "bear":
      if (k === "fight") { const p = someone(s, q => isAdult(q) && !q.sick); if (p && chance(s, 0.4)) { hurt(c, s, p, true); say(`The bear was killed, but ${p.name} was badly mauled. There is meat and a fine hide.`); } else say("The bear was killed. There is meat and a fine hide."); add(s, "meat", 8); add(s, "hides", 2); }
      else { const lost = loseShare(c, s, 0.15, true); say(`The bear ate its fill: ${lostText(c, lost)}.`); }
      break;
    case "fever": {
      const n = 2 + Math.floor(rnd(s) * 3), names = [];
      for (const p of shuffle(s, s.people)) { if (names.length >= n) break; if (p.sick) continue; if (tr(p, "hardy") && chance(s, 0.5)) continue; p.sick = 2; names.push(p.name); }
      say(names.length ? `${names.join(", ")} came down with the fever.` : "The fever passed without anyone falling ill.");
      break;
    }
    case "cough": {
      const share = k === "close" ? 0.12 : 0.3; if (k === "close") M.halfwork = 1;
      const names = [];
      for (const p of s.people) { if (p.sick) continue; let ch = share * (tr(p, "hardy") ? 0.5 : 1) * (tr(p, "sickly") ? 2 : 1) * (hasBuilt(s, "well") ? 0.75 : 1) * s.blds.filter(isDone).reduce((t, b) => t * ((bdef(c, b) || {}).sickLess || 1), 1); if (chance(s, ch)) { p.sick = 2; names.push(p.name); } }
      say(`${k === "close" ? "The houses were shut up and work slowed to half. " : ""}${names.length ? names.length + " fell ill: " + names.slice(0, 6).join(", ") + (names.length > 6 ? "…" : "") : "Nobody fell ill"}.`);
      break;
    }
    case "fire": {
      const bs = s.blds.filter(b => isDone(b) && b.t !== "_clear" && !["well", "stones", "quarry", "claypit", "field", "pasture", "orchard", "keep"].includes(b.t));
      if (!bs.length) { say("A spark caught, but it was stamped out."); break; }
      const b = pick(s, bs), d = bdef(c, b), well = hasBuilt(s, "well");
      if (k === "building") { const lost = loseShare(c, s, well ? 0.08 : 0.15, false); say(`The ${d.name.toLowerCase()} was saved, but the store burned: ${lostText(c, lost)}.`); }
      else if (well) { b.bp = Math.ceil(d.bp / 2); say(`The well saved the day: the ${d.name.toLowerCase()} is damaged and needs rebuilding (half its work).`); }
      else { s.blds = s.blds.filter(x => x !== b); for (const p of s.people) if (p.job === b.k) p.job = "idle"; say(`The ${d.name.toLowerCase()} burned to the ground. The stores were saved.`); chron(s, `Fire destroyed the ${d.name.toLowerCase()}.`, "fire"); }
      fx(s, { k: "fire" });
      break;
    }
    case "storm": {
      const t = Math.min(10, has(s, "firewood")); add(s, "firewood", -t);
      const bs = s.blds.filter(b => isDone(b) && bdef(c, b) && bdef(c, b).bp >= 4);
      if (bs.length) { const b = pick(s, bs); b.bp = Math.ceil(bdef(c, b).bp * 0.3); say(`The storm soaked ${Math.round(t)} firewood and damaged the ${bdef(c, b).name.toLowerCase()}; it needs repairs.`); }
      else say(`The storm soaked ${Math.round(t)} firewood.`);
      break;
    }
    case "hardwinter": M.hardwinter = 1; say("A hard winter is coming: houses will burn half as much firewood again."); break;
    case "latespring": M.latespring = 1; say("The fields will give nothing this spring."); break;
    case "drought": M.drought = k === "water" ? 0.75 : (chance(s, 0.5) ? 0.4 : 1); say(k === "water" ? "Everyone carried water. The fields will give a quarter less." : M.drought < 1 ? "The rain never came. The fields will give much less." : "The rain came in time."); break;
    case "blight": {
      const f = pick(s, s.blds.filter(b => b.t === "field" && isDone(b)));
      if (!f) { say("The rot found no field to spoil."); break; }
      if (k === "burn") { f.blight = 1; say("One field was burned. It will grow nothing this season, but the rot is gone."); }
      else if (chance(s, 0.5)) { const t = Math.floor(has(s, "grain") * 0.3); add(s, "grain", -t); for (const b of s.blds) if (b.t === "field") b.blight = chance(s, 0.5) ? 1 : 0; say(`The rot spread. ${t} grain spoiled and some fields will fail.`); }
      else say("The rot stopped on its own.");
      break;
    }
    case "rats": { const t = Math.floor(has(s, "grain") * 0.15); add(s, "grain", -t); say(`Rats ate ${t} grain.`); break; }
    case "accident": {
      const p = someone(s, q => isAdult(q) && q.job !== "idle" && !tr(q, "careful") && (tr(q, "clumsy") || chance(s, 0.6))) || someone(s, q => isAdult(q) && !tr(q, "careful"));
      if (!p) { say("A close call, but nobody was hurt."); break; }
      const bad = chance(s, 0.35); hurt(c, s, p, bad);
      say(`${p.name} was ${bad ? "badly " : ""}hurt at work.`);
      break;
    }
    case "cavein": {
      const p = person(s, card.who); const mine = s.blds.find(b => b.t === "mine" && isDone(b));
      if (!p) { say("Everyone got out."); break; }
      if (k === "dig") { if (chance(s, 0.7)) { hurt(c, s, p, false); say(`${p.name} was dug out alive.`); } else kill(c, s, p, "in the mine"), say(`They dug all night, but ${p.name} did not survive.`); }
      else { hurt(c, s, p, true); if (mine) mine.shut = 1; say(`The tunnel was shored up first. ${p.name} was badly hurt, and the mine is shut this season.`); }
      break;
    }
    case "trader": {
      const stock = {};
      const pool = ["tools", "coats", "medicine", "iron", "cloth", "leather", "pots", "grain", "smoked", "ale", "poultice", "planks"];
      for (const g of shuffle(s, pool.slice(1)).slice(0, 5)) stock[g] = 4 + Math.floor(rnd(s) * 10);
      stock.tools = 4 + Math.floor(rnd(s) * 8);          // the trader always has some tools
      if (opt(c, s, "seeds") === 1) { if (!s.seeds.veg) stock["seed.veg"] = 6; if (!s.seeds.flax) stock["seed.flax"] = 6; if (!s.seeds.herd) stock.herd = 15; }
      s.trader = { until: s.turn + 1, stock };
      say("A trader's wagon rolls onto the green. You can trade with them this season (Stores).");
      fx(s, { k: "trade" });
      break;
    }
    case "wanderer":
      if (k === "take") { const p = makePerson(c, s, { age: 18 + Math.floor(rnd(s) * 25) }); chron(s, `${fullName(p)} wandered in and stayed.`, "arrive"); say(`${p.name} ${p.fam} joins the village.`); }
      else if (k === "send") { takeFood(c, s, 3); say("The wanderer thanked you and went on."); }
      else { say("The wanderer went on alone."); if (opt(c, s, "stories")) for (const p of s.people) if (tr(p, "warm")) lift(s, p, -1, 1); }
      break;
    case "refugees":
      if (k === "take") {
        const fam = pick(s, c.game.names.fam), a = makePerson(c, s, { age: 24 + Math.floor(rnd(s) * 12), sex: "f", fam }), b = makePerson(c, s, { age: 26 + Math.floor(rnd(s) * 12), sex: "m", fam });
        a.spouse = b.id; b.spouse = a.id;
        const kid = makePerson(c, s, { age: 3 + Math.floor(rnd(s) * 8), fam, parents: [a.id, b.id] });
        chron(s, `The ${fam} family found a home here.`, "arrive"); say(`${a.name}, ${b.name} and little ${kid.name} ${fam} join the village.`);
      } else if (k === "give") { takeFood(c, s, 10); for (const p of s.people) lift(s, p, 1, 1); say("They went on with full bellies and thanks."); }
      else { s.mods.mood = (s.mods.mood || 0) - 1; say("They went back down the pass. Nobody slept well."); }
      break;
    case "healer":
      if (k === "cure") { if (payValue(c, s, 10)) { let n = 0; for (const p of s.people) { if (p.sick || p.hurt) n++; p.sick = 0; p.hurt = 0; } say(n ? `The healer cured ${n}.` : "There was nobody to cure, but the healer left some herbs."); if (!n) add(s, "herbs", 4); } else say("You could not afford the healer."); }
      else if (k === "teach") { const p = someone(s, q => isAdult(q) && !q.sick); if (p && payValue(c, s, 15)) { p.sk.heal = Math.min(5, p.sk.heal + 2); say(`${p.name} learned a great deal about healing.`); } else say("You could not afford the lessons."); }
      else say("The healer went on their way.");
      break;
    case "journeyman":
      if (k === "teach") { const p = s.people.filter(isAdult).sort((a, b) => b.sk.craft - a.sk.craft)[0]; if (p && p.sk.craft < 5 && payValue(c, s, 15)) { p.sk.craft = Math.min(5, p.sk.craft + 2); say(`${p.name} learned the journeyman's tricks.`); } else say("Nothing came of it."); }
      else say("The journeyman went on.");
      break;
    case "lostchild":
      if (k === "adopt") {
        const fams = s.people.filter(p => p.spouse && isAdult(p) && p.sex === "f");
        const mum = fams.length ? pick(s, fams) : null;
        const kid = makePerson(c, s, { age: 5 + Math.floor(rnd(s) * 5), fam: mum ? mum.fam : undefined, parents: mum ? [mum.id, mum.spouse] : [] });
        chron(s, `${kid.name}, a lost child, was taken in${mum ? " by " + mum.name + " and " + person(s, mum.spouse).name : ""}.`, "arrive");
        say(`${kid.name} has a home now${mum ? " with " + mum.name + "'s family" : ""}.`);
      } else say("Word was sent down the pass with the next traveller.");
      break;
    case "harvest": M.harvest = 1; say("The fields will give half as much again this autumn."); break;
    case "wedding": {
      const pr = card.pair && card.pair.map(id => person(s, id));
      if (!pr || !pr[0] || !pr[1] || pr[0].spouse || pr[1].spouse) { say("The wedding was called off."); break; }
      marry(c, s, pr[0], pr[1], null);
      if (k === "feast") { takeFood(c, s, 10); for (const p of s.people) lift(s, p, 2, 1); say(`${pr[0].name} and ${pr[1].name} were married with a feast for everyone.`); }
      else { for (const p of s.people) lift(s, p, 1, 1); say(`${pr[0].name} and ${pr[1].name} were married with a quiet toast.`); }
      break;
    }
    case "festival":
      if (k === "hold") { takeFood(c, s, 15); add(s, "ale", -Math.min(8, has(s, "ale"))); s.festUntil = s.turn + 4; s.festYear = yr; s.stats.festivals++; chron(s, "The village held a harvest festival.", "festival"); say("Music, dancing and long tables. Everyone will be happier all year."); fx(s, { k: "festival" }); }
      else say("Maybe next year.");
      break;
    case "mildwinter": M.mildwinter = 1; say("Houses will burn half the firewood this winter."); break;
    case "hunting": M.hunt = 1.5; say("Hunters and foragers will bring in half as much again."); break;
    case "salmon": M.fish = 3; say("Fishers will catch three times as much this season."); break;
    case "thaw": { const got = { wood: 10, tools: 3, coats: 2, grain: 10 }; for (const [g, n] of Object.entries(got)) add(s, g, n); say("The cart held 10 wood, 3 tools, 2 coats and 10 grain."); break; }
    default: say("A good season to get things done.");
  }
}

// ---- hard times: dilemmas with no clean answer, graves, burials ----
const andList = l => l.length <= 1 ? (l[0] || "") : l.slice(0, -1).join(", ") + " and " + l[l.length - 1];
const needNow = s => s.people.reduce((t, p) => t + eats(p), 0);
const kinOf = (s, p) => s.people.filter(q => q.spouse === p.id || q.parents.includes(p.id) || (p.parents || []).includes(q.id));
const _eventOk0 = eventOk;
eventOk = function (c, s, e) {
  if (e.kind !== "dilemma") return _eventOk0(c, s, e);
  if (!e.seasons.includes(season(s)) || s.turn < 3) return false;
  const pop = s.people.length, ad = adultsOf(s).length, food = foodStock(c, s), need = needNow(s);
  switch (e.id) {
    case "famine": return food < need * 1.3;
    case "thief": return pop >= 8 && ad >= 4;
    case "sealhouse": return pop >= 10 && s.blds.some(b => s.people.filter(p => p.home === b.k).length >= 3);
    case "hostage": return opt(c, s, "raiders") > 0 && year(s) >= 3 && s.people.some(p => isAdult(p) && p.age <= 25);
    case "stranger": return true;
    case "killing": return pop >= 12 && ad >= 6;
    case "seedgrain": return food < need * 1.6 && has(s, "grain") >= 10;
    case "leaving": return pop >= 8 && adultsOf(s).reduce((t, p) => t + p.mood, 0) / Math.max(1, ad) <= 5.5;
  }
  return true;
};
const _prepEvent0 = prepEvent;
prepEvent = function (c, s, id, keepTest) {
  const e = ix(c).ev[id];
  if (!e || e.kind !== "dilemma") return _prepEvent0(c, s, id, keepTest);
  const card = { id, text: e.text, choices: e.choices.map(x => x.k), out: "" };
  const adults = adultsOf(s).filter(p => !p.sick);
  const N = p => p ? p.name : "someone";
  switch (id) {
    case "famine": {
      const old = s.people.filter(p => isAdult(p) && p.age >= 45).sort((a, b) => b.age - a.age).slice(0, 2);
      card.old = old.map(p => p.id);
      if (!old.length) card.choices = card.choices.filter(k => k !== "elders");
      card.text = `There is not enough to last. ${s.people.filter(p => !isAdult(p)).length ? "The children are thin. " : ""}${old.length ? `${old.map(N).join(" and ")} ${old.length > 1 ? "are" : "is"} old, and ${old.length > 1 ? "they know" : "knows"} what that means in a hard year.` : "Someone will have to go without."}`;
      break;
    }
    case "thief": {
      const x = adults.slice().sort((a, b) => a.mood - b.mood)[0]; card.who = x.id;
      card.text = `${N(x)} was caught with a sack of the village's grain hidden under ${x.sex === "f" ? "her" : "his"} bed. ${kinOf(s, x).length ? `${x.sex === "f" ? "Her" : "His"} family stands behind ${x.sex === "f" ? "her" : "him"}, saying nothing.` : "Everyone is waiting to see what you will do."}`;
      break;
    }
    case "sealhouse": {
      const b = s.blds.slice().sort((a, b2) => s.people.filter(p => p.home === b2.k).length - s.people.filter(p => p.home === a.k).length)[0];
      const in_ = s.people.filter(p => p.home === b.k); card.home = b.k; card.inside = in_.map(p => p.id);
      card.text = `The sweating fever has come to one house: ${andList(in_.map(N))}. Nail the door shut and the rest of the village is safe, but nobody inside will get help. Open it, and the fever may spread.`;
      break;
    }
    case "hostage": {
      const young = s.people.filter(p => isAdult(p) && p.age <= 25).sort((a, b) => (a.spouse ? 1 : 0) - (b.spouse ? 1 : 0));
      const x = young[0]; card.who = x.id;
      card.text = `Riders wait at the edge of the valley. Their leader wants ${N(x)}, young and strong, to serve them for a year. Or grain and tools. Or they will come back with torches.`;
      break;
    }
    case "stranger": {
      card.text = "A man in a torn cloak is at the edge of the village at nightfall, asking for a place by a fire. He coughs. Nobody knows where he came from.";
      break;
    }
    case "killing": {
      const feud = adults.find(p => p.feuds.length && s.people.some(q => p.feuds.includes(q.id)));
      const x = feud || pick(s, adults); const y = feud ? s.people.find(q => feud.feuds.includes(q.id)) : pick(s, adults.filter(q => q !== x));
      card.who = x.id; card.victim = y.id;
      card.text = `${N(y)} is dead. ${N(x)} did it, in a fight over ${pick(s, ["a debt", "a woman", "a man", "a stolen tool", "an old insult", "a strip of land"])}. ${N(x)} does not deny it. ${N(y)}'s family wants an answer.`;
      break;
    }
    case "seedgrain": {
      card.text = "The stores are almost bare. In the back of the storehouse are the sacks of seed grain for spring. Eat them now, and the fields will give little next year.";
      break;
    }
    case "leaving": {
      const x = adults.slice().sort((a, b) => a.mood - b.mood)[0]; card.who = x.id;
      const fam = [x].concat(s.people.filter(q => q.spouse === x.id || (!isAdult(q) && q.parents.includes(x.id))));
      card.fam = fam.map(p => p.id);
      card.text = `${N(x)} has had enough of this valley. ${fam.length > 1 ? `${x.sex === "f" ? "She" : "He"} means to take ${fam.length - 1 === 1 ? "one other" : `the other ${fam.length - 1}`} and` : `${x.sex === "f" ? "She" : "He"} means to`} go at first light, with a share of the stores.`;
      if (has(s, "grain") < s.people.length) card.choices = card.choices.filter(k => k !== "feast");
      break;
    }
  }
  return card;
};
const _resolveEvent0 = resolveEvent;
resolveEvent = function (c, s, card, k) {
  const e = ix(c).ev[card.id];
  if (!e || e.kind !== "dilemma") return _resolveEvent0(c, s, card, k);
  const say = t => { card.out = t; log(s, t, "event"); };
  const P = id => person(s, id), all = (v, n) => { for (const p of s.people) lift(s, p, v, n); };
  switch (card.id) {
    case "famine": {
      if (k === "children") {
        for (const p of adultsOf(s)) p.hunger = Math.min(4, (p.hunger || 0) + 1);
        add(s, "grain", Math.round(needNow(s) * 0.3)); all(-1, 2);
        say("The children ate. The grown ones went to bed hungry and worked hungry.");
      } else if (k === "equal") {
        add(s, "grain", Math.round(needNow(s) * 0.25)); all(-1, 3);
        say("Equal shares, stretched with bark flour and nettle soup. Nobody starves this season. Nobody is full either.");
      } else {
        const old = (card.old || []).map(P).filter(Boolean); let saved = 0;
        for (const p of old) { saved += eats(p) * 4; kill(c, s, p, "in the snow, walking away so that the young could eat"); }
        add(s, "grain", Math.round(saved)); all(-2, 4);
        say(`${old.map(p => p.name).join(" and ")} walked out past the fields at dusk and did not come back. Nobody went after ${old.length > 1 ? "them" : "them"}.`);
        chron(s, "In a hungry year the old ones left so that the young could eat.", "dark");
      }
      break;
    }
    case "thief": {
      const x = P(card.who); if (!x) { say("The thief is gone."); break; }
      if (k === "flog") { hurt(c, s, x, false); lift(s, x, -3, 6); all(-1, 2); say(`${x.name} was flogged in front of the storehouse. Some watched. Some looked away. The grain was put back.`); }
      else if (k === "banish") {
        const fam = [x].concat(s.people.filter(q => (q.spouse === x.id && chance(s, 0.7)) || (!isAdult(q) && q.parents.includes(x.id))));
        for (const q of fam) removePerson(c, s, q, "left");
        chron(s, `${fullName(x)} was driven out for stealing${fam.length > 1 ? `, and ${fam.length - 1} went too` : ""}.`, "dark");
        say(`${x.name} was driven out of the valley${fam.length > 1 ? `. ${andList(fam.slice(1).map(q => q.name))} went too` : ""}. The grain was put back.`);
      } else { add(s, "grain", -Math.floor(has(s, "grain") * 0.08)); lift(s, x, 2, 4); if (chance(s, 0.4)) s.thief = x.id; say(`You let ${x.name} keep what was eaten and said no more about it.`); }
      break;
    }
    case "sealhouse": {
      const in_ = (card.inside || []).map(P).filter(Boolean);
      if (k === "seal") {
        const dead = [];
        for (const p of in_) { if (canDie(c, s, p, "sickness") && chance(s, 0.45)) { dead.push(p.name); kill(c, s, p, "of fever, behind a nailed door"); } else p.sick = Math.max(p.sick, 2); }
        all(-2, 4);
        say(`The door was nailed shut. For a week there were voices inside. ${dead.length ? `${andList(dead)} did not come out.` : "In the end, they all came out, thin and grey."}`);
      } else {
        for (const p of in_) p.sick = Math.max(p.sick, 2);
        const more = shuffle(s, s.people.filter(p => !p.sick)).sort((a, b) => (b.job === "heal" ? 1 : 0) - (a.job === "heal" ? 1 : 0)).slice(0, 3);
        for (const p of more) p.sick = 2;
        say(`The door stayed open and the house was nursed. The fever spread to ${andList(more.map(p => p.name)) || "nobody else"}.`);
      }
      break;
    }
    case "hostage": {
      const x = P(card.who);
      if (k === "give" && x) {
        removePerson(c, s, x, "left"); s.away = (s.away || []).concat({ p: x, back: s.turn + 4 });
        all(-2, 4); chron(s, `${fullName(x)} was handed to the riders, to serve them for a year.`, "dark");
        say(`${x.name} rode away behind the leader without looking back. The riders kept their word and left.`);
      } else if (k === "pay") {
        const lost = {}; const before = Object.assign({}, s.goods); payValue(c, s, 40 + s.people.length * 2);
        for (const g in before) { const d = Math.round(before[g] - (s.goods[g] || 0)); if (d > 0) lost[g] = d; }
        say(`They took ${lostText(c, lost)} and rode off laughing.`);
      } else {
        const rc = _prepEvent0(c, s, "raiders"); rc.str = Math.round(rc.str * 0.85);
        _resolveEvent0(c, s, rc, "fight");
        say(`You sent them away with nothing. That night they came back. ${rc.out || ""}`);
      }
      break;
    }
    case "stranger": {
      if (k === "take") {
        const p = makePerson(c, s, { age: 30 + Math.floor(rnd(s) * 15) });
        if (chance(s, 0.35)) { p.sick = 2; const more = shuffle(s, s.people.filter(q => q !== p && !q.sick)).slice(0, 2); for (const q of more) q.sick = 2; say(`${p.name} was given a bed. The cough was a fever, and ${more.map(q => q.name).join(" and ")} caught it.`); }
        else say(`${p.name} was given a bed, and in the morning asked for work.`);
      } else { all(-1, 3); chron(s, "A stranger was turned away in winter. He was found at dawn by the north path.", "dark"); say("You barred the door. At dawn the children found him by the north path, frozen, curled up like a dog."); }
      break;
    }
    case "killing": {
      const x = P(card.who), y = P(card.victim), yKin = y ? kinOf(s, y) : [];
      if (y) kill(c, s, y, `at the hands of ${x ? x.name : "a neighbour"}`);
      if (!x) { say("The killer has fled."); break; }
      if (k === "hang") { kill(c, s, x, `on the gallows, for killing ${y ? y.name : "a neighbour"}`); all(-1, 3); say(`${x.name} was hanged from the old oak at the edge of the fields. Justice was done. Nobody slept well.`); }
      else if (k === "exile") { removePerson(c, s, x, "left"); chron(s, `${fullName(x)} was sent away for a killing.`, "dark"); say(`${x.name} was given a coat and a knife and sent over the pass.`); }
      else {
        add(s, "grain", -Math.min(20, Math.floor(has(s, "grain")))); add(s, "tools", -Math.min(3, Math.floor(has(s, "tools"))));
        for (const q of yKin.filter(q => s.people.includes(q))) { lift(s, q, -2, 6); if (!q.feuds.includes(x.id)) q.feuds.push(x.id); }
        say(`${x.name}'s family paid the blood price in grain and tools. The dead man's kin took it, and still watch ${x.name} across the fire.`);
      }
      break;
    }
    case "seedgrain": {
      if (k === "eat") { add(s, "grain", 25); s.seedGone = s.turn; say("The seed grain went into the pot. Everyone ate tonight. In spring, the fields will be thin."); }
      else { all(-1, 2); say("You kept the seed grain locked away. People went to bed hungry, staring at the storehouse door."); }
      break;
    }
    case "leaving": {
      const fam = (card.fam || []).map(P).filter(Boolean), x = P(card.who);
      if (k === "let") {
        const take = {}; for (const g of ["grain", "tools", "coats"]) { const n = Math.floor(has(s, g) * 0.1 * Math.max(1, fam.length / 2)); if (n > 0) { add(s, g, -n); take[g] = n; } }
        for (const q of fam) removePerson(c, s, q, "left");
        chron(s, `${fam.map(fullName).join(", ")} left the valley.`, "left");
        say(`At first light ${andList(fam.map(q => q.name))} went down the road with ${lostText(c, take)}. Nobody waved.`);
      } else if (k === "bar") { if (x) { lift(s, x, -3, 6); x.misery = (x.misery || 0) + 1; } all(-1, 2); say(`You said no one leaves with the village's stores. ${x ? x.name : "They"} stayed. ${x ? (x.sex === "f" ? "She" : "He") : "They"} will not forget it.`); }
      else { add(s, "grain", -Math.min(has(s, "grain"), Math.ceil(s.people.length * 1.5))); all(2, 4); if (x) x.misery = 0; say(`You opened the stores for a night of food and music. ${x ? x.name : "They"} danced, and in the morning unpacked.`); }
      break;
    }
  }
};
// graves: every death is remembered
const _kill0 = kill;
kill = function (c, s, p, why) {
  if (!s.people.includes(p)) return;
  s.graves = (s.graves || []).concat({ id: p.id, name: fullName(p), first: p.name, face: p.face, age: Math.floor(p.age), why: why || "", turn: s.turn, kid: !isAdult(p) });
  _kill0(c, s, p, why);
};
// each season: the hostage may come home; a forgiven thief may steal again; seed grain eaten means thin fields
function darkTurn(c, s) {
  const rep = s.report;
  for (const a of (s.away || []).slice()) if (a.back <= s.turn) {
    s.away = s.away.filter(x => x !== a);
    if (chance(s, 0.65)) { const p = a.p; p.spouse = null; p.friends = []; p.feuds = []; p.home = null; p.job = "idle"; p.mood = 3; s.people.push(p); rep.lines.push(`${p.name} came back from the riders. ${p.sex === "f" ? "She" : "He"} does not talk about it.`); chron(s, `${fullName(p)} came home after a year with the riders.`, "dark"); }
    else { rep.lines.push(`${a.p.name} never came back from the riders.`); chron(s, `${fullName(a.p)} never came back from the riders.`, "dark"); }
  }
  if (s.thief) { const x = person(s, s.thief); if (x && chance(s, 0.5)) { const n = Math.floor(has(s, "grain") * 0.15); add(s, "grain", -n); rep.lines.push(`Grain went missing again (${n}). Everyone knows who.`); for (const q of s.people) if (q !== x) lift(s, q, -1, 2); } else if (!x || chance(s, 0.3)) s.thief = null; }
}
const _startEvents0 = startEvents;
startEvents = function (c, s) {
  if (s.seedGone != null && s.turn - s.seedGone <= 3 && (season(s) === 0 || season(s) === 1)) s.mods.drought = Math.min(s.mods.drought || 1, 0.5);
  _startEvents0(c, s);
};
const DILEMMA_W = { famine: 3, seedgrain: 3, leaving: 2.5, stranger: 2, hostage: 0.9, thief: 0.35, sealhouse: 0.45, killing: 0.35 };
const _eventWeight0 = eventWeight;
eventWeight = function (c, s, e) { const w = _eventWeight0(c, s, e); return e.kind === "dilemma" ? w * (DILEMMA_W[e.id] || 1) : w; };

// ---- difficulty and the years getting harder ----
const DIFF = (c, s) => c.game.difficulty[s.config.diff] || c.game.difficulty.standard;
const dget = (c, s, k, dflt) => { const v = DIFF(c, s)[k]; return v == null ? dflt : v; };
// each year after the third, winters bite a little harder and trouble comes more often
const grim = (c, s) => Math.min(1, Math.max(0, year(s) - 3) / 7) * dget(c, s, "grow", 1);
const winterMul = (c, s) => dget(c, s, "winter", 1) * (1 + 0.2 * grim(c, s));
// medals for the challenge
function medalOf(c, s) {
  const r = s.result; if (!r || !r.won || s.config.mode !== "challenge") return null;
  const starved = (s.graves || []).filter(g => /hunger/.test(g.why)).length, yrs = r.turn / 4;
  if (yrs <= 9 && starved === 0 && s.people.length >= 38) return { id: "gold", emoji: "🥇", name: "Gold" };
  if (yrs <= 10 && s.people.length >= 35) return { id: "silver", emoji: "🥈", name: "Silver" };
  return { id: "bronze", emoji: "🥉", name: "Bronze" };
}

// ---- stories on events (2026-11-21): a 3-line story before the choice, a short "after" story about what it did ----
// Events marked "generic" are written entirely in cards.json: their choices carry a "do" effect (gain, cost, mood,
// hurt, sick, join, skill, odds) and an "after" story, so new events need no code.
function pickNames(s, card) {
  const adults = s.people.filter(isAdult), kids = s.people.filter(p => !isAdult(p)), elders = adults.filter(p => p.age >= 50);
  const a = (card.who && person(s, card.who)) || (adults.length ? pick(s, adults) : null);
  const b = adults.filter(p => p !== a).length ? pick(s, adults.filter(p => p !== a)) : null;
  const kid = kids.length ? pick(s, kids) : null, elder = elders.length ? pick(s, elders) : adults.slice().sort((x, y) => y.age - x.age)[0] || null;
  return { a: a && a.id, b: b && b.id, kid: kid && kid.id, elder: elder && elder.id };
}
function namesOf(s, card) { const n = card.names || {}, P = id => id && person(s, id); return { a: P(n.a), b: P(n.b), kid: P(n.kid), elder: P(n.elder) }; }
const _eventOk1 = eventOk;
eventOk = function (c, s, e) {
  if (e.generic) {
    if (!e.seasons.includes(season(s))) return false;
    if (e.minYear && year(s) < e.minYear) return false;
    if (e.needs && !hasBuilt(s, e.needs)) return false;
    if (s.people.filter(isAdult).length < 2) return false;
    return true;
  }
  return _eventOk1(c, s, e);
};
const _prepEvent1 = prepEvent;
prepEvent = function (c, s, id, keepTest) {
  const card = _prepEvent1(c, s, id, keepTest), e = ix(c).ev[id];
  if (e && e.story) { card.names = pickNames(s, card); card.story = fillNames(c, s, e.story.join("\n"), namesOf(s, card)); }
  if (e && e.generic) card.text = "";
  return card;
};
function applyDo(c, s, d, nm) {
  if (!d) return { out: [] };
  if (d.odds) {
    let r = rnd(s), sub = d.odds[d.odds.length - 1][1];
    for (const [p, x] of d.odds) { if (r < p) { sub = x; break; } r -= p; }
    return applyDo(c, s, sub, nm);
  }
  const out = [], G = ix(c).good;
  for (const [g, n] of Object.entries(d.gain || {})) if (G[g] && n > 0) { add(s, g, n); out.push(`+${n} ${G[g].name.toLowerCase()}`); }
  for (const [g, n] of Object.entries(d.cost || {})) if (G[g]) { const m = Math.min(n, Math.floor(has(s, g))); if (m > 0) { add(s, g, -m); out.push(`−${m} ${G[g].name.toLowerCase()}`); } }
  if (d.mood) { for (const p of s.people) lift(s, p, d.mood, 1); out.push(d.mood > 0 ? "everyone is happier" : "spirits are low"); }
  for (let i = 0; i < (d.hurt || 0); i++) { const p = someone(s, q => isAdult(q) && !q.hurt && !q.sick); if (p) { hurt(c, s, p, false); out.push(`${p.name} was hurt`); } }
  for (let i = 0; i < (d.sick || 0); i++) { const p = someone(s, q => !q.sick && !(tr(q, "hardy") && chance(s, 0.5))); if (p) { p.sick = 2; out.push(`${p.name} fell ill`); } }
  for (let i = 0; i < (d.join || 0); i++) { const p = makePerson(c, s, { age: 18 + Math.floor(rnd(s) * 25) }); chron(s, `${fullName(p)} came to the valley and stayed.`, "arrive"); out.push(`${p.name} ${p.fam} joins the village`); }
  if (d.skill && SKILLS.includes(d.skill)) { const p = nm.a || someone(s, isAdult); if (p) { p.sk[d.skill] = Math.min(5, (p.sk[d.skill] || 0) + 1); out.push(`${p.name} got better at ${d.skill}`); } }
  return { out, after: d.after };
}
const _resolveEvent2 = resolveEvent;
resolveEvent = function (c, s, card, k) {
  const e = ix(c).ev[card.id];
  if (e && e.generic) {
    const ch = (e.choices || []).find(x => x.k === k), nm = namesOf(s, card);
    const r = applyDo(c, s, ch ? ch.do : e.do, nm);
    card.out = r.out.length ? r.out.join(", ").replace(/^./, m => m.toUpperCase()) + "." : "";
    const aft = r.after || (ch ? ch.after : e.after);
    if (aft) card.after = fillNames(c, s, [].concat(aft).join("\n"), nm);
    log(s, `${e.name}: ${card.out || "nothing much changed"}`, "event");
    return;
  }
  _resolveEvent2(c, s, card, k);
  const aft = e && e.after && (e.after[k || "_"] || (k == null ? e.after._ : null));
  if (aft) card.after = fillNames(c, s, [].concat(aft).join("\n"), namesOf(s, card));
};
// the new events share the deck without crowding out the old ones: raiders (the last chapter needs one driven off)
// and the harvest festival must still come up about as often as before
const _eventWeight1 = eventWeight;
eventWeight = function (c, s, e) {
  let w = _eventWeight1(c, s, e);
  if (e.generic) w *= 0.6;
  if (e.id === "raiders") w *= s.chapter === 4 && !s.stats.repelled ? 2.2 : 1.5;
  return w;
};

// ---- the founders who keep coming back (2026-11-25) ----
// Every village starts with three people the stories return to: an elder who made the crossing, a child, and a rival
// (the one who argues). Events and chapter pages name them while they live, and the ending says what became of them.
function foundCast(c, s, cps) {
  const fam = cps.length ? cps[0][0].fam : pick(s, c.game.names.fam);
  const el = makePerson(c, s, { age: 54 + Math.floor(rnd(s) * 6), fam });
  el.role = "elder";
  const kids = s.people.filter(p => !isAdult(p)), others = s.people.filter(p => isAdult(p) && p !== el && p.fam !== fam);
  const kid = kids.slice().sort((x, y) => x.age - y.age)[0] || null; if (kid) kid.role = "child";   // the youngest: a child for longest
  const rv = others.find(p => tr(p, "stubborn") || tr(p, "gloomy")) || (others.length ? pick(s, others) : null); if (rv) rv.role = "rival";
  s.cast = { elder: el.id, child: kid ? kid.id : null, rival: rv ? rv.id : null };
  s.castFate = {};
}
const castP = (s, role) => { const id = (s.cast || {})[role]; return id ? person(s, id) : null; };
// remember how each of them left the story
const _removePerson1 = removePerson;
removePerson = function (c, s, p, how) {
  if (s.cast && p.role && s.cast[p.role] === p.id) s.castFate = Object.assign({}, s.castFate, { [p.role]: { how, turn: s.turn, age: Math.floor(p.age), name: fullName(p), first: p.name } });
  _removePerson1(c, s, p, how);
};
// stories name the founders when they can
const _pickNames1 = pickNames;
pickNames = function (s, card) {
  const n = _pickNames1(s, card), el = castP(s, "elder"), kid = castP(s, "child"), rv = castP(s, "rival");
  if (el && n.a !== el.id) n.elder = el.id;
  if (kid && !isAdult(kid) && n.a !== kid.id && chance(s, 0.7)) n.kid = kid.id;
  if (rv && n.a !== rv.id && chance(s, 0.4)) n.b = rv.id;
  return n;
};
const _fillNames1 = fillNames;
fillNames = function (c, s, t, who) {
  who = Object.assign({}, who || {});
  const el = castP(s, "elder"); if (!who.elder && el) who.elder = el;
  const rv = castP(s, "rival");
  return _fillNames1(c, s, String(t || "").replace(/\{rival\}/g, rv ? rv.name : "{b}"), who);
};
// the paragraph on a chapter's page
function chapterStory(c, s, ch) {
  if (!ch || !ch.story) return "";
  const kid = castP(s, "child"), who = { kid: kid && !isAdult(kid) ? kid : null };
  const text = [].concat(ch.story).join(" ");
  return fillNames(c, s, text, who);
}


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

// ---- season cards: each season the player is dealt three cards and plays one ----
// A card does its thing at once (a building goes up, a party brings goods home), then the season plays out with the
// village's jobs filled in by the helper. The hand is dealt from what the village needs, its chapter goals, and a few
// wild cards, so there is always a real choice. Deterministic from the state's dice.
const PARTY = {
  wood:   { title: "Felling day", emoji: "🪓", per: { wood: 3 }, cap: 45, text: "Everyone heads into the trees for a day." },
  stone:  { title: "Quarry day", emoji: "⛏️", per: { stone: 2 }, cap: 30, text: "Everyone hauls stone down from the hills." },
  meat:   { title: "Hunting party", emoji: "🏹", per: { meat: 2, hides: 0.5 }, cap: 30, risk: 0.2, text: "The best hunters go out after deer." },
  fish:   { title: "Fishing trip", emoji: "🎣", per: { fish: 2.5 }, cap: 35, text: "Nets across the river at dawn.", noWinter: true },
  fruit:  { title: "Foraging trip", emoji: "🧺", per: { fruit: 2, herbs: 0.5 }, cap: 30, text: "Baskets out to the hedges and the woods.", noWinter: true },
  clay:   { title: "Dig for clay", emoji: "🟫", per: { clay: 1.5 }, cap: 20, text: "Spades down by the riverbank." },
};
const GOOD_PARTY = { wood: "wood", stone: "stone", meat: "meat", hides: "meat", fish: "fish", fruit: "fruit", herbs: "fruit", clay: "clay", grain: "meat", leather: "meat", coats: "meat" };
function partyGain(c, s, k) {
  const P = PARTY[k], n = adultsOf(s).filter(p => !p.sick).length, out = {};
  const m = dget(c, s, "gather", 1) * (1 - 0.1 * grim(c, s));
  for (const [g, x] of Object.entries(P.per)) out[g] = Math.max(1, Math.round(m * Math.min(Math.round(P.cap * x / Object.values(P.per)[0]), Math.round(x * n))));
  return out;
}
// a workshop working all night: up to 6 batches of the most useful recipe it has the goods for
const RUSH_PREF = ["coat_leather", "coat_cloth", "medicine", "tools", "iron", "firewood", "planks", "leather", "pots", "poultice", "cloth", "bread", "smoke_meat", "smoke_fish", "ale"];
function rushOut(c, s, t) {
  const b = s.blds.find(x => x.t === t && isDone(x)); if (!b) return null;
  const recs = (ix(c).recBy[t] || []).slice().sort((x, y) => (RUSH_PREF.indexOf(x.id) + 1 || 99) - (RUSH_PREF.indexOf(y.id) + 1 || 99));
  for (const r of recs) {
    let n = 6; for (const [g, q] of Object.entries(r.in)) n = Math.min(n, Math.floor((has(s, g) + 1e-9) / q));
    if (n > 0) return { r, n };
  }
  return null;
}
// what a card does, in words and numbers, for the screens (and whether it can be played now)
function cardInfo(c, s, cd) {
  const B = cd.t && ix(c).bld[cd.t];
  switch (cd.id) {
    case "build": {
      const d = B, ok = canPay(s, d.cost) && opensOk(c, s, d) && !!buildSpot(c, s, d);
      return { title: `Raise a ${d.name.toLowerCase()}`, emoji: d.emoji, pic: "bld." + d.id, cost: d.cost, gain: [d.does], why: cd.why || "", ok, no: !canPay(s, d.cost) ? "Not enough to pay for it" : !buildSpot(c, s, d) ? "No free spot: clear land first" : "" };
    }
    case "party": {
      const P = PARTY[cd.k], g = partyGain(c, s, cd.k);
      return { title: P.title, emoji: P.emoji, cost: {}, gains: g, gain: [P.text], risk: P.risk ? "1 in 5: someone is hurt" : "", why: cd.why || "", ok: !(P.noWinter && season(s) === 3), no: "Not in winter" };
    }
    case "rush": {
      const x = rushOut(c, s, cd.t);
      if (!x) return { title: `Night shift at the ${B.name.toLowerCase()}`, emoji: B.emoji, pic: "bld." + B.id, cost: {}, gain: ["Nothing to work with yet"], why: cd.why || "", ok: false, no: "It is missing what it needs" };
      const cost = {}, gains = {};
      for (const [g, q] of Object.entries(x.r.in)) cost[g] = q * x.n;
      for (const [g, q] of Object.entries(x.r.out)) gains[g] = q * x.n;
      return { title: `Night shift at the ${B.name.toLowerCase()}`, emoji: B.emoji, pic: "bld." + B.id, cost, gains, gain: [`${x.n} batches of ${x.r.name.toLowerCase()}, right now`], why: cd.why || "", ok: true };
    }
    case "clear": {
      const A = ix(c).area[cd.area];
      return { title: `Clear land in ${A.name}`, emoji: "🌲", cost: c.map.clear.cost, gain: ["2 more building spots, right away"], why: cd.why || "", ok: canPay(s, c.map.clear.cost) && areaOpen(c, s, cd.area) < c.map.maxPlots, no: "Not enough wood" };
    }
    case "feast": {
      const n = s.people.length;
      return { title: "Hold a feast", emoji: "🍗", cost: { grain: Math.min(n, Math.floor(has(s, "grain"))) || n }, gain: ["Everyone is happier for a year", "Unhappy people may stay instead of leaving", bedsTotal(c, s) - s.people.length >= 2 ? "Half the time, travellers smell it and a family stays" : "With 2 free beds, a passing family might stay"], why: cd.why || "", ok: has(s, "grain") >= n, no: `Needs ${n} grain` };
    }
    case "settlers": {
      return { title: "Send word over the pass", emoji: "🧳", cost: { grain: 15, tools: 1 }, gain: ["A new family arrives now: two more workers"], why: cd.why || "", ok: canPay(s, { grain: 15, tools: 1 }) && bedsTotal(c, s) - s.people.length >= 2, no: bedsTotal(c, s) - s.people.length < 2 ? "Needs 2 free beds" : "Needs 15 grain and 1 tool" };
    }
    case "rest": return { title: "A quiet season", emoji: "☀️", cost: {}, gain: ["Everyone gets on with their work", "Mood +1 this season"], why: "", ok: true };
  }
  return { title: cd.id, emoji: "❔", cost: {}, gain: [], ok: false };
}
function buildSpot(c, s, d) { for (const aid of d.areas) { const f = freePlots(c, s, aid); if (f.length) return { area: aid, plot: f[0] }; } return null; }
function playCard(c, s, cd) {
  const info = cardInfo(c, s, cd);
  if (!info.ok) throw rule(info.no || "That card cannot be played now.");
  const rep = [];
  switch (cd.id) {
    case "build": {
      const d = ix(c).bld[cd.t], sp = buildSpot(c, s, d);
      pay(s, d.cost);
      s.blds.push({ k: "b" + s.nextB++, t: d.id, area: sp.area, plot: sp.plot, bp: 0, age: 0, crop: d.id === "field" ? "grain" : undefined, r: undefined, q: 0, carry: 0 });
      s.stats.built[d.id] = (s.stats.built[d.id] || 0) + 1; fx(s, { k: "built", t: d.id });
      if (!s.stats.firstOf[d.id]) { s.stats.firstOf[d.id] = s.turn + 1; chron(s, `The first ${d.name.toLowerCase()} was raised.`, "build"); }
      rep.push(`The ${d.name.toLowerCase()} went up.`);
      break;
    }
    case "party": {
      const P = PARTY[cd.k];
      for (const [g, n] of Object.entries(partyGain(c, s, cd.k))) add(s, g, n);
      rep.push(`${P.title}: ${Object.entries(partyGain(c, s, cd.k)).map(([g, n]) => `+${n} ${ix(c).good[g].name.toLowerCase()}`).join(", ")}.`);
      if (P.risk && chance(s, P.risk)) { const p = pick(s, adultsOf(s)); if (p) { hurt(c, s, p, false); rep.push(`${p.name} was hurt on the hunt.`); } }
      break;
    }
    case "rush": {
      const x = rushOut(c, s, cd.t);
      for (const [g, q] of Object.entries(x.r.in)) add(s, g, -q * x.n);
      for (const [g, q] of Object.entries(x.r.out)) { add(s, g, q * x.n); s.stats.crafted[g] = s.turn; if (g === "planks") s.stats.planks += q * x.n; }
      rep.push(`A night shift at the ${ix(c).bld[cd.t].name.toLowerCase()}: ${Object.entries(x.r.out).map(([g, q]) => `+${q * x.n} ${ix(c).good[g].name.toLowerCase()}`).join(", ")}.`);
      break;
    }
    case "clear": pay(s, c.map.clear.cost); s.cleared[cd.area] = (s.cleared[cd.area] || 0) + 1; rep.push(`Land was cleared in ${ix(c).area[cd.area].name}.`); break;
    case "feast": { add(s, "grain", -s.people.length); for (const p of s.people) lift(s, p, 2, 4); fx(s, { k: "festival" }); rep.push("A feast on the green. Everyone is in good spirits.");
      if (bedsTotal(c, s) - s.people.length >= 2 && chance(s, 0.5)) { chapterGift(c, s, { reward: "Travellers smelled the feast and stayed.", gift: { families: [{ kids: 0 }] } }, null); rep.push("Travellers smelled the feast from the road, and a family stayed."); }
      break; }
    case "settlers": {
      pay(s, { grain: 15, tools: 1 });
      chapterGift(c, s, { reward: "A family answered your word and came over the pass.", gift: { families: [{ kids: 0 }] } }, null);
      rep.push("A new family has arrived."); fx(s, { k: "birth" });
      break;
    }
    case "rest": for (const p of s.people) lift(s, p, Math.max(p.lift || 0, 1), 1); rep.push("A quiet season."); break;
  }
  s.played = { card: cd, lines: rep };
  log(s, rep.join(" "), "card");
}
// what kind of card it is: shown on the card, and used to deal a mixed hand
const FOOD_PARTY = ["meat", "fish", "fruit"];
function cardRole(cd) {
  if (cd.id === "build" || cd.id === "clear") return "build";
  if (cd.id === "party") return FOOD_PARTY.includes(cd.k) ? "supply" : "material";
  if (cd.id === "rush" || cd.id === "retool" || cd.id === "organise") return "supply";
  if (cd.id === "gamble" || cd.id === "rare") return "chance";
  return "folk";
}
// deal three cards for the season ahead
function dealHand(c, s) {
  const v = Object.assign({}, s, { step: "plan" });
  let adv = [];
  try { v.forecast = forecast(c, s); adv = advice(c, v); } catch { adv = []; }
  const hand = [], keys = new Set(); let urg = false; const HN = s.config.pace === 2 ? 5 : 3;   // two-card seasons deal five
  let goal = false;   // a card that moves an open chapter goal along
  const push = (cd, why) => { const k = cd.id + ":" + (cd.t || cd.k || cd.area || ""); if (keys.has(k) || hand.length >= 10) return; const x = Object.assign({}, cd, why ? { why } : {}, urg ? { urgent: true } : {}, goal ? { goal: true } : {}); if (!cardInfo(c, s, x).ok) return; keys.add(k); hand.push(x); };
  // what the advice asks for, turned into cards
  for (const a of adv) {
    if (hand.length >= HN - 1) break;
    const g = a.go || {};
    urg = a.pri < 40; goal = a.pri >= 50 && a.pri < 60;
    if (a.card) push(a.card, a.why);
    if (g.build) push({ id: "build", t: g.build }, a.why);
    else if (g.clear) push({ id: "clear", area: g.clear }, a.why);
    else if (g.bld) { const b = s.blds.find(x => x.k === g.bld); if (b && bdef(c, b).kind === "shop") push({ id: "rush", t: b.t }, a.why); else if (b && GOOD_PARTY[Object.keys(c.cards.gather[b.t] ? c.cards.gather[b.t][0] : {})[0]]) push({ id: "party", k: GOOD_PARTY[Object.keys(c.cards.gather[b.t][0])[0]] }, a.why); }
    const m = /needs \d+ ([a-z ]+?) \(/.exec(a.why || "");
    if (m) { const gid = Object.keys(ix(c).good).find(k => ix(c).good[k].name.toLowerCase() === m[1]); if (gid && GOOD_PARTY[gid]) push({ id: "party", k: GOOD_PARTY[gid] }, a.why); }
  }
  goal = false;
  // food if it is getting low, firewood before winter
  const need = s.people.reduce((t, p) => t + eats(p), 0);
  urg = foodStock(c, s) < need * 1.2;
  if (foodStock(c, s) < need * 2) push({ id: "party", k: season(s) === 3 ? "meat" : chance(s, 0.5) ? "fish" : "fruit" }, "Food is getting low.");
  if (season(s) === 2 && hasBuilt(s, "woodshed")) push({ id: "rush", t: "woodshed" }, "Winter is next and burns the most firewood.");
  // wild cards
  const wild = shuffle(s, [{ id: "party", k: "wood" }, { id: "party", k: "stone" }, { id: "party", k: "meat" }, { id: "party", k: "fish" }, { id: "party", k: "fruit" },
    { id: "feast" }, { id: "settlers" }, ...(hasBuilt(s, "sawmill") ? [{ id: "rush", t: "sawmill" }] : []), ...(hasBuilt(s, "weaver") ? [{ id: "rush", t: "weaver" }] : [])]);
  urg = false;
  for (const w of wild) push(w, "");
  // a mixed hand: the most needed card, then one of each kind the hand is missing (build / supplies / people),
  // so there is always a real choice between growing, stocking up and looking after people
  { const pickd = hand.length ? [hand[0]] : [];
    for (const r of [["build"], ["supply", "material"], ["folk", "chance"]]) {
      if (pickd.some(x => r.includes(cardRole(x)))) continue;
      const x = hand.find(y => !pickd.includes(y) && r.includes(cardRole(y))); if (x) pickd.push(x);
    }
    for (const x of hand) if (pickd.length < HN && !pickd.includes(x)) pickd.push(x);
    hand.length = 0; hand.push(...pickd.slice(0, HN)); }
  if (hand.length < HN) hand.push({ id: "rest" });
  for (const k of ["wood", "stone", "fish", "meat"]) if (hand.length < HN && !keys.has("party:" + k)) hand.push({ id: "party", k });
  // the guide's pick is marked, then the hand is shuffled so the useful card is not always first
  // how loud the guide is depends on the difficulty: always, only when it matters, or only in the first year
  const gm = dget(c, s, "guide", "urgent"), first = year(s) === 1;
  const top = hand[0]; if (top && top.why && (gm === "always" || first || (gm === "urgent" && (top.urgent || top.goal)))) top.tip = true;
  hand.forEach((x, i) => { x.rank = i; });   // how much the village needs it (tests use this; the screen does not show it)
  s.hand = shuffle(s, hand.slice(0, HN));
}

// ---- rare cards, gambles, people, requests, the good-season streak ----
const RARE = {
  caravan: { title: "A merchant caravan", emoji: "🐪", cost: { grain: 10 }, gains: { tools: 4, coats: 3, medicine: 2 }, text: "A rich caravan has lost its way. They will trade well." },
  ruins:   { title: "Old ruins in the hills", emoji: "🏛️", cost: {}, gains: { stone: 25, planks: 10, iron: 3 }, text: "Someone found the walls of an older village. Good stone, and more." },
  harvest: { title: "Bumper crop", emoji: "🌾", cost: {}, gains: { grain: 30 }, text: "A sheltered field gives far more than anyone hoped.", noWinter: true },
  hoard:   { title: "A buried hoard", emoji: "💰", cost: {}, gains: { tools: 5, iron: 4 }, text: "Digging a cellar, someone strikes an old iron chest." },
  masons:  { title: "Wandering masons", emoji: "🧱", cost: { grain: 8 }, gains: { stone: 20, planks: 15 }, text: "Masons on the road offer a season of work for their keep." },
};
const GAMBLE = {
  explore: { title: "Explore the far valley", emoji: "🧭", odds: [[0.45, "find"], [0.3, "little"], [0.25, "hurt"]], text: "Send two of your best over the ridge." },
  deephunt: { title: "Hunt the great elk", emoji: "🦌", odds: [[0.6, "feast"], [0.4, "hurt"]], text: "A huge elk has been seen in the high woods." },
};
function personCard(c, s, cd) { return person(s, cd.p); }
function rareInfo(c, s, cd) {
  const R0 = RARE[cd.k];
  return { title: R0.title, emoji: R0.emoji, cost: R0.cost, gains: R0.gains, gain: [R0.text], why: "A rare card: it does not come often.", ok: canPay(s, R0.cost) && !(R0.noWinter && season(s) === 3), no: R0.noWinter && season(s) === 3 ? "Not in winter" : "Needs " + Object.entries(R0.cost).map(([g, n]) => `${n} ${ix(c).good[g].name.toLowerCase()}`).join(", "), rare: true };
}
const _cardInfo1 = cardInfo;
cardInfo = function (c, s, cd) {
  if (cd.id === "rare") return rareInfo(c, s, cd);
  if (cd.id === "gamble") {
    const G = GAMBLE[cd.k];
    const odds = cd.k === "explore" ? ["Roll 56+ (45%): ruins and finds: +15 stone, +3 tools, +6 herbs", "26–55: a few herbs", "25 or less: someone is hurt"] : ["Roll 41+ (60%): a feast: +30 meat, +6 hides", "40 or less: someone is badly hurt"];
    return { title: G.title, emoji: G.emoji, cost: {}, gain: [G.text], odds, why: "A gamble: the dice decide.", ok: adultsOf(s).filter(p => !p.sick && !p.hurt).length >= 3, no: "Needs 3 fit adults", gamble: true };
  }
  if (cd.id === "wed") {
    const a = person(s, cd.p), b = person(s, cd.q);
    return { title: a && b ? `${a.name} and ${b.name} want to marry` : "A wedding", emoji: "💍", face: a && a.face, face2: b && b.face, cost: { grain: 8 }, gain: ["A wedding feast: everyone happier", "A baby within a year (if there is a bed)"], why: "", ok: !!(a && b && !a.spouse && !b.spouse) && has(s, "grain") >= 8, no: "Needs 8 grain" };
  }
  if (cd.id === "apprentice") {
    const a = person(s, cd.p), sk = c.game.skills.find(k => k.id === cd.sk);
    return { title: a ? `${a.name} wants to learn ${sk.name.toLowerCase()}` : "An apprentice", emoji: "🎓", face: a && a.face, cost: { tools: 1 }, gain: [`${a ? a.name : "They"} gets 2 levels better at ${sk.name.toLowerCase()}`, "and loves the work"], why: "", ok: !!a && has(s, "tools") >= 1, no: "Needs 1 tool" };
  }
  if (cd.id === "cheer") {
    const a = person(s, cd.p);
    return { title: a ? `${a.name} is miserable` : "Someone is miserable", emoji: "🫂", face: a && a.face, cost: { grain: 4 }, gain: ["A day off and a good meal", `${a ? a.name : "They"} will be happier for a year, and will not leave`], why: "Unhappy people work slowly and may leave the valley.", ok: !!a && has(s, "grain") >= 4, no: "Needs 4 grain" };
  }
  if (cd.id === "bury") {
    const g = (s.graves || [])[cd.g];
    return { title: g ? `Bury ${g.first} properly` : "A burial", emoji: "🪦", face: g && g.face, cost: { wood: 6 }, gain: [g ? `${g.name}, ${g.age}, died ${g.why}.` : "", "A coffin, a grave by the stones, words said over it.", "The family can grieve, and everyone is a little steadier."], why: "Unburied grief lingers for a year.", ok: !!g && !g.buried && has(s, "wood") >= 6, no: "Needs 6 wood" };
  }
  if (cd.id === "tale") {
    const a = person(s, cd.p);
    return { title: a ? `${a.name}'s stories` : "An elder's stories", emoji: "📜", face: a && a.face, cost: {}, gain: ["The children gather round the fire", "Every child learns something useful (+1 skill)"], why: "", ok: !!a && s.people.some(p => !isAdult(p)), no: "No children to listen" };
  }
  return _cardInfo1(c, s, cd);
};
const _playCard1 = playCard;
playCard = function (c, s, cd) {
  const info = cardInfo(c, s, cd);
  if (!["rare", "gamble", "wed", "apprentice", "cheer", "tale", "bury"].includes(cd.id)) return _playCard1(c, s, cd);
  if (!info.ok) throw rule(info.no || "That card cannot be played now.");
  const rep = []; let roll = null;
  const fine = () => adultsOf(s).filter(p => !p.sick && !p.hurt);
  switch (cd.id) {
    case "rare": { const R0 = RARE[cd.k]; pay(s, R0.cost); for (const [g, n] of Object.entries(R0.gains)) add(s, g, n); rep.push(`${R0.title}: ${Object.entries(R0.gains).map(([g, n]) => `+${n} ${ix(c).good[g].name.toLowerCase()}`).join(", ")}.`); fx(s, { k: "milestone" }); break; }
    case "gamble": {
      const r = rnd(s); roll = 100 - Math.min(99, Math.floor(r * 100));   // high rolls are good: shown as 1-100
      const G = GAMBLE[cd.k]; let acc = 0, out = G.odds[G.odds.length - 1][1];
      for (const [p, o] of G.odds) { acc += p; if (r < acc) { out = o; break; } }
      const [a, b] = shuffle(s, fine());
      if (out === "find") { add(s, "stone", 15); add(s, "tools", 3); add(s, "herbs", 6); rep.push(`${a.name} and ${b.name} found old ruins over the ridge: +15 stone, +3 tools, +6 herbs!`); fx(s, { k: "milestone" }); }
      else if (out === "little") { add(s, "herbs", 4); rep.push(`${a.name} and ${b.name} came back with little more than herbs (+4).`); }
      else if (out === "feast") { add(s, "meat", 30); add(s, "hides", 6); for (const p of s.people) lift(s, p, 1, 1); rep.push(`${a.name} brought down the great elk: +30 meat, +6 hides, and a night of stories.`); fx(s, { k: "milestone" }); }
      else { hurt(c, s, a, out === "hurt" && cd.k === "deephunt"); rep.push(`It went badly: ${a.name} was ${cd.k === "deephunt" ? "badly " : ""}hurt.`); }
      s.lastRoll = { roll, out, good: out === "find" || out === "feast" };
      break;
    }
    case "wed": { const a = person(s, cd.p), b = person(s, cd.q); add(s, "grain", -8); marry(c, s, a, b, null); { const f = a.sex === "f" ? a : b.sex === "f" ? b : null; if (f) f.babyDue = s.turn + 2 + Math.floor(rnd(s) * 3); } for (const p of s.people) lift(s, p, 1, 2); rep.push(`${a.name} and ${b.name} were married, and the whole village danced.`); break; }
    case "apprentice": { const a = person(s, cd.p); add(s, "tools", -1); a.sk[cd.sk] = Math.min(5, (a.sk[cd.sk] || 0) + 2); a.calling = cd.sk; lift(s, a, 2, 4); rep.push(`${a.name} took up ${c.game.skills.find(k => k.id === cd.sk).name.toLowerCase()} and is already good at it.`); break; }
    case "cheer": { const a = person(s, cd.p); add(s, "grain", -4); lift(s, a, 4, 4); a.misery = 0; rep.push(`${a.name} had a day off and a good meal, and smiles again.`); break; }
    case "bury": { const g = s.graves[cd.g]; add(s, "wood", -6); g.buried = true; for (const p of s.people) { if (p.grief > 0) p.grief = Math.ceil(p.grief / 2); lift(s, p, 1, 2); } chron(s, `${g.name} was buried by the stones.`, "burial"); rep.push(`${g.first} was laid in the ground, and the village stood in the cold while words were said.`); break; }
    case "tale": { const a = person(s, cd.p); for (const k of s.people.filter(p => !isAdult(p))) { const sk = pick(s, SKILLS); k.sk[sk] = Math.min(5, (k.sk[sk] || 0) + 1); lift(s, k, 1, 2); } rep.push(`${a.name} told the old stories, and the children learned from them.`); break; }
  }
  s.played = { card: cd, lines: rep, roll, need: cd.id === "gamble" ? 101 - Math.round(GAMBLE[cd.k].odds[0][0] * 100) : null };
  log(s, rep.join(" "), "card");
};
// people cards: drawn from who is actually in the village
function peopleCards(c, s) {
  const out = [];
  (s.graves || []).forEach((g, i) => { if (!g.buried && s.turn - g.turn <= 2) out.push({ id: "bury", g: i, face: g.face }); });
  if (out.length) return out.slice(-1);   // a death comes first
  const wp = weddingPair(s); if (wp) out.push({ id: "wed", p: wp[0], q: wp[1] });
  const young = s.people.filter(p => isAdult(p) && p.age <= 26 && !p.sick);
  // (no one-person cards: the apprentice and 'someone is miserable' cards were dropped 2026-11-21, they wasted a card)
  if (false) {if (young.length) { const a = pick(s, young); const sk = pick(s, SKILLS.filter(k => (a.sk[k] || 0) < 4)); if (sk) out.push({ id: "apprentice", p: a.id, sk }); } }
  if (false) {const sad = s.people.filter(p => isAdult(p) && p.mood <= 4).sort((x, y) => x.mood - y.mood)[0]; if (sad) out.push({ id: "cheer", p: sad.id }); }
  const elder = s.people.filter(p => p.age >= 45).sort((x, y) => y.age - x.age)[0]; if (elder && s.people.filter(p => !isAdult(p)).length >= 2) out.push({ id: "tale", p: elder.id });
  return out;
}
// requests: one wish at a time, with a deadline and a reward
function newRequest(c, s) {
  const se = season(s), pop = s.people.length, need = s.people.reduce((t, p) => t + eats(p), 0);
  const opts = [];
  if (se <= 2) opts.push({ k: "fire", text: `Stack ${Math.ceil((forecast(c, s).winterFire || 20) * 1.3)} firewood before winter`, g: "firewood", n: Math.ceil((forecast(c, s).winterFire || 20) * 1.3), by: s.turn + (3 - se) });
  if (se <= 2) opts.push({ k: "food", text: `Have ${Math.ceil(need * 2.5)} food in store by winter`, g: "food", n: Math.ceil(need * 2.5), by: s.turn + (3 - se) });
  if (has(s, "coats") < pop + 2 && hasBuilt(s, "weaver")) opts.push({ k: "coats", text: `Have ${pop + 2} coats within a year`, g: "coats", n: pop + 2, by: s.turn + 4 });
  const nb = advice(c, Object.assign({}, s, { step: "plan", forecast: forecast(c, s) })).find(a => a.go && a.go.build);
  if (nb) opts.push({ k: "build", text: `Raise a ${ix(c).bld[nb.go.build].name.toLowerCase()} within 3 seasons`, t: nb.go.build, by: s.turn + 3 });
  opts.push({ k: "pop", text: `Grow to ${pop + 3} people within 2 years`, pop: pop + 3, by: s.turn + 8 });
  if (!opts.length) return null;
  const q = pick(s, opts);
  q.reward = pick(s, ["gold", "gold", "family", "goods"]);
  q.rewardText = q.reward === "gold" ? "a golden card next season" : q.reward === "family" ? "a new family" : "a cart of tools and coats";
  q.from = pick(s, ["The elders", "The families", "The council", "The old ones"]);
  return q;
}
function requestDone(c, s, q) {
  if (q.k === "build") return hasBuilt(s, q.t);
  if (q.k === "pop") return s.people.length >= q.pop;
  if (q.g === "food") return foodStock(c, s) >= q.n;
  return has(s, q.g) >= q.n;
}
function checkRequest(c, s) {
  const q = s.request, rep = s.report;
  if (q) {
    if (requestDone(c, s, q)) {
      if (q.reward === "gold") s.goldNext = true;
      else if (q.reward === "family") chapterGift(c, s, { reward: "Pleased, the elders sent for a family over the pass.", gift: { families: [{ kids: 1 }] } }, null);
      else { add(s, "tools", 3); add(s, "coats", 3); }
      rep.lines.push(`⭐ Request done: ${q.text}. Reward: ${q.rewardText}.`); chron(s, `The village did what was asked: ${q.text.toLowerCase()}.`, "request"); fx(s, { k: "milestone" });
      s.stats.requests = (s.stats.requests || 0) + 1; s.request = null; s.requestAt = s.turn;
    } else if (s.turn > q.by) {
      for (const p of s.people) lift(s, p, -1, 1);
      rep.lines.push(`The request was not met (${q.text.toLowerCase()}). People are disappointed.`); s.request = null; s.requestAt = s.turn;
    }
  }
  if (!s.request && s.turn >= 2 && s.turn - (s.requestAt || 0) >= 2) s.request = newRequest(c, s);
}
// the streak: seasons in a row with nobody hungry, cold or dead
function checkStreak(c, s) {
  const r = s.report;
  const good = !(r.short > 0) && !r.coldHomes && !r.deaths.length && !(r.coatsShort > 0);
  s.streak = good ? (s.streak || 0) + 1 : 0;
  if (good && s.streak === 3) r.lines.push("⭐ Three good seasons in a row: you get a fourth card while it lasts.");
  if (!good && r.turn > 0) r.lines.push("The good-season streak is broken.");
}
const _dealHand1 = dealHand;
dealHand = function (c, s) {
  _dealHand1(c, s);
  let hand = s.hand.slice();
  const tipIdx = hand.findIndex(x => x.tip);
  const replaceable = () => {
    const dup = i => hand.filter(x => cardRole(x) === cardRole(hand[i])).length > 1;
    for (const want of [i => dup(i), i => cardRole(hand[i]) === "folk", () => true]) for (let i = hand.length - 1; i >= 0; i--) if (i !== tipIdx && !hand[i].tip && want(i)) return i;
    return -1; };
  // a person card about half the time
  const pc = peopleCards(c, s).filter(x => cardInfo(c, s, x).ok);
  if (pc.length && (pc[0].id === "bury" || chance(s, 0.55))) { const i = replaceable(); if (i >= 0) hand[i] = pick(s, pc); }
  // a gamble now and then
  if (s.turn >= 2 && chance(s, 0.3)) { const g = { id: "gamble", k: season(s) === 3 || chance(s, 0.5) ? "deephunt" : "explore" }; if (cardInfo(c, s, g).ok) { const i = hand.findIndex((x, k) => !x.tip && !["wed", "apprentice", "cheer", "tale"].includes(x.id)); if (i >= 0) hand[i] = g; } }
  // a rare golden card: about 1 hand in 7, or as a reward
  if (s.goldNext || (s.turn >= 3 && chance(s, 0.14 * dget(c, s, "rare", 1)))) {
    const ks = shuffle(s, Object.keys(RARE)).filter(k => cardInfo(c, s, { id: "rare", k }).ok);
    if (ks.length) { const i = hand.findIndex(x => !x.tip); hand[i >= 0 ? i : hand.length - 1] = { id: "rare", k: ks[0] }; s.goldNext = false; }
  }
  // the streak's fourth card
  if ((s.streak || 0) >= 3) { const w = shuffle(s, [{ id: "party", k: "wood" }, { id: "party", k: "stone" }, { id: "party", k: "fish" }, { id: "feast" }, { id: "party", k: "meat" }]).find(x => cardInfo(c, s, x).ok && !hand.some(h => h.id === x.id && h.k === x.k)); if (w) hand.push(Object.assign({ bonus: true }, w)); }
  // there is always something you can do
  if (!hand.some(x => cardInfo(c, s, x).ok)) hand[hand.length - 1] = { id: "rest" };
  s.hand = hand;
};
function reroll(c, s) {
  if (s.rerollUsed === year(s)) throw rule("You have used this year's re-deal. It comes back in spring.");
  if (!s.hand || !s.hand.length) throw rule("There are no cards to re-deal.");
  s.rerollUsed = year(s); dealHand(c, s);
}

// ---- the comeback card: when the village is falling apart, a meeting round a great fire can hold it together ----
// Dealt (and marked) whenever the break-up warning is on or close, at most once a year. Stops people leaving
// for a year, lifts everyone, and if there are beds, a family hears of it and comes over the pass.
function breakupState(c, s) {
  const bu = dget(c, s, "breakup", 0), peak = Math.max(s.peak || 0, s.people.length);
  if (!bu || opt(c, s, "losing") === 1 || peak < 12) return null;
  const floor = Math.ceil(peak * bu);
  return { floor, n: s.people.length, peak, near: s.people.length - floor <= 2 || (s.crumble || 0) >= 1 };
}
const _cardInfo2 = cardInfo;
cardInfo = function (c, s, cd) {
  if (cd.id !== "rally") return _cardInfo2(c, s, cd);
  const free = bedsTotal(c, s) - s.people.length;
  return { title: "Hold the village together", emoji: "🔥", cost: { wood: 10 }, gain: ["A meeting round a great fire: everyone happier for a year", "Nobody leaves the valley for a year", free >= 2 ? "Word spreads: a family comes over the pass" : "Free 2 beds and a family will come too"], why: cd.why || "", ok: has(s, "wood") >= 10 && s.rallyYear !== year(s), no: s.rallyYear === year(s) ? "Once a year" : "Needs 10 wood" };
};
const _playCard2 = playCard;
playCard = function (c, s, cd) {
  if (cd.id !== "rally") return _playCard2(c, s, cd);
  const info = cardInfo(c, s, cd);
  if (!info.ok) throw rule(info.no || "That card cannot be played now.");
  const rep = [];
  pay(s, { wood: 10 }); s.rallyYear = year(s); s.noLeave = s.turn + 4;
  for (const p of s.people) { lift(s, p, 3, 4); p.misery = 0; p.refuse = 0; }
  rep.push("The whole village met round a great fire and swore to stay. Nobody will leave this year.");
  if (bedsTotal(c, s) - s.people.length >= 2) { chapterGift(c, s, { reward: "Word spread that the village stands together, and a family came over the pass.", gift: { families: [{ kids: 0 }] } }, null); rep.push("A family heard of it and came over the pass."); fx(s, { k: "birth" }); }
  fx(s, { k: "festival" });
  s.played = { card: cd, lines: rep };
  log(s, rep.join(" "), "card");
};
const _dealHand2 = dealHand;
dealHand = function (c, s) {
  _dealHand2(c, s);
  const b = breakupState(c, s);
  if (!b || !b.near || s.rallyYear === year(s) || !s.hand || s.hand.some(x => x.id === "rally")) return;
  const cd = { id: "rally", tip: true, urgent: true, why: `The village is falling apart: ${b.n} people, and it breaks up under ${b.floor}.` };
  for (const x of s.hand) delete x.tip;
  s.hand.pop(); s.hand.unshift(cd);   // first in the row, where it is seen
};

// ---- Harsh: the helper does less, so fixing the work shows up as cards (they cost the season's card) ----
const RETOOL_HL = /^recipe-(.+)$/;
const _cardInfo3 = cardInfo;
cardInfo = function (c, s, cd) {
  if (cd.id === "retool") {
    const b = s.blds.find(x => x.t === cd.t && isDone(x)), r = ix(c).rec[cd.r];
    return { title: `Retool the ${ix(c).bld[cd.t].name.toLowerCase()}`, emoji: "🔧", cost: {}, gain: [r ? `It makes ${r.name.toLowerCase()} from now on` : "", "Its workers carry straight on"], why: cd.why || "", ok: !!b && !!r && b.r !== cd.r, no: "Already done" };
  }
  if (cd.id === "organise") return { title: "Reorganise the work", emoji: "📋", cost: {}, gain: ["Everyone goes where they are needed most", "Every workshop and field set to what the village needs"], why: cd.why || "", ok: true };
  return _cardInfo3(c, s, cd);
};
const _playCard3 = playCard;
playCard = function (c, s, cd) {
  if (cd.id !== "retool" && cd.id !== "organise") return _playCard3(c, s, cd);
  const info = cardInfo(c, s, cd);
  if (!info.ok) throw rule(info.no || "That card cannot be played now.");
  const rep = [];
  if (cd.id === "retool") {
    for (const b of s.blds) if (b.t === cd.t && isDone(b)) { b.r = cd.r; b.q = 0; }
    rep.push(`The ${ix(c).bld[cd.t].name.toLowerCase()} now makes ${ix(c).rec[cd.r].name.toLowerCase()}.`);
  } else {
    const bp = botPlan(c, s, true);
    for (const [k, o] of Object.entries(bp.recipes || {})) { const b = bld(s, k); if (b) { b.r = o.r; b.q = o.q || 0; } }
    for (const [k, crop] of Object.entries(bp.crops || {})) { const b = bld(s, k); if (b && cropOk(c, s, crop)) b.crop = crop; }
    for (const p of s.people) if (bp.jobs[p.id] && canWork(p)) p.job = bp.jobs[p.id];
    rep.push("Everyone was sent where they are needed most.");
  }
  s.played = { card: cd, lines: rep };
  log(s, rep.join(" "), "card");
};
const _dealHand3 = dealHand;
dealHand = function (c, s) {
  _dealHand3(c, s);
  if (!s.hand || s.config.auto === false || dget(c, s, "helper", "full") === "full") return;
  let adv = [];
  try { const v = Object.assign({}, s, { step: "plan" }); v.forecast = forecast(c, s); adv = advice(c, v); } catch { adv = []; }
  const add1 = (cd, top) => {
    if (s.hand.some(x => x.id === cd.id && x.t === cd.t) || !cardInfo(c, s, cd).ok) return;
    let i = s.hand.findIndex(x => !x.tip && x.id !== "rally"); if (i < 0) i = s.hand.length - 1;
    if (s.hand[i] && s.hand[i].id === "rally") return;
    if (top && !s.hand.some(x => x.tip)) cd.tip = true;
    s.hand[i] = cd;
  };
  const a0 = adv.findIndex(a => a.go && a.go.bld && RETOOL_HL.test(a.go.hl || ""));
  if (a0 >= 0) { const a = adv[a0], b = bld(s, a.go.bld); if (b) add1({ id: "retool", t: b.t, r: RETOOL_HL.exec(a.go.hl)[1], why: a.why }, a0 === 0); }
  // people standing idle while work waits, or tips about who works where
  const idle = s.people.filter(p => canWork(p) && (!p.job || p.job === "idle")).length;
  const j0 = adv.findIndex(a => a.go && (a.go.tab === "work" || /^work-/.test(a.go.hl || "")));
  if (dget(c, s, "helper", "full") === "fill" && (j0 >= 0 || idle >= 3 || season(s) === 2)) add1({ id: "organise", why: j0 >= 0 ? adv[j0].why : idle >= 3 ? `${idle} people have no job.` : "Winter is coming: firewood and food first." }, j0 === 0);
};

// ---- builders eat: raising a building costs rations, so building every season drains the stores ----
// a chapter-goal building (hall, school, keep) is a whole-valley effort: on Gentle the neighbours feed its builders
const GOAL_BLD = { 3: ["hall", "school"], 4: ["keep"] };
const rations = (c, d, s) => Math.round(d.bp * dget(c, s, "rations", 0.5) * ((GOAL_BLD[s.chapter] || []).includes(d.id) ? (s.config.diff === "gentle" ? 0 : 1) : 1));
function eatRations(c, s, n) {
  for (const g of c.game.foods) { if (n <= 0) break; const t = Math.min(has(s, g), n); if (t > 0) { add(s, g, -t); n -= t; } }
}
const _cardInfo4 = cardInfo;
cardInfo = function (c, s, cd) {
  const info = _cardInfo4(c, s, cd);
  if (cd.id !== "build") return info;
  const d = ix(c).bld[cd.t]; if (!d) return info;
  const n = rations(c, d, s), short = foodStock(c, s) < n;
  return Object.assign({}, info, { rations: n, ok: info.ok && !short, no: info.ok && short ? `The builders need ${n} food` : info.no });
};
const _playCard4 = playCard;
playCard = function (c, s, cd) {
  const d = cd.id === "build" && ix(c).bld[cd.t], n = d ? rations(c, d, s) : 0;
  _playCard4(c, s, cd);
  if (n > 0) { eatRations(c, s, n); s.played.lines.push(`The builders ate ${n} food.`); }
};


// ---- monsters (2026-11-25): creatures from the wild parts of the valley ----
// Signs first (tracks, a missing goat, howling), then the creature itself: it shows on the map, lurks in its area and
// grows bolder each season it stays; autumn and winter nights are long, so it is stronger then. Each season it tests the
// village's ward: defence (guards, walls, tools, grown-ups) plus what works against its kind (hunters for beasts, charms
// for things of the dark, torches against all). Ward high enough: it slinks off. Too low: a night attack, a card with a
// choice under pressure (beacons, bar the doors, send the hunters, leave the stores out). Nobody is ever lost without a
// choice; a failed hunt can cost a founder. Gentle: weaker and rarer, and nobody can be lost in the first chapter.
// Short stories have one monster arc (the bog troll, climax in chapter 3); the long game ends with a wyvern boss whose
// defeat counts as the raid the last chapter asks for.
const MON = c => c.game.monsters || {};
const monOn = (c, s) => opt(c, s, "beasts") === 1 && !!c.game.monsters;
const monHero = s => { for (const role of ["rival", "elder", "child"]) { const p = castP(s, role); if (p && isAdult(p) && !p.sick && !p.hurt && p.age < 62) return p; } return null; };
function monStr(c, s, m) {
  const M = MON(c)[m.k];
  let st = (M.str + 1.2 * s.chapter + 0.25 * (year(s) - 1)) * dget(c, s, "monster", 1) + (m.bold || 0);
  if (season(s) >= 2) st *= M.night || 1.2;            // long nights
  if (m.boss) st *= 1.15;
  return Math.round(st * 10) / 10;
}
function monWard(c, s, m) {
  const M = MON(c)[m.k]; let w = defence(c, s);
  if (M.flies) { for (const b of s.blds) if (isDone(b) && b.t === "palisade") w -= bdef(c, b).def; if (hasBuilt(s, "tower")) w += 3; }
  if (M.beast) w += 1.5 * s.blds.filter(b => b.t === "hunter" && isDone(b)).reduce((t, b) => t + workersAt(s, b.k).filter(p => !p.sick).length, 0);
  if (M.dark) w += Math.min(4, Math.floor(has(s, "charms")));
  if ((m.torch || 0) > s.turn) w += M.fire || 4;
  return Math.round(w * 10) / 10;
}
const SEASON_NIGHT = ["spring", "summer", "autumn", "winter"];
const safeNow = (c, s) => s.config.diff === "gentle" && s.chapter === 0;   // Gentle, first chapter: nobody can be lost or hurt
function monLine(s, t) { if (s.report) s.report.lines.push("⚔️ " + t); }
function monCardBase(c, s, m, id, extra) {
  const M = MON(c)[m.k], card = Object.assign({ id, m: m.k, out: "", text: "", area: m.area }, extra || {});
  card.names = pickNames(s, card);
  const hero = monHero(s); if (hero) card.hero = hero.id;
  card.str = monStr(c, s, m); card.ward = monWard(c, s, m); card.tip = M.tip; card.boss = !!m.boss;
  return card;
}
// which monster may come now
function monPick(c, s) {
  if (s.config.mode === "short") return s.chapter >= 1 && s.chapter < 3 && !(s.monFate || {}).troll ? "troll" : null;
  const se = season(s);
  if (s.chapter === 4 && !(s.monFate || {}).wyvern && !(s.monSeen || {}).wyvern) return "wyvern";      // the boss of the last chapter
  const list = Object.entries(MON(c)).filter(([k, M]) => !M.boss && s.chapter >= M.chapter && (!M.seasons || M.seasons.includes(se)));
  if (!list.length) return null;
  return weighted(s, list.map(([k, M]) => [k, (M.weight || 1) * (s.chapter >= M.chapter + 2 ? 0.5 : 1)]));
}
// signs one season ahead, then the arrival (the first time each kind comes, it has a story card)
function monSpawn(c, s, cards) {
  if (!monOn(c, s) || s.turn < 3) return;
  s.monsters = s.monsters || [];
  if (s.omen) {
    const o = s.omen; s.omen = null;
    if (s.monsters.some(m => m.k === o.k)) return;
    const M = MON(c)[o.k], m = { k: o.k, area: o.area, since: s.turn, bold: 0, raids: 0, torch: 0, boss: !!M.boss || (s.config.mode === "short" && o.k === "troll") };
    s.monsters.push(m); s.monsterAt = s.turn;
    const first = !(s.monSeen || {})[o.k]; s.monSeen = Object.assign({}, s.monSeen, { [o.k]: s.turn });
    chron(s, first ? `${M.name} came out of ${ix(c).area[o.area].name}.` : `${M.name} came back.`, "monster");
    if (first) {
      const card = monCardBase(c, s, m, "monster", { choices: ["torches", "hunt", "wait"], first: true });
      card.story = fillNames(c, s, M.story.join("\n"), namesOf(s, card));
      card.labels = { hunt: card.hero ? `${person(s, card.hero).name} leads a hunt` : "Hunt it down", torches: `Torches all round (−${M.torchCost || 6} firewood)`, wait: "Bar the doors and wait" };
      card.sugg = monBotFirst(c, s, m, card); cards.push(card);
    } else monLine(s, `${M.emoji} ${M.back} Strength ${monStr(c, s, m)} against your ward ${monWard(c, s, m)}.`);
    return;
  }
  const cap = s.config.diff === "harsh" ? 2 : 1, boss = monPick(c, s) === "wyvern" && s.config.mode !== "short";
  if (s.monsters.length >= cap || (s.monsterAt && s.turn - s.monsterAt < (boss ? 2 : 4))) return;
  if (boss && s.monsters.length) return;
  const k = monPick(c, s); if (!k) return;
  const M = MON(c)[k];
  let p = [0.08, 0.12, 0.14, 0.16, 0.18][Math.min(4, s.chapter)] * dget(c, s, "monsterOdds", 1) * (season(s) === 3 ? 1.3 : 1);
  if (s.config.mode === "short") p = !(s.monSeen || {}).troll ? (s.turn >= 6 ? 0.45 : 0) : 0.2;
  if (M.boss) p = 1;
  if (!chance(s, p)) return;
  s.omen = { k, turn: s.turn, area: pick(s, M.areas) };
  monLine(s, `${M.emoji} ${fillNames(c, s, pick(s, M.signs), {})}`);
  s.monsterAt = s.turn;
}
// the hunt: the odds come from the ward against the monster's strength, plus a founder who leads it
function huntOdds(c, s, m, heroId) { const hero = heroId && person(s, heroId); return clamp(0.5 + (monWard(c, s, m) + (hero ? 3 : 0) - monStr(c, s, m)) * 0.07, 0.2, 0.9); }
function monGone(c, s, m, how, by) {
  const M = MON(c)[m.k]; s.monsters = (s.monsters || []).filter(x => x !== m);
  // its hunt and torch cards leave the hand with it
  if (s.hand) s.hand = s.hand.map(x => (x.id === "mhunt" || x.id === "mtorch") && x.m === m.k ? (["meat", "fish", "wood", "stone"].map(k => ({ id: "party", k })).find(p => !s.hand.some(y => y.id === "party" && y.k === p.k)) || { id: "rest" }) : x);
  s.monFate = Object.assign({}, s.monFate, { [m.k]: { how, turn: s.turn, by: by ? by.name : "" } });
  if (how === "slain" || how === "driven") {
    if (M.boss && s.chapter === 4) s.stats.repelled++;        // the wyvern beaten counts as the raid driven off
  }
  if (how === "slain") {
    s.stats.slain = (s.stats.slain || 0) + 1;
    for (const [g, n] of Object.entries(M.loot || {})) add(s, g, n);
    for (const p of s.people) lift(s, p, 1, 2);
    if (by && !tr(by, "timid") && !tr(by, "brave")) by.traits = by.traits.concat("brave");
    chron(s, `${by ? by.name + " led the hunt that killed" : "The village killed"} ${M.the}.`, "monster");
    fx(s, { k: "milestone" });
  } else if (how === "driven") chron(s, `${M.The} was driven off.`, "monster");
}
// someone taken in the night: a grave with a story
function taken(c, s, m, p) {
  const M = MON(c)[m.k], when = SEASON_NIGHT[season(s)];
  kill(c, s, p, `taken by ${M.the} on a ${when} night`);
  const g = (s.graves || [])[s.graves.length - 1]; if (g && g.id === p.id) g.story = fillNames(c, s, M.grave, { a: p });
  for (const q of s.people) lift(s, q, -1, 2);
}
function huntIt(c, s, m, heroId, rep, night) {
  const M = MON(c)[m.k], hero = heroId && person(s, heroId), odds = huntOdds(c, s, m, heroId);
  const r = rnd(s), roll = 100 - Math.min(99, Math.floor(r * 100));
  if (r < odds) { monGone(c, s, m, "slain", hero); rep.push(`${hero ? hero.name + " led the hunt. " : ""}${M.slain}`); return { roll, good: true, need: 101 - Math.round(odds * 100) }; }
  m.bold = (m.bold || 0) + 1;
  const p = safeNow(c, s) ? null : (hero && chance(s, 0.6) ? hero : someone(s, q => isAdult(q) && !q.sick && !q.hurt));
  const gap = monStr(c, s, m) - monWard(c, s, m);
  if (p && night && gap > 2 && chance(s, dget(c, s, "taken", 0.15))) { rep.push(`The hunt went wrong in the dark. ${p.name} did not come back.`); taken(c, s, m, p); }
  else { if (p) hurt(c, s, p, false); rep.push(`The hunt failed: ${M.the} got away${p ? `, and ${p.name} was hurt` : ""}. It is bolder now.`); }
  return { roll, good: false, need: 101 - Math.round(odds * 100) };
}
function monSteal(c, s, m, mult) {
  const M = MON(c)[m.k], share = (s.config.diff === "gentle" ? 0.06 : 0.14) * (M.steals || 1) * mult, cap = Math.round((8 + 5 * s.chapter) * mult);
  let left = cap; const lost = {};
  for (const list of [M.takes || c.game.foods, c.game.foods]) {
    for (const g of list) { if (left <= 0) break; const n = Math.min(left, Math.floor(has(s, g) * share)); if (n > 0) { add(s, g, -n); lost[g] = (lost[g] || 0) + n; left -= n; } }
    if (Object.keys(lost).length) break;
  }
  return lost;
}
// each season: every monster tests the village. Strong enough: it slinks off. Not: a night attack card.
function monTurn(c, s, cards) {
  if (!monOn(c, s)) { s.monsters = []; s.omen = null; return; }
  for (const m of (s.monsters || []).slice()) {
    const M = MON(c)[m.k];
    if (m.since === s.turn) continue;
    if (s.config.mode === "short" && s.chapter >= 3) { monGone(c, s, m, "gone"); monLine(s, `${M.emoji} ${M.leaves}`); continue; }
    const str = monStr(c, s, m), ward = monWard(c, s, m);
    if (M.dark && has(s, "charms") >= 1) add(s, "charms", -1);
    if (ward >= str && !m.boss) { monGone(c, s, m, "driven"); monLine(s, `${M.emoji} ${M.driven} (your ward ${ward} against its ${str})`); for (const p of s.people) lift(s, p, 1, 1); continue; }
    if (m.raids >= (M.stay || 2) + (m.boss ? 1 : 0)) { monGone(c, s, m, "left"); monLine(s, `${M.emoji} ${M.leaves}`); continue; }
    m.raids++; s.nights = (s.nights || 0) + 1;
    const card = monCardBase(c, s, m, "monster", { night: true, choices: ["beacons", "bar", "hunters", "stores"] });
    card.story = fillNames(c, s, (m.boss && M.bossAttack ? M.bossAttack : M.attack || []).join("\n"), namesOf(s, card));
    card.labels = { beacons: `Light the beacons (−8 firewood)`, bar: "Bar the doors", hunters: card.hero ? `Send the hunters: ${person(s, card.hero).name} leads` : "Send the hunters", stores: "Leave the stores out for it" };
    card.sugg = monBotNight(c, s, m, card); cards.push(card);
  }
}
// how the helper (and the 👉 on the card) would answer
function monBotFirst(c, s, m) { const M = MON(c)[m.k]; return huntOdds(c, s, m, monHero(s) && monHero(s).id) >= 0.7 ? "hunt" : has(s, "firewood") >= (M.torchCost || 6) + 10 ? "torches" : "wait"; }
function monBotNight(c, s, m) {
  const str = monStr(c, s, m), ward = monWard(c, s, m), hero = monHero(s);
  if (has(s, "firewood") >= 16 && ward + 6 >= str) return "beacons";
  if (huntOdds(c, s, m, hero && hero.id) >= 0.7) return "hunters";
  if (!m.boss && foodStock(c, s) > s.people.length * 4) return "stores";
  if (m.boss && huntOdds(c, s, m, hero && hero.id) >= 0.45) return "hunters";
  return "bar";
}
const _botChoiceM = botChoice;
botChoice = function (c, s) { if (s.card && s.card.id === "monster" && s.card.sugg) return s.card.sugg; return _botChoiceM(c, s); };
// hook into the season: after the usual events are drawn, monsters test the village and new ones show their signs
const _startEvents1 = startEvents;
startEvents = function (c, s) {
  _startEvents1(c, s);
  if (s.over) return;
  const cards = [];
  monTurn(c, s, cards); monSpawn(c, s, cards);
  if (cards.length) {
    s.cards = cards.concat(s.cards); s.card = s.cards[0]; s.step = "event"; fx(s, { k: "card", id: "monster" });
    dealHand(c, s);
  }
};
const _resolveEvent3 = resolveEvent;
resolveEvent = function (c, s, card, k) {
  if (card.id !== "monster") return _resolveEvent3(c, s, card, k);
  const m = (s.monsters || []).find(x => x.k === card.m), M = MON(c)[card.m] || {}, rep = [];
  if (!m) { card.out = "It had already gone."; return; }
  const after = key => { const a = (M.after || {})[key]; if (a) card.after = fillNames(c, s, [].concat(a).join("\n"), namesOf(s, card)); };
  if (k === "hunt" || k === "hunters") { const r = huntIt(c, s, m, card.hero, rep, k === "hunters"); after(r.good ? "slain" : "failed"); card.roll = r.roll; card.good = r.good; }
  else if (k === "torches") {
    const n = Math.min(M.torchCost || 6, Math.floor(has(s, "firewood")));
    if (n < (M.torchCost || 6) / 2) { rep.push(`There was not enough firewood for torches. Doors barred instead. ${M.The} is still out there.`); after("wait"); }
    else { add(s, "firewood", -n); m.torch = s.turn + 3; rep.push(`Torches burn round the village for three seasons (−${n} firewood): +${M.fire || 4} ward.`); after("torches"); }
  } else if (k === "wait") { rep.push(`Doors barred. ${M.The} is still out there.`); after("wait"); }
  else if (k === "beacons") {
    const n = Math.min(8, Math.floor(has(s, "firewood"))); add(s, "firewood", -n);
    const ward = monWard(c, s, m) + (M.fire || 4) * (n / 8) + 2, str = monStr(c, s, m);
    if (ward >= str) { monGone(c, s, m, "driven"); rep.push(`The beacons blazed all night (−${n} firewood). ${M.driven}`); after("beacons"); }
    else { const lost = monSteal(c, s, m, 0.5); m.bold++; rep.push(`The beacons were not enough (${Math.round(ward)} against ${str}). It ${M.verb} and took ${lostText(c, lost)}.`); after("bar"); }
  } else if (k === "bar") {
    const lost = monSteal(c, s, m, 1.3); m.bold++;
    for (const p of s.people) lift(s, p, -1, 1);
    const gap = monStr(c, s, m) - monWard(c, s, m), p = !safeNow(c, s) && gap > 3 && chance(s, 0.3) ? someone(s, q => isAdult(q) && !q.sick && !q.hurt) : null;
    if (p && gap > 4 && chance(s, dget(c, s, "taken", 0.15) * 2)) { rep.push(`In the dark, ${p.name} went out to the animals and did not come back.`); taken(c, s, m, p); }
    else if (p) hurt(c, s, p, false);
    rep.push(`Nobody slept. By morning it had taken ${lostText(c, lost)}${p && s.people.includes(p) ? `, and ${p.name} was hurt going out to the animals` : ""}.`); after("bar");
  } else if (k === "stores") {
    const lost = monSteal(c, s, m, 2.2); monGone(c, s, m, "fed");
    rep.push(`Food left out on the green: ${lostText(c, lost)}. It ate, and went back to ${ix(c).area[m.area].name}.`); after("stores");
  }
  card.out = rep.join(" "); log(s, card.out, "event");
};
// the season cards: while a monster is about, the hand offers a hunt (and sometimes torches)
const _cardInfoM = cardInfo;
cardInfo = function (c, s, cd) {
  if (cd.id !== "mhunt" && cd.id !== "mtorch") return _cardInfoM(c, s, cd);
  const m = (s.monsters || []).find(x => x.k === cd.m), M = MON(c)[cd.m] || { name: "creature", the: "the creature", emoji: "👹" };
  if (cd.id === "mtorch") return { title: `Torches against ${M.the}`, emoji: "🔥", cost: { firewood: M.torchCost || 6 }, gain: [`Torches burn all round for three seasons: +${M.fire || 4} ward`], why: M.tip, ok: !!m && has(s, "firewood") >= (M.torchCost || 6), no: m ? `Needs ${M.torchCost || 6} firewood` : "It has gone", monster: true };
  const hero = cd.hero && person(s, cd.hero), odds = m ? huntOdds(c, s, m, cd.hero) : 0, need = 101 - Math.round(odds * 100);
  return { title: hero ? `${hero.name} hunts ${M.the}` : `Hunt ${M.the}`, emoji: M.emoji, cost: {}, gain: [hero ? `${hero.name}, one of the founders, leads the hunt (+3)` : "The best hands go after it"],
    odds: m ? [`Roll ${need}+ (${Math.round(odds * 100)}%): it is killed${M.loot ? ", with " + Object.entries(M.loot).map(([g, n]) => `${n} ${ix(c).good[g].name.toLowerCase()}`).join(", ") : ""}`, `Otherwise it gets away bolder${safeNow(c, s) ? "" : " and someone may be hurt"}`] : [],
    why: M.tip, ok: !!m && adultsOf(s).filter(p => !p.sick && !p.hurt).length >= 2, no: m ? "Needs 2 fit adults" : "It has gone", gamble: true, monster: true };
};
const _playCardM = playCard;
playCard = function (c, s, cd) {
  if (cd.id !== "mhunt" && cd.id !== "mtorch") return _playCardM(c, s, cd);
  const info = cardInfo(c, s, cd); if (!info.ok) throw rule(info.no || "That card cannot be played now.");
  const m = s.monsters.find(x => x.k === cd.m), M = MON(c)[cd.m], rep = []; let r = null;
  if (cd.id === "mtorch") { add(s, "firewood", -(M.torchCost || 6)); m.torch = s.turn + 3; rep.push(`Torches burn round ${s.config.name}. ${M.The} keeps to the dark.`); }
  else r = huntIt(c, s, m, cd.hero, rep, false);
  s.played = { card: cd, lines: rep, roll: r ? r.roll : null, need: r ? r.need : null }; if (r) s.lastRoll = { roll: r.roll, good: r.good };
  log(s, rep.join(" "), "card");
};
const _dealHandM = dealHand;
dealHand = function (c, s) {
  _dealHandM(c, s);
  const m = (s.monsters || [])[0]; if (!m || !s.hand) return;
  const M = MON(c)[m.k], hero = monHero(s), urgent = m.raids > 0 || m.boss;
  const hunt = { id: "mhunt", m: m.k, hero: hero ? hero.id : null, why: M.tip, urgent };
  if (!cardInfo(c, s, hunt).ok) return;
  const free = i => !s.hand[i].tip && s.hand[i].id !== "rally";
  let i = s.hand.map((x, j) => j).reverse().find(j => free(j) && ["folk", "chance"].includes(cardRole(s.hand[j])));
  if (i == null) i = s.hand.map((x, j) => j).reverse().find(free);
  if (i == null) return;
  s.hand[i] = Object.assign(hunt, { rank: s.hand[i].rank });
  // the 👉 goes on the hunt only when it is likely to work and nothing more urgent is marked
  if (huntOdds(c, s, m, hunt.hero) >= 0.65 && !s.hand.some(x => x.tip && x.urgent)) { for (const x of s.hand) delete x.tip; s.hand[i].tip = true; }
  if (has(s, "firewood") >= 20 && (m.torch || 0) <= s.turn && chance(s, 0.5)) { const t = { id: "mtorch", m: m.k, why: M.tip }; const j = s.hand.map((x, j2) => j2).reverse().find(j2 => j2 !== i && free(j2) && cardRole(s.hand[j2]) !== "build"); if (j != null && cardInfo(c, s, t).ok) s.hand[j] = Object.assign(t, { rank: s.hand[j].rank }); }
};
// the helper puts people on guard while a monster is stronger than the village's ward
const _botPlanM = botPlan;
botPlan = function (c, s0, onlyJobs) {
  const plan = _botPlanM(c, s0, onlyJobs);
  const m = (s0.monsters || [])[0]; if (!m || !monOn(c, s0)) return plan;
  const gap = monStr(c, s0, m) - monWard(c, s0, m); if (gap <= 0) return plan;
  const n = Math.min(3, Math.ceil(gap / 1.25)), ids = Object.keys(plan.jobs).filter(id => { const p = person(s0, id); return p && isAdult(p) && !p.sick && !tr(p, "timid") && !["build", "heal", "guard"].includes(plan.jobs[id]); });
  for (const id of ids.slice(-n)) plan.jobs[id] = "guard";
  // charms from the apothecary against things of the dark (once medicine for the chapter is made)
  if (MON(c)[m.k].dark && has(s0, "charms") < 3 && (s0.chapter !== 2 || madeSince(s0, "medicine"))) for (const b of s0.blds.filter(b => b.t === "apothecary" && isDone(b))) plan.recipes[b.k] = { r: "charms", q: 0 };
  return plan;
};
// "Do this next": what works against the monster about now
const _adviceM = advice;
advice = function (c, s) {
  const out = _adviceM(c, s), m = (s && s.monsters || [])[0];
  if (!m || !s || s.step !== "plan" || !monOn(c, s)) return out;
  const M = MON(c)[m.k], str = monStr(c, s, m), ward = monWard(c, s, m);
  if (ward >= str) return out;
  const a = { text: `Deal with ${M.the}`, why: `Strength ${str} against your ward ${ward}. ${M.tip}`, go: null, pri: m.raids ? 8 : 38, monster: m.k };
  const i = out.findIndex(x => x.pri > a.pri); out.splice(i < 0 ? out.length : i, 0, a);
  return out;
};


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


R._ = { rule, ix, opt, applyPlan, resolveSeason, doWork, upkeep, assignHomes, forecast, chapterProgress, raidStrength, botPlan };
// helpers for the screens (they are given a view, which has the same shape as the state)
R.ui = { ix, opt, year, season, isAdult, canWork, HELPER, workMult, skillLevel, jobSkill, bedsTotal, defence, opensOk, areaOpen, plotFree, freePlots, clearingIn, capacity, workersAt,
  bdef, isDone, hasBuilt, storeCap, storeUsed, cropOk, tradeRates, value, foodStock, eats, person, fullName, chapterProgress, forecast, applyPlan, clone, SKILLS, ADULT, ELDER };
R.ui.advice = advice;
R.ui.monStr = monStr; R.ui.monWard = monWard; R.ui.huntOdds = huntOdds;
R.ui.homeBonus = homeBonus; R.ui.storeBonus = storeBonus; R.ui.posOf = posOf;
R.ui.cardInfo = cardInfo; R.ui.cardRole = cardRole;
R.ui.score = scoreOf; R.ui.medal = medalOf;
// preview a plan on a copy of a view: returns { v, error }
R.ui.withPlan = function (c, view, plan) {
  const s = clone(view); s.rng = 1; s.fx = []; s.log = s.log || []; s.chron = s.chron || [];
  try { applyPlan(c, s, plan); } catch (e) { if (e && e.rule) return { v: view, error: e.message }; throw e; }
  s.forecast = forecast(c, s); s.beds = bedsTotal(c, s); s.defence = defence(c, s); s.storeUsed = r2(storeUsed(c, s));
  return { v: s, error: null };
};
root.EmberRules = R;
if (typeof module === "object" && module) module.exports = R;
})(typeof window !== "undefined" ? window : globalThis);
