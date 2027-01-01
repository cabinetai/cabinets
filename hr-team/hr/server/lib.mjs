// HR's helper. One file holds the team's desk (hr/data/latest.json): the handbook, the questions people asked and
// their drafted answers, the time off they asked for, who works here (roster), who is starting and leaving with their
// checklists, who is out, and the papers coming due.
// Both doors write it through here: the page's server (main.mjs) for what the team does by hand, and the HR Partner's
// CLI (hr.mjs). The rules it enforces:
//   - an answer's quote is word for word in its handbook section, or it is refused;
//   - what a person typed, ticked or renewed by hand is kept, whatever an agent writes later;
//   - no scores or rankings of people, nothing about why someone is out, no money promises in a draft;
//   - only a person on the page approves or declines time off. An agent brings the request in, never the decision.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const abs = (v) => (v && path.isAbsolute(v) ? v : null);
const appDir = abs(process.env.CABINET_APP_DIR) || path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FILE = path.join(appDir, "data", "latest.json");
/** Where the files the team adds on the page go: incoming/, beside hr/. */
export const INCOMING = path.join(path.dirname(appDir), "incoming");

const VIA = ["slack", "teams", "email"];
// Time off can also wait in the team's own time off list, asked for there and not in a message.
const ASKED_IN = [...VIA, "list"];
const OPEN = ["new", "drafted", "asked"];
const AWAY = ["time off", "on leave"];
const PAPERS = ["visa", "training", "i9"];
const REQUEST = ["id", "who", "team", "via", "asked", "first", "last", "from", "status", "decision", "reply", "askedOn", "askedBy", "doneOn", "doneBy", "doneHow", "recordedOn", "recordedBy", "cancelledOn", "cancelledBy", "private"];
const ROSTER = ["name", "role", "team", "manager", "email", "location", "started", "left", "from"];
const ID = /^[a-z0-9][a-z0-9-]{2,59}$/;
const DAY = /^\d{4}-\d\d-\d\d$/;
const DASH = /[\u2013\u2014]|\s-\s/;
// A draft never promises money: no amounts, refunds, bonuses or raises. The handbook's own words are checked as a quote.
const COIN = "(?:dollars?|euros?|pounds?|francs?|shekels?|rupees?|yen|usd|eur|gbp|chf|cad|aud|nzd|ils|nis|inr|jpy|cny|sek|nok|dkk|pln|brl|mxn|zar|sgd|hkd)";
const MONEY = new RegExp(`\\p{Sc}\\s*\\d|\\d\\s*\\p{Sc}|\\b\\d[\\d.,]*\\s*${COIN}\\b|\\b${COIN}\\s*\\d|\\b(?:refunds?|refunded|reimburs\\w*|bonus(?:es)?|pay ?rise|raise in pay|salary increase|we(?:'ll| will) pay)\\b`, "iu");
// Words that judge people. No field of the desk holds a score, a rank or a rating.
const JUDGE = /^(score|scores|rank|ranking|rating|ratings|sentiment|grade|performance|risk)$/i;
const KEEP_DAYS = 60;
// show lists the papers due within this many days. A work visa is renewed months ahead, with a lawyer.
const paperDays = (p) => (p.kind === "visa" ? 180 : 90);
// Leave with no return date yet is kept with this day as its last.
const OPEN_END = "9999-12-31";
// A complaint, or anything else too private for a desk several people open: only that it came in is kept.
const PRIVATE = "Sent HR something private. Read it where it was sent.";
// Someone who started stays on the desk through their first 90 days, and a little after.
const ONBOARD_DAYS = 100;
const LISTS = ["handbook", "questions", "requests", "roster", "people", "away", "papers", "holidays", "changes"];
const CHANGES = 40; // the handbook changelog keeps this many, newest first

const isDay = (d) => DAY.test(d || "") && !Number.isNaN(Date.parse(d + "T12:00:00Z")) && new Date(d + "T12:00:00Z").toISOString().slice(0, 10) === d;
const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const localDay = (iso) => { const t = new Date(iso); return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const text = (v, max) => String(v == null ? "" : v).replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").trim().slice(0, max);

// No file yet is an empty desk. A file that is there but is not a desk (cut off mid write, damaged, not JSON) is never
// read as empty: every write would then replace it with almost nothing. It throws, and nothing is written over it.
const DAMAGED = "The saved desk (hr/data/latest.json) could not be read, so nothing was changed. The file is left as it is.";
// What a row cannot do without. index.html holds the same list.
const words = (...v) => v.every((x) => typeof x === "string"), when = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v));
const MUST = {
  handbook: (x) => words(x.id, x.title, x.text), questions: (x) => words(x.id, x.who, x.text) && when(x.asked), requests: (x) => words(x.id, x.who) && when(x.asked) && isDay(x.first) && isDay(x.last),
  roster: (x) => words(x.name), people: (x) => words(x.id, x.name) && isDay(x.day) && Array.isArray(x.items) && x.items.every((i) => i && words(i.id, i.text)), away: (x) => words(x.name) && isDay(x.from) && isDay(x.to),
  papers: (x) => words(x.id, x.name, x.what) && isDay(x.due), holidays: (x) => words(x.name) && isDay(x.day), changes: (x) => words(x.page) && isDay(x.on),
};
function current() {
  let raw;
  try { raw = fs.readFileSync(FILE, "utf8"); }
  catch (e) { if (e.code === "ENOENT") return Object.assign({ company: "" }, Object.fromEntries(LISTS.map((k) => [k, []]))); throw Object.assign(new Error(DAMAGED), { status: 409, damaged: true }); }
  let l;
  try { l = JSON.parse(raw); } catch { l = null; }
  if (!l || typeof l !== "object" || Array.isArray(l) || LISTS.some((k) => l[k] !== undefined && !(Array.isArray(l[k]) && l[k].every((x) => x && typeof x === "object" && MUST[k](x))))) throw Object.assign(new Error(DAMAGED), { status: 409, damaged: true });
  for (const k of LISTS) if (!Array.isArray(l[k])) l[k] = [];
  return l;
}

// The page's server and the HR Partner's CLI are two processes that read the desk, change it and write it back. One at a
// time holds the lock for all three steps, so neither writes over what the other just saved. The lock holds its owner's
// mark: only the owner removes it, and commit() checks the mark right before it writes. A lock older than ten seconds
// was left by a process that stopped (a save takes milliseconds). Taking it over is itself done by one process at a
// time, which looks at the age again first, so a fresh lock is never taken for the old one.
const LOCK = FILE + ".lock", TAKEOVER = LOCK + ".takeover", MARK = `${process.pid}-${randomUUID()}`;
const BUSY = "Someone else is saving the desk right now. Nothing was changed. Try again in a moment.";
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
const mine = () => { try { return fs.readFileSync(LOCK, "utf8") === MARK; } catch (e) { if (e.code === "ENOENT") return false; throw e; } };
function locked(work) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  for (const until = Date.now() + 15000; !claim(LOCK);) {
    if (left(LOCK) && claim(TAKEOVER)) { try { if (left(LOCK)) fs.rmSync(LOCK, { force: true }); } finally { fs.rmSync(TAKEOVER, { force: true }); } continue; }
    if (left(TAKEOVER)) fs.rmSync(TAKEOVER, { force: true });
    if (Date.now() > until) throw no(409, BUSY);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  }
  try { return work(); } finally { if (mine()) fs.rmSync(LOCK, { force: true }); }
}

