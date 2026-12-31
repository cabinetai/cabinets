// The product helper. One file holds the whole desk (product/data/latest.json): the accounts, the features, the
// feedback customers sent, the specs and the release notes. Both doors write it through here: the page's server
// (main.mjs) for what a person does by hand, and the agents' CLI (product.mjs). The rules it enforces:
// - a quote is word for word in the file the feedback came from, or nothing is saved;
// - what a person decided or changed (a sorted request, a dot moved on the grid, a roadmap move, a spec field, a
//   release line) stays theirs, whatever an agent writes later, even from data it read before the change;
// - a petal's colour is the feature's stage: a person's choice stays, an agent sets it only where nobody has;
// - value and effort are about features, never people: there is no score of a customer or a teammate;
// - an agent's release notes promise no money back, and an agent's words use no dash as a break. What a customer wrote
//   and what a person types is never held to those two;
// - one writer at a time: the page and the agents take turns on a lock, so neither loses the other's change;
// - nothing here sends anything. Issues are created and notes go out only after the person says yes in the chat.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const abs = (v) => (v && path.isAbsolute(v) ? v : null);
export const appDir = abs(process.env.CABINET_APP_DIR) || path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const root = abs(process.env.CABINET_WORKSPACE_DIR) || path.dirname(appDir);
const FILE = path.join(appDir, "data", "latest.json");

