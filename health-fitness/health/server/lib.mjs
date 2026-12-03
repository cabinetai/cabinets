// Health & Fitness's helper. One file holds one person's week (health/data/latest.json): what their Apple Health and
// Strava exports say (steps, sleep, resting heart rate, workouts), the workouts they log by hand, their habits, their
// checkups and the questions they keep for their doctor, and their food (food.mjs: what they eat, the energy they burned,
// the week's meal plan). Both doors write it through here: the page's server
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

const abs = (v) => (v && path.isAbsolute(v) ? v : null);
export const appDir = abs(process.env.CABINET_APP_DIR) || path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FILE = path.join(appDir, "data", "latest.json");
export const EXPORTS = path.join(appDir, "exports");

export const KINDS = { run: "Run", walk: "Walk", ride: "Ride", swim: "Swim", hike: "Hike", strength: "Strength", yoga: "Yoga", other: "Workout" };
const MOVING = ["run", "walk", "ride", "swim", "hike"];
const ID = /^[a-z0-9][a-z0-9-]{1,59}$/;
const DAYRE = /^\d{4}-\d\d-\d\d$/;
const DASH = /[\u2013\u2014]|\s-\s/;
const MI = 1609.344, LB = 0.45359237;
const MAX = { habits: 6, checkups: 30, questions: 40, sets: 8 };

export const isDay = (d) => DAYRE.test(d || "") && new Date(d + "T12:00:00Z").toISOString().slice(0, 10) === d;
export const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const between = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);
const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const validTz = (z) => { try { new Intl.DateTimeFormat("en-US", { timeZone: z }); return typeof z === "string" && z.length < 60; } catch { return false; } };
const clone = (o) => JSON.parse(JSON.stringify(o));
const newId = (p) => p + "-" + crypto.randomBytes(4).toString("hex");
const slug = (s) => line(s, 60).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** The example week: the demo's person carries [DEMO]. An item the real person added by hand on it carries mine. */
export const isExample = (l) => /\[DEMO\]/.test((l && l.person) || "");
const isMine = (x) => !!(x && x.mine === true);
export function blank() { return { v: 1, person: null, settings: { units: "mi" }, goal: null, exports: [], days: {}, workouts: [], habits: [], checkups: [], questions: [], note: null, food: Food.blankFood() }; }
export function hasList() { return fs.existsSync(FILE); }
export function current() {
  let l;
  try { l = JSON.parse(fs.readFileSync(FILE, "utf8")); }
  catch (error) {
    if (error.code === "ENOENT") return blank();
    throw Object.assign(new Error("Can't read the saved week. Restore a readable copy before saving changes."), { status: 409 });
  }
  if (!l || !Array.isArray(l.workouts) || !l.days || typeof l.days !== "object" || Array.isArray(l.days)
      || ["exports", "habits", "checkups", "questions"].some(key => l[key] != null && !Array.isArray(l[key]))) {
    throw Object.assign(new Error("The saved week has an invalid format. Restore a valid copy before saving changes."), { status: 409 });
  }
  return Object.assign(blank(), l);
}

