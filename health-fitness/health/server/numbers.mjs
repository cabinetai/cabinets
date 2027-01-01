// The numbers of Health & Fitness, worked out from what the person and their exports say: the week, the records, the plan
// beside what was done, the load, the streak, the estimate and the food of each day. No files and no network here: the
// server and the helper import it, and the page carries the same code inside it, so both always show the same numbers.
const DAYRE = /^\d{4}-\d\d-\d\d$/, MI = 1609.344, LB = 0.45359237;
export const isDay = (d) => { if (!DAYRE.test(d || "")) return false; const t = new Date(d + "T12:00:00Z"); return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d; };
/** The person's own time zone, on a server that may run in another one. The page leaves it empty: it is where they are. */
let ZONE = "";
export const useZone = (z) => { ZONE = z || ""; };
export const today = () => { const n = new Date(); if (ZONE) { const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(n).map((x) => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}`; } return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10);
export const between = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);
export const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
export const clone = (o) => JSON.parse(JSON.stringify(o));
export const slug = (s) => line(s, 60).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
export const KINDS = { run: "Run", walk: "Walk", ride: "Ride", swim: "Swim", hike: "Hike", strength: "Strength", yoga: "Yoga", other: "Workout" };
const MOVING = ["run", "walk", "ride", "swim", "hike"];
/** The example's person carries [DEMO]. An item the real person added by hand on it carries mine. */
export const isExample = (l) => /\[DEMO\]/.test((l && l.person) || "");

/* ── How things read: the same words on the page, in the facts and in the CLI ── */
export const fmt = {
  dist: (m, u) => (u === "km" ? +(m / 1000).toFixed(1) + " km" : +(m / MI).toFixed(1) + " mi"),
  dur: (s) => { s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60, p = (n) => String(n).padStart(2, "0"); return h ? `${h}:${p(m)}:${p(x)}` : `${m}:${p(x)}`; },
  pace: (spm, u) => { const s = Math.round(spm * (u === "km" ? 1000 : MI)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} a ${u === "km" ? "km" : "mile"}`; },
  sleep: (min) => `${Math.floor(min / 60)} h ${Math.round(min % 60)} m`,
  mins: (min) => (min >= 60 ? fmt.sleep(min) : `${min} minute${min === 1 ? "" : "s"}`),
  steps: (n) => Math.round(n).toLocaleString("en-US"),
  weight: (kg, u) => (u === "km" ? `${Math.round(kg)} kg` : `${Math.round(kg / LB)} lb`),
  // A day most of a year away says its year: a real history goes back many years, and "Jul 12" alone would read as this one.
  day: (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", ...(Math.abs(between(today(), d)) > 300 ? { year: "numeric" } : {}) }),
  wday: (d) => new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" }),
};
function workoutTitle(w, u) {
  const k = KINDS[w.kind] || "Workout";
  if (w.kind === "strength" && w.sets && w.sets.length) return `${k}, ${w.sets.length} exercise${w.sets.length === 1 ? "" : "s"}`;
  return w.dist ? `${k}, ${fmt.dist(w.dist, u)}` : k;
}

/* ── The numbers: the week, four weeks of sleep and steps, the records, the facts ── */
function avg(list) { const v = list.filter((x) => Number.isFinite(x)); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; }
function catsOf(w) {
  const out = [];
  if (w.kind === "run" && w.dist >= 1000) out.push({ key: "run-far", label: "Longest run", v: w.dist });
  if (w.kind === "run") for (const [key, label, v] of [["run-mile", "Fastest mile", bestMile(w)], ["run-5k", "Fastest 5K", timeOver(w, 5000)], ["run-10k", "Fastest 10K", timeOver(w, 10000)]]) if (v) out.push({ key, label, v: -v });
  if (w.kind === "ride" && w.dist >= 1000) out.push({ key: "ride-far", label: "Longest ride", v: w.dist });
  if (w.kind === "swim" && w.dist >= 100) out.push({ key: "swim-far", label: "Longest swim", v: w.dist });
  if (w.kind === "walk" && w.dist >= 1000) out.push({ key: "walk-far", label: "Longest walk", v: w.dist });
  for (const x of w.sets || []) if (x.kg > 0) out.push({ key: "lift-" + slug(x.ex), label: "Heaviest " + x.ex.toLowerCase(), v: x.kg, ex: x });
  return out;
}
function recordValue(r, u) {
  if (/^run-(mile|5k|10k)$/.test(r.key)) return fmt.dur(-r.v);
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
    // The same plate written in kilos and in pounds is not a heavier one.
    else if (c.v - b.v > (c.ex ? .3 : Math.abs(b.v) * 1e-9)) { best[c.key] = Object.assign({}, c, { w, beat: b.v }); (set[w.id] = set[w.id] || []).push(c.label); }
  }
  const list = Object.values(best).map((r) => ({ key: r.key, label: r.label, value: recordValue(r, u), day: r.w.day, workout: r.w.id, set: r.beat != null }));
  return { list, marks: set };
}
export function derive(given, day = today()) {
  const l = clone(given), u = l.settings.units; l.goals = l.goals || []; l.checks = l.checks || {};
  derivePlan(l, day); deriveTraining(l, day); deriveGoals(l, day);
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
  deriveFood(l, day);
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
  for (const d of w.days) for (const x of d.workouts) { const o = l.workouts.find((y) => y.id === x.id); f.push(`${fmt.wday(d.day)}: ${o.title}${o.dur ? " in " + fmt.dur(o.dur) : ""}${o.dist && o.dur && ["run", "walk", "hike"].includes(o.kind) ? ", " + fmt.pace(o.dur / o.dist, u) : ""}${(o.sets || []).map((s) => `, ${s.ex} ${s.sets} sets of ${s.reps}${s.sec ? " seconds" : ""}${s.kg ? ` at ${fmt.weight(s.kg, u)}` : ""}`).join("")}`); }
  if (w.dist || p.dist) f.push(`Distance ${fmt.dist(w.dist, u)}, the week before ${fmt.dist(p.dist, u)}`);
  if (w.sleep != null) f.push(`Sleep averaged ${fmt.sleep(w.sleep)}` + (p.sleep != null ? `, the week before ${fmt.sleep(p.sleep)}, a change of ${fmt.mins(Math.abs(w.sleep - p.sleep))}` : ""));
  if (w.steps != null) f.push(`Steps averaged ${fmt.steps(w.steps)} a day` + (p.steps != null ? `, the week before ${fmt.steps(p.steps)}, a change of ${fmt.steps(Math.abs(w.steps - p.steps))}` : ""));
  if (w.rhr != null) f.push(`Resting heart rate averaged ${w.rhr} a minute` + (p.rhr != null ? `, the week before ${p.rhr}, a change of ${Math.abs(w.rhr - p.rhr)}` : ""));
  for (const r of w.records) { const x = l.records.find((y) => y.label === r.label); f.push(`New personal record this week: ${r.label}, ${x ? x.value : ""}`); }
  for (const r of l.records) f.push(`Record: ${r.label}, ${r.value}, on ${fmt.day(r.day)}`);
  if (l.plan && !l.plan.now.over) { const n = l.plan.now, k = n.weeks[n.week]; f.push(`Plan: week ${n.week + 1} of ${l.plan.weeks}${l.plan.what ? ` to the ${l.plan.what}` : ""}. This week ${n.mix ? "" : `${fmt.dist(k.ran, u)} of ${fmt.dist(k.planned, u)} so far, `}${k.done} of ${k.of} sessions done`); }
  if (l.train.est) f.push(`${l.train.est.what} estimate ${fmt.dur(l.train.est.t)} to ${fmt.dur(l.train.est.hi)}, from the run on ${fmt.day(l.train.est.day)}`);
  if (l.train.streak > 1) f.push(`Trained at least 2 days a week for ${l.train.streak} weeks in a row`);
  if (l.goal) f.push(`Goal: ${l.goal.what} on ${fmt.day(l.goal.day)}, ${Math.max(0, Math.round(between(w.to, l.goal.day) / 7))} weeks away`);
  return f;
}

