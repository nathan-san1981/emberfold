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
// art hooks: every picture has a stable name (client/art-<id>.webp, listed in art.json; tools/artlist.py adds new files).
// A picture not there yet shows the fallback (or nothing); a listed file that fails to load falls back too, once.
EF.miss = new Set();
// monster pictures (monster-*) are tried by name even before art.json lists them, so they show as soon as the files land
const probeSrc = id => (EF.miss.has(id) ? "" : artSrc(id) || (/^monster-/.test(id) ? BASE + "art-" + id + ".webp" : ""));
function hookImg(id, fb, cls) {
  const src = probeSrc(id);
  if (src) return `<img alt="" class="${cls || ""}" data-hook="${esc(id)}" data-fb="${esc(fb || "")}" src="${src}">`;
  return fb ? `<img alt="" class="${cls || ""}" src="${fb}">` : "";
}
function hookFail(ev) {
  const img = ev.target; if (!img || img.tagName !== "IMG" || !img.dataset || !img.dataset.hook) return;
  EF.miss.add(img.dataset.hook); const fb = img.dataset.fb, emo = img.dataset.emoji; delete img.dataset.hook;
  if (fb) img.src = fb; else if (emo) { const i = document.createElement("i"); i.textContent = emo; img.replaceWith(i); } else img.remove();
}
// animations play once: the screen is redrawn on every tap, so anything that pops in asks first whether it already did
EF.anim = new Set();
const once = k => { if (EF.anim.has(k)) return ""; EF.anim.add(k); if (EF.anim.size > 400) EF.anim = new Set([k]); return " anim"; };
const chTotal = v => (v.config.mode === "short" && !v.result ? (v.config.chapters || 3) : C().game.chapters.length);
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
const emptyPlan = () => ({ jobs: {}, build: [], clear: [], recipes: {}, crops: {}, demolish: [], first: [], unpin: [], trade: null });
function preview() {
  if (!EF.V || EF.V.step === "setup" || EF.V.over) { EF.PV = EF.V; EF.planErr = null; return; }
  const r = U.withPlan(C(), EF.V, packPlan());
  EF.PV = r.v; EF.planErr = r.error;
}
function packPlan() {
  const p = EF.plan, o = {};
  for (const k of ["jobs", "recipes", "crops"]) if (Object.keys(p[k]).length) o[k] = p[k];
  for (const k of ["build", "clear", "demolish", "first"]) if ((p[k] || []).length) o[k] = p[k];
  const un = (p.unpin || []).filter(id => p.jobs[id] != null); if (un.length) o.unpin = un;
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
        const r = v.report || {}, big = (r.deaths || []).length;
        if ((r.built || []).length) setTimeout(() => toast(`🎉 Built: ${r.built.map(t => bd(t).name).join(", ")}`), 400);
        if (r.chapter && r.turn === v.turn - 1) EF.queue.push({ kind: "chapter", ch: r.chapter });
        if (big && v.report) EF.queue.push({ kind: "report" });
      } else {
        EF.last = null;
        for (const card of v.seen || []) EF.queue.push({ kind: "card", card });
        if (v.report && v.report.chapter && v.report.turn === v.turn - 1) EF.queue.push({ kind: "chapter", ch: v.report.chapter });
        if (v.report) EF.queue.push({ kind: "report" });
      }
    } else if (prev.step === "event") {
      const last = (v.seen || [])[v.seen.length - 1];
      if (last && last.chose) EF.queue.unshift({ kind: "card", card: last, resolved: true, key: prev.n });   // the same card, now showing what happened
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
    <div class="col">${can ? `<button class="btn gold big" data-a="continue">Continue ${esc(save.config.name)} <small>${SEASONS[save.turn % 4]}, year ${1 + Math.floor(save.turn / 4)} · ${save.people.length} people${save.config.mode === "challenge" ? " · challenge" : save.config.mode === "short" ? " · short story" : ""}</small></button>` : ""}
    <button class="btn ${can ? "" : "gold big"}" data-a="quickStart">${can ? "Start a new village" : "Start a village"}<small>A short story on Gentle: 3 chapters, about half an hour</small></button>
    <button class="btn" data-a="newVillage">Choose how to play…</button>
    <button class="btn" data-a="rules">How to play</button></div>
    ${best() ? `<p class="note">Best challenge score on this device: <b>${best()}</b>${MEDALS[store.get(SAVE + ".medal", "")] ? ` · best medal ${MEDALS[store.get(SAVE + ".medal", "")]}` : ""}</p>` : ""}
    ${EF.practice ? `<p class="note">This is a try-out village saved in this browser only. Clearing the browser loses it.</p>` : ""}</div>`;
}
const best = () => store.get(SAVE + ".best", 0);
EF.on = {};
EF.on.newVillage = () => {
  const save = store.get(SAVE, null);
  if (save && !save.over && save.step !== "setup" && !confirm(`Start a new village? ${save.config.name} will be lost.`)) return false;
  const a = new Uint32Array(1); try { crypto.getRandomValues(a); } catch { a[0] = Date.now(); }
  EF.S = R.newGame(EF.C, a[0] | 0); EF.S = R.apply(EF.C, EF.S, { type: "join" }, "A");
  EF.page = "game"; EF.V = null; EF.plan = emptyPlan(); EF.queue = []; EF.setup = null; EF.tab = "season"; EF.pick = null;
  gotView(R.view(EF.C, EF.S, "A"));
};
// one tap: a short story on Gentle with the usual rules; "Choose how to play" opens the full setup
EF.on.quickStart = async () => {
  if (EF.on.newVillage() === false) return;
  EF.setup = setupDefaults();
  await EF.on.found();
};
EF.on.continue = () => { const s = store.get(SAVE, null); if (!s) return; EF.S = s; EF.page = "game"; EF.tab = "season"; EF.pick = null; EF.V = null; EF.plan = null; EF.queue = []; gotView(R.view(EF.C, EF.S, "A")); };
EF.on.home = () => { EF.page = "title"; EF.sheet = null; render(); };

// =============================================================== setup: the village rules
const LEAN = { S: ["Story", "st"], H: ["Homestead", "hm"], N: ["Either", "nt"] };
const setupDefaults = () => ({ name: "Emberfold", mode: "short", preset: "balanced", diff: "gentle", opts: R.presetOpts(C(), "balanced"), open: false });
function setupScreen() {
  const g = C().game;
  if (!EF.setup) EF.setup = setupDefaults();
  const st = EF.setup, full = Object.assign({}, st.opts), L = R.lean(C(), full);
  const presets = Object.entries(g.presets).map(([id, p]) => `<button class="preset ${st.preset === id ? "on" : ""}" data-a="preset" data-id="${id}"><b>${esc(p.name)}</b><span>${esc(p.desc)}</span><em class="lean ${id === "storyteller" ? "st" : id === "homesteader" ? "hm" : "nt"}">${id === "storyteller" ? "Leans Story" : id === "homesteader" ? "Leans Homestead" : "Even"}</em></button>`).join("");
  const groups = {};
  for (const o of g.options) (groups[o.group] = groups[o.group] || []).push(o);
  const optRows = Object.entries(groups).map(([gname2, list]) => `<h3>${esc(gname2)}</h3>` + list.map(o => {
    const v = full[o.id] == null ? o.def : full[o.id];
    return `<div class="opt"><div class="opt-h"><b>${esc(o.name)}</b>${g.fixedOptions.includes(o.id) ? `<small>set once</small>` : ""}<p>${esc(o.help)}</p></div><div class="chips">${o.choices.map((ch, i) => `<button class="chip ${i === v ? "on" : ""}" data-a="setOpt" data-id="${o.id}" data-v="${i}">${esc(ch.label)} <em class="lean ${LEAN[ch.lean][1]}">${LEAN[ch.lean][0]}</em></button>`).join("")}</div></div>`;
  }).join("")).join("");
  const mode = (id, title, text) => `<button class="preset mode ${st.mode === id ? "on" : ""}" data-a="mode" data-id="${id}"><b>${title}</b><span>${text}</span></button>`;
  const DIFF = { gentle: "A fuller cart, milder winters, fewer threats. The 👉 suggested card is always marked. Best for a first village.",
    standard: "The usual valley. Each year is a little harder, and if you lose 4 in 10 of your people the village can break up.",
    harsh: "A thin cart, cruel winters, stronger raiders. You decide what each workshop makes. Lose 3 in 10 and the village can break up." };
  return `<div class="ef-setup">
    ${artSrc("scene.founding") ? `<img class="hero" alt="" src="${artSrc("scene.founding")}">` : ""}
    <h2>A new village</h2>
    <label class="field">Name of the village <input data-in="vname" maxlength="30" value="${esc(st.name)}"></label>
    <h3>How long?</h3>
    <div class="presets">${mode("short", "📖 Short story", "Three chapters, about half an hour. It ends after 6 years with what became of everyone.")}
      ${mode("endless", "🔥 Endless", "No time limit. Five chapters guide you, then the village is yours to grow.")}
      ${mode("challenge", `🏆 Challenge`, `All five chapters within ${R.CHALLENGE_YEARS} years, for a score and a medal.`)}</div>
    <h3>How forgiving?</h3>
    <div class="chips">${Object.entries(g.difficulty).map(([id, d]) => `<button class="chip ${st.diff === id ? "on" : ""}" data-a="diff" data-id="${id}">${esc(d.name)}${id === "gentle" ? " (first time)" : ""}</button>`).join("")}</div>
    <p class="note">${DIFF[st.diff] || ""}</p>
    <div class="row end"><button class="btn" data-a="home">Back</button><button class="btn gold big" data-a="found">Found ${esc(st.name || "the village")}</button></div>
    <details ${st.open ? "open" : ""} data-tog="open"><summary>For experienced players: the 30 village rules</summary>
      <p class="note">You do not need these. The usual rules are already set.</p>
      <div class="presets">${presets}</div>
      ${meter(L)}
      <p class="note">Each choice says which way it leans. <b class="lean st">Story</b> is more about the people and the trouble that finds them. <b class="lean hm">Homestead</b> is more about the seasons, planning and stores.</p>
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
    ${v.over || EF.tab === "season" ? "" : nextBar()}${v.over ? "" : (EF.tab === "season" && cardMode(v)) ? playBar(v) : endBar()}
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
  const fly = k => F[k] ? `<em class="fly${once("fly:" + v.turn + ":" + k)} ${F[k] > 0 ? "up" : "down"}">${F[k] > 0 ? "+" : ""}${F[k]}</em>` : "";
  const LBL = { food: "food", firewood: "firewood", wood: "wood", stone: "stone", tools: "tools", coats: "coats", medicine: "medicine" };
  const warn = (bad, s, k) => `<span class="res ${bad ? "warn" : ""}" title="${LBL[k] || ""}">${s}${k && LBL[k] ? `<small class="lbl">${LBL[k]}</small>` : ""}${k ? fly(k) : ""}</span>`;
  const yrs = (v.config.mode === "challenge" || v.config.mode === "short") && !v.result ? `/${v.config.years}` : "";
  const chap = v.result && v.config.mode === "challenge" ? (v.result.won ? "🏆 " : "⌛ ") + v.result.score : v.chapter >= C().game.chapters.length ? "★" : `Ch ${Math.min(chTotal(v), v.chapter + 1)}/${chTotal(v)}`;
  return `<header class="ef-top"><div class="t1"><b class="vname">${esc(v.config.name)}</b><span class="when">${SEASONS[v.season]} · yr ${v.year}${yrs}</span><span class="res0 ${(breakup(v) || {}).near ? "bad" : ""}">👪 ${v.people.length}${fly("people")}</span><button class="chal" data-a="tab" data-id="book" title="Chapter goals">${chap}</button>
      <button class="ic" data-a="sound" title="Sound" aria-label="Sound and menu">♪</button><button class="ic" data-a="menu" title="Menu" aria-label="Menu">☰</button></div>
    <div class="t2" data-a="tab" data-id="stores" data-coach="stores">${warn(food / need < 1.5, `🍞 ${n0(food)}`, "food")}${warn(n0(G.firewood) < (f.winterFire || 0) && v.season >= 1, `🔥 ${n0(G.firewood)}`, "firewood")}${warn(false, `🪵 ${n0(G.wood)}`, "wood")}${warn(false, `🪨 ${n0(G.stone)}`, "stone")}${warn(n0(G.tools) < v.people.filter(U.isAdult).length / 2, `🔨 ${n0(G.tools)}`, "tools")}${warn(n0(G.coats) < v.people.length, `🧥 ${n0(G.coats)}`, "coats")}${warn(false, `🧪 ${n0(G.medicine)}`, "medicine")}<span class="res more" aria-label="Stores">›</span></div></header>`;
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
// on the season tab: once a card is picked, the play button stays on screen
function playBar(v) {
  if (v.step !== "plan" || EF.pick == null || !v.hand[EF.pick]) return "";
  const info = U.cardInfo(C(), v, v.hand[EF.pick]); if (!info.ok) return "";
  const se = SEASONS[v.season].toLowerCase(), n = planCount();
  return `<div class="ef-end playbar"><button class="btn gold big" data-a="play" ${EF.busy ? "disabled" : ""}>▶ Play “${esc(info.title)}”${n ? ` + ${n} change${n > 1 ? "s" : ""}` : ""}<small>and end the ${se}</small></button></div>`;
}
function endBar() {
  const v = EF.PV;
  if (v.step === "event") return `<div class="ef-end"><button class="btn gold big" data-a="showCard">An event needs your answer</button></div>`;
  const w = warnings(v);
  if (cardMode(v)) return `<div class="ef-end">${w.length ? `<button class="warnbtn" data-a="sheet" data-id="warn">⚠️ ${w.length}</button>` : ""}<button class="btn gold big" data-a="tab" data-id="season" data-hl="end">🃏 Back to the season cards${planCount() ? ` <span class="pcount">${planCount()} planned</span>` : ""}</button></div>`;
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
    const hk = cardArtId(cd), hpic = hk ? hookImg(hk, "", "hook") : "";
    const art = pa ? `${hpic}<span class="faces ${hpic ? "over" : ""}">${face(pa)}${pb ? face(pb) : ""}</span>` : info.pic && artSrc(info.pic) ? `<img alt="" src="${artSrc(info.pic)}">` : hpic ? `${hpic}<i class="under">${info.emoji || "🃏"}</i>` : `<i>${info.emoji || "🃏"}</i>`;
    const kind = info.rare ? "rare" : info.gamble ? "gamble" : cd.id === "bury" ? "folk grave" : pa ? "folk" : cd.bonus ? "bonus" : "";
    const tag = info.rare ? `<em class="ktag rare">✨ rare</em>` : info.gamble ? `<em class="ktag gamble">🎲 gamble</em>` : cd.id === "bury" ? `<em class="ktag folk">🕯️ the dead</em>` : pa ? `<em class="ktag folk">👪 your people</em>` : cd.bonus ? `<em class="ktag bonus">⭐ streak card</em>` : "";
    return `<button class="scard ${kind} ${on ? "on" : ""} ${info.ok ? "" : "no"} ${deal ? "deal" : ""}" style="--d:${i * 110}ms" data-a="pick" data-i="${i}" ${info.ok ? "" : "disabled"}>
      <span class="sart">${art}</span><span class="sbody"><b>${esc(info.title)}</b>
      <span class="tags">${tag}${!tag && ROLE[role] ? `<em class="ktag role ${role}">${ROLE[role]}</em>` : ""}${cd.tip && EF.set.hints !== false ? `<em class="sugg-tag">👉 suggested</em>` : ""}</span>
      <span class="chips2">${cost}${ration}${gains}${info.risk && !info.gamble ? `<span class="gch risk">⚠️ risky</span>` : ""}</span>
      ${(info.gain || []).slice(0, 1).map(x => `<span class="sline">${esc(x)}</span>`).join("")}
      ${on ? `<span class="sdetail">${(info.gain || []).slice(1).map(x => `<span class="sline">${esc(x)}</span>`).join("")}
        ${(info.odds || []).length ? `<span class="odds">${info.odds.map(o => `<span>${esc(o)}</span>`).join("")}</span>` : ""}
        ${info.risk ? `<span class="srisk">⚠️ ${esc(info.risk)}</span>` : ""}
        ${info.why ? `<span class="swhy"><b>Why:</b> ${esc(info.why)}</span>` : ""}
        ${alreadyHTML(v, cd)}</span>` : `${alreadyHTML(v, cd) ? `<span class="smore">📋 already have or planned · tap for more</span>` : ""}`}
      ${info.ok ? "" : `<span class="srisk">${esc(info.no || "Not now")}</span>`}</span></button>`;
  }).join("");
}
// the stable picture name for a season card (art hooks; see ART-WANTED.md)
function cardArtId(cd) {
  if (cd.id === "mhunt") return "monster-" + cd.m;
  if (cd.id === "mtorch") return "card.torches";
  if (cd.id === "party") return "card.party." + cd.k;
  if (cd.id === "rare" || cd.id === "gamble") return `card.${cd.id}.${cd.k}`;
  if (["feast", "settlers", "rest", "clear", "rally", "retool", "organise", "wed", "tale", "bury"].includes(cd.id)) return "card." + cd.id;
  return "";
}
// does the village already have (or plan) what this card offers? say so on the card
function haveLine(v, t) {
  const same = v.blds.filter(b => b.t === t), plan = same.filter(b => isPlanned(b.k)).length, wip = same.filter(b => b.bp > 0 && !isPlanned(b.k)).length, done = same.filter(b => b.bp <= 0).length;
  const card = (v.hand || []).some(cd => cd.id === "build" && cd.t === t) ? "a season card offers one too" : "";
  const bits = [done && `${done} built`, wip && `${wip} being built`, plan && `${plan} planned this season`, card].filter(Boolean);
  return bits.length ? `<span class="have">You have: ${esc(bits.join(", "))}</span>` : "";
}
function alreadyHTML(v, cd) {
  const out = [];
  if (cd.t && (cd.id === "build" || cd.id === "rush")) {
    const same = v.blds.filter(b => b.t === cd.t), plan = same.filter(b => isPlanned(b.k)).length, wip = same.filter(b => b.bp > 0 && !isPlanned(b.k)).length, done = same.filter(b => b.bp <= 0).length;
    if (cd.id === "build") {
      if (plan) out.push(`📋 You already planned ${plan === 1 ? "one" : plan} this season`);
      if (wip) out.push(`🏗️ ${wip === 1 ? "One is" : wip + " are"} being built now`);
      if (done) out.push(`✅ You have ${done} already`);
    }
  }
  if (cd.id === "clear") {
    if ((EF.plan && (EF.plan.clear || []).includes(cd.area))) out.push("📋 You already planned to clear land here this season");
    else if (U.clearingIn(v, cd.area)) out.push("🏗️ Land here is already being cleared");
  }
  if (cd.id === "settlers" && v.people.some(p => p.born === v.turn)) out.push("New people arrived this season already");
  return out.length ? `<span class="salready">${out.map(esc).join("<br>")}</span>` : "";
}
// cut a line at a word boundary, with an ellipsis
function shorten(t, n) { t = String(t || ""); if (t.length <= n) return t; const cut = t.slice(0, n + 1).replace(/\s+\S*$/, ""); return (cut.length > n * 0.5 ? cut : t.slice(0, n)).replace(/[,;:.\s]+$/, "") + "…"; }
function lastSeasonHTML(v, compact) {
  const L = EF.last, r = v.report; if (!L || L.turn !== v.turn || !r) return "";
  const evName = id => (U.ix(C()).ev[id] || {}).name || "";
  const items = [];
  if (r.played) {
    const roll = r.played.roll;
    items.push(`<div class="reveal ${roll ? (v.lastRoll && v.lastRoll.good ? "good" : "bad") : ""}${once("reveal:" + v.turn)}">${roll ? `<span class="dice">🎲<b>${roll}</b>${r.played.need ? `<small>needed ${r.played.need}+</small>` : ""}</span>` : "<span class='dice'>🃏</span>"}<span>${esc(r.played.lines.join(" "))}</span></div>`);
  }
  const ev = L.seen.filter(cd => cd.id !== "quiet" && evName(cd.id)).map(cd => `<li><b>${esc(evName(cd.id))}.</b> ${esc(cd.out || cd.text)}${cd.after ? `<span class="aft">${esc(cd.after.replace(/\n/g, " "))}</span>` : ""}</li>`);
  const news = [];
  if (r.short > 0) news.push(`<li class="bad">${Math.ceil(r.short)} food short: ${r.hungry} went hungry.</li>`);
  if (r.coldHomes) news.push(`<li class="bad">${r.coldHomes} home${r.coldHomes > 1 ? "s" : ""} went cold.</li>`);
  if (r.coatsShort) news.push(`<li class="bad">${r.coatsShort} had no coat.</li>`);
  for (const g of (v.graves || []).filter(g => g.turn === r.turn)) news.push(`<li class="bad">🕯️ ${esc(g.name)}, ${g.age}, died ${esc(g.why)}.</li>`);
    if (r.births.length) news.push(`<li>👶 Born: ${r.births.map(esc).join(", ")}.</li>`);
  if (r.left.length) news.push(`<li class="bad">🚶 Left: ${r.left.map(esc).join(", ")}.</li>`);
  for (const l of r.lines) if (/^(⭐|🔥|⚔️|The request|The good-season|A relief|Chapter)/.test(l)) news.push(`<li class="${/^⚔️/.test(l) ? "monl" : ""}">${esc(l)}</li>`);
  const mv = r.jobMoves || [];
  if (mv.length) news.push(`<li>🔁 Job changes: ${mv.slice(0, 5).map(m => `${esc(m.name)}: ${esc(m.from)} → ${esc(m.to)} (${esc(m.why)})`).join("; ")}${mv.length > 5 ? `; and ${mv.length - 5} more` : ""}.</li>`);
  const st = (r.stories || [])[0]; if (st) news.push(`<li><i>${esc(st)}</i></li>`);
  const se = SEASONS[r.turn % 4].toLowerCase();
  const builtBanner = (r.built || []).length ? `<div class="builtnew${once("built:" + r.turn)}"><span class="pics">${r.built.map(t => bldPic(t, "sm")).join("")}</span><span><b>🎉 Built this ${se}!</b> ${r.built.map(t => esc(bd(t).name)).join(", ")} ${r.built.length > 1 ? "are" : "is"} finished and ready.</span></div>` : "";
  if (compact) {
    // the full "what happened" already popped up: here just one tidy line and the way back to it
    const bad = news.filter(x => /class="bad"/.test(x)).length;
    const head = r.played ? `🃏 ${esc(shorten((r.played.lines || []).join(" ").replace(/<[^>]+>/g, ""), 70))}` : "";
    return `${builtBanner}<div class="card last mini"><button class="lmini" data-a="fullReport"><b>Last ${se}</b><span>${head || "A quiet season."}${bad ? ` · <em class="bad">${bad} problem${bad > 1 ? "s" : ""}</em>` : ""}${ev.length ? ` · ${ev.length} event${ev.length > 1 ? "s" : ""}` : ""}</span><i>Full report ▸</i></button></div>`;
  }
  return `${builtBanner}<div class="card last"><div class="lhead"><b>Last ${se}</b><button class="link" data-a="fullReport">Full report ▸</button></div>${items.join("")}<ul>${ev.concat(news).join("") || `<li>A quiet season. Everyone ate${r.burnt >= 1 ? " and kept warm" : ""}.</li>`}</ul></div>`;
}
function requestHTML(v) {
  const q = v.request; if (!q) return "";
  return `<div class="req ${q.done ? "done" : ""}"><span class="rq">📜</span><span><b>${esc(q.from)} ask:</b> ${esc(q.text)}.<br><small>${q.done ? "✅ Done: the reward comes at the end of this season." : `${q.left} season${q.left === 1 ? "" : "s"} left`} · Reward: ${esc(q.rewardText)}</small></span></div>`;
}
function villageStrip(v) {
  const r = v.report || {}, fresh = new Set(EF.last && EF.last.turn === v.turn ? r.built || [] : []);
  const counts = {}; for (const b of v.blds) if (!(b.bp > 0)) counts[b.t] = (counts[b.t] || 0) + 1;
  const order = Object.keys(counts).sort((a, b) => (fresh.has(b) ? 1 : 0) - (fresh.has(a) ? 1 : 0));
  const pop = fresh.size ? once("vstrip:" + v.turn) : "";
  return `<div class="vstrip" data-a="tab" data-id="valley" title="See the valley">${order.map(t => `<span class="vb ${fresh.has(t) && pop ? "new" : ""}">${bldPic(t)}${counts[t] > 1 ? `<small>${counts[t]}</small>` : ""}</span>`).join("")}${(v.graves || []).length ? `<span class="gr">🪦 ${v.graves.length}</span>` : ""}</div>`;
}
// ---- what the player has planned on the other tabs, shown above the season cards ----
function planCount() { const p = EF.plan || {}; return (p.build || []).length + (p.clear || []).length + Object.entries(p.jobs || {}).filter(([id, k]) => { const q = EF.V && EF.V.people.find(x => x.id === id); return q && q.job !== k; }).length + Object.keys(p.recipes || {}).length + Object.keys(p.crops || {}).length + (p.demolish || []).length + ((p.first || []).length ? 1 : 0) + (p.trade && (Object.keys(p.trade.give || {}).length || Object.keys(p.trade.get || {}).length) ? 1 : 0); }
function planSummaryHTML(v) {
  const p = EF.plan, V = EF.V, c = C(), n = planCount();
  if (!n) return "";
  const area = id => (U.ix(c).area[id] || { name: "" }).name.replace(/^the /, "");
  const nameOf = (vv, k) => { if (!k || k === "idle") return "no job"; if (k === "build") return "building"; if (k === "guard") return "guard"; if (k === "heal") return "healing"; const b = vv.blds.find(x => x.k === k); return b ? bd(b.t).name : "a new place"; };
  const rows = [];
  const cost = {};
  (p.build || []).forEach((b, i) => { for (const [g, q] of Object.entries(bd(b.t).cost)) cost[g] = (cost[g] || 0) + q; });
  for (const a of p.clear || []) for (const [g, q] of Object.entries(c.map.clear.cost)) cost[g] = (cost[g] || 0) + q;
  if ((p.build || []).length) rows.push(`<div class="prow"><b>🏗️ To build</b><div class="pitems">${p.build.map((b, i) => `<span class="pitem">${bldPic(b.t, "sm")}<span>${esc(bd(b.t).name)}<small>${esc(area(b.area))}</small></span><button class="px" data-a="planUndo" data-what="build" data-i="${i}" aria-label="Remove ${esc(bd(b.t).name)} from the plan">✕</button></span>`).join("")}</div></div>`);
  if ((p.clear || []).length) rows.push(`<div class="prow"><b>🌲 Clear land</b><div class="pitems">${p.clear.map((a, i) => `<span class="pitem"><span>${esc(area(a))}</span><button class="px" data-a="planUndo" data-what="clear" data-i="${i}" aria-label="Don't clear ${esc(area(a))}">✕</button></span>`).join("")}</div></div>`);
  const jobs = Object.entries(p.jobs || {}).map(([id, k]) => [V.people.find(q => q.id === id), k]).filter(([q, k]) => q && q.job !== k);
  if (jobs.length) {
    const groups = {}; for (const [q, k] of jobs) (groups[k] = groups[k] || []).push(q);
    rows.push(`<div class="prow"><b>👷 Job changes</b><div class="pitems">${Object.entries(groups).map(([k, qs]) => `<span class="pitem"><span class="pfaces">${qs.slice(0, 3).map(q => face(q, "xs")).join("")}</span><span>${esc(qs.length > 3 ? qs.slice(0, 3).map(q => q.name).join(", ") + ` +${qs.length - 3}` : qs.map(q => q.name).join(", "))}<small>→ <b>${esc(nameOf(v, k))}</b>${qs.length === 1 ? ` (was ${esc(nameOf(V, qs[0].job))})` : ""}</small></span><button class="px" data-a="planUndo" data-what="job" data-id="${qs.map(q => q.id).join(",")}" aria-label="Keep their old jobs">✕</button></span>`).join("")}</div></div>`);
  }
  const recs = Object.entries(p.recipes || {}).map(([k, o]) => [V.blds.find(b => b.k === k), U.ix(c).rec[o.r]]).filter(([b, r]) => b && r);
  if (recs.length) rows.push(`<div class="prow"><b>🔨 Workshops</b><div class="pitems">${recs.map(([b, r]) => `<span class="pitem">${bldPic(b.t, "sm")}<span>${esc(bd(b.t).name)}<small>will make ${esc(r.name.toLowerCase())}</small></span><button class="px" data-a="planUndo" data-what="recipe" data-k="${b.k}" aria-label="Undo">✕</button></span>`).join("")}</div></div>`);
  const crops = Object.entries(p.crops || {}).map(([k, cr]) => [V.blds.find(b => b.k === k), cr]).filter(([b]) => b);
  if (crops.length) rows.push(`<div class="prow"><b>🌾 Fields</b><div class="pitems">${crops.map(([b, cr]) => `<span class="pitem"><span>Field<small>will grow ${esc(cr === "veg" ? "vegetables" : cr)}</small></span><button class="px" data-a="planUndo" data-what="crop" data-k="${b.k}" aria-label="Undo">✕</button></span>`).join("")}</div></div>`);
  if ((p.demolish || []).length) rows.push(`<div class="prow"><b>🧱 Take down</b><div class="pitems">${p.demolish.map((k, i) => { const b = V.blds.find(x => x.k === k); return b ? `<span class="pitem">${bldPic(b.t, "sm")}<span>${esc(bd(b.t).name)}</span><button class="px" data-a="planUndo" data-what="demolish" data-i="${i}" aria-label="Keep it">✕</button></span>` : ""; }).join("")}</div></div>`);
  if ((p.first || []).length) rows.push(`<div class="prow"><b>⬆ Build first</b><div class="pitems"><span class="pitem"><span>${esc(p.first.map(k => { const b = v.blds.find(x => x.k === k); return b ? (b.t === "_clear" ? "Clearing land" : bd(b.t).name) : ""; }).filter(Boolean).join(", "))}</span><button class="px" data-a="planUndo" data-what="first" aria-label="Undo">✕</button></span></div></div>`);
  if (p.trade && (Object.keys(p.trade.give || {}).length || Object.keys(p.trade.get || {}).length)) rows.push(`<div class="prow"><b>⚖️ Trade</b><div class="pitems"><span class="pitem"><span>Give ${esc(Object.entries(p.trade.give).map(([g, q]) => q + " " + good(g).name.toLowerCase()).join(", ") || "nothing")}<small>get ${esc(Object.entries(p.trade.get).map(([g, q]) => q + " " + good(g).name.toLowerCase()).join(", ") || "nothing")}</small></span><button class="px" data-a="planUndo" data-what="trade" aria-label="Cancel the trade">✕</button></span></div></div>`);
  const costTxt = Object.entries(cost).map(([g, q]) => goodChip(g, q, "cost" + (n0(V.goods[g]) < q ? " short" : ""))).join("");
  return `<div class="plansum"><div class="phead"><b>📝 Your plan for this ${SEASONS[v.season].toLowerCase()}</b> <span>· ${n} change${n > 1 ? "s" : ""}</span></div>
    ${rows.join("")}
    ${costTxt ? `<div class="prow"><b>Costs</b><div class="chips2">${costTxt}</div></div>` : ""}
    <p class="note">This all happens when you play a card. Tap ✕ to take something out.</p>
    <div class="row"><button class="btn sm" data-a="tab" data-id="valley">🗺️ Change on the map</button><button class="btn sm" data-a="tab" data-id="work">👷 Change jobs</button><button class="btn sm" data-a="planUndo" data-what="all">Undo all</button></div></div>`;
}
EF.on.planUndo = d => {
  if (d.what === "all") { EF.plan = emptyPlan(); if (EF.practice) store.set(SAVE + ".plan", EF.plan); preview(); render(); toast("Plan cleared."); return; }
  change(p => {
    if (d.what === "build") p.build.splice(+d.i, 1);
    else if (d.what === "clear") p.clear.splice(+d.i, 1);
    else if (d.what === "job") for (const id of String(d.id).split(",")) { delete p.jobs[id]; p.unpin = (p.unpin || []).filter(x => x !== id); }
    else if (d.what === "recipe") delete p.recipes[d.k];
    else if (d.what === "crop") delete p.crops[d.k];
    else if (d.what === "demolish") p.demolish.splice(+d.i, 1);
    else if (d.what === "first") p.first = [];
    else if (d.what === "trade") p.trade = null;
  });
};
function seasonTab() {
  const v = EF.PV, se = SEASONS[v.season].toLowerCase();
  if (v.step === "event") return `<div class="stage">${lastSeasonHTML(v)}<p class="note center">An event needs your answer first.</p><div class="col"><button class="btn gold big" data-a="showCard">See the event</button></div></div>`;
  if (!cardMode(v)) return `<div class="stage"><h2>${SEASONS[v.season]}, year ${v.year}</h2><p class="note">Season cards start next season. For now, plan on the other tabs or just end the season.</p></div>`;
  const sel = EF.pick, w = warnings(v).slice(0, 2);
  const picked = sel != null && v.hand[sel] ? U.cardInfo(C(), v, v.hand[sel]) : null;
  const streak = v.streak || 0;
  return `<div class="stage">
    <div class="shead"><h2>${SEASONS[v.season]}, year ${v.year}${v.config.years && !v.result ? ` <small>of ${v.config.years}</small>` : ""}</h2>
      ${streak ? `<span class="streak ${streak >= 3 ? "hot" : ""}" title="Good seasons in a row: nobody hungry, cold or dead">⭐ ${streak >= 3 ? "4 cards" : `${streak}/3`}</span>` : ""}
      <button class="whybtn" data-a="sheet" data-id="why" data-k="cards" aria-label="How the season cards work">?</button></div>
    ${lastSeasonHTML(v, true)}
    ${monsterBanner(v)}${breakupHTML(v)}${requestHTML(v)}
    ${planSummaryHTML(v)}
    <div class="scards" data-coach="cards">${cardHTMLs(v)}</div>
    <div class="playrow">${picked ? "" : `<p class="note center pickhint">Tap a card to pick it.</p>`}
      ${v.hand.some(cd => U.cardInfo(C(), v, cd).ok) ? "" : `<button class="btn big" data-a="passSeason">Let the ${se} pass${planCount() ? " with your plan" : ""}</button>`}
      ${v.canRedeal ? `<button class="btn sm redeal" data-a="redeal" ${EF.busy ? "disabled" : ""}>🔄 New cards (once a year)</button>` : ""}
      ${planCount() ? "" : `<button class="link sm" data-a="tab" data-id="valley">📝 Plan builds or jobs yourself ›</button>`}</div>
    ${w.length ? `<div class="card warnmini"><b>Coming up</b><ul>${w.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : ""}
    <div class="card chapcard" data-coach="goal">${chapterCard(true)}</div>
    ${villageStrip(v)}</div>`;
}
EF.on.passSeason = async () => { snd("fx", "endseason"); await EF.send(Object.assign({ type: "season" }, packPlan())); };
EF.on.redeal = async () => { snd("ui", "open"); EF.pick = null; await EF.send({ type: "redeal" }); };
EF.on.fullReport = () => { EF.queue.push({ kind: "report" }); snd("ui", "open"); render(); };
EF.on.pick = d => { EF.pick = +d.i; if ((EF.set.coach || 0) === 0) coachAdvance(1); snd("ui", "tap"); render(); };
EF.on.play = async () => {
  if (EF.pick == null) return;
  snd("fx", "endseason");
  const ok = await EF.send(Object.assign({ type: "season", card: EF.pick }, packPlan()));
  if (ok) { EF.pick = null; if ((EF.set.coach || 0) === 1) { coachAdvance(2); render(); } } else render();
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
// the end of a short story: what became of them, from the Chronicle and the graves
function fateLine(v, role, label) {
  const id = (v.cast || {})[role]; if (!id) return "";
  const p = v.people.find(q => q.id === id), g = (v.graves || []).find(x => x.id === id), f = (v.castFate || {})[role];
  const when = t => `${SEASONS[t % 4].toLowerCase()} of year ${1 + Math.floor(t / 4)}`;
  if (p) {
    const sp = p.spouse && v.people.find(q => q.id === p.spouse), kids = v.people.filter(q => q.parents.includes(p.id)).length;
    const work = U.canWork(p) ? (p.job === "idle" ? "and takes things easy" : (["build", "guard", "heal"].includes(p.job) ? { build: "and builds", guard: "and guards the village", heal: "and tends the sick" }[p.job] : `and works at the ${jobName(v, p).toLowerCase()}`)) : "";
    const bits = [`is ${Math.floor(p.age)} now`, work, sp && `married to ${sp.name}`, kids && `${kids} child${kids > 1 ? "ren" : ""}`].filter(Boolean);
    return `<li>${face(p, "sm")}<span><b>${esc(p.name)}</b>, ${label}, ${esc(bits.join(", "))}.${role === "rival" ? " Never did go back." : ""}</span></li>`;
  }
  if (g) return `<li>${pic(g.face, "🕯️", "face sm")}<span><b>${esc(g.first)}</b>, ${label}, died ${esc(g.why)} in the ${when(g.turn)}, aged ${g.age}${g.buried ? ", and lies by the stones" : ""}.</span></li>`;
  if (f && f.how !== "died") return `<li><i class="ico">🚶</i><span><b>${esc(f.first)}</b>, ${label}, left the valley in the ${when(f.turn)}.</span></li>`;
  return "";
}
function epilogueHTML() {
  const v = EF.PV, r = v.result, c = C();
  const homes = v.blds.filter(b => b.bp <= 0 && (bd(b.t) || {}).beds && b.t !== "shelter").length, born = v.people.filter(p => p.native).length, graves = (v.graves || []).length;
  const KEEP = ["chapter", "raid", "monster", "fire", "festival", "wedding", "dark", "burial", "milestone", "gift"];
  const ev = (v.chron || []).filter(e => KEEP.includes(e.k));
  const pickN = (arr, n) => arr.length <= n ? arr : Array.from({ length: n }, (_, i) => arr[Math.round(i * (arr.length - 1) / (n - 1))]);
  const fates = [fateLine(v, "elder", "the oldest of the founders"), fateLine(v, "child", "the youngest who came over the pass"), fateLine(v, "rival", "who wanted to turn back")].join("");
  const fb = artSrc(r.won ? "scene.summer" : "scene.winter");
  return `<div class="ef-card"><div class="cd ${r.won ? "good" : "report"} epi${once("epi")}">${hookImg(r.won ? "epilogue.won" : "epilogue.lost", fb, "chapimg")}<div class="cb">
    <small>The end of the story</small><h2>${r.won ? `${esc(v.config.name)} took root` : `${v.config.years} years in ${esc(v.config.name)}`}</h2>
    <p class="chstory">${r.won ? `In ${Math.floor(r.turn / 4)} years and ${r.turn % 4} seasons, a cart and a handful of tired people became a village.` : `The years ran out with ${v.chapter} of ${v.config.chapters || 3} chapters done. The village is still there, smaller than its dreams.`}
      Today ${v.people.length} people live here in ${homes} home${homes === 1 ? "" : "s"}. ${born ? `${born} of them were born in the valley.` : "Nobody has been born here yet."} ${graves ? `${graves} lie in the graveyard.` : "Nobody has died."}</p>
    ${fates ? `<h4>What became of them</h4><ul class="fates">${fates}</ul>` : ""}
    ${ev.length ? `<h4>From the Chronicle</h4><ul class="chron">${pickN(ev, 6).map(e => `<li><small>${SEASONS[e.n % 4]} ${1 + Math.floor(e.n / 4)}</small> ${esc(e.t)}</li>`).join("")}</ul>` : ""}
    ${graves ? `<p class="note">Remembered: ${esc(v.graves.map(g => g.first).join(", "))}.</p>` : ""}
    </div><div class="cf col"><button class="btn gold big" data-a="nextQ">Keep playing this village</button>${EF.practice ? `<button class="btn" data-a="newVillage">A new village</button>` : ""}</div></div></div>`;
}
function resultHTML() {
  const v = EF.PV; if (v.config.mode === "short") return epilogueHTML();
  const r = v.result, sc = U.score(C(), v), b = best();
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

// the location bonus is halved on Harsh
const nearPct = n => Math.round(n * ((C().game.difficulty[EF.PV.config.diff] || {}).near ?? 1));
// ---- the valley map ----
// areas are outlined and tinted on the painting; tap an area name to see what can go there.
// "Place a building" mode: pick a building first, and the spots where it may go light up.
const AREA_COL = { green: "#7fbf4d", meadow: "#e6c84a", river: "#4aa3df", forest: "#2f7d4a", hills: "#9a8c7a", lake: "#3fc1c9" };
function valleyTab() {
  const v = EF.PV, c = C(), M = c.map, placing = EF.placing && bd(EF.placing);
  const marks = [];
  const store = M.store;
  if (store) marks.push(`<span class="cart" style="left:${store.x}%;top:${store.y}%" title="The cart (your first store)">🛒</span>`);
  for (const a of M.areas) {
    const open = U.areaOpen(c, v, a.id), allowed = placing && placing.areas.includes(a.id);
    for (let i = 0; i < open; i++) {
      const p = a.plots[i], b = v.blds.find(x => x.area === a.id && x.plot === i);
      if (!p) continue;
      if (b) {
        const d = bd(b.t), prog = b.bp > 0 ? Math.round(100 * (1 - b.bp / d.bp)) : 100;
        const ws = U.workersAt(v, b.k).length, planned = isPlanned(b.k);
        marks.push(`<button class="plot b ${b.bp > 0 ? "wip" : ""} ${planned ? "plan" : ""} ${placing ? "quiet" : ""}" style="left:${p.x}%;top:${p.y}%" data-a="sheet" data-id="bld" data-k="${b.k}" title="${esc(d.name)}">${bldPic(b.t)}${b.bp > 0 ? `<em class="prog" style="--p:${prog}"></em>` : d.workers ? `<em class="n ${ws ? "" : "z"}">${ws}</em>` : ""}</button>`);
      } else if (placing) {
        if (allowed) marks.push(`<button class="plot e ok" style="left:${p.x}%;top:${p.y}%;--ac:${AREA_COL[a.id] || "#fff"}" data-a="placeAt" data-area="${a.id}" data-plot="${i}" title="Put the ${esc(placing.name)} here">${placeHint(c, v, placing, a.id, i)}</button>`);
      } else marks.push(`<button class="plot e" style="left:${p.x}%;top:${p.y}%;--ac:${AREA_COL[a.id] || "#fff"}" data-a="sheet" data-id="build" data-area="${a.id}" data-plot="${i}" title="Build here">+</button>`);
    }
  }
  for (const m of v.monsters || []) { const a = M.areas.find(x => x.id === m.area); if (!a) continue; const L = a.label || [50, 50], Mo = MONS()[m.k] || {};
    marks.push(`<button class="montok ${m.boss ? "boss" : ""}${once("tok:" + m.k + ":" + m.since)}" style="left:${Math.min(94, L[0] + 9)}%;top:${Math.max(6, L[1] - 7)}%" data-a="sheet" data-id="monster" data-k="${m.k}" title="${esc(Mo.name || "")}">${monTok(m.k)}</button>`); }
  if (v.omen && !(v.monsters || []).some(m => m.k === v.omen.k)) { const a = M.areas.find(x => x.id === v.omen.area); if (a) { const L = a.label || [50, 50]; marks.push(`<button class="montok omen" style="left:${Math.min(94, L[0] + 9)}%;top:${Math.max(6, L[1] - 7)}%" data-a="sheet" data-id="monster" data-k="${v.omen.k}" title="Strange signs">❔</button>`); } }
  const polys = M.areas.filter(a => a.poly).map(a => {
    const on = placing ? placing.areas.includes(a.id) : true;
    return `<polygon class="area ${placing ? (on ? "on" : "off") : ""}" points="${a.poly.map(q => q.join(",")).join(" ")}" style="--ac:${AREA_COL[a.id] || "#fff"}"/>`;
  }).join("");
  const lab = M.areas.map(a => {
    const L = a.label || [50, 50], free = U.freePlots(c, v, a.id).length, on = !placing || placing.areas.includes(a.id);
    return `<button class="alab ${on ? "" : "off"}" style="left:${L[0]}%;top:${L[1]}%;--ac:${AREA_COL[a.id] || "#fff"}" data-a="areaInfo" data-area="${a.id}"><span>${esc(a.name.replace(/^the /, ""))} <small>${free} free</small></span></button>`;
  }).join("");
  const clearing = M.areas.map(a => {
    const open = U.areaOpen(c, v, a.id), wip = U.clearingIn(v, a.id);
    const free = U.freePlots(c, v, a.id).length;
    return `<div class="arow"><i class="dot" style="background:${AREA_COL[a.id] || "#ccc"}"></i><b>${esc(a.name)}</b><span>${free} free of ${open}</span>${wip ? `<em>clearing…</em>` : open < M.maxPlots ? `<button class="btn sm" data-a="clear" data-area="${a.id}" data-hl="clear-${a.id}">Clear land (${M.clear.cost.wood} wood)</button>` : ""}</div>`;
  }).join("");
  const se = v.season, z = EF.zoom || 1;
  const bar = placing ? `<div class="placebar">${bldPic(placing.id)}<div><b>Where should the ${esc(placing.name)} go?</b><span>It can go in: ${placing.areas.map(id => esc(U.ix(c).area[id].name.replace(/^the /, ""))).join(", ")}. Tap a glowing spot. ${["gather", "shop", "farm"].includes(placing.kind) ? `📍 Close to a store = +${nearPct(10)}% work; close to homes = workers +${nearPct(20)}%.` : placing.kind === "house" ? `📍 Close to workplaces = people work up to ${nearPct(20)}% faster.` : ""}</span></div><button class="btn sm" data-a="placeCancel">Cancel</button></div>` : "";
  return `${bar}<div class="maptools"><button class="btn sm" data-a="pickPlace">🏗️ Place a building…</button><span class="grow"></span><button class="btn sm ${z === 1 ? "on" : ""}" data-a="zoom" data-z="1">Whole valley</button><button class="btn sm ${z === 2 ? "on" : ""}" data-a="zoom" data-z="2">Close up</button></div>
    <div class="mapwrap z${z}"><div class="map" style="${artSrc(M.image) ? `background-image:url('${artSrc(M.image)}')` : ""}"><svg class="areas" viewBox="0 0 100 100" preserveAspectRatio="none">${polys}</svg>${lab}${marks.join("")}<div class="season s${se}"></div></div></div>
    <p class="note center">Each coloured area takes different buildings. Tap an area's name to see what can go there, tap a <b>+</b> to build on that spot, or use <b>Place a building</b> to see where one fits.</p>
    <div class="card">${chapterCard(true)}</div>
    <div class="card"><h3>Land</h3>${clearing}<p class="note">Clearing opens ${M.clear.adds} more spots. Builders do the work.</p></div>`;
}
// a short hint on a glowing spot: the bonus a building would get there
function placeHint(c, v, d, area, plot) {
  const fake = { t: d.id, area, plot, bp: 0, k: "_probe" };
  if (["gather", "shop", "farm"].includes(d.kind)) { const sb = U.storeBonus(c, Object.assign({}, v, { blds: v.blds }), fake); return sb ? `<i>+${Math.round(sb * 100)}%</i>` : "•"; }
  return "•";
}
EF.on.zoom = d => { EF.zoom = +d.z; render(); };
EF.on.pickPlace = () => { EF.sheet = { id: "catalog" }; render(); };
EF.on.placeCancel = () => { EF.placing = null; render(); };
EF.on.placeAt = d => { const t = EF.placing; if (!t) return; if (change(p => p.build.push({ t, area: d.area, plot: +d.plot }))) { snd("fx", "build"); EF.placing = null; render(); toast(`🏗️ ${bd(t).name} planned. Builders will put it up.`); } };
EF.on.areaInfo = d => { EF.sheet = { id: "catalog", area: d.area }; render(); };
EF.on.placeKind = d => { EF.catKind = d.id; render(); };
EF.on.startPlace = d => { EF.placing = d.t; EF.sheet = null; EF.tab = "valley"; render(); };
const KINDS = [["all", "All"], ["house", "🏠 Homes"], ["food", "🍞 Food"], ["material", "🪵 Materials"], ["shop", "🔨 Workshops"], ["village", "🏛️ Village"]];
function kindOf(d) {
  if (d.kind === "house") return "house";
  if (d.kind === "shop") return "shop";
  if (d.kind === "farm" || d.kind === "gather") { const out = Object.keys(Object.assign({}, ...((C().cards.gather[d.id] || []).concat([{}])))); const food = C().game.foods; return d.kind === "farm" || out.some(g => food.includes(g)) ? "food" : "material"; }
  return "village";
}
// every building in one list, filtered by kind and search; tapping one starts placing it (or builds on the chosen spot)
function catalogSheet(s) {
  const v = EF.PV, c = C(), k = EF.catKind || "all", q = (EF.catQ || "").toLowerCase();
  let list = c.cards.buildings.filter(d => !d.id.startsWith("_"));
  if (s.area) list = list.filter(d => d.areas.includes(s.area));
  if (k !== "all") list = list.filter(d => kindOf(d) === k);
  if (q) list = list.filter(d => (d.name + " " + d.does).toLowerCase().includes(q));
  const open = list.filter(d => U.opensOk(c, v, d)), later = list.filter(d => !U.opensOk(c, v, d));
  const A = s.area && U.ix(c).area[s.area];
  const row = d => {
    const ok = U.opensOk(c, v, d), can = ok && Object.entries(d.cost).every(([g, n]) => (v.goods[g] || 0) >= n);
    const where = d.areas.map(id => `<i class="dot" title="${esc(U.ix(c).area[id].name)}" style="background:${AREA_COL[id] || "#ccc"}"></i>`).join("");
    return `<button class="bcard ${can ? "" : "dim"}" data-a="startPlace" data-t="${d.id}" ${ok ? "" : "disabled"}>${bldPic(d.id)}<div><b>${esc(d.name)}</b><span>${esc(d.does)}</span><span class="cost">To build: ${costLine(d.cost, v)} · ${d.bp} work</span>${haveLine(v, d.id)}<span class="where">${where} ${d.areas.length >= 5 ? "anywhere" : esc(d.areas.map(id => U.ix(c).area[id].name.replace(/^the /, "")).join(", "))}</span>${needsHTML(d, v, true)}${ok ? "" : `<em>Opens after chapter ${d.opens}: ${esc(c.game.chapters[d.opens - 1].name)}</em>`}</div></button>`;
  };
  return `<h3>${A ? `What can go in ${esc(A.name)}` : "Place a building"}</h3>
    ${A ? `<p class="note"><i class="dot" style="background:${AREA_COL[A.id]}"></i> ${U.freePlots(c, v, A.id).length} free spots here.</p>` : `<p class="note">Pick one, then tap a glowing spot on the map. Coloured dots show which areas it can go in.</p>`}
    <input class="psearch" data-in="catq" placeholder="Search buildings…" value="${esc(EF.catQ || "")}">
    <div class="chips">${KINDS.map(([id, n]) => `<button class="chip ${k === id ? "on" : ""}" data-a="placeKind" data-id="${id}">${n}</button>`).join("")}</div>
    <p class="note">${open.length} you can build${later.length ? `, ${later.length} later` : ""}.</p>
    <div class="blist">${open.map(row).join("")}${later.map(row).join("")}</div>`;
}
const isPlanned = k => { const n = +String(k).slice(1); return n >= EF.V.nextB; };
EF.on.clear = d => change(p => p.clear.push(d.area));