/* ── Quotes: word for word, ignoring only spacing and curly quote marks ── */
const qnorm = (s) => String(s || "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
/** Are these words in the section whole? A quote never starts or ends inside a word or a number: "5 days" is not in
    "15 days", and not in "2.5 days" either. index.html holds the same check. */
// Chinese, Japanese and Thai are written without spaces: every letter there is a place a quote can start or end.
const CJK = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Thai}", UNSPACED = new RegExp(`[${CJK}]`, "u"), CJK_START = new RegExp(`^[${CJK}]`, "u"), CJK_END = new RegExp(`[${CJK}]$`, "u");
const enough = (x) => x.split(/\s+/).filter(Boolean).length >= 3 || (UNSPACED.test(x) && x.length >= 6);
function holds(where, words) {
  for (let i = where.indexOf(words); i >= 0; i = where.indexOf(words, i + 1)) {
    const cutStart = !CJK_START.test(words) && /^[\p{L}\p{N}]/u.test(words) && /(?:[\p{L}\p{N}]|\p{N}[.,])$/u.test(where.slice(0, i));
    const cutEnd = !CJK_END.test(words) && /[\p{L}\p{N}]$/u.test(words) && /^(?:[\p{L}\p{N}]|[.,]\p{N}|'\p{L})/u.test(where.slice(i + words.length));
    if (!cutStart && !cutEnd) return true;
  }
  return false;
}
/** Why this quote can't stand, or null when its words are in the section as written. */
function quoteProblem(quote, handbook) {
  if (!quote || typeof quote !== "object") return "a draft needs its quote: { section, words } from the handbook";
  const s = (handbook || []).find((x) => x.id === quote.section);
  if (!s) return `the handbook has no section "${quote.section}". Run handbook to see the section ids`;
  const words = qnorm(quote.words);
  if (!enough(words)) return "a quote is at least three words, copied from the section";
  if (words.length > 400) return "a quote is at most 400 characters";
  if (!holds(qnorm(s.text), words)) return `the quote is not word for word in "${s.title}". Copy the words exactly as the handbook has them`;
  return null;
}
/** "ok", "gone" (the handbook no longer has these words) or "none". The page shows the same. */
function quoteState(q, handbook) { return !q.quote ? "none" : quoteProblem(q.quote, handbook) ? "gone" : "ok"; }

function judged(o, where, problems) {
  for (const k of Object.keys(o || {})) if (JUDGE.test(k)) problems.push(`${where}: "${k}" is not kept. HR here never scores or ranks people`);
}

// Checks a whole desk and puts it in order. Writes nothing. Quotes are checked where they are written (save, the page),
// so an answer whose words left the handbook later stays, flagged, until it is drafted again.
function build(given) {
  const g = given || {}, problems = [];
  const l = { company: line(g.company, 80), updated: g.updated || null, handbook: [], questions: [], requests: [], roster: [], people: [], away: [], papers: [], holidays: [], changes: [] };
  // The page's own example, stored on its first save: it keeps the example's rules on the page (no asks).
  if (g.sample === true && isExample(g)) l.sample = true;
  const seen = new Set(), uniq = (kind, id) => { const k = kind + ":" + id; if (seen.has(k)) return false; seen.add(k); return true; };

  for (const s of g.handbook || []) {
    const name = `Section ${s && s.id ? s.id : "(no id)"}`;
    if (!s || !ID.test(s.id || "") || !uniq("s", s.id)) { problems.push(`${name}: the id must be lower case letters, numbers and hyphens, 3 to 60 long, and used once`); continue; }
    const o = { id: s.id, title: line(s.title, 80), text: text(s.text, 6000) };
    if (!o.title) problems.push(`${name}: the section needs a title`);
    if (s.for) o.for = line(s.for, 30);
    if (s.from) o.from = line(s.from, 200);
    if (s.hand && s.hand.by) o.hand = { by: line(s.hand.by, 60), on: isDay(s.hand.on) ? s.hand.on : today() };
    // An edited page keeps the words its file had, so a later change in the file is noticed (differs) and never lost.
    if (o.hand && s.file) { o.file = text(s.file, 6000); if (s.differs) o.differs = true; }
    l.handbook.push(o);
  }

  for (let q of g.questions || []) {
    const name = `Question ${q && q.id ? q.id : "(no id)"}`;
    if (!q || !ID.test(q.id || "") || !uniq("asked", q.id)) { problems.push(`${name}: the id must be lower case letters, numbers and hyphens, 3 to 60 long, and used once`); continue; }
    judged(q, name, problems);
    const o = { id: q.id, who: line(q.who, 80), team: line(q.team, 60), via: q.via, asked: q.asked, text: line(q.text, 300), status: q.status };
    if (q.private) { o.private = true; o.text = PRIVATE; q = { id: q.id, status: q.status, askedOn: q.askedOn, askedBy: q.askedBy, doneOn: q.doneOn, doneBy: q.doneBy, doneHow: q.doneHow }; }
    if (!o.who) problems.push(`${name}: "who" is the name of the person who asked`);
    if (!VIA.includes(o.via)) problems.push(`${name}: "via" is one of ${VIA.join(", ")}`);
    if (!o.asked || Number.isNaN(Date.parse(o.asked))) problems.push(`${name}: "asked" is when it came in, as an ISO time`);
    else if (Date.parse(o.asked) > Date.now() + 60000) problems.push(`${name}: "asked" is later than now`);
    if (!o.text) problems.push(`${name}: "text" is the question in one line`);
    if (![...OPEN, "answered", "elsewhere"].includes(o.status)) o.status = q.answer ? "drafted" : "new";
    if (q.answer) o.answer = text(q.answer, 1200);
    if (q.quote && q.quote.section) o.quote = { section: String(q.quote.section), words: line(q.quote.words, 400) };
    if (o.status === "drafted" && !o.answer) o.status = "new";
    if (o.status === "asked" && !o.answer) problems.push(`${name}: only an answer can be sent for an OK`);
    if (q.hand && q.hand.answer) o.hand = { answer: true };
    if (q.policy && ID.test(q.policy)) o.policy = q.policy;
    // The handbook has no answer: the team writes the policy on the page. Up to three starting points for it.
    if (q.gap && !o.answer) {
      o.gap = true;
      const c = (q.choices || []).slice(0, 3).map((x) => ({ label: line(x && x.label, 30), title: line(x && x.title, 80), text: text(x && x.text, 600) })).filter((x) => x.label && x.text);
      if (c.length) o.choices = c;
    }
    if (q.from) o.from = line(q.from, 200);
    for (const k of ["askedOn", "askedBy", "doneOn", "doneBy", "doneHow"]) if (q[k]) o[k] = line(q[k], 60);
    if ((o.status === "answered" || o.status === "elsewhere") && !o.doneOn) o.doneOn = new Date().toISOString();
    l.questions.push(o);
  }
  l.questions.sort((a, b) => String(a.asked).localeCompare(String(b.asked)));

  // `answered <id>` names a question or a request, so the two never share an id.
  for (const r of g.requests || []) {
    const name = `Request ${r && r.id ? r.id : "(no id)"}`;
    if (!r || !ID.test(r.id || "") || !uniq("asked", r.id)) { problems.push(`${name}: the id must be lower case letters, numbers and hyphens, 3 to 60 long, and used once`); continue; }
    const extra = Object.keys(r).filter((k) => !REQUEST.includes(k));
    if (extra.length) problems.push(`${name}: a request keeps who, team, when it was asked and the days. Nothing about why (${extra.join(", ")})`);
    const o = { id: r.id, who: line(r.who, 80), team: line(r.team, 60), via: r.via, asked: r.asked, first: r.first, last: r.last, status: r.status };
    if (!o.who) problems.push(`${name}: "who" is the name of the person who asked`);
    if (!ASKED_IN.includes(o.via)) problems.push(`${name}: "via" is one of ${ASKED_IN.join(", ")}`);
    // The list often has no day it was asked: then it counts from the day it was first read.
    if (o.via === "list" && !o.asked) o.asked = new Date().toISOString();
    if (!o.asked || Number.isNaN(Date.parse(o.asked))) problems.push(`${name}: "asked" is when it came in, as an ISO time`);
    else if (Date.parse(o.asked) > Date.now() + 60000) problems.push(`${name}: "asked" is later than now`);
    if (!isDay(o.first) || !isDay(o.last) || o.last < o.first) problems.push(`${name}: "first" and "last" are the first and last day off, written YYYY-MM-DD`);
    if (r.private) o.private = true;
    if (o.private && o.status === "answered") delete o.decision; // the team took it over: nothing was approved or declined here
    else if (!["asked", "answered"].includes(o.status) || !["approve", "decline"].includes(r.decision)) o.status = "new";
    else { o.decision = r.decision; o.reply = text(r.reply, 1200); }
    if (r.from) o.from = line(r.from, 200);
    if (o.status !== "new") for (const k of ["askedOn", "askedBy", "doneOn", "doneBy", "doneHow", "recordedOn", "recordedBy"]) if (r[k]) o[k] = line(r[k], 60);
    if (o.status === "answered" && !o.doneOn) o.doneOn = new Date().toISOString();
    if (isDay(r.cancelledOn)) { o.cancelledOn = r.cancelledOn; o.cancelledBy = line(r.cancelledBy || "you", 60); }
    l.requests.push(o);
  }
  l.requests.sort((a, b) => String(a.asked).localeCompare(String(b.asked)));

  for (const p of g.roster || []) {
    const name = `Roster ${p && p.name ? p.name : "(no name)"}`;
    if (!p || !line(p.name, 80)) { problems.push(`${name}: every row needs a name`); continue; }
    if (!uniq("o", line(p.name, 80).toLowerCase())) { problems.push(`${name}: this name is there twice. Add the middle initial or the team to tell them apart`); continue; }
    const extra = Object.keys(p).filter((k) => !ROSTER.includes(k));
    if (extra.length) problems.push(`${name}: the page keeps ${ROSTER.join(", ")} and nothing else (${extra.join(", ")})`);
    const o = { name: line(p.name, 80), role: line(p.role, 80), team: line(p.team, 60) };
    if (p.manager) o.manager = line(p.manager, 80);
    // Where they work (a country or a state): some handbook pages are for one place only.
    if (p.location) o.location = line(p.location, 60);
    // The work address, to know where to write. Never a personal one.
    if (p.email) { const m = line(p.email, 120); if (/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(m)) o.email = m; else problems.push(`${name}: "email" is the work email address, copied from the export`); }
    if (p.started != null && p.started !== "") { if (isDay(p.started)) o.started = p.started; else problems.push(`${name}: "started" is a day written YYYY-MM-DD`); }
    // Vacation days left, only as the team's own export has it.
    if (p.left != null && p.left !== "") { if (Number.isFinite(Number(p.left)) && Math.abs(Number(p.left)) < 400) o.left = Number(p.left); else problems.push(`${name}: "left" is the vacation days left, a number copied from the export`); }
    if (p.from) o.from = line(p.from, 200);
    l.roster.push(o);
  }
  l.roster.sort((a, b) => a.name.localeCompare(b.name));

  for (const p of g.people || []) {
    const name = `Person ${p && p.id ? p.id : "(no id)"}`;
    if (!p || !ID.test(p.id || "") || !uniq("p", p.id)) { problems.push(`${name}: the id must be lower case letters, numbers and hyphens, 3 to 60 long, and used once`); continue; }
    judged(p, name, problems);
    const o = { id: p.id, name: line(p.name, 80), role: line(p.role, 80), team: line(p.team, 60), kind: p.kind, day: p.day, items: [] };
    if (!o.name) problems.push(`${name}: the person needs a name`);
    if (o.kind !== "start" && o.kind !== "leave") problems.push(`${name}: "kind" is start or leave`);
    if (!isDay(o.day)) problems.push(`${name}: "day" is the first or last day, written YYYY-MM-DD`);
    if (p.from) o.from = line(p.from, 200);
    const ids = new Set();
    for (const it of p.items || []) {
      if (!it || !/^[a-z0-9][a-z0-9-]{0,59}$/.test(it.id || "") || ids.has(it.id)) { problems.push(`${name}: each step has its own id, in lower case letters, numbers and hyphens`); continue; }
      ids.add(it.id);
      const s = { id: it.id, text: line(it.text, 80) };
      if (!s.text) problems.push(`${name}: the step ${it.id} has no words`);
      // Who does the step and by when, as the team's checklist says it. Both are optional.
      if (it.owner) s.owner = line(it.owner, 60);
      if (it.due != null && it.due !== "") { if (isDay(it.due)) s.due = it.due; else problems.push(`${name}: the step ${it.id}: "due" is the day it is needed by, written YYYY-MM-DD`); }
      if (it.done) { s.done = true; s.by = line(it.by || "you", 60); s.on = isDay(it.on) ? it.on : today(); }
      o.items.push(s);
    }
    if (o.items.length > 20) problems.push(`${name}: at most 20 steps`);
    l.people.push(o);
  }
  l.people.sort((a, b) => String(a.day).localeCompare(String(b.day)));

  for (const a of g.away || []) {
    const name = `Away ${a && a.id ? a.id : "(no id)"}`;
    if (!a || !ID.test(a.id || "") || !uniq("a", a.id)) { problems.push(`${name}: the id must be lower case letters, numbers and hyphens, 3 to 60 long, and used once`); continue; }
    const extra = Object.keys(a).filter((k) => !["id", "name", "team", "kind", "from", "to"].includes(k));
    if (extra.length) problems.push(`${name}: Who's out keeps a name, a team, time off or on leave, and the days. Nothing about why (${extra.join(", ")})`);
    const o = { id: a.id, name: line(a.name, 80), team: line(a.team, 60), kind: a.kind, from: a.from, to: a.to || OPEN_END };
    if (!o.name) problems.push(`${name}: the person needs a name`);
    if (!AWAY.includes(o.kind)) problems.push(`${name}: "kind" is "time off" or "on leave", and never a reason`);
    if (!isDay(o.from) || !isDay(o.to) || o.to < o.from) problems.push(`${name}: "from" and "to" are days written YYYY-MM-DD, "to" on or after "from". Leave "to" out while there is no return date`);
    l.away.push(o);
  }
  l.away.sort((a, b) => String(a.from).localeCompare(String(b.from)) || a.name.localeCompare(b.name));

  for (const p of g.papers || []) {
    const name = `Paper ${p && p.id ? p.id : "(no id)"}`;
    if (!p || !ID.test(p.id || "") || !uniq("d", p.id)) { problems.push(`${name}: the id must be lower case letters, numbers and hyphens, 3 to 60 long, and used once`); continue; }
    judged(p, name, problems);
    const o = { id: p.id, name: line(p.name, 80), kind: p.kind, what: line(p.what, 80), due: p.due };
    if (!o.name) problems.push(`${name}: the person needs a name`);
    if (!PAPERS.includes(o.kind)) problems.push(`${name}: "kind" is visa, training or i9`);
    if (!o.what) problems.push(`${name}: "what" names the paper, like "H-1B work visa"`);
    if (!isDay(o.due)) problems.push(`${name}: "due" is a day written YYYY-MM-DD`);
    if (p.from) o.from = line(p.from, 200);
    if (p.checked) o.checked = true;
    if (p.renewedOn) { o.renewedOn = isDay(p.renewedOn) ? p.renewedOn : today(); o.renewedBy = line(p.renewedBy || "you", 60); if (when(p.renewedAt)) o.renewedAt = p.renewedAt; if (isDay(p.dueBefore)) o.dueBefore = p.dueBefore; }
    if (isDay(p.startedOn)) { o.startedOn = p.startedOn; o.startedBy = line(p.startedBy || "you", 60); }
    l.papers.push(o);
  }
  l.papers.sort((a, b) => String(a.due).localeCompare(String(b.due)));

  for (const h of g.holidays || []) {
    if (!h || !isDay(h.day) || !line(h.name, 60)) { problems.push('A public holiday is { "day": "YYYY-MM-DD", "name": "..." }'); continue; }
    if (uniq("h", h.day)) l.holidays.push({ day: h.day, name: line(h.name, 60) });
  }
  l.holidays.sort((a, b) => a.day.localeCompare(b.day));

  // Written only by the helper itself, below (logged). A row that is not one is dropped.
  for (const c of g.changes || []) {
    if (!isDay(c.on) || !line(c.page, 80) || !["added", "changed", "imported", "removed"].includes(c.kind) || l.changes.length >= CHANGES) continue;
    const o = { on: c.on, by: line(c.by, 60) || "HR Partner", kind: c.kind, page: line(c.page, 80) };
    for (const [k, max] of [["section", 60], ["renamed", 80], ["was", 300], ["now", 300], ["note", 160], ["from", 200]]) if (c[k]) o[k] = line(c[k], max);
    l.changes.push(o);
  }
  return { l, problems };
}

// Writes the desk. Answered questions and requests fall off after two months, and so do people who left; someone who
// started stays through their first 90 days. `updated` is when the HR Partner last filled the desk (read): the page shows
// it, and a change made by hand must not make a failed update look fine.
function commit(l, read) {
  const from = addDays(today(), -KEEP_DAYS);
  const out = Object.assign({}, l, {
    updated: read ? new Date().toISOString() : l.updated,
    questions: l.questions.filter((q) => OPEN.includes(q.status) || !q.doneOn || localDay(q.doneOn) >= from),
    requests: l.requests.filter((r) => r.cancelledOn ? r.last >= today() || r.cancelledOn >= from : r.status !== "answered" || r.last >= today() || localDay(r.doneOn) >= from),
    holidays: l.holidays.filter((h) => h.day >= addDays(today(), -30)),
    people: l.people.filter((p) => p.day >= (p.kind === "start" ? addDays(today(), -ONBOARD_DAYS) : from)),
    away: l.away.filter((a) => a.to >= addDays(today(), -14)),
  });
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(out, null, 1) + "\n");
  if (!mine()) { fs.rmSync(tmp, { force: true }); throw no(409, BUSY); }
  fs.renameSync(tmp, FILE);
  return out;
}

