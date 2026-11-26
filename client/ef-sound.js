/* Emberfold: music and sound effects (copied from Hollow Hill's hh-sound.js). Recorded sounds, played with Web Audio.
   The engine only serves js/css/json/pictures from a module's client folder, so the audio comes packed as base64
   inside JSON: snd-pack.json (every effect plus the two stings, small) and mus-<name>.json (one piece of music each,
   loaded when needed). Everything fails quietly: no audio support, a blocked context or a missing file just means silence.

   API: window.EFSound = { unlock, play, fx, ui, music, settings, set }
     unlock()              call from any user tap (also done automatically on the first pointerdown/touchend/keydown)
     play(name, o?)        one effect by clip name; o = { gain 0..1, at secs-from-now, rate, wobble } (all optional)
     fx(kind | {k: kind})  one game event, with the gain/combination chosen here (see FX below); unknown kinds = silence.
                           Events arriving within 60 ms are spaced out 0.12 s apart, at most two of a kind.
     ui(kind)              "tap" (buttons), "open" / "close" (sheet slides up / down)
     dread(on)             monster night attack: music cuts out, heartbeat over a low drone (clip "heartbeat" if packed)
     music(name | null)    crossfade (2 s) to one looping piece, null = fade out. Pieces (dark set, 2026-11-21;
                           two takes each, alternating): "title", "spring", "summer", "autumn", "winter", "danger",
                           "night", "raid" (upbeat: raiders attack), "plague" (sickness), "mourning" (a death /
                           burial), "festival" (upbeat: feast, wedding, harvest celebration)
     settings()            -> { music: bool, sfx: bool, vol: 0..1 }
     set({music?, sfx?, vol?}) save settings (localStorage "ef1.sound"), returns the new settings

   Effect clips in snd-pack.json (variants name.0, name.1 are picked at random, never the same twice in a row):
     tap open close endseason build craft chop harvest trade good bad birth bell wedding fire wolves raid storm
     cough winterwind door milestone sting.chapter sting.lost
   fx kinds: every clip name above, plus aliases coins -> trade, death -> bell, sick -> cough, threat -> bad,
     wind -> winterwind, chapter -> sting.chapter, lost -> sting.lost (the two stings dip the music under them).

   Switching music by season: call EFSound.music(season) when a season starts, e.g.
     EFSound.music({ spring: "spring", summer: "summer", autumn: "autumn", winter: "winter" }[state.season] || "title");
   For a threat card: EFSound.fx("bad"); EFSound.music("danger"); then EFSound.music(state.season) once it is resolved.
   Calling music() with the piece already playing does nothing, so it is safe to call on every render. */
(function () {
"use strict";
const BASE = window.EF_BASE || "/modules/emberfold/client/";
const KEY = "ef1.sound";
const DEF = { music: true, sfx: true, vol: 0.8 };
const MUSIC_LEVEL = 0.32, SFX_LEVEL = 0.9, FADE = 2.0;
let set = Object.assign({}, DEF);
try { const v = JSON.parse(localStorage.getItem(KEY)); if (v && typeof v === "object") set = Object.assign(set, v); } catch {}

let ctx = null, master = null, musBus = null, sfxBus = null;
function audio() {
  if (ctx) return ctx;
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    ctx = (window.ISAudio && window.ISAudio.ctx()) || new AC();          // the site's shared, already-unlocked context when there is one
    master = ctx.createGain(); master.gain.value = set.vol; master.connect(ctx.destination);
    musBus = ctx.createGain(); musBus.gain.value = set.music ? MUSIC_LEVEL : 0; musBus.connect(master);
    sfxBus = ctx.createGain(); sfxBus.gain.value = set.sfx ? SFX_LEVEL : 0; sfxBus.connect(master);
  } catch { ctx = null; }
  return ctx;
}
const b64 = s => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };
function decode(buf) { return new Promise((ok, bad) => { try { const p = ctx.decodeAudioData(buf, ok, bad); if (p && p.then) p.then(ok, bad); } catch (e) { bad(e); } }); }

