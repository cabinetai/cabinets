// The Personal Assistant's helper: the one place the home's list is checked, counted and written.
// The page's server (main.mjs) and the agents (through ../assistant.mjs) both use it, so the page, the agents
// and the file never disagree. Every count, total, "due in" and "crept up" comes from here.
//
// One file, data/latest.json:
//   dates     household papers and the dates they hide (a renewal, an expiry, a term start)
//   subs      recurring charges found in the statements folder: new, crept up, gone
//   news      the person's own sites, and the stories read from them this morning
//   todo      the person's own tasks, each with an optional day; the Assistant's suggestions wait until accepted
//   projects  life projects (a trip, a move), each a short checklist whose steps can have a date
//   habits    up to five daily habits, with the days they were done
//   summary   the last morning summary: its day, when it was written, and the stories picked for it
// What the person changed by hand is listed in each item's `hand` and is never overwritten by an agent.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const fromEnv = process.env.CABINET_APP_DIR;
export const appDir = fromEnv && path.isAbsolute(fromEnv) ? fromEnv : path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const root = path.dirname(appDir);
export const dataDir = path.join(appDir, "data");
const FILE = path.join(dataDir, "latest.json");
export const STATEMENTS = path.join(root, "statements");
// The morning summaries: one page a day in Files, under Daily summaries. A record only: the home never reads them.
export const DAILY = path.join(root, "daily");

export const DAY = /^\d{4}-\d\d-\d\d$/;
export const HABITS_MAX = 5;
// The starters a project can begin from: a few sensible steps the person ticks, dates, changes or removes.
export const STARTERS = {
  trip: { name: "Trip", steps: ["Choose the dates", "Book the travel", "Book where to stay", "Check passports and documents", "Plan the first day", "Pack"] },
  move: { name: "Move", steps: ["Give notice on the old place", "Book the movers or a van", "Change your address with the bank and the post office", "Set up internet and power at the new place", "Pack room by room", "Hand back the old keys"] },
  purchase: { name: "Big purchase", steps: ["Set the budget", "Shortlist three options", "Compare reviews and prices", "Check the warranty and the return terms", "Buy it"] },
  gifts: { name: "Holiday gifts", steps: ["List the people", "Set a budget for each", "Pick a gift for each", "Order in time for delivery", "Wrap and label"] },
  blank: { name: "", steps: [] },
};
const DASH = /\s*[\u2013\u2014]\s*|\s+-\s+/g;

const pad = (n) => String(n).padStart(2, "0");
export const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => iso(new Date());
const utc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
export const addDays = (day, n) => new Date(utc(day) + n * 86400000).toISOString().slice(0, 10);
export const realDay = (s) => DAY.test(String(s || "")) && new Date(utc(s)).toISOString().slice(0, 10) === s;
export const monday = (day) => addDays(day, -((new Date(utc(day)).getUTCDay() + 6) % 7));
const cents = (n) => Math.round(Number(n) * 100);
// One line of plain text: no line breaks, a dash used as a break becomes a comma.
export const clean = (v, max = 160) => String(v == null ? "" : v).replace(/\s+/g, " ").replace(DASH, ", ").trim().slice(0, max);
// Where a record came from: a paper's file name or a mail's subject, kept as it is written (its dashes too), so it can be found again.
export const srcOf = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, 240);
export const slug = (s) => String(s || "").replace(/^\[DEMO\]\s*/, "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "item";
export function money(n, cur = "USD") {
  const d = Math.round(n * 100) % 100 ? 2 : 0;
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency: cur, minimumFractionDigits: d, maximumFractionDigits: d }).format(n); } catch { return `${Number(n).toFixed(d)} ${cur}`; }
}
function uniqueId(list, base) { let id = base, n = 2; while (list.some((x) => x.id === id)) id = base + "-" + n++; return id; }
const handSet = (x, f) => { x.hand = Array.from(new Set((x.hand || []).concat(f))); };
const isHand = (x, f) => (x.hand || []).includes(f);

export const hasList = () => fs.existsSync(FILE);
export const relFile = () => path.relative(root, FILE).split(path.sep).join("/");
export function empty() {
  return { person: {}, settings: { currency: "USD" }, dates: [], subs: { read: null, list: [] }, news: { sites: [], day: null, stories: [] }, todo: [], projects: [], habits: [] };
}
// The words for a list that is there but cannot be read. Nothing is written over it: the person's records may still be in it.
export const UNREADABLE = "Your saved list could not be read, so nothing was changed. Reload the page. If this keeps happening, ask your Assistant to check the saved list.";
const rowsOk = (v) => v == null || (Array.isArray(v) && v.every((x) => x && typeof x === "object" && !Array.isArray(x)));
const objOk = (v) => v == null || (typeof v === "object" && !Array.isArray(v));
// The list on disk. No file yet is an empty list. A file that is there but damaged (half written, not a list) throws:
// a save must never replace it with an empty list.
export function current() {
  const e = empty();
  let text;
  try { text = fs.readFileSync(FILE, "utf8"); } catch (err) { if (err && err.code === "ENOENT") return e; throw Object.assign(new Error(UNREADABLE), { code: "unreadable" }); }
  let l = null;
  try { l = JSON.parse(text); } catch { }
  if (!l || typeof l !== "object" || Array.isArray(l) || !["dates", "todo", "projects", "habits"].every((k) => rowsOk(l[k])) ||
      !["person", "settings", "subs", "news"].every((k) => objOk(l[k])) || (l.subs && !rowsOk(l.subs.list)) || (l.news && !(rowsOk(l.news.sites) && rowsOk(l.news.stories))))
    throw Object.assign(new Error(UNREADABLE), { code: "unreadable" });
  for (const k of Object.keys(e)) if (l[k] == null) l[k] = e[k];
  l.settings = Object.assign(e.settings, l.settings); l.subs = Object.assign(e.subs, l.subs); l.news = Object.assign(e.news, l.news);
  return l;
}
// The cabinet can start on a made-up person: the name carries [DEMO]. That list is the example, never the person's own.
export const isExample = (l) => /^\[DEMO\]/.test(String((l && l.person && l.person.name) || ""));
// Leaving the example: an empty list of the person's own, in the same currency. Example and own are never mixed.
export function own(l) { const e = empty(); if (l && l.settings && /^[A-Z]{3}$/.test(l.settings.currency || "")) e.settings.currency = l.settings.currency; return e; }
export function commit(l) {
  fs.mkdirSync(dataDir, { recursive: true });
  l.generatedAt = new Date().toISOString();
  const tmp = FILE + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(l, null, 2) + "\n");
  fs.renameSync(tmp, FILE);
}

