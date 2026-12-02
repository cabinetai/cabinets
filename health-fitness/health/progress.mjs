#!/usr/bin/env node
// Write my week's lines, shown on the page while it reads. Written only through here. Run it from anywhere:
//   node health/progress.mjs start            a new data/reading.json, and data/.work/ for what you save on the way
//   node health/progress.mjs push '<line>'    add one plain line (single quotes), right after the search that found it
//   node health/progress.mjs done             last, after the week is saved: marks the reading done, deletes data/.work/
// Never write data/reading.json by hand.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(here, "data");
const workDir = path.join(dataDir, ".work");
const readingFile = path.join(dataDir, "reading.json");

const pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, "0");
function iso(d) {
  const o = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${o >= 0 ? "+" : "-"}${pad(o / 60)}:${pad(o % 60)}`;
}
function fail(msg) { console.error("progress: " + msg); process.exit(1); }
function readReading() { try { return JSON.parse(fs.readFileSync(readingFile, "utf8")); } catch { return fail("run start first"); } }
function write(value) { fs.mkdirSync(dataDir, { recursive: true }); const tmp = readingFile + ".part"; fs.writeFileSync(tmp, JSON.stringify(value, null, 2)); fs.renameSync(tmp, readingFile); }

const [cmd, ...args] = process.argv.slice(2);
if (cmd === "start") {
  // Files left from an earlier run are not this run's; ones saved in the last 15 minutes are.
  if (fs.existsSync(workDir)) for (const f of fs.readdirSync(workDir)) {
    const p = path.join(workDir, f);
    try { if (Date.now() - fs.statSync(p).mtimeMs > 15 * 60000) fs.rmSync(p, { recursive: true, force: true }); } catch { /* busy: left */ }
  }
  fs.mkdirSync(workDir, { recursive: true });
  write({ schema: "health-fitness/reading@1", startedAt: iso(new Date()), done: false, lines: [] });
  console.log("reading started; save what you find in " + path.relative(process.cwd(), workDir));
} else if (cmd === "push") {
  const r = readReading();
  if (r.done) fail("the reading is done: no more lines");
  const line = String(args.join(" ") || "").replace(/\s+/g, " ").trim();
  if (!line) fail("empty line");
  if (/\bundefined\b|\bNaN\b|\bnull\b|\[object|[{}]/.test(line)) fail(`refused, the line is broken: ${line}`);
  if (/[–—]/.test(line)) fail("refused, no dashes: use a comma or a full stop");
  if (/\[DEMO\]/.test(line)) fail("refused, that is the example's, not the person's");
  if (line.length > 200) fail("refused, the line is longer than 200 characters");
  if (r.lines.includes(line)) fail("that line is already there");
  r.lines.push(line);
  write(r);
  console.log(`line ${r.lines.length}: ${line}`);
} else if (cmd === "done") {
  const r = readReading();
  r.done = true;
  write(r);
  try { fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { console.log("data/.work/ is busy: delete it in your next call"); }
  console.log("reading done");
} else {
  fail("use start, push or done");
}