/* ── An agent's write laid over what is on disk now ──
   Every quote it writes must be word for word in the handbook as it is now. A question answered, marked answered
   elsewhere or waiting for an OK in the chat is left alone; an answer the person edited stays theirs; a step someone
   ticked stays ticked; a paper the person marked renewed keeps their date; a section edited here is never replaced. */
// The same record under another id: a question from the same person at the same moment, a person with the same name
// and kind (start or leave), a paper with the same name, kind and words. It is laid over the one on the desk, never
// added beside it, so a mail read again on a later run or a file read twice cannot double anything.
const same = (a, b) => line(a, 200).toLowerCase() === line(b, 200).toLowerCase();
// One mail can hold two questions, so a question also has to say much the same, and never matches one of the same save.
const bits = (x) => new Set(qnorm(x).match(/[\p{L}\p{N}]+/gu) || []);
const alike = (a, b) => { const x = bits(a), y = bits(b), both = [...x].filter((w) => y.has(w)).length; return same(a, b) || both >= Math.min(x.size, y.size) / 2; };
const twin = {
  // Days asked for again after they were cancelled are a new request.
  request: (list, g) => list.find((r) => g.who && same(r.who, g.who) && r.first === g.first && r.last === g.last && !(r.cancelledOn && when(g.asked) && Date.parse(g.asked) > Date.parse(r.asked))),
  question: (list, g, used) => { const l = list.filter((q) => !used.has(q) && g.who && g.asked && same(q.who, g.who) && Date.parse(q.asked) === Date.parse(g.asked)); return l.find((q) => q.private || g.private || same(q.text, g.text)) || l.find((q) => alike(q.text, g.text)); },
  person: (list, g) => list.find((p) => g.name && same(p.name, g.name) && p.kind === g.kind),
  paper: (list, g) => list.find((p) => g.name && same(p.name, g.name) && p.kind === g.kind && same(p.what, g.what)),
};