// ---- people ----
function moodFace(m) { return m >= 8 ? "😊" : m >= 6 ? "🙂" : m >= 4 ? "😐" : m >= 3 ? "😟" : "😢"; }
function jobName(v, p) {
  if (!U.canWork(p)) return p.age < 1 ? "Baby" : "Child";
  if (p.job === "idle") return p.sick ? "Sick in bed" : "No job yet";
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
  const v = EF.PV, list = peopleOrder(v), count = k => v.people.filter(PFILT[k]).length;
  const chip = ([k, n]) => `<button class="chip ${(EF.filter || "all") === k ? "on" : ""}" data-a="filter" data-id="${k}">${n} ${count(k)}</button>`;
  const sorts = [["age", "Oldest first"], ["young", "Youngest first"], ["name", "Name A–Z"], ["mood", "Unhappiest first"], ["job", "By job"], ["family", "By family"]];
  const card = p => `<button class="pcard" data-a="sheet" data-id="person" data-p="${p.id}">${face(p)}<div><b>${esc(p.name)} ${esc(p.fam)}${p.role && (v.cast || {})[p.role] === p.id ? ` <small class="star" title="One of the founders">★</small>` : ""}</b><span>${p.sex === "f" ? "♀" : "♂"} ${Math.floor(p.age)} · ${esc(jobName(v, p))}</span><span class="st">${status(p)}</span></div><i class="mood" title="mood ${p.mood}">${moodFace(p.mood)}</i></button>`;
  let body;
  if (EF.psort === "family") {
    const fams = {}; for (const p of list) (fams[p.fam] = fams[p.fam] || []).push(p);
    body = Object.keys(fams).sort().map(f => `<h4 class="famh">${esc(f)} family <small>${fams[f].length}</small></h4>${fams[f].map(card).join("")}`).join("");
  } else body = list.map(card).join("");
  return `<div class="psearch"><input type="search" placeholder="Search by name or job…" value="${esc(EF.pq || "")}" data-in="pq" aria-label="Search people">
      <select data-in="psort" aria-label="Sort">${sorts.map(([k, n]) => `<option value="${k}" ${(EF.psort || "age") === k ? "selected" : ""}>${n}</option>`).join("")}</select></div>
    <div class="chips filt">${[["all", "Everyone"], ["adults", "Adults"], ["kids", "Children"], ["women", "Women"], ["men", "Men"], ["elders", "50 and over"], ["idle", "No job"], ["unwell", "Unwell or unhappy"], ["single", "Unmarried adults"], ["feuding", "Not speaking"]].map(chip).join("")}</div>
    <p class="note">${list.length} of ${v.people.length} people shown. Tap anyone, then use ‹ › to go through this list.</p>
    <div class="plist">${body || `<p class="note">Nobody matches.</p>`}</div>`;
}
EF.on.filter = d => { EF.filter = d.id; render(); };
const PFILT = { all: () => true, adults: p => U.isAdult(p), kids: p => !U.isAdult(p), women: p => p.sex === "f" && U.isAdult(p), men: p => p.sex === "m" && U.isAdult(p),
  elders: p => p.age >= 50, feuding: p => p.feuds.length > 0, idle: p => U.canWork(p) && p.job === "idle", unwell: p => p.sick || p.hurt || p.hunger || p.mood <= 3, single: p => U.isAdult(p) && !p.spouse };
