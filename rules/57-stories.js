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