function merge(cur, incoming) {
  const kept = [], refused = [], inc = incoming || {}, used = new Set();
  for (const k of ["questions", "requests", "people", "papers"]) {
    if (inc[k] != null && !Array.isArray(inc[k])) refused.push(`"${k}" is a list: [ ... ]`);
    else if ((inc[k] || []).some((x) => !x || typeof x !== "object" || Array.isArray(x))) refused.push(`every row under "${k}" is an object: { ... }`);
  }
  for (const p of refused.length ? [] : inc.people || []) if (p.items != null && !(Array.isArray(p.items) && p.items.every((i) => i && typeof i === "object"))) refused.push(`Person ${p.id}: "items" is a list of steps, each { id, text }`);
  if (refused.length) return { given: cur, kept, refused };
  for (const [kind, list] of [["Person", inc.people], ["Paper", inc.papers]]) for (const g of list || []) for (const k of Object.keys(g || {})) if (JUDGE.test(k)) refused.push(`${kind} ${g.id}: "${k}" is not kept. HR here never scores or ranks people`);
  const out = JSON.parse(JSON.stringify(cur));
  if (inc.company) out.company = inc.company;
  for (const g of inc.questions || []) {
    if (!g || !g.id) { refused.push("a question without an id"); continue; }
    for (const k of Object.keys(g)) if (JUDGE.test(k)) refused.push(`Question ${g.id}: "${k}" is not kept. HR here never scores or ranks people`);
    // Too private for the desk: only who wrote, when and where it came in. build() writes the words.
    if (g.private) { const more = Object.keys(g).filter((k) => !["id", "who", "team", "via", "asked", "private", "text"].includes(k)); if (more.length) { refused.push(`Question ${g.id}: a private message keeps only id, who, team, via and asked. Nothing about what it says (${more.join(", ")})`); continue; } }
    if (g.answer != null) {
      const a = String(g.answer);
      if (DASH.test(a)) refused.push(`Question ${g.id}: the answer uses a dash as a break. Write two sentences instead`);
      const rest = g.quote && g.quote.words ? qnorm(a).split(qnorm(g.quote.words)).join(" ") : qnorm(a);
      if (MONEY.test(rest)) refused.push(`Question ${g.id}: the answer promises money (an amount, a refund, a bonus or a raise). Quote the handbook and leave pay to the team`);
      const bad = quoteProblem(g.quote, out.handbook);
      if (bad) refused.push(`Question ${g.id}: ${bad}`);
    } else if (g.quote) { const bad = quoteProblem(g.quote, out.handbook); if (bad) refused.push(`Question ${g.id}: ${bad}`); }
    let e = out.questions.find((q) => q.id === g.id);
    if (!e && (e = twin.question(out.questions, g, used))) kept.push(`${g.id}: the same question as ${e.id} (same person, same time), so it is not added again`);
    if (e) used.add(e);
    for (const c of Array.isArray(g.choices) ? g.choices : []) if (c && (MONEY.test(c.text || "") || DASH.test(c.text || ""))) refused.push(`Question ${g.id}: a starting point for a policy names no amount of money and uses no dash as a break`);
    if (!e) { const n = Object.assign({}, g, { status: g.answer ? "drafted" : "new", hand: undefined, askedOn: undefined, askedBy: undefined, doneOn: undefined, doneBy: undefined, doneHow: undefined }); out.questions.push(n); used.add(n); continue; }
    if (e.status === "answered" || e.status === "elsewhere") { kept.push(`${e.id}: already answered, left as it is`); continue; }
    if (e.status === "asked") { kept.push(`${e.id}: waiting for an OK in the chat, left as it is`); continue; }
    if (g.private) { for (const k of Object.keys(e)) if (!["id", "who", "team", "via", "asked", "status"].includes(k)) delete e[k]; Object.assign(e, { private: true, status: "new" }); continue; }
    if (e.private) { kept.push(`${e.id}: private, left as it is`); continue; }
    const theirs = e.hand && e.hand.answer;
    if (theirs && g.answer != null && g.answer !== e.answer) kept.push(`${e.id}: kept the answer the person wrote`);
    for (const k of ["who", "team", "via", "asked", "text", "from"]) if (g[k] != null) e[k] = g[k];
    // An answer and its quote go together: a new quote under the person's own words would hide that they are out of date.
    // A draft the handbook no longer answers becomes a gap: the old words go, or the page would keep showing them.
    if (!theirs && g.gap && g.answer == null) { delete e.answer; delete e.quote; }
    if (!theirs && g.quote) e.quote = g.quote;
    if (!theirs && g.answer != null) e.answer = g.answer;
    if (g.gap != null) e.gap = g.gap;
    if (g.choices) e.choices = g.choices;
    e.status = e.answer ? "drafted" : "new";
  }
  // A request comes in with its days and nothing else. Approving or declining it is the team's, on the page.
  for (const g of inc.requests || []) {
    if (!g || !g.id) { refused.push("a request without an id"); continue; }
    const bad = Object.keys(g).filter((k) => !["id", "who", "team", "via", "asked", "first", "last", "from", "private"].includes(k));
    if (bad.length) { refused.push(`Request ${g.id}: only id, who, team, via, asked, first, last, from and private. No reason, and no decision: the team decides on the page (${bad.join(", ")})`); continue; }
    let e = out.requests.find((r) => r.id === g.id);
    if (!e && (e = twin.request(out.requests, g))) kept.push(`${g.id}: the same request as ${e.id} (same person, same days), so it is not added again`);
    if (!e) { out.requests.push(Object.assign({}, g, { status: "new" })); continue; }
    if (e.cancelledOn) { kept.push(`${e.id}: cancelled on ${e.cancelledOn}, left as it is`); continue; }
    if (e.status !== "new") { kept.push(`${e.id}: the team already decided, left as it is`); continue; }
    for (const k of ["who", "team", "via", "asked", "first", "last", "from"]) if (g[k] != null) e[k] = g[k];
    if (g.private) e.private = true;
  }
  for (const g of inc.people || []) {
    if (!g || !g.id) { refused.push("a person without an id"); continue; }
    let e = out.people.find((p) => p.id === g.id);
    if (!e && (e = twin.person(out.people, g))) kept.push(`${g.id}: the same person as ${e.id}, so they are not added again`);
    // A step from the agent: its words, who does it and by when. Never a tick.
    const step = (i) => { const o = { id: i.id, text: i.text }; if (i.owner) o.owner = i.owner; if (i.due) o.due = i.due; return o; };
    // Someone who already started when the desk first hears of them: a step that was due before today was handled, or not,
    // before the desk existed. It is left out rather than shown as late.
    const old = (i) => g.kind === "start" && isDay(g.day) && g.day <= today() && isDay(i.due) && i.due < today() && !(e && e.items.some((x) => x.id === i.id));
    const steps = (g.items || []).filter((i) => !i || !old(i));
    if (steps.length < (g.items || []).length) kept.push(`${g.id}: left out ${g.items.length - steps.length} steps due before the desk knew this person`);
    if (!e) { out.people.push(Object.assign({}, g, { items: steps.map(step) })); continue; }
    for (const k of ["name", "role", "team", "kind", "day", "from"]) if (g[k] != null) e[k] = g[k];
    const ticked = e.items.filter((i) => i.done), items = [];
    for (const i of steps) { const t = ticked.find((x) => x.id === i.id); items.push(t ? Object.assign({}, t, step(i), { text: i.text || t.text }) : step(i)); if (!t && i.done) kept.push(`${e.id}: only the team ticks a step (${i.id})`); }
    for (const t of ticked) if (!items.some((i) => i.id === t.id)) { items.push(t); kept.push(`${e.id}: kept the step "${t.text}", ticked by ${t.by}`); }
    e.items = items;
  }
  for (const g of inc.papers || []) {
    if (!g || !g.id) { refused.push("a paper without an id"); continue; }
    let e = out.papers.find((p) => p.id === g.id);
    if (!e && (e = twin.paper(out.papers, g))) { kept.push(`${g.id}: the same paper as ${e.id}, so it is not added again`); g.id = e.id; }
    if (!e) { const n = Object.assign({}, g); for (const k of ["renewedOn", "renewedBy", "renewedAt", "checked", "dueBefore", "startedOn", "startedBy"]) delete n[k]; out.papers.push(n); continue; }
    // The next round of a paper that was finished, such as a yearly training: the same paper, open again with its new date.
    if (isDay(g.due) && g.due > e.due && (e.checked || (e.renewedOn && e.renewedOn < addDays(today(), -30)))) for (const k of ["renewedOn", "renewedBy", "renewedAt", "checked", "dueBefore", "startedOn", "startedBy"]) delete e[k];
    if (e.renewedOn && g.due !== e.due) { kept.push(`${e.id}: kept ${e.due}, the date ${e.renewedBy} set when it was renewed`); for (const k of ["name", "what", "from"]) if (g[k] != null) e[k] = g[k]; continue; }
    Object.assign(e, g, { renewedOn: e.renewedOn, renewedBy: e.renewedBy, renewedAt: e.renewedAt, checked: e.checked, dueBefore: e.dueBefore, startedOn: e.startedOn, startedBy: e.startedBy });
  }
  return { given: out, kept, refused };
}

