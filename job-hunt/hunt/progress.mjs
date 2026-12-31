#!/usr/bin/env node
// A run's lines, shown on the page while it works. Written only through here. Run it from anywhere:
//   node hunt/progress.mjs start mail       a new data/reading.json, and data/.work/ for what you save on the way
//   node hunt/progress.mjs push '<line>'    add one plain line (single quotes), right after the search that found it
//   node hunt/progress.mjs done mail        last, after the hunt is saved: marks the reading done, tidies data/.work/
// The word is the run's own name: mail, find or listings. Two runs can overlap, so one that ends never closes the other
// or deletes its files: the reading is done when the last of them is. Never write data/reading.json by hand.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { progress } from "./family-progress.mjs";

const data = path.join(path.dirname(fileURLToPath(import.meta.url)), "data"), file = path.join(data, ".runs.json"), work = path.join(data, ".work");
const [cmd, name = "run"] = process.argv.slice(2), LONG = 45 * 60000;
let runs = {}; try { runs = JSON.parse(fs.readFileSync(file, "utf8")) || {}; } catch { /* none yet */ }
// A run that stopped without a word is not waited for.
for (const k of Object.keys(runs)) if (!(Date.now() - runs[k] < LONG)) delete runs[k];
const others = () => Object.keys(runs).filter((k) => k !== name).length > 0;
const keep = () => { fs.mkdirSync(data, { recursive: true }); fs.writeFileSync(file, JSON.stringify(runs)); };
let shared = false;
if (cmd === "start") {
  shared = others(); runs[name] = Date.now(); keep();
  if (shared) { fs.mkdirSync(work, { recursive: true }); console.log("another run is working too: both show in one list. Save what you find in " + path.relative(process.cwd(), work) + " under names of your own"); }
} else if (cmd === "done") {
  shared = others(); delete runs[name]; keep();
  if (shared) console.log("done. Another run is still working, so the page keeps showing it");
}
if (!shared) progress(import.meta.url, { schema: "job-hunt/reading@1" });