/* ── Subscriptions: what repeats, at what interval, and what changed ── */
// How often a charge comes, from the days between its charges; null when it does not repeat on a rhythm.
export function everyOf(charges) {
  if (charges.length < 2) return null;
  const gaps = [];
  for (let i = 1; i < charges.length; i++) gaps.push(daysBetween(charges[i - 1].on, charges[i].on));
  gaps.sort((a, b) => a - b);
  const mid = gaps[Math.floor(gaps.length / 2)];
  return mid >= 6 && mid <= 8 ? "week" : mid >= 26 && mid <= 35 ? "month" : mid >= 350 && mid <= 380 ? "year" : null;
}
const GAP = { week: 7, month: 30, year: 365 };
// The day the next charge is expected: a week, a calendar month or a calendar year after the last one.
function nextCharge(last, every) {
  if (every === "week") return addDays(last, 7);
  const d = new Date(utc(last));
  if (every === "month") d.setUTCMonth(d.getUTCMonth() + 1); else d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}
const PER_MONTH = { week: 52 / 12, month: 1, year: 1 / 12 };
// One subscription as the page shows it, from its charges and the person's mark.
function subView(s, through) {
  const ch = (s.charges || []).slice().sort((a, b) => a.on.localeCompare(b.on));
  const every = s.every || everyOf(ch);
  const last = ch[ch.length - 1] || null, first = ch[0] || null;
  const v = Object.assign({}, s, { charges: ch, every, amount: last ? last.amount : s.amount, last: last ? last.on : s.last, first: first ? first.on : s.first, count: ch.length });
  const was = ch.filter((c) => c.amount !== v.amount).map((c) => c.amount);
  v.from = was.length && ch[0].amount < v.amount ? ch[0].amount : null;
  v.next = every && v.last ? nextCharge(v.last, every) : null;
  let state = "active";
  if (s.mark && s.mark.kind === "cancelled") state = "cancelled";
  else if (s.mark && s.mark.kind === "ignore") state = "ignored";
  else if (through && every && v.last && daysBetween(v.last, through) > GAP[every] + 15) state = "gone";
  else if (v.from != null) state = "up";
  else if (through && v.first && daysBetween(v.first, through) <= 62) state = "new";
  v.state = state;
  // Needs a look: new or crept up, and not seen at this amount yet.
  const kept = s.mark && s.mark.kind === "keep" && s.mark.amount >= v.amount;
  v.look = (state === "new" || state === "up") && !kept;
  v.monthly = state === "active" || state === "new" || state === "up" ? Math.round(v.amount * (PER_MONTH[every] || 1) * 100) / 100 : 0;
  return v;
}

/* ── The whole list: checked, counted. Writes nothing. ── */
export function build(given, now = today()) {
  const l = JSON.parse(JSON.stringify(given || empty())), problems = [];
  l.asOf = now;
  const s = l.settings;
  // A list saved before meals or the job hunt were dropped still loads: those are left out on the next write.
  delete l.meals; delete s.count; delete s.target;
  delete l.jobs; delete s.jobHunt;
  if (!/^[A-Z]{3}$/.test(s.currency || "")) s.currency = "USD";
  // Dates: soonest first, then the ones handled, newest first.
  for (const d of l.dates) {
    if (!d.id || !clean(d.what) || !realDay(d.when)) problems.push(`${d.id || "a date"}: needs an id, what it is and a YYYY-MM-DD date`);
    d.in = realDay(d.when) ? daysBetween(now, d.when) : null;
  }
  l.dates.sort((a, b) => (!!a.done - !!b.done) || (a.done ? String(b.done.on).localeCompare(String(a.done.on)) : String(a.when).localeCompare(String(b.when))) || a.id.localeCompare(b.id));
  // Subscriptions: each one's state, and the monthly total in cents.
  const through = l.subs.read && l.subs.read.through;
  l.subs.list = (l.subs.list || []).map((x) => subView(x, through)).sort((a, b) => (b.look - a.look) || (rankSub(a) - rankSub(b)) || b.monthly - a.monthly || a.id.localeCompare(b.id));
  const live = l.subs.list.filter((x) => x.monthly > 0);
  l.subs.monthly = live.reduce((n, x) => n + cents(x.monthly), 0) / 100;
  l.subs.yearly = Math.round(l.subs.monthly * 12 * 100) / 100;
  l.subs.crept = l.subs.list.filter((x) => x.state === "up" && x.look).reduce((n, x) => n + cents((x.amount - x.from) * (PER_MONTH[x.every] || 1)), 0) / 100;
  // To-do: in day order, someday last; the order they were added within a day.
  for (const t of l.todo) {
    if (!t.id || !clean(t.what) || (t.day != null && !realDay(t.day))) problems.push(`${t.id || "a task"}: needs an id, what it is and a YYYY-MM-DD day or none`);
    t.late = !t.done && !t.state && t.day && realDay(t.day) && t.day < now ? daysBetween(t.day, now) : 0;
  }
  l.todo.sort((a, b) => String(a.day || "~").localeCompare(String(b.day || "~")));
  // Habits: today's tick, the streak (a day not ticked yet today does not break it), the last 14 days.
  if (l.habits.length > HABITS_MAX) problems.push(`${HABITS_MAX} habits at most`);
  for (const h of l.habits) {
    if (!h.id || !clean(h.name)) problems.push(`${h.id || "a habit"}: needs an id and a name`);
    const on = new Set((h.ticks || []).filter((d) => realDay(d) && d <= now));
    h.ticks = Array.from(on).sort().filter((d) => d >= addDays(now, -90));
    h.today = on.has(now);
    let n = 0, d = h.today ? now : addDays(now, -1);
    while (on.has(d)) { n++; d = addDays(d, -1); }
    h.streak = n;
    h.days = []; for (let i = 13; i >= 0; i--) h.days.push(on.has(addDays(now, -i)) ? 1 : 0);
  }
  // Projects: open first, then the finished ones; each step's place in the list is the person's.
  for (const p of l.projects) {
    if (!p.id || !clean(p.name) || (p.when && !realDay(p.when))) problems.push(`${p.id || "a project"}: needs an id, a name and a YYYY-MM-DD date or none`);
    p.steps = (p.steps || []).filter((s) => s && s.id && clean(s.what));
    for (const s of p.steps) if (s.day != null && !realDay(s.day)) problems.push(`${p.id}/${s.id}: the step's day must be YYYY-MM-DD`);
    p.doneN = p.steps.filter((s) => s.done).length;
    const open = p.steps.filter((s) => !s.done), dated = open.filter((s) => s.day).sort((a, b) => a.day.localeCompare(b.day));
    p.next = dated[0] || open[0] || null;
  }
  l.projects.sort((a, b) => (!!a.archived - !!b.archived) || String(a.when || "~").localeCompare(String(b.when || "~")));
  if (l.summary != null && !(typeof l.summary === "object" && !Array.isArray(l.summary) && realDay(l.summary.day))) delete l.summary;
  l.stats = { coming: coming(l, now), todo: { start: monday(now), end: addDays(monday(now), 6) } };
  l.stats.today = todayOf(l, now);
  return { l, problems };
}
const rankSub = (x) => ({ up: 0, new: 1, active: 2, gone: 3, cancelled: 4, ignored: 5 })[x.state];