const PSORT = { age: (a, b) => b.age - a.age, young: (a, b) => a.age - b.age, name: (a, b) => a.name.localeCompare(b.name), mood: (a, b) => a.mood - b.mood,
  job: (a, b, v) => jobName(v, a).localeCompare(jobName(v, b)) || b.age - a.age, family: (a, b) => a.fam.localeCompare(b.fam) || b.age - a.age };
function peopleOrder(v) {
  const q = (EF.pq || "").trim().toLowerCase(), f = PFILT[EF.filter] || PFILT.all, so = PSORT[EF.psort || "age"] || PSORT.age;
  const l = v.people.filter(p => f(p) && (!q || `${p.name} ${p.fam} ${jobName(v, p)}`.toLowerCase().includes(q))).sort((a, b) => so(a, b, v));
  return l;
}
EF.on.pstep = d => {
  const v = EF.PV, order = peopleOrder(v); if (!order.length || !EF.sheet) return;
  const i = order.findIndex(q => q.id === EF.sheet.p), n = order[(Math.max(0, i) + (+d.d) + order.length) % order.length];
  EF.sheet = Object.assign({}, EF.sheet, { p: n.id }); snd("ui", "tap"); render();
};

// ---- work ----
function workTab() {
  const v = EF.PV, c = C();
  const hands = v.people.filter(U.canWork), idle = hands.filter(p => p.job === "idle");
  const row = (job, icon, name, sub, cap) => {
    const n = v.people.filter(p => p.job === job).length;
    const open = v.blds.some(b => b.k === job) ? `data-a="sheet" data-id="bld" data-k="${job}"` : "";
    return `<div class="wrow">${open ? `<button class="wopen" ${open} title="Open ${esc(name)}">${icon}</button><div class="wname" ${open}><b>${esc(name)} ›</b><span>${sub}</span></div>` : `${icon}<div><b>${esc(name)}</b><span>${sub}</span></div>`}<button class="pm" data-a="unwork" data-job="${job}" ${n ? "" : "disabled"}>−</button><b class="cnt">${n}${cap ? "/" + cap : ""}</b><button class="pm" data-a="work" data-job="${job}" data-hl="work-${job}" ${idle.length && (!cap || n < cap) ? "" : "disabled"}>+</button></div>`;
  };
  const shops = v.blds.filter(b => b.bp <= 0 && bd(b.t).workers).sort((a, b) => bd(a.t).kind.localeCompare(bd(b.t).kind) || a.t.localeCompare(b.t));
  const queue = v.blds.filter(b => b.bp > 0).reduce((t, b) => t + b.bp, 0);
  return `<div class="row"><button class="btn" data-a="suggest" data-hl="suggest">✨ Suggest jobs for everyone</button><button class="btn sm" data-a="allIdle">Clear all jobs</button></div>
    ${workCounts(v, hands, idle)}<p class="note">Children from ${U.HELPER} lend a hand at half pace. Jobs you pick stay the same every season; the helper fills in the rest.${helperNote(v)}</p>
    <div class="card">${row("build", `<i class="ico">🏗️</i>`, "Builders", buildersSub(v), 0)}${buildQueueHTML(v)}
    ${row("guard", `<i class="ico">🛡️</i>`, "Guards", `Defence ${Math.round(v.defence)}`, 0)}
    ${row("heal", `<i class="ico">🩺</i>`, "Healers", "Each tends 3 sick or hurt people", 0)}</div>
    <div class="card">${shops.map(b => { const d = bd(b.t); return row(b.k, bldPic(b.t, "sm"), d.name + (shops.filter(x => x.t === b.t).length > 1 ? ` (${U.ix(c).area[b.area].name.replace(/^the /, "")})` : ""), workSub(v, b), d.workers); }).join("") || `<p class="note">No workplaces yet. Build some on the Valley map.</p>`}</div>`;
}
// builders: one builder does about `per` work a season
function buildRate(v) {
  const n = v.people.filter(p => p.job === "build" && !p.sick && !p.refuse).length, bp = (v.forecast || {}).bp || 0;
  return { n, bp, per: n && bp ? bp / n : 3 };
}
function buildQueue(v) {
  const R0 = buildRate(v); let done = 0;
  return v.blds.filter(b => b.bp > 0).map(b => { done += b.bp; return { b, left: b.bp, seasons: R0.bp ? Math.ceil(done / R0.bp - 0.001) : null }; });
}
function buildersSub(v) {
  const R0 = buildRate(v), q = buildQueue(v), total = q.reduce((t, x) => t + x.left, 0);
  if (!q.length) return "Nothing waiting to be built";
  const need = Math.ceil(total / R0.per - 0.001);
  const when = R0.bp ? (q[q.length - 1].seasons <= 1 ? "all done this season" : `all done in about ${q[q.length - 1].seasons} seasons`) : "<b>nothing gets built</b>";
  return `${q.length} building${q.length > 1 ? "s" : ""} waiting · ${R0.n} builder${R0.n === 1 ? "" : "s"}: ${when}.${need > R0.n ? ` <b>${need} builders</b> would finish everything this season.` : ""}`;
}
function buildQueueHTML(v) {
  const q = buildQueue(v); if (!q.length) return "";
  const when = x => x.seasons == null ? "waiting for builders" : x.seasons <= 1 ? "this season" : `in ${x.seasons} seasons`;
  const nm = b => b.t === "_clear" ? `Clearing land in ${(U.ix(C()).area[b.area] || { name: "the valley" }).name}` : bd(b.t).name;
  return `<ol class="bqueue">${q.map((x, i) => `<li><button class="bq" ${x.b.t === "_clear" ? "" : `data-a="sheet" data-id="bld" data-k="${x.b.k}"`}>${x.b.t === "_clear" ? pic("", "🌲", "sm") : bldPic(x.b.t, "sm")}<span><b>${esc(nm(x.b))}</b><small>${Math.ceil(x.left)} work left · done ${when(x)}</small></span></button>${i ? `<button class="btn sm" data-a="buildFirst" data-k="${x.b.k}" title="Build this next">⬆ First</button>` : `<em class="next">next</em>`}</li>`).join("")}</ol>`;
}
EF.on.buildFirst = d => { snd("ui", "tap"); change(p => { p.first = [d.k].concat((p.first || []).filter(k => k !== d.k)); }); toast("Moved to the front: builders do it next."); };
function workCounts(v, hands, idle) {
  const out = cantWork(v), able = hands.length - out.length, idleOk = idle.filter(p => !p.sick && !p.refuse).length;
  return `<div class="wcount"><span><b>${able}</b> can work</span><span class="${idleOk ? "warnc" : ""}"><b>${idleOk}</b> without a job</span>${out.length ? `<span class="bad"><b>${out.length}</b> can't work</span>` : ""}</div>
    ${out.length ? `<p class="note bad">Can't work this season: ${out.map(x => `<button class="link" data-a="sheet" data-id="person" data-p="${x.p.id}">${esc(x.p.name)}</button> (${x.why})`).join(", ")}. They get back to work when they are better.</p>` : ""}`;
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
  change(pl => { Object.assign(pl.jobs, jobs); pl.unpin = Array.from(new Set((pl.unpin || []).concat(Object.keys(jobs)))); });
  const out = cantWork(EF.PV);
  toast(out.length ? `Jobs filled in. ${out.length} can't work this season: ${out.map(x => x.p.name + " (" + x.why + ")").join(", ")}.` : "Jobs filled in for everyone. Change anything you like.");
};
function cantWork(v) {
  return v.people.filter(p => U.canWork(p) && (p.sick || p.refuse)).map(p => ({ p, why: p.sick ? (p.hurt ? "hurt" : "sick") : "too unhappy to work" }));
}
EF.on.allIdle = () => change(pl => { for (const p of EF.PV.people) if (U.canWork(p)) pl.jobs[p.id] = "idle"; });

