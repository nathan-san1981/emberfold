
R._ = { rule, ix, opt, applyPlan, resolveSeason, doWork, upkeep, assignHomes, forecast, chapterProgress, raidStrength, botPlan };
// helpers for the screens (they are given a view, which has the same shape as the state)
R.ui = { ix, opt, year, season, isAdult, canWork, HELPER, workMult, skillLevel, jobSkill, bedsTotal, defence, opensOk, areaOpen, plotFree, freePlots, clearingIn, capacity, workersAt,
  bdef, isDone, hasBuilt, storeCap, storeUsed, cropOk, tradeRates, value, foodStock, eats, person, fullName, chapterProgress, forecast, applyPlan, clone, SKILLS, ADULT, ELDER };
R.ui.advice = advice;
R.ui.monStr = monStr; R.ui.monWard = monWard; R.ui.huntOdds = huntOdds;
R.ui.homeBonus = homeBonus; R.ui.storeBonus = storeBonus; R.ui.posOf = posOf;
R.ui.cardInfo = cardInfo; R.ui.cardRole = cardRole;
R.ui.score = scoreOf; R.ui.medal = medalOf;
// preview a plan on a copy of a view: returns { v, error }
R.ui.withPlan = function (c, view, plan) {
  const s = clone(view); s.rng = 1; s.fx = []; s.log = s.log || []; s.chron = s.chron || [];
  try { applyPlan(c, s, plan); } catch (e) { if (e && e.rule) return { v: view, error: e.message }; throw e; }
  s.forecast = forecast(c, s); s.beds = bedsTotal(c, s); s.defence = defence(c, s); s.storeUsed = r2(storeUsed(c, s));
  return { v: s, error: null };
};
root.EmberRules = R;
if (typeof module === "object" && module) module.exports = R;
})(typeof window !== "undefined" ? window : globalThis);
