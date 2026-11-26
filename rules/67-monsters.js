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