// ---- stores and the trader ----
function storesTab() {
  const v = EF.PV, c = C(), f = v.forecast || { delta: {} };
  const kinds = [["food", "Food"], ["raw", "Gathered"], ["made", "Made"]];
  const none = [];
  const grid = k => c.cards.goods.filter(g => g.kind === k).filter(g => { const keep = n0(v.goods[g.id]) > 0 || Math.abs((f.delta || {})[g.id] || 0) >= 0.5 || ["grain", "wood", "stone", "firewood"].includes(g.id); if (!keep) none.push(g); return keep; }).map(g => { const n = n0(v.goods[g.id]), d = f.delta[g.id] || 0; return `<div class="gcell ${n ? "" : "none"}">${goodPic(g.id)}<b>${n}</b><span>${esc(g.name)}</span>${Math.abs(d) >= 0.5 ? `<em class="${d > 0 ? "up" : "down"}">${sgn(d)}</em>` : ""}</div>`; }).join("");
  const cap = U.opt(c, v, "storage") === 1 ? `<p class="note">Storage: ${Math.round(v.storeUsed)} of ${v.storeCap}${v.storeUsed > v.storeCap ? " (over full: the extra will be lost)" : ""}. Firewood counts a third.</p>` : "";
  const food = U.foodStock(c, v), need = f.need || 1;
  return `${v.trader ? traderCard() : ""}
    <div class="card"><h3>Food</h3><p class="note">${n0(food)} in store. Everyone eats ${need} a season, so that is about <b>${Math.floor(food / need)}</b> seasons. Fresh food spoils; grain and smoked food keep.</p><div class="ggrid">${grid("food")}</div></div>
    <div class="card"><h3>Gathered</h3><div class="ggrid">${grid("raw")}</div></div>
    <div class="card"><h3>Made</h3><div class="ggrid">${grid("made")}</div>${cap}</div>
    ${none.length ? `<details class="card nonegoods"><summary>Not in store yet (${none.length}) ▸</summary><p class="note">Goods your village does not have yet. Tap one to see what makes it.</p><div class="ggrid">${none.map(g => `<div class="gcell none">${goodPic(g.id)}<b>0</b><span>${esc(g.name)}</span><small>${esc(makersOf(g.id).map(t => bd(t) ? bd(t).name : t).slice(0, 2).join(" or ") || "trade")}</small></div>`).join("")}</div></details>` : ""}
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
  const last = (v.chapter === chs.length - 1 && v.config.mode === "challenge" && !v.result) || (v.config.mode === "short" && !v.result && v.chapter === chTotal(v) - 1);
  const open = (v.chapterGoals || []).some(([, ok]) => !ok);
  return `<h3>Chapter ${v.chapter + 1} of ${chTotal(v)}: ${esc(ch.name)}</h3><ul class="goals">${(v.chapterGoals || []).map(([t, ok]) => `<li class="${ok ? "ok" : ""}">${ok ? "✓" : "○"} ${esc(t)}</li>`).join("")}</ul>
    ${open && !v.over && v.step === "plan" ? `<button class="btn sm howbtn" data-a="sheet" data-id="goalHelp">💡 How do I do this?</button>` : ""}
    ${gift || opens.length || last ? `<p class="reward">🎁 ${last ? (v.config.mode === "short" ? "The last chapter of this story: finish it to see what became of everyone." : "Finish this chapter to win the challenge.") : `Reward: ${gift}${gift && opens.length ? ", and " : ""}${opens.length ? `${opens.length} new buildings (${esc(opens.slice(0, 4).join(", "))}${opens.length > 4 ? ` and ${opens.length - 4} more` : ""})` : ""}.`}</p>` : ""}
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
    ${(v.graves || []).length ? `<div class="card">${artSrc("scene.graves") ? `<img class="gravepic" alt="" src="${artSrc("scene.graves")}">` : ""}<h3>🪦 The graves</h3><ul class="graves">${v.graves.slice().reverse().map(g => `<li><b>${esc(g.name)}</b>, ${g.age}. Died ${esc(g.why)}.${g.story ? ` <i>${esc(g.story)}</i>` : ""} <small>${SEASONS[g.turn % 4]}, year ${1 + Math.floor(g.turn / 4)}${g.buried ? " · buried by the stones" : ""}</small></li>`).join("")}</ul></div>` : ""}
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
  else if (s.id === "catalog") inner = catalogSheet(s);
  else if (s.id === "bld") inner = bldSheet(s);
  else if (s.id === "person") inner = personSheet(s);
  else if (s.id === "rulesEdit") inner = rulesSheet();
  else if (s.id === "menu") inner = menuSheet();
  else if (s.id === "help") inner = `<div class="rules">${EF.rulesHTML()}</div>`;
  else if (s.id === "next") inner = nextSheet();
  else if (s.id === "why") inner = whySheet(s);
  else if (s.id === "goalHelp") inner = goalHelpSheet();
  else if (s.id === "monster") inner = monsterSheet(s);
  const back = (EF.back || []).length ? `<button class="back" data-a="back" aria-label="Back">‹ Back</button>` : "";
  return `<div class="ef-sheet" data-a="closeBg"><div class="sh">${back}${inner}<button class="close" data-a="close" aria-label="Close">✕</button></div></div>`;
}
// plain-language "why" tips, on demand
const WHY = {
  cards: ["How the season cards work", ["Each season you get three cards and play one. It happens at once.", "🏗️ cards build, 🍞 and 🪵 cards fetch supplies, 👪 cards are about your people, 🎲 cards are a gamble.", "The 👉 card is what the village needs most right now. It is always a safe pick.", "Red numbers mean you are short of something. Builders eat while they work, so building costs food too.", "After you play, the season runs on its own: people farm, cut wood, make things and build."]],
};
function whySheet(s) { const w = WHY[s.k]; if (!w) return ""; return `<h3>${esc(w[0])}</h3><ul class="whys">${w[1].map(x => `<li>${esc(x)}</li>`).join("")}</ul>`; }
// "How do I do this?": the next concrete step for each open chapter goal
const GOAL_HOW = {
  first: "Keep food and firewood up until spring. Fields give nothing in winter, so stock up in summer and autumn.",
  roots: "Houses give beds; families grow when there are free beds. The sawmill turns wood into planks.",
  made: "Tools: a mine, a smelter and a smithy. Coats: a hunter, a tannery and a weaver. Medicine: a clay pit and a kiln for pots, a forager for herbs, then an apothecary.",
  proper: "Build a meeting hall and a schoolhouse. With a hall, every autumn brings the festival card: keep about 15 food spare for it.",
  stone: "The keep needs a lot of stone and iron. Put people on guard: raiders will come to test it.",
};
function goalHelpSheet() {
  const v = EF.PV, c = C(), ch = c.game.chapters[v.chapter]; if (!ch) return "";
  const steps = U.advice(c, v).filter(a => a.pri >= 50 && a.pri < 60);
  return `<h3>Chapter ${v.chapter + 1}: ${esc(ch.name)}</h3>
    <ul class="goals">${(v.chapterGoals || []).map(([t, ok]) => `<li class="${ok ? "ok" : ""}">${ok ? "✓" : "○"} ${esc(t)}</li>`).join("")}</ul>
    ${steps.length ? `<h4>Next steps</h4><div class="col">${steps.map(a => `<div class="sugg"><div><b>${esc(a.text)}</b><span>${esc(a.why || "")}</span></div></div>`).join("")}</div>` : ""}
    <p class="note">${esc(GOAL_HOW[ch.id] || "")}</p>
    <p class="note">The 👉 suggested card usually works toward these goals.</p>`;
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
  const k = EF.catKind || "all";
  const list = c.cards.buildings.filter(d => d.areas.includes(s.area) && (k === "all" || kindOf(d) === k));
  const probe = { t: "storehouse", area: s.area, plot: +s.plot, bp: 0, k: "_probe" };
  const sb = U.storeBonus(c, v, Object.assign({}, probe, { t: "woodshed" })), near = v.blds.filter(b => b.bp <= 0 && U.posOf(c, b) && U.posOf(c, probe) && Math.hypot(U.posOf(c, b).x - U.posOf(c, probe).x, U.posOf(c, b).y - U.posOf(c, probe).y) <= 24).map(b => bd(b.t).name);
  const card = d => {
    const open = U.opensOk(c, v, d), can = open && Object.entries(d.cost).every(([g, n]) => (v.goods[g] || 0) >= n);
    const lock = !open ? `<em>Opens after chapter ${d.opens}: ${esc(c.game.chapters[d.opens - 1].name)}</em>` : "";
    const herd = d.id === "pasture" && U.opt(c, v, "seeds") === 1 && !v.seeds.herd ? `<em>Needs a herd from a trader</em>` : "";
    return `<button class="bcard ${can && !herd ? "" : "dim"}" data-a="place" data-t="${d.id}" data-hl="place-${d.id}" ${open ? "" : "disabled"}>${bldPic(d.id)}<div><b>${esc(d.name)}</b><span>${esc(d.does)}</span><span class="cost">To build: ${costLine(d.cost, v)} · ${d.bp} work</span>${haveLine(v, d.id)}${needsHTML(d, v, true)}${lock}${herd}</div></button>`;
  };
  return `<h3>Build in ${esc(A.name)}</h3><p class="note">The cost is paid now; builders put it up over the coming seasons.</p>
    <p class="note">📍 This spot: ${sb ? `<b>close to a store</b> (workplaces here +${Math.round(sb * 100)}%)` : "far from any store (a workplace here gets no store bonus)"}.${near.length ? ` Nearby: ${esc([...new Set(near)].slice(0, 5).join(", "))}. Homes here are close to those.` : ""}</p>
    <div class="chips">${KINDS.map(([id, n]) => `<button class="chip ${k === id ? "on" : ""}" data-a="placeKind" data-id="${id}">${n}</button>`).join("")}</div><div class="blist">${list.filter(d => U.opensOk(c, v, d)).map(card).join("")}${list.filter(d => !U.opensOk(c, v, d)).map(card).join("")}</div>`;
}
EF.on.place = (d, el) => {
  const s = EF.sheet;
  if (!s || s.area == null) return;
  if (change(p => p.build.push({ t: d.t, area: s.area, plot: +s.plot }))) { snd("fx", "build"); EF.sheet = null; render(); }
};
// what a building needs to run: workers, and for a workshop the goods it uses and where they come from
function makersOf(g) {
  const c = C(), out = new Set();
  for (const [t, rows] of Object.entries(c.cards.gather || {})) if (rows.some(r => r[g])) out.add(t);
  for (const r of c.cards.recipes) if (r.out[g]) out.add(r.shop);
  for (const f of ["field"]) if (["grain", "veg", "flax"].includes(g)) out.add(f);
  return [...out];
}
function needsHTML(d, v, short) {
  const parts = [];
  if (d.workers) parts.push(`${d.workers} worker${d.workers > 1 ? "s" : ""}`);
  const recs = U.ix(C()).recBy[d.id] || [];
  if (recs.length) {
    const ins = {}; for (const r of recs.slice(0, short ? 1 : recs.length)) for (const g of Object.keys(r.in)) ins[g] = 1;
    for (const g of Object.keys(ins)) {
      const have = n0(v.goods[g] || 0), src = makersOf(g), built = src.filter(t => v.blds.some(b => b.t === t && !(b.bp > 0)));
      const from = src.length ? (built.length ? `from your ${bd(built[0]).name.toLowerCase()}` : `<b>build a ${bd(src[0]).name.toLowerCase()} first</b>`) : "from traders";
      parts.push(`${good(g) ? good(g).emoji + " " : ""}${esc(gname(g).toLowerCase())} (${have ? `you have ${have}` : "none yet"}, ${from})`);
    }
  }
  if (d.beds) parts.push("🔥 firewood each season");
  return parts.length ? `<span class="need">To use it: ${parts.join(" + ")}</span>` : "";
}
function bldSheet(s) {
  const v = EF.PV, c = C(), b = v.blds.find(x => x.k === s.k);
  if (!b) return `<p>That building is gone.</p>`;
  const d = bd(b.t), planned = isPlanned(b.k), ws = U.workersAt(v, b.k);
  let body = "";
  if (b.bp > 0) {
    const q = buildQueue(v), i = q.findIndex(x => x.b.k === b.k), x = q[i], R0 = buildRate(v);
    body += `<p class="note">${planned ? "Planned this season. " : ""}${Math.ceil(b.bp)} of ${d.bp} work left. ${R0.n ? `Number ${i + 1} in the builders' queue: ${x && x.seasons <= 1 ? "<b>done this season</b>" : x && x.seasons ? `done in about <b>${x.seasons} seasons</b>` : ""}.` : "<b>Nobody is building.</b> Give someone the Building job on the Work tab."}</p>${i > 0 ? `<div class="row"><button class="btn gold" data-a="buildFirst" data-k="${b.k}">⬆ Build this next</button></div>` : ""}`;
  }
  if (b.bp <= 0 && d.beds) { const here = v.people.filter(p => p.home === b.k); body += `<p class="note">Beds for ${d.beds}. Burns ${d.fire.map((x, i) => x + " in " + SEASONS[i].toLowerCase()).filter((x, i) => d.fire[i]).join(", ")}.</p><div class="mini">${here.map(p => `<button class="mp" data-a="sheet" data-id="person" data-p="${p.id}">${face(p, "xs")}<span>${esc(p.name)}</span></button>`).join("") || `<p class="note">Nobody lives here.</p>`}</div>`; }
  if (b.bp <= 0 && d.workers) {
    const sb = U.storeBonus(c, v, b), hb = p => U.homeBonus(c, v, p, b);
    body += `<p class="note">📍 ${sb ? `Close to a store: <b>+${Math.round(sb * 100)}%</b>.` : ["gather", "shop", "farm"].includes(d.kind) ? `Far from a store (a storehouse nearby would add ${nearPct(10)}%).` : ""} Workers who live close by work up to ${nearPct(20)}% faster.</p>
      <h4>Workers ${ws.length}/${d.workers}</h4><div class="mini">${ws.map(p => `<button class="mp" data-a="sheet" data-id="person" data-p="${p.id}">${face(p, "xs")}<span>${esc(p.name)}</span><small>${skillStars(p, d.skill)}</small>${hb(p) ? `<small class="near">🏠 +${Math.round(hb(p) * 100)}%</small>` : `<small class="far">lives far</small>`}</button>`).join("")}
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
  return `<div class="bhead">${bldPic(b.t, "big")}<div><h3>${esc(d.name)}</h3><p>${esc(d.does)}</p><small>${esc(U.ix(c).area[b.area].name)}</small></div></div><p class="note">${needsHTML(d, v, false)}</p>${body}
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
  const order = peopleOrder(v), at = order.findIndex(q => q.id === p.id);
  const nav = order.length > 1 ? `<div class="pnav"><button class="btn sm" data-a="pstep" data-d="-1">‹ Previous</button><span>${at + 1} of ${order.length}</span><button class="btn sm" data-a="pstep" data-d="1">Next ›</button></div>` : "";
  const when = t => t == null ? "" : `${SEASONS[t % 4].toLowerCase()}, year ${Math.floor(t / 4) + 1}`;
  const relRow = (id, bad) => {
    const q = v.people.find(x => x.id === id); if (!q) return "";
    const r = (p.rel || {})[id] || {}, together = [q.job === p.job && p.job !== "idle" && jobName(v, p), q.home === p.home && p.home && "the same home"].filter(Boolean);
    const why = r.why ? esc(r.why.replace(/\.$/, "")) : bad ? "they have not said why" : "they get on well";
    return `<div class="relrow ${bad ? "bad" : "good"}">${face(q, "xs")}<div><b>${bad ? "😠 Not speaking to" : "😊 Friends with"} ${nm(id)}</b><span>${why}${r.t != null ? ` · since ${when(r.t)}` : ""}</span>
      <span class="eff">${bad ? `Costs ${esc(p.name)} 1 mood.${together.length ? ` <b>They share ${esc(together.join(" and "))}</b>: move one of them and they will likely make up.` : " They are kept apart, so they may make up soon."}` : `Lifts ${esc(p.name)}'s mood by 1.${together.length ? ` They share ${esc(together.join(" and "))}.` : ""}`}</span></div></div>`;
  };
  const relHTML = p.friends.map(id => relRow(id, false)).join("") + p.feuds.map(id => relRow(id, true)).join("");
  const rel = [];
  const ROLE = { elder: "One of the founders: the oldest, who made the crossing on foot", child: "One of the founders: the youngest who came over the pass", rival: "One of the founders: wanted to turn back at the pass" };
  const roleTag = p.role && (v.cast || {})[p.role] === p.id ? `<p class="roletag">★ ${esc(ROLE[p.role])}</p>` : "";
  return `${nav}<div class="phead">${face(p, "big")}<div><h3>${esc(p.name)} ${esc(p.fam)}</h3>${roleTag}<p>${Math.floor(p.age)} years old · ${esc(jobName(v, p))}</p><p>${moodFace(p.mood)} Mood ${p.mood} of 10 ${status(p)}</p>${(() => { const wb = v.blds.find(b => b.k === p.job); if (!wb) return ""; const hb = U.homeBonus(c, v, p, wb); return `<p class="note">📍 ${hb ? `Lives close to work: <b>+${Math.round(hb * 100)}%</b>` : "Lives far from work (no bonus)"}</p>`; })()}${p.marks ? `<p class="note">Carries ${p.marks} old injur${p.marks > 1 ? "ies" : "y"} (works a little slower).</p>` : ""}</div></div>
    ${jobs}<h4>Traits</h4><div class="traits">${traits}</div>
    ${U.canWork(p) ? `<h4>Skills</h4><div class="skills">${skills}</div>` : ""}
    ${fam.length ? `<h4>Family</h4><p>${fam.join("<br>")}</p>` : ""}
    <h4>Friends and quarrels</h4>${relHTML || `<p class="note">No close friends or quarrels yet. People make friends with those they live and work with.</p>`}`;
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
    <button class="btn" data-a="coachAgain">Show the first-season tips again</button>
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
  if (q.kind === "card") return cardHTML(q.card, false, q);
  if (q.kind === "chapter") return chapterHTML(q.ch);
  if (q.kind === "report") return reportHTML();
  if (q.kind === "welcome") return welcomeHTML();
  if (q.kind === "result" && EF.PV.result) return resultHTML();
  if (q.kind === "result") { EF.queue.shift(); return overlayHTML(); }
  return "";
}
function cardHTML(card, live, q) {
  if (card.id === "monster") return monsterCardHTML(card, live, q);
  const c = C(), e = U.ix(c).ev[card.id] || { name: card.id === "founding" ? "The valley" : "", kind: "quiet", choices: [] };
  const fb = card.id === "founding" ? artSrc("scene.founding") : artSrc("scene." + ["spring", "summer", "autumn", "winter"][EF.PV.season]);
  const img = hookImg("ev." + card.id, (e.kind === "dilemma" || e.generic || card.id === "founding") ? fb : "");
  const labels = Object.fromEntries((e.choices || []).map(x => [x.k, x.label]));
  const done = q && q.resolved, key = "card:" + EF.PV.turn + ":" + card.id + (done ? ":done" : "");
  // a resolved card is the card just answered: no pop-in, the story stays, the answer and what it did appear under it
  const pop = done ? "" : once(key);
  const text = card.text && !card.story ? `<p>${esc(card.text)}</p>` : card.text && /\d/.test(card.text) ? `<p class="note">${esc(card.text)}</p>` : "";
  const out = card.out && card.out.trim() !== String(card.text).split(". ").slice(1).join(". ").trim() && !String(card.text).includes(card.out) ? `<p class="out">${card.after ? "<small>What changed:</small> " : ""}${esc(card.out)}</p>` : "";
  const aftAnim = once("after:" + key);
  const after = card.after ? `<div class="after${aftAnim}">${card.after.split("\n").map((l, i) => `<p style="animation-delay:${0.25 + i * 0.6}s">${esc(l)}</p>`).join("")}</div>` : "";
  return `<div class="ef-card"><div class="cd ${e.kind}${pop}">${img}<div class="cb"><small>${SEASONS[EF.PV.season]}, year ${EF.PV.year}</small><h2>${esc(e.name)}</h2>${card.story ? `<div class="story">${card.story.split("\n").map(l => `<p>${esc(l)}</p>`).join("")}</div>` : ""}${text}
    ${done && card.chose && labels[card.chose] ? `<p class="chose">You chose: <b>${esc(labels[card.chose])}</b></p>` : ""}
    ${after}${out}
    </div>${live ? `<div class="cf col">${card.choices.map(k => `<button class="btn gold" data-a="choose" data-k="${k}" ${EF.busy ? "disabled" : ""}>${esc(labels[k] || k)}</button>`).join("")}</div>` : `<div class="cf"><button class="btn gold big" data-a="nextQ">Continue</button></div>`}</div></div>`;
}
// ---- monsters (2026-11-25): their cards, the night attack, the map tokens, the "what is out there" banner ----
// art hooks (client/art-<id>.webp, listed in art.json by tools/artlist.py): monster-<k> (it shows itself),
// monster-<k>-night (the night attack), monster-<k>-token (round map token), monster-<k>-slain, monster-<k>-signs
const MONS = () => C().game.monsters || {};
const monAt = (v, k) => (v.monsters || []).find(m => m.k === k);
function monTok(k, cls) { const M = MONS()[k] || {}; const src = probeSrc("monster-" + k + "-token"); return src ? `<img alt="" class="${cls || ""}" data-hook="monster-${k}-token" data-emoji="${M.emoji || "👹"}" src="${src}">` : `<i class="${cls || ""}">${M.emoji || "👹"}</i>`; }
function monsterCardHTML(card, live, q) {
  const v = EF.PV, M = MONS()[card.m] || { name: "Something", emoji: "👹" }, night = !!card.night, done = q && q.resolved;
  const key = "mon:" + EF.PV.turn + ":" + card.m + (night ? ":n" : "") + (done ? ":done" : ""), pop = done ? "" : once(key);
  const fbScene = artSrc("scene.winter") || artSrc("scene.autumn");
  const img = night ? hookImg("monster-" + card.m + "-night", hookSrc("monster-" + card.m) || "", "monimg") : hookImg("monster-" + card.m, fbScene, "monimg");
  const step = night ? 0.85 : 0.6;
  const lines = String(card.story || "").split("\n").filter(Boolean);
  const story = `<div class="story ${night ? "stacc" : ""}">${lines.map((l, i) => `<p style="animation-delay:${(done ? 0 : 0.3 + i * step).toFixed(2)}s">${esc(l)}</p>`).join("")}</div>`;
  const wait = done ? 0 : 0.3 + lines.length * step;
  const odds = card.hero && v.people.some(p => p.id === card.hero) ? v.people.find(p => p.id === card.hero) : null;
  const meter = `<p class="mmeter"><span>${M.emoji} Its strength <b>${card.str}</b></span><span>🛡️ Your ward <b>${card.ward}</b></span></p>`;
  const labels = card.labels || {};
  const after = card.after ? `<div class="after${once("after:" + key)}">${card.after.split("\n").map((l, i) => `<p style="animation-delay:${0.25 + i * 0.6}s">${esc(l)}</p>`).join("")}</div>` : "";
  const out = done && card.out ? `<p class="out"><small>What changed:</small> ${esc(card.out)}</p>` : "";
  const tip = !night && M.tip ? `<p class="mtip">💡 <b>How to deal with it:</b> ${esc(M.tip)}</p>` : "";
  const hint = (k) => ({ beacons: "Fire and light: a big boost to your ward tonight", bar: "Safe-ish. It takes food from the stores", hunters: odds ? `${odds.name} leads. Risky in the dark` : "Risky in the dark", stores: "It eats and goes away. Costs the most food",
    torches: "Light for three seasons", hunt: odds ? `${odds.name} leads (+3)` : "Your best hands go", wait: "It stays out there for now" }[k] || "");
  const btns = live ? `<div class="cf col${night ? " late" : ""}" style="${night ? `animation-delay:${wait.toFixed(2)}s` : ""}">${card.choices.map(k => `<button class="btn ${night ? "dread" : "gold"}" data-a="choose" data-k="${k}" ${EF.busy ? "disabled" : ""}><b>${card.sugg === k && v.config.diff === "gentle" ? "👉 " : ""}${esc(labels[k] || k)}</b>${hint(k) ? `<small>${esc(hint(k))}</small>` : ""}</button>`).join("")}</div>` : `<div class="cf"><button class="btn gold big" data-a="nextQ">${night ? "Morning comes" : "Continue"}</button></div>`;
  const title = night ? (card.boss ? `${M.The || M.name} comes` : "Night attack") : M.name;
  const sub = night ? `${SEASONS[v.season]} night, year ${v.year}` : `${SEASONS[v.season]}, year ${v.year} · out of ${esc((U.ix(C()).area[card.area] || {}).name || "the wild")}`;
  return `<div class="ef-card mon ${night ? "night" : ""} ${card.boss ? "boss" : ""}"><div class="cd threat${pop}">${img}<div class="cb"><small>${sub}</small><h2>${esc(title)}</h2>${story}
    ${done && card.chose && labels[card.chose] ? `<p class="chose">You chose: <b>${esc(labels[card.chose])}</b></p>` : ""}${after}${out}
    <div class="${done ? "" : "late"}" style="${done ? "" : `animation-delay:${wait.toFixed(2)}s`}">${done ? "" : meter}${tip}</div>
    </div>${btns}</div></div>`;
}
const hookSrc = probeSrc;
// on the season page: what is out there now (or the signs of something coming)
function monsterBanner(v) {
  const ms = v.monsters || [], out = [];
  for (const m of ms) {
    const M = MONS()[m.k] || {}, str = U.monStr(C(), v, m), ward = U.monWard(C(), v, m), safe = ward >= str;
    out.push(`<button class="monban ${safe ? "safe" : "danger"} ${m.boss ? "boss" : ""}" data-a="sheet" data-id="monster" data-k="${m.k}"><span class="mtok">${monTok(m.k)}</span><span><b>${esc(M.The || M.name)}</b> is in ${esc((U.ix(C()).area[m.area] || {}).name || "the wild")}.<br><small>Its strength ${str} · your ward ${ward}${safe ? ": you are strong enough, it should slink off" : ": it will come at night"}</small></span><i>How to deal with it ›</i></button>`);
  }
  if (v.omen && !ms.some(m => m.k === v.omen.k)) out.push(`<button class="monban omen" data-a="sheet" data-id="monster" data-k="${v.omen.k}"><span class="mtok">❔</span><span><b>Strange signs</b> near ${esc((U.ix(C()).area[v.omen.area] || {}).name || "the wild")}.<br><small>Something is coming. Guards and firewood would help.</small></span><i>›</i></button>`);
  return out.join("");
}
function monsterSheet(s) {
  const v = EF.PV, M = MONS()[s.k] || {}, m = monAt(v, s.k), seen = (v.monSeen || {})[s.k] != null;
  const pic0 = seen ? hookImg("monster-" + s.k, "", "monpic") : hookImg("monster-" + s.k + "-signs", "", "monpic");
  const str = m ? U.monStr(C(), v, m) : null, ward = m ? U.monWard(C(), v, m) : null;
  return `<h3>${seen ? `${M.emoji} ${esc(M.name)}` : "❔ Strange signs"}</h3>${pic0}
    ${m ? `<p class="mmeter"><span>${M.emoji} Its strength <b>${str}</b></span><span>🛡️ Your ward <b>${ward}</b></span></p>` : ""}
    <ul class="whys">${seen ? `<li>${esc(M.tip)}</li>` : "<li>Something is moving out in the wild. Whatever it is, it will come closer.</li>"}
      <li>Your ward is your defence (guards, walls, tools, every grown-up) plus what works against this creature: torches and beacons against all of them${M.beast ? ", hunters at a hunter's lodge" : ""}${M.dark ? ", charms from the apothecary (herbs and iron)" : ""}${M.flies ? ". A wall does not stop a flyer; a watchtower helps" : ""}.</li>
      <li>Each season it tests the village. If your ward is as high as its strength, it slinks off. If not, it comes at night, and it gets bolder each time.</li>
      <li>A <b>hunt</b> card can kill it for good. One of the founders may lead it.</li>
      ${v.config.diff === "gentle" && v.chapter === 0 ? "<li>On Gentle, nobody can be lost to it in the first chapter.</li>" : ""}</ul>`;
}
// finishing a chapter: a page of its own, with a picture, a short paragraph, the gift and what comes next
function chapterHTML(info) {
  const v = EF.PV, c = C(), ch = c.game.chapters[info.i]; if (!ch) { EF.queue.shift(); return overlayHTML(); }
  const g = ch.gift || {}, fams = g.families || [], ppl = fams.reduce((t, f) => t + 2 + (f.kids || 0), 0);
  const goods = Object.entries(g.goods || {}).map(([k, n]) => goodChip(k, n, "gain")).join("");
  const nxt = c.game.chapters[info.i + 1], ending = v.result && v.result.short;
  const opens = U.opt(c, v, "chapters") === 0 ? c.cards.buildings.filter(b => b.opens === info.i + 1).length : 0;
  const fb = artSrc("scene." + ["spring", "summer", "autumn", "winter"][v.season]) || artSrc("scene.founding");
  return `<div class="ef-card chapter"><div class="cd chap${once("chap:" + info.i)}">${hookImg("chapter." + ch.id, fb, "chapimg")}<div class="cb">
    <small>Chapter ${info.i + 1} of ${chTotal(Object.assign({}, v, { result: null }))} complete</small><h2>${esc(ch.name)}</h2>
    ${info.story ? `<p class="chstory">${esc(info.story)}</p>` : ""}
    ${ch.reward ? `<div class="gift"><b>🎁 ${esc(ch.reward)}</b><span class="chips2">${ppl ? `<span class="gch gain">👪 +${ppl} people</span>` : ""}${goods}${opens ? `<span class="gch gain">🏗️ ${opens} new buildings</span>` : ""}</span></div>` : ""}
    ${!ending && nxt ? `<p class="next"><small>Next</small><br><b>Chapter ${info.i + 2}: ${esc(nxt.name)}</b><br>${esc((nxt.goal || []).join(" · "))}</p>` : ""}
    </div><div class="cf"><button class="btn gold big" data-a="nextQ">${ending ? "See how the story ends" : nxt ? `On to chapter ${info.i + 2}` : "Carry on"}</button></div></div></div>`;
}
function castLine(v) {
  const P = role => { const id = (v.cast || {})[role]; return id ? v.people.find(p => p.id === id) : null; };
  const el = P("elder"), kid = P("child"), rv = P("rival"), out = [];
  if (el) out.push(`<span class="castp">${face(el, "sm")}<span><b>${esc(el.name)}</b>, ${Math.floor(el.age)}, the oldest. Made the crossing on foot.</span></span>`);
  if (kid) out.push(`<span class="castp">${face(kid, "sm")}<span><b>${esc(kid.name)}</b>, ${Math.floor(kid.age)}, the youngest.</span></span>`);
  if (rv) out.push(`<span class="castp">${face(rv, "sm")}<span><b>${esc(rv.name)}</b>, who wanted to turn back at the pass.</span></span>`);
  return out.length ? `<div class="cast">${out.join("")}</div>` : "";
}
function welcomeHTML() {
  const v = EF.PV, ch = v.config.mode === "challenge", short = v.config.mode === "short";
  return `<div class="ef-card"><div class="cd quiet${once("welcome")}">${artSrc("scene.founding") ? `<img alt="" src="${artSrc("scene.founding")}">` : ""}<div class="cb"><small>Spring, year 1</small><h2>Welcome to ${esc(v.config.name)}</h2>
    <p>${v.people.filter(U.isAdult).length} settlers${v.people.some(p => !U.isAdult(p)) ? " and their children" : ""} have crossed the mountains with one cart. The first winter is a year away.</p>
    ${castLine(v)}
    <p><b>Each season, pick one card.</b> Then the season plays out on its own. ${short ? `Three chapters tell the story; it ends after ${v.config.years} years.` : ch ? `Finish five chapters within ${v.config.years} years.` : "Five chapters guide the way."}</p>
    </div><div class="cf"><button class="btn gold big" data-a="nextQ">Let's begin</button></div></div></div>`;
}
// first-year tips, shown under the season report
const TIPS = { 1: "Summer is the best growing season. Keep the woodshed busy: winter burns twice as much firewood as spring.",
  2: "Autumn gives the biggest harvest. Then comes winter: the fields give nothing, so the food in store now has to last until spring.",
  3: "In winter, nobody can farm. Move field workers to cutting wood, hunting or fishing.",
  4: "You made it through the first winter! Chapter 2 opens new buildings. Its goals are under the season cards; tap “How do I do this?” there for the next step." };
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
  return `<div class="ef-card"><div class="cd report${once("report:" + r.turn)}">${rimg ? `<img alt="" src="${rimg}">` : ""}<div class="cb"><small>What happened</small><h2>${SEASONS[se]}, year ${yr}</h2>
    ${made ? `<p>${made}</p>` : ""}<ul class="rep">${lines.map(l => `<li>${l}</li>`).join("")}</ul>${tip}</div><div class="cf"><button class="btn gold big" data-a="nextQ">On to ${SEASONS[v.season].toLowerCase()}</button></div></div></div>`;
}
EF.on.nextQ = () => { EF.queue.shift(); snd("ui", "tap"); render(); };
EF.on.choose = d => EF.send({ type: "choose", k: d.k });
EF.on.showCard = () => { EF.showCard = true; render(); };

