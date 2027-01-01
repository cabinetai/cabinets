// The study helper. One file holds the whole desk (school/data/latest.json): the classes, the busy times from the
// calendar, the notes, the class files, the due dates, the flashcards, the practice quizzes, the study plan and the look.
// Both doors write it through here: the page's server (main.mjs) for what the student does by hand, and the agent's
// CLI (school.mjs). The rules it enforces:
// - a due date's quote is word for word in its syllabus and names that date, or nothing is saved;
// - a card or a quiz question quotes the student's own note word for word, or nothing is saved;
// - nothing the agent writes is graded work: no essay, no finished assignment, no answers to set questions;
// - no grades, GPA, scores, rankings or streaks, anywhere;
// - what the student decided or changed (a checked date, a changed date, work marked done, a card's words, a moved study
//   block, a class's colour and picture, their reviews and quiz answers) stays theirs, whatever the agent writes later, even from data it read before;
// - nothing here sends anything or adds to a calendar. That happens only after the student says yes in the chat.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const abs = (v) => (v && path.isAbsolute(v) ? v : null);
export const appDir = abs(process.env.CABINET_APP_DIR) || path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const root = abs(process.env.CABINET_WORKSPACE_DIR) || path.dirname(appDir);
const FILE = path.join(appDir, "data", "latest.json");

