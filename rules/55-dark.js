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