// ---- generic handlers ----
EF.on.tab = d => { EF.tab = d.id; EF.sheet = null; snd("ui", "tap"); render(); window.scrollTo && window.scrollTo(0, 0); if (EF.host) EF.host.scrollTop = 0; };
EF.on.sheet = d => { EF.back = EF.sheet ? (EF.back || []).concat([EF.sheet]).slice(-10) : []; EF.sheet = Object.assign({}, d); if (d.id === "rulesEdit") EF.ruleDraft = null; snd("ui", "open"); render(); };
EF.on.close = () => { EF.sheet = null; EF.back = []; snd("ui", "close"); render(); };
EF.on.back = () => { const b = EF.back || []; EF.sheet = b.length ? b.pop() : null; snd("ui", "close"); render(); };
EF.on.closeBg = (d, el, ev) => { if (ev.target === el) EF.on.close(); };
EF.on.menu = () => { EF.sheet = { id: "menu" }; render(); };
EF.on.rules = () => { EF.sheet = { id: "help" }; render(); };
EF.on.endAsk = () => { EF.sheet = { id: "end" }; render(); };
EF.on.endSeason = async () => {
  EF.sheet = null; snd("fx", "endseason");
  const ok = await EF.send(Object.assign({ type: "season" }, packPlan()));
  if (!ok) render();
};