/* ── The handbook changelog: which page, who, when, and the sentences that went out and came in ── */
const pieces = (x) => String(x || "").split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
function logged(l, s, before, by, more) {
  const had = !!(before && before.text), o = Object.assign({ on: today(), by, section: s.id, page: s.title, kind: had ? "changed" : "added" }, more);
  if (had) {
    const a = pieces(before.text), b = pieces(s.text), was = a.filter((x) => !b.includes(x)).join(" "), now = b.filter((x) => !a.includes(x)).join(" ");
    if (before.title !== s.title) o.renamed = before.title;
    if (was) o.was = was;
    if (now) o.now = now;
    if ((before.for || "") !== (s.for || "") && !now) o.now = `This page is for ${(s.for || "everyone").toLowerCase()}.`;
    if (!o.renamed && !o.was && !o.now) return;
  }
  l.changes.unshift(o);
}

/** The handbook from the team's files: sections the team edited here stay theirs; none is ever removed. A section that
    would lose words (too long, twice the same id, no text) refuses the whole import. */
function importHandbook(cur, sections) {
  const out = JSON.parse(JSON.stringify(cur)), kept = [], first = !out.handbook.length, refused = [], ids = new Set();
  for (const s of sections) {
    const id = s && s.id, len = s && typeof s.text === "string" ? s.text.trim().length : 0;
    if (!s || typeof s !== "object" || !ID.test(id || "")) refused.push(`Section ${id || "(no id)"}: the id must be lower case letters, numbers and hyphens, 3 to 60 long`);
    else if (ids.has(id)) refused.push(`Section ${id}: this id is there twice. Give each heading its own`);
    else if (!len) refused.push(`Section ${id}: it has no text. Leave an empty heading out`);
    else if (len > 6000) refused.push(`Section ${id}: ${len} characters, and a page holds 6000. Split it at a smaller heading, with nothing cut`);
    ids.add(id);
  }
  if (refused.length) return { given: cur, kept, refused, notInFile: [] };
  for (const s of sections) {
    const e = out.handbook.find((x) => x.id === (s && s.id));
    if (!e) { const n = { id: s.id, title: s.title, text: s.text, for: s.for, from: s.from }; out.handbook.push(n); if (!first) logged(out, n, null, "HR Partner", { from: s.from }); continue; }
    if (e.hand) {
      const now = text(s.text, 6000);
      if (now === e.text) { delete e.differs; e.file = now; }
      else { if (now !== e.file) e.differs = true; e.file = now; kept.push(`${e.id}: edited here by ${e.hand.by} on ${e.hand.on}, left as it is${e.differs ? ". The file has changed since: the page shows both and asks the team" : ""}`); }
      continue;
    }
    const before = Object.assign({}, e);
    Object.assign(e, { title: s.title, text: s.text, for: s.for || e.for, from: s.from || e.from });
    logged(out, e, before, "HR Partner", { from: e.from });
  }
  // The first time, one line for the whole book rather than one for every page.
  if (first && out.handbook.length) out.changes.unshift({ on: today(), by: "HR Partner", kind: "imported", page: `${out.handbook.length} ${out.handbook.length === 1 ? "page" : "pages"}`, from: out.handbook[0].from });
  return { given: out, kept, refused, notInFile: first ? [] : out.handbook.filter((h) => !h.hand && !ids.has(h.id)).map((h) => h.id) };
}

