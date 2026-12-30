// Health & Fitness's helper. One file holds one person's week (health/data/latest.json): what their Apple Health and
// Strava exports say (steps, sleep, resting heart rate, workouts), the workouts they log by hand, their habits, their
// checkups and the questions they keep for their doctor, and their food (food.mjs: what they eat, the energy they burned,
// the week's meal plan), their training plan with its goals and the daily check-in. numbers.mjs works the numbers out. Both doors write it through here: the page's server
// (main.mjs) for what the person does by hand, and the Training Partner's CLI (health.mjs). The rules it enforces:
//   - the numbers come from the exports: the week, the averages and every personal record are worked out here,
//     and a note can only use numbers this week's facts hold, and claim a record only when one was set;
//   - an agent's words carry no medical advice: diagnosis or treatment wording is refused;
//   - what the person ticked, typed, logged or edited by hand is theirs, whatever an agent writes later.
// Nothing here sends anything or reaches the network. The exports stay in the cabinet.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { readExport } from "./parse.mjs";
import * as Food from "./food.mjs";
import { useZone, liftsOf, isDay, today, addDays, between, line, clone, slug, KINDS, isExample, fmt, records, derive, TYPES, PLANS, ACTIVE, LIFE, isRun, runPlan, nameOf, makePlan, bendPlan, fitPlan, stepBack, parseGoal, freshExample } from "./numbers.mjs";
import { readGoal, goalText } from "./goal.mjs";
export { isExample };

const HERE = path.dirname(fileURLToPath(import.meta.url));

const abs = (v) => (v && path.isAbsolute(v) ? v : null);
export const appDir = abs(process.env.CABINET_APP_DIR) || path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FILE = path.join(appDir, "data", "latest.json");
export const EXPORTS = path.join(appDir, "exports");

const ID = /^[a-z0-9][a-z0-9-]{1,59}$/;
const DASH = /[\u2013\u2014]|\s-\s/;
const MI = 1609.344, LB = 0.45359237;
const MAX = { habits: 6, checkups: 30, questions: 40, sets: 8, goals: 12, sessions: 260 };

const validTz = (z) => { try { new Intl.DateTimeFormat("en-US", { timeZone: z }); return typeof z === "string" && z.length < 60; } catch { return false; } };
/** The time zone of the page that is asking. "Today" is the person's own day, not the day where this server runs. */
let ASKED = "";
export const zone = (z) => { if (z && validTz(z)) { ASKED = z; useZone(z); } };
const newId = (p) => p + "-" + crypto.randomBytes(4).toString("hex");

const isMine = (x) => !!(x && x.mine === true);
function blank() { return { v: 1, person: null, settings: { units: "mi" }, goal: null, plan: null, goals: [], checks: {}, exports: [], days: {}, workouts: [], habits: [], checkups: [], questions: [], note: null, food: Food.blankFood() }; }
export function hasList() { return fs.existsSync(FILE); }
const no = (status, message) => Object.assign(new Error(message), { status });

/* ── One save at a time ──
   The page's server and the Training Partner write the same file. A save reads the week, changes it and writes it back,
   and holds the lock for all three, so neither writes over what the other just saved. The lock holds its owner's mark:
   only the owner removes it, and commit() checks the mark right before it writes. */