// The next 14 days, today first: dates due, charges expected, tasks and steps. The hero's panel.
export function coming(l, now) {
  const end = addDays(now, 13), items = [];
  for (const d of l.dates) if (!d.done && d.when >= now && d.when <= end) items.push({ day: d.when, kind: "date", id: d.id, label: d.what, who: d.who || "" });
  for (const x of l.subs.list) if (x.monthly > 0 && x.next && x.next >= now && x.next <= end) items.push({ day: x.next, kind: "charge", id: x.id, label: x.name, amount: x.amount });
  for (const t of l.todo || []) if (!t.done && !t.state && t.day && t.day >= now && t.day <= end) items.push({ day: t.day, kind: "task", id: t.id, label: t.what });
  for (const p of l.projects || []) if (!p.archived) for (const s of p.steps || []) if (!s.done && s.day && s.day >= now && s.day <= end) items.push({ day: s.day, kind: "step", id: p.id + "/" + s.id, label: s.what, project: p.name });
  items.sort((a, b) => a.day.localeCompare(b.day) || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
  const days = [];
  for (let i = 0; i < 14; i++) { const day = addDays(now, i); days.push({ day, items: items.filter((x) => x.day === day) }); }
  const charges = items.filter((x) => x.kind === "charge").reduce((n, x) => n + cents(x.amount), 0) / 100;
  return { from: now, to: end, days, count: items.length, charges, next: items.find((x) => x.kind === "date") || items[0] || null };
}

/* ── Today: what the morning summary and the home's Today box show. The page draws stats.today; the summary
   command writes the same lists as a page in daily/. ── */
// Due: open tasks for today or late (the page's "today's list"), dates in the next 3 days. Payments: charges expected in
// the next 7 days, and every subscription that went up or is new. Waiting: suggested tasks, and the cancellations
// waiting for the person's OK in the chat (the page's waitingInChat).
export function todayOf(l, now) {
  const end = addDays(now, 6);
  const tasks = l.todo.filter((t) => !t.done && !t.state && t.day && realDay(t.day) && t.day <= now).map((t) => ({ id: t.id, what: t.what, day: t.day, late: t.late || 0 }));
  const dates = l.dates.filter((d) => !d.done && d.in != null && d.in >= 0 && d.in <= 3).map((d) => ({ id: d.id, what: d.what, when: d.when, in: d.in, who: d.who || "" }));
  const payments = l.subs.list.filter((x) => x.monthly > 0 && x.next && x.next >= now && x.next <= end)
    .sort((a, b) => a.next.localeCompare(b.next) || a.id.localeCompare(b.id)).map((x) => ({ id: x.id, name: x.name, amount: x.amount, day: x.next }));
  const changed = l.subs.list.filter((x) => x.look).map((x) => ({ id: x.id, name: x.name, state: x.state, amount: x.amount, from: x.from, every: x.every }));
  const suggested = l.todo.filter((t) => t.state === "suggested").map((t) => ({ id: t.id, what: t.what, day: t.day || null }));
  const asked = l.subs.list.filter((x) => x.asked).map((x) => ({ id: x.id, name: x.name }));
  return { day: now, tasks, dates, payments, total: payments.reduce((n, x) => n + cents(x.amount), 0) / 100, changed, suggested, asked };
}
const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const wd = (day) => WEEKDAY[new Date(utc(day)).getUTCDay()];
// "Tuesday, Dec 1": the page's title.
export const dayTitle = (day) => `${wd(day)}, ${MONTH[+day.slice(5, 7) - 1]} ${+day.slice(8, 10)}`;
const dayWord = (day, now) => { const n = daysBetween(now, day); return n === 0 ? "today" : n === 1 ? "tomorrow" : wd(day).slice(0, 3); };
export const clock = (d) => `${d.getHours() % 12 || 12}:${pad(d.getMinutes())} ${d.getHours() < 12 ? "AM" : "PM"}`;
const undemo = (v) => String(v == null ? "" : v).replace(/^\[DEMO\]\s*/, "");
const mdText = (v) => undemo(v).replace(/([\\`*_[\]<>])/g, "\\$1");
const EVERY = { week: "a week", month: "a month", year: "a year" };
// The page in daily/, from the list and the stories picked. Plain lines, newest facts only, no section that is empty.
export function summaryPage(l, now, at, created) {
  const t = l.stats.today, cur = l.settings.currency, out = [];
  const section = (title, lines) => { if (lines.length) out.push("", "## " + title, "", ...lines.map((x) => "- " + x)); };
  section("Today", [
    ...t.tasks.map((x) => mdText(x.what) + (x.late ? ", was due " + wd(x.day).slice(0, 3) : "")),
    ...t.dates.map((x) => mdText(x.what) + ", " + dayWord(x.when, now) + (x.who ? ", " + mdText(x.who) : "")),
  ]);
  section("Payments this week", [
    ...t.payments.map((x) => mdText(x.name) + ", " + money(x.amount, cur) + ", " + dayWord(x.day, now)),
    ...(t.payments.length > 1 ? ["**" + money(t.total, cur) + "** in all"] : []),
    ...t.changed.map((x) => mdText(x.name) + (x.state === "up" ? " went up to " + money(x.amount, cur) + " " + (EVERY[x.every] || "") + ", was " + money(x.from, cur) : " is new, " + money(x.amount, cur) + " " + (EVERY[x.every] || "")).trimEnd()),
  ]);
  section("Waiting for you", [
    ...t.suggested.map((x) => "Suggested task: " + mdText(x.what)),
    ...t.asked.map((x) => "Cancelling " + mdText(x.name) + ": the email waits for your OK in the chat"),
  ]);
  const n = l.summary && l.summary.news;
  if (n && n.state === "read") section("Top news", n.stories.map((x) => `[${mdText(x.title)}](${x.url}), ${x.site}${x.note ? ". " + mdText(x.note) : ""}`));
  else if (n && n.state === "unread") out.push("", "## Top news", "", "News could not be read today.");
  if (!out.length) out.push("", "Nothing needs you today.");
  const title = dayTitle(now);
  return ["---", `title: ${title}`, `created: '${created || at.toISOString()}'`, `modified: '${at.toISOString()}'`, "tags: [daily-summary]",
    // Newest first in Files: the order is the day, counted down.
    `order: ${-Number(now.replace(/-/g, ""))}`, "---", `# ${title}`, ...out, "", `Written at ${clock(at)} from your saved list.`, ""].join("\n");
}
// The stories picked for the summary: 1 to 3, each from this morning's edition, by its link or its id.
export function pickStories(l, picks, now) {
  const list = Array.isArray(picks) ? picks : picks && Array.isArray(picks.stories) ? picks.stories : null;
  if (!list || !list.length) return { error: "Give the stories as { \"stories\": [\"<link>\", ...] }, 2 or 3 of them." };
  if (l.news.day !== now || !l.news.stories.length) return { error: "This morning's edition is not saved. Run news first, or run summary without --news." };
  if (list.length > 3) return { error: "Pick 2 or 3 stories, not " + list.length + "." };
  const out = [];
  for (const p of list) {
    const key = typeof p === "string" ? p.trim() : String((p && (p.url || p.id)) || "").trim();
    const s = l.news.stories.find((x) => x.url === key || x.id === key);
    if (!s) return { error: (key || "a story") + " is not in this morning's edition. Pick from the stories news saved." };
    if (!out.includes(s)) out.push(s);
  }
  return { stories: out.map((s) => ({ title: s.title, url: s.url, site: s.site, note: s.note || "" })) };
}
// Writes today's page (a second run the same day writes over it) and keeps the summary's day and stories in the list.
export function writeSummary(l, picks, now = today(), at = new Date()) {
  let news;
  if (picks !== undefined) { const r = pickStories(l, picks, now); if (r.error) return r; news = { state: "read", stories: r.stories }; }
  else news = { state: l.news.sites.length ? "unread" : "none", stories: [] };
  const rel = "daily/" + now + ".md", file = path.join(DAILY, now + ".md");
  l.summary = { day: now, at: at.toISOString(), page: rel, news };
  const { l: next, problems } = build(l, now);
  if (problems.length) return { error: "the list could not be written: " + problems.join("; ") };
  let created = null;
  try { const m = /^created: '([^']+)'/m.exec(fs.readFileSync(file, "utf8")); if (m) created = m[1]; } catch { }
  const text = summaryPage(next, now, at, created);
  fs.mkdirSync(DAILY, { recursive: true });
  const tmp = file + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, text); fs.renameSync(tmp, file);
  commit(next);
  return { l: next, text, rel };
}

export function save(l, now = today()) {
  const { l: next, problems } = build(l, now);
  if (problems.length) return { problems };
  commit(next);
  return { l: next, problems };
}

/* ── Dates ── */
export function addDate(l, raw, by, now = today()) {
  const what = clean(raw.what, 90), when = String(raw.when || "");
  if (!what) return { error: "Say what it is, like: Car insurance renews." };
  if (!realDay(when)) return { error: "The date must be a real day, YYYY-MM-DD." };
  const d = { id: uniqueId(l.dates, slug(what)), what, when, who: clean(raw.who, 40), note: clean(raw.note, 160), source: srcOf(raw.source), by, added: now };
  if (by === "hand") d.hand = ["what", "when", "who"];
  l.dates.push(d);
  return { item: d };
}
export function dateDone(l, id, undo, by, now = today()) {
  const d = l.dates.find((x) => x.id === id); if (!d) return { missing: true };
  if (undo) { if (!d.done) return { error: "That date is not marked done." }; delete d.done; }
  else { if (d.done) return { note: "already handled" }; d.done = { on: now, by }; }
  if (by === "hand") handSet(d, "done");
  return { item: d };
}
export function dateEdit(l, id, b, by) {
  const d = l.dates.find((x) => x.id === id); if (!d) return { missing: true };
  if ("when" in b) { if (!realDay(b.when)) return { error: "The date must be a real day, YYYY-MM-DD." }; d.when = b.when; if (by === "hand") handSet(d, "when"); }
  if ("what" in b) { const w = clean(b.what, 90); if (!w) return { error: "Say what it is." }; d.what = w; if (by === "hand") handSet(d, "what"); }
  if ("who" in b) { d.who = clean(b.who, 40); if (by === "hand") handSet(d, "who"); }
  return { item: d };
}
export function dateRemove(l, id) {
  const i = l.dates.findIndex((x) => x.id === id); if (i < 0) return { missing: true };
  l.dates.splice(i, 1); return {};
}
// An agent's dates, read from papers: added, or updated where the person has not changed the field by hand.
export function upsertDates(l, list, now = today()) {
  const out = { added: 0, updated: 0, kept: [], problems: [] };
  for (const raw of Array.isArray(list) ? list : []) {
    const what = clean(raw.what, 90), when = String(raw.when || "");
    if (!what || !realDay(when)) { out.problems.push(`${what || "a date"}: needs what it is and a YYYY-MM-DD date`); continue; }
    const id = raw.id ? String(raw.id) : slug(what), src = srcOf(raw.source);
    // The same date read again is one date: by its id, or by the same paper and the same day when the words differ.
    const d = l.dates.find((x) => x.id === id) || (raw.id ? null : l.dates.find((x) => src && x.source === src && x.when === when));
    if (!d) { l.dates.push({ id: uniqueId(l.dates, id), what, when, who: clean(raw.who, 40), note: clean(raw.note, 160), source: srcOf(raw.source), by: "agent", added: now }); out.added++; continue; }
    const want = { what, when, who: clean(raw.who, 40), note: clean(raw.note, 160), source: srcOf(raw.source) };
    for (const [f, v] of Object.entries(want)) {
      if (!v || d[f] === v) continue;
      if (isHand(d, f)) { out.kept.push(`${d.what}: ${f} you changed by hand`); continue; }
      d[f] = v;
    }
    out.updated++;
  }
  return out;
}

/* ── To-do: the person's own tasks, and the ones the Assistant suggests ── */
const dayOrNone = (v) => (v == null || v === "" ? null : String(v));
export function taskAdd(l, raw, by, now = today()) {
  const what = clean(raw.what, 90), day = dayOrNone(raw.day);
  if (!what) return { error: "Type the task, like: Call the plumber." };
  if (day && !realDay(day)) return { error: "The day must be a real day, YYYY-MM-DD, or none for someday." };
  const t = { id: uniqueId(l.todo, slug(what)), what, day, by, added: now };
  if (by === "hand") t.hand = ["what", "day"];
  l.todo.push(t); return { item: t };
}
const taskOf = (l, id) => l.todo.find((x) => x.id === id);
export function taskDone(l, id, undo, now = today()) {
  const t = taskOf(l, id); if (!t) return { missing: true };
  if (t.state) return { error: "Add it to your list first." };
  if (undo) { if (!t.done) return { error: "That task is not ticked." }; delete t.done; }
  else { if (t.done) return { note: "already done" }; t.done = { on: now }; }
  return { item: t };
}
export function taskMove(l, id, raw, by) {
  const t = taskOf(l, id); if (!t) return { missing: true };
  if (t.state === "dismissed") return { error: "You said no to that one." };
  const day = dayOrNone(raw); if (day && !realDay(day)) return { error: "The day must be a real day, YYYY-MM-DD, or none for someday." };
  t.day = day; if (by === "hand") handSet(t, "day");
  return { item: t };
}
export function taskRemove(l, id) { const i = l.todo.findIndex((x) => x.id === id); if (i < 0) return { missing: true }; l.todo.splice(i, 1); return {}; }
// A suggestion joins the list only when the person accepts it; "No thanks" keeps it out, even if suggested again.
export function taskAccept(l, id, now = today()) {
  const t = taskOf(l, id); if (!t) return { missing: true };
  if (t.state !== "suggested") return { error: "That task is not waiting for you to accept it." };
  delete t.state; t.accepted = now; return { item: t };
}
export function taskDismiss(l, id, now = today()) {
  const t = taskOf(l, id); if (!t) return { missing: true };
  if (t.state !== "suggested") return { error: "That task is not waiting for you to accept it." };
  t.state = "dismissed"; t.dismissed = now; return { item: t };
}
// The Assistant's suggestions from papers and emails: each names where it came from, and quotes it.
export function suggestTasks(l, list, now = today()) {
  const out = { added: 0, updated: 0, kept: [], problems: [] };
  for (const raw of Array.isArray(list) ? list : []) {
    const what = clean(raw.what, 90), day = dayOrNone(raw.day), source = srcOf(raw.source), quote = clean(raw.quote, 200);
    if (!what || (day && !realDay(day)) || !source) { out.problems.push(`${what || "a task"}: needs what to do, the paper or email it came from (source), and a YYYY-MM-DD day or none`); continue; }
    const id = raw.id ? String(raw.id) : slug(what), t = taskOf(l, id);
    if (!t) { l.todo.push({ id: uniqueId(l.todo, id), what, day, source, quote, state: "suggested", by: "agent", added: now }); out.added++; continue; }
    if (t.state === "dismissed") { out.kept.push(`${t.what}: the person said no thanks`); continue; }
    for (const [f, v] of Object.entries({ what, day, source, quote })) {
      if (v == null || v === "" || t[f] === v) continue;
      if (isHand(t, f)) { out.kept.push(`${t.what}: ${f === "day" ? "the day" : f} you changed by hand`); continue; }
      t[f] = v;
    }
    out.updated++;
  }
  return out;
}

/* ── Habits: up to five, ticked once a day ── */
const habitOf = (l, id) => l.habits.find((x) => x.id === id);
export function habitAdd(l, name, now = today()) {
  const n = clean(name, 40); if (!n) return { error: "Name the habit, like: Walk 20 minutes." };
  if (l.habits.some((h) => slug(h.name) === slug(n))) return { note: "already one of your habits" };
  if (l.habits.length >= HABITS_MAX) return { error: `You can keep up to ${HABITS_MAX} habits. Remove one first.` };
  const h = { id: uniqueId(l.habits, slug(n)), name: n, ticks: [], added: now };
  l.habits.push(h); return { item: h };
}
export function habitRename(l, id, name) {
  const h = habitOf(l, id); if (!h) return { missing: true };
  const n = clean(name, 40); if (!n) return { error: "Name the habit." };
  h.name = n; return { item: h };
}
export function habitRemove(l, id) { const i = l.habits.findIndex((x) => x.id === id); if (i < 0) return { missing: true }; l.habits.splice(i, 1); return {}; }
export function habitTick(l, id, on, day = today(), now = today()) {
  const h = habitOf(l, id); if (!h) return { missing: true };
  if (!realDay(day) || day > now) return { error: "A habit is ticked for today or a day before, YYYY-MM-DD." };
  const ticks = new Set(h.ticks || []);
  if (on) ticks.add(day); else ticks.delete(day);
  h.ticks = Array.from(ticks).sort(); return { item: h };
}

/* ── Life projects: a short checklist, steps with an optional date ── */
const projectOf = (l, id) => l.projects.find((x) => x.id === id);
export function projectAdd(l, raw, by, now = today()) {
  const starter = raw.starter || "blank", st = STARTERS[starter];
  if (!Object.hasOwn(STARTERS, starter)) return { error: "Start from a trip, a move, a big purchase, holiday gifts, or blank." };
  const name = clean(raw.name, 80) || st.name, when = dayOrNone(raw.when);
  if (!name) return { error: "Name the project, like: Move to the new flat." };
  if (when && !realDay(when)) return { error: "The date must be a real day, YYYY-MM-DD." };
  const p = { id: uniqueId(l.projects, slug(name)), name, when, starter, steps: st.steps.map((what, i) => ({ id: "s" + (i + 1), what })), by, added: now };
  l.projects.push(p); return { item: p };
}
// A step belongs to an open project: a finished (archived) one is opened again before it changes.
function openProject(l, pid) {
  const p = projectOf(l, pid); if (!p) return { missing: true };
  if (p.archived) return { error: "That project is finished. Reopen it to change it." };
  return { p };
}
const stepOf = (p, sid) => p.steps.find((s) => s.id === sid);
export function stepAdd(l, pid, raw, by) {
  const o = openProject(l, pid); if (!o.p) return o;
  const what = clean(raw.what, 90), day = dayOrNone(raw.day);
  if (!what) return { error: "Type the step, like: Book the flights." };
  if (day && !realDay(day)) return { error: "The day must be a real day, YYYY-MM-DD." };
  let n = o.p.steps.length + 1; while (stepOf(o.p, "s" + n)) n++;
  const s = { id: "s" + n, what, day, by };
  o.p.steps.push(s); return { item: s };
}
export function stepDone(l, pid, sid, undo, now = today()) {
  const o = openProject(l, pid); if (!o.p) return o;
  const s = stepOf(o.p, sid); if (!s) return { missing: true };
  if (undo) delete s.done; else s.done = { on: now };
  return { item: s };
}
export function stepDate(l, pid, sid, raw) {
  const o = openProject(l, pid); if (!o.p) return o;
  const s = stepOf(o.p, sid); if (!s) return { missing: true };
  const day = dayOrNone(raw); if (day && !realDay(day)) return { error: "The day must be a real day, YYYY-MM-DD, or none." };
  s.day = day; return { item: s };
}
export function stepRemove(l, pid, sid) {
  const o = openProject(l, pid); if (!o.p) return o;
  const i = o.p.steps.findIndex((s) => s.id === sid); if (i < 0) return { missing: true };
  o.p.steps.splice(i, 1); return {};
}
export function projectArchive(l, pid, undo, now = today()) {
  const p = projectOf(l, pid); if (!p) return { missing: true };
  if (undo) { if (!p.archived) return { error: "That project is not finished." }; delete p.archived; }
  else { if (p.archived) return { note: "already finished" }; p.archived = now; }
  return { item: p };
}

/* ── Statements: every CSV in the statements folder, read for charges that repeat ── */
function csvRows(text) {
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; continue; }
    if (c === '"') q = true; else if (c === "," || c === ";" || c === "\t") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
function dateOf(v) {
  const s = String(v || "").trim(); let m;
  if ((m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s))) return `${m[1]}-${m[2]}-${m[3]}`;
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s))) { const y = m[3].length === 2 ? "20" + m[3] : m[3]; return `${y}-${pad(+m[1])}-${pad(+m[2])}`; }
  if ((m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s))) return `${m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  return null;
}
function amountOf(v) {
  let s = String(v == null ? "" : v).replace(/[^\d,.\-()]/g, ""); if (!s) return null;
  const neg = /^\(.*\)$/.test(s) || s.startsWith("-"); s = s.replace(/[()\-]/g, "");
  if (/,\d{2}$/.test(s) && !/\.\d{2}$/.test(s)) s = s.replace(/\./g, "").replace(",", "."); else s = s.replace(/,/g, "");
  const n = Number(s); return isFinite(n) ? (neg ? -n : n) : null;
}
// The merchant, without the card's reference numbers and city codes.
export function merchant(desc) {
  return String(desc || "").replace(/^\[DEMO\]\s*/, "").replace(/\*\S*/g, " ").replace(/\b(pos|card|purchase|debit|recurring|payment|ach|dd|direct debit|ref)\b/gi, " ")
    .replace(/#?\b[A-Z]*\d[\w-]*\b/g, " ").replace(/[^A-Za-z&' .+]/g, " ").replace(/\s+/g, " ").trim();
}
const COLS = { date: /^(date|posted|posting date|transaction date|booking date)$/i, desc: /^(description|merchant|payee|name|details|narrative|memo)$/i, amount: /^(amount|value)$/i, debit: /^(debit|withdrawal|money out|paid out)$/i, credit: /^(credit|deposit|money in|paid in)$/i };
export function chargesFromCsv(text, file) {
  const rows = csvRows(String(text || "").replace(/^﻿/, ""));
  if (rows.length < 2) return { charges: [], error: `${file} is empty` };
  const head = rows[0].map((h) => h.trim()), col = {};
  for (const [k, re] of Object.entries(COLS)) col[k] = head.findIndex((h) => re.test(h));
  if (col.date < 0 || col.desc < 0 || (col.amount < 0 && col.debit < 0)) return { charges: [], error: `${file} needs columns named Date, Description and Amount` };
  const charges = [];
  for (const r of rows.slice(1)) {
    const on = dateOf(r[col.date]); if (!on) continue;
    let amt = col.debit >= 0 && String(r[col.debit] || "").trim() ? -Math.abs(amountOf(r[col.debit]) || 0) : amountOf(r[col.amount]);
    if (amt == null || amt >= 0) continue;            // money in, or nothing
    const name = merchant(r[col.desc]); if (!name) continue;
    charges.push({ on, amount: Math.round(-amt * 100) / 100, name, raw: clean(r[col.desc], 80), file });
  }
  return { charges };
}
// Reads every CSV in statements/, finds what repeats, and keeps the person's marks on each one.
export function readStatements(l, dir = STATEMENTS, now = today()) {
  // A statement tagged [DEMO] belongs to the made-up example: it is read for the example's list only, never for the person's own.
  let files = [];
  const ex = isExample(l);
  try { files = fs.readdirSync(dir).filter((f) => /\.csv$/i.test(f) && (ex || !/^\[DEMO\]/i.test(f))).sort(); } catch { }
  if (!files.length) return { error: "There is no statement in the statements folder yet. Download a CSV from your bank and drop it there.", code: "no-statements" };
  const all = [], errors = [];
  for (const f of files) { const r = chargesFromCsv(fs.readFileSync(path.join(dir, f), "utf8"), f); all.push(...r.charges); if (r.error) errors.push(r.error); }
  if (!all.length) return { error: "No payments could be read. " + (errors[0] || ""), code: "no-charges" };
  const by = {};
  for (const c of all) { const k = slug(c.name); (by[k] = by[k] || []).push(c); }
  const through = all.reduce((m, c) => (c.on > m ? c.on : m), all[0].on);
  const old = new Map(l.subs.list.map((x) => [x.id, x])), list = [];
  for (const [id, cs] of Object.entries(by)) {
    const seen = new Set(), charges = cs.sort((a, b) => a.on.localeCompare(b.on)).filter((c) => { const k = c.on + c.amount; if (seen.has(k)) return false; seen.add(k); return true; });
    const every = everyOf(charges);
    if (!every) continue;
    // A shop visited often is not a subscription: the amounts of a subscription stay close.
    const lo = Math.min(...charges.map((c) => c.amount)), hi = Math.max(...charges.map((c) => c.amount));
    if (hi > lo * 1.5) continue;
    const was = old.get(id) || {};
    const s = { id, name: was.name && isHand(was, "name") ? was.name : titleCase(charges[charges.length - 1].name), every, charges: charges.slice(-13).map((c) => ({ on: c.on, amount: c.amount })), source: "statements" };
    for (const k of ["mark", "asked", "hand"]) if (was[k]) s[k] = was[k];
    list.push(s);
  }
  // What the agent added from a paper statement (a PDF) stays, unless a CSV now has it.
  for (const x of l.subs.list) if (x.source !== "statements" && !list.some((s) => s.id === x.id)) list.push(x);
  l.subs.list = list;
  l.subs.read = { on: now, files, through, charges: all.length };
  return { note: `${list.length} repeating payments in ${files.length} ${files.length === 1 ? "statement" : "statements"}`, errors };
}
const titleCase = (s) => String(s).toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\bTv\b/, "TV");
export function subMark(l, id, kind, by, now = today()) {
  const x = l.subs.list.find((s) => s.id === id); if (!x) return { missing: true };
  if (kind === "" || kind == null) { delete x.mark; delete x.asked; return { item: x }; }
  if (!["keep", "ignore", "cancelled"].includes(kind)) return { error: "Keep it, not a subscription, or cancelled." };
  const v = subView(x, l.subs.read && l.subs.read.through);
  x.mark = { kind, on: now, by, amount: v.amount }; if (kind !== "keep") delete x.asked;
  return { item: x };
}
// A subscription added from what the agent read on a paper statement or a renewal email.
export function subAdd(l, raw, now = today()) {
  const name = clean(raw.name, 60), every = raw.every, amount = Number(raw.amount), on = String(raw.last || "");
  if (!name || !GAP[every] || !(amount > 0) || !realDay(on)) return { error: `${name || "a charge"}: needs name, amount, every (week, month, year) and last (YYYY-MM-DD), the day of the last charge as the source states it` };
  if (on > now) return { error: `${name}: last is the day of the last charge, so it cannot be after today. When a notice only gives the day it renews, save that day with dates instead.` };
  // A bank writes "OAK LANTERN MEMBERSHIP" where the notice says "Oak Lantern": one name that begins the other is the same charge.
  const id = slug(name), same = (s) => s.id === id || s.id.startsWith(id + "-") || id.startsWith(s.id + "-");
  if (l.subs.list.some((s) => s.source === "statements" && same(s))) return { note: "already found in the statements" };
  const x = l.subs.list.find((s) => s.id === id);
  // Read again, it is the same subscription: its earlier charges stay, so a price that went up still shows.
  const charges = (x && Array.isArray(x.charges) ? x.charges.filter((c) => c && c.on !== on) : []).concat({ on, amount }).sort((a, b) => a.on.localeCompare(b.on)).slice(-13);
  const s = { id, name, every, charges, source: srcOf(raw.source) || "file" };
  if (x) { for (const k of ["mark", "asked", "hand"]) if (x[k]) s[k] = x[k]; l.subs.list[l.subs.list.indexOf(x)] = s; } else l.subs.list.push(s);
  return { item: s };
}

/* ── News ── */
export function siteOf(v) {
  const s = String(v || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split(/[/?#\s]/)[0];
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : null;
}
export function siteAdd(l, v) {
  const host = siteOf(v); if (!host) return { error: "Type a site, like bbc.com." };
  if (l.news.sites.some((s) => s.id === host)) return { note: "already on your list" };
  if (l.news.sites.length >= 12) return { error: "You can follow up to 12 news sites. Remove one first." };
  l.news.sites.push({ id: host, added: today() }); return {};
}
export function siteRemove(l, id) { const i = l.news.sites.findIndex((s) => s.id === id); if (i < 0) return { missing: true }; l.news.sites.splice(i, 1); return {}; }
export function edition(l, e, now = today()) {
  const stories = [], problems = [];
  for (const raw of Array.isArray(e.stories) ? e.stories : []) {
    const title = clean(raw.title, 140), url = String(raw.url || "").trim(), site = siteOf(url);
    if (!title || !/^https?:\/\//.test(url) || !site) { problems.push(`${title || "a story"}: needs a title and the article's own http(s) link`); continue; }
    stories.push({ id: uniqueId(stories, slug(title)), title, url, site, note: clean(raw.note, 160) });
  }
  if (problems.length) return { error: problems.join("; ") };
  if (!stories.length) return { error: "An edition needs at least one story." };
  l.news.day = realDay(e.day) && e.day <= now ? e.day : now; l.news.stories = stories.slice(0, 8);
  l.news.unread = Array.isArray(e.unreachable) ? e.unreachable.map(siteOf).filter(Boolean) : [];
  return { note: stories.length + " stories" };
}