/* ── What the team does by hand. Each returns { latest, message } or throws { status, message } ── */
const no = (status, message) => Object.assign(new Error(message), { status });
export const apply = (route, b, by) => locked(() => change(route, b, by));
function change(route, b, by) {
  const cur = current(), who = line(by || "you", 60), now = new Date().toISOString();
  let message;
  // A press made on the example, after an update put the team's own desk here: it must not land on that desk.
  if (b.example && !isExample(cur)) throw Object.assign(no(409, "Your own desk is here now, so nothing from the example was saved on it."), { code: "own-desk" });
  if (route === "section") {
    const t = b.title == null ? null : line(b.title, 200), x = b.text == null ? null : text(b.text, 7000);
    if (t != null && (!t || t.length > 80)) throw no(400, "A section needs a title of at most 80 characters.");
    if (x != null && x.length > 6000) throw no(400, "A section is at most 6000 characters. Split it in two.");
    let s = cur.handbook.find((h) => h.id === b.id);
    const before = s && Object.assign({}, s);
    if (b.add) {
      if (s) throw no(409, "That section is already here.");
      if (!ID.test(b.id || "")) throw no(400, "The section needs an id.");
      if (!t || !x) throw no(400, "A page needs a name and some text.");
      s = { id: b.id, title: t, text: x }; cur.handbook.push(s);
    } else if (!s) throw no(404, "That section is not here any more. Reload and try again.");
    // What the page showed when the edit began: a colleague's words saved since then are never written over.
    else if (b.was && [["title", t], ["text", x], ["for", b.for]].some(([k, v]) => v != null && (b.was[k] || "") !== (s[k] || ""))) throw Object.assign(no(409, `${s.hand ? s.hand.by : "Someone"} changed this page while you were editing. Your words are still here: copy them, press Cancel to see the page, and edit it again.`), { code: "changed" });
    if (b.remove) {
      cur.handbook = cur.handbook.filter((h) => h !== s);
      cur.changes.unshift({ on: today(), by: who, kind: "removed", page: s.title, was: s.text });
      return finish(cur, `${who} removed a handbook page`);
    }
    if (b.file) {
      // The file and the page differ: "take" puts the file's words here, "keep" leaves the team's.
      if (!s.file) throw no(409, "The file has no other words for this page.");
      delete s.differs;
      if (b.file === "take") { s.text = s.file; delete s.hand; delete s.file; logged(cur, s, before, who, { from: s.from }); }
      return finish(cur, `${who} compared a handbook page with its file`);
    }
    if (!s.hand && !b.add && s.from) s.file = s.text;
    if (t != null) s.title = t;
    if (x != null) s.text = x;
    if (b.for != null) { s.for = line(b.for, 30); if (!s.for || /^every(one|body)$/i.test(s.for)) delete s.for; }
    s.hand = { by: who, on: today() };
    logged(cur, s, before, who, { note: line(b.note, 160) });
    message = `${who} edited the handbook`;
  } else if (route === "tick") {
    const p = cur.people.find((x) => x.id === b.person), it = p && p.items.find((i) => i.id === b.item);
    if (!it) throw no(404, "That step is not here any more. Reload and try again.");
    if (b.done === false) { delete it.done; delete it.by; delete it.on; }
    else { it.done = true; it.by = who; it.on = today(); }
    message = `${who} ${b.done === false ? "unticked" : "ticked"} a step for ${p.name}`;
  } else if (route === "renew") {
    const p = cur.papers.find((x) => x.id === b.id);
    if (!p) throw no(404, "That paper is not here any more. Reload and try again.");
    if (b.undo) { if (p.dueBefore) p.due = p.dueBefore; for (const k of ["renewedOn", "renewedBy", "renewedAt", "checked", "dueBefore"]) delete p[k]; message = `${who} took a paper back`; }
    // The renewal is filed and waits for an answer: it leaves the list until a month before the day.
    else if (b.started != null) { if (b.started) { p.startedOn = today(); p.startedBy = who; } else { delete p.startedOn; delete p.startedBy; } message = `${who} marked a renewal ${b.started ? "started" : "not started"}`; }
    // ID papers are looked at once, a training is finished once: neither needs a new date. A visa does.
    else if (!b.until && p.kind !== "visa") { p.checked = true; p.renewedOn = today(); p.renewedAt = now; p.renewedBy = who; message = `${who} marked a paper checked`; }
    else {
      if (!isDay(b.until)) throw no(400, "Choose the new date it runs until.");
      if (b.until <= today()) throw no(400, "The new date is after today.");
      p.dueBefore = p.due; p.due = b.until; p.renewedOn = today(); p.renewedAt = now; p.renewedBy = who; delete p.startedOn; delete p.startedBy;
      message = `${who} marked a paper renewed`;
    }
  } else if (route === "request") {
    const r = cur.requests.find((x) => x.id === b.id);
    if (!r) throw no(404, "That request is not here any more. Reload and try again.");
    const demo = isExample(cur);
    if (b.action === "approve" || b.action === "decline") {
      if (r.status !== "new" || r.cancelledOn) throw no(409, "This request already has an answer.");
      if (r.private) throw no(409, "This is leave to handle in person, not a day off to approve here.");
      if ((b.first && b.first !== r.first) || (b.last && b.last !== r.last)) throw Object.assign(no(409, "The dates of this request changed. Look at the new ones before you answer."), { code: "changed" });
      const a = text(b.reply, 3000);
      if (!a) throw no(400, "A reply needs words.");
      if (a.length > 1200) throw no(400, "A reply is at most 1200 characters. Keep it short.");
      Object.assign(r, { status: "asked", decision: b.action, reply: a, askedOn: now, askedBy: who });
      if (demo) Object.assign(r, { status: "answered", doneOn: now, doneBy: who, doneHow: "example" });
      message = `${who} ${b.action === "approve" ? "approved" : "declined"} time off`;
    } else if (b.action === "sent") {
      if (r.status !== "asked") throw no(409, "Only a reply waiting in the chat can be marked this way.");
      Object.assign(r, { status: "answered", doneOn: now, doneBy: who, doneHow: VIA.includes(r.via) ? r.via : "elsewhere" });
      message = `${who} marked a time off reply sent`;
    } else if (b.action === "reopen") {
      if (r.status !== "asked" && !["elsewhere", "example"].includes(r.doneHow)) throw no(409, "The reply already went out, so this can't be taken back here.");
      r.status = "new"; for (const k of ["decision", "reply", "askedOn", "askedBy", "doneOn", "doneBy", "doneHow", "recordedOn", "recordedBy"]) delete r[k];
      message = `${who} took an answer back`;
    } else if (b.action === "handled") {
      if (r.status !== "new" || !r.private) throw no(409, "Only leave to handle in person is marked this way.");
      Object.assign(r, { status: "answered", doneOn: now, doneBy: who, doneHow: "elsewhere" });
      message = `${who} took over a leave request`;
    } else if (b.action === "cancel" || b.action === "uncancel") {
      if (b.action === "cancel") { r.cancelledOn = today(); r.cancelledBy = who; } else { delete r.cancelledOn; delete r.cancelledBy; }
      message = `${who} ${b.action === "cancel" ? "cancelled time off" : "put cancelled time off back"}`;
    } else if (b.action === "recorded" || b.action === "unrecorded") {
      if (r.decision !== "approve") throw no(409, "Only approved time off is recorded.");
      if (b.action === "recorded") { r.recordedOn = today(); r.recordedBy = who; } else { delete r.recordedOn; delete r.recordedBy; }
      message = `${who} ${b.action === "recorded" ? "recorded time off" : "took a record back"}`;
    } else throw no(400, "That is not something a request can do.");
  } else if (route === "policy") {
    // The handbook had no answer: the team's words become a section, and the answer quotes it.
    const q = cur.questions.find((x) => x.id === b.id), t = line(b.title, 200), x = text(b.text, 7000);
    if (!q) throw no(404, "That question is not here any more. Reload and try again.");
    if (q.private || !["new", "drafted"].includes(q.status)) throw no(409, "This question already has an answer.");
    if (!t || t.length > 80) throw no(400, "The policy needs a name of at most 80 characters.");
    if (!enough(x)) throw no(400, "Write the policy in a sentence or two first.");
    if (x.length > 1000) throw no(400, "Keep the policy under 1000 characters here. You can add to it in the Handbook.");
    const base = "policy-" + (t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 45) || "new");
    // Sent again after the chat did not open: the same section is written over, not added twice.
    let s = q.policy && cur.handbook.find((h) => h.id === q.policy);
    if (!s) { let id = base, n = 2; while (cur.handbook.some((h) => h.id === id)) id = base + "-" + n++; s = { id }; cur.handbook.push(s); }
    const before = s.text ? Object.assign({}, s) : null;
    Object.assign(s, { title: t, text: x, hand: { by: who, on: today() } });
    logged(cur, s, before, who, before ? {} : { note: "Written to answer a question." });
    const words = qnorm(x).length <= 400 ? x : x.slice(0, 390).replace(/\s+\S*$/, "");
    Object.assign(q, { answer: `Hi ${line(q.who, 80).split(" ")[0]}. ${x}`, quote: { section: s.id, words: line(words, 400) }, hand: { answer: true }, status: "drafted", policy: s.id });
    message = `${who} added a policy to the handbook`;
  } else {
    const q = cur.questions.find((x) => x.id === b.id);
    if (!q) throw no(404, "That question is not here any more. Reload and try again.");
    if (route === "answer") {
      const a = text(b.text, 3000);
      if (!a) throw no(400, "An answer needs words.");
      if (q.private) throw no(409, "This is private. Answer it where it was sent.");
      if (a.length > 1200) throw no(400, "An answer is at most 1200 characters. Keep it short.");
      if (q.status === "answered" || q.status === "elsewhere") throw no(409, "This question is already answered.");
      if (q.status === "asked") throw no(409, "This answer is in the chat, waiting for your OK. Answer there, or take it back first.");
      if (a === q.answer) return { latest: cur, note: "unchanged" };
      q.answer = a; q.hand = { answer: true }; q.status = "drafted";
      message = `${who} edited an answer`;
    } else if (b.action === "asked") {
      if (!OPEN.includes(q.status)) throw no(409, "This question is already answered.");
      if (!q.answer) throw no(409, "There is no answer to send yet.");
      if (b.text != null && text(b.text, 1200) !== q.answer) throw Object.assign(no(409, "Someone changed this answer a moment ago. Read it again before you send it."), { code: "changed" });
      if (quoteState(q, cur.handbook) === "gone") throw no(409, "The quote is no longer in the handbook. Ask for a new draft first.");
      q.status = "asked"; q.askedOn = now; q.askedBy = who;
      // On the example there is nobody to send to: it only shows what happens next.
      if (isExample(cur)) Object.assign(q, { status: "answered", doneOn: now, doneBy: who, doneHow: "example" });
      message = `${who} sent an answer for approval`;
    } else if (b.action === "sent") {
      if (q.status !== "asked") throw no(409, "Only a reply waiting in the chat can be marked this way.");
      Object.assign(q, { status: "answered", doneOn: now, doneBy: who, doneHow: q.via });
      message = `${who} marked an answer sent`;
    } else if (b.action === "redraft") {
      // The person asks for a new draft in place of their own words, which quote what the handbook no longer says.
      if (q.status !== "drafted" || quoteState(q, cur.handbook) !== "gone") throw no(409, "Only an answer whose quote has left the handbook is drafted again.");
      delete q.hand;
      message = `${who} asked for a new draft`;
    } else if (b.action === "elsewhere") {
      if (!OPEN.includes(q.status)) throw no(409, "This question is already answered.");
      q.status = "elsewhere"; q.doneOn = now; q.doneBy = who; q.doneHow = "elsewhere";
      message = `${who} marked a question answered elsewhere`;
    } else if (b.action === "reopen") {
      if (q.status !== "elsewhere" && q.status !== "asked" && q.doneHow !== "example") throw no(409, "Only a question marked answered elsewhere, or one waiting in the chat, can be taken back.");
      q.status = q.answer ? "drafted" : "new"; for (const k of ["askedOn", "askedBy", "doneOn", "doneBy", "doneHow"]) delete q[k];
      message = `${who} took a question back`;
    } else throw no(400, "That is not something a question can do.");
  }
  return finish(cur, message);
}
function finish(cur, message) {
  const built = build(cur);
  if (built.problems.length) throw no(409, "That could not be saved: " + built.problems.join("; "));
  return { latest: commit(built.l), message };
}

