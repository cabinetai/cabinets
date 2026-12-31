// Operations' helper. One file holds the ops desk (ops/data/latest.json): the requests waiting on a yes, the team's
// rule table for who approves what, the recurring checklists, the incidents with their follow-ups, the contracts and
// software coming up for renewal, the vendor list and the bills found in the inbox. Both doors write it through here: the page's server (main.mjs)
// for what the team does by hand, and the Ops Coordinator's CLI (ops.mjs). The rules it enforces:
//   - a request goes to the approver the team's rule table names, by its kind and cost, never by who asked;
//   - a notice deadline is worked out here, from the renewal date and the notice period, never typed in;
//   - a contract clause shown on the page is word for word in that contract's file, or it is refused;
//   - what a person edited, ticked, closed or decided by hand is kept, whatever an agent writes later;
//   - nothing here pays, orders or buys. Money is shown, never spent.
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const abs = (v) => (v && path.isAbsolute(v) ? v : null);
export const appDir = abs(process.env.CABINET_APP_DIR) || path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ROOT = path.dirname(appDir); // the cabinet: contract files are named from here
const FILE = path.join(appDir, "data", "latest.json");

// "typed": the team added the request on the page.
export const VIA = ["slack", "teams", "email", "typed"];
export const KINDS = ["purchase", "software", "facilities", "other"];
export const WAIT = ["new", "asked"]; // waiting on a yes
export const OPEN = ["new", "asked", "details", "approved", "ordered"]; // approved and ordered: a yes, not here yet
export const DONE = ["here", "declined", "notrequest"];
export const TEAM = "You"; // the approver written in a rule when the ops team itself says yes
export const LISTS = ["opening", "month-end", "drill", "other"];
// What the team decided on a contract. late: a late exit was asked for after the notice date passed. renew: it is left to renew.
export const CHOICES = ["keep", "renegotiate", "cancel", "late", "renew"];
const ID = /^[a-z0-9][a-z0-9-]{2,59}$/;
const DAY = /^\d{4}-\d\d-\d\d$/;
const NOTICE = /^(\d{1,3}) (days|months)$/;
// A rule routes by the kind of request and its cost. Nothing about who asked.
const RULE_KEYS = ["id", "kind", "from", "approver", "hand", "removed"];
// Words that judge people. No field of the desk holds a score, a rank or a rating.
const JUDGE = /^(score|scores|rank|ranking|rating|ratings|grade|performance|vip|seniority|trust)$/i;
const KEEP_DAYS = 60;

