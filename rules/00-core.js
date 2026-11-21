// Emberfold: the rules. One file for the server and the browser, built from rules/*.js by build.mjs (or sync.sh).
// A solo village game: one turn is one season. The player sends one "season" move carrying the whole plan (jobs, builds,
// recipes, trades); the season then plays out and an event card is drawn. Deterministic from the seed in the state.
(function (root) {
"use strict";
const R = {};
R.SEATS = ["A"];
R.MIN_SEATS = 1;
R.VERSION = 1;

function rule(msg) { const e = new Error(msg); e.rule = true; return e; }
const clone = o => JSON.parse(JSON.stringify(o));

// ---- dice ----
function rnd(s) {
  let t = (s.rng = (s.rng + 0x6D2B79F5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const chance = (s, p) => rnd(s) < p;
const pick = (s, arr) => arr[Math.floor(rnd(s) * arr.length)];
function shuffle(s, arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd(s) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function weighted(s, items) {            // items: [[value, weight]]
  const tot = items.reduce((t, x) => t + x[1], 0); if (tot <= 0) return null;
  let r = rnd(s) * tot; for (const [v, w] of items) { if ((r -= w) < 0) return v; } return items[items.length - 1][0];
}
const r2 = x => Math.round(x * 100) / 100;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---- content lookups ----
const IX = new WeakMap();
function ix(c) {
  let x = IX.get(c);
  if (!x) {
    const by = arr => Object.fromEntries((arr || []).map(o => [o.id, o]));
    x = { good: by(c.cards.goods), bld: by(c.cards.buildings), rec: by(c.cards.recipes), ev: by(c.cards.events), trait: by(c.game.traits),
      opt: by(c.game.options), area: by(c.map.areas), story: by(c.cards.stories) };
    x.recBy = {}; for (const r of c.cards.recipes) (x.recBy[r.shop] = x.recBy[r.shop] || []).push(r);
    IX.set(c, x);
  }
  return x;
}
function opt(c, s, id) { const v = s.config.opts[id]; return v == null ? ix(c).opt[id].def : v; }
const year = s => 1 + Math.floor(s.turn / 4);
const season = s => s.turn % 4;
function log(s, t, k) { s.log.push({ t, k: k || "", n: s.turn }); if (s.log.length > 160) s.log.splice(0, s.log.length - 160); }
function chron(s, t, k) { s.chron.push({ t, n: s.turn, k: k || "" }); if (s.chron.length > 300) s.chron.splice(0, s.chron.length - 300); }
function fx(s, e) { s.fx.push(e); }

// ---- goods ----
const has = (s, g) => s.goods[g] || 0;
function add(s, g, n) { const v = r2((s.goods[g] || 0) + n); if (v <= 0.004) delete s.goods[g]; else s.goods[g] = v; }
const canPay = (s, cost) => Object.entries(cost).every(([g, n]) => has(s, g) >= n - 1e-9);
function pay(s, cost) { for (const [g, n] of Object.entries(cost)) add(s, g, -n); }
const value = (c, g) => (ix(c).good[g] ? ix(c).good[g].value : 1);
const isFood = (c, g) => ix(c).good[g] && ix(c).good[g].kind === "food";
const foodStock = (c, s) => c.game.foods.reduce((t, g) => t + has(s, g), 0);
function takeFood(c, s, n) {           // fresh food first; returns how much was taken
  let left = n;
  for (const g of c.game.foods) { if (left <= 0) break; const t = Math.min(left, has(s, g)); if (t > 0) { add(s, g, -t); left -= t; } }
  return r2(n - left);
}
function loseShare(c, s, share, foodOnly) {        // lose a share of the stores; returns what was lost
  const lost = {};
  for (const g of Object.keys(s.goods)) { if (foodOnly && !isFood(c, g)) continue; const n = Math.floor(has(s, g) * share); if (n > 0) { add(s, g, -n); lost[g] = n; } }
  return lost;
}