export function setAsked(list, id, who, cancel, now = today()) {
  const x = list.find((s) => s.id === id); if (!x) return { missing: true };
  if (cancel) { if (!x.asked) return { error: "Nothing is waiting in the chat for that one." }; delete x.asked; return { item: x }; }
  if (x.asked) return { error: "It is already waiting for your OK in the chat." };
  x.asked = { on: now, by: who }; return { item: x };
}

/* ── For the agents: the list in plain lines ── */
export function showText(l) {
  const s = l.settings, out = [], cur = s.currency;
  if (isExample(l)) out.push("EXAMPLE: this list is the made-up example, not the person's own. Before you save anything you found for the person, run: node assistant/assistant.mjs own");
  out.push(`As of ${l.asOf}${l.person.name ? ", for " + l.person.name : ""}.`);
  const open = l.dates.filter((d) => !d.done);
  out.push(`\nDates (${open.length} open):`);
  for (const d of open.slice(0, 20)) out.push(`  ${d.id}  ${d.when}  ${d.in === -1 ? "1 day ago" : d.in < 0 ? -d.in + " days ago" : d.in === 0 ? "today" : d.in === 1 ? "tomorrow" : "in " + d.in + " days"}  ${d.what}${d.who ? " (" + d.who + ")" : ""}${d.source ? "  [from: " + d.source + "]" : ""}${d.hand ? "  [changed by hand: " + d.hand.join(", ") + "]" : ""}`);
  const handled = l.dates.filter((d) => d.done);
  if (handled.length) {
    out.push(`\nHandled (${handled.length}, the person marked them done; they stay off the open list, leave them):`);
    for (const d of handled.slice(0, 20)) out.push(`  ${d.id}  ${d.when}  ${d.what}  [handled ${d.done.on}${d.done.by === "hand" ? " by the person" : ""}]${d.source ? "  [from: " + d.source + "]" : ""}`);
  }
  out.push(`\nSubscriptions: ${money(l.subs.monthly, cur)} a month${l.subs.read ? ", from statements through " + l.subs.read.through : ", no statement read yet"}.`);
  for (const x of l.subs.list) out.push(`  ${x.id}  ${x.state}${x.look ? " (needs a look)" : ""}  ${x.name}  ${money(x.amount, cur)} a ${x.every}${x.from != null ? ", was " + money(x.from, cur) : ""}${x.asked ? "  [waiting in the chat]" : ""}`);
  out.push(`\nNews sites: ${l.news.sites.map((x) => x.id).join(", ") || "none yet"}. Edition: ${l.news.day || "none yet"}, ${l.news.stories.length} stories.`);
  if (l.news.day === l.asOf) for (const x of l.news.stories) out.push(`  ${x.url}  ${x.title}`);
  out.push(`Morning summary: ${l.summary ? "written " + l.summary.day + ", " + l.summary.page : "none yet"}.`);
  const todoOpen = (l.todo || []).filter((t) => !t.done && !t.state), sug = (l.todo || []).filter((t) => t.state === "suggested");
  out.push(`\nTo-do (${todoOpen.length} open${sug.length ? ", " + sug.length + " suggested, waiting for the person" : ""}):`);
  for (const t of l.todo || []) if (t.state !== "dismissed") out.push(`  ${t.id}  ${t.day || "someday"}  ${t.what}${t.done ? "  [done]" : ""}${t.state ? "  [suggested]" : ""}${t.source ? "  [from: " + t.source + "]" : ""}${t.hand ? "  [changed by hand: " + t.hand.join(", ") + "]" : ""}`);
  out.push(`\nHabits (${(l.habits || []).length} of ${HABITS_MAX}):`);
  for (const h of l.habits || []) out.push(`  ${h.id}  ${h.name}  ${h.today ? "done today" : "not yet today"}, ${h.streak} ${h.streak === 1 ? "day" : "days"} in a row`);
  out.push(`\nProjects:`);
  for (const p of l.projects || []) { out.push(`  ${p.id}  ${p.name}${p.when ? ", " + p.when : ""}  ${p.doneN} of ${p.steps.length} steps done${p.archived ? "  [finished]" : ""}`); if (!p.archived) for (const st of p.steps) out.push(`    ${st.id}  ${st.day || "no date"}  ${st.what}${st.done ? "  [done]" : ""}`); }
  return out.join("\n");
}