const ID = /^[a-z0-9][a-z0-9-]{1,59}$/;
export const DASH = /[–—]|\s-\s/;
// Graded work: text framed as a finished assignment the student could hand in.
export const GRADED = /\b(?:here(?:'s| is) (?:your|the|a|my) (?:finished |final |complete |completed |full )?(?:essay|paper|assignment|answers?|homework|lab report|report|discussion post|post|reflection|care plan|journal)|(?:finished|completed|complete|full|ready to submit|ready to hand in) (?:draft|essay|paper|assignment|version|answers?|homework|report|post|reflection|journal)|(?:submit|turn in|hand in|upload|post) (?:this|it) as (?:is|your own)|copy (?:and paste )?(?:this|it) (?:in|into)|in conclusion|written for you|answers? (?:to|for) (?:the |your |this week's )?(?:assigned|homework|assignment|worksheet|study guide|discussion) questions?)\b/i;
// Grades, GPA, rankings and scores of the student, or against others. "Grade 3" alone is a nursing term and passes.
export const GRADES = /\b(?:gpa|grade point|letter grade|class rank|ranked|ranking|percentile|dean'?s list|honou?r roll|on the curve|(?:your|my|his|her|their|jordan'?s|the student'?s) (?:grades?|scores?|marks|standing|average)|scored? \d+|\d+ ?(?:%|percent) (?:on|in) (?:the|your|my|this)|top \d+ ?(?:%|percent)|(?:better|worse) than (?:the |your |most )?(?:class|classmates|others|average|rest))\b/i;
const LETTER = /\b(?:get|earn|got|earned|receive|received|make|made|pull) (?:an?|the) [A-DF][+-]?(?=[\s.,!?]|$)/;
const NOSCORE = ["grade", "grades", "gpa", "score", "scores", "rank", "ranking", "percentile", "rating", "points", "standing", "streak"];
export const SOURCES = { "apple-notes": "Apple Notes", "voice-memos": "Voice Memos", "google-drive": "Google Drive", file: "a file you added", app: "another app" };
export const KINDS = ["exam", "paper", "project", "lab", "quiz", "homework", "reading", "post", "reminder", "other"];
// Where a due date was read. "message" is one in another app the student added, such as Slack. "own" is one the student wrote in, so it has no sentence.
export const FROM = ["syllabus", "email", "calendar", "message"];
// The page's own pictures and class colours. school/index.html holds the same names.
export const PICTURES = ["sunset", "mist", "peak", "shore", "meadow", "forest", "lake", "clouds", "ridges", "ink", "arches", "glass", "book", "pier"];
export const COLOURS = ["teal", "rust", "indigo", "ochre", "plum", "blue", "moss", "slate"];
export const FILE_KINDS = ["syllabus", "slides", "handout", "reading", "assignment", "other"];
export const FILE_TYPES = ["pdf", "docx", "doc", "odt", "rtf", "txt", "md", "pptx", "ppt", "xlsx", "csv", "jpg", "jpeg", "png", "webp"];
export const GRADES_OF_RECALL = ["again", "hard", "good", "easy"];
export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const DAY = /^\d{4}-\d\d-\d\d$/;
export const isDay = (d) => { if (!DAY.test(d || "")) return false; const t = new Date(d + "T12:00:00Z"); return !isNaN(t) && t.toISOString().slice(0, 10) === d; };
export const isClock = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || "");
export const mins = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
export const clock = (m) => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
export const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
export const weekday = (d) => WEEKDAYS[(new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7];
const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
// Word for word means the same words in the same order. Line breaks, extra spaces and curly quotes do not count.
const words = (v) => String(v || "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
const EMPTY = () => ({ student: "", school: "", term: "", updated: null, classes: [], busy: [], notes: [], dates: [], cards: [], quizzes: [], plan: [], files: [], theme: {} });
const LISTS = ["classes", "busy", "notes", "dates", "cards", "quizzes", "plan", "files"];

/** The desk file is there but cannot be read (damaged, or half written by something else). Nothing may save over it. */
export class Damaged extends Error {}
export const DAMAGED = "The desk file (school/data/latest.json) cannot be read right now: it is damaged or half written. Nothing was saved, so it stays as it is. Try again in a moment; if it stays like this, put back a good copy.";
/** The desk on disk. No file yet is an empty desk; a file that cannot be read throws Damaged, so no save replaces it. */
export function current() {
  let raw;
  try { raw = fs.readFileSync(FILE, "utf8"); } catch (e) { if (e && e.code === "ENOENT") return EMPTY(); throw new Damaged(DAMAGED); }
  let l;
  try { l = JSON.parse(raw); } catch { throw new Damaged(DAMAGED); }
  if (!l || typeof l !== "object" || !Array.isArray(l.classes)) throw new Damaged(DAMAGED);
  for (const k of LISTS) if (!Array.isArray(l[k])) l[k] = [];
  if (!l.theme || typeof l.theme !== "object") l.theme = {};
  return l;
}

// The page's server and the agent's CLI are two processes that read the desk, change it and write it back. One at a time
// holds the lock for all three steps, so neither writes over what the other just saved. A lock is left over only when its
// process is gone; after ten minutes it counts as left over in any case, because a save takes milliseconds.
const LOCK = FILE + ".lock", TAKEOVER = LOCK + ".takeover", MARK = `${process.pid}-${randomUUID()}`;
export class Busy extends Error {}
const claim = (file) => { try { fs.writeFileSync(file, MARK, { flag: "wx" }); return true; } catch (e) { if (e.code === "EEXIST") return false; throw e; } };
const old = (file, ms = 10000) => { try { return Date.now() - fs.statSync(file).mtimeMs > ms; } catch (e) { if (e.code === "ENOENT") return false; throw e; } };
const running = (file) => {
  let pid = 0; try { pid = parseInt(fs.readFileSync(file, "utf8"), 10) || 0; } catch (e) { if (e.code !== "ENOENT") throw e; }
  if (!pid || pid === process.pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
};
const left = (file) => old(file) && (!running(file) || old(file, 600000));
const mine = () => { try { return fs.readFileSync(LOCK, "utf8") === MARK; } catch (e) { if (e.code === "ENOENT") return false; throw e; } };
export function locked(work) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  for (const until = Date.now() + 15000; !claim(LOCK);) {
    if (left(LOCK) && claim(TAKEOVER)) { try { if (left(LOCK)) fs.rmSync(LOCK, { force: true }); } finally { fs.rmSync(TAKEOVER, { force: true }); } continue; }
    if (left(TAKEOVER)) fs.rmSync(TAKEOVER, { force: true });
    if (Date.now() > until) throw new Busy("The desk is being saved right now. Nothing was changed. Try again in a moment.");
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  }
  try { return work(); } finally { if (mine()) fs.rmSync(LOCK, { force: true }); }
}

/** Why agent text is not allowed, or null. Quotes are the source's own words and are never run through this. */
export function textProblem(v) {
  const t = String(v || "");
  if (DASH.test(t)) return "uses a dash as a break. Write two sentences instead";
  if (GRADED.test(t)) return "reads like finished graded work. The Study Buddy helps the student study and never writes work they hand in";
  if (GRADES.test(t) || LETTER.test(t)) return "talks about grades, GPA, scores or rankings. This desk never does";
  return null;
}

/** Why a path does not lead to a class file in this cabinet, or null. */
export function docProblem(p) {
  const clean = path.posix.normalize(String(p || "").replace(/\\/g, "/"));
  if (!p || clean !== p || clean.startsWith("../") || clean.startsWith("/") || clean.split("/").some((s) => s.startsWith("."))) return "is not a path inside this cabinet";
  if (!FILE_TYPES.includes(path.extname(clean).slice(1).toLowerCase())) return "is not a kind of file the page opens";
  if (!fs.existsSync(path.join(root, clean))) return "is not there";
  return null;
}
/** A path as the cabinet sees it: inside the cabinet, a text file, and really there. */
export function fileProblem(p) {
  const clean = path.posix.normalize(String(p || "").replace(/\\/g, "/"));
  if (!p || clean !== p || clean.startsWith("../") || clean.startsWith("/") || clean.split("/").some((s) => s.startsWith("."))) return "is not a path inside this cabinet";
  if (!/\.(txt|md)$/i.test(clean)) return "is not a text file. Save a PDF's text next to it as .txt and cite that";
  if (!fs.existsSync(path.join(root, clean))) return "is not there";
  return null;
}
const sourceCache = new Map();
export function sourceText(file) {
  if (!sourceCache.has(file)) { try { sourceCache.set(file, fs.readFileSync(path.join(root, file), "utf8")); } catch { sourceCache.set(file, null); } }
  return sourceCache.get(file);
}
/** Why a quote is not word for word in a file, or null. A syllabus page starts with a line "Page 2 of 4". */
export function quoteProblem(file, quote, what) {
  const q = words(quote);
  if (q.split(" ").length < 4) return "a quote is at least four words from the " + what;
  const t = sourceText(file);
  if (t == null) return `the file ${file} cannot be read`;
  if (!words(t).includes(q)) return `the quote is not word for word in ${file}. Copy it from the ${what} exactly`;
  return null;
}
/** The page of a syllabus a quote is on: the last "Page N of M" line before it, or 1. */
export function pageOf(file, quote) {
  const t = sourceText(file) || "", q = words(quote), flat = words(t), at = flat.indexOf(q);
  if (at < 0) return null;
  let page = 1; for (const m of flat.slice(0, at).matchAll(/\bPage (\d+) of \d+\b/g)) page = +m[1];
  return page;
}
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
/** The days a sentence names, as MM-DD: "December 2", "Dec. 2", "12/2", "2 December", and each day of "December 14–18". */
export function daysNamed(text) {
  const out = new Set(), t = String(text || "");
  for (const m of t.matchAll(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.? (\d{1,2})(?:st|nd|rd|th)?\b/gi)) out.add(String(MON[m[1].slice(0, 3).toLowerCase()] + 1).padStart(2, "0") + "-" + m[2].padStart(2, "0"));
  for (const m of t.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/g)) if (+m[1] >= 1 && +m[1] <= 12) out.add(m[1].padStart(2, "0") + "-" + m[2].padStart(2, "0"));
  // A day written first: "14 December", "9 Dec.".
  for (const m of t.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)? (Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\b/gi)) out.add(String(MON[m[2].slice(0, 3).toLowerCase()] + 1).padStart(2, "0") + "-" + m[1].padStart(2, "0"));
  // A range in one month names every day in it: "December 14–18", "Dec. 7 to 9", "December 7 through 9".
  for (const m of t.matchAll(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.? (\d{1,2})(?:st|nd|rd|th)? ?(?:[-–—]|to|through|thru|until) ?(\d{1,2})(?:st|nd|rd|th)?\b/gi)) {
    const mo = String(MON[m[1].slice(0, 3).toLowerCase()] + 1).padStart(2, "0");
    if (+m[3] > +m[2] && +m[3] <= 31 && +m[3] - +m[2] <= 31) for (let d = +m[2]; d <= +m[3]; d++) out.add(mo + "-" + String(d).padStart(2, "0"));
  }
  return out;
}

