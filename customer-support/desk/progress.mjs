#!/usr/bin/env node
// A round's lines, shown on the page while it runs (data/reading.json). Written only through here. Run it from anywhere:
//   node desk/progress.mjs start            a new data/reading.json, and data/.work/ for what you save on the way
//   node desk/progress.mjs push '<line>'    add one plain line (single quotes), right after the source that gave it
//   node desk/progress.mjs done             last, after the desk is saved: marks the round done
// Never write data/reading.json by hand.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCHEMA = "customer-support/reading@1";
const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "data");
const workDir = path.join(dataDir, ".work"), file = path.join(dataDir, "reading.json");
const pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, "0");
function iso(d) { const o = -d.getTimezoneOffset(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${o >= 0 ? "+" : "-"}${pad(o / 60)}:${pad(o % 60)}`; }
function fail(msg) { console.error("progress: " + msg); process.exit(1); }
function save(value) { fs.mkdirSync(dataDir, { recursive: true }); const tmp = file + ".part"; fs.writeFileSync(tmp, JSON.stringify(value, null, 2)); fs.renameSync(tmp, file); }
const read = () => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return fail("run start first"); } };

const [cmd, ...args] = process.argv.slice(2);
if (cmd === "start") {
  fs.mkdirSync(workDir, { recursive: true });
  save({ schema: SCHEMA, startedAt: iso(new Date()), done: false, lines: [] });
  console.log("round started; save what you find in " + path.relative(process.cwd(), workDir));
} else if (cmd === "push") {
  const r = read(); if (r.done) fail("the round is done: no more lines");
  const line = String(args.join(" ") || "").replace(/\s+/g, " ").trim();
  if (!line) fail("empty line");
  if (/\bundefined\b|\bNaN\b|\bnull\b|\[object|[{}]/.test(line)) fail(`refused, the line is broken: ${line}`);
  if (/[–—]/.test(line)) fail("refused, no dashes: use a comma or a full stop");
  if (/\[DEMO\]/.test(line)) fail("refused, that is the example's, not the person's");
  if (line.length > 200) fail("refused, the line is longer than 200 characters");
  if (r.lines.includes(line)) fail("that line is already there");
  r.lines.push(line); save(r); console.log(`line ${r.lines.length}: ${line}`);
} else if (cmd === "done") {
  const r = read(); r.done = true; save(r); console.log("round done");
} else fail("use start, push or done");