/* ── The agents' door: node assistant/assistant.mjs <command> ── */
const USAGE = `node assistant/assistant.mjs <command>
  show                                  the whole list, with every id
  own                                   leave the made-up example: an empty list of the person's own. Run it once,
                                        when show starts with EXAMPLE, before saving anything found for the person
  check                                 checks and counts, writes nothing
  dates @<file.json>                    dates read from papers and mail: [{ what, when, who, note, source }]
                                        add id (from show) to update a date that is already there
  date-done <id>                        a date was handled
  statements                            read every CSV in statements/ for charges that repeat
  subs @<file.json>                     charges read from a PDF statement or a renewal email: [{ name, amount, every, last, source }]
  sub-cancelled <id>                    the person cancelled it
  asked sub <id> --cancel               the card in the chat was declined or could not be made
  news @<file.json>                     this morning's edition: { day, stories: [{ title, url, note }], unreachable: ["site.com"] }
  tasks @<file.json>                    tasks you suggest from a paper or an email: [{ what, day, source, quote }]
                                        they wait in To-do this week until the person adds them
  task-done <id>                        a task the person says is done
  habit-tick <id> [--day D]             a habit the person says they did (today, or day D)
  step-add <project> "<what>" [--day D] a step the person agreed to, in one of their projects
  step-done <project> <step>            a step the person says is done
  summary [--news @<file.json>]         write today's summary page in daily/ from the saved list, after news:
                                        { stories: ["<link>", ...] }, 2 or 3 from this morning's edition. Without
                                        --news the page says the news could not be read. Again the same day rewrites it
  person [--name N] [--currency EUR]`;