// ---- effects: one pack, decoded clip by clip on first use ----
let pack = null, packLoading = null;
const clips = {};                                        // name -> AudioBuffer | Promise
function loadPack() {
  if (pack || packLoading) return packLoading;
  packLoading = fetch(BASE + "snd-pack.json").then(r => (r.ok ? r.json() : {})).then(j => { pack = j || {}; return pack; }).catch(() => { pack = {}; return pack; });
  return packLoading;
}
function clip(name) {
  if (clips[name]) return Promise.resolve(clips[name]);
  if (!pack || !pack[name]) return Promise.resolve(null);
  const p = decode(b64(pack[name])).then(b => (clips[name] = b)).catch(() => null);
  clips[name] = p; return p;
}
// variants are stored as name.0, name.1 ...; pick one at random, never the same twice in a row
const lastPick = {};
function variant(base) {
  if (!pack) return null;
  const n = []; for (let i = 0; i < 12; i++) if (pack[base + "." + i]) n.push(base + "." + i);
  if (!n.length) return pack[base] ? base : null;
  let k = n[Math.floor(Math.random() * n.length)];
  if (n.length > 1 && k === lastPick[base]) k = n[(n.indexOf(k) + 1) % n.length];
  return (lastPick[base] = k);
}
let live = 0;
function play(base, o) {
  o = o || {};
  if (!set.sfx || !audio() || ctx.state !== "running" || live >= 6) return;
  const go = () => { const name = variant(base); if (!name) return; clip(name).then(buf => {
    if (!buf || live >= 6) return;
    try {
      const src = ctx.createBufferSource(), g = ctx.createGain();
      src.buffer = buf; src.playbackRate.value = (o.rate || 1) * (1 + ((Math.random() * 2 - 1) * (o.wobble == null ? 0.04 : o.wobble)));
      g.gain.value = o.gain == null ? 1 : o.gain;
      src.connect(g); g.connect(sfxBus);
      live++; src.onended = () => { live--; try { g.disconnect(); } catch {} };
      src.start(ctx.currentTime + (o.at || 0));
    } catch {}
  }); };
  if (pack) go(); else loadPack().then(go);
}

// what each game event sounds like: [clip, options]
const one = (name, gain) => () => [[name, { gain }]];
const FX = {
  endseason: one("endseason", 0.75),
  build: one("build", 0.8),
  craft: one("craft", 0.75),
  chop: one("chop", 0.8),
  harvest: one("harvest", 0.75),
  trade: one("trade", 0.75),
  good: one("good", 0.7),
  bad: one("bad", 0.8),
  birth: one("birth", 0.5),
  bell: () => [["bell", { gain: 0.8, wobble: 0 }]],
  wedding: one("wedding", 0.7),
  fire: one("fire", 0.8),
  wolves: one("wolves", 0.75),
  raid: one("raid", 0.8),
  storm: one("storm", 0.8),
  cough: one("cough", 0.6),
  winterwind: one("winterwind", 0.7),
  door: one("door", 0.7),
  milestone: one("milestone", 0.8),
  "sting.chapter": () => [["sting.chapter", { gain: 1, wobble: 0 }]],
  "sting.lost": () => [["sting.lost", { gain: 1, wobble: 0 }]],
};
const ALIAS = { coins: "trade", death: "bell", sick: "cough", threat: "bad", wind: "winterwind", chapter: "sting.chapter", lost: "sting.lost" };
const STING = { "sting.chapter": 7, "sting.lost": 7 };
// a batch of effects from one move arrives together: space them out, at most two of a kind
let batch = null;
function fx(e) {
  let k = e && typeof e === "object" ? e.k : e;
  k = ALIAS[k] || k;
  if (!k || !FX[k]) return;
  if (STING[k]) duck(STING[k]);
  const now = performance.now();
  if (!batch || now - batch.t > 60) batch = { t: now, n: 0, kinds: {} };
  const seen = batch.kinds[k] = (batch.kinds[k] || 0) + 1;
  if (seen > 2) return;
  const delay = Math.min(batch.n, 8) * 0.12; batch.n++;
  for (const [name, o] of FX[k](e)) play(name, Object.assign({}, o, { at: (o.at || 0) + delay }));
}
const UI = { tap: ["tap", 0.25], open: ["open", 0.3], close: ["close", 0.25] };
function ui(kind) { const u = UI[kind]; if (u) play(u[0], { gain: u[1], wobble: 0.02 }); }