const MONTH = "(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)", TH = "(?:st|nd|rd|th)?";
/** The years a sentence writes out next to one day (MM-DD): "December 20, 2026", "20 December 2026", "12/20/26". */
export function yearsNamed(text, md) {
  const out = new Set(), t = String(text || ""), hit = (day, y) => { if (daysNamed(day).has(md)) out.add(y.length === 2 ? "20" + y : y); };
  for (const m of t.matchAll(new RegExp(`\\b(${MONTH}\\.? \\d{1,2}${TH}(?: ?(?:[-–—]|to|through|thru|until) ?\\d{1,2}${TH})?),? (20\\d\\d)\\b`, "gi"))) hit(m[1], m[3]);
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2}${TH} ${MONTH})\\.?,? (20\\d\\d)\\b`, "gi"))) hit(m[1], m[3]);
  for (const m of t.matchAll(/\b(\d{1,2}\/\d{1,2})\/(20\d\d|\d\d)\b/g)) hit(m[1], m[2]);
  return out;
}

/** The spaced repetition rule, in whole days. A new card: Again 1 day, Hard 1, Good 2, Easy 4. After that, Hard
 *  stretches the gap by 1.2, Good by the card's ease (2.5 to start) and Easy by the ease times 1.3, always at least a
 *  day longer than before. Again starts the card over (1 day). Hard and Again lower the ease, Easy raises it, between
 *  1.3 and 3. No gap is longer than 365 days. */
export function schedule(review, grade, day) {
  if (!GRADES_OF_RECALL.includes(grade)) throw new Error("grade is again, hard, good or easy");
  const r = Object.assign({ interval: 0, ease: 2.5, reps: 0, lapses: 0 }, review || {});
  const ease = (e) => Math.round(Math.min(3, Math.max(1.3, e)) * 100) / 100;
  let gap;
  if (grade === "again") { gap = 1; r.lapses += 1; r.reps = 0; r.ease = ease(r.ease - 0.2); }
  else if (!r.reps) { gap = { hard: 1, good: 2, easy: 4 }[grade]; r.reps = 1; r.ease = ease(r.ease + { hard: -0.15, good: 0, easy: 0.15 }[grade]); }
  else {
    const was = Math.max(1, r.interval);
    gap = grade === "hard" ? Math.max(was + 1, Math.round(was * 1.2)) : grade === "good" ? Math.max(was + 1, Math.round(was * r.ease)) : Math.max(Math.round(was * r.ease) + 1, Math.round(was * r.ease * 1.3));
    r.reps += 1; r.ease = ease(r.ease + { hard: -0.15, good: 0, easy: 0.15 }[grade]);
  }
  gap = Math.min(gap, 365);
  return { due: addDays(day, gap), interval: gap, ease: r.ease, reps: r.reps, lapses: r.lapses, last: day };
}
const FRESH = () => ({ due: today(), interval: 0, ease: 2.5, reps: 0, lapses: 0 });

/** False on a day before a class starts or after it ends. A class without those days always counts. */
const inTerm = (c, day) => !(c.starts && day < c.starts) && !(c.ends && day > c.ends);

/** Where a block of time on a day runs into a class, a busy time or another study block; null when it is free. */
export function clash(l, day, start, end, skipId) {
  const a = mins(start), b = mins(end), over = (s, e) => a < mins(e) && mins(s) < b;
  for (const c of l.classes) if (inTerm(c, day)) for (const m of c.meets || []) if (m.day === weekday(day) && over(m.start, m.end)) return `${c.code} meets then (${m.start} to ${m.end})`;
  for (const x of l.busy) if (x.day === day && over(x.start, x.end)) return `your calendar is busy then (${x.what}, ${x.start} to ${x.end})`;
  for (const p of l.plan) if (p.id !== skipId && p.day === day && over(p.start, p.end)) return `another study block is then (${p.title}, ${p.start} to ${p.end})`;
  return null;
}

// Checks a whole desk and counts it. Writes nothing.
export function build(given) {
  sourceCache.clear();
  const g = given || {}, problems = [], l = EMPTY(), T = today();
  l.student = line(g.student, 80); l.school = line(g.school, 100); l.term = line(g.term, 40);
  if (g.theme && PICTURES.includes(g.theme.picture)) l.theme.picture = g.theme.picture;
  if (g.theme && /^#[0-9a-f]{6}$/i.test(g.theme.accent || "")) l.theme.accent = g.theme.accent; l.updated = g.updated || null;
  const seen = (kind) => { const ids = new Set(); return (x) => { const name = `${kind} ${x && x.id ? x.id : "(no id)"}`; if (!x || !ID.test(x.id || "")) { problems.push(`${name}: the id is lower case letters, numbers and hyphens`); return null; } if (ids.has(x.id)) { problems.push(`${name}: the id is used twice`); return null; } ids.add(x.id); return name; }; };
  const need = (name, v, what, max, agent = true) => {
    const t = line(v, 2000);
    if (!t) problems.push(`${name}: ${what} is missing`);
    else if (t.length > max) problems.push(`${name}: ${what} is at most ${max} characters`);
    else if (agent) { const p = textProblem(t); if (p) problems.push(`${name}: ${what} ${p}`); }
    if (agent && /\n\s*\n/.test(String(v || ""))) problems.push(`${name}: ${what} is one short paragraph. Paragraphs look like written work`);
    return t.slice(0, max);
  };
  const noScore = (name, x) => { for (const k of Object.keys(x || {})) if (NOSCORE.includes(k.toLowerCase())) problems.push(`${name}: there is no ${k} here. This desk never grades, scores or ranks the student`); };
  const by = (x, who) => line(x.by || who, 60);
  for (const k of NOSCORE) if (g[k] != null) problems.push(`The desk has no ${k}. This desk never grades, scores or ranks the student`);

  const cls = seen("Class");
  for (const x of g.classes || []) {
    const name = cls(x); if (!name) continue; noScore(name, x);
    const o = { id: x.id, code: need(name, x.code, "the course code", 20), title: need(name, x.title, "the title", 70), meets: [] };
    // A syllabus that names no teacher yet ("Instructor: TBA") leaves it out; never make one up.
    if (line(x.teacher, 2000)) o.teacher = need(name, x.teacher, "the teacher", 60);
    if (line(x.email, 200)) { if (/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(line(x.email, 200))) o.email = line(x.email, 120); else problems.push(`${name}: the email is one address, like name@school.edu`); }
    if (line(x.hours, 200)) o.hours = need(name, x.hours, "the office hours", 90);
    if (COLOURS.includes(x.colour)) o.colour = x.colour;
    if (PICTURES.includes(x.picture)) o.picture = x.picture;
    for (const k of ["starts", "ends"]) if (x[k]) { if (isDay(x[k])) o[k] = x[k]; else problems.push(`${name}: ${k} is a day like 2027-01-11`); }
    if (o.starts && o.ends && o.starts > o.ends) problems.push(`${name}: it ends before it starts`);
    for (const m of x.meets || []) {
      if (!m || !WEEKDAYS.includes(m.day) || !isClock(m.start) || !isClock(m.end) || mins(m.end) <= mins(m.start)) { problems.push(`${name}: each meeting has a day (mon to sun), a start and an end like 09:00`); continue; }
      o.meets.push({ day: m.day, start: m.start, end: m.end, where: line(m.where, 60) });
    }
    if (x.online) o.online = true;
    if (x.syllabus) { const bad = fileProblem(x.syllabus); if (bad) problems.push(`${name}: the syllabus ${x.syllabus} ${bad}`); o.syllabus = x.syllabus; }
    l.classes.push(o);
  }
  const classIds = new Set(l.classes.map((c) => c.id));
  const inClass = (name, id) => { if (!classIds.has(id)) { problems.push(`${name}: the class ${id || "(none)"} is not on the list of classes`); return false; } return true; };

  const busy = seen("Busy time");
  for (const x of g.busy || []) {
    const name = busy(x); if (!name) continue;
    if (!isDay(x.day) || !isClock(x.start) || !isClock(x.end) || mins(x.end) <= mins(x.start)) { problems.push(`${name}: a busy time has a day like 2026-11-28, a start and an end like 07:00`); continue; }
    l.busy.push({ id: x.id, day: x.day, start: x.start, end: x.end, what: need(name, x.what, "what it is", 60, false) });
  }

  const note = seen("Note");
  for (const x of g.notes || []) {
    const name = note(x); if (!name) continue; noScore(name, x); inClass(name, x.class);
    const o = { id: x.id, class: x.class, title: need(name, x.title, "the title", 80), source: SOURCES[x.source] ? x.source : (problems.push(`${name}: the source is one of ${Object.keys(SOURCES).join(", ")}`), x.source) };
    if (x.source === "app") o.from = need(name, x.from, "the name of the app it is from (from)", 40, false);
    const bad = fileProblem(x.file); if (bad) problems.push(`${name}: the file ${x.file} ${bad}`); o.file = x.file;
    o.taken = isDay(x.taken) ? x.taken : (problems.push(`${name}: taken is the day of the note, like 2026-11-24`), x.taken);
    if (x.lecture != null) { if (Number.isInteger(x.lecture) && x.lecture > 0 && x.lecture < 300) o.lecture = x.lecture; else problems.push(`${name}: lecture is the number of the lecture, like 12`); }
    if (isDay(x.taken) && x.taken > T) problems.push(`${name}: taken is later than today`);
    l.notes.push(o);
  }
  const notesById = new Map(l.notes.map((n) => [n.id, n]));
  const ofNote = (name, id, cid, quote) => {
    const n = notesById.get(id);
    if (!n) { problems.push(`${name}: the note ${id || "(none)"} is not on the list of notes`); return; }
    if (n.class !== cid) problems.push(`${name}: the note ${id} is from another class`);
    const qb = quoteProblem(n.file, quote, "student's note"); if (qb) problems.push(`${name}: ${qb}`);
  };

  const dt = seen("Due date");
  for (const x of g.dates || []) {
    const name = dt(x); if (!name) continue; noScore(name, x); inClass(name, x.class);
    const o = { id: x.id, class: x.class, title: need(name, x.title, "the title", 70), kind: KINDS.includes(x.kind) ? x.kind : (problems.push(`${name}: the kind is one of ${KINDS.join(", ")}`), x.kind) };
    o.due = isDay(x.due) ? x.due : (problems.push(`${name}: due is a day like 2026-12-02`), x.due);
    if (x.time != null && x.time !== "") { if (isClock(x.time)) o.time = x.time; else problems.push(`${name}: the time is like 23:59`); }
    if (x.own) o.own = true;
    const bad = x.own ? "own" : fileProblem(x.file); if (bad && !x.own) problems.push(`${name}: the source ${x.file} ${bad}`); if (!x.own) o.file = x.file;
    if (!x.own) { o.source = x.source == null ? "syllabus" : FROM.includes(x.source) ? x.source : (problems.push(`${name}: the source is one of ${FROM.join(", ")}`), "syllabus"); if (line(x.from, 200)) o.from = need(name, x.from, "who it is from", 90, false); else if (o.source === "message") problems.push(`${name}: a message needs from, like "Dr. Calder in (the app), December 28"`); o.quote = need(name, x.quote, "the quote", 400, false); }
    if (x.worth != null) { if (Number.isInteger(x.worth) && x.worth > 0 && x.worth <= 100) o.worth = x.worth; else problems.push(`${name}: worth is the whole percent the syllabus gives this work, 1 to 100`); }
    if (x.steps != null && !Array.isArray(x.steps)) problems.push(`${name}: steps is a list`);
    else if ((x.steps || []).length) { if (x.steps.length > 8) problems.push(`${name}: at most 8 steps`); o.steps = x.steps.slice(0, 8).map((p, i) => Object.assign({ text: need(name, p && p.text, "step " + (i + 1), 80) }, p && p.done ? { done: true } : {})); }
    if (x.covers != null && !Array.isArray(x.covers)) problems.push(`${name}: covers is a list`);
    else if ((x.covers || []).length) o.covers = x.covers.slice(0, 20).map((c) => { const v = { topic: need(name, c && c.topic, "a topic", 80) }; if (c && c.note) { const n = notesById.get(c.note); if (n && n.class === x.class) v.note = c.note; else problems.push(`${name}: the topic ${v.topic} names a note that is not in this class`); } return v; });
    if (x.moves != null) { if (x.moves !== x.id && (g.dates || []).some((d) => d && d.id === x.moves && d.class === x.class)) o.moves = x.moves; else problems.push(`${name}: moves names the due date it replaces, in the same class`); }
    if (x.done) { o.done = true; o.doneOn = isDay(x.doneOn) && x.doneOn <= T ? x.doneOn : T; }
    if (ID.test(x.movedTo || "")) o.movedTo = x.movedTo; if (x.oldOnCalendar) o.oldOnCalendar = true;
    o.said = isDay(x.said) ? x.said : o.due;
    if (o.quote && !bad) {
      const qb = quoteProblem(o.file, o.quote, "syllabus");
      if (qb) problems.push(`${name}: ${qb}`);
      else {
        o.page = pageOf(o.file, o.quote);
        if (isDay(o.said) && !daysNamed(o.quote).has(o.said.slice(5))) problems.push(`${name}: the quote does not name ${o.said}. Quote the sentence that gives this due date`);
        const years = isDay(o.said) ? yearsNamed(o.quote, o.said.slice(5)) : new Set(); if (years.size && !years.has(o.said.slice(0, 4))) problems.push(`${name}: the quote says ${[...years].join(" or ")}, not ${o.said.slice(0, 4)}`);
      }
    }
    const hand = !!(x.hand && x.hand.due);
    if (!hand && !o.own && o.due !== o.said) problems.push(`${name}: the due day is the day the syllabus names. Only the student changes it`);
    o.status = ["found", "confirmed", "rejected"].includes(x.status) ? x.status : "found";
    o.by = by(x, "Study Buddy"); o.foundOn = isDay(x.foundOn) && x.foundOn <= T ? x.foundOn : T;
    if (o.status !== "found") { o.decidedBy = line(x.decidedBy || "you", 60); o.decidedOn = isDay(x.decidedOn) && x.decidedOn <= T ? x.decidedOn : T; }
    if (hand) { o.hand = { due: true }; o.handBy = line(x.handBy || "you", 60); }
    if (x.calendar === "asked" || x.calendar === "added") {
      if (o.status === "rejected") problems.push(`${name}: a date marked not a due date is not on the calendar`);
      o.calendar = x.calendar; if (x.askedOn) o.askedOn = String(x.askedOn).slice(0, 30); if (x.calendar === "added") o.addedOn = isDay(x.addedOn) && x.addedOn <= T ? x.addedOn : T;
    }
    l.dates.push(o);
  }
  const datesById = new Map(l.dates.map((d) => [d.id, d]));

  const card = seen("Card");
  for (const x of g.cards || []) {
    const name = card(x); if (!name) continue; noScore(name, x); inClass(name, x.class);
    const o = { id: x.id, class: x.class, note: x.note, quote: need(name, x.quote, "the quote", 300, false), front: need(name, x.front, "the front", 160), back: need(name, x.back, "the back", 300) };
    if (o.quote) ofNote(name, x.note, x.class, o.quote);
    if (o.back.split(" ").length > 60) problems.push(`${name}: the back is at most 60 words. A card is one fact`);
    o.by = by(x, "Study Buddy"); o.made = isDay(x.made) && x.made <= T ? x.made : T;
    const r = x.review || FRESH();
    if (!isDay(r.due) || !Number.isInteger(r.interval) || r.interval < 0 || r.interval > 365 || typeof r.ease !== "number" || r.ease < 1.3 || r.ease > 3 || !Number.isInteger(r.reps) || r.reps < 0 || !Number.isInteger(r.lapses) || r.lapses < 0 || (r.last != null && !(isDay(r.last) && r.last <= T))) problems.push(`${name}: the review is the helper's own record. Leave it as show gives it`);
    o.review = { due: r.due, interval: r.interval, ease: r.ease, reps: r.reps, lapses: r.lapses }; if (r.last) o.review.last = r.last;
    for (const k of NOSCORE) if (r[k] != null) problems.push(`${name}: a review has no ${k}`);
    const hand = {}; for (const k of ["front", "back"]) if (x.hand && x.hand[k]) hand[k] = true;
    if (Object.keys(hand).length) { o.hand = hand; o.handBy = line(x.handBy || "you", 60); }
    l.cards.push(o);
  }

  const qz = seen("Quiz");
  for (const x of g.quizzes || []) {
    const name = qz(x); if (!name) continue; noScore(name, x); inClass(name, x.class);
    const o = { id: x.id, class: x.class, by: by(x, "Study Buddy"), made: isDay(x.made) && x.made <= T ? x.made : T, questions: [] };
    const qs = Array.isArray(x.questions) ? x.questions : [];
    if (qs.length < 1 || qs.length > 10) problems.push(`${name}: a practice quiz has 1 to 10 questions`);
    const ids = new Set();
    for (const q of qs) {
      const qn = `${name} question ${q && q.id}`;
      if (!q || !ID.test(q.id || "") || ids.has(q.id)) { problems.push(`${qn}: each question has its own id`); continue; }
      ids.add(q.id); noScore(qn, q);
      const o2 = { id: q.id, note: q.note, quote: need(qn, q.quote, "the quote", 300, false), q: need(qn, q.q, "the question", 200), choices: [], answer: q.answer, why: need(qn, q.why, "why the answer is right", 300) };
      if (o2.quote) ofNote(qn, q.note, x.class, o2.quote);
      const ch = Array.isArray(q.choices) ? q.choices : [];
      if (ch.length < 2 || ch.length > 5) problems.push(`${qn}: a question has 2 to 5 choices`);
      ch.forEach((c, i) => o2.choices.push(need(qn, c, "choice " + (i + 1), 120)));
      if (new Set(o2.choices.map((c) => c.toLowerCase())).size !== o2.choices.length) problems.push(`${qn}: two choices say the same thing`);
      if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= ch.length) problems.push(`${qn}: answer is the number of the right choice, from 0`);
      if (q.picked != null) { if (Number.isInteger(q.picked) && q.picked >= 0 && q.picked < ch.length) { o2.picked = q.picked; o2.pickedOn = isDay(q.pickedOn) && q.pickedOn <= T ? q.pickedOn : T; } else problems.push(`${qn}: picked is the number of a choice`); }
      o.questions.push(o2);
    }
    l.quizzes.push(o);
  }

  const blk = seen("Study block");
  for (const x of g.plan || []) {
    const name = blk(x); if (!name) continue; noScore(name, x); inClass(name, x.class);
    const o = { id: x.id, class: x.class, for: x.for, title: need(name, x.title, "the title", 70) };
    const d = datesById.get(x.for);
    if (!d) problems.push(`${name}: it is for a due date (for) that is on the list`);
    else if (d.class !== x.class) problems.push(`${name}: its due date is in another class`);
    if (!isDay(x.day) || !isClock(x.start) || !isClock(x.end)) { problems.push(`${name}: a block has a day like 2026-11-29, a start and an end like 19:00`); l.plan.push(Object.assign(o, { day: x.day, start: x.start, end: x.end })); continue; }
    Object.assign(o, { day: x.day, start: x.start, end: x.end });
    const len = mins(x.end) - mins(x.start);
    if (len < 15 || len > 240) problems.push(`${name}: a study block is 15 minutes to 4 hours`);
    if (mins(x.start) < 6 * 60 || mins(x.end) > 23 * 60) problems.push(`${name}: a study block sits between 6:00 and 23:00`);
    if (x.late) o.late = true; // catching up on work that was overdue when the student planned this
    if (d && !x.late && (x.day > d.due || (x.day === d.due && d.time && mins(x.end) > mins(d.time)))) problems.push(`${name}: it ends after ${d.title} is due`);
    o.by = by(x, "Study Buddy"); if (line(x.what, 200)) o.what = need(name, x.what, "what to do", 90); if (x.done) { o.done = true; o.doneOn = isDay(x.doneOn) && x.doneOn <= T ? x.doneOn : T; }
    if (x.hand) { o.hand = true; o.handBy = line(x.handBy || "you", 60); }
    if (x.calendar === "asked" || x.calendar === "added") { o.calendar = x.calendar; if (x.askedOn) o.askedOn = String(x.askedOn).slice(0, 30); if (x.calendar === "added") o.addedOn = isDay(x.addedOn) && x.addedOn <= T ? x.addedOn : T; }
    l.plan.push(o);
  }
  const doc = seen("File");
  for (const x of g.files || []) {
    const name = doc(x); if (!name) continue;
    if (x.class != null) inClass(name, x.class);
    const o = { id: x.id, class: x.class == null ? null : x.class, name: need(name, x.name, "the name", 120, false), kind: FILE_KINDS.includes(x.kind) ? x.kind : (problems.push(`${name}: the kind is one of ${FILE_KINDS.join(", ")}`), "other") };
    if (x.class == null && o.kind !== "syllabus") problems.push(`${name}: a file belongs to a class`);
    if (x.file) { const bad = docProblem(x.file); if (bad) problems.push(`${name}: the file ${x.file} ${bad}`); o.file = x.file; }
    if (x.url) { let ok = false; try { ok = new URL(x.url).protocol === "https:"; } catch { ok = false; } if (ok && String(x.url).length < 1000) o.url = String(x.url); else problems.push(`${name}: the link is a full https address`); }
    if (!o.file && !o.url) problems.push(`${name}: give the file in this cabinet, or its link in Google Drive`);
    if (x.text) { const bad = fileProblem(x.text); if (bad) problems.push(`${name}: the text ${x.text} ${bad}`); o.text = x.text; }
    o.added = isDay(x.added) && x.added <= T ? x.added : T; o.by = by(x, "Study Buddy"); if (x.off) o.off = true;
    if (line(x.result, 200)) o.result = need(name, x.result, "the result", 90); // what reading it gave, when nothing came out of it
    l.files.push(o);
  }
  // A study block never sits on a class, a busy time or another block. A block moved by hand wins: the other one is named.
  const order = l.plan.slice().sort((a, b) => (b.hand ? 1 : 0) - (a.hand ? 1 : 0));
  const placed = Object.assign(EMPTY(), { classes: l.classes, busy: l.busy, plan: [] });
  for (const p of order) {
    if (p.done || p.day < T) continue;
    if (!isDay(p.day) || !isClock(p.start) || !isClock(p.end)) continue;
    const c = clash(placed, p.day, p.start, p.end, p.id);
    if (c) problems.push(`Study block ${p.id}: ${c}. Find another free time`);
    placed.plan.push(p);
  }

  l.dates.sort((a, b) => String(a.due).localeCompare(String(b.due)) || a.id.localeCompare(b.id));
  l.plan.sort((a, b) => String(a.day).localeCompare(String(b.day)) || String(a.start).localeCompare(String(b.start)));
  return { l, problems, counts: counts(l) };
}