export const isDay = (d) => DAY.test(d || "") && !Number.isNaN(Date.parse(d + "T12:00:00Z")) && new Date(d + "T12:00:00Z").toISOString().slice(0, 10) === d;
export const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
export const monday = (d) => addDays(d, -((new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7));
const localDay = (iso) => { if (DAY.test(iso)) return iso; const t = new Date(iso); return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const words = (v) => String(v || "").trim().slice(0, 2000);
const money = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1e8;

/* ── Notice deadlines: the renewal date less the notice period, in days or calendar months ── */
export function deadline(renews, notice) {
  const m = NOTICE.exec(notice || "");
  if (!isDay(renews) || !m) return null;
  const n = +m[1];
  if (m[2] === "days") return addDays(renews, -n);
  const [y, mo, d] = renews.split("-").map(Number), t = new Date(Date.UTC(y, mo - 1 - n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(d, last))).toISOString().slice(0, 10);
}

/* ── Routing: the team's rule table. The rule for the request's own kind wins over "any"; then the highest cost floor
   the request reaches. A rule never looks at who asked. ── */
export function route(rules, req) {
  const cost = money(req && req.cost) ? req.cost : 0;
  const fit = (rules || []).filter((r) => !r.removed && r.approver && (r.kind === req.kind || r.kind === "any") && cost >= (r.from || 0));
  fit.sort((a, b) => (a.kind === "any") - (b.kind === "any") || (b.from || 0) - (a.from || 0));
  return fit[0] || null;
}

/* ── Clauses: word for word in the contract's file, ignoring only spacing and curly quote marks ── */
const qnorm = (s) => String(s || "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
function contractText(file) {
  if (typeof file !== "string" || !file || path.isAbsolute(file)) return null;
  const f = path.resolve(ROOT, file);
  if (!f.startsWith(ROOT + path.sep)) return null;
  try { return fs.readFileSync(f, "utf8"); } catch { return null; }
}
/** Why this clause can't stand, or null when its words are in the contract's file as written. */
export function clauseProblem(file, words) {
  const t = contractText(file);
  if (t == null) return `the contract file "${file}" is not in this cabinet. Name it from the cabinet's folder`;
  const w = qnorm(words);
  if (w.split(" ").filter(Boolean).length < 5) return "a clause is at least five words, copied from the contract";
  if (w.length > 600) return "a clause is at most 600 characters";
  if (!qnorm(t).includes(w)) return "the clause is not word for word in the contract. Copy the words exactly as the file has them";
  return null;
}

function judged(o, where, problems) {
  for (const k of Object.keys(o || {})) if (JUDGE.test(k)) problems.push(`${where}: "${k}" is not kept. Ops here never scores or ranks people`);
}
const idOk = (name, o, uniq, kind, problems) => {
  if (!o || !ID.test(o.id || "") || !uniq(kind, o.id)) { problems.push(`${name}: the id must be lower case letters, numbers and hyphens, 3 to 60 long, and used once`); return false; }
  return true;
};

const DESK_LISTS = ["rules", "requests", "checklists", "incidents", "contracts", "vendors", "bills"];
/** Why a parsed desk can't be used, or "" when it is a desk: an object whose lists, where given, are lists of records. */
export function deskProblem(l) {
  if (!l || typeof l !== "object" || Array.isArray(l)) return "it is not a desk";
  for (const k of DESK_LISTS) if (l[k] !== undefined && !(Array.isArray(l[k]) && l[k].every((x) => x && typeof x === "object" && !Array.isArray(x)))) return `its "${k}" list is damaged`;
  return "";
}
// The desk on disk. No file yet is an empty desk. A file that is there but can't be read (cut short, not JSON, not a
// desk) is never treated as empty: every write stops, so a save can't replace the team's desk with a blank one.
export function current() {
  let text;
  try { text = fs.readFileSync(FILE, "utf8"); }
  catch (e) { if (e && e.code === "ENOENT") return { company: "", sites: [], rules: [], requests: [], checklists: [], incidents: [], contracts: [], vendors: [], bills: [] }; throw damaged("it could not be opened"); }
  let l;
  try { l = JSON.parse(text); } catch { throw damaged("it is cut short or not JSON"); }
  const bad = deskProblem(l); if (bad) throw damaged(bad);
  for (const k of DESK_LISTS) if (!Array.isArray(l[k])) l[k] = [];
  return l;
}
function damaged(why) { return Object.assign(new Error(`The saved desk could not be read (${why}), so nothing was changed. The file is ops/data/latest.json; it was left as it is.`), { status: 409, damaged: true }); }

// Checks a whole desk and puts it in order. Writes nothing. Each contract's notice deadline and clause state are worked
// out again here, so a moved renewal date or a changed contract file shows on the next build.
export function build(given) {
  const g = given || {}, problems = [];
  const l = { company: line(g.company, 80), updated: g.updated || null, rules: [], requests: [], checklists: [], incidents: [], contracts: [], vendors: [], bills: [] };
  l.sites = [...new Set((Array.isArray(g.sites) ? g.sites : []).map((x) => line(x, 60)).filter(Boolean))].slice(0, 60);
  // The made-up example saved from the page (`sample`): its contract files are not shipped, so a clause keeps the state
  // the page showed. `sample` also tells the page it is still the built-in example.
  const stand = isExample(l) && !!g.sample;
  if (stand) l.sample = true;
  // Records that finished and fell off (see commit), and messages the chat has not taken yet (see tell).
  l.closed = (Array.isArray(g.closed) ? g.closed : []).filter((x) => typeof x === "string").slice(-5000);
  l.unsent = (Array.isArray(g.unsent) ? g.unsent : []).filter((x) => x && typeof x.id === "string" && typeof x.text === "string").slice(-50);
  const seen = new Set(), uniq = (kind, id) => { const k = kind + ":" + id; if (seen.has(k)) return false; seen.add(k); return true; };

  for (const r of g.rules || []) {
    const name = `Rule ${r && r.id ? r.id : "(no id)"}`;
    if (!idOk(name, r, uniq, "r", problems)) continue;
    const extra = Object.keys(r).filter((k) => !RULE_KEYS.includes(k));
    if (extra.length) problems.push(`${name}: a rule routes by the kind of request and its cost, never by who asked (${extra.join(", ")})`);
    const o = { id: r.id, kind: r.kind, from: r.from == null ? 0 : r.from, approver: line(r.approver, 60) };
    if (![...KINDS, "any"].includes(o.kind)) problems.push(`${name}: "kind" is one of ${KINDS.join(", ")} or any`);
    if (!money(o.from)) problems.push(`${name}: "from" is a cost in dollars, 0 or more`);
    if (r.removed) o.removed = true;
    else if (!o.approver) problems.push(`${name}: the rule needs the name of who approves`);
    if (r.hand && r.hand.by) o.hand = { by: line(r.hand.by, 60), on: isDay(r.hand.on) ? r.hand.on : today() };
    l.rules.push(o);
  }

  for (const q of g.requests || []) {
    const name = `Request ${q && q.id ? q.id : "(no id)"}`;
    if (!idOk(name, q, uniq, "q", problems)) continue;
    judged(q, name, problems);
    const o = { id: q.id, who: line(q.who, 80), team: line(q.team, 60), site: line(q.site, 60), via: q.via, asked: q.asked, kind: q.kind, text: line(q.text, 200), status: q.status };
    if (!o.who) problems.push(`${name}: "who" is the name of the person who asked`);
    if (!VIA.includes(o.via)) problems.push(`${name}: "via" is one of ${VIA.join(", ")}`);
    if (!o.asked || Number.isNaN(Date.parse(o.asked))) problems.push(`${name}: "asked" is when it came in, as an ISO time`);
    else if (isDay(o.asked) ? o.asked > today() : Date.parse(o.asked) > Date.now() + 60000) problems.push(`${name}: "asked" is later than now`);
    if (!KINDS.includes(o.kind)) problems.push(`${name}: "kind" is one of ${KINDS.join(", ")}`);
    if (!o.text) problems.push(`${name}: "text" is what they asked for, in one line`);
    if (q.cost != null) { if (money(q.cost)) o.cost = Math.round(q.cost * 100) / 100; else problems.push(`${name}: "cost" is dollars as a number, 0 or more`); }
    if (q.for) o.for = line(q.for, 60);
    if (q.from) o.from = line(q.from, 200);
    if (![...OPEN, ...DONE].includes(o.status)) o.status = "new";
    if (q.approver) o.approver = line(q.approver, 60);
    if (q.rule) o.rule = line(q.rule, 60);
    if (o.status === "asked" && !o.approver) problems.push(`${name}: a request sent for approval keeps who it went to`);
    for (const k of ["askedOn", "askedBy", "doneOn", "doneBy", "orderedOn", "hereOn"]) if (q[k]) o[k] = line(q[k], 60);
    if (q.say) o.say = line(q.say, 300);
    if (q.check) o.check = line(q.check, 160);
    if (q.need) { if (isDay(q.need)) o.need = q.need; else problems.push(`${name}: "need" is the day they need it by, written YYYY-MM-DD`); }
    if (q.reply) o.reply = line(q.reply, 300);
    if (q.out) o.out = words(q.out);
    if ((DONE.includes(o.status) || o.status === "approved" || o.status === "ordered") && !o.doneOn) o.doneOn = new Date().toISOString();
    l.requests.push(o);
  }
  l.requests.sort((a, b) => String(a.asked).localeCompare(String(b.asked)));

  for (const c of g.checklists || []) {
    const name = `Checklist ${c && c.id ? c.id : "(no id)"}`;
    if (!idOk(name, c, uniq, "c", problems)) continue;
    judged(c, name, problems);
    const o = { id: c.id, title: line(c.title, 80), kind: c.kind, due: c.due, items: [] };
    if (!o.title) problems.push(`${name}: the checklist needs a title`);
    if (!LISTS.includes(o.kind)) problems.push(`${name}: "kind" is one of ${LISTS.join(", ")}`);
    if (!isDay(o.due)) problems.push(`${name}: "due" is the day it is for, written YYYY-MM-DD`);
    if (c.site) o.site = line(c.site, 60);
    if (c.from) o.from = line(c.from, 200);
    const ids = new Set();
    for (const it of c.items || []) {
      if (!it || !ID.test(it.id || "") || ids.has(it.id)) { problems.push(`${name}: each step has its own id`); continue; }
      ids.add(it.id);
      const s = { id: it.id, text: line(it.text, 100) };
      if (!s.text) problems.push(`${name}: the step ${it.id} has no words`);
      if (it.owner) s.owner = line(it.owner, 60);
      if (it.due != null) { if (isDay(it.due)) s.due = it.due; else problems.push(`${name}: the step ${it.id} has a due day written YYYY-MM-DD`); }
      if (it.done) { s.done = true; s.by = line(it.by || "you", 60); s.on = isDay(it.on) ? it.on : today(); }
      o.items.push(s);
    }
    if (o.items.length > 30) problems.push(`${name}: at most 30 steps`);
    if (c.how && typeof c.how === "object") {
      const h = { name: line(c.how.name, 80), owner: line(c.how.owner, 60), review: line(c.how.review, 80), steps: (Array.isArray(c.how.steps) ? c.how.steps : []).map((x) => line(x, 300)).filter(Boolean).slice(0, 30), differs: line(c.how.differs, 400) };
      if (!h.name || !h.steps.length) problems.push(`${name}: "how" is { name, owner, review, steps, differs }, with a name and at least one step`);
      else o.how = h;
    }
    l.checklists.push(o);
  }
  l.checklists.sort((a, b) => String(a.due).localeCompare(String(b.due)));

  for (const v of g.vendors || []) {
    const name = `Vendor ${v && v.id ? v.id : "(no id)"}`;
    if (!idOk(name, v, uniq, "v", problems)) continue;
    judged(v, name, problems);
    const o = { id: v.id, name: line(v.name, 80), supplies: line(v.supplies, 80), owner: line(v.owner, 60), contact: line(v.contact, 254) };
    if (!o.name) problems.push(`${name}: the vendor needs a name`);
    if (!o.supplies) problems.push(`${name}: "supplies" says what they supply`);
    if (v.from) o.from = line(v.from, 200);
    l.vendors.push(o);
  }
  l.vendors.sort((a, b) => a.name.localeCompare(b.name));
  const vendor = (id) => l.vendors.some((v) => v.id === id);

  for (const n of g.incidents || []) {
    const name = `Incident ${n && n.id ? n.id : "(no id)"}`;
    if (!idOk(name, n, uniq, "i", problems)) continue;
    judged(n, name, problems);
    const o = { id: n.id, title: line(n.title, 100), day: n.day, site: line(n.site, 60), followups: [] };
    if (!o.title) problems.push(`${name}: the incident needs a title`);
    if (!isDay(o.day)) problems.push(`${name}: "day" is when it happened, written YYYY-MM-DD`);
    else if (o.day > today()) problems.push(`${name}: "day" is later than today`);
    if (n.vendor) { if (vendor(n.vendor)) o.vendor = n.vendor; else problems.push(`${name}: the vendor "${n.vendor}" is not on the vendor list`); }
    if (n.from) o.from = line(n.from, 200);
    if (n.did) o.did = line(n.did, 300);
    const ids = new Set();
    for (const f of n.followups || []) {
      if (!f || !ID.test(f.id || "") || ids.has(f.id)) { problems.push(`${name}: each follow-up has its own id`); continue; }
      ids.add(f.id);
      const s = { id: f.id, text: line(f.text, 120), owner: line(f.owner, 60) };
      if (!s.text) problems.push(`${name}: the follow-up ${f.id} has no words`);
      if (!s.owner) problems.push(`${name}: the follow-up ${f.id} needs an owner`);
      if (f.message) s.message = String(f.message).trim().slice(0, 2000);
      if (f.askedOn) s.askedOn = line(f.askedOn, 60);
      if (f.done) { s.done = true; s.note = line(f.note, 300); s.by = line(f.by || "you", 60); s.on = isDay(f.on) ? f.on : today(); }
      o.followups.push(s);
    }
    if (!o.followups.length) problems.push(`${name}: an incident has at least one follow-up, with its owner`);
    l.incidents.push(o);
  }
  l.incidents.sort((a, b) => String(b.day).localeCompare(String(a.day)));

  for (const c of g.contracts || []) {
    const name = `Contract ${c && c.id ? c.id : "(no id)"}`;
    if (!idOk(name, c, uniq, "k", problems)) continue;
    judged(c, name, problems);
    const o = { id: c.id, name: line(c.name, 80), what: c.what, renews: c.renews, notice: line(c.notice, 20), owner: line(c.owner, 60), file: line(c.file, 200) };
    if (!o.name) problems.push(`${name}: the contract needs a name`);
    if (o.what !== "contract" && o.what !== "software") problems.push(`${name}: "what" is contract or software`);
    if (!isDay(o.renews)) problems.push(`${name}: "renews" is the renewal day, written YYYY-MM-DD`);
    // A contract that gives no notice period is still on the radar, by its renewal day, with no notice date.
    if (o.notice && !NOTICE.test(o.notice)) problems.push(`${name}: "notice" is the notice period as the contract gives it, like "60 days" or "3 months". Leave it out when the contract gives none`);
    // One that ends for good has no notice date either: the day that counts is the day it ends.
    const ends = c.autoRenews === false;
    o.deadline = o.notice && !ends ? deadline(o.renews, o.notice) : null;
    // The team can fix the notice date by hand. Theirs stands until the contract gets a new renewal day.
    if (c.fixed && isDay(c.fixed.day)) { o.fixed = { day: c.fixed.day, by: line(c.fixed.by, 60), on: isDay(c.fixed.on) ? c.fixed.on : today() }; if (!ends) o.deadline = o.fixed.day; }
    if (!o.owner) problems.push(`${name}: the contract needs an owner`);
    if (c.vendor) { if (vendor(c.vendor)) o.vendor = c.vendor; else problems.push(`${name}: the vendor "${c.vendor}" is not on the vendor list`); }
    if (c.cost != null) {
      if (c.cost && money(c.cost.amount) && (c.cost.per === "month" || c.cost.per === "year")) o.cost = { amount: c.cost.amount, per: c.cost.per };
      else problems.push(`${name}: "cost" is { amount, per: month or year }`);
    }
    if (c.autoRenews != null) o.autoRenews = !!c.autoRenews;
    if (c.doc) o.doc = line(c.doc, 100);
    if (c.from) o.from = line(c.from, 200);
    if (c.clause && c.clause.words) { o.clause = { words: line(c.clause.words, 600) }; o.clauseState = stand ? (c.clauseState === "ok" ? "ok" : "gone") : clauseProblem(o.file, o.clause.words) ? "gone" : "ok"; }
    else o.clauseState = "none";
    if (c.note && CHOICES.includes(c.note.choice)) o.note = { choice: c.note.choice, on: line(c.note.on, 40), by: line(c.note.by, 60), ...(c.note.pending ? { pending: true } : {}), ...(c.note.out ? { out: words(c.note.out) } : {}) };
    l.contracts.push(o);
  }
  for (const x of g.bills || []) {
    const name = `Bill ${x && x.id ? x.id : "(no id)"}`;
    if (!idOk(name, x, uniq, "b", problems)) continue;
    judged(x, name, problems);
    const o = { id: x.id, vendor: x.vendor, what: line(x.what, 80), amount: x.amount, due: x.due };
    if (!vendor(o.vendor)) problems.push(`${name}: the vendor "${line(x.vendor, 60)}" is not on the vendor list`);
    if (!o.what) problems.push(`${name}: "what" names the bill, like Invoice 2281`);
    if (!money(o.amount)) problems.push(`${name}: "amount" is dollars as a number, 0 or more`);
    if (!isDay(o.due)) problems.push(`${name}: "due" is the day it is due, written YYYY-MM-DD`);
    if (x.from) o.from = line(x.from, 200);
    if (x.paid) o.paid = { on: isDay(x.paid.on) ? x.paid.on : today(), by: line(x.paid.by || "you", 60) };
    l.bills.push(o);
  }
  l.bills.sort((a, b) => String(a.due).localeCompare(String(b.due)));
  l.contracts.sort((a, b) => String(a.deadline || a.renews).localeCompare(String(b.deadline || b.renews)));
  return { l, problems, counts: counts(l) };
}

/* ── The numbers the page shows, worked out the same way ── */
const SOON = 45;
const settled = (c) => !!c.note && !c.note.pending;
export function counts(l, day = today()) {
  const waiting = l.requests.filter((q) => WAIT.includes(q.status));
  const fresh = waiting.filter((q) => q.status === "new");
  const groups = {};
  for (const q of waiting) if (q.for && l.checklists.some((c) => c.id === q.for)) groups[q.for] = (groups[q.for] || 0) + 1;
  const top = Object.entries(groups).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const week = monday(day), decided = [0, 0, 0, 0, 0];
  for (const q of l.requests) if (["approved", "ordered", "here", "declined"].includes(q.status) && q.doneOn) { const i = Math.round((Date.parse(localDay(q.doneOn) + "T12:00:00Z") - Date.parse(week + "T12:00:00Z")) / 864e5); if (i >= 0 && i < 5) decided[i]++; }
  const late = [];
  for (const c of l.checklists) for (const it of c.items) if (!it.done && (it.due || c.due) < day) late.push(c.id + "/" + it.id);
  return {
    waiting: waiting.length, oldest: (fresh[0] || waiting[0] || {}).id || null,
    top: top && top[1] > 1 ? { for: top[0], n: top[1] } : null,
    unrouted: fresh.filter((q) => !route(l.rules, q)).length, details: l.requests.filter((q) => q.status === "details").length,
    decided, decidedWeek: decided.reduce((a, b) => a + b, 0), late: late.length,
    toOrder: l.requests.filter((q) => q.status === "approved").length, bills: l.bills.filter((x) => !x.paid).length,
    followups: l.incidents.reduce((n, i) => n + i.followups.filter((f) => !f.done).length, 0),
    incidents: l.incidents.filter((i) => i.followups.some((f) => !f.done)).length,
    noticeSoon: l.contracts.filter((c) => !settled(c) && c.deadline && c.deadline >= day && c.deadline <= addDays(day, SOON)).length,
    noticePassed: l.contracts.filter((c) => !settled(c) && c.deadline && c.deadline < day && c.renews >= day).length,
  };
}

// The page's server and the Ops Coordinator's CLI are two processes that read the desk, change it and write it back. One at
// a time holds the lock for all three steps, so neither writes over what the other just saved. The lock holds its owner's
// mark: only the owner removes it, and commit() checks the mark right before it writes. A lock older than ten seconds whose
// process is gone was left behind (a save takes milliseconds). Taking it over is itself done by one process at a time,
// which looks at the age again first, so a fresh lock is never taken for the old one.
const LOCK = FILE + ".lock", TAKEOVER = LOCK + ".takeover", MARK = `${process.pid}-${randomUUID()}`;
const BUSY = "Someone else is saving the desk right now. Nothing was changed. Try again in a moment.";
const claim = (file) => { try { fs.writeFileSync(file, MARK, { flag: "wx" }); return true; } catch (e) { if (e.code === "EEXIST") return false; throw e; } };
const old = (file, ms = 10000) => { try { return Date.now() - fs.statSync(file).mtimeMs > ms; } catch (e) { if (e.code === "ENOENT") return false; throw e; } };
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

// Writes the desk. Requests that are here, declined or set aside fall off two months after that day, and so do paid bills
// and incidents, counted from the day their last follow-up was closed. Their ids stay in `closed`, so a file that is
// still in incoming/ never opens them again.
const FALLS = { requests: "q:", incidents: "i:", bills: "b:" };
const ended = (q) => (q.status === "here" && q.hereOn) || q.doneOn;
export function commit(l, fresh) {
  if (!mine()) throw no(409, BUSY);
  const from = addDays(today(), -KEEP_DAYS);
  const out = Object.assign({}, l, {
    updated: new Date().toISOString(),
    requests: l.requests.filter((q) => !DONE.includes(q.status) || !ended(q) || localDay(ended(q)) >= from),
    incidents: l.incidents.filter((i) => i.followups.some((f) => !f.done || f.on >= from)),
    bills: l.bills.filter((x) => !x.paid || x.paid.on >= from),
  });
  const gone = Object.entries(FALLS).flatMap(([k, p]) => l[k].filter((x) => !out[k].includes(x)).map((x) => p + x.id));
  out.closed = [...new Set([...(l.closed || []), ...gone])];
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(out, null, 1) + "\n");
  // fresh: only when there is no desk yet. A link never replaces a file that is there.
  if (fresh) { try { fs.linkSync(tmp, FILE); } finally { fs.rmSync(tmp, { force: true }); } } else fs.renameSync(tmp, FILE);
  return out;
}

/* ── An agent's write laid over what is on disk now ──
   A request the team answered, ordered or set aside is left alone, and a bill marked paid stays paid. A rule the team edited or removed here stays theirs.
   A ticked step stays ticked, a closed follow-up stays closed with its note, and a decision note asked for stays. Every
   clause it writes must be word for word in its contract's file. */
const HAND = ["approver", "rule", "askedOn", "askedBy", "doneOn", "doneBy", "orderedOn", "hereOn", "reply", "out"]; // set by the team's own presses
export function merge(cur, incoming) {
  const kept = [], refused = [], inc = incoming || {};
  for (const [kind, list] of [["Request", inc.requests], ["Checklist", inc.checklists], ["Incident", inc.incidents], ["Contract", inc.contracts], ["Vendor", inc.vendors], ["Bill", inc.bills]])
    for (const g of list || []) for (const k of Object.keys(g || {})) if (JUDGE.test(k)) refused.push(`${kind} ${g.id}: "${k}" is not kept. Ops here never scores or ranks people`);
  const out = JSON.parse(JSON.stringify(cur));
  const fell = (p, g) => (cur.closed || []).includes(p + g.id) && !!kept.push(`${g.id}: finished more than two months ago, not opened again. A new ask gets a new id that ends in its day`);
  if (inc.company) out.company = inc.company;
  if (Array.isArray(inc.sites)) out.sites = inc.sites;
  for (const g of inc.rules || []) {
    if (!g || !g.id) { refused.push("a rule without an id"); continue; }
    const extra = Object.keys(g).filter((k) => !RULE_KEYS.includes(k));
    if (extra.length) { refused.push(`Rule ${g.id}: a rule routes by the kind of request and its cost, never by who asked (${extra.join(", ")})`); continue; }
    // Filled once from the team's notes. From the first rule on, the table is theirs.
    if (!cur.rules.length) { out.rules.push({ id: g.id, kind: g.kind, from: g.from, approver: g.approver }); continue; }
    const e = out.rules.find((r) => r.id === g.id);
    if (!e || e.removed || g.kind !== e.kind || (g.from || 0) !== (e.from || 0) || g.approver !== e.approver) kept.push(`Rule ${g.id}: the rule table is the team's, left as it is. Tell them what you would change`);
  }
  for (const g of inc.requests || []) {
    if (!g || !g.id) { refused.push("a request without an id"); continue; }
    const e = out.requests.find((q) => q.id === g.id);
    if (!e && fell("q:", g)) continue;
    if (!e) { const n = Object.assign({}, g, { status: "new" }); for (const k of HAND) delete n[k]; out.requests.push(n); continue; }
    if (e.status === "asked") { kept.push(`${e.id}: waiting for an OK in the chat, left as it is`); continue; }
    if (DONE.includes(e.status) || e.status === "approved" || e.status === "ordered") { kept.push(`${e.id}: already ${e.status === "notrequest" ? "set aside as not a request" : e.status}, left as it is${g.asked && localDay(g.asked) > localDay(e.asked) ? `. If this is a new ask, save it with a new id that ends in its day, like ${e.id}-${localDay(g.asked)}` : ""}`); continue; }
    for (const k of ["who", "team", "site", "via", "asked", "kind", "text", "cost", "for", "from", "say", "need", "check"]) if (g[k] !== undefined) e[k] = g[k];
    if (e.status === "details" && g.status === "new") { e.status = "new"; delete e.askedOn; delete e.askedBy; delete e.out; }
  }
  for (const g of inc.checklists || []) {
    if (!g || !g.id) { refused.push("a checklist without an id"); continue; }
    const e = out.checklists.find((c) => c.id === g.id);
    if (!e) { out.checklists.push(Object.assign({}, g, { items: (g.items || []).map((i) => { const s = { id: i.id, text: i.text }; if (i.due) s.due = i.due; if (i.owner) s.owner = i.owner; return s; }) })); continue; }
    for (const k of ["title", "kind", "due", "site", "from", "how"]) if (g[k] != null) e[k] = g[k];
    if (!g.items) continue;
    const ticked = e.items.filter((i) => i.done), items = [];
    for (const i of g.items || []) {
      const t = ticked.find((x) => x.id === i.id), s = t ? Object.assign({}, t, { text: i.text || t.text }) : { id: i.id, text: i.text };
      if (i.due) s.due = i.due; else delete s.due;
      const was = e.items.find((x) => x.id === i.id), owner = i.owner || (was && was.owner); if (owner) s.owner = owner;
      items.push(s);
      if (!t && i.done) kept.push(`${e.id}: only the team ticks a step (${i.id})`);
    }
    for (const t of ticked) if (!items.some((i) => i.id === t.id)) { items.push(t); kept.push(`${e.id}: kept the step "${t.text}", ticked by ${t.by}`); }
    e.items = items;
  }
  for (const g of inc.vendors || []) {
    if (!g || !g.id) { refused.push("a vendor without an id"); continue; }
    const e = out.vendors.find((v) => v.id === g.id);
    if (!e) out.vendors.push(Object.assign({}, g)); else Object.assign(e, g);
  }
  for (const g of inc.incidents || []) {
    if (!g || !g.id) { refused.push("an incident without an id"); continue; }
    const e = out.incidents.find((i) => i.id === g.id);
    const fresh = (f) => Object.assign({ id: f.id, text: f.text, owner: f.owner }, f.message ? { message: f.message } : {});
    if (!e && fell("i:", g)) continue;
    if (e && e.followups.every((f) => f.done) && g.day > e.day) { kept.push(`${e.id}: closed, left as it is. If it happened again, save it with a new id that ends in its day, like ${e.id}-${g.day}`); continue; }
    if (!e) { out.incidents.push(Object.assign({}, g, { followups: (g.followups || []).map(fresh) })); for (const f of g.followups || []) if (f.done) kept.push(`${g.id}: only the team closes a follow-up (${f.id})`); continue; }
    for (const k of ["title", "day", "site", "vendor", "from", "did"]) if (g[k] != null) e[k] = g[k];
    for (const f of g.followups || []) {
      const x = e.followups.find((y) => y.id === f.id);
      if (!x) { e.followups.push(fresh(f)); if (f.done) kept.push(`${e.id}: only the team closes a follow-up (${f.id})`); continue; }
      if (x.done) { if (!f.done || f.note !== x.note) kept.push(`${e.id}: kept the follow-up "${x.text}", closed by ${x.by} with a note`); continue; }
      if (f.done) kept.push(`${e.id}: only the team closes a follow-up (${f.id})`);
      x.text = f.text || x.text; x.owner = f.owner || x.owner; if (f.message && !x.askedOn) x.message = f.message;
    }
  }
  for (const g of inc.contracts || []) {
    if (!g || !g.id) { refused.push("a contract without an id"); continue; }
    const e = out.contracts.find((c) => c.id === g.id);
    const file = g.file || (e && e.file);
    if (g.clause && g.clause.words) { const bad = clauseProblem(file, g.clause.words); if (bad) refused.push(`Contract ${g.id}: ${bad}`); }
    if (g.deadline) refused.push(`Contract ${g.id}: the notice deadline is worked out from "renews" and "notice". Leave it out`);
    if (!e) { const n = Object.assign({}, g); for (const k of ["note", "fixed", "deadline", "clauseState"]) delete n[k]; out.contracts.push(n); continue; }
    if (g.note && (!e.note || g.note.choice !== e.note.choice)) kept.push(`${e.id}: only the team decides on a contract, left as it is`);
    // A new renewal day is a new term: last term's decision and hand-fixed notice date go with the old one.
    if (g.renews && g.renews !== e.renews) { delete e.note; delete e.fixed; }
    for (const k of Object.keys(g)) if (!["id", "note", "fixed", "deadline", "clauseState"].includes(k)) e[k] = g[k];
  }
  for (const g of inc.bills || []) {
    if (!g || !g.id) { refused.push("a bill without an id"); continue; }
    const n = Object.assign({}, g); delete n.paid;
    const e = out.bills.find((x) => x.id === g.id);
    if (e && e.paid) { kept.push(`${e.id}: marked paid by ${e.paid.by}, left as it is`); continue; }
    if (e) Object.assign(e, n); else if (!fell("b:", g)) out.bills.push(n);
  }
  return { given: out, kept, refused };
}

/* ── What the team does by hand. Each returns { latest, message, undo } or throws { status, message } ── */
const no = (status, message) => Object.assign(new Error(message), { status });
export const KIND_LABEL = { purchase: "Purchases", software: "Software and accounts", facilities: "Facilities", other: "Anything else", any: "Any request" };
export const usd = (n) => "$" + (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
export function ruleLabel(r) { return KIND_LABEL[r.kind] + (r.from ? " from " + usd(r.from) : ""); }
const GONE = "is not here any more. Reload and try again.";
const copy = (o) => JSON.parse(JSON.stringify(o));

const stale = () => Object.assign(no(409, "This changed while you were looking at it. Check it and press again."), { code: "stale" });
/** The page sends what it showed of a record (`seen`). When the record says something else by now, the press is refused. */
function same(rec, seen) { for (const k of Object.keys(seen || {})) if (!isDeepStrictEqual(rec[k] ?? null, seen[k] ?? null)) throw stale(); }

/** One request answered by the rule table: the team's own yes, or on to its approver. `to` is the approver the page showed. */
function yes(cur, q, by, now, out, to) {
  const r = route(cur.rules, q);
  if (!r) throw no(409, "No rule says who approves this. Add one in Who approves what.");
  if (to !== undefined && to !== r.approver) throw stale();
  Object.assign(q, { approver: r.approver, rule: ruleLabel(r) });
  if (r.approver === TEAM) Object.assign(q, { status: "approved", doneOn: now, doneBy: by }); else Object.assign(q, { status: "asked", askedOn: now, askedBy: by });
  if (out) q.out = out;
}
const DO = {
  rule(cur, b, by) {
    let r = cur.rules.find((x) => x.id === b.id);
    if (b.add) {
      if (r) throw no(409, "That rule is already here.");
      if (!ID.test(b.id || "")) throw no(400, "The rule needs an id.");
      r = { id: b.id, kind: "other", from: 0, approver: "" }; cur.rules.push(r);
    } else if (!r || r.removed) throw no(404, "That rule " + GONE);
    if (b.remove) { r.removed = true; r.hand = { by, on: today() }; return `${by} removed a rule`; }
    if (b.kind != null) { if (![...KINDS, "any"].includes(b.kind)) throw no(400, "Choose the kind of request the rule is for."); r.kind = b.kind; }
    if (b.from !== undefined) { const f = b.from === null || b.from === "" ? 0 : Number(b.from); if (!money(f)) throw no(400, "The cost is dollars, 0 or more."); r.from = Math.round(f * 100) / 100; }
    if (b.approver != null) { const a = line(b.approver, 200); if (a.length > 60) throw no(400, "A name is at most 60 characters."); r.approver = /^you$/i.test(a) ? TEAM : a; }
    if (!r.approver) throw no(400, "A rule needs the name of who approves.");
    r.hand = { by, on: today() };
    return `${by} ${b.add ? "added" : "changed"} a rule for who approves what`;
  },
  tick(cur, b, by) {
    const c = cur.checklists.find((x) => x.id === b.checklist), it = c && c.items.find((i) => i.id === b.item);
    if (!it) throw no(404, "That step " + GONE);
    same(it, b.seen);
    if (b.done === false) { delete it.done; delete it.by; delete it.on; } else Object.assign(it, { done: true, by, on: today() });
    return `${by} ${b.done === false ? "unticked" : "ticked"} a step on ${c.title}`;
  },
  followup(cur, b, by, now) {
    const n = cur.incidents.find((x) => x.id === b.incident), f = n && n.followups.find((x) => x.id === b.id);
    if (!f || f.done) throw no(404, "That follow-up " + GONE);
    same(f, b.seen);
    if (b.asked) { f.askedOn = now; return `${by} followed up on ${n.title}`; }
    Object.assign(f, { done: true, note: line(b.note, 300), by, on: today() });
    return `${by} closed a follow-up on ${n.title}`;
  },
  contract(cur, b, by, now) {
    const c = cur.contracts.find((x) => x.id === b.id);
    if (!c) throw no(404, "That contract " + GONE);
    same(c, b.seen);
    if (b.notice !== undefined) {
      if (!isDay(b.notice)) throw no(400, "Choose the last day to give notice.");
      if (b.notice > c.renews) throw no(400, "The notice date is on or before the renewal day.");
      c.fixed = { day: b.notice, by, on: today() }; return `${by} fixed the notice date on ${c.name}`;
    }
    // Nobody tells the desk that a card was sent, so a decision that needs a message stays pending until the team says it went out.
    if (b.sent || b.clear) {
      if (!c.note || !c.note.pending) throw stale();
      if (b.clear) { delete c.note; return `${by} opened the decision on ${c.name} again`; }
      delete c.note.pending; c.note.on = now; return `${by} said the message about ${c.name} went out`;
    }
    if (!CHOICES.includes(b.choice)) throw no(400, "Choose what to do with this contract.");
    c.note = { choice: b.choice, on: now, by, ...(b.pending ? { pending: true, out: words(b.out) } : {}) }; return `${by} decided on ${c.name}`;
  },
  bill(cur, b, by) {
    const x = cur.bills.find((y) => y.id === b.id);
    if (!x || x.paid) throw no(404, "That bill " + GONE);
    same(x, b.seen);
    x.paid = { on: today(), by }; return `${by} marked a bill paid`;
  },
  add(cur, b, by, now) {
    const text = line(b.text, 200), who = line(b.who, 80);
    if (!text || !who) throw no(400, "Say what they need and who asked.");
    const q = { id: "typed-" + randomUUID().slice(0, 8), who, site: line(b.site, 60), via: "typed", asked: now, kind: b.kind, text, status: "new", from: `Typed in by ${by}` };
    if (b.cost != null && b.cost !== "") q.cost = Number(b.cost);
    cur.requests.push(q); return `${by} added a request`;
  },
  // The whole new list in one press: all of it, or none when one of them changed since the page showed it.
  bulk(cur, b, by, now) {
    const l = Array.isArray(b.items) ? b.items : [];
    if (!l.length) throw stale();
    for (const x of l) {
      const q = cur.requests.find((y) => y.id === (x && x.id) && y.status === "new");
      if (!q || !route(cur.rules, q)) throw stale();
      same(q, x.seen); yes(cur, q, by, now, x.out, x.to);
    }
    return `${by} OK'd ${l.length} requests`;
  },
  request(cur, b, by, now) {
    const q = cur.requests.find((x) => x.id === b.id), at = (...l) => { if (!l.includes(q.status)) throw no(409, "This request has moved on since. Reload to see where it is."); };
    if (!q) throw no(404, "That request " + GONE);
    same(q, b.seen);
    if (b.action === "yes") { at("new"); yes(cur, q, by, now, b.out, b.to); return `${by} ${q.status === "asked" ? "sent a request to " + q.approver : "approved a request"}`; }
    if (b.action === "changes") { at("new"); Object.assign(q, { status: "details", askedOn: now, askedBy: by, out: b.out }); return `${by} asked for changes on a request`; }
    if (b.action === "no") { at("new"); Object.assign(q, { status: "declined", approver: TEAM, doneOn: now, doneBy: by, out: b.out }); return `${by} said no to a request`; }
    if (b.action === "again") { at("asked", "details"); Object.assign(q, { askedOn: now, askedBy: by, out: b.out }); return `${by} asked again about a request`; }
    if (b.action === "approved" || b.action === "declined") { at("asked"); Object.assign(q, { status: b.action, doneOn: now, doneBy: q.approver, reply: line(b.reply, 300) }); return `${q.approver} ${b.action} a request`; }
    if (b.action === "ordered") { at("approved"); Object.assign(q, { status: "ordered", orderedOn: now }); return `${by} ordered a request`; }
    if (b.action === "here") { at("approved", "ordered"); Object.assign(q, { status: "here", hereOn: now }); return `${by} marked a request done`; }
    if (b.action === "notrequest") { at("new", "details"); Object.assign(q, { status: "notrequest", doneOn: now, doneBy: by }); return `${by} set a message aside as not a request`; }
    throw no(400, "That is not something a request can do.");
  },
  // Puts records back as they were before one press: { was: [{ list, id, before, after }] }, as that press answered.
  // Refused when anything else changed one of them since.
  undo(cur, b, by) {
    for (const w of Array.isArray(b.was) ? b.was : []) {
      if (!w || !DESK_LISTS.includes(w.list)) throw no(400, "That can't be undone.");
      const l = cur[w.list], k = l.findIndex((x) => x.id === w.id);
      if (!isDeepStrictEqual(k < 0 ? null : copy(l[k]), w.after || null)) throw no(409, "This changed since, so it can't be undone here.");
      if (!w.before) l.splice(k, 1); else if (k < 0) l.push(w.before); else l[k] = w.before;
    }
    cur.unsent = (cur.unsent || []).filter((x) => x.id !== b.tell);
    return `${by} took a change back`;
  },
  // The chat took a message, or the team said it is sorted.
  sent(cur, b, by) { cur.unsent = (cur.unsent || []).filter((x) => x.id !== b.id); return `${by} put a message in the chat`; },
};
export const ROUTES = Object.keys(DO);
/** The message that goes with a press is kept on the desk, in the same write, until the chat took it. A page that closes
    or a chat that does not open in between never loses it. */
function tell(cur, b, by, now) {
  if (!b || typeof b.text !== "string" || !b.text.trim() || !line(b.id, 60)) return;
  cur.unsent = [...(cur.unsent || []), { id: line(b.id, 60), on: now, by, label: line(b.label, 200), text: b.text.slice(0, 4000) }];
}
/** What a change did, record by record, so one press can be undone. */
function changes(was, now) {
  const out = [];
  for (const list of DESK_LISTS) {
    const a = new Map(was[list].map((x) => [x.id, x])), z = new Map(now[list].map((x) => [x.id, x]));
    for (const id of new Set([...a.keys(), ...z.keys()])) if (!isDeepStrictEqual(a.get(id), z.get(id))) out.push({ list, id, before: a.get(id) || null, after: z.get(id) || null });
  }
  return out;
}
export const apply = (name, b, by) => locked(() => {
  let cur;
  try { cur = current(); } catch (e) { if (e && e.damaged) throw no(409, "Your desk could not be read, so this was not saved. Nothing was overwritten. Reload the page and try again."); throw e; }
  if (b.example && !isExample(cur)) throw Object.assign(no(409, "Your own desk is here now, so the example was not changed."), { code: "own-desk" });
  if (!Object.hasOwn(DO, name)) throw no(404, "Not found.");
  const was = copy(build(cur).l), who = line(by || "you", 60), now = new Date().toISOString(), message = DO[name](cur, b, who, now);
  if (name !== "undo") tell(cur, b.tell, who, now);
  const built = build(cur);
  if (built.problems.length) throw no(409, "That could not be saved: " + built.problems.join("; "));
  const latest = commit(built.l);
  return { latest, message, undo: name === "undo" ? undefined : changes(was, copy(built.l)) };
});

/** The example as the page shows it, stored on the first change made on it so that change has a desk to land on. A desk
    file that is there is never replaced. */
export const keepExample = (desk) => locked(() => {
  if (fs.existsSync(FILE)) return { latest: current() };
  if (!isExample(desk)) throw no(400, "Only the made-up example is saved this way.");
  const built = build(Object.assign({}, desk, { sample: true }));
  if (built.problems.length) throw no(409, "The example could not be saved: " + built.problems.join("; "));
  return { latest: commit(built.l, true) };
});

/* ── The Ops Coordinator's commands. Every one prints JSON ── */
const readArg = (v) => (v && v.startsWith("@") ? fs.readFileSync(path.resolve(v.slice(1)), "utf8") : v);
const out = (o) => console.log(JSON.stringify(o, null, 1));
const fail = (msg, more) => { out(Object.assign({ ok: false, error: msg }, more || {})); process.exitCode = 1; };
const json = (v, shape) => { try { const j = JSON.parse(readArg(v || "")); if (!j || typeof j !== "object") throw 0; return j; } catch { return fail("Give it as JSON: " + shape), null; } };
/** The example desk: demo files carry [DEMO] in the company name. */
export const isExample = (l) => /\[DEMO\]/.test((l && l.company) || "");
const USAGE = 'Commands: show, own ["Company name"], counts, rules, route <kind> [cost], clause <contract-file> "<words>", check @ops.json, save @ops.json, decided <id> approved|declined "<who answered>" ["their words"]';

//   show                         what waits: open requests with who approves them, checklists, open incidents, contracts, vendors
//   own ["Company name"]         the first real run: drops every example item (a rule the team typed its own approver into stays)
//   counts                       the numbers the page shows
//   rules                        the team's rule table, and which rules the team changed here
//   route <kind> [cost]          who would approve a request of this kind and cost. Writes nothing
//   clause <file> "<words>"      are these words in that contract's file, word for word? Writes nothing
//   check @ops.json              would save accept it? Writes nothing
//   save @ops.json               add or update { sites, requests, checklists, incidents, contracts, vendors, bills, rules }
//   decided <id> approved|declined "<who answered>" ["their words"]   after the approver answered a request the team sent on
export function cli(argv) {
  try { locked(() => command(argv)); } catch (e) { if (!e.status) throw e; fail(e.message); }
}
function command(argv) {
  const [cmd, ...rest] = argv;
  let cur;
  try { cur = current(); } catch (e) { if (e && e.damaged) return fail(e.message); throw e; }
  if (cmd === "show") {
    const d = today();
    return out({ ok: true, today: d, example: isExample(cur), company: cur.company, sites: cur.sites || [],
      requests: cur.requests.filter((q) => OPEN.includes(q.status)).map((q) => { const r = q.approver ? null : route(cur.rules, q); return Object.assign({}, q, q.approver ? {} : { approver: r ? r.approver : null, rule: r ? ruleLabel(r) : null }); }),
      checklists: cur.checklists, incidents: cur.incidents.filter((i) => i.followups.some((f) => !f.done)),
      contracts: cur.contracts.map((c) => ({ id: c.id, name: c.name, renews: c.renews, notice: c.notice, deadline: c.deadline, owner: c.owner, file: c.file, clauseState: c.clauseState, fixed: c.fixed, note: c.note })),
      vendors: cur.vendors, bills: cur.bills.filter((x) => !x.paid),
      finished: [...cur.requests.filter((q) => DONE.includes(q.status)).map((q) => ({ id: q.id, text: q.text, who: q.who, asked: q.asked, status: q.status })), ...cur.incidents.filter((i) => i.followups.every((f) => f.done)).map((i) => ({ id: i.id, title: i.title, day: i.day })), ...cur.bills.filter((x) => x.paid).map((x) => ({ id: x.id, what: x.what, vendor: x.vendor }))],
      note: (isExample(cur) ? "This desk is the made-up example. Run own first: it drops every example item, then add only what you found. " : "") + "A request the team answered, ordered or set aside, a rule with hand, a ticked step, a closed follow-up, a paid bill, a fixed notice date and a decision on a contract are the team's. The helper keeps them." });
  }
  // The first real run: every example item goes, so the page never mixes the example with the team's own. A rule the
  // team edited here with an approver of their own (no example tag) is theirs, so it stays.
  if (cmd === "own") {
    if (!isExample(cur)) return out({ ok: true, saved: false, note: "The desk is already the team's own. Nothing was dropped." });
    const mine = (r) => r.hand && !r.removed && !/\[DEMO\]/.test(r.approver || "") && !/\[DEMO\]/.test(r.hand.by || "");
    const company = rest.join(" ").replace(/\[DEMO\]/g, "").trim();
    if (!company) return fail("Give the company's name from notes.md. Nothing was dropped.");
    const next = { company, rules: cur.rules.filter(mine), requests: [], checklists: [], incidents: [], contracts: [], vendors: [], bills: [] };
    const b = build(next);
    if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    commit(b.l);
    return out({ ok: true, saved: true, kept: b.l.rules.map((r) => r.id), note: "Every example item is gone. Add only what you found in connected services, the team's own files or your own web search." });
  }
  if (cmd === "counts") return out(Object.assign({ ok: true }, counts(cur)));
  if (cmd === "rules") return out({ ok: true, rules: cur.rules.filter((r) => !r.removed).map((r) => ({ id: r.id, kind: r.kind, from: r.from, approver: r.approver, label: ruleLabel(r), edited: r.hand ? `here, by ${r.hand.by} on ${r.hand.on}` : undefined })), removed: cur.rules.filter((r) => r.removed).map((r) => r.id) });
  if (cmd === "route") {
    if (!KINDS.includes(rest[0])) return fail(`The kind is one of ${KINDS.join(", ")}.`);
    const cost = rest[1] == null ? undefined : Number(rest[1]);
    if (cost !== undefined && !money(cost)) return fail("The cost is dollars, 0 or more.");
    const r = route(cur.rules, { kind: rest[0], cost });
    return r ? out({ ok: true, approver: r.approver, rule: ruleLabel(r) }) : fail("No rule says who approves this. Ask the team to add one on the page.");
  }
  if (cmd === "clause") { const bad = clauseProblem(rest[0], rest[1]); return bad ? fail(bad) : out({ ok: true, clause: "word for word" }); }
  if (cmd === "check" || cmd === "save") {
    const inc = json(rest[0], cmd + " @ops.json, shaped { sites, requests, checklists, incidents, contracts, vendors, bills, rules }"); if (!inc) return;
    const m = merge(cur, inc);
    if (m.refused.length) return fail("Nothing was saved.", { problems: m.refused });
    const b = build(m.given);
    if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    if (cmd === "save") commit(b.l);
    return out({ ok: true, saved: cmd === "save", kept: m.kept, counts: b.counts });
  }
  if (cmd === "decided") {
    const q = cur.requests.find((x) => x.id === rest[0]);
    if (!q) return fail("No request has the id " + rest[0] + ". Run show to see the ids.");
    if (rest[1] !== "approved" && rest[1] !== "declined") return fail("Say approved or declined, as the approver answered.");
    if (q.status !== "asked") return fail("Only a request the team sent on to its approver is decided.");
    // The request may have gone to someone else since the answer was read.
    const name = (n) => line(n, 60).replace(/\s*\[DEMO\]/g, "").toLowerCase();
    if (name(rest[2]) !== name(q.approver)) return fail(`This request is with ${q.approver} now. Name who answered after approved or declined; an answer from anyone else does not decide it.`);
    Object.assign(q, { status: rest[1], doneOn: new Date().toISOString(), doneBy: q.approver, reply: line(rest.slice(3).join(" "), 300) });
    const b = build(cur);
    if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    commit(b.l);
    return out({ ok: true, saved: true, request: q.id, status: q.status });
  }
  fail(USAGE);
}