const ID = /^[a-z0-9][a-z0-9-]{1,59}$/;
export const DASH = /[–—]|\s-\s/;
// A promise of money, not every word about money: "You can now pay by credit card" is a fine line.
export const MONEY = /\b(money back|free of charge|price cuts?|\d+\s?% (off|discount)|(we|we'll|you|you'll|your|will|get|receive|claim|issue|offer\w*|give\w*)\b[^.!?]{0,30}\b(refund(s|ed)?|reimburse\w*|compensat\w*|discounts?|credit(ed|s)? (you|to your account|on your (bill|account|invoice))))\b/i;
// The sources with a name of their own. Any other tool is named by an id and the name the page shows (sourceName).
export const SOURCES = { intercom: "Intercom", zendesk: "Zendesk", slack: "Slack", gmail: "Gmail", call: "a call note" };
export const TRACKERS = { linear: "Linear", export: "an issue export" };
export const PLANS = ["yearly", "monthly", "free"];
export const COLUMNS = ["now", "next", "later"];
// The stages a feature goes through. "pager" is the 1-pager: the spec is written.
export const STAGES = ["idea", "pager", "design", "building", "shipped"];
export const ISSUE_STATES = ["blocked", "doing", "todo", "done"];
export const KINDS = ["new", "improved", "fixed"];
export const SPEC_FIELDS = ["problem", "scope", "outScope", "done"];
const DAY = /^\d{4}-\d\d-\d\d$/;
export const isDay = (d) => DAY.test(d || "") && !isNaN(Date.parse(d + "T12:00:00Z")) && new Date(d + "T12:00:00Z").toISOString().slice(0, 10) === d;
export const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const text = (v, max) => String(v == null ? "" : v).replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
// Word for word means the same words in the same order. Line breaks, extra spaces and curly quotes do not count.
const words = (v) => String(v || "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
export const slug = (t) => String(t || "").toLowerCase().replace(/\[demo\]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50);
const EMPTY = () => ({ business: "", updated: null, limit: 3, accounts: [], themes: [], features: [], feedback: [], specs: [], releases: [] });
const LISTS = ["accounts", "themes", "features", "feedback", "specs", "releases"];
const MOST_ISSUES = 60, MOST_LOG = 60, MOST_GONE = 200;

/** Runs fn while nobody else writes the desk: the page's server and an agent's command each read, change and save in one turn. */
export function locked(fn) {
  const dir = path.dirname(FILE), lock = FILE + ".lock"; fs.mkdirSync(dir, { recursive: true });
  for (let i = 0; ; i++) {
    try { fs.mkdirSync(lock); break; } catch (e) {
      if (e.code !== "EEXIST") throw e;
      // A writer that was stopped half way leaves its lock behind. A save takes far less than ten seconds.
      try { if (Date.now() - fs.statSync(lock).mtimeMs > 10000) { fs.rmSync(lock, { recursive: true, force: true }); continue; } } catch { continue; }
      if (i > 160) throw new Error("The desk is busy. Try again in a moment.");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  try { return fn(); } finally { fs.rmSync(lock, { recursive: true, force: true }); }
}

/** The desk on disk. No file is an empty desk; a file that does not read (half written, damaged) throws, so nothing
 *  is ever saved over it. */
export class Damaged extends Error {}
export function current() {
  let raw; try { raw = fs.readFileSync(FILE, "utf8"); } catch (e) { if (e.code === "ENOENT") return EMPTY(); throw new Damaged("product/data/latest.json is there but cannot be opened. Nothing was saved over it."); }
  let l; try { l = JSON.parse(raw); } catch { l = null; }
  if (!l || typeof l !== "object" || !Array.isArray(l.features)) throw new Damaged("product/data/latest.json is there but cannot be read. Nothing was saved over it.");
  for (const k of LISTS) if (!Array.isArray(l[k])) l[k] = [];
  return l;
}

/** A path as the cabinet sees it: inside the cabinet, a text file, and really there. */
export function fileProblem(p) {
  const clean = path.posix.normalize(String(p || "").replace(/\\/g, "/"));
  if (!p || clean !== p || clean.startsWith("../") || clean.startsWith("/") || clean.split("/").some((s) => s.startsWith("."))) return "is not a path inside this cabinet";
  if (!/\.(txt|md|eml|json|csv)$/i.test(clean)) return "is not a text file";
  if (!fs.existsSync(path.join(root, clean))) return "is not there";
  return null;
}
const sourceCache = new Map();
export function sourceText(file) {
  if (!sourceCache.has(file)) { try { sourceCache.set(file, fs.readFileSync(path.join(root, file), "utf8")); } catch { sourceCache.set(file, null); } }
  return sourceCache.get(file);
}
/** Why a quote is not word for word in a file, or null when it is. */
export function quoteProblem(file, quote) {
  const q = words(quote);
  // Some languages write no spaces between words, so there a short sentence is counted in letters.
  if (q.split(" ").length < 3 && !(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u.test(q) && q.length >= 5)) return "a quote is at least three words the customer wrote";
  const t = sourceText(file);
  if (t == null) return `the file ${file} cannot be read`;
  if (!readable(file, t).some((x) => words(x).includes(q))) return `the quote is not word for word in ${file}. Copy it from the customer's message exactly`;
  return null;
}
/** The text of a file as a person reads it: a CSV's doubled quotes ("") are one ("), a JSON export (Slack) is its strings. */
function readable(file, t) {
  const out = [t];
  if (/\.csv$/i.test(file)) out.push(t.replace(/""/g, '"'));
  if (/\.json$/i.test(file)) { try { const all = []; (function walk(v) { if (typeof v === "string") all.push(v); else if (v && typeof v === "object") for (const k in v) walk(v[k]); })(JSON.parse(t)); out.push(all.join("\n")); } catch { } }
  return out;
}
/** A time, or only the day when that is all an export says. */
const isTime = (v) => typeof v === "string" && (isDay(v) || (!isNaN(Date.parse(v)) && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v)));

/** How many different customers asked for each feature: only requests a person sorted onto it count. */
export function askers(l, featureId) {
  const set = new Set(); for (const f of l.feedback) if (f.status === "linked" && f.feature === featureId) set.add(f.account);
  return [...set];
}

// Checks a whole desk and counts it. Writes nothing.
// `was` is the desk on disk: a request or a quote that has not changed since is not checked against its file again, so a
// file the person moved, deleted or replaced never stops them from working.
export function build(given, was) {
  sourceCache.clear();
  const old = new Map(((was && was.feedback) || []).map((f) => [f.id, f])), oldQuotes = new Set(((was && was.specs) || []).flatMap((s) => (s.quotes || []).map((q) => q.feedback + "|" + q.text)));
  const arr = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
  const g = given || {}, problems = [], l = EMPTY();
  l.business = line(g.business, 80); l.updated = g.updated || null;
  // How many features fit: the line on the roadmap's ranking. Set by a person.
  l.limit = Number.isInteger(g.limit) && g.limit >= 0 && g.limit <= 50 ? g.limit : 3;
  // What to read in a connected service, as the person typed it on the page: Slack channels, a Gmail label or search.
  if (g.read && typeof g.read === "object") { const o = {}; for (const k of ["slack", "gmail"]) if (typeof g.read[k] === "string" && line(g.read[k], 200)) o[k] = line(g.read[k], 200); if (Object.keys(o).length) l.read = o; }
  // What was merged away or removed, so a later run does not bring it back; and the last changes, for the weekly review.
  const entries = (v, most, f) => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === "object").slice(-most).map(f).filter(Boolean);
  const gone = entries(g.gone, MOST_GONE, (x) => ID.test(x.id || "") ? Object.assign({ id: x.id, title: line(x.title, 90) }, ID.test(x.into || "") ? { into: x.into } : {}) : null); if (gone.length) l.gone = gone;
  const log = entries(g.log, MOST_LOG, (x) => isTime(x.at) && line(x.what, 160) ? Object.assign({ at: x.at, who: line(x.who, 60), what: line(x.what, 160) }, ID.test(x.feature || "") ? { feature: x.feature } : {}) : null); if (log.length) l.log = log;
  // The made-up example saved from the page: `sample` tells the page it is still the built-in example. Its requests
  // carry the customer's message in place of a file, and each quote is checked against that message.
  const ex = isExample(l);
  if (ex && g.sample) l.sample = true;
  const quoteIn = (f, q) => (ex && !f.file && f.message ? (words(f.message).includes(words(q)) ? null : "the quote is not word for word in the message") : quoteProblem(f.file, q));
  const seen = (kind) => { const ids = new Set(); return (x, key = "id") => { const name = `${kind} ${x && x[key] ? x[key] : "(no id)"}`; if (!x || !ID.test(x[key] || "")) { problems.push(`${name}: the id is lower case letters, numbers and hyphens`); return null; } if (ids.has(x[key])) { problems.push(`${name}: the id is used twice`); return null; } ids.add(x[key]); return name; }; };
  const need = (name, v, what, max) => { const t = line(v, 400); if (!t) problems.push(`${name}: ${what} is missing`); else if (t.length > max) problems.push(`${name}: ${what} is at most ${max} characters`); return t.slice(0, max); };
  const para = (name, v, what, max, must) => { const t = text(v, 4000); if (must && !t) problems.push(`${name}: ${what} is missing`); else if (t.length > max) problems.push(`${name}: ${what} is at most ${max} characters`); return t.slice(0, max); };
  // Nobody has said yet: left empty, and shown as "Not set". Never a made-up middle.
  const step = (name, v, what) => { if (v == null || v === "") return null; const n = typeof v === "number" || typeof v === "string" ? Number(v) : NaN; if (!(Number.isInteger(n) && n >= 1 && n <= 5)) { problems.push(`${name}: ${what} is a whole number from 1 to 5`); return null; } return n; };
  const NOSCORE = ["score", "rank", "rating", "priority"];

  const acct = seen("Account");
  for (const x of arr(g.accounts)) {
    const name = acct(x); if (!name) continue;
    // The plan is what the source says (yearly, monthly or free). Left out when no source says it: never guessed.
    const o = { id: x.id, name: need(name, x.name, "the name", 80), plan: x.plan == null || x.plan === "" ? null : PLANS.includes(x.plan) ? x.plan : (problems.push(`${name}: the plan is yearly, monthly or free, or left out when no source says it`), x.plan) };
    for (const k of NOSCORE) if (x[k] != null) problems.push(`${name}: an account has no ${k}. Customers are never scored or ranked`);
    l.accounts.push(o);
  }
  const accountIds = new Set(l.accounts.map((a) => a.id));
  // A theme is the customers' problem, in their words. Features are answers to it.
  const thm = seen("Theme");
  for (const x of arr(g.themes)) { const name = thm(x); if (name) l.themes.push(Object.assign({ id: x.id, title: need(name, x.title, "the title", 60) }, x.hand ? { hand: true } : {})); }
  const themeIds = new Set(l.themes.map((t) => t.id));
  const feat = seen("Feature");
  for (const x of arr(g.features)) {
    const name = feat(x); if (!name) continue;
    const o = { id: x.id, title: need(name, x.title, "the title", 70), topic: need(name, x.topic || x.title, "the topic", 40), value: step(name, x.value, "value"), effort: step(name, x.effort, "effort"), column: x.column == null || x.column === "" ? null : COLUMNS.includes(x.column) ? x.column : (problems.push(`${name}: the column is now, next or later`), null) };
    if (x.target) o.target = need(name, x.target, "the target", 20);
    if (x.short) o.short = need(name, x.short, "the short name", 18);
    if (x.theme) { if (themeIds.has(x.theme)) o.theme = x.theme; else problems.push(`${name}: the theme ${x.theme} is not on the list of themes`); }
    if (x.stage != null && x.stage !== "") { if (STAGES.includes(x.stage)) o.stage = x.stage; else problems.push(`${name}: the stage is one of ${STAGES.join(", ")}`); }
    if (o.stage === "shipped") o.shippedOn = isDay(x.shippedOn) && x.shippedOn <= today() ? x.shippedOn : today();
    // The feature's issues as the tracker has them, newest copy each time. Read only: the page changes none of them.
    if (Array.isArray(x.issues) && x.issues.length) {
      // The open ones first when there are more than the page can list; the rest are counted.
      const all = x.issues.filter((i) => i && typeof i === "object"), kept = all.length > MOST_ISSUES ? all.slice().sort((a, b) => (a.state === "done") - (b.state === "done")).slice(0, MOST_ISSUES) : all;
      if (all.length - kept.length + (+x.moreIssues || 0) > 0) o.moreIssues = Math.min(9999, all.length - kept.length + Math.max(0, Math.trunc(+x.moreIssues) || 0));
      o.issues = kept.map((i) => { const iname = `${name} issue ${i.id || "(no id)"}`; if (!line(i.id, 30)) problems.push(`${iname}: the id is missing`); const t = line(i.title, 160); if (!t) problems.push(`${iname}: the title is missing`); if (!ISSUE_STATES.includes(i.state)) problems.push(`${iname}: the state is one of ${ISSUE_STATES.join(", ")}`); const n = { id: line(i.id, 30), title: t, state: i.state }; if (i.who) n.who = line(i.who, 40); if (/^https:\/\/[^\s"'<>]{4,300}$/.test(i.url || "")) n.url = i.url; return n; });
    }
    if (x.problem) o.problem = need(name, x.problem, "the problem", 200);
    o.by = line(x.by || "Product Analyst", 60);
    const hand = {}; for (const k of ["grid", "column", "stage", "name", "theme"]) if (x.hand && x.hand[k]) hand[k] = true;
    if (Object.keys(hand).length) { o.hand = hand; o.handBy = line(x.handBy || "you", 60); }
    l.features.push(o);
  }
  const featureIds = new Set(l.features.map((f) => f.id));
  const fb = seen("Request");
  for (const x of arr(g.feedback)) {
    const name = fb(x); if (!name) continue;
    const o = { id: x.id, account: accountIds.has(x.account) ? x.account : (problems.push(`${name}: the account ${x.account || "(none)"} is not on the list of accounts`), x.account), person: need(name, x.person, "who wrote it", 80) };
    // Any other tool is named by its id, with the name the page shows: an app the person added, or the tool an export came from.
    o.source = Object.hasOwn(SOURCES, x.source || "") || (ID.test(x.source || "") && line(x.sourceName, 40)) ? x.source : (problems.push(`${name}: the source is one of ${Object.keys(SOURCES).join(", ")}, or another tool's id with its name in sourceName`), x.source);
    if (!Object.hasOwn(SOURCES, x.source || "") && x.sourceName) o.sourceName = line(x.sourceName, 40);
    const o0 = old.get(x.id), known = !!o0 && o0.file === x.file && o0.quote === line(x.quote, 400), kept = ex && !x.file && x.message, bad = !kept && !known && fileProblem(x.file);
    if (kept) o.message = text(x.message, 4000); else { if (bad) problems.push(`${name}: the file ${x.file} ${bad}`); o.file = x.file; }
    o.quote = need(name, x.quote, "the quote", 400);
    if (o.quote && !bad && !known) { const qb = quoteIn(Object.assign({}, x, { file: o.file }), o.quote); if (qb) problems.push(`${name}: ${qb}`); }
    // How it came in: read through the connected service, or from a file the person dropped in. The page names a
    // service only for the first.
    if (x.via != null) o.via = x.via === "connection" || x.via === "file" ? x.via : (problems.push(`${name}: via is connection or file`), x.via);
    o.received = isTime(x.received) ? x.received : (problems.push(`${name}: received is when it came in, like 2026-11-24T09:30:00Z (keep the zone the source gives), or only the day when the source has no time`), x.received);
    if (isTime(x.received) && (isDay(x.received) ? x.received > today() : Date.parse(x.received) > Date.now() + 60000)) problems.push(`${name}: received is later than now`);
    o.status = ["new", "linked", "ignored"].includes(x.status) ? x.status : "new";
    o.feature = x.feature == null || x.feature === "" ? null : featureIds.has(x.feature) ? x.feature : (problems.push(`${name}: the feature ${x.feature} is not on the list of features`), x.feature);
    if (o.status === "linked" && !o.feature) problems.push(`${name}: a sorted request names its feature`);
    if (o.status === "new" && x.newFeature) o.newFeature = need(name, x.newFeature, "the new feature's name", 70);
    // A bug report (something broken, not something new) is kept apart: it proposes no feature, the person decides.
    if (x.bug === true) { if (o.status === "new" && (o.feature || o.newFeature)) problems.push(`${name}: a bug report proposes no feature. Leave feature and newFeature out`); o.bug = true; }
    if (o.status !== "new") { o.decidedBy = line(x.decidedBy || "you", 60); o.decidedOn = isDay(x.decidedOn) ? x.decidedOn : today(); }
    // After it ships: the person's own note to this customer, and the day they said they sent it.
    if (o.status === "linked") { if (x.note) o.note = text(x.note, 2000); if (isDay(x.toldOn)) { o.toldOn = x.toldOn; o.toldBy = line(x.toldBy || "you", 60); } }
    for (const k of NOSCORE) if (x[k] != null) problems.push(`${name}: a request has no ${k}. Customers are never scored or ranked`);
    l.feedback.push(o);
  }
  const fbById = new Map(l.feedback.map((f) => [f.id, f]));
  const spec = seen("Spec");
  for (const x of arr(g.specs)) {
    const name = spec(x, "feature"); if (!name) continue;
    if (!featureIds.has(x.feature)) { problems.push(`${name}: the feature ${x.feature} is not on the list of features`); continue; }
    const o = { feature: x.feature, problem: para(name, x.problem, "the problem", 600, true), scope: para(name, x.scope, "the scope", 1200, true), outScope: para(name, x.outScope, "what is out of scope", 800, false), done: [] };
    const done = Array.isArray(x.done) ? x.done : String(x.done || "").split("\n");
    for (const d of done) { const t = line(d, 200); if (!t) continue; o.done.push(t); }
    if (!o.done.length) problems.push(`${name}: say when it is done, one line or more`);
    if (o.done.length > 12) problems.push(`${name}: at most 12 done lines`);
    o.quotes = [];
    for (const q of arr(x.quotes)) {
      const f = q && fbById.get(q.feedback);
      if (!f) { problems.push(`${name}: the quote names a request ${q && q.feedback} that is not in the inbox`); continue; }
      if (f.status === "ignored" || f.feature !== x.feature) { problems.push(`${name}: request ${f.id} is not about this feature`); continue; }
      const t = line(q.text, 400), qb = oldQuotes.has(q.feedback + "|" + t) ? null : quoteIn(f, t);
      if (qb) { problems.push(`${name}: ${qb}`); continue; }
      o.quotes.push({ feedback: f.id, text: t });
    }
    o.by = line(x.by || "Product Analyst", 60);
    o.drafted = isDay(x.drafted) && x.drafted <= today() ? x.drafted : today();
    const hand = {}; for (const k of SPEC_FIELDS) if (x.hand && x.hand[k]) hand[k] = true;
    if (Object.keys(hand).length) { o.hand = hand; o.handBy = line(x.handBy || "you", 60); }
    if (x.askedOn) o.askedOn = String(x.askedOn).slice(0, 30);
    if (Array.isArray(x.issues) && x.issues.length) { o.issues = x.issues.map((i) => line(i, 30)).filter(Boolean); o.filedOn = isDay(x.filedOn) ? x.filedOn : today(); }
    l.specs.push(o);
  }
  const rel = seen("Release");
  for (const x of arr(g.releases)) {
    const name = rel(x); if (!name) continue;
    const o = { id: x.id, from: isDay(x.from) ? x.from : (problems.push(`${name}: from is YYYY-MM-DD`), x.from), to: isDay(x.to) ? x.to : (problems.push(`${name}: to is YYYY-MM-DD`), x.to), items: [] };
    if (o.from > o.to) problems.push(`${name}: from is before to`);
    o.drafted = isDay(x.drafted) && x.drafted <= today() ? x.drafted : today();
    o.by = line(x.by || "Release Writer", 60);
    o.tracker = TRACKERS[x.tracker] ? x.tracker : "linear";
    const ids = new Set();
    for (const it of arr(x.items)) {
      const iname = `${name} item ${it && it.id}`;
      if (!it || !ID.test(it.id || "") || ids.has(it.id)) { problems.push(`${iname}: each item has its own id`); continue; }
      ids.add(it.id);
      const i = { id: it.id, issue: need(iname, it.issue, "the issue", 30), kind: KINDS.includes(it.kind) ? it.kind : (problems.push(`${iname}: the kind is new, improved or fixed`), it.kind), line: need(iname, it.line, "the line for customers", 240) };
      i.askedBy = [];
      for (const a of Array.isArray(it.askedBy) ? it.askedBy : []) { if (!accountIds.has(a)) problems.push(`${iname}: the account ${a} is not on the list of accounts`); else if (!i.askedBy.includes(a)) i.askedBy.push(a); }
      if (it.feature) { if (featureIds.has(it.feature)) i.feature = it.feature; else problems.push(`${iname}: the feature ${it.feature} is not on the list of features`); }
      if (it.hand) { i.hand = true; i.handBy = line(it.handBy || "you", 60); }
      o.items.push(i);
    }
    if (!o.items.length) problems.push(`${name}: release notes have at least one item`);
    if (x.askedOn) o.askedOn = String(x.askedOn).slice(0, 30);
    if (x.sentOn) o.sentOn = isDay(x.sentOn) ? x.sentOn : today();
    l.releases.push(o);
  }
  l.feedback.sort((a, b) => Date.parse(b.received) - Date.parse(a.received));
  l.releases.sort((a, b) => String(b.to).localeCompare(String(a.to)));
  return { l, problems, counts: counts(l) };
}

/** The numbers the page and the morning job both use. "This week" is the last 7 days. */
export function counts(l, now = Date.now()) {
  const since = now - 7 * 86400000, week = l.feedback.filter((f) => f.status !== "ignored" && Date.parse(f.received) >= since && Date.parse(f.received) <= now);
  const by = Object.create(null); for (const f of week) if (f.feature) by[f.feature] = (by[f.feature] || 0) + 1;
  const top = Object.keys(by).sort((a, b) => by[b] - by[a] || a.localeCompare(b))[0] || null;
  const plan = new Map(l.accounts.map((a) => [a.id, a.plan]));
  const asking = Object.create(null); for (const f of l.features) asking[f.id] = new Set(l.feedback.filter((x) => x.status !== "ignored" && x.feature === f.id).map((x) => x.account)).size;
  const mostAsked = Object.keys(asking).filter((k) => asking[k]).sort((a, b) => asking[b] - asking[a] || a.localeCompare(b))[0] || null;
  return {
    week: week.length,
    unsorted: l.feedback.filter((f) => f.status === "new").length,
    top, topCount: top ? by[top] : 0,
    topYearly: top ? week.filter((f) => f.feature === top && plan.get(f.account) === "yearly").length : 0,
    customers: Object.assign(Object.create(null), Object.fromEntries(l.features.map((f) => [f.id, askers(l, f.id).length]))),
    // Different accounts with a request on each feature, sorted or only proposed, and the feature most of them asked for.
    asking, mostAsked, mostAskedAccounts: mostAsked ? asking[mostAsked] : 0,
  };
}

export function commit(l, fresh) {
  const out = Object.assign({}, l, { updated: new Date().toISOString() });
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(out, null, 1) + "\n");
  // fresh: only when there is no desk yet. A link never replaces a file that is there.
  if (fresh) { try { fs.linkSync(tmp, FILE); } finally { fs.rmSync(tmp, { force: true }); } } else fs.renameSync(tmp, FILE);
  return out;
}

/** The first save on the page's built-in example: the example, as the page shows it, becomes the desk, and then the
 *  change is applied. Never over a desk that is there: then saved is false. */
export function seed(desk) {
  if (fs.existsSync(FILE)) return { ok: true, saved: false };
  if (!isExample(desk)) return { ok: false, problems: ["Only the made-up example is saved this way."] };
  const b = build(Object.assign({}, desk, { sample: true }));
  if (b.problems.length) return { ok: false, problems: b.problems };
  try { commit(b.l, true); } catch (e) { if (e.code === "EEXIST") return { ok: true, saved: false }; throw e; }
  return { ok: true, saved: true };
}

/** Saves a desk after a change, or says why not. */
export function save(l) {
  let was = null; try { was = current(); } catch { }
  const b = build(l, was);
  if (b.problems.length) return { ok: false, problems: b.problems };
  return { ok: true, l: commit(b.l), counts: b.counts };
}

const copy = (x) => JSON.parse(JSON.stringify(x));
/** Lays an agent's items over what is on disk now, by id. What a person decided or changed by hand stays theirs. */
export function merge(cur, incoming, list) {
  const next = copy(cur), kept = [], key = list === "specs" ? "feature" : "id", gone = new Map((cur.gone || []).map((x) => [x.id, x]));
  /** Where a feature went when the person merged it into another. */
  const now = (id) => { for (let i = 0; i < 9 && gone.has(id) && gone.get(id).into; i++) id = gone.get(id).into; return id; };
  for (let g of (incoming && incoming[list]) || []) {
    if (!g || typeof g !== "object") continue;
    g = copy(g);
    if (list === "feedback" && g.feature && gone.has(g.feature)) { const to = now(g.feature); g.feature = next.features.some((f) => f.id === to) ? to : null; }
    if (list === "features" && gone.has(g.id) && !next.features.some((f) => f.id === g.id)) { kept.push(`${g.id}: the person ${gone.get(g.id).into ? "merged it into " + now(g.id) : "removed it"}, so it was not added again`); continue; }
    if (list === "feedback" && !next.feedback.some((x) => x.id === g.id)) {
      const twin = next.feedback.find((x) => x.account === g.account && words(x.quote).toLowerCase() === words(g.quote).toLowerCase());
      if (twin) { kept.push(`${g.id}: the same words from the same customer are already here as ${twin.id}, so it was not added twice`); continue; }
    }
    const e = next[list].find((x) => x[key] === g[key]);
    if (!e) {
      const n = g; delete n.hand; delete n.handBy;
      if (list === "feedback") { n.status = "new"; for (const k of ["decidedBy", "decidedOn", "note", "toldOn", "toldBy"]) delete n[k]; }
      if (list === "releases") for (const i of Array.isArray(n.items) ? n.items.filter(Boolean) : []) { delete i.hand; delete i.handBy; }
      if (list === "specs" || list === "releases") { delete n.askedOn; delete n.issues; delete n.filedOn; delete n.sentOn; }
      next[list].push(n); continue;
    }
    if (list === "feedback") {
      // A saved mail later found through the connected service: only where it came from changes; the person's sorting stays.
      if (e.status !== "new") { if (g.via === "connection" && e.via !== "connection") e.via = "connection";
        // The file it came from is gone or changed: another copy of the same words takes its place, the sorting stays.
        if (g.file && g.file !== e.file && words(g.quote) === words(e.quote) && (fileProblem(e.file) || quoteProblem(e.file, e.quote)) && !fileProblem(g.file) && !quoteProblem(g.file, e.quote)) { e.file = g.file; kept.push(`${e.id}: now read from ${g.file}`); continue; }
        kept.push(`${e.id}: ${e.decidedBy || "the person"} already sorted it, left as it is`); continue; }
      Object.assign(e, g, { status: "new" }); if (!g.newFeature) delete e.newFeature; if (g.bug !== true) delete e.bug;
    } else if (list === "features") {
      const mine = e.hand || {};
      if (mine.grid && ((g.value != null && g.value !== e.value) || (g.effort != null && g.effort !== e.effort))) kept.push(`${e.id}: kept where ${e.handBy || "the person"} put it on the grid`);
      if (mine.column && g.column !== undefined && g.column !== e.column) kept.push(`${e.id}: kept the roadmap column ${e.handBy || "the person"} chose`);
      if (mine.stage && g.stage !== undefined && g.stage !== e.stage) kept.push(`${e.id}: kept the stage ${e.handBy || "the person"} chose`);
      if (mine.name && ((g.title != null && g.title !== e.title) || (g.short != null && g.short !== e.short))) kept.push(`${e.id}: kept the name ${e.handBy || "the person"} gave it`);
      if (mine.theme && g.theme !== undefined && g.theme !== e.theme) kept.push(`${e.id}: kept the theme ${e.handBy || "the person"} chose`);
      if (Array.isArray(g.issues)) delete e.moreIssues;
      Object.assign(e, g, mine.name ? { title: e.title, short: e.short } : {}, mine.theme ? { theme: e.theme } : {}, { target: e.target }, mine.stage ? { stage: e.stage, shippedOn: e.shippedOn } : {}, { id: e.id, hand: e.hand, handBy: e.handBy }, mine.grid ? { value: e.value, effort: e.effort } : {}, mine.column ? { column: e.column } : {});
      if (!e.hand) { delete e.hand; delete e.handBy; }
    } else if (list === "specs") {
      const mine = e.hand || {};
      for (const f of SPEC_FIELDS) if (mine[f] && g[f] != null && JSON.stringify(g[f]) !== JSON.stringify(e[f])) kept.push(`${e.feature}: kept the ${f === "outScope" ? "out of scope" : f === "done" ? "done when" : f} ${e.handBy || "the person"} wrote`);
      const o = Object.assign({}, e, g, { feature: e.feature, hand: e.hand, handBy: e.handBy, askedOn: e.askedOn, issues: e.issues, filedOn: e.filedOn });
      for (const f of SPEC_FIELDS) if (mine[f]) o[f] = e[f];
      for (const k of ["hand", "handBy", "askedOn", "issues", "filedOn"]) if (o[k] === undefined) delete o[k];
      next.specs[next.specs.indexOf(e)] = o;
    } else if (list === "releases") {
      if (e.sentOn) { kept.push(`${e.id}: already sent, left as it is`); continue; }
      const items = (Array.isArray(g.items) ? g.items : []).map((it) => { const old = (e.items || []).find((x) => x.id === it.id); if (old && old.hand) { if (it.line !== old.line) kept.push(`${e.id} ${it.id}: kept the line ${old.handBy || "the person"} wrote`); return Object.assign({}, it, { line: old.line, hand: true, handBy: old.handBy }); } return Object.assign({}, it, { hand: undefined, handBy: undefined }); });
      // An item the person changed stays even when the new draft leaves it out.
      for (const old of e.items || []) if (old.hand && !items.some((x) => x.id === old.id)) { items.push(old); kept.push(`${e.id} ${old.id}: kept the line ${old.handBy || "the person"} wrote`); }
      Object.assign(e, g, { id: e.id, items }); delete e.askedOn; delete e.sentOn;
    } else if (list === "themes" && e.hand) { if (g.title !== e.title) kept.push(`${e.id}: kept the name the person gave this theme`); }
    else Object.assign(e, g);
  }
  return { next, kept };
}

/* ── Putting the desk right: what a person does on the page, and an agent only when the person asks for it ── */
/** A quote on a 1-pager follows its request: when the request goes elsewhere, the quote leaves that 1-pager. Returns how many left. */
export function loosen(l) {
  let n = 0; for (const s of l.specs) { const was = (s.quotes || []).length; s.quotes = (s.quotes || []).filter((q) => { const f = q && l.feedback.find((x) => x.id === q.feedback); return f && f.status !== "ignored" && f.feature === s.feature; }); n += was - s.quotes.length; } return n;
}
const bury = (l, x, into) => { l.gone = (l.gone || []).filter((g) => g.id !== x.id).concat(Object.assign({ id: x.id, title: x.title }, into ? { into } : {})); };
/** Two names for one thing: the requests, issues and release lines of the first go to the second, which keeps its own words. */
export function mergeFeature(l, from, into) {
  const a = l.features.find((x) => x.id === from), b = l.features.find((x) => x.id === into); if (!a || !b || a === b) return false;
  for (const f of l.feedback) if (f.feature === from) f.feature = into;
  const have = new Set((b.issues || []).map((i) => i.id)), more = (a.issues || []).filter((i) => !have.has(i.id)); if (more.length) b.issues = (b.issues || []).concat(more);
  if (a.moreIssues) b.moreIssues = (b.moreIssues || 0) + a.moreIssues;
  const sa = l.specs.find((x) => x.feature === from), sb = l.specs.find((x) => x.feature === into);
  if (sa && !sb) sa.feature = into; else if (sa) { sb.quotes = (sb.quotes || []).concat((sa.quotes || []).filter((q) => !(sb.quotes || []).some((x) => x.feedback === q.feedback))); l.specs.splice(l.specs.indexOf(sa), 1); }
  for (const r of l.releases) for (const i of r.items || []) if (i.feature === from) i.feature = into;
  l.features.splice(l.features.indexOf(a), 1); bury(l, a, into); return true;
}
/** Removes a feature. Its requests go back to the inbox: what a customer asked is never dropped with it. Returns how many did. */
export function removeFeature(l, id) {
  const a = l.features.find((x) => x.id === id); if (!a) return -1; let n = 0;
  for (const f of l.feedback) if (f.feature === id) { f.feature = null; if (f.status === "linked") { f.status = "new"; n++; for (const k of ["decidedBy", "decidedOn", "note", "toldOn", "toldBy"]) delete f[k]; } }
  l.specs = l.specs.filter((x) => x.feature !== id); for (const r of l.releases) for (const i of r.items || []) if (i.feature === id) delete i.feature;
  l.features.splice(l.features.indexOf(a), 1); bury(l, a); return n;
}
export function mergeTheme(l, from, into) { const a = l.themes.find((x) => x.id === from); if (!a || from === into || !l.themes.some((x) => x.id === into)) return false; for (const f of l.features) if (f.theme === from) f.theme = into; l.themes.splice(l.themes.indexOf(a), 1); return true; }
export function mergeAccount(l, from, into) { const a = l.accounts.find((x) => x.id === from), b = l.accounts.find((x) => x.id === into); if (!a || !b || a === b) return false; if (!b.plan && a.plan) b.plan = a.plan; for (const f of l.feedback) if (f.account === from) f.account = into; for (const r of l.releases) for (const i of r.items || []) i.askedBy = [...new Set((i.askedBy || []).map((x) => (x === from ? into : x)))]; l.accounts.splice(l.accounts.indexOf(a), 1); return true; }
export const note = (l, who, what, feature) => { l.log = (l.log || []).concat(Object.assign({ at: new Date().toISOString(), who, what }, feature ? { feature } : {})).slice(-MOST_LOG); };
/** "Acme Inc." and "ACME" are most likely one customer. */
const company = (n) => String(n || "").toLowerCase().replace(/\[demo\]/g, "").normalize("NFKD").replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\b(inc|incorporated|llc|ltd|limited|gmbh|corp|corporation|co|company|plc|ag|bv|sa|srl|pty|the)\b/g, " ").replace(/\s+/g, " ").trim();
/** What an agent may not write: a dash as a break in its own words, a promise of money, one customer under two names. */
function agentProblems(list, g, cur) {
  const p = [], name = `${{ features: "Feature", themes: "Theme", specs: "Spec", releases: "Release", accounts: "Account" }[list]} ${g[list === "specs" ? "feature" : "id"] || "(no id)"}`, dash = (v, what) => { if (DASH.test(String(v || ""))) p.push(`${name}: ${what} uses a dash as a break. Write two sentences instead`); };
  if (list === "features") for (const k of ["title", "short", "topic"]) dash(g[k], "the " + k);
  if (list === "themes") dash(g.title, "the title");
  if (list === "specs") { for (const k of ["problem", "scope", "outScope"]) dash(g[k], k === "outScope" ? "what is out of scope" : "the " + k); for (const d of [].concat(g.done || [])) dash(d, "a done line"); }
  if (list === "releases") for (const i of Array.isArray(g.items) ? g.items : []) { dash(i && i.line, `the line of ${i && i.id}`); if (MONEY.test((i && i.line) || "")) p.push(`${name} ${i.id}: release notes promise no money. Take out the refund, credit or discount`); }
  if (list === "accounts" && !g.distinct) { const same = company(g.name) && cur.accounts.find((a) => a.id !== g.id && company(a.name) === company(g.name)); if (same) p.push(`${name}: looks like ${same.name}, which is here as ${same.id}. Use that id, or add "distinct": true when it really is another company`); }
  return p;
}

// ── The agents' commands. Every one prints JSON. ─────────────────────────────────────────────────────────────
const readArg = (v) => (v && v.startsWith("@") ? fs.readFileSync(path.resolve(v.slice(1)), "utf8") : v);
const out = (o) => console.log(JSON.stringify(o, null, 1));
const fail = (msg, more) => { out(Object.assign({ ok: false, error: msg }, more || {})); process.exitCode = 1; };
function json(arg, key) {
  let v; try { v = JSON.parse(readArg(arg || "")); } catch { return null; }
  if (key && !Array.isArray(v && v[key])) return null;
  return v;
}
/** The example desk: demo files carry [DEMO] in the business name. */
export const isExample = (l) => /\[DEMO\]/.test((l && l.business) || "");
const HELP = 'Commands: show [--all], own ["Business name"], business "Name", accounts @accounts.json, themes @themes.json, features @features.json, feedback @feedback.json, spec @spec.json, spec filed <feature> --issues "FN-1, FN-2", release @release.json, release sent <id>. When the person asks for it: feature rename <id> "New name" [--short "Petal"] [--theme id], feature merge <id> --into <id>, feature remove <id>, theme rename <id> "New name", theme merge <id> --into <id>, account merge <id> --into <id>, request move <id> --to <feature>, request reopen <id>';

export const cli = (argv) => { try { return argv[0] === "show" ? run(argv) : locked(() => run(argv)); } catch (e) { fail("Nothing was saved. " + ((e && e.message) || e)); } };
function run(argv) {
  const [cmd, ...rest] = argv;
  let cur; try { cur = current(); } catch (e) { if (e instanceof Damaged) return fail(e.message + " Run show again in a minute; if it stays, tell the person."); throw e; }
  const opt = (name) => { const i = rest.indexOf("--" + name); return i >= 0 ? readArg(rest[i + 1]) : null; };
  const done = (l, extra) => { const r = save(l); if (!r.ok) return fail("Nothing was saved.", { problems: r.problems }); out(Object.assign({ ok: true, saved: true, counts: r.counts }, extra || {})); };
  if (cmd === "show") {
    const all = rest.includes("--all"), c = counts(cur);
    return out({ ok: true, today: today(), example: isExample(cur), business: cur.business, counts: c, accounts: cur.accounts, themes: cur.themes, limit: cur.limit == null ? 3 : cur.limit, read: cur.read || {}, gone: cur.gone || [],
      features: cur.features.map((f) => Object.assign({}, f, { customers: c.customers[f.id] || 0 })),
      feedback: all ? cur.feedback : cur.feedback.filter((f) => f.status === "new"), specs: cur.specs, releases: cur.releases.slice(0, all ? 99 : 2),
      note: (isExample(cur) ? "This desk is the made-up example. Run own first: it drops every example item, then add only what you found. " : "") + "A sorted request (status linked or ignored), a feature with hand (grid, column, stage, name, theme), a spec field under hand and a release item with hand were decided by a person. The helper keeps them; leave them. show --all lists every request." });
  }
  // The first real run: every example item goes, so the page never mixes the example with the person's own.
  if (cmd === "own") {
    if (!isExample(cur)) return out({ ok: true, saved: false, note: "The desk is already the person's own. Nothing was dropped." });
    const next = EMPTY(); next.business = rest.join(" ").replace(/\[DEMO\]/g, "").trim(); if (cur.read) next.read = cur.read; if (cur.limit != null) next.limit = 3;
    return done(next, { note: "Every example item is gone. Add only what you found in connected services or the files the person dropped in." });
  }
  if (cmd === "business") { if (!rest[0]) return fail('Give the name: business "Name"'); return done(Object.assign(copy(cur), { business: rest.join(" ") })); }
  if (cmd === "accounts" || cmd === "themes" || cmd === "features" || cmd === "feedback") {
    const v = json(rest[0], cmd); if (!v) return fail(`Give them as JSON: ${cmd} @${cmd}.json, shaped { "${cmd}": [...] }`);
    // Item by item, so one that is refused does not hold back the rest.
    let next = cur; const kept = [], refused = []; let saved = 0;
    const whole = merge(cur, v, cmd), clean = !v[cmd].some((g) => !g || typeof g !== "object" || agentProblems(cmd, g, cur).length) && !(cmd === "accounts" && v[cmd].length > 1) && !build(whole.next, cur).problems.length;
    if (clean) { next = whole.next; kept.push(...whole.kept); saved = v[cmd].length; }
    else for (const g of v[cmd]) {
      if (!g || typeof g !== "object") { refused.push("One item is not an object"); continue; }
      const own = agentProblems(cmd, g, next), m = own.length ? null : merge(next, { [cmd]: [g] }, cmd), bad = own.length ? own : build(m.next, cur).problems;
      if (bad.length) refused.push(...bad); else { next = m.next; kept.push(...m.kept); saved++; }
    }
    if (refused.length && !saved) return fail("Nothing was saved.", { problems: refused });
    loosen(next);
    return done(next, Object.assign({ kept }, refused.length ? { refused, note: `${saved} saved. Fix the refused ones and send only those again.` } : {}));
  }
  // Putting the desk right. Only when the person asks for it in the chat.
  if (cmd === "feature" || cmd === "theme" || cmd === "account" || cmd === "request") {
    const [what, id] = rest, next = copy(cur), into = opt("into"), list = { feature: "features", theme: "themes", account: "accounts", request: "feedback" }[cmd], x = next[list].find((y) => y.id === id), only = "Do this only when the person asked for it.";
    if (!x) return fail(`No ${cmd} ${id || "(give its id)"}. Run show --all to see the ids.`);
    if (what === "merge" && cmd !== "request") {
      if (!({ feature: mergeFeature, theme: mergeTheme, account: mergeAccount })[cmd](next, id, into)) return fail(`Give another ${cmd} to merge it into: ${cmd} merge ${id} --into <id>`);
      note(next, "Your agent", `Merged ${x.title || x.name} into ${next[list].find((y) => y.id === into).title || next[list].find((y) => y.id === into).name}`, cmd === "feature" ? into : ""); loosen(next); return done(next, { note: only });
    }
    if (what === "remove" && cmd === "feature") { const n = removeFeature(next, id); note(next, "Your agent", `Removed ${x.title}`); return done(next, { note: `${n} request${n === 1 ? "" : "s"} went back to the inbox. ${only}` }); }
    if (what === "rename" && (cmd === "feature" || cmd === "theme")) {
      if (!rest[2] || rest[2].startsWith("--")) return fail(`Give the new name: ${cmd} rename ${id} "New name"`);
      x.title = rest[2]; if (cmd === "theme") x.hand = true; else { const sh = opt("short"), th = opt("theme"); if (sh) x.short = sh; if (th) x.theme = th; x.hand = Object.assign({}, x.hand, { name: true }, th ? { theme: true } : {}); x.handBy = "the person, in the chat"; }
      return done(next, { note: only });
    }
    if (cmd === "request" && (what === "move" || what === "reopen")) {
      if (what === "move") { const to = opt("to"); if (!next.features.some((f) => f.id === to)) return fail(`Name the feature: request move ${id} --to <feature>`); Object.assign(x, { status: "linked", feature: to, decidedBy: "the person, in the chat", decidedOn: today() }); delete x.newFeature; delete x.bug; }
      else { x.status = "new"; for (const k of ["decidedBy", "decidedOn", "note", "toldOn", "toldBy"]) delete x[k]; }
      const n = loosen(next); return done(next, { note: `${n ? "Its quote left the old 1-pager. " : ""}${only}` });
    }
    return fail(HELP);
  }
  if (cmd === "spec") {
    if (rest[0] === "filed") {
      const next = copy(cur), s = next.specs.find((x) => x.feature === rest[1]);
      if (!s) return fail("No spec for " + rest[1] + ". Run show to see the features with a spec.");
      const issues = String(opt("issues") || "").split(",").map((x) => x.trim()).filter(Boolean);
      if (!issues.length) return fail('Name the issues you created: spec filed <feature> --issues "FN-1, FN-2"');
      Object.assign(s, { issues, filedOn: today() });
      return done(next, { note: "Marked filed. Only mark it after the person said yes and the issues were created." });
    }
    const v = json(rest[0]); if (!v || typeof v !== "object" || !v.feature) return fail('Give the spec as JSON: spec @spec.json, shaped { "feature", "problem", "scope", "outScope", "done": [...], "quotes": [{ "feedback", "text" }] }');
    const own = agentProblems("specs", v, cur); if (own.length) return fail("Nothing was saved.", { problems: own });
    const m = merge(cur, { specs: [v] }, "specs");
    const of = m.next.features.find((x) => x.id === v.feature);
    if (of && (!of.stage || of.stage === "idea") && !(of.hand && of.hand.stage)) of.stage = "pager";
    return done(m.next, { kept: m.kept, note: "It is a draft on the feature's 1-pager. Issues are created only after the person presses Create the issues and says yes in the chat." });
  }
  if (cmd === "release") {
    if (rest[0] === "sent") {
      const next = copy(cur), r = next.releases.find((x) => x.id === rest[1]);
      if (!r) return fail("No release notes " + rest[1] + ". Run show to see the ids.");
      if (r.sentOn) return fail(r.id + " is already marked sent.");
      r.sentOn = today();
      return done(next, { note: "Marked sent. The page has a Mark as sent button too; mark it here only when the person says the notes went out." });
    }
    const v = json(rest[0]); const r = v && (v.release || v); if (!r || typeof r !== "object" || !r.id) return fail('Give the notes as JSON: release @release.json, shaped { "release": { "id", "from", "to", "items": [{ "id", "issue", "kind", "line", "askedBy": [...] }] } }');
    const own = agentProblems("releases", r, cur); if (own.length) return fail("Nothing was saved.", { problems: own });
    const m = merge(cur, { releases: [r] }, "releases");
    return done(m.next, { kept: m.kept, note: "It is a draft on the Shipped page. The person sends it for approval; nothing goes out before they say yes." });
  }
  fail(HELP);
}
