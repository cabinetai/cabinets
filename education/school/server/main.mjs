// The Education page's own server: what the student does by hand on the page.
//   GET  /ping
//   GET  /note?id=<note id>                              the text of one of the student's notes, to read beside a card
//   POST /due    { id, action: "confirm" | "reject" | "reopen" }   a due date found in a syllabus: right, not a due date, or back to check
//   POST /due    { id, action: "change", due: "YYYY-MM-DD" }      the right day, when it differs from the syllabus
//   POST /due    { action: "asked" | "unasked", ids: [...] }      the page asked for the OK to add these dates to the calendar, or stops waiting
//   POST /undo   { key }                                         puts back what one press changed (every answer to a change gives its key)
//   POST /due    { id, action: "done", done }  { id, action: "step", step: 0, done }   work marked done, or one step of it
//   POST /due    { action: "add", class, title, kind, due, time? }  { id, action: "remove" }   a due date the student writes in
//   POST /plan   { action: "add", for, day, start, minutes }  { id, action: "done", done }  { id, action: "remove" }   study time
//   POST /class  { id, set: { colour?, picture?, hours?, email? } }   POST /look { picture?, accent? }
//   POST /file?name=<file name>&class=<id>&kind=<kind>   a class file or syllabus itself as the body, kept in this cabinet
//   POST /files  { id, set: { name?, class?, kind? } } | { id, action: "off" | "on" | "again" }   off the page (the file itself stays), or read it once more
//   POST /review { id, grade: "again" | "hard" | "good" | "easy" } one card reviewed; the helper schedules the next review
//   POST /card   { id, set: { front?, back? } }                  the student's own words on a card
//   POST /quiz   { id, question, choice } | { id, action: "reset", missed? } a practice answer, or start the quiz over (missed: only those)
//   POST /plan   { id, day, start }                              a study block moved by hand (it keeps its length)
//   POST /plan   { action: "asked", ids: [...] }                  the page asked for the OK to put these blocks on the calendar
//   POST /example { example }                                   the page's example, stored before the first change to it (never over a desk)
// Nothing here sends anything or touches a calendar. That happens only after the student says yes in the chat.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { current, save, Damaged, Busy, locked, isExample, withoutExample, FILE_KINDS, FILE_TYPES, KINDS, COLOURS, PICTURES, today, addDays, isDay, isClock, mins, clock, schedule, clash, textProblem, root, GRADES_OF_RECALL, keepExample, commit, keepSteps, remember, putBack } from "./lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const APP = process.env.CABINET_APP_PATH || "";
const LIMIT = 64 * 1024, MAX_FILE = 25 * 1024 * 1024;

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
function who(req) {
  try { const u = JSON.parse(decodeURIComponent(req.headers["x-cabinet-user"] || "")); return { name: String((u && u.name) || "you").slice(0, 60), role: (u && u.role) || "viewer" }; }
  catch { return { name: "you", role: "viewer" }; }
}
function body(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= LIMIT) chunks.push(c); });
    req.on("end", () => { if (size > LIMIT) return reject(new Error("too large")); try { const b = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}; if (!b || typeof b !== "object" || Array.isArray(b)) throw 0; resolve(b); } catch { reject(new Error("not JSON")); } });
    req.on("error", reject);
  });
}
function bytes(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= MAX_FILE) chunks.push(c); });
    req.on("end", () => (size > MAX_FILE ? reject(new Refusal(413, "That file is larger than 25 MB.")) : resolve(Buffer.concat(chunks)))); req.on("error", reject);
  });
}
const slug = (v, max = 48) => String(v || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, max).replace(/-+$/, "");
const newId = (list, base) => { const b = (slug(base, 40) || "item"); let id = b.length > 1 ? b : b + "-1", n = 2; while (list.some((x) => x.id === id)) id = `${b}-${n++}`; return id; };
class Refusal extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const no = (status, msg) => { throw new Refusal(status, msg); };
const clean = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim();
const find = (list, id, what) => list.find((x) => x.id === id) || no(404, `That ${what} is not here any more. Reload and try again.`);
const ids = (b) => (Array.isArray(b.ids) && b.ids.length && b.ids.length <= 200 && b.ids.every((x) => typeof x === "string") ? b.ids : no(400, "Say which ones."));