// =============================================================== the guided first season: a few tips on the real screen
const COACH = [
  { at: '[data-coach="cards"]', when: v => EF.pick == null, text: "These are this season's cards. Pick one: it happens at once. The 👉 card is always a safe choice.", done: () => EF.pick != null },
  { at: ".playbar .btn", when: v => EF.pick != null, text: "Now play it. The season then runs by itself: your people farm, cut wood and build." },
  { at: '[data-coach="stores"]', when: v => v.turn >= 1, text: "Your stores. Food and firewood matter most: winter eats both. Tap here any time for the details." },
  { at: '[data-coach="goal"]', when: v => v.turn >= 1, text: "Your goal for this chapter. Stuck? Tap “How do I do this?” for the next step.", scroll: true },
];
function coachStep() {
  const v = EF.PV, i = EF.set.coach || 0, st = COACH[i];
  if (!st || EF.page !== "game" || !v || v.over || v.step !== "plan" || EF.tab !== "season" || EF.sheet || EF.queue.length || !cardMode(v) || EF.set.hints === false) return null;
  return st.when(v) ? st : null;
}
function coachAdvance(n) { EF.set.coach = n == null ? (EF.set.coach || 0) + 1 : n; store.set(SET, EF.set); }
EF.on.coachOk = () => { coachAdvance(); snd("ui", "tap"); render(); };
EF.on.coachSkip = () => { coachAdvance(99); render(); };
EF.on.coachAgain = () => { coachAdvance(0); EF.sheet = null; EF.tab = "season"; render(); };
function placeCoach() {
  const old = EF.host.querySelector(".coach"); if (old) old.remove();
  const st = coachStep(); if (!st) return;
  const root = EF.host.querySelector(".ef"), t = EF.host.querySelector(st.at); if (!root || !t) return;
  if (st.scroll && EF._coachScrolled !== st.at) { EF._coachScrolled = st.at; try { t.scrollIntoView({ block: "center" }); } catch {} }
  t.classList.add("coach-on");
  const R0 = root.getBoundingClientRect(), r = t.getBoundingClientRect();
  const b = document.createElement("div"); b.className = "coach" + once("coach:" + (EF.set.coach || 0)); b.setAttribute("role", "dialog");
  b.innerHTML = `<p>${esc(st.text)}</p><div class="row"><button class="link" data-a="coachSkip">Skip the tips</button><button class="btn sm gold" data-a="coachOk">Got it</button></div>`;
  root.appendChild(b);
  const h = b.offsetHeight, below = r.bottom - R0.top + 10, above = r.top - R0.top - h - 10;
  const top = (r.top - R0.top > R0.height * 0.55 || below + h > R0.height - 8) && above > 4 ? above : Math.min(below, R0.height - h - 8);
  b.style.top = Math.max(4, top) + "px"; b.classList.add(top < r.top - R0.top ? "up" : "down");
  const ax = Math.min(Math.max(r.left + r.width / 2 - R0.left, 24), R0.width - 24), bl = b.getBoundingClientRect().left - R0.left;
  b.style.setProperty("--ax", Math.min(Math.max(ax - bl, 20), b.offsetWidth - 20) + "px");
}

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
  // placing a building: scroll the map so the glowing spots are in view
  const glow = EF.placing && EF.host.querySelector(".plot.e.ok"), mapw = EF.host.querySelector(".mapwrap");
  if (glow && mapw && EF._scrolledFor !== EF.placing) { EF._scrolledFor = EF.placing; const r = glow.getBoundingClientRect(), w = mapw.getBoundingClientRect(); mapw.scrollLeft += r.left - w.left - w.width / 2; mapw.scrollTop += r.top - w.top - w.height / 2; }
  if (!EF.placing) EF._scrolledFor = null;
  const cart = EF.tab === "valley" && !EF.placing && EF.host.querySelector(".map .cart");
  if (cart && mapw && !EF._mapCentred) { EF._mapCentred = true; const r = cart.getBoundingClientRect(), w = mapw.getBoundingClientRect(); mapw.scrollLeft += r.left - w.left - w.width / 2; mapw.scrollTop += r.top - w.top - w.height / 2; }
  if (EF.tab !== "valley") EF._mapCentred = false;
  const cq = EF.host.querySelector("[data-in=catq]");
  if (cq) cq.addEventListener("input", e => { EF.catQ = e.target.value; const pos = e.target.selectionStart; render(); const n = EF.host.querySelector("[data-in=catq]"); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch {} } });
  const pq = EF.host.querySelector("[data-in=pq]");
  if (pq) pq.addEventListener("input", e => { EF.pq = e.target.value; const pos = e.target.selectionStart; render(); const n = EF.host.querySelector("[data-in=pq]"); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch {} } });
  const ps = EF.host.querySelector("[data-in=psort]"); if (ps) ps.addEventListener("change", e => { EF.psort = e.target.value; render(); });
  const det = EF.host.querySelector("details[data-tog]"); if (det) det.addEventListener("toggle", () => { EF.setup.open = det.open; });
  if (EF.hl) {
    const t = EF.host.querySelector(`[data-hl="${EF.hl}"]`);
    if (t) { t.classList.add("hl"); if (EF.hlDone !== EF.hl) { EF.hlDone = EF.hl; try { t.scrollIntoView({ block: "center", behavior: "smooth" }); } catch {} } }
  }
  placeCoach();
  music();
}
function music() {
  const v = EF.V;
  if (!v || EF.page === "title" || v.step === "setup" || v.over) snd("dread", false);
  if (EF.page === "title" || !v || v.step === "setup") return snd("music", "title");
  if (v.over) return snd("music", null);
  const se = ["spring", "summer", "autumn", "winter"][v.season];
  // a death being reported: mourning
  const q = (EF.queue || [])[0];
  if (q && q.kind === "report" && v.report && (v.report.deaths || []).length) { snd("dread", false); return snd("music", "mourning"); }
  // an event card waiting for an answer: music to match it
  const ev = v.step === "event" && v.card ? (U.ix(C()).ev[v.card.id] || {}) : null;
  const MAP = { raiders: "raid", hostage: "raid", wolves: "danger", bear: "danger", fever: "plague", cough: "plague", sealhouse: "plague",
    killing: "mourning", accident: "mourning", cavein: "mourning", famine: "mourning", wedding: "festival", festival: "festival", harvest: "festival",
    thief: "night", stranger: "night", seedgrain: "night", leaving: "night" };
  const mq = q && q.kind === "card" && q.card && q.card.id === "monster" && !q.resolved ? q.card : v.step === "event" && v.card && v.card.id === "monster" ? v.card : null;
  if (mq && mq.night) { snd("dread", true); return; }
  snd("dread", false);
  if (mq) return snd("music", "danger");
  if (ev) return snd("music", MAP[v.card.id] || (ev.kind === "threat" ? "danger" : ev.kind === "dilemma" ? "night" : se));
  snd("music", se);
}
// an unexpected error: say so on screen (instead of a button that silently does nothing) and keep the game usable
function oops(where, e) {
  try { console.error("Emberfold", where, e); } catch {}
  EF.busy = false; EF.lastError = where + ": " + ((e && e.message) || e);
  toast("Something went wrong (" + EF.lastError.slice(0, 120) + "). Your village is saved" + (window.EF_PUBLIC ? ": reload the page to carry on." : ": reload the page to carry on."), true);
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
  const det = (t, body) => `<details class="rulebit"><summary>${t}</summary>${body}</details>`;
  return `<h3>How to play Emberfold</h3>
  <p>A handful of settlers, one cart, an empty valley. <b>Each season you play one card</b>, then the season plays out on its own. Keep them fed and warm, and grow a camp into a village.</p>
  <ol class="how"><li><b>Pick a card</b> on the Season tab. The 👉 one is what the village needs most.</li><li><b>Play it.</b> It happens at once; then people do their jobs by themselves.</li><li><b>See what happened.</b> Sometimes an event asks you to choose.</li></ol>
  <p><b>The goal:</b> chapters with a few goals each. Under the cards, “How do I do this?” gives the next step.</p>
  ${det("Food, firewood and coats", `<ul><li>Adults eat 2 food a season, children 1. Fields give nothing in winter, so fill the stores in summer and autumn.</li><li>Every home burns firewood, winter most. The woodshed makes it from wood.</li><li>Everyone needs a coat for the winter: hunter → tannery → weaver.</li><li>Builders eat extra while they build.</li></ul>`)}
  ${det("Special cards", `<ul><li>✨ <b>Rare</b> cards shimmer gold: grab them.</li><li>🎲 <b>Gambles</b> show the odds: high rolls win big.</li><li>👪 <b>Your people</b>: weddings, stories, burials.</li><li>📜 <b>Requests</b> ask for something by a deadline, for a reward.</li><li>⭐ Three good seasons in a row (nobody hungry, cold or dead) earn a fourth card.</li><li>🔄 Once a year you can swap your whole hand.</li></ul>`)}
  ${det("People", `<p>Everyone has traits, skills that grow with practice, and a mood. Unhappy people work slower and may leave. People marry, have children and grow old. Children help from 10 and work fully from 14. Three founders (★) come back in the stories.</p>`)}
  ${det("Ways to play", `<ul><li>📖 <b>Short story:</b> three chapters, about half an hour, then an ending.</li><li>🔥 <b>Endless:</b> five chapters, then keep going.</li><li>🏆 <b>Challenge:</b> five chapters within ${R.CHALLENGE_YEARS} years for a score and a medal (🥉 in time, 🥈 by year 10 with 35 people, 🥇 by year 9 with 38 and nobody starved).</li></ul>`)}
  ${det("Doing it yourself", `<p>On the Valley and Work tabs you can place buildings and set jobs yourself; it all happens when you play the season's card. The 30 village rules are under “Choose how to play”.</p>`)}`;
};

function mount(host, api) {
  EF.host = host; host.classList.add("ef-host"); EF.api = api; EF.C = api.content; EF.practice = api.mode === "practice"; EF.V = null; EF.S = null; EF.plan = null; EF.queue = []; EF.sheet = null;
  host.addEventListener("click", click);
  host.addEventListener("error", hookFail, true);   // art hooks: a missing picture falls back quietly
  fetch(BASE + "art.json").then(r => (r.ok ? r.json() : {})).then(m => { EF.art = m || {}; if (EF.host) render(); }).catch(() => {});
  if (EF.practice) { EF.page = "title"; render(); }
  else { EF.page = "game"; render(); }
}
function update(p) {
  if (!p || !p.view) return;
  gotView(p.view);
  if (!p.view.joined.includes("A") && !p.view.over && !EF.autoJoined) { EF.autoJoined = true; EF.send({ type: "join" }); }
}
function unmount() { if (EF.host) { EF.host.removeEventListener("click", click); EF.host.removeEventListener("error", hookFail, true); EF.host.innerHTML = ""; EF.host.classList.remove("ef-host"); } EF.host = null; snd("music", null); }
window.GameClient = { mount, update, unmount, rulesHTML: () => EF.rulesHTML() };
})();
