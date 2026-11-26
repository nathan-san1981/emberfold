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
