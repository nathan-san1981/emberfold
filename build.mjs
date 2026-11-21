// Joins rules/*.js (in name order) into rules.js, the one file the server and the browser both load.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
const dir = new URL("./rules/", import.meta.url);
export function built() { return readdirSync(dir).filter(f => f.endsWith(".js")).sort().map(f => readFileSync(new URL(f, dir), "utf8")).join("\n"); }
if (process.argv[1] && process.argv[1].endsWith("build.mjs")) { writeFileSync(new URL("./rules.js", import.meta.url), built()); console.log("rules.js built"); }