/* ── The numbers: each day's food, each day's energy, recent and frequent foods, whether a plan is due ── */
const totalOf = (e) => { const t = {}; for (const k of ["kcal", "p", "c", "f", "fb"]) if (e.per[k] != null) t[k] = Math.round(e.per[k] * e.amount); return t; };
/** A day's energy from the exports: active and resting energy from Apple Health, and the energy each workout burned
    (Strava's calories, or the Health app's). Exercise, for "left", is the active energy, else the workouts'. */
function energyOf(l, d) {
  const v = (l.days || {})[d] || {}, ws = (l.workouts || []).filter((w) => w.day === d && w.kcal > 0), o = {};
  if (Number.isFinite(v.active)) o.active = v.active;
  if (Number.isFinite(v.rest)) o.rest = v.rest;
  if (ws.length) o.workouts = ws.reduce((a, w) => a + w.kcal, 0);
  const ex = o.active != null ? o.active : o.workouts;
  if (ex != null) o.exercise = ex;
  if (o.active != null && o.rest != null) o.total = o.active + o.rest;
  return Object.keys(o).length ? o : null;
}
export const MEALS = ["breakfast", "lunch", "dinner", "snacks"];
export function blankFood() { return { goal: null, quiet: false, entries: [], waiting: [], prefs: null, plan: null, past: [], liked: [], planAsk: null }; }
function deriveFood(l, day = today()) {
  const f = l.food || blankFood();
  for (const e of f.entries) e.total = totalOf(e);
  const byDay = {};
  for (const e of f.entries) {
    const d = (byDay[e.day] = byDay[e.day] || { kcal: 0, p: 0, c: 0, f: 0, fb: 0, n: 0, meals: {} });
    for (const k of ["kcal", "p", "c", "f", "fb"]) d[k] += e.total[k] || 0;
    d.n++; d.meals[e.meal] = (d.meals[e.meal] || 0) + (e.total.kcal || 0);
  }
  f.byDay = byDay;
  f.day0 = day;
  const burn = {}, from = addDays(f.day0, -120);
  for (const d of Object.keys(l.days || {}).concat((l.workouts || []).map((w) => w.day))) if (d >= from && !burn[d]) { const e = energyOf(l, d); if (e) burn[d] = e; }
  f.burn = burn;
  // Recent foods: each name and serving once, newest first; frequent: the ones logged most, from the last 60 days.
  const seen = new Map();
  for (const e of f.entries.filter((x) => x.day >= addDays(f.day0, -60)).reverse()) {
    const k = e.name.toLowerCase() + "|" + e.per.kcal + "|" + (e.unit || "");
    const s = seen.get(k); if (s) { s.count++; continue; }
    seen.set(k, { name: e.name, unit: e.unit || "", per: e.per, key: e.key, code: e.code, src: e.src === "off" ? "off" : undefined, meal: e.meal, last: e.day, count: 1 });
  }
  const all = [...seen.values()];
  f.recent = all.slice(0, 12);
  f.frequent = all.filter((x) => x.count > 1).sort((a, b) => b.count - a.count || b.last.localeCompare(a.last)).slice(0, 8);
  // A plan is due when none covers the week two days from now (so on Saturday it is next week's), or the person asked.
  const want = monday(addDays(day, 2));
  f.planWeek = want;
  f.planDue = !!f.planAsk || !f.plan || f.plan.week < want;
  if (f.plan) { const liked = new Set(f.liked.map((n) => n.toLowerCase())); for (const m of f.plan.meals) m.liked = liked.has(m.name.toLowerCase()); }
  for (const w of f.waiting) w.minutes = w.on ? Math.max(0, Math.round((Date.now() - Date.parse(w.on)) / 60000)) : null;
  l.food = f;
  return f;
}

/* ── The training plan ──
   The person's goal in their own words, how active they are, days a week and, when there is one, a day make it. It grows
   slowly, has an easier week every fourth week and eases off before the day. A running plan counts miles (meters on disk).
   Any other plan is one week that repeats and grows (week: strength, cardio, or the thing itself), and counts minutes. */