const RANK = { exam: 0, paper: 1, project: 2, lab: 3, quiz: 4, homework: 5, reading: 6, post: 7, other: 8, reminder: 9 };
/** The numbers the page and the morning job both use. "This week" is today and the six days after it. */
export function counts(l, day = today()) {
  const end = addDays(day, 6), live = l.dates.filter((d) => d.status !== "rejected" && !d.done);
  const week = live.filter((d) => d.due >= day && d.due <= end);
  const main = week.slice().sort((a, b) => RANK[a.kind] - RANK[b.kind] || a.due.localeCompare(b.due))[0] || null;
  const studied = week.filter((d) => l.plan.some((p) => p.for === d.id && p.day >= addDays(day, -14)));
  return {
    week: week.length, main: main ? main.id : null,
    found: l.dates.filter((d) => d.status === "found").length,
    toCalendar: l.dates.filter((d) => d.status === "confirmed" && !d.done && !d.calendar && d.due >= day).length,
    studied: studied.length,
    cardsDue: l.cards.filter((c) => c.review.due <= day).length,
    blocks: l.plan.filter((p) => !p.done && p.day >= day && p.day <= end).length,
    blocksToCalendar: l.plan.filter((p) => !p.done && p.day >= day && !p.calendar).length,
  };
}

export function commit(l) {
  const out = Object.assign({}, l, { updated: new Date().toISOString() });
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(out, null, 1) + "\n");
  fs.renameSync(tmp, FILE);
  return out;
}

