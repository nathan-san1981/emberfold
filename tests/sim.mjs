// Plays whole villages with the helper making every choice.  node tests/sim.mjs [villages] [years] [preset] [difficulty]
import fs from "node:fs";
import vm from "node:vm";
const box = { exports: {} };
vm.runInThisContext(`(function (module) {${fs.readFileSync(new URL("../rules.js", import.meta.url), "utf8")}\n})`)(box);
export const R = box.exports;
const dir = new URL("../default-content/", import.meta.url);
export const content = Object.fromEntries(["game", "map", "cards"].map(k => [k, JSON.parse(fs.readFileSync(new URL(k + ".json", dir), "utf8"))]));
export function play(seed, years, preset = "balanced", diff = "standard", opts = {}) {
  const c = content;
  let s = R.newGame(c, seed);
  s = R.apply(c, s, { type: "join" }, "A");
  s = R.apply(c, s, { type: "found", preset, diff, opts }, "A");
  let moves = 0;
  while (!s.over && s.turn < years * 4 && moves < years * 40) { s = R.apply(c, s, R.bot(c, s), "A"); moves++; }
  return s;
}
if (process.argv[1] && process.argv[1].endsWith("sim.mjs")) {
  const n = +(process.argv[2] || 20), years = +(process.argv[3] || 15), preset = process.argv[4] || "balanced", diff = process.argv[5] || "standard";
  let lost = 0, pop = 0, ch = 0, deaths = 0, births = 0, size = 0; const chs = [], lostYear = [];
  for (let i = 0; i < n; i++) {
    const s = play(1000 + i * 7919, years, preset, diff);
    if (s.over) { lost++; lostYear.push(Math.floor(s.turn / 4) + 1); }
    pop += s.people.length; ch += s.chapter; chs.push(s.chapter); deaths += s.stats.deaths; births += s.stats.births; size = Math.max(size, JSON.stringify(s).length);
  }
  console.log(`${preset}/${diff} ${n} villages × ${years} years: lost ${lost} ${lostYear.length ? "(years " + lostYear.join(",") + ")" : ""}; people avg ${(pop / n).toFixed(1)}; chapters avg ${(ch / n).toFixed(1)} [${chs.join("")}]; deaths ${(deaths / n).toFixed(1)}, births ${(births / n).toFixed(1)}; biggest state ${Math.round(size / 1024)} KB`);
}
