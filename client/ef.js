/* Emberfold: the screens. Phone first. The player edits a plan for the coming season (jobs, buildings, recipes, trades);
   every change is previewed by running the rules on a copy, and "End season" sends the whole plan as one move.
   Practice villages run the rules right here and are saved in this browser; online villages go through the table. */
(function () {
"use strict";
const R = window.EmberRules, U = R.ui;
const BASE = window.EF_BASE || "/modules/emberfold/client/";
const SAVE = "ef1.save", SET = "ef1.set";
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
const EF = window.EF = { R, C: null, S: null, V: null, PV: null, plan: null, api: null, host: null, practice: false, page: "title", tab: "season",
  sheet: null, queue: [], art: {}, filter: "all", setup: null, set: Object.assign({ big: false, hints: true }, store.get(SET, {})), hl: null };
const C = () => EF.C;
const SEASONS = ["Spring", "Summer", "Autumn", "Winter"];
const SND = () => window.EFSound || null;
const snd = (f, ...a) => { try { const S0 = SND(); if (S0 && S0[f]) S0[f](...a); } catch {} };

// ---- pictures ----
const artSrc = id => (EF.art[id] ? BASE + EF.art[id] : "");
const pic = (id, emoji, cls) => { const src = artSrc(id); return `<span class="pic ${cls || ""}">${src ? `<img alt="" loading="lazy" src="${src}">` : `<i>${emoji || "❔"}</i>`}</span>`; };
const good = g => U.ix(C()).good[g];
const gname = g => (good(g) ? good(g).name : g === "herd" ? "A herd of goats" : g.startsWith("seed.") ? (g === "seed.veg" ? "Vegetable seed" : "Flax seed") : g);
const goodPic = (g, cls) => pic("good." + g, good(g) ? good(g).emoji : "🌱", cls);
const bd = t => U.ix(C()).bld[t];
const bldPic = (t, cls) => pic("bld." + t, bd(t) ? bd(t).emoji : "🪓", cls);
const face = (p, cls) => pic(p.face, U.isAdult(p) ? "🧑" : "🧒", "face " + (cls || ""));
const n0 = x => Math.floor((x || 0) + 1e-6);
const sgn = x => (x > 0 ? "+" : "") + (Math.abs(x) >= 10 ? Math.round(x) : Math.round(x * 10) / 10);

// game events -> sounds (ef-sound.js knows the clip names)
function soundFor(e) {
  switch (e.k) {
    case "built": return "build"; case "trade": return "trade"; case "death": return "bell"; case "birth": return "birth"; case "wedding": return "wedding";
    case "raid": return "raid"; case "fire": return "fire"; case "festival": return "wedding"; case "chapter": return "chapter"; case "milestone": return "milestone";
    case "lost": return "lost"; case "left": return "door";
    case "card": { const ev = U.ix(C()).ev[e.id]; if (!ev) return null; if (e.id === "wolves") return "wolves"; if (e.id === "storm") return "storm"; if (e.id === "fever" || e.id === "cough") return "cough";
      if (e.id === "hardwinter") return "winterwind"; return ev.kind === "threat" ? "bad" : ev.kind === "good" ? "good" : null; }
  }
  return null;
}

// ---- the plan and its preview ----
const emptyPlan = () => ({ jobs: {}, build: [], clear: [], recipes: {}, crops: {}, demolish: [], trade: null });
function preview() {
  if (!EF.V || EF.V.step === "setup" || EF.V.over) { EF.PV = EF.V; EF.planErr = null; return; }
  const r = U.withPlan(C(), EF.V, packPlan());
  EF.PV = r.v; EF.planErr = r.error;
}
function packPlan() {
  const p = EF.plan, o = {};
  for (const k of ["jobs", "recipes", "crops"]) if (Object.keys(p[k]).length) o[k] = p[k];
  for (const k of ["build", "clear", "demolish"]) if (p[k].length) o[k] = p[k];
  if (p.trade && (Object.keys(p.trade.give).length || Object.keys(p.trade.get).length)) o.trade = p.trade;
  return o;
}
function change(f) {
  const before = JSON.stringify(EF.plan);
  f(EF.plan);
  const r = U.withPlan(C(), EF.V, packPlan());
  if (r.error) { EF.plan = JSON.parse(before); toast(r.error, true); render(); return false; }
  EF.PV = r.v; EF.planErr = null;
  if (EF.practice) store.set(SAVE + ".plan", EF.plan);
  render();
  return true;
}
function toast(m, bad) {
  if (EF.api && EF.api.toast) return EF.api.toast(m, bad);
  const t = document.createElement("div"); t.className = "ef-toast" + (bad ? " bad" : ""); t.textContent = m;
  (EF.host || document.body).appendChild(t); setTimeout(() => t.remove(), 2600);
}

// ---- sending moves ----
EF.send = async function (a) {
  if (EF.busy) return false;
  if (EF.practice) {
    try { EF.S = R.apply(EF.C, EF.S, a, "A"); }
    catch (e) { if (e && e.rule) { toast(e.message, true); return false; } oops("season", e); return false; }
    if (!store.set(SAVE, EF.S)) toast("This browser could not save the village. It is too full.", true);
    gotView(R.view(EF.C, EF.S, "A"));
    return true;
  }
  EF.busy = true; render();
  let r; try { r = await EF.api.send(a); } catch { r = { ok: false, error: "Could not reach the table." }; }
  EF.busy = false;
  if (!r || !r.ok) { toast((r && r.error) || "That did not work.", true); render(); return false; }
  return true;
};
function gotView(v) {
  const prev = EF.V;
  EF.V = v;
  if (prev && v.n !== prev.n) {
    for (const e of v.fx || []) { const k = soundFor(e); if (k) snd("fx", k); }
    if (prev.turn !== v.turn) {             // a season went by
      EF.plan = emptyPlan(); store.del(SAVE + ".plan"); EF.pick = null; EF.tab = cardMode(v) || v.step === "event" ? "season" : EF.tab;
      const tot = x => ({ food: U.foodStock(C(), x), firewood: x.goods.firewood || 0, wood: x.goods.wood || 0, stone: x.goods.stone || 0, tools: x.goods.tools || 0, coats: x.goods.coats || 0, medicine: x.goods.medicine || 0, people: x.people.length });
      const a0 = tot(prev), a1 = tot(v); EF.pendingFlash = {}; for (const k in a1) { const d = Math.round(a1[k] - a0[k]); if (d) EF.pendingFlash[k] = d; }
      EF.queue = [];
      if (cardMode(v) && prev.turn > 0) {
        // card mode: no pop-ups for quiet news; it goes in the "Last season" strip on the Season tab
        EF.last = { turn: v.turn, seen: (v.seen || []).slice() }; EF.revealT = Date.now();
        const r = v.report || {}, big = (r.deaths || []).length || (r.lines || []).some(l => /^Chapter done/.test(l));
        if (big && v.report) EF.queue.push({ kind: "report" });
      } else {
        EF.last = null;
        for (const card of v.seen || []) EF.queue.push({ kind: "card", card });
        if (v.report) EF.queue.push({ kind: "report" });
      }
    } else if (prev.step === "event") {
      const last = (v.seen || [])[v.seen.length - 1];
      if (last && last.chose) EF.queue.unshift({ kind: "card", card: last });
    }
    if (v.result && !prev.result) {
      EF.queue.push({ kind: "result" });
      if (v.result.score > best()) store.set(SAVE + ".best", v.result.score);
      const rank = { bronze: 1, silver: 2, gold: 3 }, md = v.result.medal, bm = store.get(SAVE + ".medal", "");
      if (md && (rank[md] || 0) > (rank[bm] || 0)) store.set(SAVE + ".medal", md);
    }
    if (v.over) { store.del(SAVE); store.del(SAVE + ".plan"); }
  }
  if (!EF.plan) EF.plan = (EF.practice && store.get(SAVE + ".plan", null)) || emptyPlan();
  preview();
  if (EF.planErr) { EF.plan = emptyPlan(); preview(); }
  render();
}

// =============================================================== title
function titleScreen() {
  const save = store.get(SAVE, null), can = save && save.v === 1 && !save.over && save.step !== "setup";
  return `<div class="ef-title">${artSrc("scene.title") ? `<img class="ef-titlepic" alt="" src="${artSrc("scene.title")}">` : ""}
    <h1>Emberfold</h1><p class="sub">A handful of settlers, one cart, a cold valley. Each season you play one card and live with what follows: hunger, fever, raiders, and choices nobody should have to make. Not everyone will see the spring. Get them through the first winter, then build something that lasts.</p>
    <div class="col">${can ? `<button class="btn gold big" data-a="continue">Continue ${esc(save.config.name)} <small>${SEASONS[save.turn % 4]}, year ${1 + Math.floor(save.turn / 4)} · ${save.people.length} people${save.config.mode === "challenge" ? " · challenge" : ""}</small></button>` : ""}
    <button class="btn ${can ? "" : "gold big"}" data-a="newVillage">New village</button>
    <button class="btn" data-a="rules">How to play</button></div>
    ${best() ? `<p class="note">Best challenge score on this device: <b>${best()}</b>${MEDALS[store.get(SAVE + ".medal", "")] ? ` · best medal ${MEDALS[store.get(SAVE + ".medal", "")]}` : ""}</p>` : ""}
    ${EF.practice ? `<p class="note">This is a try-out village saved in this browser only. Clearing the browser loses it.</p>` : ""}</div>`;
}
const best = () => store.get(SAVE + ".best", 0);
EF.on = {};
EF.on.newVillage = () => {
  const save = store.get(SAVE, null);
  if (save && !save.over && save.step !== "setup" && !confirm(`Start a new village? ${save.config.name} will be lost.`)) return;
  const a = new Uint32Array(1); try { crypto.getRandomValues(a); } catch { a[0] = Date.now(); }
  EF.S = R.newGame(EF.C, a[0] | 0); EF.S = R.apply(EF.C, EF.S, { type: "join" }, "A");
  EF.page = "game"; EF.V = null; EF.plan = emptyPlan(); EF.queue = []; EF.setup = null; EF.tab = "season"; EF.pick = null;
  gotView(R.view(EF.C, EF.S, "A"));
};
EF.on.continue = () => { const s = store.get(SAVE, null); if (!s) return; EF.S = s; EF.page = "game"; EF.tab = "season"; EF.pick = null; EF.V = null; EF.plan = null; EF.queue = []; gotView(R.view(EF.C, EF.S, "A")); };
EF.on.home = () => { EF.page = "title"; EF.sheet = null; render(); };

// =============================================================== setup: the village rules
const LEAN = { S: ["Story", "st"], H: ["Homestead", "hm"], N: ["Either", "nt"] };
function setupScreen() {
  const g = C().game;
  if (!EF.setup) EF.setup = { name: "Emberfold", mode: "endless", preset: "balanced", diff: "standard", opts: R.presetOpts(C(), "balanced"), open: false };
  const st = EF.setup, full = Object.assign({}, st.opts), L = R.lean(C(), full);
  const presets = Object.entries(g.presets).map(([id, p]) => `<button class="preset ${st.preset === id ? "on" : ""}" data-a="preset" data-id="${id}"><b>${esc(p.name)}</b><span>${esc(p.desc)}</span><em class="lean ${id === "storyteller" ? "st" : id === "homesteader" ? "hm" : "nt"}">${id === "storyteller" ? "Leans Story" : id === "homesteader" ? "Leans Homestead" : "Even"}</em></button>`).join("");
  const groups = {};
  for (const o of g.options) (groups[o.group] = groups[o.group] || []).push(o);
  const optRows = Object.entries(groups).map(([gname2, list]) => `<h3>${esc(gname2)}</h3>` + list.map(o => {
    const v = full[o.id] == null ? o.def : full[o.id];
    return `<div class="opt"><div class="opt-h"><b>${esc(o.name)}</b>${g.fixedOptions.includes(o.id) ? `<small>set once</small>` : ""}<p>${esc(o.help)}</p></div><div class="chips">${o.choices.map((ch, i) => `<button class="chip ${i === v ? "on" : ""}" data-a="setOpt" data-id="${o.id}" data-v="${i}">${esc(ch.label)} <em class="lean ${LEAN[ch.lean][1]}">${LEAN[ch.lean][0]}</em></button>`).join("")}</div></div>`;
  }).join("")).join("");
  const mode = (id, title, text) => `<button class="preset mode ${st.mode === id ? "on" : ""}" data-a="mode" data-id="${id}"><b>${title}</b><span>${text}</span></button>`;
  return `<div class="ef-setup">
    ${artSrc("scene.founding") ? `<img class="hero" alt="" src="${artSrc("scene.founding")}">` : ""}
    <h2>A new village</h2>
    <label class="field">Name of the village <input data-in="vname" maxlength="30" value="${esc(st.name)}"></label>
    <h3>How do you want to play?</h3>
    <div class="presets">${mode("endless", "🔥 Endless", "No time limit. Five chapters guide you, then the village is yours to grow for as long as you like.")}
      ${mode("challenge", `🏆 Challenge`, `Finish all five chapters within ${R.CHALLENGE_YEARS} years for 🥉 bronze. 🥈 Silver: by year 10 with 35 people. 🥇 Gold: by year 9 with 38 people and nobody starved.`)}</div>
    <h3>How forgiving?</h3>
    <div class="chips">${Object.entries(g.difficulty).map(([id, d]) => `<button class="chip ${st.diff === id ? "on" : ""}" data-a="diff" data-id="${id}">${esc(d.name)}</button>`).join("")}</div>
    <p class="note">${st.diff === "gentle" ? "A fuller cart, milder winters, fewer threats. The helper runs every job and workshop for you, and the 👉 suggested card is always marked. Good for a first village." : st.diff === "harsh" ? "A thin cart, cruel winters, stronger raiders. The helper moves people between jobs, but what each workshop makes is up to you (tap it, or play a 🔧 Retool card). Lose 3 in 10 of your people and the village can break up." : "The usual valley. The helper runs jobs and workshops for you. Each year is a little harder than the last, and if you lose 4 in 10 of your people the village can break up."}</p>
    <div class="row end"><button class="btn" data-a="home">Back</button><button class="btn gold big" data-a="found">Found ${esc(st.name || "the village")}</button></div>
    <details ${st.open ? "open" : ""} data-tog="open"><summary>More choices: the kind of game and all 30 rules</summary>
      <div class="presets">${presets}</div>
      ${meter(L)}
      <p class="note">Each choice says which way it leans. <b class="lean st">Story</b> is more about the people and the trouble that finds them (more like RimWorld). <b class="lean hm">Homestead</b> is more about the seasons, planning and stores (more like Banished).</p>
      ${optRows}</details></div>`;
}
EF.on.mode = d => { EF.setup.mode = d.id; render(); };
function meter(L) {
  return `<div class="meter"><span class="lean st">Story ${L.story}</span><div class="bar"><i style="left:${100 - L.pct}%"></i></div><span class="lean hm">${L.home} Homestead</span></div>
    <p class="note center">${L.pct >= 60 ? "Leans Story: more people, more surprises, more trouble." : L.pct <= 40 ? "Leans Homestead: calmer, more planning, harder winters." : "In between: a bit of both."}</p>`;
}
EF.on.preset = d => { EF.setup.preset = d.id; EF.setup.opts = R.presetOpts(C(), d.id); render(); };
EF.on.diff = d => { EF.setup.diff = d.id; render(); };
EF.on.setOpt = d => { EF.setup.opts[d.id] = +d.v; EF.setup.preset = "custom"; render(); };
EF.on.found = async () => {
  const st = EF.setup;
  const ok = await EF.send({ type: "found", name: st.name, mode: st.mode, preset: C().game.presets[st.preset] ? st.preset : "balanced", diff: st.diff, opts: st.opts });
  if (ok) { EF.queue.push({ kind: "welcome" }); EF.tab = "season"; render(); }
};

// =============================================================== the game
function gameScreen() {
  const v = EF.PV;
  if (v.step === "setup") return setupScreen();
  const tabs = [["season", "🃏", "Season"], ["valley", "🏞️", "Valley"], ["people", "👪", "People"], ["work", "🔨", "Work"], ["stores", "📦", "Stores"], ["book", "📖", "Book"]];
  const body = v.over ? overScreen() : EF.tab === "season" ? seasonTab() : EF.tab === "people" ? peopleTab() : EF.tab === "work" ? workTab() : EF.tab === "stores" ? storesTab() : EF.tab === "book" ? bookTab() : valleyTab();
  return `<div class="ef-game">${topBar()}<main class="ef-body">${body}</main>
    ${v.over || EF.tab === "season" ? "" : nextBar()}${v.over || (EF.tab === "season" && cardMode(v)) ? "" : endBar()}
    <nav class="ef-tabs">${tabs.map(([id, ic, nm]) => `<button class="${EF.tab === id ? "on" : ""}" data-a="tab" data-id="${id}"><i>${ic}</i>${nm}</button>`).join("")}</nav></div>`;
}
// the break-up rule (Standard and Harsh): below a share of the biggest the village has been, two seasons running, it is lost
function helperNote(v) {
  if (v.config.auto === false) return "";
  const h = (C().game.difficulty[v.config.diff] || {}).helper || "full";
  return h === "fill" ? " <b>On Harsh the helper only finds work for people with none.</b> Move people and set workshops here yourself (free), or play a 📋 Reorganise or 🔧 Retool card." : h === "plain" ? " The helper moves people between jobs each season; <b>what each workshop makes is up to you</b>: tap a workshop to change it, or play a 🔧 Retool card." : " The helper fills jobs and runs the workshops each season unless you set them yourself.";
}
function breakup(v) {
  const d = C().game.difficulty[v.config.diff] || {}, bu = d.breakup || 0, peak = Math.max(v.peak || 0, v.people.length);
  if (!bu || (v.config.opts || {}).losing === 1 || peak < 12) return null;
  const floor = Math.ceil(peak * bu), n = v.people.length;
  return { floor, n, peak, crumble: v.crumble || 0, gap: n - floor, near: n < floor || n - floor <= 2 };
}
function breakupHTML(v) {
  const b = breakup(v); if (!b || !b.near) return "";
  if (b.crumble >= 1 || b.n < b.floor) return `<div class="bu bad">⚠️ <b>${esc(v.config.name)} is falling apart.</b> ${b.n} people left of ${b.peak}. ${b.crumble >= 2 ? `<b>This is the last season</b> to get back to <b>${b.floor}</b>` : `Get back to <b>${b.floor}</b> within two seasons`}, or the last families give up and leave. Play the 🔥 <b>Hold the village together</b> card if you have it; new families and weddings count too.</div>`;
  return `<div class="bu">😟 <b>Careful.</b> ${b.n} people, and ${esc(v.config.name)} starts to fall apart under ${b.floor}. ${b.gap === 0 ? "One more loss" : b.gap === 1 ? "Two more losses" : "Three more losses"} and the families will start talking about leaving.</div>`;
}
function topBar() {
  const v = EF.PV, f = v.forecast || {}, G = v.goods;
  const food = U.foodStock(C(), v), need = f.need || 1;
  const F = EF.flash || {};
  const fly = k => F[k] ? `<em class="fly ${F[k] > 0 ? "up" : "down"}">${F[k] > 0 ? "+" : ""}${F[k]}</em>` : "";
  const warn = (bad, s, k) => `<span class="res ${bad ? "warn" : ""}">${s}${k ? fly(k) : ""}</span>`;
  return `<header class="ef-top"><div class="t1"><b>${esc(v.config.name)}</b><span class="when">${SEASONS[v.season]}, year ${v.year}${v.config.mode === "challenge" && !v.result ? `/${v.config.years}` : ""}</span><span class="res0 ${(breakup(v) || {}).near ? "bad" : ""}">👪 ${v.people.length}${fly("people")}</span>${v.config.mode === "challenge" ? `<span class="chal" data-a="tab" data-id="book">${v.result ? (v.result.won ? "🏆 " : "⌛ ") + v.result.score : `Ch ${Math.min(5, v.chapter + 1)}/5`}</span>` : ""}
      <button class="ic" data-a="sound" title="Sound">♪</button><button class="ic" data-a="menu" title="Menu">☰</button></div>
    <div class="t2" data-a="tab" data-id="stores">${warn(food / need < 1.5, `🍞 ${n0(food)}`, "food")}${warn(n0(G.firewood) < (f.winterFire || 0) && v.season >= 1, `🔥 ${n0(G.firewood)}`, "firewood")}
      ${warn(false, `🪵 ${n0(G.wood)}`, "wood")}${warn(false, `🪨 ${n0(G.stone)}`, "stone")}${warn(n0(G.tools) < v.people.filter(U.isAdult).length / 2, `🔨 ${n0(G.tools)}`, "tools")}
      ${warn(n0(G.coats) < v.people.length, `🧥 ${n0(G.coats)}`, "coats")}${warn(false, `🧪 ${n0(G.medicine)}`, "medicine")}</div></header>`;
}
function warnings(v) {
  const f = v.forecast || {}, out = [];
  if (f.short > 0) out.push(`Food will run short this season (${n0(f.ate)} of ${f.need} needed).`);
  else if (f.foodSeasons < 2) out.push(`Food is low: about ${Math.max(0, Math.floor(f.foodSeasons))} season${Math.floor(f.foodSeasons) === 1 ? "" : "s"} left in store.`);
  if (f.coldHomes) out.push(`${f.coldHomes} home${f.coldHomes > 1 ? "s" : ""} will run out of firewood.`);
  else if (v.season === 2 && n0(v.goods.firewood) + (f.delta.firewood || 0) < f.winterFire) out.push(`Winter is next: you need about ${Math.ceil(f.winterFire)} firewood.`);
  if (v.season === 3 && f.coatsShort) out.push(`${f.coatsShort} people have no coat for the winter.`);
  if (v.season === 2 && n0(v.goods.coats) < v.people.length) out.push(`Winter is next and there are only ${n0(v.goods.coats)} coats for ${v.people.length} people.`);
  if (f.homeless) out.push(`${f.homeless} people have no bed.`);
  const auto = v.config.auto !== false;
  const idle = auto ? 0 : v.people.filter(p => U.canWork(p) && p.job === "idle" && !p.sick).length;
  if (idle) out.push(`${idle} ${idle === 1 ? "person has" : "people have"} no job.`);
  if (!auto && v.blds.some(b => b.bp > 0) && !v.people.some(p => p.job === "build")) out.push("Nobody is building, so new buildings will not go up.");
  if (f.toolCover < 1 && U.opt(C(), v, "gear") === 1) out.push("Not enough tools: workers without one get half as much done.");
  for (const t of new Set(f.idleShops || [])) out.push(`The ${bd(t).name.toLowerCase()} is missing what it needs.`);
  if (f.lostOver) out.push(`The stores are over full: about ${Math.round(f.lostOver)} goods will be lost.`);
  return out;
}
function endBar() {
  const v = EF.PV;
  if (v.step === "event") return `<div class="ef-end"><button class="btn gold big" data-a="showCard">An event needs your answer</button></div>`;
  const w = warnings(v);
  if (cardMode(v)) return `<div class="ef-end">${w.length ? `<button class="warnbtn" data-a="sheet" data-id="warn">⚠️ ${w.length}</button>` : ""}<button class="btn gold big" data-a="tab" data-id="season" data-hl="end">🃏 Back to the season cards</button></div>`;
  return `<div class="ef-end">${w.length ? `<button class="warnbtn" data-a="sheet" data-id="warn">⚠️ ${w.length}</button>` : `<span class="ok">✓ Ready</span>`}
    <button class="btn gold big" data-a="endAsk" data-hl="end" ${EF.busy ? "disabled" : ""}>End ${SEASONS[v.season].toLowerCase()}</button></div>`;
}
// ---- the season cards ----
const cardMode = v => v && v.config.auto !== false && Array.isArray(v.hand) && v.hand.length;
function goodChip(g, n, cls) { const G = good(g); return `<span class="gch ${cls || ""}">${G ? G.emoji : ""} ${cls === "cost" ? "−" : "+"}${Math.round(n)} ${esc(G ? G.name.toLowerCase() : g)}</span>`; }
function cardHTMLs(v) {
  const key = v.turn + ":" + JSON.stringify(v.hand), deal = EF.dealtKey !== key; EF.dealtKey = key;
  const who = id => v.people.find(p => p.id === id);
  return v.hand.map((cd, i) => {
    const info = U.cardInfo(C(), v, cd), on = EF.pick === i;
    const cost = Object.entries(info.cost || {}).filter(([, n]) => n > 0).map(([g, n]) => goodChip(g, n, "cost" + (n0(v.goods[g]) < n ? " short" : ""))).join("");
    const gains = Object.entries(info.gains || {}).map(([g, n]) => goodChip(g, n, "gain")).join("");
    const ration = info.rations ? `<span class="gch cost ${U.foodStock(C(), v) < info.rations ? "short" : ""}">🍞 −${info.rations} food</span>` : "";
    const role = U.cardRole ? U.cardRole(cd) : "", ROLE = { build: "🏗️ build", supply: "🍞 supplies", material: "🪵 materials" };
    const pa = cd.p ? who(cd.p) : cd.face ? { face: cd.face, age: 40 } : null, pb = cd.q && who(cd.q);
    const art = pa ? `<span class="faces">${face(pa)}${pb ? face(pb) : ""}</span>` : info.pic && artSrc(info.pic) ? `<img alt="" src="${artSrc(info.pic)}">` : `<i>${info.emoji || "🃏"}</i>`;
    const kind = info.rare ? "rare" : info.gamble ? "gamble" : cd.id === "bury" ? "folk grave" : pa ? "folk" : cd.bonus ? "bonus" : "";
    const tag = info.rare ? `<em class="ktag rare">✨ rare</em>` : info.gamble ? `<em class="ktag gamble">🎲 gamble</em>` : cd.id === "bury" ? `<em class="ktag folk">🕯️ the dead</em>` : pa ? `<em class="ktag folk">👪 your people</em>` : cd.bonus ? `<em class="ktag bonus">🔥 streak card</em>` : "";
    return `<button class="scard ${kind} ${on ? "on" : ""} ${info.ok ? "" : "no"} ${deal ? "deal" : ""}" style="--d:${i * 110}ms" data-a="pick" data-i="${i}" ${info.ok ? "" : "disabled"}>
      <span class="sart">${art}</span><span class="sbody"><b>${esc(info.title)}</b>
      <span class="tags">${tag}${!tag && ROLE[role] ? `<em class="ktag role ${role}">${ROLE[role]}</em>` : ""}${cd.tip && EF.set.hints !== false ? `<em class="sugg-tag">👉 suggested</em>` : ""}</span>
      <span class="chips2">${cost}${ration}${gains}</span>
      ${(info.gain || []).map(x => `<span class="sline">${esc(x)}</span>`).join("")}
      ${(info.odds || []).length ? `<span class="odds">${info.odds.map(o => `<span>${esc(o)}</span>`).join("")}</span>` : ""}
      ${info.risk ? `<span class="srisk">⚠️ ${esc(info.risk)}</span>` : ""}
      ${info.why ? `<span class="swhy">${esc(info.why)}</span>` : ""}
      ${info.ok ? "" : `<span class="srisk">${esc(info.no || "Not now")}</span>`}</span></button>`;
  }).join("");
}
function lastSeasonHTML(v) {
  const L = EF.last, r = v.report; if (!L || L.turn !== v.turn || !r) return "";
  const evName = id => (U.ix(C()).ev[id] || {}).name || "";
  const items = [];
  if (r.played) {
    const roll = r.played.roll;
    items.push(`<div class="reveal ${roll ? (v.lastRoll && v.lastRoll.good ? "good" : "bad") : ""} ${Date.now() - EF.revealT < 1500 ? "anim" : ""}">${roll ? `<span class="dice">🎲<b>${roll}</b>${r.played.need ? `<small>needed ${r.played.need}+</small>` : ""}</span>` : "<span class='dice'>🃏</span>"}<span>${esc(r.played.lines.join(" "))}</span></div>`);
  }
  const ev = L.seen.filter(cd => cd.id !== "quiet" && evName(cd.id)).map(cd => `<li><b>${esc(evName(cd.id))}.</b> ${esc(cd.out || cd.text)}</li>`);
  const news = [];
  if (r.short > 0) news.push(`<li class="bad">${Math.ceil(r.short)} food short: ${r.hungry} went hungry.</li>`);
  if (r.coldHomes) news.push(`<li class="bad">${r.coldHomes} home${r.coldHomes > 1 ? "s" : ""} went cold.</li>`);
  if (r.coatsShort) news.push(`<li class="bad">${r.coatsShort} had no coat.</li>`);
  for (const g of (v.graves || []).filter(g => g.turn === r.turn)) news.push(`<li class="bad">🕯️ ${esc(g.name)}, ${g.age}, died ${esc(g.why)}.</li>`);
  if (r.built.length) news.push(`<li>🏠 Finished: ${r.built.map(t => esc(bd(t).name)).join(", ")}.</li>`);
  if (r.births.length) news.push(`<li>👶 Born: ${r.births.map(esc).join(", ")}.</li>`);
  if (r.left.length) news.push(`<li class="bad">🚶 Left: ${r.left.map(esc).join(", ")}.</li>`);
  for (const l of r.lines) if (/^(⭐|🔥|The request|The good-season|A relief|Chapter)/.test(l)) news.push(`<li>${esc(l)}</li>`);
  const st = (r.stories || [])[0]; if (st) news.push(`<li><i>${esc(st)}</i></li>`);
  const se = SEASONS[r.turn % 4].toLowerCase();
  return `<div class="card last"><div class="lhead"><b>Last ${se}</b><button class="link" data-a="fullReport">Full report ▸</button></div>${items.join("")}<ul>${ev.concat(news).join("") || `<li>A quiet season. Everyone ate${r.burnt >= 1 ? " and kept warm" : ""}.</li>`}</ul></div>`;
}
function requestHTML(v) {
  const q = v.request; if (!q) return "";
  return `<div class="req ${q.done ? "done" : ""}"><span class="rq">📜</span><span><b>${esc(q.from)} ask:</b> ${esc(q.text)}.<br><small>${q.done ? "✅ Done: the reward comes at the end of this season." : `${q.left} season${q.left === 1 ? "" : "s"} left`} · Reward: ${esc(q.rewardText)}</small></span></div>`;
}
function villageStrip(v) {
  const r = v.report || {}, fresh = new Set(EF.last && EF.last.turn === v.turn ? r.built || [] : []);
  const counts = {}; for (const b of v.blds) if (!(b.bp > 0)) counts[b.t] = (counts[b.t] || 0) + 1;
  const order = Object.keys(counts).sort((a, b) => (fresh.has(b) ? 1 : 0) - (fresh.has(a) ? 1 : 0));
  return `<div class="vstrip" data-a="tab" data-id="valley" title="See the valley">${order.map(t => `<span class="vb ${fresh.has(t) ? "new" : ""}">${bldPic(t)}${counts[t] > 1 ? `<small>${counts[t]}</small>` : ""}</span>`).join("")}${(v.graves || []).length ? `<span class="gr">🪦 ${v.graves.length}</span>` : ""}</div>`;
}
function seasonTab() {
  const v = EF.PV, se = SEASONS[v.season].toLowerCase();
  if (v.step === "event") return `<div class="stage">${lastSeasonHTML(v)}<p class="note center">An event needs your answer first.</p><div class="col"><button class="btn gold big" data-a="showCard">See the event</button></div></div>`;
  if (!cardMode(v)) return `<div class="stage"><h2>${SEASONS[v.season]}, year ${v.year}</h2><p class="note">Season cards start next season. For now, plan on the other tabs or just end the season.</p></div>`;
  const sel = EF.pick, w = warnings(v).slice(0, 2);
  const picked = sel != null && v.hand[sel] ? U.cardInfo(C(), v, v.hand[sel]) : null;
  const streak = v.streak || 0;
  return `<div class="stage">
    ${villageStrip(v)}
    ${lastSeasonHTML(v)}
    <div class="shead"><h2>${SEASONS[v.season]}, year ${v.year}${v.config.mode === "challenge" ? ` <small>of ${v.config.years}</small>` : ""}</h2>
      ${streak ? `<span class="streak ${streak >= 3 ? "hot" : ""}" title="Good seasons in a row">🔥 ${streak}${streak < 3 ? `/3` : ""}</span>` : ""}</div>
    ${breakupHTML(v)}${requestHTML(v)}
    <p class="note">${v.turn <= 1 ? "Pick one card. It happens at once, then the season plays out while your people do their jobs." : `Pick a card for this ${se}.`}${streak > 0 && streak < 3 ? ` ${3 - streak} more good season${3 - streak > 1 ? "s" : ""} (nobody hungry, cold or dead) earns a fourth card.` : ""}</p>
    <div class="scards">${cardHTMLs(v)}</div>
    <div class="playrow">${picked ? `<button class="btn gold big" data-a="play" ${EF.busy ? "disabled" : ""}>Play “${esc(picked.title)}” and end ${se}</button>` : `<button class="btn big" disabled>Tap a card</button>`}
      ${v.hand.some(cd => U.cardInfo(C(), v, cd).ok) ? "" : `<button class="btn big" data-a="passSeason">Let the ${se} pass</button>`}
      ${v.canRedeal ? `<button class="btn small redeal" data-a="redeal" ${EF.busy ? "disabled" : ""}>🔄 New cards (once a year)</button>` : `<small class="note">You used this year's new cards. They come back in spring.</small>`}</div>
    ${w.length ? `<div class="card warnmini"><b>Coming up</b><ul>${w.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
    <div class="card">${chapterCard(true)}</div>
    <p class="center"><button class="link" data-a="tab" data-id="valley">See the valley and manage the village yourself ▸</button></p></div>`;
}
EF.on.passSeason = async () => { snd("fx", "endseason"); await EF.send(Object.assign({ type: "season" }, packPlan())); };
EF.on.redeal = async () => { snd("ui", "open"); EF.pick = null; await EF.send({ type: "redeal" }); };
EF.on.fullReport = () => { EF.queue.push({ kind: "report" }); snd("ui", "open"); render(); };
EF.on.pick = d => { EF.pick = +d.i; snd("ui", "tap"); render(); };
EF.on.play = async () => {
  if (EF.pick == null) return;
  snd("fx", "endseason");
  const ok = await EF.send(Object.assign({ type: "season", card: EF.pick }, packPlan()));
  if (ok) EF.pick = null; else render();
};
// ---- "Do this next" ----
function nextBar() {
  const v = EF.PV;
  if (v.step !== "plan" || EF.set.hints === false) return "";
  const list = U.advice(C(), v), a = list[0]; if (!a) return "";
  if (cardMode(v) && a.go && a.go.end) return "";
  const first = v.turn < 4;                 // the first year: the guide is louder
  return `<div class="ef-next ${first ? "first" : ""}"><div><b>👉 ${esc(a.text)}</b><span>${esc(a.why || "")}</span></div>
    ${a.go ? `<button class="btn sm ${first ? "gold" : ""}" data-a="go">${a.go.end ? "Where?" : "Show me"}</button>` : ""}${list.length > 1 ? `<button class="more" data-a="sheet" data-id="next" title="More suggestions">+${list.length - 1}</button>` : ""}</div>`;
}
EF.on.go = d => {
  const list = U.advice(C(), EF.PV), a = (d && d.i != null ? list[+d.i] : list[0]); if (!a || !a.go) return;
  const g = a.go; EF.sheet = null;
  if (g.build) { EF.tab = "valley"; EF.sheet = { id: "build", area: g.area, plot: String(g.plot) }; EF.hl = "place-" + g.build; }
  else if (g.clear) { EF.tab = "valley"; EF.hl = "clear-" + g.clear; }
  else if (g.bld) { EF.sheet = { id: "bld", k: g.bld }; EF.hl = g.hl; }
  else if (g.tab) { EF.tab = g.tab; EF.hl = g.hl; }
  else if (g.end) EF.hl = "end";
  snd("ui", "open"); render();
};
function nextSheet() {
  const list = U.advice(C(), EF.PV);
  return `<h3>Suggestions</h3><p class="note">Most useful first. You do not have to follow them.</p><div class="col">${list.map((a, i) => `<div class="sugg"><div><b>${esc(a.text)}</b><span>${esc(a.why || "")}</span></div>${a.go ? `<button class="btn sm" data-a="go" data-i="${i}">Show me</button>` : ""}</div>`).join("")}</div>`;
}
// ---- the end of a challenge ----
const MEDALS = { gold: "🥇 Gold", silver: "🥈 Silver", bronze: "🥉 Bronze" };
function medalNext(v) {
  const r = v.result, yrs = r.turn / 4, starved = (v.graves || []).filter(g => /hunger/.test(g.why)).length;
  if (r.medal === "gold") return "The best there is.";
  const need = [];
  if (yrs > 9) need.push("finish by year 9"); if (v.people.length < 38) need.push(`have 38 people (you had ${v.people.length})`); if (starved) need.push(`let nobody starve (${starved} did)`);
  return `For gold: ${need.join(", ")}.`;
}
function resultHTML() {
  const v = EF.PV, r = v.result, sc = U.score(C(), v), b = best();
  return `<div class="ef-card"><div class="cd ${r.won ? "good" : "report"}">${artSrc(r.won ? "scene.summer" : "scene.winter") ? `<img alt="" src="${artSrc(r.won ? "scene.summer" : "scene.winter")}">` : ""}<div class="cb">
    <small>The challenge</small><h2>${r.won ? `${esc(v.config.name)} is a real village!` : `${v.config.years} years have passed`}</h2>
    ${r.won && r.medal ? `<p class="medal">${MEDALS[r.medal]}</p>` : ""}
    <p>${r.won ? `All five chapters done in ${Math.floor(r.turn / 4)} years and ${r.turn % 4} seasons. ${(v.graves || []).length ? `${v.graves.length} lie in the graveyard.` : "Nobody died."}` : `${v.chapter} of 5 chapters done. The village carries on, but the score is set.`}</p>
    ${r.won ? `<p class="note">${esc(medalNext(v))}</p>` : ""}
    <table class="score">${sc.parts.filter(x => x[1]).map(([n, k, w]) => `<tr><td>${esc(n)}</td><td>${k} × ${w}</td><td>${k * w}</td></tr>`).join("")}<tr class="tot"><td>Score</td><td></td><td>${r.score}</td></tr></table>
    ${b && b > r.score ? `<p class="note">Your best on this device is ${b}.</p>` : `<p class="note">${b ? "A new best on this device!" : "Your first challenge score on this device."}</p>`}
    </div><div class="cf col"><button class="btn gold big" data-a="nextQ">Keep playing</button>${EF.practice ? `<button class="btn" data-a="newVillage">A new village</button>` : ""}</div></div></div>`;
}
function overScreen() {
  const v = EF.PV;
  return `<div class="ef-over">${artSrc("scene.lost") ? `<img class="hero" alt="" src="${artSrc("scene.lost")}">` : ""}<h2>${esc(v.config.name)} ${v.over.broke ? "has broken up" : "is empty"}</h2><p>${esc(v.over.reason)}</p>
    <div class="row"><button class="btn" data-a="tab" data-id="book">Read the Chronicle</button>${EF.practice ? `<button class="btn gold" data-a="newVillage">A new village</button>` : ""}</div></div>`;
}

// ---- the valley map ----
function valleyTab() {
  const v = EF.PV, c = C(), M = c.map;
  const marks = [];
  for (const a of M.areas) {
    const open = U.areaOpen(c, v, a.id);
    for (let i = 0; i < open; i++) {
      const p = a.plots[i], b = v.blds.find(x => x.area === a.id && x.plot === i);
      if (b) {
        const d = bd(b.t), prog = b.bp > 0 ? Math.round(100 * (1 - b.bp / d.bp)) : 100;
        const ws = U.workersAt(v, b.k).length, planned = isPlanned(b.k);
        marks.push(`<button class="plot b ${b.bp > 0 ? "wip" : ""} ${planned ? "plan" : ""}" style="left:${p.x}%;top:${p.y}%" data-a="sheet" data-id="bld" data-k="${b.k}" title="${esc(d.name)}">${bldPic(b.t)}${b.bp > 0 ? `<em class="prog" style="--p:${prog}"></em>` : d.workers ? `<em class="n ${ws ? "" : "z"}">${ws}</em>` : ""}</button>`);
      } else marks.push(`<button class="plot e" style="left:${p.x}%;top:${p.y}%" data-a="sheet" data-id="build" data-area="${a.id}" data-plot="${i}" title="Build here">+</button>`);
    }
  }
  const labels = { green: [52, 36], meadow: [40, 95], river: [68, 48], forest: [16, 29], hills: [80, 18] };
  const lab = M.areas.map(a => `<span class="alab" style="left:${labels[a.id][0]}%;top:${labels[a.id][1]}%">${esc(a.name.replace(/^the /, ""))}</span>`).join("");
  const clearing = M.areas.map(a => {
    const open = U.areaOpen(c, v, a.id), wip = U.clearingIn(v, a.id);
    const free = U.freePlots(c, v, a.id).length;
    return `<div class="arow"><b>${esc(a.name)}</b><span>${free} free of ${open}</span>${wip ? `<em>clearing…</em>` : open < M.maxPlots ? `<button class="btn sm" data-a="clear" data-area="${a.id}" data-hl="clear-${a.id}">Clear land (${M.clear.cost.wood} wood)</button>` : `<em>full size</em>`}</div>`;
  }).join("");
  const se = v.season;
  return `<div class="mapwrap"><div class="map" style="${artSrc("scene.map") ? `background-image:url('${artSrc("scene.map")}')` : ""}">${lab}${marks.join("")}<div class="season s${se}"></div></div></div>
    <p class="note center">Tap a <b>+</b> to build there, or a building to put people to work.</p>
    <div class="card">${chapterCard(true)}</div>
    <div class="card"><h3>Land</h3>${clearing}<p class="note">Clearing opens 2 more spots. Builders do the work.</p></div>`;
}
const isPlanned = k => { const n = +String(k).slice(1); return n >= EF.V.nextB; };
EF.on.clear = d => change(p => p.clear.push(d.area));

// ---- people ----
function moodFace(m) { return m >= 8 ? "😊" : m >= 6 ? "🙂" : m >= 4 ? "😐" : m >= 3 ? "😟" : "😢"; }
function jobName(v, p) {
  if (!U.canWork(p)) return p.age < 1 ? "Baby" : "Child";
  if (p.job === "idle") return p.sick ? "Sick in bed" : "No job";
  if (p.job === "build") return "Building"; if (p.job === "guard") return "On guard"; if (p.job === "heal") return "Healing";
  const b = v.blds.find(x => x.k === p.job); return b ? bd(b.t).name : "No job";
}
function status(p) {
  const out = [];
  if (p.sick) out.push(`<em class="bad">🤒 sick</em>`);
  if (p.hurt) out.push(`<em class="bad">🩹 hurt</em>`);
  if (p.hunger) out.push(`<em class="bad">🍽️ hungry</em>`);
  if (p.cold >= 1) out.push(`<em class="bad">🥶 cold</em>`);
  if (p.grief > 0) out.push(`<em>🕯️ grieving</em>`);
  if (p.refuse) out.push(`<em class="bad">✋ refusing work</em>`);
  return out.join(" ");
}
function peopleTab() {
  const v = EF.PV;
  const F = { all: () => true, idle: p => U.canWork(p) && p.job === "idle", kids: p => !U.isAdult(p), unwell: p => p.sick || p.hurt || p.hunger || p.mood <= 3 };
  const list = v.people.filter(F[EF.filter] || F.all).sort((a, b) => b.age - a.age);
  const count = k => v.people.filter(F[k]).length;
  return `<div class="chips filt">${[["all", "Everyone"], ["idle", "No job"], ["kids", "Children"], ["unwell", "Unwell or unhappy"]].map(([k, n]) => `<button class="chip ${EF.filter === k ? "on" : ""}" data-a="filter" data-id="${k}">${n} ${count(k)}</button>`).join("")}</div>
    <div class="plist">${list.map(p => `<button class="pcard" data-a="sheet" data-id="person" data-p="${p.id}">${face(p)}<div><b>${esc(p.name)} ${esc(p.fam)}</b><span>${Math.floor(p.age)} · ${esc(jobName(v, p))}</span><span class="st">${status(p)}</span></div><i class="mood" title="mood ${p.mood}">${moodFace(p.mood)}</i></button>`).join("") || `<p class="note">Nobody here.</p>`}</div>`;
}
EF.on.filter = d => { EF.filter = d.id; render(); };

// ---- work ----
function workTab() {
  const v = EF.PV, c = C();
  const hands = v.people.filter(U.canWork), idle = hands.filter(p => p.job === "idle");
  const row = (job, icon, name, sub, cap) => {
    const n = v.people.filter(p => p.job === job).length;
    return `<div class="wrow">${icon}<div><b>${esc(name)}</b><span>${sub}</span></div><button class="pm" data-a="unwork" data-job="${job}" ${n ? "" : "disabled"}>−</button><b class="cnt">${n}${cap ? "/" + cap : ""}</b><button class="pm" data-a="work" data-job="${job}" data-hl="work-${job}" ${idle.length && (!cap || n < cap) ? "" : "disabled"}>+</button></div>`;
  };
  const shops = v.blds.filter(b => b.bp <= 0 && bd(b.t).workers).sort((a, b) => bd(a.t).kind.localeCompare(bd(b.t).kind) || a.t.localeCompare(b.t));
  const queue = v.blds.filter(b => b.bp > 0).reduce((t, b) => t + b.bp, 0);
  return `<div class="row"><button class="btn" data-a="suggest" data-hl="suggest">✨ Suggest jobs for everyone</button><button class="btn sm" data-a="allIdle">Clear all jobs</button></div>
    <p class="note">${idle.length ? `<b>${idle.length}</b> without a job.` : "Everyone who can work has a job."} Children from ${U.HELPER} lend a hand at half pace.${helperNote(v)}</p>
    <div class="card">${row("build", `<i class="ico">🏗️</i>`, "Builders", queue ? `${Math.ceil(queue)} work left to do · about ${Math.round(v.forecast.bp || 0)} this season` : "Nothing waiting to be built", 0)}
    ${row("guard", `<i class="ico">🛡️</i>`, "Guards", `Defence ${Math.round(v.defence)}`, 0)}
    ${row("heal", `<i class="ico">🩺</i>`, "Healers", "Each tends 3 sick or hurt people", 0)}</div>
    <div class="card">${shops.map(b => { const d = bd(b.t); return row(b.k, bldPic(b.t, "sm"), d.name + (shops.filter(x => x.t === b.t).length > 1 ? ` (${U.ix(c).area[b.area].name.replace(/^the /, "")})` : ""), workSub(v, b), d.workers); }).join("") || `<p class="note">No workplaces yet. Build some on the Valley map.</p>`}</div>`;
}
function workSub(v, b) {
  const d = bd(b.t);
  if (d.kind === "shop") { const r = U.ix(C()).rec[b.r] || (U.ix(C()).recBy[b.t] || [])[0]; return r ? `Making ${esc(r.name.toLowerCase())}` : esc(d.does); }
  if (b.t === "field") return `Growing ${b.crop === "veg" ? "vegetables" : b.crop || "grain"}`;
  return esc(d.does);
}
function bestFor(v, job, pool) {
  const b = v.blds.find(x => x.k === job), skill = job === "build" ? "build" : job === "guard" ? "forage" : job === "heal" ? "heal" : b && bd(b.t).skill;
  const adultOnly = ["build", "guard", "heal"].includes(job);
  const cands = pool.filter(p => !p.sick && (!adultOnly || U.isAdult(p)));
  cands.sort((a, b2) => U.workMult(C(), v, b2, skill) - U.workMult(C(), v, a, skill));
  return cands[0];
}
EF.on.work = d => {
  const v = EF.PV, idle = v.people.filter(p => U.canWork(p) && p.job === "idle");
  const p = bestFor(v, d.job, idle); if (!p) return toast("Nobody free can do that.", true);
  snd("ui", "tap"); change(pl => { pl.jobs[p.id] = d.job; });
};
EF.on.unwork = d => {
  const v = EF.PV, ws = v.people.filter(p => p.job === d.job); if (!ws.length) return;
  const b = v.blds.find(x => x.k === d.job), skill = b ? bd(b.t).skill : d.job === "build" ? "build" : "heal";
  ws.sort((a, b2) => U.workMult(C(), v, a, skill) - U.workMult(C(), v, b2, skill));
  snd("ui", "tap"); change(pl => { pl.jobs[ws[0].id] = "idle"; });
};
EF.on.suggest = () => {
  const jobs = R.suggestJobs(C(), EF.PV);
  change(pl => { Object.assign(pl.jobs, jobs); });
  toast("Jobs filled in. Change anything you like.");
};
EF.on.allIdle = () => change(pl => { for (const p of EF.PV.people) if (U.canWork(p)) pl.jobs[p.id] = "idle"; });

// ---- stores and the trader ----
function storesTab() {
  const v = EF.PV, c = C(), f = v.forecast || { delta: {} };
  const kinds = [["food", "Food"], ["raw", "Gathered"], ["made", "Made"]];
  const grid = k => c.cards.goods.filter(g => g.kind === k).map(g => { const n = n0(v.goods[g.id]), d = f.delta[g.id] || 0; return `<div class="gcell ${n ? "" : "none"}">${goodPic(g.id)}<b>${n}</b><span>${esc(g.name)}</span>${Math.abs(d) >= 0.5 ? `<em class="${d > 0 ? "up" : "down"}">${sgn(d)}</em>` : ""}</div>`; }).join("");
  const cap = U.opt(c, v, "storage") === 1 ? `<p class="note">Storage: ${Math.round(v.storeUsed)} of ${v.storeCap}${v.storeUsed > v.storeCap ? " (over full: the extra will be lost)" : ""}. Firewood counts a third.</p>` : "";
  const food = U.foodStock(c, v), need = f.need || 1;
  return `${v.trader ? traderCard() : ""}
    <div class="card"><h3>Food</h3><p class="note">${n0(food)} in store. Everyone eats ${need} a season, so that is about <b>${Math.floor(food / need)}</b> seasons. Fresh food spoils; grain and smoked food keep.</p><div class="ggrid">${grid("food")}</div></div>
    <div class="card"><h3>Gathered</h3><div class="ggrid">${grid("raw")}</div></div>
    <div class="card"><h3>Made</h3><div class="ggrid">${grid("made")}</div>${cap}</div>
    <p class="note center">The small numbers show what this season should add or use, if nothing goes wrong.</p>`;
}
function traderCard() {
  const v = EF.PV, c = C(), t = EF.plan.trade || { give: {}, get: {} };
  const rates = U.tradeRates(c, v), val = g => (g === "herd" ? v.trader.stock.herd : g.startsWith("seed.") ? v.trader.stock[g] : U.value(c, g));
  const theirs = Object.entries(EF.V.trader.stock).filter(([, n]) => n > 0);
  const gv = Object.entries(t.give).reduce((s, [g, n]) => s + n * U.value(c, g), 0) * rates.sell;
  const wv = Object.entries(t.get).reduce((s, [g, n]) => s + (g === "herd" || g.startsWith("seed.") ? val(g) : n * val(g)), 0) * rates.buy;
  const mine = Object.keys(EF.V.goods).filter(g => n0(EF.V.goods[g]) > 0 && good(g));
  return `<div class="card trader">${artSrc("ev.trader") ? `<img class="banner" alt="" src="${artSrc("ev.trader")}">` : ""}<h3>The trader is here this season</h3>
    <p class="note">Pick what you want, then what you will give. The trader pays ${Math.round(rates.sell * 100)}% of what your goods are worth and asks ${Math.round(rates.buy * 100)}% for theirs${U.hasBuilt(v, "tradepost") ? " (better prices thanks to your trading post)" : ""}.</p>
    <h4>They have</h4><div class="tlist">${theirs.map(([g, n]) => { const one = g === "herd" || g.startsWith("seed."); const k = t.get[g] || 0; return `<div class="trow">${one ? `<i class="ico">${g === "herd" ? "🐐" : "🌱"}</i>` : goodPic(g, "sm")}<span>${esc(gname(g))} <small>${one ? "" : n + " · "}worth ${val(g)}</small></span><button class="pm" data-a="tget" data-g="${g}" data-d="-1" ${k ? "" : "disabled"}>−</button><b class="cnt">${k}</b><button class="pm" data-a="tget" data-g="${g}" data-d="1" ${(one && k) || (!one && k >= n) ? "disabled" : ""}>+</button></div>`; }).join("")}</div>
    <h4>You give</h4><div class="tlist">${mine.map(g => { const k = t.give[g] || 0; return `<div class="trow">${goodPic(g, "sm")}<span>${esc(gname(g))} <small>${n0(EF.V.goods[g])} · worth ${U.value(c, g)}</small></span><button class="pm" data-a="tgive" data-g="${g}" data-d="-1" ${k ? "" : "disabled"}>−</button><b class="cnt">${k}</b><button class="pm" data-a="tgive" data-g="${g}" data-d="1" ${k >= n0(EF.V.goods[g]) ? "disabled" : ""}>+</button></div>`; }).join("")}</div>
    <p class="tbal ${gv + 1e-9 >= wv ? "ok" : "bad"}">You offer ${Math.round(gv * 10) / 10} · they want ${Math.round(wv * 10) / 10} ${gv + 1e-9 >= wv ? (wv ? "· a deal! It happens when the season ends." : "") : "· offer more"}</p></div>`;
}
function tradeEdit(side, g, d) {
  const t = EF.plan.trade ? JSON.parse(JSON.stringify(EF.plan.trade)) : { give: {}, get: {} };
  t[side][g] = Math.max(0, (t[side][g] || 0) + d); if (!t[side][g]) delete t[side][g];
  // only send the trade once it balances; until then keep it as a draft that the preview ignores
  EF.plan.trade = t;
  const c = C(), v = EF.V, rates = U.tradeRates(c, v);
  const gv = Object.entries(t.give).reduce((s, [k, n]) => s + n * U.value(c, k), 0) * rates.sell;
  const wv = Object.entries(t.get).reduce((s, [k, n]) => s + (k === "herd" || k.startsWith("seed.") ? v.trader.stock[k] : n * U.value(c, k)), 0) * rates.buy;
  if (gv + 1e-9 >= wv) { const r = U.withPlan(c, EF.V, packPlan()); if (!r.error) EF.PV = r.v; }
  else { const keep = EF.plan.trade; EF.plan.trade = null; preview(); EF.plan.trade = keep; }
  render();
}
EF.on.tget = d => tradeEdit("get", d.g, +d.d);
EF.on.tgive = d => tradeEdit("give", d.g, +d.d);

// ---- the book: chapters, milestones, chronicle, rules ----
function chapterCard(short) {
  const v = EF.PV, chs = C().game.chapters;
  if (v.chapter >= chs.length) return `<h3>All five chapters done</h3><p class="note">The village goes on. Milestones mark the big moments from here.</p>`;
  const ch = chs[v.chapter], c = C();
  const opens = U.opt(c, v, "chapters") === 0 ? c.cards.buildings.filter(b => b.opens === v.chapter + 1).map(b => b.name) : [];
  const gift = ch.gift ? [(ch.gift.families || []).length ? `${(ch.gift.families || []).length === 1 ? "a new family" : (ch.gift.families || []).length + " new families"}` : "", Object.keys(ch.gift.goods || {}).length ? "a cart of goods" : ""].filter(Boolean).join(" and ") : "";
  const last = v.chapter === chs.length - 1 && v.config.mode === "challenge" && !v.result;
  return `<h3>Chapter ${v.chapter + 1} of ${chs.length}: ${esc(ch.name)}</h3><ul class="goals">${(v.chapterGoals || []).map(([t, ok]) => `<li class="${ok ? "ok" : ""}">${ok ? "✓" : "○"} ${esc(t)}</li>`).join("")}</ul>
    ${gift || opens.length || last ? `<p class="reward">🎁 ${last ? "Finish this chapter to win the challenge." : `Reward: ${gift}${gift && opens.length ? ", and " : ""}${opens.length ? `new buildings (${esc(opens.join(", "))})` : ""}.`}</p>` : ""}
    ${short || !(U.opt(c, v, "chapters") === 1) ? "" : `<p class="note">Every building is open from the start in this village.</p>`}`;
}
function bookTab() {
  const v = EF.PV, c = C();
  const miles = c.game.milestones.map(m => `<li class="${v.miles.includes(m.id) ? "ok" : ""}">${v.miles.includes(m.id) ? "★" : "☆"} ${esc(m.name)}</li>`).join("");
  const chron = v.chron.slice().reverse().map(e => `<li><small>${SEASONS[e.n % 4]} ${1 + Math.floor(e.n / 4)}</small> ${esc(e.t)}</li>`).join("");
  const L = R.lean(c, v.config.opts);
  const sc = U.score(c, v), chal = v.config.mode === "challenge";
  return `<div class="card">${chapterCard(false)}</div>
    <div class="card"><h3>${chal ? (v.result ? (v.result.won ? `🏆 Challenge won${v.result.medal ? ": " + MEDALS[v.result.medal] : ""}` : "⌛ Challenge over") : `Challenge: year ${v.year} of ${v.config.years}`) : "Village score"}</h3>
      <table class="score">${sc.parts.map(([n, k, w]) => `<tr><td>${esc(n)}</td><td>${k} × ${w}</td><td>${k * w}</td></tr>`).join("")}<tr class="tot"><td>${v.result ? "Final score" : "Score so far"}</td><td></td><td>${v.result ? v.result.score : sc.total}</td></tr></table>
      ${chal && !v.result ? `<p class="note">Finish chapter 5 before year ${v.config.years} ends. Every season to spare adds 20.</p>` : ""}</div>
    ${(v.graves || []).length ? `<div class="card">${artSrc("scene.graves") ? `<img class="gravepic" alt="" src="${artSrc("scene.graves")}">` : ""}<h3>🪦 The graves</h3><ul class="graves">${v.graves.slice().reverse().map(g => `<li><b>${esc(g.name)}</b>, ${g.age}. Died ${esc(g.why)}. <small>${SEASONS[g.turn % 4]}, year ${1 + Math.floor(g.turn / 4)}${g.buried ? " · buried by the stones" : ""}</small></li>`).join("")}</ul></div>` : ""}
    <div class="card"><h3>Milestones</h3><ul class="goals miles">${miles}</ul></div>
    <div class="card"><h3>This village's rules</h3>${meter(L)}<p class="note">${esc(c.game.difficulty[v.config.diff].name)}. ${v.season === 0 ? "It is spring, so you can change the rules now." : "Rules can be changed at the start of any spring."}</p>
      <button class="btn" data-a="sheet" data-id="rulesEdit">${v.season === 0 && !v.over ? "See or change the rules" : "See the rules"}</button></div>
    <div class="card"><h3>The Chronicle</h3><ul class="chron">${chron}</ul></div>`;
}

// =============================================================== sheets (pop-ups)
function sheetHTML() {
  const s = EF.sheet; if (!s) return "";
  const v = EF.PV;
  let inner = "";
  if (s.id === "warn") inner = `<h3>Before the season ends</h3><ul class="warns">${warnings(v).map(w => `<li>${esc(w)}</li>`).join("")}</ul>`;
  else if (s.id === "end") inner = endSheet();
  else if (s.id === "build") inner = buildSheet(s);
  else if (s.id === "bld") inner = bldSheet(s);
  else if (s.id === "person") inner = personSheet(s);
  else if (s.id === "rulesEdit") inner = rulesSheet();
  else if (s.id === "menu") inner = menuSheet();
  else if (s.id === "help") inner = `<div class="rules">${EF.rulesHTML()}</div>`;
  else if (s.id === "next") inner = nextSheet();
  return `<div class="ef-sheet" data-a="closeBg"><div class="sh">${inner}<button class="close" data-a="close" aria-label="Close">✕</button></div></div>`;
}
function endSheet() {
  const v = EF.PV, w = warnings(v), f = v.forecast;
  const mk = Object.entries(f.made || {}).filter(([, n]) => n >= 0.5).map(([g, n]) => `<span class="tag">${good(g) ? good(g).emoji : ""} +${Math.round(n)} ${esc(gname(g).toLowerCase())}</span>`).join(" ");
  return `<h3>End ${SEASONS[v.season].toLowerCase()}?</h3>
    ${w.length ? `<ul class="warns">${w.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : `<p>Everything looks ready.</p>`}
    ${mk ? `<p class="note">Expected this season:</p><p>${mk}</p>` : ""}
    ${(f.built || []).length ? `<p class="note">Should be finished: ${f.built.map(t => esc(bd(t).name)).join(", ")}.</p>` : ""}
    <div class="row end"><button class="btn" data-a="close">Keep planning</button><button class="btn gold big" data-a="endSeason">End ${SEASONS[v.season].toLowerCase()}</button></div>`;
}
function costLine(cost, v) { return Object.entries(cost).map(([g, n]) => `<span class="${n0(v.goods[g]) >= n ? "" : "short"}">${good(g).emoji} ${n} ${esc(good(g).name.toLowerCase())}</span>`).join(" "); }
function buildSheet(s) {
  const v = EF.PV, c = C(), A = U.ix(c).area[s.area];
  const list = c.cards.buildings.filter(d => d.areas.includes(s.area));
  const card = d => {
    const open = U.opensOk(c, v, d), can = open && Object.entries(d.cost).every(([g, n]) => (v.goods[g] || 0) >= n);
    const lock = !open ? `<em>Opens after chapter ${d.opens}: ${esc(c.game.chapters[d.opens - 1].name)}</em>` : "";
    const herd = d.id === "pasture" && U.opt(c, v, "seeds") === 1 && !v.seeds.herd ? `<em>Needs a herd from a trader</em>` : "";
    return `<button class="bcard ${can && !herd ? "" : "dim"}" data-a="place" data-t="${d.id}" data-hl="place-${d.id}" ${open ? "" : "disabled"}>${bldPic(d.id)}<div><b>${esc(d.name)}</b><span>${esc(d.does)}</span><span class="cost">${costLine(d.cost, v)} · ${d.bp} work${d.workers ? ` · ${d.workers} worker${d.workers > 1 ? "s" : ""}` : ""}</span>${lock}${herd}</div></button>`;
  };
  return `<h3>Build in ${esc(A.name)}</h3><p class="note">The cost is paid now; builders put it up over the coming seasons.</p><div class="blist">${list.filter(d => U.opensOk(c, v, d)).map(card).join("")}${list.filter(d => !U.opensOk(c, v, d)).map(card).join("")}</div>`;
}
EF.on.place = (d, el) => {
  const s = EF.sheet;
  if (!s || s.area == null) return;
  if (change(p => p.build.push({ t: d.t, area: s.area, plot: +s.plot }))) { snd("fx", "build"); EF.sheet = null; render(); }
};
function bldSheet(s) {
  const v = EF.PV, c = C(), b = v.blds.find(x => x.k === s.k);
  if (!b) return `<p>That building is gone.</p>`;
  const d = bd(b.t), planned = isPlanned(b.k), ws = U.workersAt(v, b.k);
  let body = "";
  if (b.bp > 0) body += `<p class="note">${planned ? "Planned this season. " : ""}${Math.ceil(b.bp)} of ${d.bp} work left. ${v.people.some(p => p.job === "build") ? "Builders will work on it in order." : "<b>Nobody is building.</b> Give someone the Building job."}</p>`;
  if (b.bp <= 0 && d.beds) { const here = v.people.filter(p => p.home === b.k); body += `<p class="note">Beds for ${d.beds}. Burns ${d.fire.map((x, i) => x + " in " + SEASONS[i].toLowerCase()).filter((x, i) => d.fire[i]).join(", ")}.</p><div class="mini">${here.map(p => `<button class="mp" data-a="sheet" data-id="person" data-p="${p.id}">${face(p, "xs")}<span>${esc(p.name)}</span></button>`).join("") || `<p class="note">Nobody lives here.</p>`}</div>`; }
  if (b.bp <= 0 && d.workers) {
    body += `<h4>Workers ${ws.length}/${d.workers}</h4><div class="mini">${ws.map(p => `<button class="mp" data-a="sheet" data-id="person" data-p="${p.id}">${face(p, "xs")}<span>${esc(p.name)}</span><small>${skillStars(p, d.skill)}</small></button>`).join("")}
      ${ws.length < d.workers ? `<button class="mp add" data-a="work" data-job="${b.k}" data-hl="work-${b.k}">＋<span>Add</span></button>` : ""}</div>
      ${ws.length ? `<button class="btn sm" data-a="unwork" data-job="${b.k}">Take one away</button>` : ""}`;
    if (d.kind === "shop") {
      const recs = U.ix(c).recBy[b.t] || [], cur = b.r || (recs[0] && recs[0].id);
      body += `<h4>What to make</h4>${recs.map(r => `<button class="rcard ${cur === r.id ? "on" : ""}" data-a="recipe" data-k="${b.k}" data-r="${r.id}" data-hl="recipe-${r.id}"><b>${esc(r.name)}</b><span>${Object.entries(r.in).map(([g, n]) => `${n} ${esc(good(g).name.toLowerCase())}`).join(" + ")} → ${Object.entries(r.out).map(([g, n]) => `${n} ${esc(good(g).name.toLowerCase())}`).join(" + ")}</span><small>about ${r.max} batch${r.max > 1 ? "es" : ""} per worker a season</small></button>`).join("")}
        <div class="row"><span class="note">Make at most</span>${[0, 1, 2, 4].map(q => `<button class="chip ${(b.q || 0) === q ? "on" : ""}" data-a="limit" data-k="${b.k}" data-q="${q}">${q ? q + " batch" + (q > 1 ? "es" : "") : "as much as possible"}</button>`).join("")}</div>`;
    }
    if (b.t === "field") body += `<h4>What to grow</h4><div class="chips">${[["grain", "🌾 Grain"], ["veg", "🥕 Vegetables (more food, spoils)"], ["flax", "🌿 Flax (for cloth)"]].map(([k, n]) => `<button class="chip ${(b.crop || "grain") === k ? "on" : ""}" data-a="crop" data-k="${b.k}" data-v="${k}" ${U.cropOk(c, v, k) ? "" : "disabled"}>${n}</button>`).join("")}</div><p class="note">Fields give half in spring, full in summer, the most in autumn, and nothing in winter.</p>`;
    if (b.t === "orchard") body += `<p class="note">Fruit every autumn once it is two years old (${Math.min(8, b.age)}/8 seasons).</p>`;
  }
  return `<div class="bhead">${bldPic(b.t, "big")}<div><h3>${esc(d.name)}</h3><p>${esc(d.does)}</p><small>${esc(U.ix(c).area[b.area].name)}</small></div></div>${body}
    <div class="row end"><button class="btn sm danger" data-a="demolish" data-k="${b.k}">${planned ? "Cancel (get the cost back)" : b.bp > 0 && b.bp >= d.bp ? "Cancel (get the cost back)" : "Pull down"}</button></div>`;
}
function skillStars(p, sk) { const n = U.skillLevel(p, sk); return "★".repeat(n) + "☆".repeat(Math.max(0, 5 - n)); }
EF.on.recipe = d => change(p => { p.recipes[d.k] = { r: d.r, q: (EF.PV.blds.find(b => b.k === d.k) || {}).q || 0 }; });
EF.on.limit = d => change(p => { const b = EF.PV.blds.find(x => x.k === d.k); p.recipes[d.k] = { r: b.r || (U.ix(C()).recBy[b.t] || [])[0].id, q: +d.q }; });
EF.on.crop = d => change(p => { p.crops[d.k] = d.v; });
EF.on.demolish = d => {
  if (isPlanned(d.k)) {
    const i = +d.k.slice(1) - EF.V.nextB;
    change(p => { if (i < p.build.length) p.build.splice(i, 1); else p.clear.splice(i - p.build.length, 1); });
  } else {
    const b = EF.V.blds.find(x => x.k === d.k), dd = b && bd(b.t);
    if (b && b.bp <= 0 && !confirm(`Pull down the ${dd.name.toLowerCase()}? This cannot be undone.`)) return;
    change(p => p.demolish.push(d.k));
  }
  EF.sheet = null; render();
};
function personSheet(s) {
  const v = EF.PV, c = C(), p = v.people.find(x => x.id === s.p);
  if (!p) return `<p>They are no longer in the village.</p>`;
  const nm = id => { const q = v.people.find(x => x.id === id); return q ? `<button class="link" data-a="sheet" data-id="person" data-p="${q.id}">${esc(q.name)}</button>` : ""; };
  const kids = v.people.filter(q => q.parents.includes(p.id));
  const fam = [p.spouse && `Married to ${nm(p.spouse)}`, p.parents.length && p.parents.some(id => v.people.some(q => q.id === id)) && `Child of ${p.parents.map(nm).filter(Boolean).join(" and ")}`, kids.length && `Children: ${kids.map(k => nm(k.id)).join(", ")}`].filter(Boolean);
  const traits = p.traits.map(t => { const T = U.ix(c).trait[t]; return `<span class="trait ${T.tone}" title="${esc(T.desc)}"><b>${esc(T.name)}</b> ${esc(T.desc)}</span>`; }).join("");
  const skills = c.game.skills.map(k => `<div class="sk"><span>${esc(k.name)}${p.calling === k.id ? " <em title='Their calling: learns it twice as fast and enjoys it'>♥</em>" : ""}</span><b>${skillStars(p, k.id)}</b></div>`).join("");
  let jobs = "";
  if (U.canWork(p)) {
    const opts = [["idle", "No job"]].concat(U.isAdult(p) ? [["build", "Building"], ["guard", "On guard"], ["heal", "Healing"]] : []);
    for (const b of v.blds.filter(b => b.bp <= 0 && bd(b.t).workers)) { const n = U.workersAt(v, b.k).length; if (n < bd(b.t).workers || p.job === b.k) opts.push([b.k, bd(b.t).name + ` (${n}/${bd(b.t).workers})`]); }
    jobs = `<h4>Job</h4><div class="chips jobs">${opts.map(([k, n]) => `<button class="chip ${p.job === k ? "on" : ""}" data-a="setJob" data-p="${p.id}" data-job="${k}">${esc(n)}</button>`).join("")}</div>`;
  } else jobs = `<p class="note">${p.age < U.HELPER ? `Too young to work. Can help from age ${U.HELPER}.` : ""}${p.schooled ? " Goes to school." : ""}</p>`;
  const rel = [p.friends.length && `Friends with ${p.friends.map(nm).filter(Boolean).join(", ")}`, p.feuds.length && `Not speaking to ${p.feuds.map(nm).filter(Boolean).join(", ")}`].filter(Boolean);
  return `<div class="phead">${face(p, "big")}<div><h3>${esc(p.name)} ${esc(p.fam)}</h3><p>${Math.floor(p.age)} years old · ${esc(jobName(v, p))}</p><p>${moodFace(p.mood)} Mood ${p.mood} of 10 ${status(p)}</p>${p.marks ? `<p class="note">Carries ${p.marks} old injur${p.marks > 1 ? "ies" : "y"} (works a little slower).</p>` : ""}</div></div>
    ${jobs}<h4>Traits</h4><div class="traits">${traits}</div>
    ${U.canWork(p) ? `<h4>Skills</h4><div class="skills">${skills}</div>` : ""}
    ${fam.length || rel.length ? `<h4>Family and friends</h4><p>${fam.concat(rel).join("<br>")}</p>` : ""}`;
}
EF.on.setJob = d => { snd("ui", "tap"); change(p => { p.jobs[d.p] = d.job; }); };
function rulesSheet() {
  const v = EF.PV, c = C(), can = v.season === 0 && !v.over && v.step === "plan";
  const cur = EF.ruleDraft || (EF.ruleDraft = { opts: Object.assign({}, v.config.opts), diff: v.config.diff });
  const groups = {}; for (const o of c.game.options) (groups[o.group] = groups[o.group] || []).push(o);
  const rows = Object.entries(groups).map(([g, list]) => `<h4>${esc(g)}</h4>` + list.map(o => {
    const val = cur.opts[o.id] == null ? o.def : cur.opts[o.id], fixed = c.game.fixedOptions.includes(o.id);
    return `<div class="opt"><div class="opt-h"><b>${esc(o.name)}</b>${fixed ? "<small>set once</small>" : ""}</div><div class="chips">${o.choices.map((ch, i) => `<button class="chip ${i === val ? "on" : ""}" data-a="ruleOpt" data-id="${o.id}" data-v="${i}" ${can && !fixed ? "" : "disabled"}>${esc(ch.label)} <em class="lean ${LEAN[ch.lean][1]}">${LEAN[ch.lean][0]}</em></button>`).join("")}</div></div>`;
  }).join("")).join("");
  return `<h3>Village rules</h3>${meter(R.lean(c, cur.opts))}
    <div class="chips">${Object.entries(c.game.difficulty).map(([id, d]) => `<button class="chip ${cur.diff === id ? "on" : ""}" data-a="ruleDiff" data-id="${id}" ${can ? "" : "disabled"}>${esc(d.name)}</button>`).join("")}</div>${rows}
    ${can ? `<div class="row end"><button class="btn" data-a="close">Cancel</button><button class="btn gold" data-a="saveRules">Use these rules</button></div>` : `<p class="note">Rules can be changed at the start of spring.</p>`}`;
}
EF.on.ruleOpt = d => { EF.ruleDraft.opts[d.id] = +d.v; render(); };
EF.on.ruleDiff = d => { EF.ruleDraft.diff = d.id; render(); };
EF.on.saveRules = async () => {
  const d = EF.ruleDraft, ch = {};
  for (const [k, v] of Object.entries(d.opts)) if (!C().game.fixedOptions.includes(k) && v !== EF.V.config.opts[k]) ch[k] = v;
  const ok = await EF.send({ type: "opts", opts: ch, diff: d.diff }); if (ok) { EF.sheet = null; EF.ruleDraft = null; toast("The new rules are in place."); render(); }
};
function menuSheet() {
  const so = (SND() && SND().settings && SND().settings()) || null;
  return `<h3>Menu</h3><div class="col">
    ${so ? `<button class="btn" data-a="sndToggle" data-k="music">${so.music ? "🎵 Music on" : "🔇 Music off"}</button><button class="btn" data-a="sndToggle" data-k="sfx">${so.sfx ? "🔊 Sounds on" : "🔇 Sounds off"}</button>` : ""}
    <button class="btn" data-a="bigText">${EF.set.big ? "Smaller text" : "Bigger text"}</button>
    <button class="btn" data-a="lightMode">${EF.set.light ? "🔥 Dusk look (dark)" : "📜 Parchment look (light)"}</button>
    <button class="btn" data-a="hints">${EF.set.hints === false ? "👉 Show the next-step hints" : "👉 Hide the next-step hints"}</button>
    <button class="btn" data-a="sheet" data-id="help">How to play</button>
    ${EF.practice ? `<button class="btn" data-a="home">Back to the title</button>` : ""}
    ${EF.practice && !EF.PV.over ? `<button class="btn danger" data-a="abandon">Give up this village</button>` : ""}</div>`;
}
EF.on.sndToggle = d => { const S0 = SND(); if (S0 && S0.set) { const cur = S0.settings(); S0.set({ [d.k]: !cur[d.k] }); } render(); };
EF.on.sound = () => { EF.sheet = { id: "menu" }; render(); };
EF.on.lightMode = () => { EF.set.light = !EF.set.light; store.set(SET, EF.set); render(); };
EF.on.hints = () => { EF.set.hints = EF.set.hints === false; store.set(SET, EF.set); render(); };
EF.on.bigText = () => { EF.set.big = !EF.set.big; store.set(SET, EF.set); render(); };
EF.on.abandon = () => { if (!confirm("Give up this village for good?")) return; store.del(SAVE); store.del(SAVE + ".plan"); EF.page = "title"; EF.sheet = null; render(); };

// ---- event cards and the season report ----
function overlayHTML() {
  const v = EF.PV;
  if (v.step === "event" && v.card && !EF.queue.length && EF.showCard !== false) return cardHTML(v.card, true);
  const q = EF.queue[0]; if (!q) return "";
  if (q.kind === "card") return cardHTML(q.card, false);
  if (q.kind === "report") return reportHTML();
  if (q.kind === "welcome") return welcomeHTML();
  if (q.kind === "result" && EF.PV.result) return resultHTML();
  if (q.kind === "result") { EF.queue.shift(); return overlayHTML(); }
  return "";
}
function cardHTML(card, live) {
  const c = C(), e = U.ix(c).ev[card.id] || { name: card.id === "founding" ? "The valley" : "", kind: "quiet", choices: [] };
  const img = artSrc("ev." + card.id) || (card.id === "founding" ? artSrc("scene.founding") : e.kind === "dilemma" ? artSrc("scene." + ["spring", "summer", "autumn", "winter"][EF.PV.season]) : "");
  const labels = Object.fromEntries((e.choices || []).map(x => [x.k, x.label]));
  return `<div class="ef-card"><div class="cd ${e.kind}">${img ? `<img alt="" src="${img}">` : ""}<div class="cb"><small>${SEASONS[EF.PV.season]}, year ${EF.PV.year}</small><h2>${esc(e.name)}</h2><p>${esc(card.text)}</p>
    ${card.out && card.out.trim() !== String(card.text).split(". ").slice(1).join(". ").trim() && !String(card.text).includes(card.out) ? `<p class="out">${esc(card.out)}</p>` : ""}
    </div>${live ? `<div class="cf col">${card.choices.map(k => `<button class="btn gold" data-a="choose" data-k="${k}" ${EF.busy ? "disabled" : ""}>${esc(labels[k] || k)}</button>`).join("")}</div>` : `<div class="cf"><button class="btn gold big" data-a="nextQ">Continue</button></div>`}</div></div>`;
}
function welcomeHTML() {
  const v = EF.PV, ch = v.config.mode === "challenge";
  return `<div class="ef-card"><div class="cd quiet">${artSrc("scene.founding") ? `<img alt="" src="${artSrc("scene.founding")}">` : ""}<div class="cb"><small>Spring, year 1</small><h2>Welcome to ${esc(v.config.name)}</h2>
    <p>${v.people.filter(U.isAdult).length} settlers${v.people.some(p => !U.isAdult(p)) ? " and their children" : ""} have crossed the mountains with one cart of supplies. Behind them is a war and nothing to go back to. The first winter is a year away. Not all of them will see the spring.</p>
    <ol class="how"><li><b>Each season you get three cards:</b> usually one to 🏗️ build, one for 🍞 supplies, and one for your people or a gamble. Building grows the village, but the builders eat, so keep the stores full.</li><li><b>Play one.</b> It happens at once, then the season plays out. Your people do their jobs on their own.</li><li><b>See what happened</b>: a short report, and sometimes an event that asks what you will do.</li></ol>
    <p>${ch ? `<b>Your goal:</b> finish all five chapters within ${v.config.years} years for the best score you can.` : `<b>Your goal:</b> five chapters guide you from a camp to a village with a stone keep. After that, it is yours.`}</p>
    <p class="note">Not sure which card? The one marked <b>👉 suggested</b> is what the village needs most. Want more control? The other tabs let you build and give jobs yourself.</p>
    </div><div class="cf"><button class="btn gold big" data-a="nextQ">Let's begin</button></div></div></div>`;
}
// first-year tips, shown under the season report
const TIPS = { 1: "Summer is the best growing season. Keep the woodshed busy: winter burns twice as much firewood as spring.",
  2: "Autumn gives the biggest harvest. Then comes winter: the fields give nothing, so the food in store now has to last until spring.",
  3: "In winter, nobody can farm. Move field workers to cutting wood, hunting or fishing.",
  4: "You made it through the first winter! Chapter 2 opens new buildings. The chapter goals are on the Valley tab." };
function reportHTML() {
  const v = EF.PV, r = v.report, c = C(); if (!r) return "";
  const se = r.turn % 4, yr = 1 + Math.floor(r.turn / 4);
  const made = Object.entries(r.made).filter(([, n]) => n >= 0.5).map(([g, n]) => `<span class="tag">${goodPic(g, "xs")} +${Math.round(n)} ${esc(gname(g).toLowerCase())}</span>`).join(" ");
  const lines = [];
  if (r.played) lines.push(`<b>🃏 ${esc(r.played.lines.join(" "))}</b>`);
  lines.push(`Everyone needed ${r.need} food; ${r.short > 0 ? `<b class="bad">${Math.ceil(r.short)} short</b>, ${r.hungry} went hungry` : "everyone ate"}.${r.spoiled >= 1 ? ` ${Math.round(r.spoiled)} fresh food spoiled.` : ""}`);
  if (r.burnt >= 1) lines.push(`Homes burned ${Math.round(r.burnt)} firewood.${r.coldHomes ? ` <b class="bad">${r.coldHomes} home${r.coldHomes > 1 ? "s" : ""} went cold.</b>` : ""}`);
  if (r.coatsShort) lines.push(`<b class="bad">${r.coatsShort} had no coat for the winter.</b>`);
  if (r.built.length) lines.push(`Finished: ${r.built.map(t => esc(bd(t).name)).join(", ")}.`);
  if (r.births.length) lines.push(`👶 Born: ${r.births.map(esc).join(", ")}.`);
  if (r.deaths.length) { const gs = (v.graves || []).filter(g => g.turn === r.turn); lines.push(gs.length ? gs.map(g => `🕯️ <b>${esc(g.name)}</b>, ${g.age}, died ${esc(g.why)}.`).join("<br>") : `🕯️ Died: ${r.deaths.map(esc).join(", ")}.`); }
  if (r.left.length) lines.push(`🚶 Left the valley: ${r.left.map(esc).join(", ")}.`);
  if (r.tended) lines.push(`Healers tended ${r.tended}.${r.untended ? ` <b class="bad">${r.untended} went untended.</b>` : ""}`);
  for (const l of r.lines) lines.push(esc(l));
  for (const st of r.stories) lines.push(`<i>${esc(st)}</i>`);
  const tip = TIPS[v.turn] && EF.set.hints !== false ? `<p class="tip">💡 ${esc(TIPS[v.turn])}</p>` : "";
  const rimg = r.deaths.length && artSrc("scene.burial") ? artSrc("scene.burial") : artSrc("scene." + ["spring", "summer", "autumn", "winter"][se]);
  return `<div class="ef-card"><div class="cd report">${rimg ? `<img alt="" src="${rimg}">` : ""}<div class="cb"><small>What happened</small><h2>${SEASONS[se]}, year ${yr}</h2>
    ${made ? `<p>${made}</p>` : ""}<ul class="rep">${lines.map(l => `<li>${l}</li>`).join("")}</ul>${tip}</div><div class="cf"><button class="btn gold big" data-a="nextQ">On to ${SEASONS[v.season].toLowerCase()}</button></div></div></div>`;
}
EF.on.nextQ = () => { EF.queue.shift(); snd("ui", "tap"); render(); };
EF.on.choose = d => EF.send({ type: "choose", k: d.k });
EF.on.showCard = () => { EF.showCard = true; render(); };

// ---- generic handlers ----
EF.on.tab = d => { EF.tab = d.id; EF.sheet = null; snd("ui", "tap"); render(); window.scrollTo && window.scrollTo(0, 0); if (EF.host) EF.host.scrollTop = 0; };
EF.on.sheet = d => { EF.sheet = Object.assign({}, d); if (d.id === "rulesEdit") EF.ruleDraft = null; snd("ui", "open"); render(); };
EF.on.close = () => { EF.sheet = null; snd("ui", "close"); render(); };
EF.on.closeBg = (d, el, ev) => { if (ev.target === el) EF.on.close(); };
EF.on.menu = () => { EF.sheet = { id: "menu" }; render(); };
EF.on.rules = () => { EF.sheet = { id: "help" }; render(); };
EF.on.endAsk = () => { EF.sheet = { id: "end" }; render(); };
EF.on.endSeason = async () => {
  EF.sheet = null; snd("fx", "endseason");
  const ok = await EF.send(Object.assign({ type: "season" }, packPlan()));
  if (!ok) render();
};

// =============================================================== render
function render() { try { render1(); } catch (e) { oops("screen", e); } }
function render1() {
  if (!EF.host) return;
  if (EF.pendingFlash && !EF.queue.length && !(EF.PV && EF.PV.step === "event")) {
    EF.flash = EF.pendingFlash; EF.pendingFlash = null;
    clearTimeout(EF.flashT); EF.flashT = setTimeout(() => { EF.flash = null; render(); }, 3500);
  }
  const keep = EF.host.querySelector(".mapwrap"), mx = keep ? keep.scrollLeft : null;
  const sh = EF.host.querySelector(".ef-sheet .sh"), sy = sh ? sh.scrollTop : 0;
  const sc = EF.host.querySelector(".ef-body, .ef-scroll"), sTop = sc ? sc.scrollTop : 0, sKey = EF.scrollKey;
  let html;
  if (EF.page === "title" && EF.practice) html = titleScreen();
  else if (!EF.V) html = `<div class="ef-title"><p>Opening the valley…</p></div>`;
  else html = gameScreen();
  if (!html.startsWith('<div class="ef-game"')) html = `<div class="ef-scroll">${html}</div>`;
  const dusk = EF.set.light ? "" : "dusk"; EF.host.classList.toggle("dusk", !!dusk);
  EF.host.innerHTML = `<div class="ef ${EF.set.big ? "big" : ""} ${dusk}">${html}${EF.V && EF.page !== "title" ? overlayHTML() : ""}${sheetHTML()}</div>`;
  const mw = EF.host.querySelector(".mapwrap");
  if (mw) { if (mx != null) mw.scrollLeft = mx; else mw.scrollLeft = (mw.scrollWidth - mw.clientWidth) * 0.45; }
  const sh2 = EF.host.querySelector(".ef-sheet .sh"); if (sh2 && sy) sh2.scrollTop = sy;
  // keep the scroll place across redraws of the same screen; a new tab or screen starts at the top
  const sc2 = EF.host.querySelector(".ef-body, .ef-scroll"); EF.scrollKey = (EF.page || "") + "/" + (EF.V ? EF.V.step : "") + "/" + EF.tab + "/" + (sc2 ? sc2.className : "");
  if (sc2 && sTop && sKey === EF.scrollKey) sc2.scrollTop = sTop;
  const nm = EF.host.querySelector("[data-in=vname]"); if (nm) nm.addEventListener("input", e => { EF.setup.name = e.target.value; const b = EF.host.querySelector("[data-a=found]"); if (b) b.textContent = "Found " + (e.target.value || "the village"); });
  const det = EF.host.querySelector("details[data-tog]"); if (det) det.addEventListener("toggle", () => { EF.setup.open = det.open; });
  if (EF.hl) {
    const t = EF.host.querySelector(`[data-hl="${EF.hl}"]`);
    if (t) { t.classList.add("hl"); if (EF.hlDone !== EF.hl) { EF.hlDone = EF.hl; try { t.scrollIntoView({ block: "center", behavior: "smooth" }); } catch {} } }
  }
  music();
}
function music() {
  const v = EF.V;
  if (EF.page === "title" || !v || v.step === "setup") return snd("music", "title");
  if (v.over) return snd("music", null);
  const se = ["spring", "summer", "autumn", "winter"][v.season];
  // a death being reported: mourning
  const q = (EF.queue || [])[0];
  if (q && q.kind === "report" && v.report && (v.report.deaths || []).length) return snd("music", "mourning");
  // an event card waiting for an answer: music to match it
  const ev = v.step === "event" && v.card ? (U.ix(C()).ev[v.card.id] || {}) : null;
  const MAP = { raiders: "raid", hostage: "raid", wolves: "danger", bear: "danger", fever: "plague", cough: "plague", sealhouse: "plague",
    killing: "mourning", accident: "mourning", cavein: "mourning", famine: "mourning", wedding: "festival", festival: "festival", harvest: "festival",
    thief: "night", stranger: "night", seedgrain: "night", leaving: "night" };
  if (ev) return snd("music", MAP[v.card.id] || (ev.kind === "threat" ? "danger" : ev.kind === "dilemma" ? "night" : se));
  snd("music", se);
}
// an unexpected error: say so on screen (instead of a button that silently does nothing) and keep the game usable
function oops(where, e) {
  try { console.error("Emberfold", where, e); } catch {}
  EF.busy = false; EF.lastError = where + ": " + ((e && e.message) || e);
  toast("Something went wrong (" + EF.lastError.slice(0, 120) + "). Your village is saved. Reload the page if anything looks stuck.", true);
}
function click(ev) {
  snd("unlock");
  const el = ev.target.closest("[data-a]"); if (!el || !EF.host.contains(el)) return;
  if (el.disabled) return;
  const f = EF.on[el.dataset.a];
  if (el.dataset.a !== "go" && el.dataset.a !== "closeBg") EF.hl = null;
  if (f) { ev.preventDefault(); ev.stopPropagation(); try { const r = f(el.dataset, el, ev); if (r && r.catch) r.catch(e => oops(el.dataset.a, e)); } catch (e) { oops(el.dataset.a, e); } }
}

EF.rulesHTML = function () {
  return `<h3>How to play Emberfold</h3>
  <p>A handful of settlers have crossed the mountains into an empty valley with a cart of supplies. You decide what they do, one season at a time. Keep them fed, warm and well, and turn a camp into a village.</p>
  <h4>The goal</h4><ul><li><b>Five chapters</b> lead the way: get through the first winter, put down roots, make your own tools and coats, build a proper village, and raise a stone keep. Each chapter brings newcomers, a cart of goods and new buildings.</li>
  <li><b>Endless:</b> no time limit. After the chapters, milestones mark the big moments.</li>
  <li><b>Challenge:</b> finish all five chapters within ${R.CHALLENGE_YEARS} years. Your score counts people (10 each), chapters (150), milestones (50) and every season to spare (20).</li></ul>
  <h4>Each season</h4><ol><li><b>Pick one of three cards</b> on the <b>Season</b> tab. Each shows what it costs (red if you are short) and what you get. It happens at once.</li>
  <li><b>The season plays out.</b> Your people work on their own: farming, cutting wood, making things in the workshops you have built.</li>
  <li><b>Read what happened</b>: the numbers at the top change, a short report shows the rest, and sometimes an event asks you to decide.</li></ol>
  <h4>Medals</h4><p>In Challenge mode, finishing the five chapters in 12 years earns 🥉 bronze. 🥈 Silver: by year 10 with 35 people. 🥇 Gold: by year 9 with 38 people and nobody dead of hunger. Every year after the third is harder than the last: colder winters, more trouble, leaner hunts.</p>
  <h4>Special cards</h4><ul><li><b>✨ Rare cards</b> shimmer gold: a caravan, old ruins, a buried hoard. Grab them.</li>
  <li><b>🎲 Gambles</b> show the odds. Roll high and you win big; roll low and someone gets hurt.</li>
  <li><b>👪 Your people</b>: weddings, apprentices, someone who needs cheering up.</li>
  <li><b>📜 Requests</b>: the village asks for something by a deadline. Do it for a reward.</li>
  <li><b>🔥 Streak</b>: three seasons in a row with nobody hungry, cold or dead earns a fourth card.</li>
  <li><b>🔄 New cards</b>: once a year you can swap your whole hand.</li></ul>
  <p>The card marked <b>👉 suggested</b> is what the village needs most. Want more control? On <b>Valley</b> and <b>Work</b> you can build and give jobs yourself as well (builders then put things up over the coming seasons).</p>
  <h4>Keeping people alive</h4><ul><li><b>Food:</b> adults eat 2 a season, children 1. Fields give a little in spring, more in summer, the most in autumn and <b>nothing in winter</b>, so fill the stores in autumn. Fresh food spoils; grain and smoked food keep.</li>
  <li><b>Firewood:</b> every home burns some, winter most. The woodshed turns wood into firewood.</li>
  <li><b>Coats:</b> one each for the winter. Hunters bring hides, the tannery makes leather, the weaver makes coats.</li>
  <li><b>Beds:</b> people without a home are cold and unhappy. Couples only have children when there are free beds.</li>
  <li><b>Tools</b> make every job go faster and slowly wear out. The trader always has some; later a mine, smelter and smithy make your own.</li>
  <li><b>Healers</b> tend the sick and hurt; medicine cures sickness, poultices heal injuries.</li></ul>
  <h4>People</h4><p>Everyone has traits, skills that grow with practice, and a mood. Unhappy people work slower and may leave. People marry, have children, grow old and die. Children help from age 10 and work fully from 14.</p>
  <h4>Village rules</h4><p>When you found a village you can open <i>More choices</i> to change its 30 rules. <b>Story</b> choices lean toward people and trouble (like RimWorld); <b>Homestead</b> choices lean toward seasons and planning (like Banished). Most can be changed at the start of any spring, on the Book tab.</p>`;
};

function mount(host, api) {
  EF.host = host; host.classList.add("ef-host"); EF.api = api; EF.C = api.content; EF.practice = api.mode === "practice"; EF.V = null; EF.S = null; EF.plan = null; EF.queue = []; EF.sheet = null;
  host.addEventListener("click", click);
  fetch(BASE + "art.json").then(r => (r.ok ? r.json() : {})).then(m => { EF.art = m || {}; if (EF.host) render(); }).catch(() => {});
  if (EF.practice) { EF.page = "title"; render(); }
  else { EF.page = "game"; render(); }
}
function update(p) {
  if (!p || !p.view) return;
  gotView(p.view);
  if (!p.view.joined.includes("A") && !p.view.over && !EF.autoJoined) { EF.autoJoined = true; EF.send({ type: "join" }); }
}
function unmount() { if (EF.host) { EF.host.removeEventListener("click", click); EF.host.innerHTML = ""; EF.host.classList.remove("ef-host"); } EF.host = null; snd("music", null); }
window.GameClient = { mount, update, unmount, rulesHTML: () => EF.rulesHTML() };
})();