/** Saves a desk after a change, or says why not. was: the desk before a press on the page. A problem that was there
    already (a syllabus file someone deleted) does not stop the student from ticking off their work. */
export function save(l, was) {
  const known = new Set(was ? build(was).problems : []), b = build(l);
  b.problems = b.problems.filter((p) => !known.has(p));
  if (b.problems.length) return { ok: false, problems: b.problems };
  return { ok: true, l: commit(b.l), counts: b.counts };
}

const copy = (x) => JSON.parse(JSON.stringify(x));
/** Steps the student finished stay finished, and stay on the list when a newer list leaves them out. At most 8 in all. */
export function keepSteps(steps, had) {
  const done = (had || []).filter((o) => o.done), gone = done.filter((o) => !steps.some((p) => p.text === o.text));
  return [...gone.map((o) => ({ ...o })), ...steps.map((p) => (done.some((o) => o.text === p.text) ? { ...p, done: true } : p))].slice(0, 8);
}
/** Lays the agent's items over what is on disk now, by id. What the student decided or changed stays theirs. */
export function merge(cur, incoming, list) {
  const next = copy(cur), kept = [];
  for (const g of (incoming && incoming[list]) || []) {
    if (!g || typeof g !== "object") continue;
    const e = next[list].find((x) => x.id === g.id), n = copy(g);
    for (const k of ["hand", "handBy", "decidedBy", "decidedOn", "calendar", "askedOn", "addedOn", "done", "doneOn", "own", "colour", "picture", "off", "movedTo", "oldOnCalendar", "late"]) delete n[k];
    if (list === "dates" && Array.isArray(n.steps)) n.steps = keepSteps(n.steps.map((p) => ({ text: p && p.text })), e && e.steps);
    if (list === "dates") { delete n.said; delete n.page; }
    if (!e) {
      if (list === "dates") { n.status = "found"; n.foundOn = today(); }
      if (list === "cards") { if (n.review) kept.push(`${n.id}: the review schedule is the helper's, so it starts today`); n.review = FRESH(); }
      if (list === "quizzes") for (const q of n.questions || []) { delete q.picked; delete q.pickedOn; }
      if (list === "plan" && n.day && n.day < today()) { kept.push(`${n.id}: left out, it is in the past`); continue; }
      if (list === "plan" && next.dates.some((d) => d.id === n.for && d.status === "rejected")) { kept.push(`${n.id}: left out, the student marked ${n.for} as not a due date`); continue; }
      next[list].push(n); continue;
    }
    if (list === "files") {
      if (e.by !== "Study Buddy") { delete n.name; delete n.file; delete n.by; }
      if (!n.result) delete e.result;
      Object.assign(e, n);
    } else if (list === "dates") {
      if (e.own) { kept.push(`${e.id}: the student wrote this one in, only its steps and topics were added`); for (const k of ["steps", "covers"]) if (n[k]) e[k] = n[k]; continue; }
      if (e.status !== "found") {
        if (g.status && g.status !== e.status) kept.push(`${e.id}: ${e.decidedBy || "the student"} already checked it, left as it is`);
        if (g.due && g.due !== e.due) kept.push(`${e.id}: kept the date ${e.decidedBy || "the student"} checked (${e.due}). If the syllabus changed, add the new sentence as a new date`);
        else if (g.time != null && g.time !== (e.time || "")) kept.push(`${e.id}: kept the time ${e.decidedBy || "the student"} checked (${e.time || "none"}). If it changed, add the new sentence as a new date with moves`);
        delete n.status; delete n.due; delete n.time; delete n.quote; delete n.file;
      } else delete n.status;
      if (e.hand && e.hand.due) { delete n.due; delete n.time; delete n.quote; delete n.file; }
      else if (n.due) e.said = n.due;
      Object.assign(e, n);
    } else if (list === "cards") {
      delete n.review; delete n.made;
      for (const k of ["front", "back"]) if (e.hand && e.hand[k] && n[k] != null && n[k] !== e[k]) { kept.push(`${e.id}: kept the ${k} ${e.handBy || "the student"} wrote`); delete n[k]; }
      Object.assign(e, n);
    } else if (list === "quizzes") {
      const old = new Map((e.questions || []).map((q) => [q.id, q]));
      for (const q of n.questions || []) {
        const o = old.get(q.id); delete q.picked; delete q.pickedOn;
        if (o && o.picked != null && o.q === q.q && JSON.stringify(o.choices) === JSON.stringify(q.choices) && o.answer === q.answer) { q.picked = o.picked; q.pickedOn = o.pickedOn; }
      }
      Object.assign(e, n);
    } else if (list === "plan") {
      if (e.done) { kept.push(`${e.id}: the student did this one already, left as it is`); continue; }
      if (e.hand || e.calendar) {
        if (["day", "start", "end"].some((k) => n[k] != null && n[k] !== e[k])) kept.push(`${e.id}: kept the time ${e.hand ? (e.handBy || "the student") + " moved it to" : "on the calendar"} (${e.day} ${e.start})`);
        delete n.day; delete n.start; delete n.end;
      }
      Object.assign(e, n);
    } else Object.assign(e, n);
  }
  return { next, kept };
}

