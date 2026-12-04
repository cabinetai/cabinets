// family-progress v1: the lines a routine shows on the page while it reads (data/reading.json). Shared by every
// Layout B template. Source: .github/family/family-progress.mjs. Never edit a template's copy; run
// `node .github/scripts/sync-family.mjs`. A template's progress.mjs is one call:
//   progress(import.meta.url, { schema: "<slug>/reading@1" })
// Options: owner ("person's": whose page it is, for the [DEMO] refusal), keepWork (data/.work/ is left alone),
// lastTry (`done '<why it missed>'` also writes data/last-try.json).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const pad = (n) => String(Math.floor(Math.abs(n))).padStart(2, "0");
function iso(d) {
  const o = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${o >= 0 ? "+" : "-"}${pad(o / 60)}:${pad(o % 60)}`;
}
function fail(msg) { console.error("progress: " + msg); process.exit(1); }
function save(file, value) { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + ".part"; fs.writeFileSync(tmp, JSON.stringify(value, null, 2)); fs.renameSync(tmp, file); }

export function progress(url, { schema, owner = "person's", keepWork = false, lastTry = false }) {
  const dataDir = path.join(path.dirname(fileURLToPath(url)), "data");
  const workDir = path.join(dataDir, ".work");
  const readingFile = path.join(dataDir, "reading.json");
  const readReading = () => { try { return JSON.parse(fs.readFileSync(readingFile, "utf8")); } catch { return fail("run start first"); } };

  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === "start") {
    // Files left from an earlier run are not this run's; ones saved in the last 15 minutes are.
    if (!keepWork && fs.existsSync(workDir)) for (const f of fs.readdirSync(workDir)) {
      const p = path.join(workDir, f);
      try { if (Date.now() - fs.statSync(p).mtimeMs > 15 * 60000) fs.rmSync(p, { recursive: true, force: true }); } catch { /* busy: left */ }
    }
    fs.mkdirSync(workDir, { recursive: true });
    save(readingFile, { schema, startedAt: iso(new Date()), done: false, lines: [] });
    console.log("reading started; save what you find in " + path.relative(process.cwd(), workDir));
  } else if (cmd === "push") {
    const r = readReading();
    if (r.done) fail("the reading is done: no more lines");
    const line = String(args.join(" ") || "").replace(/\s+/g, " ").trim();
    if (!line) fail("empty line");
    if (/\bundefined\b|\bNaN\b|\bnull\b|\[object|[{}]/.test(line)) fail(`refused, the line is broken: ${line}`);
    if (/[–—]/.test(line)) fail("refused, no dashes: use a comma or a full stop");
    if (/\[DEMO\]/.test(line)) fail(`refused, that is the example's, not the ${owner}`);
    if (line.length > 200) fail("refused, the line is longer than 200 characters");
    if (r.lines.includes(line)) fail("that line is already there");
    r.lines.push(line);
    save(readingFile, r);
    console.log(`line ${r.lines.length}: ${line}`);
  } else if (cmd === "done") {
    const r = readReading();
    if (lastTry) {
      const missed = args.join(" ").trim();
      if (missed.length > 240) fail("keep the reason under 240 characters");
      const result = { at: iso(new Date()), ok: !missed };
      if (missed) result.why = missed;
      save(path.join(dataDir, "last-try.json"), result);
    }
    r.done = true;
    save(readingFile, r);
    if (!keepWork) try { fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { console.log("data/.work/ is busy: delete it in your next call"); }
    console.log("reading done");
  } else {
    fail("use start, push or done");
  }
}