/** A date that replaces another (an email moved it): the old day goes, and its study time and finished work move over. */
function takeOver(l, d, person) {
  const was = d.moves && l.dates.find((x) => x.id === d.moves); if (!was || was.status === "rejected") return;
  if (was.calendar === "added") d.oldOnCalendar = true;
  Object.assign(was, { status: "rejected", movedTo: d.id, decidedBy: person.name, decidedOn: today() }); delete was.calendar; delete was.askedOn; delete was.addedOn;
  l.plan.forEach((p) => { if (p.for === was.id) p.for = d.id; });
  if (was.steps) d.steps = d.steps ? keepSteps(d.steps, was.steps) : was.steps;
  for (const k of ["covers", "worth"]) if (was[k] && !d[k]) d[k] = was[k];
  if (was.done) Object.assign(d, { done: true, doneOn: was.doneOn });
}
/** Work whose day or time has passed and that is not done: the student may still plan time to catch up. */
const overdue = (d) => { const n = new Date(); return !d.done && (d.due < today() || (d.due === today() && !!d.time && mins(d.time) <= n.getHours() * 60 + n.getMinutes())); };

const ROUTES = {
  due(l, b, person) {
    if (b.action === "asked") {
      const list = ids(b).map((id) => find(l.dates, id, "due date"));
      if (list.some((d) => d.status !== "confirmed")) no(409, "Only dates you checked go on your calendar. Confirm them first.");
      if (list.some((d) => d.calendar === "added")) no(409, "One of those dates is already on your calendar.");
      const at = new Date().toISOString(); list.forEach((d) => { d.calendar = "asked"; d.askedOn = at; });
      return `${person.name} asked for the OK to add ${list.length === 1 ? "a due date" : list.length + " due dates"} to the calendar`;
    }
    if (b.action === "unasked") { const list = ids(b).map((id) => find(l.dates, id, "due date")).filter((d) => d.calendar === "asked"); list.forEach((d) => { delete d.calendar; delete d.askedOn; }); return list.length ? `${person.name} stopped waiting for the calendar` : null; }
    if (b.action === "add") {
      find(l.classes, b.class, "class"); const title = clean(b.title);
      if (!title || title.length > 70) no(400, "Give it a short name, up to 70 characters.");
      if (!KINDS.includes(b.kind)) no(400, "Pick what kind of work it is.");
      if (!isDay(b.due) || b.due < addDays(today(), -60) || b.due > addDays(today(), 400)) no(400, "Pick the day it is due.");
      if (b.time && !isClock(b.time)) no(400, "The time is like 14:00.");
      l.dates.push(Object.assign({ id: newId(l.dates, title), class: b.class, title, kind: b.kind, due: b.due, own: true, status: "confirmed", by: person.name, decidedBy: person.name }, b.time ? { time: b.time } : {}));
      return `${person.name} added a due date`;
    }
    if (b.action === "confirm" && b.ids) { const n = ids(b).map((id) => ROUTES.due(l, { id, action: "confirm" }, person)).filter(Boolean).length; return n ? `${person.name} confirmed ${n} due dates` : null; }
    const d = find(l.dates, b.id, "due date");
    if (b.action === "done") { if (!!d.done === !!b.done) return null; if (b.done) Object.assign(d, { done: true, doneOn: today() }); else { delete d.done; delete d.doneOn; } return `${person.name} marked work ${b.done ? "done" : "not done"}`; }
    if (b.action === "step") { const st = (d.steps || [])[b.step] || no(404, "That step is not here any more. Reload and try again."); if (!!st.done === !!b.done) return null; if (b.done) st.done = true; else delete st.done; return `${person.name} ticked a step`; }
    if (b.action === "remove") { if (!d.own) no(409, "This one was read from your class files. Mark it as not a due date instead."); if (d.calendar === "added") no(409, "That date is on your calendar already. Take it off there first."); l.dates.splice(l.dates.indexOf(d), 1); l.plan = l.plan.filter((p) => p.for !== d.id); return `${person.name} removed a due date`; }
    const decide = (status) => Object.assign(d, { status, decidedBy: person.name, decidedOn: today() });
    if (b.action === "reopen") {
      if (d.status === "found") return null;
      if (d.calendar === "added") no(409, "That date is on your calendar already. Change it there and here with Change date.");
      // Taking back a moved date brings the old one back, with its study time.
      const back = d.moves && l.dates.find((x) => x.id === d.moves && x.movedTo === d.id);
      if (back) { back.status = "confirmed"; delete back.movedTo; l.plan.forEach((p) => { if (p.for === d.id && p.day <= back.due) p.for = back.id; }); }
      d.status = "found"; delete d.decidedBy; delete d.decidedOn; delete d.calendar; delete d.askedOn;
      return `${person.name} put a due date back to check`;
    }
    if (b.action === "confirm") {
      if (d.status === "confirmed") return null; decide("confirmed");
      takeOver(l, d, person);
      return `${person.name} confirmed a due date`;
    }
    if (b.action === "reject") {
      if (d.calendar === "added") no(409, "That date is on your calendar already. Take it off there first.");
      decide("rejected"); delete d.calendar; delete d.askedOn;
      // Study time for something that is not due goes too, unless it is on the calendar already.
      l.plan = l.plan.filter((p) => p.for !== d.id || p.calendar === "added");
      return `${person.name} marked a date as not a due date`;
    }
    if (b.action === "change") {
      if (!isDay(b.due)) no(400, "Pick the day it is really due.");
      if (b.due < addDays(today(), -60) || b.due > addDays(today(), 400)) no(400, "That day is too far from this term. Check the year.");
      if (d.due === b.due && d.status === "confirmed") return null;
      if (d.calendar === "added" && d.due !== b.due) { delete d.calendar; delete d.addedOn; }
      Object.assign(d, { due: b.due, hand: { due: true }, handBy: person.name }); decide("confirmed"); delete d.askedOn; if (d.calendar === "asked") delete d.calendar;
      takeOver(l, d, person);
      return `${person.name} changed a due date`;
    }
    no(400, "A due date is confirmed, changed, marked not a due date or put back to check.");
  },
  review(l, b, person) {
    const c = find(l.cards, b.id, "card");
    if (!GRADES_OF_RECALL.includes(b.grade)) no(400, "Say how well you knew it: again, hard, good or easy.");
    if (c.review.due > today()) no(409, "That card is not due yet. It comes back on " + c.review.due + ".");
    c.review = schedule(c.review, b.grade, today());
    return `${person.name} reviewed a card`;
  },
  card(l, b, person) {
    const c = find(l.cards, b.id, "card");
    const set = b.set && typeof b.set === "object" ? b.set : no(400, "Say what to change.");
    const keys = Object.keys(set); if (!keys.length || keys.some((k) => k !== "front" && k !== "back")) no(400, "A card has a front and a back.");
    let changed = 0;
    for (const k of keys) {
      const v = clean(set[k]), max = k === "front" ? 160 : 300;
      if (!v) no(400, "Write the " + k + ", or leave it as it was.");
      if (v.length > max) no(400, "Keep the " + k + " under " + max + " characters. A card is one fact.");
      const bad = textProblem(v); if (bad) no(400, "That " + k + " " + bad + ".");
      if (v === c[k]) continue;
      c[k] = v; c.hand = Object.assign({}, c.hand, { [k]: true }); changed++;
    }
    if (!changed) return null;
    c.handBy = person.name;
    return `${person.name} changed a card`;
  },
  quiz(l, b, person) {
    const z = find(l.quizzes, b.id, "quiz");
    if (b.action === "reset") { if (!z.questions.some((q) => q.picked != null)) return null; z.questions.forEach((q) => { if (b.missed && q.picked === q.answer) return; delete q.picked; delete q.pickedOn; }); return `${person.name} started a practice quiz over`; }
    const q = z.questions.find((x) => x.id === b.question) || no(404, "That question is not in the quiz any more. Reload and try again.");
    if (!Number.isInteger(b.choice) || b.choice < 0 || b.choice >= q.choices.length) no(400, "Pick one of the choices.");
    if (q.picked != null) no(409, "You answered that one. Press Start over to try the quiz again.");
    Object.assign(q, { picked: b.choice, pickedOn: today() });
    return `${person.name} answered a practice question`;
  },
  plan(l, b, person) {
    if (b.action === "asked") {
      const list = ids(b).map((id) => find(l.plan, id, "study block"));
      if (list.some((p) => p.calendar === "added")) no(409, "One of those blocks is already on your calendar.");
      if (list.some((p) => p.day < today())) no(409, "One of those blocks is in the past.");
      const at = new Date().toISOString(); list.forEach((p) => { p.calendar = "asked"; p.askedOn = at; });
      return `${person.name} asked for the OK to put ${list.length === 1 ? "a study block" : list.length + " study blocks"} on the calendar`;
    }
    const free = (d, day, start, end, skip) => {
      if (!isDay(day) || !isClock(start) || day < today()) no(400, "Pick today or a later day, and a start time.");
      if (mins(start) < 6 * 60 || end > 23 * 60) no(400, "Keep study time between 6:00 and 23:00.");
      if (d && !overdue(d) && (day > d.due || (day === d.due && d.time && end > mins(d.time)))) no(400, `That is after ${d.title} is due. Pick an earlier time.`);
      const c = clash(l, day, start, clock(end), skip); if (c) no(409, `That time is taken: ${c}.`);
    };
    if (b.action === "add") {
      const d = find(l.dates, b.for, "due date"), len = [30, 45, 60, 90, 120].includes(b.minutes) ? b.minutes : 60;
      if (!isClock(b.start)) no(400, "Pick a start time."); free(d, b.day, b.start, mins(b.start) + len);
      l.plan.push({ id: newId(l.plan, "study " + d.id), class: d.class, for: d.id, title: d.title.slice(0, 70), day: b.day, start: b.start, end: clock(mins(b.start) + len), hand: true, handBy: person.name, by: person.name, ...(overdue(d) ? { late: true } : {}) });
      return `${person.name} planned study time`;
    }
    const p = find(l.plan, b.id, "study block");
    if (b.action === "done") { if (!!p.done === !!b.done) return null; if (b.done) Object.assign(p, { done: true, doneOn: today() }); else { delete p.done; delete p.doneOn; } return `${person.name} marked study time ${b.done ? "done" : "not done"}`; }
    if (b.action === "remove") { if (p.calendar === "added") no(409, "That block is on your calendar. Take it off there first."); l.plan.splice(l.plan.indexOf(p), 1); return `${person.name} removed study time`; }
    if (p.calendar === "added") no(409, "That block is on your calendar. Move it there, and the Study Buddy brings the new time in.");
    if (!isClock(b.start)) no(400, "Pick a day and a start time.");
    const end = mins(b.start) + mins(p.end) - mins(p.start);
    const d = l.dates.find((x) => x.id === p.for); free(d, b.day, b.start, end, p.id);
    if (p.day === b.day && p.start === b.start) return null;
    Object.assign(p, { day: b.day, start: b.start, end: clock(end), hand: true, handBy: person.name }); if (d && overdue(d)) p.late = true; if (p.calendar === "asked") { delete p.calendar; delete p.askedOn; }
    return `${person.name} moved a study block`;
  },
  class(l, b, person) {
    const c = find(l.classes, b.id, "class"), set = b.set && typeof b.set === "object" ? b.set : no(400, "Say what to change.");
    if (set.colour != null) { if (!COLOURS.includes(set.colour)) no(400, "Pick one of the colours."); c.colour = set.colour; }
    if (set.picture != null) { if (!PICTURES.includes(set.picture)) no(400, "Pick one of the pictures."); c.picture = set.picture; }
    return `${person.name} changed how a class looks`;
  },
  look(l, b, person) {
    if (b.picture != null) { if (!PICTURES.includes(b.picture)) no(400, "Pick one of the pictures."); l.theme.picture = b.picture; delete l.theme.accent; }
    if (b.accent != null) { if (!/^#[0-9a-f]{6}$/i.test(b.accent)) no(400, "Pick one of the colours."); l.theme.accent = b.accent; }
    return `${person.name} changed the look`;
  },
  files(l, b, person) {
    const f = find(l.files, b.id, "file");
    if (b.action === "off" || b.action === "on") { if (b.action === "off") f.off = true; else delete f.off; return `${person.name} ${b.action === "off" ? "took a file off" : "put a file back on"} the page`; }
    if (b.action === "again") { if (!f.result) return null; delete f.result; return `${person.name} asked to read a file again`; }
    const set = b.set && typeof b.set === "object" ? b.set : no(400, "Say what to change.");
    if (set.name != null) { const n = clean(set.name); if (!n || n.length > 120) no(400, "Give the file a name, up to 120 characters."); f.name = n; }
    if (set.kind != null) { if (!FILE_KINDS.includes(set.kind)) no(400, "Pick what kind of file it is."); f.kind = set.kind; }
    if (set.class != null) f.class = find(l.classes, set.class, "class").id;
    return `${person.name} changed a file`;
  },
};

/** Keeps a file the student picked, as it is, in this cabinet: a syllabus in syllabi/, a calendar file in calendar/ and
    the rest in files/<class>/. Nothing is written over. Dropping their own syllabus on the example starts their own desk. */
function keepFile(l, q, buf, person) {
  const name = clean(q.get("name")).replace(/[\u0000-\u001f\u007f]/g, "").replace(/^.*[\\/]/, "").slice(0, 120), ext = path.extname(name).slice(1).toLowerCase();
  if (!buf.length) no(400, "That file is empty.");
  if (ext !== "ics" && !FILE_TYPES.includes(ext)) no(400, "That kind of file does not open here. Use a PDF, a Word file, slides, text or a picture.");
  if (/^\s*(<!doctype html|<html|<script)/i.test(buf.subarray(0, 512).toString("latin1")) || (ext === "pdf" && !buf.subarray(0, 1024).includes("%PDF-"))) no(400, "That is a web page and not the file itself. Download the file first, then add it.");
  const cid = q.get("class") || null, kind = FILE_KINDS.includes(q.get("kind")) ? q.get("kind") : "syllabus"; if (cid) find(l.classes, cid, "class");
  if (!cid && kind !== "syllabus" && ext !== "ics") no(400, "Pick the class this file belongs to.");
  const dir = ext === "ics" ? "calendar" : kind === "syllabus" ? "syllabi" : `files/${cid}`, base = slug(path.basename(name, path.extname(name))) || "file";
  // The same file twice is one file: the copy that is here already counts.
  const same = l.files.find((f) => !f.off && f.file && (f.class || null) === (f.kind === "syllabus" && !cid ? f.class || null : cid) && f.file.endsWith("." + ext) && equal(f.file, buf)); if (same) return { same: same.name };
  fs.mkdirSync(path.join(root, dir), { recursive: true });
  let file; for (let n = 1; ; n++) { file = `${dir}/${base}${n > 1 ? "-" + n : ""}.${ext}`; try { fs.writeFileSync(path.join(root, file), buf, { flag: "wx" }); break; } catch (e) { if (e.code !== "EEXIST" || n > 500) throw e; } }
  if (ext !== "ics") l.files.push(Object.assign({ id: newId(l.files, base), class: cid, name, kind, file, added: today(), by: person.name }, ["txt", "md"].includes(ext) ? { text: file } : {}));
  return { file };
}
const equal = (file, buf) => { try { const p = path.join(root, file); return fs.statSync(p).size === buf.length && fs.readFileSync(p).equals(buf); } catch { return false; } };

async function handle(req, res) {
  if (!TOKEN || req.headers["x-cabinet-app-token"] !== TOKEN) return json(res, 403, { error: "Not from this cabinet." });
  const url = new URL(req.url || "/", "http://school"), route = url.pathname.slice(1);
  if (req.method === "GET" && route === "ping") return json(res, 200, { ok: true });
  if (req.method === "GET" && route === "note") {
    let cur; try { cur = current(); } catch (e) { if (e instanceof Damaged) return json(res, 409, { error: "Your desk file cannot be read right now, so nothing was saved. Try again in a moment." }); throw e; }
    const n = cur.notes.find((x) => x.id === url.searchParams.get("id"));
    if (!n) return json(res, 404, { error: "That note is not here any more." });
    try { return json(res, 200, { ok: true, text: fs.readFileSync(path.join(root, n.file), "utf8").slice(0, 60000) }); } catch { return json(res, 404, { error: "That note's file is not in the cabinet any more." }); }
  }
  if (req.method !== "POST" || (route !== "example" && route !== "file" && route !== "undo" && !Object.prototype.hasOwnProperty.call(ROUTES, route))) return json(res, 404, { error: "Not found." });
  const person = who(req);
  if (person.role !== "owner" && person.role !== "editor") return json(res, 403, { error: "Only the cabinet's owner and editors can change this." });
  if (route === "file") {
    const buf = await bytes(req);
    return locked(() => {
      let l = current(); const own = isExample(l); if (own) l = withoutExample(l, "");
      const kept = keepFile(l, url.searchParams, buf, person); if (kept.same) return json(res, 200, { ok: true, latest: l, same: kept.same });
      const file = kept.file, r = save(l, own ? null : current());
      if (!r.ok) { fs.rmSync(path.join(root, file), { force: true }); no(409, "That could not be saved: " + r.problems[0]); }
      if (typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`, `${APP.split("/").slice(0, -1).concat(file).join("/")}`], message: `${person.name} added a class file` });
      return json(res, 200, { ok: true, latest: r.l, file });
    });
  }
  let b; try { b = await body(req); } catch (e) { return json(res, 400, { error: "The request was " + e.message + "." }); }
  return locked(() => change(res, route, b, person));
}
function change(res, route, b, person) {
  if (route === "example") {
    let k; try { k = keepExample(b.example); } catch (e) { if (e instanceof Damaged) return json(res, 409, { error: "Your desk file cannot be read right now, so nothing was saved. Try again in a moment." }); throw e; }
    if (!k) return json(res, 400, { error: "Only the example is kept this way." });
    if (k.made && typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message: "The example was kept so changes to it save" });
    return json(res, 200, { ok: true, latest: k.latest });
  }
  let l; try { l = current(); } catch (e) { if (e instanceof Damaged) return json(res, 409, { error: "Your desk file cannot be read right now, so nothing was saved. Try again in a moment." }); throw e; }
  const before = structuredClone(l); let message;
  try { if (route === "undo") { if (!putBack(l, b.key)) no(409, "This changed again after that, so nothing was taken back."); message = `${person.name} took a change back`; } else message = ROUTES[route](l, b, person); } catch (e) { if (e instanceof Refusal) return json(res, e.status, { error: e.message }); throw e; }
  if (!message) return json(res, 200, { ok: true, latest: l, note: "unchanged" });
  // The page's example has its notes and syllabi in the page, not in files, so the file checks cannot run on it; each
  // route above checks what it changes.
  const r = l.sample ? { ok: true, l: commit(l) } : save(l, current());
  if (!r.ok) return json(res, 409, { error: "That could not be saved: " + r.problems.slice(0, 3).join("; ") });
  if (typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message });
  return json(res, 200, { ok: true, latest: r.l, undo: route === "undo" ? null : remember(before, r.l) });
}

const server = http.createServer((req, res) => { handle(req, res).catch((e) => { if (res.headersSent) return; if (e instanceof Refusal) return json(res, e.status, { error: e.message }); if (e instanceof Busy) return json(res, 409, { error: e.message }); if (e instanceof Damaged) return json(res, 409, { error: "Your desk file cannot be read right now, so nothing was saved. Try again in a moment." }); json(res, 500, { error: "That did not save. Try again." }); }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("SIGTERM", () => server.close(() => process.exit(0)));