// ── The agent's commands. Every one prints JSON. ────────────────────────────────────────────────────────────────
const readArg = (v) => (v && v.startsWith("@") ? fs.readFileSync(path.resolve(v.slice(1)), "utf8") : v);
const out = (o) => console.log(JSON.stringify(o, null, 1));
const fail = (msg, more) => { out(Object.assign({ ok: false, error: msg }, more || {})); process.exitCode = 1; };
function json(arg, key) {
  let v; try { v = JSON.parse(readArg(arg || "")); } catch { return null; }
  if (key && !Array.isArray(v && v[key])) return null;
  return v;
}
/** The example desk: the demo's files carry [DEMO] in the student's name. */
export const isExample = (l) => /\[DEMO\]/.test((l && l.student) || "");
/** The desk without the example: every item tagged [DEMO] goes, and so does whatever was made from one (a card from an
    example note, a study block for an example date). Anything of the student's own stays, and no file is touched. */
export function withoutExample(cur, name) {
  const tagged = (x) => JSON.stringify(x).includes("[DEMO]");
  const next = EMPTY(); next.student = String(name || "").replace(/\[DEMO\]/g, "").trim(); next.theme = cur.theme || {};
  // The page's own example carries no [DEMO] on its items: all of it goes.
  if (cur.sample) return next;
  next.classes = cur.classes.filter((c) => !tagged(c));
  const cls = new Set(next.classes.map((c) => c.id));
  next.notes = cur.notes.filter((n) => !tagged(n) && cls.has(n.class));
  next.dates = cur.dates.filter((d) => !tagged(d) && cls.has(d.class));
  const notes = new Set(next.notes.map((n) => n.id)), dates = new Set(next.dates.map((d) => d.id));
  next.cards = cur.cards.filter((c) => !tagged(c) && notes.has(c.note));
  next.quizzes = cur.quizzes.filter((q) => !tagged(q) && cls.has(q.class) && (q.questions || []).every((x) => notes.has(x.note)));
  next.plan = cur.plan.filter((p) => !tagged(p) && cls.has(p.class) && (!p.for || dates.has(p.for)));
  next.files = cur.files.filter((f) => !tagged(f) && (f.class == null || cls.has(f.class)));
  // Busy times came from the example's calendar; the next calendar read brings the student's own.
  return next;
}
const UNDO = path.join(appDir, "data", "undo.json");
/** Keeps what one press on the page changed, so Undo can put exactly that back. was and now: the desk before and after. */
export function remember(was, now) {
  const items = [];
  for (const list of ["dates", "plan", "files"]) for (const id of new Set([...was[list], ...now[list]].map((x) => x.id))) {
    const a = was[list].find((x) => x.id === id) || null, b = now[list].find((x) => x.id === id) || null;
    if (JSON.stringify(a) !== JSON.stringify(b)) items.push({ list, id, was: a, now: b });
  }
  if (!items.length) return null;
  let all = []; try { all = JSON.parse(fs.readFileSync(UNDO, "utf8")); } catch { all = []; }
  const key = randomUUID().slice(0, 8);
  fs.writeFileSync(UNDO, JSON.stringify([{ key, items }, ...(Array.isArray(all) ? all : [])].slice(0, 6)));
  return key;
}
/** Puts back what a press changed. False when any of it was changed again after that, or it is too long ago. */
export function putBack(l, key) {
  let all = []; try { all = JSON.parse(fs.readFileSync(UNDO, "utf8")); } catch { return false; }
  const u = Array.isArray(all) && all.find((x) => x.key === key); if (!u) return false;
  const at = (i) => l[i.list].findIndex((x) => x.id === i.id);
  if (u.items.some((i) => JSON.stringify(l[i.list][at(i)] || null) !== JSON.stringify(i.now))) return false;
  for (const i of u.items) { const n = at(i); if (n < 0) l[i.list].push(i.was); else if (i.was) l[i.list][n] = i.was; else l[i.list].splice(n, 1); }
  return true;
}
/** The example as the page shows it, stored on the first save made on it so that save has a desk to land on. Its notes
    and syllabi live in the page, not in files, so it is kept as given and marked sample; own drops all of it. A desk
    file that holds anything is never replaced. Answers { latest, made }, or null when it is not the example. */