const LOCK = FILE + ".lock", TAKEOVER = LOCK + ".takeover", MARK = `${process.pid}-${crypto.randomUUID()}`;
const BUSY = "Something else is saving your week right now. Nothing was changed. Try again in a moment.";
const claim = (file) => { try { fs.writeFileSync(file, MARK, { flag: "wx" }); return true; } catch (e) { if (e.code === "EEXIST") return false; throw e; } };
const old = (file, ms = 10000) => { try { return Date.now() - fs.statSync(file).mtimeMs > ms; } catch (e) { if (e.code === "ENOENT") return false; throw e; } };
// A lock is left over only when its process is gone, so one that is slow or paused keeps it. The number of a process that
// is gone can be given to another one, so after ten minutes it counts as left over in any case. A save takes far less.
const running = (file) => {
  let pid = 0; try { pid = parseInt(fs.readFileSync(file, "utf8"), 10) || 0; } catch (e) { if (e.code !== "ENOENT") throw e; }
  if (!pid || pid === process.pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
};
const left = (file) => old(file) && (!running(file) || old(file, 600000));
const held = () => { try { return fs.readFileSync(LOCK, "utf8") === MARK; } catch (e) { if (e.code === "ENOENT") return false; throw e; } };
let deep = 0;
function locked(work) {
  if (deep) return work();
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  for (const until = Date.now() + 15000; !claim(LOCK);) {
    if (left(LOCK) && claim(TAKEOVER)) { try { if (left(LOCK)) fs.rmSync(LOCK, { force: true }); } finally { fs.rmSync(TAKEOVER, { force: true }); } continue; }
    if (left(TAKEOVER)) fs.rmSync(TAKEOVER, { force: true });
    if (Date.now() > until) throw no(409, BUSY);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  }
  deep = 1; try { return work(); } finally { deep = 0; if (held()) fs.rmSync(LOCK, { force: true }); }
}
const example = () => JSON.parse(fs.readFileSync(path.join(HERE, "example.json"), "utf8"));
/** The first change made on the shipped example stores it as the week ([DEMO] stays on its person), so the change
    lands on what the page shows and goes with the example when own runs. An existing week is never replaced. */
export function keepExample() { locked(() => { if (!hasList()) commit(freshExample({}, example(), today(), new Date().getHours())); }); }
export function current() {
  let l;
  try { l = JSON.parse(fs.readFileSync(FILE, "utf8")); }
  catch (error) {
    if (error.code === "ENOENT") return blank();
    throw no(409, "Can't read the saved week. Restore a readable copy before saving changes.");
  }
  if (!l || !Array.isArray(l.workouts) || !l.days || typeof l.days !== "object" || Array.isArray(l.days)
      || ["exports", "habits", "checkups", "questions", "goals"].some((key) => l[key] != null && !Array.isArray(l[key])) || (l.plan && !Array.isArray(l.plan.sessions))) {
    throw no(409, "The saved week has an invalid format. Restore a valid copy before saving changes.");
  }
  if (!ASKED && l.settings && validTz(l.settings.tz)) useZone(l.settings.tz);
  // The example is written again for each new day, with what the person added to it.
  if (isExample(l) && l.asOf !== today()) l = freshExample(l, example(), today(), new Date().getHours());
  return Object.assign(blank(), l);
}

/* ── Agent words: no medical advice, no dashes, no record that the numbers do not show ── */
// "on hills if you have them" is about hills, so an if before it is fine.
const MEDICAL = /(?<!\bif )\byou (?:may |might |probably |likely |could |seem to )?have\b|diagnos\w*|\btreat(?:s|ed|ing|ments?)?\b|\bdos(?:e|es|age|ing)\b|\bshould take\b|\bprescri\w*|\bmedicat\w*|\bsymptoms?\b|\bdisorders?\b|\bdiseases?\b|\binsomnia\b|\bapnea\b|\bdeficien\w*|\bcure[sd]?\b|\bsupplements?\b/i;
const RECORD = /\bpersonal (?:best|record)s?\b|\bPRs?\b|\bnew (?:best|record)s?\b|\brecords?\b|\b(?:fastest|quickest|longest|farthest|furthest|heaviest|best)\b[^.]*?\b(?:yet|ever|so far)\b/i;
const BEST = /\b(?:fastest|quickest|longest|farthest|furthest|heaviest|best)\b/gi, EVER = /\b(?:yet|ever|so far)\b/i;
export function medicalProblem(text) {
  const m = MEDICAL.exec(String(text || ""));
  return m ? `"${m[0]}" reads as medical advice. Say what the numbers show, as a trend, and leave health questions for a doctor` : null;
}
function textProblems(text, where) {
  const p = [], bad = medicalProblem(text);
  if (bad) p.push(`${where}: ${bad}`);
  if (DASH.test(text)) p.push(`${where}: no dashes as a break. Write two sentences instead`);
  return p;
}
// A number in a note keeps its unit ("6 h", "25 minutes", "6.2 mi", "10K"): the same number with another unit is another fact.
const UNIT = /^(h|m|mi|km|k|miles?|minutes?|steps|days?|workouts?|lb|kg|weeks?|a)$/;
function numbers(s) {
  const out = [], re = /(\d+(?:[.,:]\d+)*)\s*([A-Za-z]+)?/g; let m;
  while ((m = re.exec(String(s)))) { const n = m[1].replace(/,(?=\d{3}\b)/g, ""), u = (m[2] || "").toLowerCase(); out.push({ n, u: UNIT.test(u) ? u : "" }); }
  return out;
}
/** Why a week note can't stand, or []. Its numbers must be in this week's facts; a record only when one was set. */
function noteProblems(text, l) {
  const t = line(text, 400), p = [];
  if (!t) return ["A note needs words."];
  if (t.length > 280) p.push("A note is at most 280 characters, one or two sentences");
  p.push(...textProblems(t, "The note"));
  const w = l.week;
  if (!w) { p.push("There is no week to write about yet. Add an export first"); return p; }
  if (RECORD.test(t) && !w.records.length) p.push("The note claims a record, but no personal record was set this week. The helper works records out from the exports");
  // Every record set this week is named, by its value, so the note and the ringed workouts agree.
  const set = [...new Set(w.records.map((r) => r.label))].map((label) => l.records.find((x) => x.label === label)).filter(Boolean);
  const said = new Set(numbers(t).map((x) => x.n));
  const missed = set.filter((r) => !numbers(r.value).every((x) => said.has(x.n)));
  if (missed.length) p.push(`The note leaves out ${missed.length === 1 ? "a record" : "records"} set this week: ${missed.map((r) => `${r.label}, ${r.value}`).join("; ")}. Name every one`);
  // "Your longest run" could mean the week's or ever: a best always says "yet", "ever" or "so far".
  const bare = set.length && [...t.matchAll(BEST)].find((m) => !EVER.test(t.slice(m.index).split(/[,.;!?(]/)[0]));
  if (bare) p.push(`"${bare[0]}" could mean this week's or ever. Say "yet" right after it, as in "your longest run yet"`);
  const allowed = new Set(l.facts.flatMap((f) => numbers(f).flatMap((x) => [x.n + "|" + x.u, x.n + "|"])));
  const extra = [...new Set(numbers(t).filter((x) => !allowed.has(x.n + "|" + x.u)).map((x) => (x.n + " " + x.u).trim()))];
  if (extra.length) p.push(`The note says ${extra.join(", ")}, which is not in this week's facts. Use the numbers facts prints, as written`);
  return p;
}

/* ── The plan as it is kept ── */
const CHECK = { pain: ["yes"], legs: ["fresh", "ok", "sore"], sleep: ["good", "ok", "poor"], stress: ["low", "some", "high"] };
const TIMES = ["breakfast", "lunch", "train", "dinner", "bed"], HM = /^([01]\d|2[0-3]):[0-5]\d$/, FELT = ["easy", "right", "hard"];
const meters = (v) => (Number.isFinite(v) && v > 0 && v < 200000 ? Math.round(v) : 0);
/** What a session may carry beside its type: a name, how to do it, and the kind of workout that counts for it. */
const NAME = 24, HOW = 160, named = (o, s) => { if (line(s.name, NAME)) o.name = line(s.name, NAME); if (line(s.how, HOW)) o.how = line(s.how, HOW); if (KINDS[s.act]) o.act = s.act; else if (o.type === "practice") o.act = "other"; return o; };
const exOf = (l) => [...new Set((Array.isArray(l) ? l : []).map((x) => line(x, 40)).filter(Boolean))].slice(0, 5);
const mins = (v, or) => (Number.isFinite(v) && v >= 5 && v <= 300 ? Math.round(v) : or);
/** The week a plan repeats: one thing a day, Monday 0 to Sunday 6. */
const cleanWeek = (w) => { const days = new Set(); return (Array.isArray(w) ? w : []).filter((s) => s && Number.isInteger(s.d) && s.d >= 0 && s.d < 7 && !days.has(s.d) && days.add(s.d) && ["strength", "cardio", "practice"].includes(s.type)).map((s) => named({ d: s.d, type: s.type, min: mins(s.min, 20), ...(mins(s.up) ? { up: mins(s.up) } : {}), ...(mins(s.top) ? { top: mins(s.top) } : {}), ...(exOf(s.ex).length ? { ex: exOf(s.ex) } : {}) }, s)); };
function cleanSessions(list) {
  const seen = new Set(), out = [];
  for (const s of (list || []).slice(0, MAX.sessions)) {
    if (!s || !ID.test(s.id || "") || seen.has(s.id) || !isDay(s.day) || !TYPES[s.type] || s.type === "rest" || (isRun(s.type) && !meters(s.dist))) continue;
    seen.add(s.id);
    const o = { id: s.id, day: s.day, type: s.type };
    if (isRun(s.type)) o.dist = meters(s.dist); else o.min = mins(s.min, 40);
    named(o, s);
    if (["done", "skip", "no"].includes(s.st)) o.st = s.st;
    if (FELT.includes(s.felt)) o.felt = s.felt;
    if (s.was && TYPES[s.was.type]) o.was = { type: s.was.type, ...(meters(s.was.dist) ? { dist: meters(s.was.dist) } : {}) };
    if (s.booked && isDay(s.booked)) o.booked = s.booked;
    out.push(o);
  }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}
function cleanPlan(p) {
  if (!p || !PLANS[p.kind] || !isDay(p.start) || !Array.isArray(p.sessions)) return null;
  // What the plan is: again in prev, because a plan fitted to its goal can be another kind of plan than before.
  const shape = (x) => ({ kind: PLANS[x.kind] ? x.kind : p.kind, what: line(x.what == null ? PLANS[p.kind].what : x.what, 24), dist: meters(x.dist) || PLANS[x.kind] && PLANS[x.kind].dist || 0, ...(cleanWeek(x.week).length ? { week: cleanWeek(x.week) } : {}) });
  const o = { goal: goalText(p.goal).slice(0, 120) || PLANS[p.kind].name, ...shape(p), race: isDay(p.race) ? p.race : null, start: p.start, weeks: Math.max(1, Math.min(40, p.weeks | 0)), level: Math.max(0, Math.min(3, p.level | 0)), days: Math.max(2, Math.min(6, p.days | 0)), next: Math.max(1, p.next | 0), sessions: cleanSessions(p.sessions) };
  if (p.care === true) o.care = true;
  if (p.thin === true) o.thin = true;
  if (isDay(p.bent)) o.bent = p.bent;
  if (mins(p.cap)) o.cap = mins(p.cap);
  if (Array.isArray(p.lifts) && p.lifts.length) o.lifts = p.lifts.map((x) => line(x, 40)).filter(Boolean).slice(0, 4);
  if (p.fit && p.fit.on) o.fit = { on: String(p.fit.on).slice(0, 30) };
  if (p.note && line(p.note.text, 160) && isDay(p.note.on)) o.note = { text: line(p.note.text, 160), on: p.note.on };
  if (p.prev && Array.isArray(p.prev.sessions)) { o.prev = { sessions: cleanSessions(p.prev.sessions), ...shape({ kind: p.kind, what: p.what, dist: p.dist, ...p.prev }) }; if (isDay(p.prev.bent)) o.prev.bent = p.prev.bent; if (p.prev.note && isDay(p.prev.note.on)) o.prev.note = { text: line(p.prev.note.text, 160), on: p.prev.note.on }; }
  if (p.asked && p.asked.on) o.asked = { on: p.asked.on, by: line(p.asked.by, 60) };
  return o;
}

/* ── Putting a list in order: every field checked, nothing kept that the page does not use ── */
function clean(g) {
  const problems = [], l = blank(), src = g || {};
  l.person = src.person ? line(src.person, 80) : null;
  const s = src.settings || {};
  l.settings.units = s.units === "km" ? "km" : "mi";
  if (s.tz && validTz(s.tz)) l.settings.tz = s.tz;
  if (s.times && typeof s.times === "object") { const t = {}; for (const k of TIMES) if (HM.test(s.times[k] || "")) t[k] = s.times[k]; if (Object.keys(t).length) l.settings.times = t; }
  if (src.goal && src.goal.what) {
    const goal = { what: line(src.goal.what, 40), day: src.goal.day };
    if (!isDay(goal.day)) problems.push("The goal needs a day written YYYY-MM-DD");
    problems.push(...textProblems(goal.what, "The goal"));
    l.goal = goal;
  }
  for (const e of src.exports || []) if (e && e.hash) l.exports.push({ id: line(e.id, 40), name: line(e.name, 120), kind: e.kind === "strava" ? "strava" : "apple", hash: line(e.hash, 64), file: line(e.file, 160), added: e.added, first: e.first, last: e.last, days: e.days | 0, workouts: e.workouts | 0 });
  for (const [d, v] of Object.entries(src.days || {})) {
    if (!isDay(d) || !v || typeof v !== "object") continue;
    const o = {};
    if (Number.isFinite(v.steps) && v.steps >= 0 && v.steps < 200000) o.steps = Math.round(v.steps);
    if (Number.isFinite(v.sleep) && v.sleep > 0 && v.sleep < 1440) o.sleep = Math.round(v.sleep);
    if (Number.isFinite(v.rhr) && v.rhr >= 20 && v.rhr <= 250) o.rhr = Math.round(v.rhr);
    if (Number.isFinite(v.active) && v.active >= 0 && v.active < 20000) o.active = Math.round(v.active);
    if (Number.isFinite(v.rest) && v.rest >= 0 && v.rest < 20000) o.rest = Math.round(v.rest);
    if (Object.keys(o).length) l.days[d] = o;
  }
  const ids = new Set();
  for (const w of src.workouts || []) {
    const name = `Workout ${w && w.id ? w.id : "(no id)"}`;
    if (!w || !ID.test(w.id || "") || ids.has(w.id)) { problems.push(`${name}: each workout has its own id`); continue; }
    ids.add(w.id);
    const o = { id: w.id, source: ["apple", "strava", "hand"].includes(w.source) ? w.source : "hand", kind: Object.hasOwn(KINDS, w.kind) ? w.kind : "other", day: w.day };
    if (!isDay(o.day)) { problems.push(`${name}: the day is written YYYY-MM-DD`); continue; }
    if (w.start && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(w.start)) o.start = w.start;
    if (Number.isFinite(w.dur) && w.dur > 0 && w.dur < 86400) o.dur = Math.round(w.dur);
    if (Number.isFinite(w.dist) && w.dist > 0 && w.dist < 1e6) o.dist = Math.round(w.dist);
    if (Number.isFinite(w.kcal) && w.kcal > 0 && w.kcal < 10000) o.kcal = Math.round(w.kcal);
    if (w.name) o.name = line(w.name, 80);
    if (w.also) o.also = [...new Set(w.also)].filter((x) => x === "apple" || x === "strava");
    if (Number.isInteger(w.at) && w.at > 0) o.at = w.at;
    if (Array.isArray(w.ats)) o.ats = [...new Set(w.ats)].filter((x) => /^(?:apple|strava):\d{6,11}$/.test(x)).slice(0, 4);
    if (Array.isArray(w.from)) o.from = [...new Set(w.from)].filter((x) => /^w-(apple|strava)-\d{12}$/.test(x)).slice(0, 4);
    if (Array.isArray(w.sets) && w.sets.length) o.sets = w.sets.slice(0, MAX.sets).map((x) => ({ ex: line(x.ex, 40), sets: x.sets | 0, reps: x.reps | 0, kg: +(+x.kg || 0).toFixed(3), ...(x.sec === true ? { sec: true } : {}) })).filter((x) => x.ex);
    if (Number.isFinite(w.hr) && w.hr >= 40 && w.hr <= 240) o.hr = Math.round(w.hr);
    const sp = w.splits; if (sp && Array.isArray(sp.mi) && Array.isArray(sp.km)) { const f = (x) => x.filter((v) => Number.isFinite(v) && v > 0 && v < 14400).map(Math.round).slice(0, 110); if (sp.mi.length) o.splits = { mi: f(sp.mi), km: f(sp.km) }; }
    if (w.plan && ID.test(w.plan)) o.plan = w.plan;
    if (w.by) o.by = line(w.by, 60);
    if (w.mine === true) o.mine = true;
    l.workouts.push(o);
  }
  l.workouts.sort((a, b) => String(b.start || b.day).localeCompare(String(a.start || a.day)));
  // On the example, the example's habits and the person's own (mine) are capped apart.
  const cap = { ex: 0, mine: 0 };
  for (const h of src.habits || []) {
    if (!h || !ID.test(h.id || "") || !line(h.name, 40)) continue;
    const k = h.mine === true ? "mine" : "ex"; if (++cap[k] > MAX.habits) continue;
    const o = { id: h.id, name: line(h.name, 40), done: [...new Set((h.done || []).filter(isDay))].sort() };
    if (h.mine === true) o.mine = true;
    l.habits.push(o);
  }
  for (const c of (src.checkups || []).slice(0, MAX.checkups)) {
    if (!c || !ID.test(c.id || "") || !line(c.what, 60)) continue;
    const o = { id: c.id, what: line(c.what, 60), when: isDay(c.when) ? c.when : null, by: c.by === "agent" ? "agent" : "hand" };
    if (c.with) o.with = line(c.with, 60);
    if (c.note) o.note = line(c.note, 160);
    if (c.hand) o.hand = true;
    if (c.mine === true) o.mine = true;
    if (c.asked && c.asked.on) o.asked = { on: c.asked.on, by: line(c.asked.by, 60) };
    if (c.booked && c.booked.on) o.booked = { on: c.booked.on };
    if (c.done && isDay(c.done.on)) o.done = { on: c.done.on };
    l.checkups.push(o);
  }
  for (const q of (src.questions || []).slice(0, MAX.questions)) {
    if (!q || !ID.test(q.id || "") || !line(q.text, 200)) continue;
    const o = { id: q.id, text: line(q.text, 200) };
    if (q.asked && isDay(q.asked.on)) o.asked = { on: q.asked.on };
    if (q.mine === true) o.mine = true;
    l.questions.push(o);
  }
  l.plan = cleanPlan(src.plan);
  for (const g of (src.goals || []).slice(0, MAX.goals * 2)) {
    if (!g || !ID.test(g.id || "") || !line(g.text, 60)) continue;
    const o = { id: g.id, text: line(g.text, 60), kind: ["time", "far", "lift"].includes(g.kind) ? g.kind : "own" };
    if (o.kind === "time" || o.kind === "far") { if (!(g.dist > 0)) continue; o.dist = g.dist; if (o.kind === "time") { if (!(g.sec > 0)) continue; o.sec = g.sec; } }
    if (o.kind === "lift") { if (!(g.kg > 0) || !line(g.ex, 40)) continue; Object.assign(o, { ex: line(g.ex, 40), kg: g.kg, reps: g.reps | 0 || 1 }); }
    if (isDay(g.tick)) o.tick = g.tick;
    if (g.mine === true) o.mine = true;
    l.goals.push(o);
  }
  for (const [d, c] of Object.entries(src.checks || {})) {
    if (!isDay(d) || !c) continue; const o = {};
    for (const [k, words] of Object.entries(CHECK)) if (words.includes(c[k])) o[k] = c[k];
    if (Object.keys(o).length) { if (c.mine === true) o.mine = true; l.checks[d] = o; }
  }
  if (src.note && src.note.text && isDay(src.note.week)) l.note = { text: line(src.note.text, 280), week: src.note.week, by: line(src.note.by, 60), at: src.note.at };
  l.food = Food.cleanFood(src.food);
  return { l, problems };
}

/** Checks, puts in order and works out a list; writes nothing. */
export function build(given, day = today()) {
  const { l, problems } = clean(given);
  return { l: derive(l, day), problems };
}
/** Writes the list: what the person and the exports said, and nothing worked out from it. Returns it worked out. */
function commit(l) {
  const keep = clean(l).l, day = today();
  if (isExample(keep)) keep.asOf = day;
  keep.updated = new Date().toISOString();
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(keep, null, 1) + "\n");
  if (!held()) { fs.rmSync(tmp, { force: true }); throw no(409, BUSY); }
  fs.renameSync(tmp, FILE);
  return derive(keep, day);
}

/* ── An export, added: its days and workouts laid over what is there ── */
// A workout seen in both apps (Strava sends its runs to the Health app too) is kept once: same kind, within 15 minutes.
const near = (a, b) => a.kind === b.kind && (a.at && b.at ? Math.abs(a.at - b.at) <= 15 * 60 : a.start && b.start && Math.abs(Date.parse(a.start + "Z") - Date.parse(b.start + "Z")) <= 15 * 60000);
const alike = (a, b) => a > 0 && b > 0 && Math.abs(a - b) / b < .15;
// "from" holds the ids of the other app's workouts an entry stands for. So the next export finds it again, and a second
// workout from that app, close in time, is kept as its own.
const took = (y, source) => (y.from || []).some((f) => f.startsWith(`w-${source}-`));
/** The same workout of the same app, whatever clock its file was written on: it began at the same moment. */
const same1 = (y, w) => w.at && y.kind === w.kind && ((y.source === w.source && y.at && Math.abs(y.at - w.at) <= 90 && (y.at === w.at || alike(y.dur, w.dur))) || (y.ats || []).some((x) => { const [app, at] = x.split(":"); return app === w.source && Math.abs(at - w.at) <= 90; }));
function mergeExport(cur, x, meta) {
  const l = clone(cur);
  if (l.exports.some((e) => e.hash === x.hash)) return { l, note: "already", added: { days: 0, workouts: 0 } };
  // A file that ends in the middle of a day holds only part of it: the day keeps the larger count.
  let days = 0, added = 0;
  const soon = addDays(today(), 1); // a watch or phone with a wrong clock writes days still to come
  for (const [d, v] of Object.entries(x.days)) { if (d > soon) continue; const o = l.days[d] || {}, n = Object.assign({}, o, v); for (const k of ["steps", "active", "rest"]) if (o[k] > n[k]) n[k] = o[k]; if (d === x.last && o.sleep > n.sleep) n.sleep = o.sleep; l.days[d] = n; days++; }
  for (const w of x.workouts) {
    if (w.day > soon) continue;
    const id = `w-${w.source}-${w.start.replace(/\D/g, "")}`;
    // One the person logged by hand that the file has too (the same kind, day and about the same length) stays theirs.
    const known = l.workouts.find((y) => same1(y, w)) || l.workouts.find((y) => y.id === id || (y.from || []).includes(id)), told = w.at ? [`${w.source}:${w.at}`] : [];
    const hand = known ? (known.source === "hand" ? known : null) : l.workouts.find((y) => y.source === "hand" && y.kind === w.kind && y.day === w.day && !took(y, w.source) && (w.kind === "strength" || alike(y.dist, w.dist) || alike(y.dur, w.dur)));
    if (hand) { hand.also = [...new Set((hand.also || []).concat(w.source))]; if (!known) hand.from = [...new Set((hand.from || []).concat(id))]; hand.ats = [...new Set((hand.ats || []).concat(told))]; for (const k of ["dur", "dist", "kcal", "hr", "splits"]) if (hand[k] == null && w[k] != null) hand[k] = w[k]; continue; }
    const same = known || l.workouts.find((y) => y.source !== "hand" && y.source !== w.source && !took(y, w.source) && near(y, w));
    if (same) {
      // The same workout read again. Its day stays as it was: another time zone in the file does not move it.
      if (same.source === w.source) Object.assign(same, { at: same.at || w.at, dur: w.dur, dist: w.dist || same.dist, name: w.name || same.name, kcal: w.kcal || same.kcal, hr: w.hr || same.hr, splits: w.splits || same.splits });
      else { same.also = [...new Set((same.also || []).concat(w.source))]; if (!known) same.from = [...new Set((same.from || []).concat(id))]; same.ats = [...new Set((same.ats || []).concat(told))]; if (!same.dist && w.dist) same.dist = w.dist; if (!same.name && w.name) same.name = w.name; for (const k of ["kcal", "hr", "splits"]) if (!same[k] && w[k]) same[k] = w[k]; }
      continue;
    }
    l.workouts.push({ id, source: w.source, kind: w.kind, day: w.day, start: w.start, at: w.at, dur: w.dur, dist: w.dist, name: w.name, kcal: w.kcal, hr: w.hr, splits: w.splits });
    added++;
  }
  l.exports.push(Object.assign({ id: newId("x"), kind: x.kind, hash: x.hash, first: x.first, last: x.last, days, workouts: x.workouts.length }, meta));
  return { l, added: { days, workouts: added } };
}
/** Reads an export file and adds it to the list. The file is kept in the cabinet's exports folder. */
export async function addExport(file, name, opts = {}) {
  // The person's own export never joins the example: the example's items go first, theirs stay (see own).
  if (opts.tz) zone(opts.tz); const tz = (opts.tz && validTz(opts.tz) ? opts.tz : current().settings.tz) || undefined;
  const x = await readExport(file, { tz });
  // Read again after parsing: another import or a habit tick may have finished in the meantime.
  return locked(() => {
  const was = current(), real = isExample(was) && !/\[DEMO\]/.test(name), cur = real ? ownOf(was) : was; if (tz) cur.settings.tz = tz;
  if (real && was.exports.some((e) => e.hash === x.hash)) return { latest: derive(clean(was).l), note: "already", kind: x.kind };
  const when = new Date().toISOString();
  let keepName = `${today()} ${line(name, 100).replace(/[\/\\:*?"<>|\x00-\x1f]/g, "-") || path.basename(file)}`;
  if (cur.exports.some(e => e.file === keepName && e.hash !== x.hash)) {
    keepName = today() + " " + x.hash.slice(0, 10) + " " + path.basename(keepName).slice(11);
  }
  const m = mergeExport(cur, x, { name: line(name, 120), file: keepName, added: when, by: line(opts.by || "", 60) || undefined });
  if (m.note === "already") return { latest: derive(clean(cur).l), note: "already", kind: x.kind };
  const b = build(m.l);
  if (b.problems.length) throw Object.assign(new Error("The export could not be added: " + b.problems.join("; ")), { status: 409 });
  fs.mkdirSync(EXPORTS, { recursive: true });
  const dest = path.join(EXPORTS, keepName);
  if (path.resolve(file) !== path.resolve(dest)) { if (opts.move) fs.renameSync(file, dest); else fs.copyFileSync(file, dest); }
  return { latest: commit(b.l), kind: x.kind, added: m.added, first: x.first, last: x.last };
  });
}

/** A workout logged for a session of the old plan is not one of the new plan's, whose ids start again at s-1. */
const unlink = (l) => { for (const w of l.workouts) delete w.plan; return l; };

/** The week without the example: every example item goes (its exports, days, workouts, habits, checkups, questions,
    goal and note); what the person added by hand on it (mine) stays. Their own week is returned as it is. */
function ownOf(l, person) {
  if (!isExample(l)) return l;
  const out = blank();
  out.person = line(String(person || "").replace(/\[DEMO\]/g, ""), 80) || null;
  out.settings.units = l.settings && l.settings.units === "km" ? "km" : "mi"; if (l.settings && l.settings.tz) out.settings.tz = l.settings.tz;
  // Once the week is the person's own, every item in it is theirs: the mark is no longer needed.
  const keep = (list) => (list || []).filter(isMine).map((x) => { const o = clone(x); delete o.mine; return o; });
  out.workouts = keep((l.workouts || []).filter((w) => w.source === "hand"));
  out.habits = keep(l.habits); out.checkups = keep(l.checkups); out.questions = keep(l.questions);
  out.goals = keep(l.goals); if (l.settings && l.settings.times) out.settings.times = l.settings.times;
  for (const [d, c] of Object.entries(l.checks || {})) if (c.mine) { const { mine, ...x } = c; out.checks[d] = x; }
  out.food = Food.ownFood(l.food);
  return unlink(out);
}

/* ── What the person does by hand. Each returns { latest, message, note? } or throws { status, message } ── */
const find = (list, id, what) => { const x = list.find((y) => y.id === id); if (!x) throw no(404, `That ${what} is not here any more. Reload and try again.`); return x; };
function parseDur(v) {
  if (Number.isFinite(v)) return Math.round(v);
  const m = /^(?:(\d+):)?(\d{1,3}):(\d\d)$/.exec(String(v || "").trim()) || /^(\d{1,3})$/.exec(String(v || "").trim());
  if (!m) return NaN;
  return m.length === 2 ? +m[1] * 60 : (+(m[1] || 0)) * 3600 + +m[2] * 60 + +m[3];
}
export const apply = (route, b, by) => locked(() => change(route, b, by));
function change(route, b, by) {
  let l = current(); const who = line(by || "you", 60), day = today(); if (ASKED) l.settings.tz = ASKED;
  // On the example, what a real person adds is theirs (mine): it stays when the example goes.
  const theirs = isExample(l) && !/\[DEMO\]/.test(who), pool = (list) => (theirs ? list.filter(isMine) : list);
  let message, note, item, drop;
  if (route === "start") { l = ownOf(l); message = "Started your own week"; }
  else if (route === "settings") {
    if ("units" in b) { if (b.units !== "mi" && b.units !== "km") throw no(400, "Distances are in miles or kilometers."); l.settings.units = b.units; }
    if ("times" in b) {
      const t = {}; for (const k of TIMES) { if (!HM.test((b.times || {})[k] || "")) throw no(400, "Give each part of the day a time."); t[k] = b.times[k]; }
      if (t.breakfast >= t.lunch || t.lunch >= t.dinner || (t.bed <= t.dinner && t.bed >= "05:00")) throw no(400, "Breakfast comes first, then lunch, dinner and bed.");
      l.settings.times = t;
    }
    message = `${who} changed the settings`;
  } else if (TRAIN.includes(route)) { const r = train(route, b, l, who, day, theirs); l = r.l || l; message = r.message; note = r.note; item = r.item; } else if (route === "workout-add") {
    const kind = String(b.kind || "");
    if (!Object.hasOwn(KINDS, kind)) throw no(400, "Pick what kind of workout it was.");
    if (!isDay(b.day)) throw no(400, "Pick the day of the workout.");
    if (b.day > day) throw no(400, "That day is still to come. Log a workout once it is done.");
    if (b.day < addDays(day, -365)) throw no(400, "That day is more than a year ago.");
    const w = { id: newId("w-hand"), source: "hand", kind, day: b.day, start: b.day + "T" + (/^\d\d:\d\d$/.test(b.time || "") ? b.time : "12:00"), by: who };
    if (b.dur != null && b.dur !== "") { const d = parseDur(b.dur); if (!(d > 0 && d < 86400)) throw no(400, "Write the time as minutes, or as h:mm:ss."); w.dur = d; }
    if (b.dist != null && b.dist !== "") {
      const v = Number(String(b.dist).replace(",", ".")), unit = b.unit === "km" ? 1000 : MI;
      if (!(v > 0 && v < 1000)) throw no(400, "The distance is a number above zero.");
      w.dist = Math.round(v * unit);
      if (w.dist > (kind === "ride" ? 1e6 - 1 : 4e5)) throw no(400, "That is a very long way for one workout. Check the distance.");
      // Nobody is this fast. Most often an hour and five minutes was written as 1:05.
      const m = /^(\d{1,2}):(\d\d)$/.exec(String(b.dur || "").trim());
      if (w.dur && w.dur / w.dist < ({ run: .13, walk: .2, hike: .2, ride: .035, swim: .4 }[kind] || .02)) throw no(400, m ? `${b.dur} is read as ${+m[1]} minute${+m[1] === 1 ? "" : "s"} and ${+m[2]} seconds. For hours, write it as ${m[1]}:${m[2]}:00.` : "That is faster than anyone goes. Check the time and the distance.");
    }
    if (kind === "strength") {
      const sets = Array.isArray(b.sets) ? b.sets : [];
      if (!sets.length) throw no(400, "A strength workout needs at least one exercise.");
      if (sets.length > MAX.sets) throw no(400, `At most ${MAX.sets} exercises in one workout.`);
      w.sets = sets.map((x) => {
        const ex = line(x.ex, 40), n = Number(x.sets), r = Number(x.reps), wt = x.weight === "" || x.weight == null ? 0 : Number(String(x.weight).replace(",", "."));
        if (!ex) throw no(400, "Each exercise needs a name.");
        if (!(Number.isInteger(n) && n >= 1 && n <= 20)) throw no(400, "Sets are a whole number from 1 to 20.");
        if (!(Number.isInteger(r) && r >= 1 && r <= 200)) throw no(400, "Reps are a whole number from 1 to 200.");
        if (!(wt >= 0 && wt < 1000)) throw no(400, "The weight is a number, zero for none.");
        return { ex, sets: n, reps: r, ...(x.sec === true ? { sec: true } : {}), kg: +(wt * (b.unit === "km" ? 1 : LB)).toFixed(3) };
      });
    } else if (!w.dur && !w.dist) throw no(400, "Add the time or the distance.");
    if (theirs) w.mine = true;
    if (b.session && l.plan) { const s = find(l.plan.sessions, b.session, "session"); if ((s.type === "strength") !== (kind === "strength")) throw no(400, "That session is a different kind of workout."); w.plan = s.id; if (s.name) w.name = s.name; delete s.st; }
    l.workouts.push(w); item = w; message = `${who} logged a workout`;
  } else if (route === "workout-remove") {
    const w = find(l.workouts, b.id, "workout");
    if (w.source !== "hand") throw no(409, "Only a workout you logged here can be removed. One from an export stays as the export says.");
    l.workouts = l.workouts.filter((x) => x !== w); message = `${who} removed a workout`;
  } else if (route === "habit-add") {
    const name = line(b.name, 60);
    if (!name) throw no(400, "Name the habit first.");
    if (name.length > 40) throw no(400, "A habit name is at most 40 characters.");
    if (pool(l.habits).some((h) => h.name.toLowerCase() === name.toLowerCase())) return { latest: derive(clean(l).l, day), note: "already" };
    if (pool(l.habits).length >= MAX.habits) throw no(409, `Keep it to ${MAX.habits} habits. Remove one first.`);
    item = { id: newId("h"), name, done: [] }; if (theirs) item.mine = true; l.habits.push(item); message = `${who} added a habit`;
  } else if (route === "habit-remove") {
    const h = find(l.habits, b.id, "habit"); l.habits = l.habits.filter((x) => x !== h); message = `${who} removed a habit`;
  } else if (route === "habit-tick") {
    const h = find(l.habits, b.id, "habit");
    if (typeof b.on !== "boolean") throw no(400, "A tick is on or off.");
    if (!isDay(b.day) || b.day > day || b.day < addDays(day, -6)) throw no(400, "Tick a day in the last week, not one still to come.");
    h.done = b.on ? [...new Set(h.done.concat(b.day))] : h.done.filter((d) => d !== b.day);
    h.done = h.done.filter((d) => d >= addDays(day, -90)); message = `${who} ${b.on ? "ticked" : "unticked"} a habit`;
  } else if (route === "checkup-add") {
    const what = line(b.what, 80);
    if (!what) throw no(400, "Say what the visit is.");
    if (what.length > 60) throw no(400, "Keep the visit to 60 characters.");
    if (b.when && !isDay(b.when)) throw no(400, "Pick the day of the visit.");
    if (pool(l.checkups).length >= MAX.checkups) throw no(409, "That is a lot of visits. Remove an old one first.");
    item = { id: newId("c"), what, when: b.when || null, by: "hand" }; if (theirs) item.mine = true;
    if (b.with) item.with = line(b.with, 60);
    l.checkups.push(item); message = `${who} added a checkup`;
  } else if (route === "checkup-edit") {
    const c = find(l.checkups, b.id, "visit");
    if (c.asked) throw no(409, "It is in the chat, waiting for your OK. Take it back first.");
    if ("when" in b) { if (b.when && !isDay(b.when)) throw no(400, "Pick the day of the visit."); c.when = b.when || null; if (c.booked) delete c.booked; }
    if ("what" in b) { const w = line(b.what, 80); if (!w || w.length > 60) throw no(400, "Say what the visit is, in 60 characters or fewer."); c.what = w; }
    if ("with" in b) c.with = line(b.with, 60) || undefined;
    c.hand = true; message = `${who} changed a checkup`;
  } else if (route === "checkup-done") {
    const c = find(l.checkups, b.id, "visit");
    if (b.undo) delete c.done; else { if (c.asked) throw no(409, "It is in the chat, waiting for your OK. Take it back first."); c.done = { on: day }; }
    c.hand = true; message = `${who} ${b.undo ? "put a checkup back" : "marked a checkup done"}`;
  } else if (route === "checkup-remove") {
    const c = find(l.checkups, b.id, "visit");
    if (c.asked) throw no(409, "It is in the chat, waiting for your OK. Take it back first.");
    l.checkups = l.checkups.filter((x) => x !== c); message = `${who} removed a checkup`;
  } else if (route === "checkup-asked") {
    const c = find(l.checkups, b.id, "visit");
    if (b.cancel) { if (!c.asked) throw no(409, "That visit is not waiting in the chat."); delete c.asked; message = `${who} took a calendar ask back`; }
    else {
      if (c.done) throw no(409, "That visit is done.");
      if (!c.when) throw no(409, "Give the visit a day first.");
      if (c.when < day) throw no(409, "That day has passed. Change the date first.");
      if (c.booked) throw no(409, "It is on your calendar already.");
      c.asked = { on: new Date().toISOString(), by: who }; message = `${who} asked for a checkup on the calendar`;
    }
  } else if (route === "question-add") {
    const t = line(b.text, 300);
    if (!t) throw no(400, "Write the question first.");
    if (t.length > 200) throw no(400, "Keep a question to 200 characters.");
    if (pool(l.questions).length >= MAX.questions) throw no(409, "That is a long list. Remove an old question first.");
    item = { id: newId("q"), text: t }; if (theirs) item.mine = true; l.questions.push(item); message = `${who} added a question for the doctor`;
  } else if (route === "question-done") {
    const q = find(l.questions, b.id, "question");
    if (b.undo) delete q.asked; else q.asked = { on: day };
    message = `${who} ${b.undo ? "unticked" : "ticked"} a question`;
  } else if (route === "question-remove") {
    const q = find(l.questions, b.id, "question"); l.questions = l.questions.filter((x) => x !== q); message = `${who} removed a question`;
  } else if (Food.FOOD_ROUTES.includes(route)) {
    const r = Food.applyFood(route, b, l, who, day, theirs); message = r.message; note = r.note; item = r.item; drop = r.drop;
  } else throw no(404, "Not found");
  const built = build(l, day);
  if (built.problems.length) throw no(409, "That could not be saved: " + built.problems.join("; "));
  const latest = commit(built.l);
  if (drop) Food.dropPhotos(drop, latest.food);
  return { latest, message, note, id: item && item.id };
}

/* ── The plan, the goals and the check-in, by hand ── */
/** The week the Training Partner wrote for a goal, checked: { week, note, problems }. It starts where the person is and
    grows by the same slow rules as every plan, so only how it starts is theirs to say. */
const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"], STARTS = [30, 40, 60, 75], TOPS = [60, 90, 150, 240];
function fitted(j, p) {
  const problems = [], days = new Set(), note = line(j.note, 400), cap = Math.min(p.cap || 300, STARTS[p.level]), words = (v, where, max) => { const t = line(v, 400); if (!t || t.length > max) problems.push(`${where} is 1 to ${max} characters`); problems.push(...textProblems(t, where)); return t; };
  if (!j.week.length || j.week.length > p.days) problems.push(`They train ${p.days} days a week: give 1 to ${p.days} sessions`);
  const week = j.week.slice(0, 7).map((s, i) => {
    const at = `Session ${i + 1}`, d = WEEKDAYS.indexOf(String((s && s.day) || "").toLowerCase()), min = Math.round(+(s && s.minutes)); if (!s) return {};
    if (d < 0 || days.has(d)) problems.push(`${at}: "day" is a weekday, Monday to Sunday, each once`); days.add(d);
    if (!Object.hasOwn(KINDS, s.counts)) problems.push(`${at}: "counts" is the workout that ticks it: ${Object.keys(KINDS).join(", ")}`);
    if (!(min >= 5 && min <= cap)) problems.push(`${at}: "minutes" in the first week, 5 to ${cap} for someone ${ACTIVE[p.level].toLowerCase()}. It grows from there`);
    if (!["no", "a little", "long"].includes(s.grows || "a little")) problems.push(`${at}: "grows" is no, a little, or long for the one longer session of the week`);
    const ex = s.counts === "strength" ? exOf(s.exercises) : []; if (s.counts === "strength" && !ex.length) problems.push(`${at}: strength needs "exercises", 1 to 5 names they log set by set`); for (const x of ex) problems.push(...textProblems(x, `${at}: "exercises"`));
    return { d, ...(ex.length ? { ex } : {}), type: s.counts === "strength" ? "strength" : "practice", act: s.counts, name: words(s.name, `${at}: "name"`, NAME), how: words(s.how, `${at}: "how"`, HOW), min, ...(s.grows === "no" ? {} : s.grows === "long" ? { top: Math.max(min, TOPS[p.level]) } : { up: 20 }) };
  });
  if (week.filter((s) => s.top).length > 1) problems.push('Only one session a week has "grows": "long"');
  words(note, "The note", 160);
  return { week, note, problems: [...new Set(problems)] };
}
/** A new plan from the goal in their words, on their own page. What the goal also asks for comes with it: a small thing to
    tick each day, and a time, a distance or a lift that ticks itself. fit waits for the Training Partner when the words
    say more than the rules could read. */
function newPlan(own, { goal, race, level, days, care }, day) {
  const g = readGoal(goal, day); if (g.problem) throw no(400, g.problem);
  if (care === true) g.care = true;
  // A day in the words that no plan can be made for is said, never quietly changed to another one.
  if (g.offDay && g.dist && !race && !g.care) throw no(400, "The day in your goal is not between 2 and 30 weeks away. Pick a day below, or take it out of your goal for a plan that ends on the distance.");
  const longest = Math.max(0, ...own.workouts.filter((w) => w.kind === "run" && w.dist && w.day >= addDays(day, -28)).map((w) => w.dist));
  const r = makePlan({ ...g, race: race || g.day, level: +level, days: +days, longest }, own.settings.units, day); if (r.problem) throw no(400, r.problem);
  unlink(own).plan = r.plan; own.goal = r.plan.what && r.plan.race ? { what: r.plan.what, day: r.plan.race } : null;
  // Where weight can take up a lot of someone's thoughts, the page starts without calorie numbers. They can show them.
  if (g.thin) own.food.quiet = true;
  if (!g.sure && !g.care) r.plan.fit = { on: new Date().toISOString() };
  const has = (list, k, v) => list.some((x) => x[k].toLowerCase() === v.toLowerCase()); let habit = "";
  if (g.habit && !has(own.habits, "name", g.habit) && own.habits.length < MAX.habits) { own.habits.push({ id: newId("h"), name: g.habit, done: [] }); habit = g.habit; }
  const t = g.goal.length <= 60 ? parseGoal(g.goal, own.settings.units) : { kind: "own" };
  if (t.kind !== "own" && !has(own.goals, "text", g.goal) && own.goals.length < MAX.goals) own.goals.push({ id: newId("g"), text: g.goal, ...t });
  return habit;
}
export const TRAIN = ["plan-new", "plan-fit", "plan-undo", "plan-life", "plan-end", "plan-asked", "session", "goal-add", "goal-remove", "goal-tick", "check"];
function train(route, b, l, who, day, theirs) {
  let note;
  if (route === "plan-new") {
    // The person's own plan is the start of their own page: the example goes, what they added on it stays.
    const own = ownOf(l), said = newPlan(own, b, day);
    return { l: own, note: said, message: `${who} started a training plan` };
  }
  if (route === "plan-fit") { const p = l.plan; if (!p) throw no(409, "There is no plan yet."); if (b.cancel) delete p.fit; else p.fit = { on: new Date().toISOString() }; return { message: `${who} ${b.cancel ? "kept the plan as it is" : "asked for a plan that fits the goal"}` }; }
  if (route === "goal-add") {
    const text = line(b.text, 80);
    if (!text) throw no(400, "Write the goal first.");
    if (text.length > 60) throw no(400, "Keep a goal to 60 characters.");
    if (l.goals.filter((g) => !theirs || g.mine).length >= MAX.goals) throw no(409, `Keep it to ${MAX.goals} goals. Remove one first.`);
    const g = { id: newId("g"), text, ...parseGoal(text, l.settings.units) }; if (theirs) g.mine = true;
    l.goals.push(g); return { item: g, note: g.kind, message: `${who} added a goal` };
  }
  if (route === "goal-remove") { const g = find(l.goals, b.id, "goal"); l.goals = l.goals.filter((x) => x !== g); return { message: `${who} removed a goal` }; }
  if (route === "goal-tick") { const g = find(l.goals, b.id, "goal"); if (b.on) g.tick = day; else delete g.tick; return { message: `${who} ${b.on ? "ticked" : "unticked"} a goal` }; }
  if (route === "check") {
    if (!CHECK[b.key] || (b.value !== null && !CHECK[b.key].includes(b.value))) throw no(400, "Pick one of the three.");
    const c = l.checks[day] || (l.checks[day] = {}); if (b.value === null) delete c[b.key]; else c[b.key] = b.value;
    if (theirs) c.mine = true; return { message: `${who} checked in` };
  }
  const p = l.plan; if (!p) throw no(409, "There is no plan yet.");
  if (route === "plan-end") { unlink(l).plan = null; l.goal = null; return { message: `${who} ended the plan` }; }
  if (route === "plan-asked") { if (b.cancel) delete p.asked; else p.asked = { on: new Date().toISOString(), by: who }; return { message: `${who} ${b.cancel ? "took back" : "asked for"} the plan on the calendar` }; }
  if (route === "plan-undo") { if (!p.prev) throw no(409, "There is nothing to take back."); const { note: n0, ...was } = p.prev; const now = p.sessions, since = p.note ? p.note.on : day; delete p.week; delete p.note; delete p.prev; delete p.bent; Object.assign(p, was, n0 ? { note: n0 } : {}); delete p.fit;
    // What they did since then stays done: on the same day, for the same kind of session.
    const sort = (s) => (isRun(s.type) ? "run" : s.type), moved = new Map();
    for (const c of now) { const s = p.sessions.find((x) => x.day === c.day && sort(x) === sort(c)); if (!s) continue; moved.set(c.id, s.id); if (c.st === "done" || (c.st && c.day >= since)) s.st = c.st; if (c.felt) s.felt = c.felt; }
    const ids = new Set(p.sessions.map((s) => s.id));
    for (const w of l.workouts) if (w.plan) { if (moved.has(w.plan)) w.plan = moved.get(w.plan); else if (!ids.has(w.plan)) delete w.plan; } return { message: `${who} put the plan back` }; }
  if (route === "plan-life") { if (!Object.hasOwn(LIFE, b.why)) throw no(400, "Say what happened.");
    // Two presses, or two screens, of the same answer on one day change the plan once.
    if (p.prev && p.note && p.note.on === day && p.note.text === LIFE[b.why]) return {};
    l.plan = bendPlan(derive(clean(l).l, day).plan, b.why, l.settings.units, day); return { message: `${who} changed the plan after missed days` }; }
  // One session: done, skip, put back, how it felt, an easy one instead, another day.
  const s = find(p.sessions, b.id, "session"), act = b.act;
  if (["done", "skip", "felt"].includes(act) && s.day > day) throw no(409, "That day is still to come.");
  if (act === "done") s.st = "done";
  else if (act === "skip") { s.st = "skip"; delete s.felt; }
  else if (act === "undo") {
    // A run the file has stays in the file; undoing it only takes the tick off the plan.
    const w = derive(clean(l).l, day).plan.sessions.find((x) => x.id === s.id); delete s.felt;
    if (w.st === "skip" || w.st === "no" || !w.workout) delete s.st; else s.st = "no";
    if (s.was && !s.st) { s.type = s.was.type; if (s.was.dist) s.dist = s.was.dist; delete s.was; }
    l.workouts = l.workouts.map((x) => { if (x.plan !== s.id) return x; const { plan, ...y } = x; return y; });
  } else if (act === "felt") { if (!FELT.includes(b.felt)) throw no(400, "Easy, right or hard."); if (s.felt === b.felt) delete s.felt; else s.felt = b.felt; }
  else if (act === "soften") { if (!isRun(s.type) || s.type === "race" || s.type === "easy") throw no(409, "That one is easy already."); const U = l.settings.units === "km" ? 1000 : MI; s.was = { type: s.type, dist: s.dist }; s.type = "easy"; s.dist = Math.round(Math.min(s.dist, (l.settings.units === "km" ? 3 : 2) * U)); }
  else if (act === "move") {
    if (!isDay(b.day) || b.day < day || Math.abs(between(b.day, s.day)) > 7) throw no(400, "Pick a day from today, in the same week.");
    if (s.type === "race") throw no(409, "Race day stays where it is.");
    const other = p.sessions.find((x) => x !== s && x.day === b.day);
    if (other && (other.type === "race" || other.st || derive(clean(l).l, day).plan.sessions.find((x) => x.id === other.id).state === "done")) throw no(409, "That day is taken. Pick another one.");
    if (other && s.day < day) throw no(409, "That day has a session already. Pick a free day, or skip this one.");
    if (other) other.day = s.day; s.day = b.day; p.sessions.sort((x, y) => x.day.localeCompare(y.day));
    if (s.booked || (other && other.booked)) note = "booked";
  } else throw no(400, "Pick what to do with it.");
  return { message: `${who} changed a session`, note, item: s };
}

/* ── The Training Partner's write: checkups, the goal and the name. Everything else is the person's ── */
const THEIRS = { habits: "habits and their ticks", questions: "the questions for the doctor", workouts: "workouts (exports come in through read; the person logs the rest)", days: "steps, sleep and energy (they come from the exports)", exports: "the exports list", note: "the note (it goes through note)", settings: "the settings", plan: "the training plan (it goes through training-new, training-fit and training-change)", goals: "the goals (goal-add)", checks: "how they said they felt", updated: "the save time", food: "food (estimates go through estimate, the meal plan through plan)" };
function merge(cur, inc) {
  const out = clone(cur), kept = [], refused = [];
  for (const k of Object.keys(inc || {})) if (THEIRS[k]) kept.push(`${THEIRS[k]}: left as they are`);
  else if (!["checkups", "goal", "person"].includes(k) && !/^(records|week|month|facts|asOf|generatedAt|v|ok|today|theirs|note|example|first)$/.test(k)) refused.push(`"${k}" is not something the helper keeps`);
  if (inc.person != null) { if (isExample(cur)) refused.push("person: this is the made-up example. Run own first, with their name"); else out.person = line(String(inc.person).replace(/\[DEMO\]/gi, ""), 80) || out.person; }
  if (inc.checkups != null && !Array.isArray(inc.checkups)) { refused.push("checkups is a list: [{ \"what\", \"when\", \"with\" }]"); inc = { ...inc, checkups: [] }; }
  if (inc.goal !== undefined) {
    if (inc.goal === null) out.goal = null;
    else if (!inc.goal.what || !isDay(inc.goal.day)) refused.push('The goal is { "what": "10K", "day": "YYYY-MM-DD" }');
    else { refused.push(...textProblems(inc.goal.what, "The goal")); out.goal = { what: line(inc.goal.what, 40), day: inc.goal.day }; }
  }
  for (const g of inc.checkups || []) {
    if (!g || typeof g !== "object") { refused.push("a checkup that is not an object"); continue; }
    const words = [g.what, g.with, g.note].filter(Boolean).join(" ");
    const bad = textProblems(words, `Checkup ${g.id || g.what || ""}`.trim());
    if (bad.length) { refused.push(...bad); continue; }
    if (g.when && !isDay(g.when)) { refused.push(`Checkup ${g.id || g.what}: "when" is a day written YYYY-MM-DD`); continue; }
    const e = g.id && out.checkups.find((c) => c.id === g.id);
    if (!e) {
      if (!line(g.what, 60)) { refused.push("a checkup needs what it is"); continue; }
      const id = g.id && ID.test(g.id) ? g.id : "c-" + (slug(g.what) || "visit") + "-" + crypto.randomBytes(2).toString("hex");
      if (out.checkups.length >= MAX.checkups) { refused.push(`They have ${MAX.checkups} checkups already. Ask which old one can go first`); continue; }
      if (out.checkups.some((c) => c.id === id)) { refused.push(`Checkup ${id}: that id is taken`); continue; }
      out.checkups.push({ id, what: line(g.what, 60), when: g.when || null, with: g.with ? line(g.with, 60) : undefined, note: g.note ? line(g.note, 160) : undefined, by: "agent" });
      continue;
    }
    if (e.by === "hand" || e.hand) { const diff = ["what", "when", "with", "note"].filter((k) => g[k] !== undefined && g[k] !== e[k]); if (diff.length) kept.push(`${e.id}: the person's own words and date are kept (${diff.join(", ")})`); continue; }
    if (g.what !== undefined && !line(g.what, 60)) { refused.push(`${e.id}: a checkup needs what it is`); continue; }
    if (e.asked || e.booked || e.done) { if (g.when !== undefined && g.when !== e.when) kept.push(`${e.id}: ${e.done ? "done" : e.booked ? "on the calendar" : "waiting for an OK"}, its date is kept`); for (const k of ["what", "with", "note"]) if (g[k] !== undefined) e[k] = line(g[k], k === "note" ? 160 : 60) || undefined; continue; }
    for (const k of ["what", "with", "note"]) if (g[k] !== undefined) e[k] = line(g[k], k === "note" ? 160 : 60) || undefined;
    if (g.when !== undefined) e.when = g.when || null;
  }
  return { given: out, kept, refused };
}

/* ── The CLI: every command prints JSON ── */
const readArg = (v) => (v && v.startsWith("@") ? fs.readFileSync(path.resolve(v.slice(1)), "utf8") : v);
const out = (o) => console.log(JSON.stringify(o, null, 1));
const fail = (msg, more) => { out(Object.assign({ ok: false, error: msg }, more || {})); process.exitCode = 1; };
const USAGE = 'Commands: show, own ["Name"], facts, read <file>, note "<words>" | note @note.txt, check-text "<words>", save @plan.json, goal "<what>" YYYY-MM-DD | goal --clear, booked <checkup-id>, food, training, training-new, training-fit @fit.json | training-fit --keep, training-change @changes.json, training-booked <session ids>, goal-add "<goal>", estimate <id> @foods.json | estimate <id> --unclear "<question>", plan @meals.json';
//   show                        the week, records, habits with this week's ticks, checkups, questions; what is the person's
//   own ["Name"]                the first real run, while show says "example": true: every example item goes, the person's own stay
//   facts                       the numbers a note may use, as written
//   read <file>                 add an Apple Health export (export.zip or export.xml) or a Strava activities.csv
//   note "<words>"              the week in plain words, one or two sentences, checked against the facts
//   check-text "<words>"        would this pass the no-medical-advice rule? Writes nothing
//   save @plan.json             { checkups: [{ id?, what, when, with, note }], goal, person }: add or update checkups
//   goal "<what>" YYYY-MM-DD    a race or goal day; goal --clear takes it off
//   booked <id>                 after the person OK'd it in the chat and the event is on their calendar
//   training                    the training plan: every session with its id, what was done, the goals, today's check-in
//   training-new "<goal in their words>" <day it is for, or none> <active 0-3> <days a week 2-6>
//                               a new plan, when they asked for one and there is none (add --replace after their OK, and --care
//                               when they have heart trouble, chest pain, dizziness, a pregnancy, recent surgery or a joint that hurts)
//   training-fit @fit.json      the week a waiting plan repeats, written for their goal: { "note", "week": [{ "day", "name",
//                               "how", "counts", "exercises", "minutes", "grows" }] }; --keep when the plan fits as it is
//   training-change @changes.json   sessions still to come: [{ "id", "day", "type", "name", "how", "distance" or "minutes" }], after
//                               their OK in the chat
//   training-booked <ids>       after they OK'd the sessions in the chat and the events are on their calendar
//   goal-add "5K under 28:00"   a goal; a time, a distance or a lift ticks itself when a workout beats it
//   food                        the last week of food and energy, descriptions waiting for an estimate (words, a photo's
//                               file, a link, a barcode), the number, the tastes, the plan
//   estimate <id> @foods.json   a waiting description, estimated: [{ name, portion, kcal (rounded to 10), p, c, f, fb, source }]
//                               source: label, product, recipe or estimate; needed on a photo, a link or a barcode
//   estimate <id> --unclear "<question>"   it could not be estimated: one short question the page shows the person
//   plan @meals.json            the week's meals and shopping list: { week, headline, meals: [...], shop: [...] }
const READS = ["show", "facts", "food", "check-text", "check", "training"];
export async function cli(argv) {
  // An export is read before the lock is taken (it can take a minute); every other write holds it from the start.
  try { let run; if (READS.includes(argv[0]) || argv[0] === "read" || !argv[0]) run = command(argv); else locked(() => { run = command(argv); }); await run; } catch (e) { fail(e.status || e.refusal ? e.message : e.code === "ENOENT" ? `There is no file at ${e.path}. Nothing was changed.` : e.code === "EISDIR" ? "That is a folder, not a file. Nothing was changed." : "That did not work, and nothing was changed: " + e.message); }
}
async function command(argv) {
  const [cmd, ...rest] = argv;
  const cur = derive(clean(current()).l);
  if (cmd === "show") {
    return out({ ok: true, today: cur.asOf, example: isExample(cur), person: cur.person, goal: cur.goal, training: cur.plan && { week: cur.plan.now.week + 1, of: cur.plan.weeks, race: cur.plan.race }, units: cur.settings.units, week: cur.week, records: cur.records,
      workouts: cur.workouts.filter((w) => cur.week && w.day >= addDays(cur.week.to, -27)).map((w) => ({ id: w.id, day: w.day, kind: w.kind, title: w.title, source: w.source, dur: w.dur && fmt.dur(w.dur), pr: w.pr })),
      habits: cur.habits.map((h) => ({ id: h.id, name: h.name, lastSevenDays: h.count })),
      checkups: cur.checkups.map((c) => ({ id: c.id, what: c.what, when: c.when, in: c.in, with: c.with, by: c.by, hand: c.hand, asked: !!c.asked, booked: !!c.booked, done: c.done && c.done.on })),
      questions: cur.questions.map((q) => ({ text: q.text, asked: !!q.asked })), exports: cur.exports.map((e) => ({ name: e.name, kind: e.kind, added: e.added, first: e.first, last: e.last })),
      note: cur.note, ...(isExample(cur) ? { first: "This week is the made-up example. Run own first: it drops every example item and keeps what the person added. Then add only what came from their own exports or their Drive folder." } : {}),
      theirs: "Habit ticks, the questions for the doctor, workouts logged by hand and checkups the person added or changed are the person's. The helper keeps them." });
  }
  // The first real run: the example goes, so the page never mixes it with the person's own week.
  if (cmd === "own") {
    const was = current();
    if (!isExample(was)) return out({ ok: true, saved: false, note: "The week is already the person's own. Nothing was dropped." });
    const next = ownOf(was, rest.join(" ")), kept = next.workouts.length + next.goals.length + next.habits.length + next.checkups.length + next.questions.length;
    commit(next);
    return out({ ok: true, saved: true, example: false, kept, note: "Every example item is gone" + (kept ? "; what the person added by hand stays" : "") + ". Add only what came from their own exports or their Drive folder." });
  }
  if (cmd === "facts") return out({ ok: true, week: cur.week && { from: cur.week.from, to: cur.week.to }, facts: cur.facts, recordsThisWeek: cur.week ? cur.week.records : [] });
  if (cmd === "check-text") { const p = Food.foodWordProblems(line(rest.join(" "), 1000), "The words"); return p.length ? fail("This would be refused.", { problems: p }) : out({ ok: true }); }
  if (cmd === "food") return out(Object.assign({ ok: true, example: isExample(cur) }, Food.foodShow(cur), isExample(cur) ? { first: "This food is the made-up example. Estimate only what is waiting. Before a plan, run own: it drops every example item and keeps what the person added." } : {}));
  if (cmd === "estimate") {
    const id = rest[0], now = current();
    if (!id) return fail("Name the waiting description: estimate <id> @foods.json. Run food to see the ids.");
    let r;
    if (rest[1] === "--unclear") r = Food.unclear(now, id, rest.slice(2).join(" "));
    else { let items; try { items = JSON.parse(readArg(rest[1] || "")); } catch { return fail('Give the foods as JSON: estimate <id> @foods.json, shaped [{ "name", "portion", "kcal", "p", "c", "f", "source" }]'); } r = Food.estimate(now, id, items); }
    if (r.problems.length) return fail("Nothing was saved.", { problems: r.problems });
    now.food = r.f; commit(now);
    return out({ ok: true, saved: true, added: r.added, kcal: r.kcal, asked: rest[1] === "--unclear" || undefined });
  }
  if (cmd === "plan") {
    let plan; try { plan = JSON.parse(readArg(rest[0] || "")); } catch { return fail('Give the plan as JSON: plan @meals.json, shaped { "week", "headline", "meals": [...], "shop": [...] }'); }
    const now = current(), p = Food.planProblems(derive(clean(now).l), plan);
    if (p.length) return fail("Nothing was saved.", { problems: p });
    now.food = Food.savePlan(clean(now).l, plan); commit(now);
    return out({ ok: true, saved: true, week: plan.week, meals: plan.meals.length, shop: plan.shop.length });
  }
  if (cmd === "note") {
    const t = line(readArg(rest.join(" ")) || "", 400), p = noteProblems(t, cur);
    if (p.length) return fail("Nothing was saved.", { problems: p });
    const next = current(); next.note = { text: t, week: cur.week.to, by: "Training Partner", at: new Date().toISOString() };
    commit(next); return out({ ok: true, saved: true, week: cur.week.to });
  }
  if (cmd === "read") {
    const file = rest[0];
    if (!file) return fail("Name the export file: read <file>");
    try {
      const r = await addExport(path.resolve(file), path.basename(file), { by: "Training Partner" });
      return out({ ok: true, saved: r.note !== "already", note: r.note === "already" ? "This export was added before. Nothing changed." : undefined, kind: r.kind, added: r.added, from: r.first, to: r.last, week: r.latest.week && { from: r.latest.week.from, to: r.latest.week.to, headline: r.latest.week.headline } });
    } catch (e) { if (e.refusal || e.status) return fail(e.message); throw e; }
  }
  if (cmd === "check" || cmd === "save") {
    let inc; try { inc = JSON.parse(readArg(rest[0] || "")); if (!inc || typeof inc !== "object" || Array.isArray(inc)) throw 0; } catch { return fail("Give it as JSON: save @plan.json, shaped { checkups, goal, person }"); }
    const m = merge(current(), inc);
    if (m.refused.length) return fail("Nothing was saved.", { problems: m.refused, kept: m.kept });
    const b = build(m.given);
    if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    if (cmd === "save") commit(b.l);
    return out({ ok: true, saved: cmd === "save", kept: m.kept, checkups: b.l.checkups.length });
  }
  if (cmd === "goal") {
    const next = current();
    if (rest[0] === "--clear") { next.goal = null; commit(next); return out({ ok: true, saved: true, goal: null }); }
    const m = merge(next, { goal: { what: rest[0], day: rest[1] } });
    if (m.refused.length) return fail("Nothing was saved.", { problems: m.refused });
    if (rest[1] < today()) return fail("The goal day is still to come.");
    commit(m.given); return out({ ok: true, saved: true, goal: m.given.goal });
  }
  if (cmd === "booked") {
    const next = current(), c = next.checkups.find((x) => x.id === rest[0]);
    if (!c) return fail("No checkup has the id " + rest[0] + ". Run show to see the ids.");
    if (!c.asked) return fail("Only a checkup the person sent from the page, and OK'd in the chat, is marked on the calendar.");
    delete c.asked; c.booked = { on: today() }; commit(next);
    return out({ ok: true, saved: true, checkup: c.id });
  }
  if (cmd === "training") {
    const p = cur.plan, u = cur.settings.units;
    return out({ ok: true, today: cur.asOf, example: isExample(cur), units: u, plan: p && { goal: p.goal, for: p.what || PLANS[p.kind].name, ...(p.fit ? { toFit: "The page made a general plan and is waiting for one that fits their goal: training-fit" } : {}), ...(p.care ? { care: "Their goal names something for a doctor. The plan stays easy walks and stretching" } : {}), active: ACTIVE[p.level], ...(p.cap ? { neverLongerThan: p.cap + " minutes" } : {}), race: p.race, week: p.now.week + 1, of: p.weeks, daysAWeek: p.days, note: p.note && p.note.text, askedForCalendar: !!p.asked,
      weeks: p.now.weeks.map((w, i) => ({ week: i + 1, from: w.from, name: w.name, ...(p.now.mix ? {} : { planned: fmt.dist(w.planned, u), ran: fmt.dist(w.ran, u) }), done: w.done, of: w.of })),
      sessions: p.sessions.map((s) => ({ id: s.id, day: s.day, type: s.type, name: s.name, how: s.how, counts: s.act, ...(s.type === "strength" ? { exercises: liftsOf(p, s).ex.map((x) => x.ex), sets: liftsOf(p, s).sets } : {}), distance: s.dist && fmt.dist(s.dist, u), minutes: s.min, state: s.state || "planned", felt: s.felt, onCalendar: !!s.booked })) },
      active: ACTIVE,
      goals: cur.goals.map((g) => ({ text: g.text, done: g.now.done, now: g.now.say })), today_check: cur.checks[cur.asOf] || null,
      estimate: cur.train.est && { race: cur.train.est.what, from: fmt.dur(cur.train.est.t), to: fmt.dur(cur.train.est.hi) }, streakWeeks: cur.train.streak, load: cur.train.load.map((x) => x.v), usualLoad: cur.train.usual,
      theirs: "What they ticked, skipped, moved or said they felt is theirs. Change only sessions still to come, and only after they OK it." });
  }
  if (cmd === "training-new") {
    const now = current(), args = rest.filter((x) => x !== "--replace" && x !== "--care"), [goal, race, level, days] = args;
    if (now.plan && !isExample(now) && !rest.includes("--replace")) return fail("They have a plan already. Replace it only after they OK it, with --replace.");
    if (args.length < 4) return fail('Say it as: training-new "<their goal, in their words>" <YYYY-MM-DD or none> <active 0-3> <days 2-6>, and --care when they said yes to the health question', { active: ACTIVE });
    const own = ownOf(now); try { newPlan(own, { goal, race: race === "none" ? null : race, level, days, care: rest.includes("--care") }, today()); } catch (e) { if (!e.status) throw e; return fail(e.message, { active: ACTIVE }); }
    commit(own); const p = own.plan;
    return out({ ok: true, saved: true, weeks: p.weeks, sessions: p.sessions.length, ...(p.fit ? { toFit: "The plan is a general one. Fit it to their goal now, with training-fit" } : {}) });
  }
  if (cmd === "training-fit") {
    const now = current(), p = now.plan; if (!p || isExample(now)) return fail("There is no plan of their own yet.");
    if (!p.fit) return fail("Nothing waits to be fitted. Change single sessions with training-change, after their OK.");
    if (p.care) return fail("This plan stays easy walks and stretching: their goal names something for a doctor.");
    if (rest[0] === "--keep") { delete p.fit; commit(now); return out({ ok: true, saved: true, kept: true }); }
    let j; try { j = JSON.parse(readArg(rest[0] || "")); if (!j || !Array.isArray(j.week)) throw 0; } catch { return fail('Give it as JSON: { "note", "week": [{ "day": "Monday", "name", "how", "counts", "exercises", "minutes", "grows" }] }, or --keep when the plan fits as it is'); }
    const r = fitted(j, p); if (r.problems.length) return fail("Nothing was saved.", { problems: r.problems });
    const seen = derive(clean(now).l).plan, prev = stepBack(p); now.plan = fitPlan(seen, r.week, now.settings.units, today()); delete now.plan.fit; delete now.plan.now;
    now.plan.prev = prev; now.plan.note = { text: r.note, on: today() }; now.goal = null; commit(now);
    return out({ ok: true, saved: true, sessions: now.plan.sessions.length });
  }
  if (cmd === "training-change") {
    let list; try { list = JSON.parse(readArg(rest[0] || "")); if (!Array.isArray(list) || !list.length) throw 0; } catch { return fail('Give the changes as JSON: [{ "id", "day", "type", "name", "how", "distance" or "minutes" }]'); }
    const now = current(), p = now.plan, u = now.settings.units, U = u === "km" ? 1000 : MI, bad = [];
    if (!p || isExample(now)) return fail("There is no plan of their own yet.");
    const prev = stepBack(p), seen = derive(clean(now).l).plan, top = Math.max(seen.now.top, ...now.workouts.filter((w) => w.kind === "run" && w.day >= addDays(today(), -28)).map((w) => w.dist || 0)) * 1.1;
    for (const c of list) {
      const s = p.sessions.find((x) => x.id === (c && c.id)), v = seen.sessions.find((x) => x.id === (c && c.id));
      if (!s) { bad.push(`${c && c.id}: no session has that id`); continue; }
      if (s.day < today() || v.state === "done" || s.st) { bad.push(`${s.id}: it is over or done, so it stays`); continue; }
      if (s.type === "race") { bad.push(`${s.id}: race day stays where it is`); continue; }
      if (c.type != null) { if (!TYPES[c.type] || ["race", "rest"].includes(c.type) || (c.type !== s.type && !(isRun(c.type) && isRun(s.type)))) bad.push(`${s.id}: "type" is easy, tempo, intervals or long for a run. Strength, cardio and practice stay what they are`); else s.type = c.type; }
      if (c.distance != null) { const d = Math.round(+c.distance * U); if (!(d >= 400) || d > top) bad.push(`${s.id}: a distance in ${u}, up to ${fmt.dist(top, u)}. Runs build up slowly`); else if (isRun(s.type)) s.dist = d; }
      if (c.minutes != null) { const m = Math.round(+c.minutes), cap = Math.round(Math.max(...seen.sessions.filter((x) => x.type === s.type).map((x) => x.min)) * 1.25); if (isRun(s.type)) bad.push(`${s.id}: a run takes "distance"`); else if (!(m >= 10) || m > cap) bad.push(`${s.id}: minutes, from 10 to ${cap}. It builds up slowly`); else s.min = m; }
      for (const [k, max] of [["name", NAME], ["how", HOW]]) if (c[k] != null) { const v = line(c[k], 400), q = textProblems(v, `${s.id}: "${k}"`); if (!v || v.length > max) q.push(`${s.id}: "${k}" is 1 to ${max} characters`); if (q.length) bad.push(...q); else s[k] = v; }
      if (c.day != null) { if (!isDay(c.day) || c.day < today() || (p.race ? c.day >= p.race : c.day >= addDays(p.start, p.weeks * 7)) || p.sessions.some((x) => x !== s && x.day === c.day && !list.some((y) => y.id === x.id && y.day))) bad.push(`${s.id}: a free day from today, before ${p.race ? "race day" : "the plan ends"}`); else s.day = c.day; }
    }
    if (new Set(p.sessions.map((s) => s.day)).size !== p.sessions.length) bad.push("Two sessions would be on the same day");
    if (bad.length) return fail("Nothing was saved.", { problems: [...new Set(bad)] });
    p.prev = prev; p.note = { text: "Changed with your Training Partner.", on: today() }; commit(now);
    return out({ ok: true, saved: true, changed: list.length });
  }
  if (cmd === "training-booked") {
    const now = current(), p = now.plan; if (!p) return fail("There is no plan yet.");
    if (!p.asked) return fail("Only sessions the person sent from the page, and OK'd in the chat, are marked on the calendar.");
    const ids = rest.flatMap((x) => x.split(",")).filter(Boolean), hit = p.sessions.filter((s) => ids.includes(s.id)); if (!hit.length) return fail("Name the sessions you added: training-booked s-3 s-4");
    for (const s of hit) s.booked = today(); delete p.asked; commit(now); return out({ ok: true, saved: true, booked: hit.length });
  }
  if (cmd === "goal-add") {
    const now = current(), text = line(rest.join(" "), 60); if (isExample(now)) return fail("This is the made-up example. Run own first."); if (!text) return fail("Say the goal: goal-add \"5K under 28:00\""); const bad = textProblems(text, "The goal"); if (bad.length) return fail("Nothing was saved.", { problems: bad });
    if (now.goals.length >= MAX.goals) return fail(`Keep it to ${MAX.goals} goals.`);
    now.goals.push({ id: newId("g"), text, ...parseGoal(text, now.settings.units) }); commit(now); return out({ ok: true, saved: true });
  }
  fail(USAGE);
}