// ---- music: one looping buffer at a time, crossfaded ----
const tracks = {};                                       // name -> { buf, a: loopStart, z: loopEnd } | Promise
function track(name) {
  if (name in tracks) return Promise.resolve(tracks[name]);   // a missing piece is asked for once, not on every screen
  const p = fetch(BASE + "mus-" + name + ".json").then(r => (r.ok ? r.json() : null)).then(j => (j && j.data ? decode(b64(j.data)).then(b => ({ buf: b, a: +j.loopStart || 0, z: +j.loopEnd || 0 })) : null))
    .then(t => (tracks[name] = t)).catch(() => (tracks[name] = null));
  tracks[name] = p; return p;
}
let want = null, cur = null;                             // cur = { name, src, gain }
// each piece has two takes, mus-<name>.json and mus-<name>.2.json: they alternate each time the piece comes back
// (first one picked at random); a missing .2 falls back to the first take
const turn = {}; let pending = null;                     // pending = { name, key } chosen once per switch
function takeKey(name) {
  if (!pending || pending.name !== name) {
    turn[name] = name in turn ? turn[name] + 1 : Math.floor(Math.random() * 2);
    pending = { name, key: turn[name] % 2 ? name + ".2" : name };
  }
  return pending.key;
}
function startWanted() {
  if (!want || !set.music || !audio() || ctx.state !== "running") return;
  if (cur && cur.name === want) return;
  const name = want, key = takeKey(name);
  track(key).then(tr => (tr || key === name ? tr : track(name))).then(tr => {
    if (!tr || !tr.buf || want !== name || (cur && cur.name === name)) return;
    try {
      const src = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime;
      // the file carries 1 s of wrap-around padding at each end; loop between the marks so the seam is clean
      src.buffer = tr.buf; src.loop = true;
      if (tr.z > tr.a && tr.z <= tr.buf.duration) { src.loopStart = tr.a; src.loopEnd = tr.z; }
      src.connect(g); g.connect(musBus);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1, t + FADE);
      src.start(t, tr.z > tr.a ? tr.a : 0);
      stopCur(); cur = { name, src, gain: g }; pending = null;
    } catch {}
  });
}
function stopCur() {
  if (!cur) return;
  const { src, gain } = cur, t = ctx.currentTime;
  try { gain.gain.cancelScheduledValues(t); gain.gain.setValueAtTime(gain.gain.value, t); gain.gain.linearRampToValueAtTime(0, t + FADE); src.stop(t + FADE + 0.05); } catch {}
  cur = null;
}
function music(name) {
  want = name || null;
  if (!want) { if (ctx) stopCur(); return; }
  startWanted();
}
// win/lose stings: dip the music under them, then bring it back
function duck(secs) {
  if (!ctx || !musBus || !set.music) return;
  const t = ctx.currentTime, g = musBus.gain;
  try { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(MUSIC_LEVEL * 0.15, t + 0.4); g.setValueAtTime(MUSIC_LEVEL * 0.15, t + secs); g.linearRampToValueAtTime(MUSIC_LEVEL, t + secs + 3); } catch {}
}