export function keepExample(given) {
  if (fs.existsSync(FILE)) { const l = current(); if (LISTS.some((k) => l[k].length)) return { latest: l }; }
  if (!given || !isExample(given) || !Array.isArray(given.classes)) return null;
  const l = EMPTY();
  for (const k of Object.keys(l)) if (k !== "updated" && given[k] != null) l[k] = given[k];
  for (const k of LISTS) if (!Array.isArray(l[k])) l[k] = [];
  // Its sentences name days counted from the day it was kept.
  return { latest: commit(Object.assign(l, { sample: true, sampleDay: today() })), made: true };
}
const HELP = 'Commands: show [--all], own ["Name"], student "Name" [--school "School"] [--term "Fall term"], classes @classes.json, busy @busy.json, notes @notes.json, dates @dates.json, cards @cards.json, quiz @quiz.json, plan @plan.json, files @files.json, week @week.json, calendar added|removed <date ids...>, plan added|removed <block ids...>, plan moved @plan.json';

export function cli(argv) {
  try { locked(() => command(argv)); } catch (e) { if (!(e instanceof Busy)) throw e; fail(e.message); }
}
const mark = (x, how) => { if (how === "added") Object.assign(x, { calendar: "added", addedOn: today() }); else for (const k of ["calendar", "addedOn", "askedOn"]) delete x[k]; };
function command(argv) {
  const [cmd, ...rest] = argv;
  let cur;
  try { cur = current(); } catch (e) { if (e instanceof Damaged) return fail(e.message); throw e; }
  const opt = (name) => { const i = rest.indexOf("--" + name); return i >= 0 ? rest[i + 1] : null; };
  const done = (l, extra) => { const r = save(l); if (!r.ok) return fail("Nothing was saved.", { problems: r.problems }); out(Object.assign({ ok: true, saved: true, counts: r.counts }, extra || {})); };
  if (cmd === "show") {
    const all = rest.includes("--all"), T = today();
    return out({ ok: true, today: T, example: isExample(cur), student: cur.student, school: cur.school, term: cur.term, counts: counts(cur), classes: cur.classes, busy: cur.busy.filter((b) => all || b.day >= T), notes: cur.notes,
      dates: all ? cur.dates : cur.dates.filter((d) => d.due >= addDays(T, -7)), cards: all ? cur.cards : cur.cards.filter((c) => c.review.due <= addDays(T, 7)), quizzes: cur.quizzes, plan: all ? cur.plan : cur.plan.filter((p) => p.day >= T), files: cur.files.filter((f) => !f.off),
      toRead: cur.files.filter((f) => !f.off && f.kind === "syllabus" && f.file && (!f.text || f.class == null) && !f.result).map((f) => f.file),
      note: (isExample(cur) ? "This desk is the made-up example. Run own first: it drops every example item, then add only what you found. " : "") + "toRead lists syllabi the student added that nobody has read yet: give each one its class, or a result when nothing came out of it. A date with status confirmed or rejected, hand.due, done or own is the student's. A card's hand fields, its review, a block with hand or calendar, and a quiz's picked answers are theirs too. The helper keeps them; leave them. Never write graded work, grades, GPA, scores or rankings: the helper refuses them." });
  }
  // The first real run: every example item goes, so the page never mixes the example with the student's own.
  if (cmd === "own") {
    if (!isExample(cur)) return out({ ok: true, saved: false, note: "The desk is already the student's own. Nothing was dropped." });
    return done(withoutExample(cur, rest.join(" ")), { note: "Every example item is gone. Add only what you found in connected services, the student's own files or your own web search. Skip every file tagged [DEMO]." });
  }
  if (cmd === "student") {
    const i = rest.findIndex((x) => x.startsWith("--")), name = (i < 0 ? rest : rest.slice(0, i)).join(" ");
    if (!name) return fail('Give the name: student "Name" [--school "School"] [--term "Fall term"]');
    return done(Object.assign(copy(cur), { student: name }, opt("school") ? { school: opt("school") } : {}, opt("term") ? { term: opt("term") } : {}));
  }
  if (cmd === "busy") { const v = json(rest[0], "busy"); if (!v) return fail("Give the busy times as JSON: busy @busy.json, shaped { \"busy\": [{ id, day, start, end, what }] }. It replaces the list."); return done(Object.assign(copy(cur), { busy: v.busy })); }
  if (["classes", "notes", "dates", "cards", "plan", "files"].includes(cmd)) {
    const v = json(rest[0], cmd);
    if (cmd === "plan" && (rest[0] === "added" || rest[0] === "removed")) {
      const next = copy(cur), ids = rest.slice(1), miss = ids.filter((id) => !next.plan.some((p) => p.id === id));
      if (!ids.length || miss.length) return fail(`Name the study blocks: plan ${rest[0]} <id> <id>` + (miss.length ? ". Not on the list: " + miss.join(", ") : ""));
      for (const p of next.plan) if (ids.includes(p.id)) mark(p, rest[0]);
      return done(next, { note: rest[0] === "added" ? "Marked on the calendar. Only mark them after the student said yes and you added them." : "No longer marked as on the calendar. Only do this when the event is not there any more." });
    }
    // An event the student moved in their calendar: the block follows it. Only for blocks that are on the calendar.
    if (cmd === "plan" && rest[0] === "moved") {
      const m = json(rest[1], "plan"); if (!m) return fail('Give the times the calendar has now: plan moved @plan.json, shaped { "plan": [{ id, day, start, end }] }');
      const next = copy(cur), bad = m.plan.filter((g) => !next.plan.some((p) => p.id === (g && g.id) && p.calendar === "added" && !p.done));
      if (bad.length) return fail("Only a block that is on the calendar moves this way: " + bad.map((g) => (g && g.id) || "(no id)").join(", "));
      for (const g of m.plan) { const p = next.plan.find((x) => x.id === g.id); for (const k of ["day", "start", "end"]) if (g[k]) p[k] = g[k]; }
      return done(next, { note: "The blocks sit where the calendar has them." });
    }
    if (!v) return fail(`Give them as JSON: ${cmd} @${cmd}.json, shaped { "${cmd}": [...] }`);
    const m = merge(cur, v, cmd);
    return done(m.next, { kept: m.kept });
  }
  if (cmd === "quiz") {
    const v = json(rest[0]); const q = v && (v.quiz || v);
    if (!q || typeof q !== "object" || !q.id) return fail('Give the quiz as JSON: quiz @quiz.json, shaped { "quiz": { id, class, questions: [{ id, note, quote, q, choices: [...], answer, why }] } }');
    const m = merge(cur, { quizzes: [q] }, "quizzes");
    return done(m.next, { kept: m.kept, note: "It is a practice quiz on the Study page. It is never graded or scored." });
  }
  // The week's busy times and the study blocks that move because of them, checked together: one alone could never be saved.
  if (cmd === "week") {
    const v = json(rest[0], "busy"); if (!v || !Array.isArray(v.plan)) return fail('Give both as JSON: week @week.json, shaped { "busy": [{ id, day, start, end, what }], "plan": [{ id, class, for, title, what, day, start, end }] }. busy replaces the list; plan adds or moves blocks.');
    const m = merge(Object.assign(copy(cur), { busy: v.busy }), v, "plan");
    return done(m.next, { kept: m.kept });
  }
  if (cmd === "calendar") {
    if (rest[0] !== "added" && rest[0] !== "removed") return fail("calendar added <date ids...>, after the student said yes and you added them, or calendar removed <date ids...> when the events are not there any more.");
    const next = copy(cur), ids = rest.slice(1), bad = ids.filter((id) => { const d = next.dates.find((x) => x.id === id); return !d || d.status !== "confirmed"; });
    if (!ids.length || bad.length) return fail("Name the confirmed due dates" + (bad.length ? ". Not confirmed or not on the list: " + bad.join(", ") : ""));
    for (const d of next.dates) if (ids.includes(d.id)) mark(d, rest[0]);
    return done(next, { note: rest[0] === "added" ? "Marked on the calendar. Only mark them after the student said yes and you added them." : "No longer marked as on the calendar." });
  }
  fail(HELP);
}