function args(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (a.startsWith("--")) { const k = a.slice(2); opt[k] = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true; } else pos.push(a); }
  return { pos, opt };
}
function fileArg(v) {
  if (!v || !String(v).startsWith("@")) throw new Error("give the file as @path/to/file.json");
  return JSON.parse(fs.readFileSync(path.resolve(String(v).slice(1)), "utf8"));
}
export function cli(argv) {
  const { pos, opt } = args(argv), cmd = pos[0], now = today();
  const fail = (m) => { console.error("error: " + m); process.exitCode = 1; };
  if (!cmd || cmd === "help") { console.log(USAGE); return; }
  let l;
  try { l = current(); } catch (e) { return fail(e.message); }
  const done = (r, what) => {
    if (r.missing) return fail("no item with that id. Run show for the ids.");
    if (r.error) return fail(r.error);
    const { l: next, problems } = build(l, now);
    if (problems.length) return fail("the list could not be written: " + problems.join("; "));
    commit(next);
    for (const k of r.kept || []) console.log("note: kept " + k + ". The person changed it by hand; leave it.");
    for (const e of r.errors || []) console.log("warning: " + e);
    console.log(what + (r.note ? " (" + r.note + ")" : ""));
    console.log(showText(next));
  };
  try {
    if (cmd === "own") {
      if (!isExample(l)) { console.log("The list is already the person's own. Nothing was dropped."); console.log(showText(build(l, now).l)); return; }
      const next = build(own(l), now).l; commit(next);
      // The example's working files go too, so no later step can pick up an example story or date from them.
      const work = path.join(dataDir, ".work");
      try { for (const f of fs.readdirSync(work)) if (/\.json$/.test(f) && /\[DEMO\]/.test(fs.readFileSync(path.join(work, f), "utf8"))) fs.rmSync(path.join(work, f)); } catch { }
      console.log("Every example item is gone. The list is the person's own and empty. Save only what you found in their own papers, statements and connected services.");
      console.log(showText(next)); return;
    }
    if (cmd === "show" || cmd === "check") {
      const { l: next, problems } = build(l, now);
      if (problems.length) return fail(problems.join("; "));
      // show writes the file each time, so the days are counted for today.
      if (cmd === "show" && hasList()) commit(next);
      console.log(showText(next)); return;
    }
    if (cmd === "dates") { const r = upsertDates(l, fileArg(pos[1]), now); if (r.problems.length) return fail(r.problems.join("; ")); return done(r, `dates: ${r.added} added, ${r.updated} updated`); }
    if (cmd === "date-done") return done(dateDone(l, pos[1], false, "agent", now), "marked handled");
    if (cmd === "statements") return done(readStatements(l, STATEMENTS, now), "statements read");
    if (cmd === "subs") {
      const out = { kept: [] }; let n = 0;
      for (const raw of fileArg(pos[1])) { const r = subAdd(l, raw, now); if (r.error) return fail(r.error); if (r.item) n++; }
      return done(out, n + " charges added");
    }
    if (cmd === "sub-cancelled") return done(subMark(l, pos[1], "cancelled", "agent", now), "marked cancelled");
    if (cmd === "asked") {
      if (!opt.cancel) return fail("the page marks what waits in the chat; you only take it back, with --cancel");
      if (pos[1] !== "sub") return fail("only a subscription waits in the chat: asked sub <id> --cancel");
      return done(setAsked(l.subs.list, pos[2], "agent", true, now), "taken back");
    }
    if (cmd === "news") return done(edition(l, fileArg(pos[1]), now), "edition written");
    if (cmd === "summary") {
      // The made-up example is never written to Files.
      if (isExample(l)) { console.log("EXAMPLE: the list is the made-up example. No summary was written."); return; }
      if (opt.news === true) return fail("give the stories as --news @path/to/file.json");
      const r = writeSummary(l, opt.news ? fileArg(opt.news) : undefined, now);
      if (r.error) return fail(r.error);
      console.log("Wrote " + r.rel + (l.summary.news.state === "read" ? " with " + l.summary.news.stories.length + " stories" : l.summary.news.state === "unread" ? ", news could not be read" : "") + ".");
      console.log(r.text.replace(/^---[\s\S]*?---\n/, "")); return;
    }
    if (cmd === "tasks") { const r = suggestTasks(l, fileArg(pos[1]), now); if (r.problems.length) return fail(r.problems.join("; ")); return done(r, `tasks: ${r.added} suggested, ${r.updated} updated`); }
    if (cmd === "task-done") return done(taskDone(l, pos[1], false, now), "task done");
    if (cmd === "habit-tick") return done(habitTick(l, pos[1], true, opt.day || now, now), "habit ticked");
    if (cmd === "step-add") return done(stepAdd(l, pos[1], { what: pos[2], day: opt.day }, "agent"), "step added");
    if (cmd === "step-done") return done(stepDone(l, pos[1], pos[2], false, now), "step done");
    if (cmd === "person") {
      if (opt.name) l.person.name = clean(opt.name, 60);
      if (opt.currency) { if (!/^[A-Z]{3}$/.test(opt.currency)) return fail("the currency is three letters, like EUR"); l.settings.currency = opt.currency; }
      return done({}, "saved");
    }
    fail("unknown command. " + USAGE);
  } catch (e) { fail(e.message); }
}
