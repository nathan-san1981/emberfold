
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
