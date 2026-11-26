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