export const TYPES = { easy: "Easy run", tempo: "Tempo run", intervals: "Intervals", long: "Long run", cardio: "Cardio", practice: "Practice", strength: "Strength", race: "Race day", rest: "Rest" };
/** The kinds a goal is read into (goal.mjs). 5k and 10k are plans made before the goal was in the person's words. */
export const PLANS = { shape: { name: "Get in shape" }, strong: { name: "Get stronger" }, practice: { name: "Your goal" }, gentle: { name: "Move gently" }, own: { name: "Your goal" }, run: { name: "Run more" }, dist: { name: "Run a distance" }, "5k": { name: "Run a 5K", what: "5K", dist: 5000 }, "10k": { name: "Run a 10K", what: "10K", dist: 10000 } };
export const runPlan = (p) => ["run", "dist", "5k", "10k"].includes(p.kind);
const distOf = (p) => p.dist || PLANS[p.kind].dist || 0;
/** What a session is called: its own name (Swim, Rock climbing), or its type's. */
export const nameOf = (s) => s.name || TYPES[s.type];
export const ACTIVE = ["Just starting out", "A little active", "Active most weeks", "Very active"];
export const LIFE = { busy: "The rest of your plan stays as it is.", week: "Shorter workouts first, then it builds up again.", ill: "Easy workouts only, until next week is done." };
const CARDIO = [15, 20, 30, 35], LIFT = [25, 30, 40, 45], five = (m) => Math.max(10, Math.round(m / 5) * 5);
/** The week of a plan that is not only running, Monday first. s strength, c any cardio, w a walk, t stretching, 1 to 3 what the goal is about
    (out: what they have to go somewhere for, so once a week, on the weekend). */
