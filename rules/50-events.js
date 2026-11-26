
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