/* ── How things read: the same words on the page, in the facts and in the CLI ── */
export const fmt = {
  dist: (m, u) => (u === "km" ? +(m / 1000).toFixed(1) + " km" : +(m / MI).toFixed(1) + " mi"),
  dur: (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60, p = (n) => String(n).padStart(2, "0"); return h ? `${h}:${p(m)}:${p(x)}` : `${m}:${p(x)}`; },
  pace: (spm, u) => { const s = Math.round(spm * (u === "km" ? 1000 : MI)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} a ${u === "km" ? "km" : "mile"}`; },
  sleep: (min) => `${Math.floor(min / 60)} h ${Math.round(min % 60)} m`,
  mins: (min) => (min >= 60 ? fmt.sleep(min) : `${min} minute${min === 1 ? "" : "s"}`),
  steps: (n) => Math.round(n).toLocaleString("en-US"),
  weight: (kg, u) => (u === "km" ? `${Math.round(kg)} kg` : `${Math.round(kg / LB)} lb`),
  day: (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" }),
  wday: (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }),
};
export function workoutTitle(w, u) {
  const k = KINDS[w.kind] || "Workout";
  if (w.kind === "strength" && w.sets && w.sets.length) return `${k}, ${w.sets.length} exercise${w.sets.length === 1 ? "" : "s"}`;
  return w.dist ? `${k}, ${fmt.dist(w.dist, u)}` : k;
}

/* ── Agent words: no medical advice, no dashes, no record that the numbers do not show ── */
const MEDICAL = /\byou (?:may |might |probably |likely |could |seem to )?have\b|diagnos\w*|\btreat(?:s|ed|ing|ments?)?\b|\bdos(?:e|es|age|ing)\b|\bshould take\b|\bprescri\w*|\bmedicat\w*|\bsymptoms?\b|\bdisorders?\b|\bdiseases?\b|\binsomnia\b|\bapnea\b|\bdeficien\w*|\bcure[sd]?\b|\bsupplements?\b/i;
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
export function noteProblems(text, l) {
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

/* ── Putting a list in order: every field checked, nothing kept that the page does not use ── */
export function clean(g) {
  const problems = [], l = blank(), src = g || {};
  l.person = src.person ? line(src.person, 80) : null;
  const s = src.settings || {};
  l.settings.units = s.units === "km" ? "km" : "mi";
  if (s.tz && validTz(s.tz)) l.settings.tz = s.tz;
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
    const o = { id: w.id, source: ["apple", "strava", "hand"].includes(w.source) ? w.source : "hand", kind: KINDS[w.kind] ? w.kind : "other", day: w.day };
    if (!isDay(o.day)) { problems.push(`${name}: the day is written YYYY-MM-DD`); continue; }
    if (w.start && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(w.start)) o.start = w.start;
    if (Number.isFinite(w.dur) && w.dur > 0 && w.dur < 86400) o.dur = Math.round(w.dur);
    if (Number.isFinite(w.dist) && w.dist > 0 && w.dist < 1e6) o.dist = Math.round(w.dist);
    if (Number.isFinite(w.kcal) && w.kcal > 0 && w.kcal < 10000) o.kcal = Math.round(w.kcal);
    if (w.name) o.name = line(w.name, 80);
    if (w.also) o.also = [...new Set(w.also)].filter((x) => x === "apple" || x === "strava");
    if (Array.isArray(w.sets) && w.sets.length) o.sets = w.sets.slice(0, MAX.sets).map((x) => ({ ex: line(x.ex, 40), sets: x.sets | 0, reps: x.reps | 0, kg: +(+x.kg || 0).toFixed(3) })).filter((x) => x.ex);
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
  if (src.note && src.note.text && isDay(src.note.week)) l.note = { text: line(src.note.text, 280), week: src.note.week, by: line(src.note.by, 60), at: src.note.at };
  l.food = Food.cleanFood(src.food);
  return { l, problems };
}

/* ── The numbers: the week, four weeks of sleep and steps, the records, the facts ── */
function avg(list) { const v = list.filter((x) => Number.isFinite(x)); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; }
function catsOf(w) {
  const out = [];
  if (w.kind === "run" && w.dist >= 1000) out.push({ key: "run-far", label: "Longest run", v: w.dist });
  if (w.kind === "run" && w.dist >= 5000 && w.dur) out.push({ key: "run-pace", label: "Best pace, 5K or longer", v: -w.dur / w.dist });
  if (w.kind === "ride" && w.dist >= 1000) out.push({ key: "ride-far", label: "Longest ride", v: w.dist });
  if (w.kind === "swim" && w.dist >= 100) out.push({ key: "swim-far", label: "Longest swim", v: w.dist });
  if (w.kind === "walk" && w.dist >= 1000) out.push({ key: "walk-far", label: "Longest walk", v: w.dist });
  for (const x of w.sets || []) if (x.kg > 0) out.push({ key: "lift-" + slug(x.ex), label: "Heaviest " + x.ex.toLowerCase(), v: x.kg, ex: x });
  return out;
}
function recordValue(r, u) {
  if (r.key === "run-pace") return fmt.pace(-r.v, u);
  if (r.ex) return `${fmt.weight(r.v, u)} for ${r.ex.reps}`;
  return fmt.dist(r.v, u);
}
/** Personal records, from the workouts alone. A workout marks a record only when it beats an earlier best. */
export function records(workouts, u) {
  const best = {}, set = {};
  const order = workouts.slice().sort((a, b) => String(a.start || a.day).localeCompare(String(b.start || b.day)));
  for (const w of order) for (const c of catsOf(w)) {
    const b = best[c.key];
    if (!b) best[c.key] = Object.assign({}, c, { w });
    else if (c.v - b.v > Math.abs(b.v) * 1e-9) { best[c.key] = Object.assign({}, c, { w, beat: b.v }); (set[w.id] = set[w.id] || []).push(c.label); }
  }
  const list = Object.values(best).map((r) => ({ key: r.key, label: r.label, value: recordValue(r, u), day: r.w.day, workout: r.w.id, set: r.beat != null }));
  return { list, marks: set };
}
export function derive(given, day = today()) {
  const l = clone(given), u = l.settings.units;
  const rec = records(l.workouts, u);
  for (const w of l.workouts) { w.title = workoutTitle(w, u); if (rec.marks[w.id]) w.pr = rec.marks[w.id]; else delete w.pr; }
  l.records = rec.list;
  const seen = Object.keys(l.days).concat(l.workouts.map((w) => w.day)).filter((d) => d <= day).sort();
  const end = seen.length ? seen[seen.length - 1] : null;
  l.week = null; l.month = null; l.facts = [];
  if (end) {
    const span = (from, n) => Array.from({ length: n }, (_, i) => addDays(from, i));
    const cur = span(addDays(end, -6), 7), prev = span(addDays(end, -13), 7);
    const on = (d) => l.workouts.filter((w) => w.day === d);
    const sum = (days) => {
      const ws = days.flatMap(on), moved = ws.filter((w) => MOVING.includes(w.kind) && w.dist);
      return { trained: days.filter((d) => on(d).length).length, workouts: ws.length, data: days.some((d) => l.days[d] || on(d).length),
        sleep: avg(days.map((d) => l.days[d] && l.days[d].sleep)), steps: avg(days.map((d) => l.days[d] && l.days[d].steps)), rhr: avg(days.map((d) => l.days[d] && l.days[d].rhr)),
        dist: moved.reduce((a, w) => a + w.dist, 0) };
    };
    const a = sum(cur), b = sum(prev), recent = between(end, day) <= 2;
    const weekIds = new Set(cur.flatMap(on).map((w) => w.id));
    l.week = Object.assign(a, { from: cur[0], to: end, recent, prev: b,
      days: cur.map((d) => ({ day: d, steps: l.days[d] ? l.days[d].steps : undefined, sleep: l.days[d] ? l.days[d].sleep : undefined, workouts: on(d).map((w) => ({ id: w.id, kind: w.kind, title: w.title })) })),
      records: Object.entries(rec.marks).filter(([id]) => weekIds.has(id)).flatMap(([id, labels]) => labels.map((x) => ({ label: x, workout: id }))) });
    l.week.headline = headline(l.week);
    l.week.summary = summary(l.week, u);
    const m = span(addDays(end, -27), 28);
    l.month = { from: m[0], to: end, days: m.map((d) => ({ day: d, steps: l.days[d] ? l.days[d].steps : undefined, sleep: l.days[d] ? l.days[d].sleep : undefined })),
      weeks: [0, 1, 2, 3].map((i) => { const ds = m.slice(i * 7, i * 7 + 7); return { from: ds[0], to: ds[6], sleep: avg(ds.map((d) => l.days[d] && l.days[d].sleep)), steps: avg(ds.map((d) => l.days[d] && l.days[d].steps)) }; }) };
    l.facts = facts(l, u);
  }
  if (l.note && (!l.week || l.note.week !== l.week.to)) l.note.stale = true; else if (l.note) delete l.note.stale;
  for (const c of l.checkups) c.in = c.when ? between(day, c.when) : null;
  l.checkups.sort((x, y) => (!!x.done - !!y.done) || (x.done && y.done ? y.done.on.localeCompare(x.done.on) : (x.when || "9999").localeCompare(y.when || "9999")));
  const grid = Array.from({ length: 7 }, (_, i) => addDays(day, i - 6));
  for (const h of l.habits) { const d = new Set(h.done); h.grid = grid.map((x) => d.has(x)); h.count = h.grid.filter(Boolean).length; }
  if (l.goal) l.goal.weeks = Math.max(0, Math.round(between(day, l.goal.day) / 7));
  l.asOf = day; l.generatedAt = new Date().toISOString();
  Food.deriveFood(l, day);
  return l;
}
function headline(w) {
  // The week's dates sit just above the headline (the chip and Your 7 days), so an older week says no date here.
  const than = w.recent ? "last week" : "the week before", none = w.recent ? "No workouts this week" : "No workouts in the week to " + fmt.day(w.to);
  if (!w.trained) return w.prev.trained ? `${none}, ${w.prev.trained} ${w.prev.trained === 1 ? "day" : "days"} ${than}` : none;
  const base = `You trained ${w.trained} ${w.trained === 1 ? "day" : "days"}${w.recent ? " this week" : ""}`, d = w.trained - w.prev.trained;
  if (!w.prev.data) return base;
  return base + ", " + (d > 0 ? `${d} more than ${than}` : d < 0 ? `${-d} fewer than ${than}` : `the same as ${than}`);
}
function summary(w, u) {
  const than = w.recent ? "than last week" : "than the week before", same = w.recent ? "the same as last week" : "the same as the week before";
  if (w.sleep != null) {
    if (w.prev.sleep == null) return `Sleep averaged ${fmt.sleep(w.sleep)}.`;
    const d = w.sleep - w.prev.sleep;
    return `Sleep averaged ${fmt.sleep(w.sleep)}, ` + (d ? `${fmt.mins(Math.abs(d))} ${d < 0 ? "less" : "more"} ${than}.` : same + ".");
  }
  if (w.steps != null) {
    if (w.prev.steps == null) return `Steps averaged ${fmt.steps(w.steps)} a day.`;
    const d = w.steps - w.prev.steps;
    return `Steps averaged ${fmt.steps(w.steps)} a day, ` + (d ? `${fmt.steps(Math.abs(d))} ${d < 0 ? "fewer" : "more"} ${than}.` : same + ".");
  }
  return w.dist ? `You covered ${fmt.dist(w.dist, u)}.` : null;
}
function facts(l, u) {
  const w = l.week, p = w.prev, f = [];
  f.push(`Week ${fmt.day(w.from)} to ${fmt.day(w.to)}`);
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  f.push(`Trained ${n(w.trained, "day", "days")}, ${n(w.workouts, "workout", "workouts")}; the week before ${n(p.trained, "day", "days")}, ${n(p.workouts, "workout", "workouts")}, a change of ${n(Math.abs(w.trained - p.trained), "day", "days")}`);
  for (const d of w.days) for (const x of d.workouts) { const o = l.workouts.find((y) => y.id === x.id); f.push(`${fmt.wday(d.day)}: ${o.title}${o.dur ? " in " + fmt.dur(o.dur) : ""}${o.dist && o.dur && MOVING.includes(o.kind) ? ", " + fmt.pace(o.dur / o.dist, u) : ""}${(o.sets || []).map((s) => `, ${s.ex} ${s.sets} sets of ${s.reps} at ${fmt.weight(s.kg, u)}`).join("")}`); }
  if (w.dist || p.dist) f.push(`Distance ${fmt.dist(w.dist, u)}, the week before ${fmt.dist(p.dist, u)}`);
  if (w.sleep != null) f.push(`Sleep averaged ${fmt.sleep(w.sleep)}` + (p.sleep != null ? `, the week before ${fmt.sleep(p.sleep)}, a change of ${fmt.mins(Math.abs(w.sleep - p.sleep))}` : ""));
  if (w.steps != null) f.push(`Steps averaged ${fmt.steps(w.steps)} a day` + (p.steps != null ? `, the week before ${fmt.steps(p.steps)}, a change of ${fmt.steps(Math.abs(w.steps - p.steps))}` : ""));
  if (w.rhr != null) f.push(`Resting heart rate averaged ${w.rhr} a minute` + (p.rhr != null ? `, the week before ${p.rhr}, a change of ${Math.abs(w.rhr - p.rhr)}` : ""));
  for (const r of w.records) { const x = l.records.find((y) => y.label === r.label); f.push(`New personal record this week: ${r.label}, ${x ? x.value : ""}`); }
  for (const r of l.records) f.push(`Record: ${r.label}, ${r.value}, on ${fmt.day(r.day)}`);
  if (l.goal) f.push(`Goal: ${l.goal.what} on ${fmt.day(l.goal.day)}, ${Math.max(0, Math.round(between(w.to, l.goal.day) / 7))} weeks away`);
  return f;
}

/** Checks, puts in order and works out a list; writes nothing. */
export function build(given, day = today()) {
  const { l, problems } = clean(given);
  return { l: derive(l, day), problems };
}
/** Writes the list. Only what the person and the exports said is kept; the numbers are worked out again on read. */
export function commit(l) {
  const keep = clean(l).l, out = derive(keep);
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(out, null, 1) + "\n");
  fs.renameSync(tmp, FILE);
  return out;
}
/** Works everything out again and writes it, as after a date change. */
export function save(l) { const b = build(l); if (!b.problems.length) b.l = commit(b.l); return b; }

/* ── An export, added: its days and workouts laid over what is there ── */
// A workout seen in both apps (Strava sends its runs to the Health app too) is kept once: same kind, within 15 minutes.
const near = (a, b) => a.kind === b.kind && a.start && b.start && Math.abs(Date.parse(a.start + "Z") - Date.parse(b.start + "Z")) <= 15 * 60000;
export function mergeExport(cur, x, meta) {
  const l = clone(cur);
  if (l.exports.some((e) => e.hash === x.hash)) return { l, note: "already", added: { days: 0, workouts: 0 } };
  let days = 0, added = 0;
  for (const [d, v] of Object.entries(x.days)) { l.days[d] = Object.assign({}, l.days[d], v); days++; }
  for (const w of x.workouts) {
    const id = `w-${w.source}-${w.start.replace(/\D/g, "")}`;
    const same = l.workouts.find((y) => y.id === id) || l.workouts.find((y) => y.source !== "hand" && y.source !== w.source && near(y, w));
    if (same) {
      if (same.id !== id) { same.also = [...new Set((same.also || []).concat(w.source))]; if (!same.dist && w.dist) same.dist = w.dist; if (!same.name && w.name) same.name = w.name; if (!same.kcal && w.kcal) same.kcal = w.kcal; }
      else Object.assign(same, { kind: w.kind, day: w.day, dur: w.dur, dist: w.dist, name: w.name || same.name, kcal: w.kcal || same.kcal });
      continue;
    }
    l.workouts.push({ id, source: w.source, kind: w.kind, day: w.day, start: w.start, dur: w.dur, dist: w.dist, name: w.name, kcal: w.kcal });
    added++;
  }
  l.exports.push(Object.assign({ id: newId("x"), kind: x.kind, hash: x.hash, first: x.first, last: x.last, days, workouts: x.workouts.length }, meta));
  return { l, added: { days, workouts: added } };
}
/** Reads an export file and adds it to the list. The file is kept in the cabinet's exports folder. */
export async function addExport(file, name, opts = {}) {
  // The person's own export never joins the example: the example's items go first, theirs stay (see own).
  const tz = current().settings.tz || (opts.tz && validTz(opts.tz) ? opts.tz : undefined);
  const x = await readExport(file, { tz });
  // Read again after parsing: another import or a habit tick may have finished in the meantime.
  const was = current(), real = isExample(was) && !/\[DEMO\]/.test(name), cur = real ? ownOf(was) : was;
  if (tz && !cur.settings.tz) cur.settings.tz = tz;
  if (real && was.exports.some((e) => e.hash === x.hash)) return { latest: derive(clean(was).l), note: "already", kind: x.kind };
  const when = new Date().toISOString();
  let keepName = `${today()} ${line(name, 100).replace(/[\/\\:*?"<>|]/g, "-") || path.basename(file)}`;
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
}

/** The week without the example: every example item goes (its exports, days, workouts, habits, checkups, questions,
    goal and note); what the person added by hand on it (mine) stays. Their own week is returned as it is. */
export function ownOf(l, person) {
  if (!isExample(l)) return l;
  const out = blank();
  out.person = line(String(person || "").replace(/\[DEMO\]/g, ""), 80) || null;
  out.settings.units = l.settings && l.settings.units === "km" ? "km" : "mi";
  // Once the week is the person's own, every item in it is theirs: the mark is no longer needed.
  const keep = (list) => (list || []).filter(isMine).map((x) => { const o = clone(x); delete o.mine; return o; });
  out.workouts = keep((l.workouts || []).filter((w) => w.source === "hand"));
  out.habits = keep(l.habits); out.checkups = keep(l.checkups); out.questions = keep(l.questions);
  out.food = Food.ownFood(l.food);
  return out;
}

/* ── What the person does by hand. Each returns { latest, message, note? } or throws { status, message } ── */
const no = (status, message) => Object.assign(new Error(message), { status });
const find = (list, id, what) => { const x = list.find((y) => y.id === id); if (!x) throw no(404, `That ${what} is not here any more. Reload and try again.`); return x; };
function parseDur(v) {
  if (Number.isFinite(v)) return Math.round(v);
  const m = /^(?:(\d+):)?(\d{1,3}):(\d\d)$/.exec(String(v || "").trim()) || /^(\d{1,3})$/.exec(String(v || "").trim());
  if (!m) return NaN;
  return m.length === 2 ? +m[1] * 60 : (+(m[1] || 0)) * 3600 + +m[2] * 60 + +m[3];
}
export function apply(route, b, by, day = today()) {
  const l = current(), who = line(by || "you", 60);
  // On the example, what a real person adds is theirs (mine): it stays when the example goes.
  const theirs = isExample(l) && !/\[DEMO\]/.test(who), pool = (list) => (theirs ? list.filter(isMine) : list);
  let message, note, item, drop;
  if (route === "start") message = "Started your own week";
  else if (route === "refresh") message = "Counted the days again";
  else if (route === "settings") {
    if (b.units !== "mi" && b.units !== "km") throw no(400, "Distances are in miles or kilometers.");
    l.settings.units = b.units; message = b.units === "km" ? "Showing kilometers" : "Showing miles";
  } else if (route === "workout-add") {
    const kind = String(b.kind || "");
    if (!KINDS[kind]) throw no(400, "Pick what kind of workout it was.");
    if (!isDay(b.day)) throw no(400, "Pick the day of the workout.");
    if (b.day > day) throw no(400, "That day is still to come. Log a workout once it is done.");
    if (b.day < addDays(day, -365)) throw no(400, "That day is more than a year ago.");
    const w = { id: newId("w-hand"), source: "hand", kind, day: b.day, start: b.day + "T" + (/^\d\d:\d\d$/.test(b.time || "") ? b.time : "12:00"), by: who };
    if (b.dur != null && b.dur !== "") { const d = parseDur(b.dur); if (!(d > 0 && d < 86400)) throw no(400, "Write the time as minutes, or as h:mm:ss."); w.dur = d; }
    if (b.dist != null && b.dist !== "") {
      const v = Number(String(b.dist).replace(",", ".")), unit = b.unit === "km" ? 1000 : MI;
      if (!(v > 0 && v < 1000)) throw no(400, "The distance is a number above zero.");
      w.dist = Math.round(v * unit);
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
        return { ex, sets: n, reps: r, kg: +(wt * (b.unit === "km" ? 1 : LB)).toFixed(3) };
      });
    } else if (!w.dur && !w.dist) throw no(400, "Add the time or the distance.");
    if (theirs) w.mine = true;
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

/* ── The Training Partner's write: checkups, the goal and the name. Everything else is the person's ── */
const THEIRS = { habits: "habits and their ticks", questions: "the questions for the doctor", workouts: "workouts (exports come in through read; the person logs the rest)", days: "steps, sleep and energy (they come from the exports)", exports: "the exports list", note: "the note (it goes through note)", settings: "the settings", food: "food (estimates go through estimate, the meal plan through plan)" };
export function merge(cur, inc) {
  const out = clone(cur), kept = [], refused = [];
  for (const k of Object.keys(inc || {})) if (THEIRS[k]) kept.push(`${THEIRS[k]}: left as they are`);
  else if (!["checkups", "goal", "person"].includes(k) && !/^(records|week|month|facts|asOf|generatedAt|v|ok|today|theirs|note|example|first)$/.test(k)) refused.push(`"${k}" is not something the helper keeps`);
  if (inc.person != null) out.person = line(inc.person, 80) || out.person;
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
const USAGE = 'Commands: show, own ["Name"], facts, read <file>, note "<words>" | note @note.txt, check-text "<words>", save @plan.json, goal "<what>" YYYY-MM-DD | goal --clear, booked <checkup-id>, refresh, food, estimate <id> @foods.json | estimate <id> --unclear "<question>", plan @meals.json';
//   show                        the week, records, habits with this week's ticks, checkups, questions; what is the person's
//   own ["Name"]                the first real run, while show says "example": true: every example item goes, the person's own stay
//   facts                       the numbers a note may use, as written
//   read <file>                 add an Apple Health export (export.zip or export.xml) or a Strava activities.csv
//   note "<words>"              the week in plain words, one or two sentences, checked against the facts
//   check-text "<words>"        would this pass the no-medical-advice rule? Writes nothing
//   save @plan.json             { checkups: [{ id?, what, when, with, note }], goal, person }: add or update checkups
//   goal "<what>" YYYY-MM-DD    a race or goal day; goal --clear takes it off
//   booked <id>                 after the person OK'd it in the chat and the event is on their calendar
//   refresh                     work the numbers out again for today
//   food                        the last week of food and energy, descriptions waiting for an estimate (words, a photo's
//                               file, a link, a barcode), the number, the tastes, the plan
//   estimate <id> @foods.json   a waiting description, estimated: [{ name, portion, kcal (rounded to 10), p, c, f, fb, source }]
//                               source: label, product, recipe or estimate; needed on a photo, a link or a barcode
//   estimate <id> --unclear "<question>"   it could not be estimated: one short question the page shows the person
//   plan @meals.json            the week's meals and shopping list: { week, headline, meals: [...], shop: [...] }
export async function cli(argv) {
  const [cmd, ...rest] = argv;
  const cur = derive(clean(current()).l);
  if (cmd === "show") {
    return out({ ok: true, today: cur.asOf, example: isExample(cur), person: cur.person, goal: cur.goal, units: cur.settings.units, week: cur.week, records: cur.records,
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
    const next = ownOf(was, rest.join(" ")), kept = next.workouts.length + next.habits.length + next.checkups.length + next.questions.length;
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
  if (cmd === "refresh") { commit(current()); return out({ ok: true, saved: true }); }
  fail(USAGE);
}