function unlock() {
  if (!audio()) return;
  try { if (ctx.state !== "running") ctx.resume().then(() => { startWanted(); }).catch(() => {}); } catch {}
  loadPack();
  if (ctx.state === "running") startWanted();
}
function settings() { return Object.assign({}, set); }
function save(o) {
  o = o || {};
  if ("music" in o) set.music = !!o.music;
  if ("sfx" in o) set.sfx = !!o.sfx;
  if ("vol" in o) set.vol = Math.max(0, Math.min(1, +o.vol || 0));
  try { localStorage.setItem(KEY, JSON.stringify(set)); } catch {}
  if (ctx) {
    const t = ctx.currentTime;
    try {
      master.gain.setTargetAtTime(set.vol, t, 0.05);
      musBus.gain.cancelScheduledValues(t); musBus.gain.setTargetAtTime(set.music ? MUSIC_LEVEL : 0, t, 0.3);
      sfxBus.gain.setTargetAtTime(set.sfx ? SFX_LEVEL : 0, t, 0.05);
    } catch {}
    if (set.music) startWanted(); else stopCur();
  }
  return settings();
}
// iOS keeps the context suspended until a real tap: unlock on the first one, wherever it lands
const first = () => unlock();
try { ["pointerdown", "touchend", "keydown"].forEach(ev => window.addEventListener(ev, first, { capture: true, passive: true })); } catch {}
try { document.addEventListener("visibilitychange", () => { if (!ctx) return; if (document.hidden) ctx.suspend().catch(() => {}); else ctx.resume().catch(() => {}); }); } catch {}

// ---- dread: a heartbeat over a low drone, for a monster's night attack (2026-11-25) ----
// The music cuts out; a recorded clip "heartbeat" in snd-pack.json is used when there is one, otherwise it is made here.
let dreadOn = false, dreadT = null, drone = null;
function thump(at, f, g0) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = "sine"; o.frequency.setValueAtTime(f, at); o.frequency.exponentialRampToValueAtTime(f * 0.55, at + 0.18);
  g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(g0, at + 0.02); g.gain.exponentialRampToValueAtTime(0.001, at + 0.28);
  o.connect(g); g.connect(sfxBus); o.start(at); o.stop(at + 0.3);
}
function beat() {
  if (!dreadOn || !ctx || ctx.state !== "running") return;
  if (pack && (pack["heartbeat"] || pack["heartbeat.0"])) play("heartbeat", { gain: 0.9, wobble: 0 });
  else if (set.sfx) { const t = ctx.currentTime + 0.02; thump(t, 62, 0.9); thump(t + 0.26, 55, 0.6); }
  dreadT = setTimeout(beat, 1050);
}
function dread(on) {
  on = !!on; if (on === dreadOn) return; dreadOn = on;
  if (!audio()) return;
  if (on) {
    music(null);
    if (set.sfx && ctx.state === "running") try {
      const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
      o.type = "sawtooth"; o.frequency.value = 41; o2.type = "sine"; o2.frequency.value = 41.6;
      const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = 160;
      o.connect(lp); o2.connect(lp); lp.connect(g); g.connect(sfxBus);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.16, t + 3);
      o.start(t); o2.start(t); drone = { o, o2, g };
    } catch {}
    beat();
  } else {
    clearTimeout(dreadT); dreadT = null;
    if (drone) { const t = ctx.currentTime, d = drone; drone = null; try { d.g.gain.cancelScheduledValues(t); d.g.gain.setValueAtTime(d.g.gain.value, t); d.g.gain.linearRampToValueAtTime(0, t + 1.5); d.o.stop(t + 1.6); d.o2.stop(t + 1.6); } catch {} }
  }
}
try { if (window.ISAudio) window.ISAudio.onLeaveGame(() => { music(null); dread(false); }); } catch {}
window.EFSound = { unlock, play: (name, o) => { try { play(name, o); } catch {} }, fx, ui, music, dread: on => { try { dread(on); } catch {} }, settings, set: save };
})();