const MIX = {
  shape: { 2: "s--c", 3: "s-c-s", 4: "sc-sc", 5: "sc-scc", 6: "sccscc" }, strong: { 2: "s--s", 3: "s-s-s", 4: "s-s-sc", 5: "scs-sc", 6: "scscsc" },
  gentle: { 2: "w--w", 3: "w-t-w", 4: "wt-w-w", 5: "wtw-wt", 6: "wtwtww" }, practice: { 2: "1--1", 3: "1-s-1", 4: "1s-1-1", 5: "1s1-s1", 6: "1sc1s1" }, out: { 2: "s--1", 3: "s-c--1", 4: "sc-s-1", 5: "sc-sc1", 6: "sccsc1" }, several: { 2: "1--2", 3: "1-2-3", 4: "1s-2-3", 5: "1s2-31", 6: "1s23s1" },
};
const LONGEST = [1, 1.5, 2.5, 4], SHAPE = {
  // Strength is never the day before the long run.
  2: [[2, "easy"], [5, "long"]], 3: [[1, "q"], [3, "easy"], [6, "long"]], 4: [[1, "q"], [3, "easy"], [4, "strength"], [6, "long"]],
  5: [[0, "strength"], [1, "easy"], [2, "q"], [4, "easy2"], [6, "long"]], 6: [[0, "strength"], [1, "easy"], [2, "q"], [3, "strength"], [4, "easy2"], [6, "long"]],
};
const RUNS = ["easy", "tempo", "intervals", "long", "race"], EFFORT = { cardio: 3, practice: 4, easy: 3, tempo: 6, intervals: 7, long: 4, strength: 5, race: 9 }, FELT = { easy: 3, right: 5, hard: 8 };
export const isRun = (t) => RUNS.includes(t);
const wday = (d) => (new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7;
/** The Monday of the week a day is in. */
export const monday = (d) => addDays(d, -wday(d));
/** Meters, rounded to a half mile or half kilometer, never under half of one. */
const half = (miles, u) => { const U = u === "km" ? 1000 : MI; return Math.round(Math.max(.5, Math.round(miles * MI / U * 2) / 2) * U); };
/** Minutes a mile on an easy run, a gentle guess for each level. FAR: from here on a race is trained for as a marathon. */
const EASY = [13.5, 12.5, 11.5, 10.5], FAR = 30000;
/** The long run of each training week, in miles: up a little, an easier week every fourth, shorter in the last week or two (taper) before the race. */
function longs(n, start, peak, taper) {
  const out = []; let cur = Math.min(start, peak);
  for (let w = 0; w < n; w++) {
    if (n > taper && w >= n - taper) out.push(cur * (taper === 1 ? .65 : w === n - 1 ? .5 : .7));
    else if (w % 4 === 3) out.push(cur * .7);
    else { if (w) cur = Math.min(peak, Math.max(cur + .5, cur * 1.1)); out.push(cur); }
  }
  return out;
}
const taperOf = (D) => (D > FAR ? 2 : 1);
/** The longest run a distance asks for, in miles: more than a short race, never the whole of a marathon, and never over three hours. */
function peakOf(dist, level) {
  const at = [[0, 1.5], [1, 2], [3.1, 3.5], [6.2, 6], [13.1, 11], [26.2, 19], [999, 20]], m = dist / MI, i = Math.max(1, at.findIndex(([x]) => m <= x + .05)), [a, b] = [at[i - 1], at[i] || at[6]];
  return Math.min(20, 180 / (EASY[level] * 1.03), a[1] + (b[1] - a[1]) * Math.min(1, (m - a[0]) / (b[0] - a[0])) + (level === 3 && dist > 5000 ? 2 : 0));
}
/** One week of a plan that is not only running. min is where it starts, up how many minutes it gains, top where a longer one stops. */
function weekOf({ kind, acts = [], level, days, care }) {
  const out = [], A = acts.length ? acts : [{ name: "Practice", kind: "other" }], mix = [...(kind === "practice" ? (A.length > 1 ? MIX.several : A[0].out ? MIX.out : MIX.practice) : MIX[kind])[days]], last = mix.findLastIndex((k) => k > "0" && k < "4");
  mix.forEach((k, d) => {
    const a = k > "0" && k < "4" && A[(k - 1) % A.length];
    if (k === "s") out.push({ d, type: "strength", min: LIFT[level] });
    if (k === "c") out.push({ d, type: "cardio", min: CARDIO[level], up: 20 });
    if (k === "w") out.push({ d, type: "cardio", name: "Walk", act: "walk", min: CARDIO[level], up: care ? 10 : 20 });
    if (k === "t") out.push({ d, type: "practice", name: "Stretching", act: "yoga", min: 10, up: 5 });
    if (a) out.push({ d, type: "practice", name: a.long && d === last && mix.filter((x) => x > "0" && x < "4" && A[(x - 1) % A.length] === a).length > 1 ? `Longer ${a.name.toLowerCase()}` : a.name, act: a.kind, min: a.long && d === last ? five(CARDIO[level] * 1.3) : a.out ? 45 : CARDIO[level], ...(a.long && d === last ? { top: a.reach ? Math.max(five(a.reach), five(CARDIO[level] * 1.3)) : five(a.long * [.6, .75, .9, 1][level]) } : { up: 20 }) });
  });
  return out;
}
/** That week, over and over: a little longer every other week, a longer one by five minutes or a tenth each week. Before
    a day of their own the last week is easy, with nothing on the day or the one before. */
function mixOf({ kind, acts, level, days, care, week, cap = 300, race, from, n, share = 1, gentle, first = 0 }) {
  const out = [];
  for (let w = 0; w < n; w++) for (const { d, min, up = 0, top, ex, ...s } of week || weekOf({ kind, acts, level, days, care })) {
    const day = addDays(from, w * 7 + d), ease = (w % 4 === 3 ? .75 : 1) * (w < 2 ? share : 1) * (race && w === n - 1 && n > 1 ? .7 : 1);
    if ((gentle && w === 0 && s.type === "strength") || (race && between(day, race) < 2)) continue;
    out.push({ day, ...s, min: Math.min(cap, five((top ? Math.min(Math.max(top, min), Math.max(min + 5 * (w + first), min * Math.pow(1.1, w + first))) : min + Math.min(up, 5 * ((w + first) >> 1))) * ease)) });
  }
  return out;
}
function weeksOf(o) {
  if (!runPlan(o)) return mixOf(o);
  const { race, level, days, u, from, n, start, gentle, first } = o, dist = distOf(o), top = dist && peakOf(dist, level), peak = dist ? Math.max(top, Math.min(start, top * 1.3)) : start * 1.6, L = longs(race && dist ? n - 1 : n, start, peak, race ? taperOf(dist) : 0), far = dist > FAR, out = [];
  L.forEach((long, w) => {
    for (const [d, k] of SHAPE[days]) {
      const day = addDays(from, w * 7 + d), quick = level >= 2 && !(level === 2 && w + (first || 0) < 2) && !(gentle && w === 0) && w % 4 !== 3;
      if (k === "strength") { if (!(gentle && w === 0)) out.push({ day, type: "strength", min: 40 }); }
      else if (k === "q") out.push({ day, type: quick ? (w % 3 === 0 ? "intervals" : "tempo") : "easy", dist: half(Math.min(long * (quick ? .7 : .6), far ? 8 : 6 + level, race && dist && w === L.length - 1 ? 4.5 : 99), u) });
      else out.push({ day, type: k === "long" ? "long" : "easy", dist: half(k === "long" ? long : Math.min(long * (k === "easy" ? .6 : .5), far ? (k === "easy" ? 7.5 : 6) : (k === "easy" ? 4 : 3) + level), u) });
    }
  });
  if (!race) return out;
  if (!dist) return out.filter((s) => between(s.day, race) > 1);
  const short = half(Math.min(2, Math.max(1, start * .5)), u);
  for (const [back, t] of [[6, "strength"], [5, "easy"], [4, "easy"]]) { const day = addDays(race, -back); if (day < addDays(from, (n - 1) * 7) || (t === "strength" && days < 6) || (back === 5 && days < 4)) continue; out.push(t === "strength" ? { day, type: t, min: 40 } : { day, type: t, dist: short }); }
  // Two quiet days before a race on any weekday, and nothing hard in the four before it.
  const near = out.filter((s) => between(s.day, race) > 2).map((s) => (between(s.day, race) <= 4 && s.type !== "easy" ? { day: s.day, type: "easy", dist: short } : s));
  return near.concat({ day: race, type: "race", dist, ...(o.name ? { name: o.name } : {}) });
}
/** "a 5K", "an 8K", "a half marathon", "10 miles". */
const aRace = (what) => (/miles$/.test(what) ? what : (/^(?:8|11|18)/.test(what) ? "an " : "a ") + what);
/** Makes a plan from a goal that was read (goal.mjs), or says in plain words why it can't: { plan } or { problem }. */
export function makePlan({ goal, kind, acts, dist, what, big, cap, lifts, care, thin, race, level, days, longest }, u, day) {
  if (!PLANS[kind] || kind === "own") return { problem: "Write your goal in a few words. Anything works." };
  if (!ACTIVE[level]) return { problem: "Say how active you are now." };
  if (!SHAPE[days]) return { problem: "Pick 2 to 6 days a week." };
  // Easy movement alone is for whoever starts out, or has a doctor to ask first. Someone who trains already gets a whole plan.
  if (care) { kind = "gentle"; level = 0; dist = 0; what = ""; } else if (kind === "gentle" && level > 1) kind = "shape";
  const from = monday(day), D = distOf({ kind, dist });
  if (D > 43000 && level < 2) return { problem: "That is a very long way for a first plan. Train for a half marathon or a marathon first, then come back for this one." };
  const start = Math.max(LONGEST[level], longest ? Math.min(longest / MI, 14) : 0); let n = 8, name;
  if (race) { const off = isDay(race) ? between(day, race) : 0; if (off < 14 || off > 210) return { problem: "Pick a day between 2 and 30 weeks from now, or leave it empty." }; }
  // No day of their own: as many weeks as the distance needs, and it ends on the distance itself.
  else if (D) { const top = peakOf(D, level); while (n < 30 && Math.max(...longs(n - 1, start, top, taperOf(D))) < top - .05) n++; race = addDays(from, n * 7 - 1); name = "Your " + (what || PLANS[kind].what); }
  if (race) n = Math.round(between(from, monday(race)) / 7) + 1;
  const week = runPlan({ kind }) ? undefined : weekOf({ kind, acts, level, days, care }), far = week && !race && big && week.find((s) => s.top);
  // A long ride, hike or swim takes as many weeks as its longest session needs to get there.
  if (far) while (n < 30 && (Math.max(far.min + 5 * (n - 2), far.min * Math.pow(1.1, n - 2)) < far.top || (n < 12 && acts.some((a) => a.reach)))) n++;
  const lay = (r) => weeksOf({ kind, dist: D, race: r, level, days, u, from, n: r ? Math.round(between(from, monday(r)) / 7) + 1 : n, start, week, cap, name }).filter((s) => s.day >= day), list = lay(race);
  // A race needs its long runs first: over 60% of a short one, about half of a long one. Without the weeks for that there is no plan, only a day that works.
  if (D) {
    const ready = (l) => Math.max(0, ...l.filter((s) => isRun(s.type) && s.type !== "race").map((s) => s.dist)) >= D * (D <= 10500 ? .6 : .48), name1 = aRace(what || PLANS[kind].what || "race that long");
    if (!ready(list)) { let off = race ? between(day, race) + 1 : 211; while (off <= 210 && !ready(lay(addDays(day, off)))) off++; return { problem: off > 210 ? `${name1[0].toUpperCase() + name1.slice(1)} is further than this page can get you ready for. Start with a shorter one.` : `That day is too soon to get ready for ${name1}. Pick ${fmt.day(addDays(day, off))} or later, or a shorter race.` }; }
  }
  return { plan: { goal: goal || PLANS[kind].name, kind, what: D ? what || PLANS[kind].what : "", dist: D, race: race || null, start: from, weeks: n, level, days, ...(week ? { week, ...(cap ? { cap } : {}) } : {}), ...(lifts && lifts.length ? { lifts } : {}), ...(care ? { care: true } : {}), ...(thin ? { thin: true } : {}), next: list.length + 1, sessions: list.map((s, i) => ({ id: "s-" + (i + 1), ...s })) } };
}
/** Puts another week under the rest of a plan: what the Training Partner wrote for a goal. Today and the days behind stay. */
export function fitPlan(p, week, u, day) {
  const out = clone(p), stay = out.sessions.filter((s) => s.day < day || s.st || s.state === "done").map((s) => { delete s.now; return s; }), taken = new Set(stay.map((s) => s.day)), from = monday(day), gone = Math.round(between(p.start, from) / 7);
  const list = mixOf({ week, cap: p.cap, race: p.race, from, n: p.weeks - gone, first: gone }).filter((s) => s.day >= day && !taken.has(s.day)).map((s) => ({ id: "s-" + out.next++, ...s }));
  return { ...out, kind: "own", what: "", dist: 0, week, sessions: stay.concat(list).sort((a, b) => a.day.localeCompare(b.day)) };
}
/** What Undo puts back. */
export const stepBack = (p) => clone({ sessions: p.sessions, note: p.note, kind: p.kind, what: p.what, dist: p.dist, week: p.week, bent: p.bent });

/* ── Strength ──
   Two days that take turns, so the whole body gets its share: legs, a push, a pull and the middle on each. Two sets in
   the first two weeks and in an easier one, else three. What a goal names (a pull-up, a bench press) comes first. */
const MOVES = {
  Squat: { how: "Sit back to a chair, then stand up." }, "Push-up": { how: "Hands on a counter. Lower is harder: a bench, then the floor." }, Row: { how: "Lean forward, back flat, and pull the weight to your ribs." }, Plank: { how: "On your elbows, straight from head to heels.", sec: 20 },
  "Hip hinge": { how: "Push your hips back, back flat, the weight close to your legs." }, "Overhead press": { how: "Press from your shoulders until your arms are straight." }, "Step-up": { how: "Step onto a stair and stand up on it. Count one side, then the other." }, Pulldown: { how: "Pull a band or a cable down to your chest." }, "Side plank": { how: "On one elbow, hips up. Both sides.", sec: 15 },
  "Slow pull-up": { how: "Step up to the top, then take 3 to 5 seconds to come down.", reps: 3 }, "Band pull-up": { how: "A band under your feet or knees helps you up.", reps: 5 }, "Bench press": { how: "Lower the weight to your chest, then press it up." }, Deadlift: { how: "Push your hips back, back flat, the weight close to your legs." },
};
const DAYS2 = [["Squat", "Push-up", "Row", "Plank"], ["Hip hinge", "Overhead press", "Step-up", "Pulldown", "Side plank"]], FIRST = { "Pull-up": ["Slow pull-up", "Band pull-up"], Plank: ["Plank", "Side plank"] };
/** What a strength day holds: { turn: 0 or 1, sets, easy, ex: [{ ex, how, sec, reps }] }. */
export function liftsOf(p, s) {
  const turn = Math.max(0, p.sessions.filter((x) => x.type === "strength").findIndex((x) => x.id === s.id)) % 2, w = Math.floor(between(p.start, s.day) / 7), easy = w % 4 === 3;
  const own = (p.week || []).find((x) => x.ex && x.name === s.name), names = own ? own.ex : [...new Set((p.lifts || []).flatMap((x) => FIRST[x] || [x]).concat(DAYS2[turn]))].slice(0, 5);
  return { turn, own: !!own, sets: w < 2 || easy ? 2 : 3, easy, ex: names.map((ex) => ({ ex, reps: p.level < 2 ? 10 : 8, ...MOVES[ex] })) };
}
/** Bends the plan after missed days. Keeps what was done, and one step back (prev). */
export function bendPlan(p, why, u, day) {
  const out = clone(p), next = addDays(monday(day), 7), end = p.race || addDays(p.start, p.weeks * 7 - 1);
  out.prev = stepBack(p);
  const set = (s) => { delete s.now; return s; }, past = out.sessions.filter((s) => s.day < day).map(set);
  for (const s of past) if (!s.st && s.state === "open" && s.day >= addDays(day, -21)) s.st = "skip";
  let rest = out.sessions.filter((s) => s.day >= day);
  if (why !== "busy") {
    const soft = why === "ill" ? .5 : .7, done = past.filter((s) => s.type === "long" && s.state === "done" && s.day >= addDays(day, -28)).map((s) => s.dist), start = Math.max(1, (done.length ? Math.max(...done) : LONGEST[p.level] * MI) / MI * (why === "ill" ? .6 : .75));
    const now = rest.filter((s) => s.day < next).flatMap((s) => (s.st || s.type === "race" || s.state === "done" ? [s] : ["cardio", "practice"].includes(s.type) ? [{ ...s, min: five(s.min * soft) }] : s.type === "strength" ? (why === "ill" ? [] : [s]) : [{ ...s, type: s.type === "long" && why === "week" ? "long" : "easy", dist: half(s.dist / MI * soft, u) }]));
    const n = Math.round(between(next, monday(end)) / 7) + 1;
    const later = n > 1 || (n === 1 && !p.race) ? weeksOf({ kind: p.kind, dist: p.dist, week: p.week, cap: p.cap, name: (p.sessions.find((s) => s.type === "race") || {}).name, race: p.race, level: p.level, days: p.days, u, from: next, n, start, share: soft, gentle: why === "ill", first: runPlan(p) ? 2 : Math.max(0, p.weeks - n - 2) }) : rest.filter((s) => s.day >= next);
    rest = now.concat(later.map((s) => (s.id ? s : { id: "s-" + out.next++, ...s })));
  }
  if (why !== "busy") out.bent = monday(day);
  out.sessions = past.concat(rest).sort((a, b) => a.day.localeCompare(b.day)); out.note = { text: LIFE[why], on: day };
  return out;
}

/* ── What the runs say: times, estimates, load, streak ── */
/** Does a workout count for a session? Cardio takes anything that moves them, once it is more than half as long. Practice
    takes its own kind; one that no file has a kind for takes any workout without a kind. */
const counts = (s, w) => (s.type === "strength" ? w.kind === "strength" : s.type === "cardio" ? (MOVING.includes(w.kind) || w.kind === "other") && (!w.dur || w.dur / 60 >= s.min * .6) : s.type === "practice" ? w.kind === s.act || (s.act === "other" && w.kind === "yoga") : w.kind === "run");
/** A run's time over a distance: its own time when it was that far (GPS is never exact), at its pace when it was longer. */
function timeOver(w, D) {
  if (w.kind !== "run" || !w.dur || !w.dist || w.dist < D * .985 || w.dist > D * 1.6) return null;
  return Math.round(w.dist <= D * 1.025 ? w.dur : w.dur * D / w.dist);
}
const bestMile = (w) => { const m = w.splits && w.splits.mi; if (!m || !w.dist) return null; const whole = m.slice(0, Math.floor(w.dist / MI + .02)); return whole.length ? Math.min(...whole) : null; };
/** The shortest run that says something about a distance. A marathon asks for ten miles. */
const needRun = (D) => (D > FAR ? 16000 : Math.max(2900, D * .2));
/** The finish time a run points to at another distance (Riegel's formula; most people slow down more over a marathon), from the best run of the six weeks before a day. */
function estimateOn(runs, D, day) {
  let best = null; const from = addDays(day, -42);
  for (const w of runs) { if (w.day > day || w.day < from || w.dist < needRun(D) || w.dist > D * 2.2) continue; const t = w.dur * Math.pow(D / w.dist, D > FAR ? 1.15 : 1.06); if (!best || t < best.t) best = { t: Math.round(t), run: w.id, day: w.day }; }
  return best;
}
export function parseGoal(text, u) {
  const t = String(text || "").trim(), far = { "5k": 5000, "10k": 10000, mile: MI, "1 mile": MI, "half marathon": 21097.5, half: 21097.5, marathon: 42195 };
  const D = (s) => { const k = s.toLowerCase().replace(/\s+/g, " "); if (far[k]) return far[k]; const m = /^(\d+(?:[.,]\d+)?) ?(k|km|kilometers?|mi|miles?)$/.exec(k); return m ? parseFloat(m[1].replace(",", ".")) * (m[2][0] === "k" ? 1000 : MI) : 0; };
  let m = /^(?:run )?(?:an? |my )?(5k|10k|half marathon|half|marathon|1 mile|mile|\d+(?:[.,]\d+)? ?(?:km?|mi|miles?|kilometers?)) (?:under|in|sub|below|faster than|in under) (\d{1,3})(?::(\d\d))?(?::(\d\d))?(?: ?(?:min|mins|minutes))?$/i.exec(t);
  if (m) { const d = D(m[1]), a = +m[2], b = m[3] == null ? null : +m[3], c = m[4] == null ? null : +m[4], sec = c != null ? a * 3600 + b * 60 + c : b != null ? (a <= 3 && d >= 8000 ? a * 3600 + b * 60 : a * 60 + b) : a * 60; if (d && sec > 60) return { kind: "time", dist: Math.round(d), sec }; }
  m = /^run (\d+(?:[.,]\d+)? ?(?:km?|mi|miles?|kilometers?|k)|5k|10k|half marathon|marathon)\b/i.exec(t);
  if (m && D(m[1])) return { kind: "far", dist: Math.round(D(m[1])) };
  m = /^(.{2,30}?) (\d{1,4}(?:[.,]\d+)?) ?(lbs?|pounds?|kg)\b(?:.*?(?:for|x|×) ?(\d{1,2}))?/i.exec(t);
  if (m) return { kind: "lift", ex: m[1].trim(), kg: +(parseFloat(m[2].replace(",", ".")) * (/^k/i.test(m[3]) ? 1 : LB)).toFixed(3), reps: m[4] ? +m[4] : 1 };
  return { kind: "own" };
}
function deriveGoals(l, day) {
  const u = l.settings.units, order = l.workouts.slice().sort((a, b) => String(a.start || a.day).localeCompare(String(b.start || b.day)));
  for (const g of l.goals) {
    let hit = null, best = null, say = "";
    for (const w of order) {
      let v = null, ok = false;
      if (g.kind === "time") { v = timeOver(w, g.dist); ok = v != null && v < g.sec; if (v != null && (best == null || v < best)) best = v; }
      if (g.kind === "far" && w.kind === "run" && w.dist) { v = w.dist; ok = v >= g.dist * .985; if (best == null || v > best) best = v; }
      if (g.kind === "lift") for (const s of w.sets || []) if (s.ex.toLowerCase() === g.ex.toLowerCase() && s.reps >= g.reps) { v = s.kg; if (best == null || v > best) best = v; if (v >= g.kg - .3) ok = true; }
      if (ok && !hit) hit = { on: w.day, v: best };
    }
    const p = l.plan;
    if (hit) say = g.kind === "time" ? `Done ${fmt.day(hit.on)}, in ${fmt.dur(hit.v)}` : `Done ${fmt.day(hit.on)}`;
    else if (g.tick) say = `Done ${fmt.day(g.tick)}`;
    else if (g.kind === "time" && best != null) { const s = best - g.sec + 1; say = s < 60 ? `${s} second${s === 1 ? "" : "s"} to go` : `${fmt.dur(s)} to go`; }
    else if (g.kind === "far" && best != null) say = `${fmt.dist(best, u)} so far`;
    else if (g.kind === "lift" && best != null) say = `${fmt.weight(g.kg - best, u)} to go`;
    else if (g.kind === "time" && p && p.race && p.race >= day && Math.abs(distOf(p) - g.dist) < 100) say = `Race day, ${fmt.day(p.race)}`;
    g.now = { done: !!(hit || g.tick), auto: !!hit, say, share: hit || g.tick ? 1 : best == null ? 0 : Math.max(.03, Math.min(.98, g.kind === "time" ? g.sec / best : best / (g.kind === "far" ? g.dist : g.kg))) };
  }
  l.goals.sort((a, b) => b.now.done - a.now.done);
}
/** The plan laid beside what was really done: a run or a gym session on the day, or a day either side, counts for it.
    Race day counts only for a run of its own day and length. */
function derivePlan(l, day) {
  const p = l.plan, u = l.settings.units; if (!p) return;
  p.goal = p.goal || PLANS[p.kind].name; p.dist = distOf(p); p.what = p.what || PLANS[p.kind].what || "";
  const by = new Map(l.workouts.map((w) => [w.id, w])), used = new Set(), ran = l.workouts;
  for (const s of p.sessions) { delete s.workout; delete s.state; if (s.st === "skip" || s.st === "no") continue; const w = ran.find((x) => x.plan === s.id && !used.has(x.id)); if (w) { s.workout = w.id; used.add(w.id); } }
  for (const span of [0, 1]) for (const s of p.sessions) {
    if (s.workout || s.st === "skip" || s.st === "no" || s.day > day) continue;
    const w = ran.find((x) => !used.has(x.id) && !x.plan && counts(s, x) && Math.abs(between(x.day, s.day)) <= (s.type === "race" ? 0 : span) && x.day <= day && (s.type !== "race" || x.dist >= s.dist * .9)); if (w) { s.workout = w.id; used.add(w.id); }
  }
  const pace = paceOf(l, day), mix = !runPlan(p), D = distOf(p);
  for (const s of p.sessions) {
    s.state = s.st === "skip" ? "skip" : s.st === "done" || s.workout ? "done" : s.day < day ? "open" : "";
    const w = by.get(s.workout); s.ran = s.state === "done" ? (w && w.dist) || s.dist || 0 : 0;
    s.min = !isRun(s.type) ? s.min || 40 : Math.round(s.dist * pace * ({ tempo: .94, intervals: .96, long: 1.03, race: .92 }[s.type] || 1) / 60);
  }
  const at = Math.floor(between(p.start, day) / 7), weeks = [];
  for (let i = 0; i < p.weeks; i++) {
    const from = addDays(p.start, i * 7), to = addDays(from, 6), ss = p.sessions.filter((s) => s.day >= from && s.day <= to), runs = ss.filter((s) => isRun(s.type));
    const extra = l.workouts.filter((w) => w.kind === "run" && w.day >= from && w.day <= to && !used.has(w.id)).reduce((a, w) => a + (w.dist || 0), 0);
    weeks.push({ from, to, planned: runs.reduce((a, s) => a + s.dist, 0), ran: ss.reduce((a, s) => a + (isRun(s.type) ? s.ran : 0), 0) + extra, long: mix ? ss.reduce((a, s) => a + s.min, 0) : Math.max(0, ...runs.map((s) => s.dist)), done: ss.filter((s) => s.state === "done").length, of: ss.length });
  }
  // The longest run is one they did or still have ahead, never one that was missed.
  const most = Math.max(...weeks.slice(0, p.race ? -1 : undefined).map((w) => w.long), 0), top = mix ? most : Math.max(0, ...p.sessions.filter((s) => isRun(s.type) && s.type !== "race" && (s.state === "done" || !s.state)).map((s) => s.dist)); let high = 0, big = false;
  const ss1 = (w) => p.sessions.some((s) => s.type === "race" && s.name && s.day >= w.from);
  weeks.forEach((w, i) => { w.name = p.race && i === weeks.length - 1 ? (mix || !D ? "Easing off" : ss1(w) ? "The last week" : "Race week") : D && p.race && i === weeks.length - 2 && i ? "Easing off" : !i ? "Getting going" : w.long < high ? (p.bent && w.from >= p.bent ? "Building back" : "Easier week") : w.long === most && !big ? (big = true, "Biggest week") : w.long > high && i % 2 === 0 ? (mix ? "A bit more" : "Longest run yet") : "Building"; high = Math.max(high, w.long); });
  const last = p.race || addDays(p.start, p.weeks * 7 - 1);
  p.now = { mix, done: weeks.reduce((a, w) => a + w.done, 0), of: weeks.reduce((a, w) => a + w.of, 0), week: Math.max(0, Math.min(p.weeks - 1, at)), weeks, left: Math.max(0, between(day, last)), over: day > last || (p.race === day && p.sessions.some((s) => s.type === "race" && s.state === "done")), planned: weeks.reduce((a, w) => a + w.planned, 0), ran: weeks.reduce((a, w) => a + w.ran, 0), top, reach: D ? Math.min(1, top / D) : 1 };
}
/** Seconds a meter on an ordinary run: the middle pace of the last eight weeks, or a gentle guess for the level. */
function paceOf(l, day) {
  const v = l.workouts.filter((w) => w.kind === "run" && w.dist > 1500 && w.dur && w.day >= addDays(day, -56)).map((w) => w.dur / w.dist).sort((a, b) => a - b);
  return v.length >= 3 ? v[Math.floor(v.length / 2)] : EASY[l.plan ? l.plan.level : 2] * 60 / MI;
}
function deriveTraining(l, day) {
  const p = l.plan, felt = new Map(), byDay = {}, tick = [];
  if (p) for (const s of p.sessions) { if (s.workout) felt.set(s.workout, s); else if (s.state === "done") tick.push(s); }
  const add = (d, min, eff) => { const x = (byDay[d] = byDay[d] || { min: 0, load: 0 }); x.min += min; x.load += min * eff; };
  for (const w of l.workouts) { const s = felt.get(w.id), min = w.dur ? w.dur / 60 : w.kind === "strength" ? 40 : 0; add(w.day, min, s && s.felt ? FELT[s.felt] : s && s.act !== "yoga" ? EFFORT[s.type] : { run: 4, strength: 5, walk: 2, yoga: 2 }[w.kind] || 4); }
  for (const s of tick) add(s.day, s.min, s.felt ? FELT[s.felt] : s.act === "yoga" ? 2 : EFFORT[s.type]);
  const m0 = monday(day), week = (i) => Array.from({ length: 7 }, (_, d) => byDay[addDays(m0, i * 7 + d)] || null);
  const sum = (i) => Math.round(week(i).reduce((a, x) => a + (x ? x.load : 0), 0)), load = [];
  for (let i = -11; i <= 0; i++) { const four = [1, 2, 3, 4].map((k) => sum(i - k)), a = four.every((x) => x > 0) ? four.reduce((x, y) => x + y) / 4 : null; load.push({ from: addDays(m0, i * 7), v: sum(i), lo: a && Math.round(a * .8), hi: a && Math.round(a * 1.3) }); }
  const days = (i) => week(i).filter((x) => x && x.min >= 5).length; let streak = days(0) >= 2 ? 1 : 0;
  for (let i = -1; days(i) >= 2; i--) streak++;
  const ref = load[11].hi && (load[11].v > load[11].hi || wday(day) >= 5) ? load[11] : load[10], past = load.filter((x) => x.v).length;
  const D = (p && distOf(p)) || 10000, runs = l.workouts.filter((w) => w.kind === "run" && w.dist && w.dur && w.day <= day).slice().sort((a, b) => a.day.localeCompare(b.day)), est = estimateOn(runs, D, day), hist = [];
  if (est) for (const w of runs.filter((x) => x.day >= addDays(day, -120))) { const e = estimateOn(runs, D, w.day); if (e && e.run === w.id && (!hist.length || hist[hist.length - 1].t !== e.t)) hist.push({ day: w.day, t: e.t }); }
  l.train = {
    grid: Array.from({ length: 12 }, (_, i) => ({ from: addDays(m0, (i - 11) * 7), min: week(i - 11).map((x) => (x ? Math.round(x.min) : 0)) })),
    // A plan grows on purpose, and a few weeks say little about what is usual: neither is worth a warning.
    load, usual: past < 5 || !ref.hi ? null : ref.v > ref.hi ? (past < 8 || (p && !p.now.over) ? null : "over") : ref.v < ref.lo ? "under" : "in", streak,
    est: est && { dist: D, what: (p && p.what) || "10K", t: est.t, hi: Math.round(est.t * (D > FAR ? 1.1 : 1.05)), run: est.run, day: est.day, hist: hist.slice(-6) },
  };
}

/* ── The example ──
   One made-up person's three weeks, written around one week of their plan. It is moved by whole weeks to the week of
   today and cut off at today, so its Wednesday is always a Wednesday and nothing in it has a stale date. */
const SHIFT = /^(\d{4}-\d\d-\d\d)(T.*)?$/;
export function exampleFor(raw, day, hour = 12) {
  const by = between(monday(raw.asOf), monday(day)), move = (v) => { if (typeof v === "string") { const m = SHIFT.exec(v); return m ? addDays(m[1], by) + (m[2] || "") : v; } if (Array.isArray(v)) return v.map(move); return v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [SHIFT.test(k) ? move(k) : k, move(x)])) : v; };
  const l = move(raw), before = (x) => x.day < day; l.asOf = day;
  l.workouts = l.workouts.filter(before); l.days = Object.fromEntries(Object.entries(l.days).filter(([d]) => d <= day)); l.checks = Object.fromEntries(Object.entries(l.checks).filter(([d]) => d < day));
  for (const h of l.habits) h.done = h.done.filter((d) => d < day);
  for (const s of l.plan.sessions) if (s.day >= day) { delete s.st; delete s.felt; }
  l.food.entries = l.food.entries.filter((e) => before(e) || (e.day === day && (e.meal === "breakfast" || (e.meal === "lunch" && hour >= 12))));
  return l;
}
/** A saved example on a new day: today's example again, with whatever the person added to it. */
export function freshExample(l, raw, day, hour) {
  const e = exampleFor(raw, day, hour), mine = (x) => (x || []).filter((y) => y && y.mine === true);
  for (const k of ["workouts", "habits", "checkups", "questions", "goals"]) e[k] = (e[k] || []).concat(mine(l[k]));
  for (const [d, c] of Object.entries(l.checks || {})) if (c.mine) e.checks[d] = c;
  e.settings = { ...e.settings, units: (l.settings || {}).units || "mi", ...((l.settings || {}).times ? { times: l.settings.times } : {}), ...((l.settings || {}).tz ? { tz: l.settings.tz } : {}) };
  const f = l.food || {}; e.food.entries = e.food.entries.concat(mine(f.entries)); e.food.waiting = (e.food.waiting || []).concat(mine(f.waiting)); e.food.quiet = f.quiet === true;
  for (const k of ["goal", "prefs"]) if (f[k] && f[k].mine) e.food[k] = f[k];
  return e;
}