/** Who is in their first 90 days by the roster, but has no checklist on the desk: named so none is forgotten. */
function unfollowed(l) {
  const day = today(), names = l.roster.filter((p) => p.started && p.started >= addDays(day, -90) && !l.people.some((x) => x.kind === "start" && same(x.name, p.name))).map((p) => `${p.name} (${p.started})`);
  return names.length ? { noChecklist: names, todo: "These people started in the last 90 days or start soon, and Onboarding does not show them. Save each one under people, kind start, with the steps of the team's checklist." } : {};
}

/** Work anniversaries in the next 30 days, from the start days in the roster. The page works out its own week the same way. */
function anniversaries(l, day) {
  const out = [];
  for (const p of l.roster) if (p.started) for (let i = 0; i <= 30; i++) { const d = addDays(day, i), years = d.slice(0, 4) - p.started.slice(0, 4), md = p.started.slice(5); if (years > 0 && (d.slice(5) === md || (md === "02-29" && d.slice(5) === "02-28" && addDays(d, 1).slice(5) !== "02-29"))) out.push({ name: p.name, day: d, years }); }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

/* ── The HR Partner's commands. Every one prints JSON ── */
const readArg = (v) => (v && v.startsWith("@") ? fs.readFileSync(path.resolve(v.slice(1)), "utf8") : v);
const out = (o) => console.log(JSON.stringify(o, null, 1));
const fail = (msg, more) => { out(Object.assign({ ok: false, error: msg }, more || {})); process.exitCode = 1; };
const json = (v, shape) => { try { const j = JSON.parse(readArg(v || "")); if (!j || typeof j !== "object") throw 0; return j; } catch { return fail("Give it as JSON: " + shape), null; } };
/** The example desk: demo files carry [DEMO] in the company name. */
const isExample = (l) => /\[DEMO\]/.test((l && l.company) || "");
/** The example as the page shows it, stored on the first save made on it so that save has a desk to land on. A desk
    file that is there is never replaced. */
export const keepExample = (given) => locked(() => {
  if (fs.existsSync(FILE)) return { latest: current() };
  if (!given || !isExample(given)) throw no(400, "Only the example is kept this way.");
  const built = build(Object.assign({}, given, { sample: true }));
  if (built.problems.length) throw no(409, "The example could not be saved: " + built.problems.join("; "));
  return { latest: commit(built.l), message: "The example was kept so changes to it save" };
});
const USAGE = 'Commands: show, own ["Company name"], handbook, quote <section> "<words>", check @desk.json, save @desk.json, away @away.json, roster @roster.json, holidays @holidays.json, import @handbook.json, answered <id> [--how slack|teams|email]';

//   show                       what waits: open questions, people starting and leaving, who is out, papers due; what is the team's
//   own ["Company name"]       the first real run: drops every example item, so only the team's own desk shows
//   handbook                   every section: id, title, text (quote from these, word for word)
//   quote <section> "<words>"  is this quote word for word in that section? Writes nothing
//   check @desk.json           would save accept it? Writes nothing
//   save @desk.json            add or update { questions, requests, people, papers }: drafts, time off asked for, checklists, papers
//   away @away.json            replace Who's out from the time off list or HR roster export: { away: [{ id, name, team, kind, from, to }] }
//   roster @roster.json        replace who works here from the HR export: { roster: [{ name, role, team, manager, email, location, started, left }] }
//   holidays @holidays.json    replace the public holidays of the year ahead: { holidays: [{ day, name }] }
//   import @handbook.json      the handbook from the team's files: { sections: [{ id, title, text, for, from }] }
//   answered <id> [--how x]    after the person OK'd it in the chat and the reply went out
export function cli(argv) {
  try { locked(() => command(argv)); } catch (e) { if (!e.status) throw e; fail(e.message); }
}
function command(argv) {
  const [cmd, ...rest] = argv;
  // A cabinet nobody used yet has no desk file, and its page shows the example.
  const fresh = !fs.existsSync(FILE); let cur;
  try { cur = current(); } catch (e) { if (e && e.damaged) return fail(e.message + " Tell the team, and do not delete or rewrite it."); throw e; }
  if (cmd === "show") {
    const d = today(), example = isExample(cur) || fresh;
    return out({ ok: true, today: d, example, company: cur.company,
      questions: cur.questions.filter((q) => OPEN.includes(q.status)).map((q) => Object.assign({}, q, { quoteState: quoteState(q, cur.handbook) })),
      requests: cur.requests.filter((r) => r.status !== "answered" && !r.cancelledOn), roster: cur.roster.length,
      people: cur.people.filter((p) => p.day >= (p.kind === "start" ? addDays(d, -ONBOARD_DAYS) : d)), away: cur.away.filter((a) => a.to >= d), papers: cur.papers.filter((p) => p.due <= addDays(d, paperDays(p))), holidays: cur.holidays,
      ...unfollowed(cur),
      already: cur.questions.filter((q) => !OPEN.includes(q.status)).map((q) => ({ id: q.id, who: q.who, asked: q.asked, text: q.text, status: q.status })),
      anniversaries: anniversaries(cur, d), handbookChanges: cur.changes.slice(0, 10),
      decided: cur.requests.filter((r) => r.status === "answered" || r.cancelledOn).map((r) => ({ id: r.id, who: r.who, first: r.first, last: r.last, decision: r.cancelledOn ? "cancelled" : r.decision })),
      note: (example ? "This desk is the made-up example. Run own first: it drops every example item, then add only what you found. " : "") + "An answer under hand, a ticked step, a renewed paper and a status of asked, answered or elsewhere are the team's. The helper keeps them. Questions under already and requests under decided are answered: never save them again, under any id." });
  }
  // The first real run: every example item goes, so the page never mixes the example with the team's own.
  if (cmd === "own") {
    if (!isExample(cur) && !fresh) return out({ ok: true, saved: false, note: "The desk is already the team's own. Nothing was dropped." });
    commit({ company: line(rest.join(" ").replace(/\[DEMO\]/g, ""), 80), handbook: [], questions: [], requests: [], roster: [], people: [], away: [], papers: [], holidays: [], changes: [] }, true);
    return out({ ok: true, saved: true, note: "Every example item is gone. Add only what you found in connected services or the team's own files." });
  }
  if (cmd === "handbook") return out({ ok: true, sections: cur.handbook.map((s) => ({ id: s.id, title: s.title, text: s.text, edited: s.hand ? `here, by ${s.hand.by} on ${s.hand.on}` : undefined })) });
  if (cmd === "quote") { const bad = quoteProblem({ section: rest[0], words: rest[1] }, cur.handbook); return bad ? fail(bad) : out({ ok: true, quote: "word for word" }); }
  if (cmd === "check" || cmd === "save") {
    const inc = json(rest[0], cmd + " @desk.json, shaped { questions, requests, people, papers }"); if (!inc) return;
    if (inc.away || inc.handbook || inc.roster) return fail("Who's out goes through away, who works here through roster, the handbook through import.");
    const m = merge(cur, inc);
    if (m.refused.length) return fail("Nothing was saved.", { problems: m.refused });
    const b = build(m.given);
    if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    if (cmd === "save") commit(b.l, true);
    return out({ ok: true, saved: cmd === "save", kept: m.kept });
  }
  if (cmd === "away") {
    const inc = json(rest[0], 'away @away.json, shaped { "away": [...] }'); if (!inc) return;
    if (!Array.isArray(inc.away)) return fail('Give Who\'s out as { "away": [...] }');
    const b = build(Object.assign({}, cur, { away: inc.away }));
    if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    commit(b.l, true);
    return out({ ok: true, saved: true, away: b.l.away.length });
  }
  if (cmd === "roster") {
    const inc = json(rest[0], 'roster @roster.json, shaped { "roster": [...] }'); if (!inc) return;
    if (!Array.isArray(inc.roster)) return fail('Give who works here as { "roster": [...] }');
    const b = build(Object.assign({}, cur, { roster: inc.roster }));
    if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    commit(b.l, true);
    return out(Object.assign({ ok: true, saved: true, roster: b.l.roster.length }, unfollowed(b.l)));
  }
  if (cmd === "holidays") {
    const inc = json(rest[0], 'holidays @holidays.json, shaped { "holidays": [{ day, name }] }'); if (!inc) return;
    if (!Array.isArray(inc.holidays)) return fail('Give the public holidays as { "holidays": [...] }');
    const b = build(Object.assign({}, cur, { holidays: inc.holidays }));
    if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    commit(b.l, true);
    return out({ ok: true, saved: true, holidays: b.l.holidays.length });
  }
  if (cmd === "import") {
    const inc = json(rest[0], 'import @handbook.json, shaped { "sections": [...] }'); if (!inc) return;
    if (!Array.isArray(inc.sections)) return fail('Give the handbook as { "sections": [...] }');
    const m = importHandbook(cur, inc.sections);
    if (m.refused.length) return fail("Nothing was saved.", { problems: m.refused });
    const b = build(m.given);
    if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    commit(b.l, true);
    const gone = b.l.questions.filter((q) => OPEN.includes(q.status) && quoteState(q, b.l.handbook) === "gone").map((q) => q.id);
    return out({ ok: true, saved: true, sections: b.l.handbook.length, kept: m.kept, redraft: gone, ...(m.notInFile.length ? { notInFile: m.notInFile, todo: "These pages are not in what you imported. If the file dropped them, name them to the team: only they delete a page, and until then do not quote it." } : {}) });
  }
  if (cmd === "answered") {
    const q = cur.questions.find((x) => x.id === rest[0]) || cur.requests.find((x) => x.id === rest[0]);
    if (!q) return fail("No question or request has the id " + rest[0] + ". Run show to see the ids.");
    if (q.status !== "asked") return fail("Only an answer the person sent for approval, and OK'd in the chat, is marked answered.");
    const how = rest[1] === "--how" && VIA.includes(rest[2]) ? rest[2] : q.via;
    if (!VIA.includes(how)) return fail("This one was in the time off list. Say how the reply went out: --how slack, teams or email.");
    Object.assign(q, { status: "answered", doneOn: new Date().toISOString(), doneBy: "HR Partner", doneHow: how });
    const b = build(cur);
    if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    commit(b.l);
    return out({ ok: true, saved: true, answered: q.id });
  }
  fail(USAGE);
}
