// Do families look related? Plays villages and checks the family looks (game.json portraitLook / portraitKid):
// a child and the parent whose name it carries share a look, a surname shares one look, children's faces fit their
// age band (s under 8, b 8-13), grown-ups' faces fit theirs, nobody shares a face.   node tests/families.mjs [villages]
import { content as c, play } from "./sim.mjs";
const L = c.game.portraitLook || {}, K = c.game.portraitKid || {}, A = c.game.portraitAge || {};
const N = +(process.argv[2] || 40), band = a => a < 30 ? "y" : a < 50 ? "m" : "o";
let people = 0, inLook = 0, pairs = 0, pairsSame = 0, fams = 0, famsOne = 0, kids = 0, kidWrong = 0, adults = 0, adWrong = 0, adFar = 0, shared = 0;
const ex = [];
for (let i = 0; i < N; i++) for (const yrs of [1, 5, 12, 20]) {
  const s = play(3000 + i * 17, yrs), by = {}, seen = {};
  for (const p of s.people) {
    people++; if (L[p.face]) inLook++;
    seen[p.face] = (seen[p.face] || 0) + 1;
    if (p.age < 14) { kids++; if (K[p.face] && K[p.face] !== (p.age < 8 ? "s" : "b")) kidWrong++; }
    else { adults++; if (A[p.face] && A[p.face] !== band(p.age)) { adWrong++; if (Math.abs("ymo".indexOf(A[p.face]) - "ymo".indexOf(band(p.age))) === 2) adFar++; } }
    (by[p.fam] = by[p.fam] || []).push(p);
    const par = (p.parents || []).map(id => s.people.find(q => q.id === id)).filter(q => q && q.fam === p.fam);
    for (const q of par) { pairs++; if (L[p.face] && L[p.face] === L[q.face]) pairsSame++; else if (ex.length < 6) ex.push(`${p.name} ${p.fam} ${p.face}(${L[p.face] || "-"}) vs parent ${q.name} ${q.face}(${L[q.face] || "-"})`); }
  }
  for (const g of Object.values(by)) if (g.length > 1) { fams++; if (new Set(g.map(p => L[p.face] || "-")).size === 1 && L[g[0].face]) famsOne++; }
  shared += Object.values(seen).filter(n => n > 1).reduce((t, n) => t + n - 1, 0);
}
const pc = (a, b) => (100 * a / Math.max(1, b)).toFixed(0) + "%";
console.log(`people ${people}, in a family look ${pc(inLook, people)} | child + parent of the same name alike ${pairsSame}/${pairs} (${pc(pairsSame, pairs)}) | surnames of 2+ all one look ${famsOne}/${fams} (${pc(famsOne, fams)})`);
console.log(`children ${kids}: face of the wrong age ${kidWrong} | grown-ups ${adults}: wrong age band ${adWrong} (${pc(adWrong, adults)}, young/old swapped ${adFar}) | sharing a face ${shared}`);
if (ex.length) console.log("  not alike: " + ex.join("; "));
