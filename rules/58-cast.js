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
