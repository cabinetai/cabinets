// The fund helper. One file holds the whole desk (fund/data/latest.json): the partner meetings and board meetings
// from the calendar, the deal pipeline, the new intros from mail, the diligence checklists, the IC memo, the
// portfolio companies with their monthly numbers and funding, the board briefs, the fund metrics, the LPs, the LP letter
// with its dates and news, and the prospective LPs for the next fund. Both doors write it through here: the page's server (main.mjs) for what a person does by hand, and the
// agents' CLI (fund.mjs). The rules it enforces:
// - every quote (a deck line, a founder's number, the fund admin's TVPI) is word for word in its source file, or
//   nothing is saved;
// - a number shown beside a quote is in that quote; fund metrics are never worked out, only quoted;
// - what a person changed by hand (a deal's stage, a reply's words, a decision, a funding status, an ask marked done, a letter paragraph) stays
//   theirs, whatever an agent writes later, even from data it read before the change;
// - nothing here sends anything. A reply, a letter or an ask goes out only after the person says yes in the chat.
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const abs = (v) => (v && path.isAbsolute(v) ? v : null);
export const appDir = abs(process.env.CABINET_APP_DIR) || path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const root = abs(process.env.CABINET_WORKSPACE_DIR) || path.dirname(appDir);
const FILE = path.join(appDir, "data", "latest.json");

const ID = /^[a-z0-9][a-z0-9-]{1,59}$/;
const DASH = /[–—]|\s-\s/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const SOURCE = /\.(md|txt|eml|vtt|ics|csv|json)$/i;
// A deck or a data room document can be any file a founder sends. Its words are quoted from the text kept beside it
// (<file>.txt, written by keep), so a PDF deck is quoted the same way as a mail.
const DOCUMENT = /\.(md|txt|eml|vtt|ics|csv|json|pdf|docx|doc|pptx|ppt|key|xlsx|xls|numbers|pages|rtf)$/i;
export const STAGES = ["new", "first-call", "partner", "diligence", "ic", "term-sheet", "invested", "passed"];
export const STAGE_NAMES = { new: "New", "first-call": "First call", partner: "Partner meeting", diligence: "Diligence", ic: "IC", "term-sheet": "Term sheet", invested: "Invested", passed: "Passed" };
export const AREAS = ["financial", "legal", "team", "market"];
export const ROUNDS = ["Pre-seed", "Seed", "Series A", "Series B", "Series C", "Later", "Bridge", "Extension", "SAFE"];
/** A deal that is over: passed on, or invested in. It leaves the open deals. */
export const closed = (d) => d.stage === "passed" || d.stage === "invested";
export const METRICS = ["tvpi", "dpi", "irr"];
/** What the partners can decide about a deal at the partner meeting, and the stage each one leads to. offer is for a deal at IC. */
export const DECISIONS = { offer: "term-sheet", go: "diligence", again: "partner", pass: "passed" };
/** How a company stands for money: the founder's own words, or what a partner set on the page. Never worked out. */
export const FUNDING = { funded: "Well funded", looking: "Looking for funding", bridge: "Need bridge", out: "Out of cash" };
export const LP_TYPES = ["Endowment", "Family office", "Fund of funds", "Foundation", "Individual", "Pension", "Company", "Other"];
const IMAGE = /\.(png|jpe?g|webp|svg)$/i;
const SIGNS = { USD: "$", EUR: "€", GBP: "£", ILS: "₪", JPY: "¥", INR: "₹" };
const SCALES = { thousands: /000s?\b|\bthousands?\b|\bk\b|['’]000/i, millions: /\bmillions?\b|\bmm?\b|\bmn\b/i };
const TOUCH_DAYS = 70;
const SECTIONS = ["what", "why-now", "believe", "risks"], EXTRA = "deal", ORDER = ["what", EXTRA, "why-now", "believe", "risks"];
// Where a record came from: the connection it was read from, "file" for a file saved in this cabinet (mail/, calendar/,
// data-room/), or "hand" for what a person added on the page. The page names exactly that, never a service it did not use.
export const VIAS = ["gmail", "outlook", "google-calendar", "outlook-calendar", "google-drive", "dropbox", "onedrive", "file", "hand"];
// Zoom and Airtable are no longer connections here. Records saved with them before stay valid; the page names them
// as call transcripts and an Airtable export.
const OLD_VIAS = ["zoom", "airtable"];
/** The ids of the other apps the person added on the page ("Add a connection"): the only other places a record can come from. */
const added = () => { try { const v = JSON.parse(fs.readFileSync(path.join(appDir, ".data", "shared.json"), "utf8")).addedApps; return Array.isArray(v) ? v : []; } catch { return []; } };

const DAY = /^\d{4}-\d\d-\d\d$/;
export const isDay = (d) => DAY.test(d || "") && new Date(d + "T12:00:00Z").toISOString().slice(0, 10) === d;
export const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
// Word for word means the same words in the same order. Line breaks, extra spaces and curly quotes do not count.
export const words = (v) => String(v || "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
const EMPTY = () => ({ business: "", updated: null, meetings: [], deals: [], intros: [], checks: [], memo: null, companies: [], boards: [], metrics: null, letter: null, prospects: [], lps: [], news: [], letterPlan: null });
const LISTS = ["meetings", "deals", "intros", "checks", "companies", "boards", "prospects", "lps", "news"], ONES = ["memo", "metrics", "letter", "letterPlan"];

const no = (status, message) => Object.assign(new Error(message), { status });

/* ── One save at a time ──
   The page's server and the agents write the same file. A save reads the desk, changes it and writes it back, and holds
   the lock for all three, so neither writes over what the other just saved. The lock holds its owner's mark: only the
   owner removes it, and commit() checks the mark right before it writes. */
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
export function locked(work) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  for (const until = Date.now() + 15000; !claim(LOCK);) {
    if (left(LOCK) && claim(TAKEOVER)) { try { if (left(LOCK)) fs.rmSync(LOCK, { force: true }); } finally { fs.rmSync(TAKEOVER, { force: true }); } continue; }
    if (left(TAKEOVER)) fs.rmSync(TAKEOVER, { force: true });
    if (Date.now() > until) throw no(409, BUSY);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  }
  try { return work(); } finally { if (mine()) fs.rmSync(LOCK, { force: true }); }
}

/** Whether the desk file is there at all: a first save on the page's example writes it only when it is not. */
export const hasDesk = () => fs.existsSync(FILE);

export function current() {
  let raw; try { raw = fs.readFileSync(FILE, "utf8"); } catch (e) { if (e.code === "ENOENT") return EMPTY(); throw e; }
  // A damaged file is never taken for an empty desk: the next save would write over everything in it.
  let l; try { l = JSON.parse(raw); } catch { l = null; }
  if (!l || typeof l !== "object" || !Array.isArray(l.deals)) throw no(409, "The desk file fund/data/latest.json cannot be read. Nothing was changed. Put back an earlier version of it.");
  // A field that is not there yet is empty. One that is there in another shape is damaged, and is never replaced by an empty one.
  const bad = LISTS.filter((k) => l[k] != null && !Array.isArray(l[k])).concat(ONES.filter((k) => l[k] != null && (typeof l[k] !== "object" || Array.isArray(l[k]))));
  if (bad.length) throw no(409, `The desk file fund/data/latest.json is damaged at ${bad.join(", ")}. Nothing was changed. Put back an earlier version of it.`);
  for (const k of LISTS) if (!l[k]) l[k] = [];
  for (const k of ONES) if (!l[k]) l[k] = null;
  return l;
}

/** A path as the cabinet sees it: inside the cabinet, a text file, and really there. */
export function fileProblem(p, any) {
  const clean = path.posix.normalize(String(p || "").replace(/\\/g, "/"));
  if (!p || clean !== p || clean.startsWith("../") || clean.startsWith("/") || clean.split("/").some((s) => s.startsWith("."))) return "is not a path inside this cabinet. Copy a file from a connected drive in first: node fund/fund.mjs keep <company-id> \"<path>\"";
  if (!(any ? DOCUMENT : SOURCE).test(clean)) return any ? "is not a document (pdf, Word, PowerPoint, Excel, Keynote or a text file)" : "is not a text file (md, txt, eml, vtt, ics, csv or json)";
  if (!fs.existsSync(path.join(root, clean))) return "is not there";
  return null;
}
/** Why a logo is not a picture inside this cabinet, or null when it is. */
export function imageProblem(p) {
  const clean = path.posix.normalize(String(p || "").replace(/\\/g, "/"));
  if (!p || clean !== p || clean.startsWith("../") || clean.startsWith("/") || clean.split("/").some((s) => s.startsWith("."))) return "is not a path inside this cabinet";
  if (!IMAGE.test(clean)) return "is not a png, jpg, webp or svg";
  return fs.existsSync(path.join(root, clean)) ? null : "is not there";
}
const textCache = new Map();
function textOf(file) {
  if (!textCache.has(file)) { try { textCache.set(file, fs.readFileSync(path.join(root, file), "utf8")); } catch { textCache.set(file, null); } }
  return textCache.get(file);
}
/** Why a quote is not word for word in its file, or null when it is. */
export function quoteProblem(file, quote) {
  // A PDF or Word file is quoted from the text keep wrote beside it.
  if (file && !SOURCE.test(file) && DOCUMENT.test(file) && !fileProblem(file, true)) {
    if (fileProblem(file + ".txt")) return `${file} has no text beside it yet. Run node fund/fund.mjs keep with --text first`;
    file = file + ".txt";
  }
  const bad = fileProblem(file); if (bad) return `the file ${file || "(none)"} ${bad}`;
  const q = words(quote);
  // A number on its own line ("MRR: €61,000") is a whole quote in two words; anything else needs three.
  if (q.split(" ").length < (/\d/.test(q) ? 2 : 3)) return "a quote is at least three words from its file (two when one is a number)";
  const t = textOf(file);
  if (t == null) return `${file} cannot be read`;
  if (!words(t).includes(q)) return `the quote "${q.slice(0, 80)}" is not word for word in ${file}. Copy it from the file exactly`;
  return null;
}
const NUMBERS = /[$€£]?\d[\d.,]*\d?\s?(?:%|(?:k|m|bn|thousand|million|billion)\b)?/gi;
const rx = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whether a value stands in a text as a whole: "$700" is not in "$700K", and "1.4" is not in "11.4" or "1.45". */
const numberIn = (value, quote) => {
  const v = words(value).replace(/^about /i, ""); if (!v) return false;
  const unit = /\d$/.test(v) ? "(?!\\s*(?:%|(?:k|m|mm|bn?|x|thousand|million|billion)\\b))" : "";
  return new RegExp("(?<![\\p{L}\\d]|\\d\\.|\\d,(?=\\d{3}(?!\\d)))" + rx(v) + "(?![\\p{L}\\d]|\\.\\d|,\\d{3}(?!\\d))" + unit, "iu").test(words(quote));
};
const COUNT = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen".split(" ");
/** Whether a quote says this many months, in figures or in words: 5 is not in "5.5 months". */
const saysMonths = (n, quote) => new RegExp("(?<![\\d.,])" + rx(String(n)) + "(?![\\d]|[.,]\\d)").test(quote) || (!!COUNT[n] && new RegExp("\\b" + COUNT[n] + "\\b(?! and a half)", "i").test(quote));
/** Where each saved record came from. A record keeps its source after the person takes that app off the page. */
const cameFrom = () => {
  const m = new Map(); let l; try { l = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { return m; }
  for (const [k, n] of [["meetings", "Meeting"], ["deals", "Deal"], ["intros", "Intro"], ["checks", "Diligence item"], ["prospects", "Prospect"], ["lps", "LP"], ["news", "News"]]) for (const x of Array.isArray(l && l[k]) ? l[k] : []) if (x && x.via) m.set(`${n} ${x.id}`, x.via);
  for (const x of Array.isArray(l && l.companies) ? l.companies : []) if (x && x.update && x.update.via) m.set(`Company ${x.id} update`, x.update.via);
  if (l && l.metrics && l.metrics.via) m.set("The fund metrics", l.metrics.via);
  return m;
};

// Checks a whole desk and counts it. Writes nothing. The page's made-up example has no files behind its quotes, so on
// the example (loose) quotes and files are not looked up; the agents' CLI never saves loose.
export function build(given, loose) {
  textCache.clear();
  const g = given || {}, problems = [], l = EMPTY(), was = cameFrom();
  l.business = line(g.business, 80); l.updated = g.updated || null;
  if (loose && g.sample) l.sample = true;
  const seen = (kind) => { const ids = new Set(); return (x) => { const name = `${kind} ${x && x.id ? x.id : "(no id)"}`; if (!x || !ID.test(x.id || "")) { problems.push(`${name}: the id is lower case letters, numbers and hyphens`); return null; } if (ids.has(x.id)) { problems.push(`${name}: the id is used twice`); return null; } ids.add(x.id); return name; }; };
  // A mail's subject or a file's name is someone else's words: it keeps its dashes. Only our own words lose them.
  const need = (name, v, what, max, theirs) => { const t = line(v, 1200); if (!t) problems.push(`${name}: ${what} is missing`); else if (t.length > max) problems.push(`${name}: ${what} is at most ${max} characters`); else if (!theirs && DASH.test(t)) problems.push(`${name}: ${what} uses a dash as a break. Write two sentences instead`); return t.slice(0, max); };
  const day = (name, v, what) => (isDay(v) ? v : (problems.push(`${name}: ${what} is YYYY-MM-DD`), v));
  const quote = (name, q, what) => {
    if (!q || typeof q !== "object") { problems.push(`${name}: ${what} needs { text, file }`); return null; }
    const o = { text: need(name, q.text, what, 400, true), file: q.file };
    if (q.at) o.at = line(q.at, 40);
    if (o.text && !loose) { const bad = quoteProblem(q.file, o.text); if (bad) problems.push(`${name}: ${bad}`); }
    return o;
  };
  const stamp = (v) => String(v).slice(0, 30);
  const via = (name, o, v) => { if (v == null || v === "") return; if (VIAS.includes(v) || OLD_VIAS.includes(v) || added().includes(v) || was.get(name) === v) o.via = v; else problems.push(`${name}: via is one of ${VIAS.concat(added()).join(", ")}`); };

  // A company's own logo: a picture kept in this cabinet with the logo command. The page draws the initials without one.
  const logo = (name, o, v) => { if (!v) return; const why = !IMAGE.test(v) ? "is not a png, jpg, webp or svg" : loose ? "" : imageProblem(v); if (why) problems.push(`${name}: the logo ${v} ${why}`); else o.logo = v; };
  // What a bare number in a spreadsheet is in, from the sheet's own heading ("In $000s", "board pack (USD)"): never guessed.
  const unit = (name, o, v, file) => {
    if (!v) return;
    const q = quote(name + " unit", { text: v.quote, file: v.file || file }, "the words that name the currency"), t = (q && q.text) || "", u = {};
    if (v.currency) { const c = String(v.currency).toUpperCase(), sign = SIGNS[c]; if (!/^[A-Z]{3}$/.test(c)) problems.push(`${name}: the currency is a code, such as USD`); else if (!new RegExp("\\b" + c + "\\b", "i").test(t) && !(sign && t.includes(sign))) problems.push(`${name}: its unit quote does not name ${c}`); else u.currency = c; }
    if (v.scale) { if (!SCALES[v.scale]) problems.push(`${name}: the scale is thousands or millions`); else if (!SCALES[v.scale].test(t)) problems.push(`${name}: its unit quote does not say ${v.scale}`); else u.scale = v.scale; }
    if (!u.currency && !u.scale) { if (!v.currency && !v.scale) problems.push(`${name}: the unit gives a currency, a scale or both`); return; }
    o.unit = Object.assign(u, { quote: t }, v.file && v.file !== file ? { file: v.file } : {});
  };
  const dated = (name, list, what, max, n) => { const got = []; for (const c of list || []) got.push({ day: day(name, c && c.day, what + " day"), text: need(name, c && c.text, what, max) }); return got.sort((a, b) => String(b.day).localeCompare(String(a.day))).slice(0, n); };

  const meet = seen("Meeting");
  for (const x of g.meetings || []) {
    const name = meet(x); if (!name) continue;
    const o = { id: x.id, kind: x.kind === "board" ? "board" : x.kind === "partner" ? "partner" : (problems.push(`${name}: kind is partner or board`), x.kind), day: day(name, x.day, "the day"), title: need(name, x.title, "the title", 80) };
    if (x.time) { if (TIME.test(x.time)) o.time = x.time; else problems.push(`${name}: the time is HH:MM`); }
    if (x.company) o.company = x.company;
    if (x.where) o.where = line(x.where, 80);
    o.from = line(x.from || "Your calendar", 60);
    via(name, o, x.via);
    l.meetings.push(o);
  }
  const deal = seen("Deal");
  for (const x of g.deals || []) {
    const name = deal(x); if (!name) continue;
    const o = { id: x.id, company: need(name, x.company, "the company", 60), ...(x.what ? { what: need(name, x.what, "what they do", 90) } : {}),
      ...(x.round ? { round: ROUNDS.includes(x.round) ? x.round : (problems.push(`${name}: the round is one of ${ROUNDS.join(", ")}. Leave it out when nothing says it`), x.round) } : {}),
      stage: STAGES.includes(x.stage) ? x.stage : (problems.push(`${name}: the stage is one of ${STAGES.join(", ")}`), x.stage),
      introBy: need(name, x.introBy, "who made the intro (or \"Came in directly\")", 80), broughtBy: need(name, x.broughtBy, "who on the team brought it in", 60),
      added: day(name, x.added, "added") };
    if (x.decide) o.decide = need(name, x.decide, "what the partners decide", 80);
    if (o.stage === "partner" && !o.decide) problems.push(`${name}: a deal for the partner meeting says what the partners decide`);
    if (x.moved) o.moved = day(name, x.moved, "moved");
    if (x.raising) o.raising = need(name, x.raising, "the raise", 40);
    // The valuation or the cap, as the founders or the term sheet write it: every number in it is in its quote.
    if (x.terms) { const q = quote(name + " terms", { text: x.terms.quote, file: x.terms.file }, "the line that gives the terms"), text = need(name + " terms", x.terms.text, "the terms", 60); if (q && q.text) for (const v of text.match(NUMBERS) || []) if (!numberIn(v, q.text)) problems.push(`${name} terms: ${v} is not in its quote`); if (q) o.terms = { text, quote: q.text, file: q.file }; }
    if (x.from) o.from = line(x.from, 80);
    via(name, o, x.via);
    logo(name, o, x.logo);
    if (x.next) o.next = need(name, x.next, "the next step", 80);
    // Each mail and meeting with the founders, one per day and kind. The page says how long a deal has been quiet from it.
    if (x.touches && x.touches.length) {
      const had = new Set(); o.touches = [];
      for (const t of x.touches) { const k = t && t.kind, key = `${t && t.day} ${k}`; if (!["mail", "meeting"].includes(k)) { problems.push(`${name}: a touch is { day, kind } and its kind is mail or meeting`); continue; } day(name, t.day, "a touch day"); if (t.day > today()) { problems.push(`${name}: a touch on ${t.day} has not happened yet`); continue; } if (had.has(key)) continue; had.add(key); o.touches.push({ day: t.day, kind: k }); }
      o.touches.sort((a, b) => String(b.day).localeCompare(String(a.day)));
    }
    if (x.changes && x.changes.length) o.changes = dated(name, x.changes, "a change", 90, 12);
    if (x.quote) { const q = quote(name, x.quote, "the quote"); if (q) o.quote = q; }
    if (x.decision) { const c = x.decision; if (!DECISIONS[c.v]) problems.push(`${name}: a decision is one of ${Object.keys(DECISIONS).join(", ")}`); else o.decision = { v: c.v, for: day(name, c.for, "the meeting decided at"), was: STAGES.includes(c.was) ? c.was : "partner", by: line(c.by || "you", 60) }; }
    if (x.hand && x.hand.stage) { o.hand = { stage: true }; o.handBy = line(x.handBy || "you", 60); }
    l.deals.push(o);
  }
  const dealIds = new Set(l.deals.map((d) => d.id)), dealOf = (name, id) => { if (!dealIds.has(id)) problems.push(`${name}: the deal ${id || "(none)"} is not in the pipeline`); return id; };
  const intro = seen("Intro");
  for (const x of g.intros || []) {
    const name = intro(x); if (!name) continue;
    const o = { id: x.id, company: need(name, x.company, "the company", 60), ...(x.what ? { what: need(name, x.what, "what they do", 90) } : {}), from: need(name, x.from, "who it is from", 80), subject: need(name, x.subject, "the subject", 120, true) };
    // A deck with no mail does not say when it came. The day its file was saved here is not that day, so it is left out.
    if (x.day != null && x.day !== "" && !(x.deck && path.posix.basename(String(x.deck)) === o.subject)) o.day = day(name, x.day, "the day it came");
    if (x.deck) { const bad = !loose && fileProblem(x.deck, true); if (bad) problems.push(`${name}: the deck ${x.deck} ${bad}`); o.deck = x.deck; }
    if (x.round) o.round = ROUNDS.includes(x.round) ? x.round : (problems.push(`${name}: the round is one of ${ROUNDS.join(", ")}`), x.round);
    if (x.raising) o.raising = need(name, x.raising, "the raise", 40);
    via(name, o, x.via); logo(name, o, x.logo);
    o.status = ["new", "added", "passed"].includes(x.status) ? x.status : "new";
    if (o.status === "added") o.deal = dealOf(name, x.deal);
    if (o.status === "passed") o.reply = need(name, x.reply, "the reply", 900);
    if (x.hand && x.hand.reply) { o.hand = { reply: true }; o.handBy = line(x.handBy || "you", 60); }
    if (x.askedOn) o.askedOn = stamp(x.askedOn);
    if (x.repliedOn) o.repliedOn = day(name, x.repliedOn, "repliedOn");
    l.intros.push(o);
  }
  const check = seen("Diligence item");
  for (const x of g.checks || []) {
    const name = check(x); if (!name) continue;
    const o = { id: x.id, deal: dealOf(name, x.deal), area: AREAS.includes(x.area) ? x.area : (problems.push(`${name}: the area is one of ${AREAS.join(", ")}`), x.area), doc: need(name, x.doc, "the document", 70) };
    if (x.file) { const bad = !loose && fileProblem(x.file, true); if (bad) problems.push(`${name}: the file ${x.file} ${bad}`); o.file = x.file; o.foundOn = day(name, x.foundOn, "foundOn"); }
    if (x.askedOn) o.askedOn = stamp(x.askedOn);
    via(name, o, x.via);
    l.checks.push(o);
  }
  if (g.memo) {
    const m = g.memo, name = "The IC memo";
    l.memo = { deal: dealOf(name, m.deal), drafted: day(name, m.drafted, "drafted"), by: line(m.by || "Associate", 60), sections: [] };
    const keys = new Set();
    for (const s of m.sections || []) {
      const sn = `${name}, ${s && s.key}`;
      if (!s || !ORDER.includes(s.key) || keys.has(s.key)) { problems.push(`${sn}: a section is one of ${ORDER.join(", ")}, used once`); continue; }
      keys.add(s.key);
      const o = { key: s.key, text: need(sn, s.text, "the text", 500), quotes: [] };
      for (const q of s.quotes || []) { const qq = quote(sn, q, "a quote"); if (qq) o.quotes.push(qq); }
      l.memo.sections.push(o);
    }
    for (const k of SECTIONS) if (!keys.has(k)) problems.push(`${name}: the section ${k} is missing`);
    l.memo.sections.sort((a, b) => ORDER.indexOf(a.key) - ORDER.indexOf(b.key));
    if (m.askedOn) l.memo.askedOn = stamp(m.askedOn);
  }
  const comp = seen("Company");
  for (const x of g.companies || []) {
    const name = comp(x); if (!name) continue;
    const o = { id: x.id, name: need(name, x.name, "the name", 60), ...(x.what ? { what: need(name, x.what, "what they do", 90) } : {}) };
    // The partner on the board is often not in a founder's update: it is kept when known, never guessed.
    if (x.partner) o.partner = need(name, x.partner, "the partner on the board", 60);
    if (x.update) {
      const u = x.update, un = name + " update";
      o.update = { month: /^\d{4}-\d\d$/.test(u.month || "") ? u.month : (problems.push(`${un}: the month is YYYY-MM`), u.month), received: day(un, u.received, "received"), file: u.file };
      const bad = !loose && fileProblem(u.file); if (bad) problems.push(`${un}: the email ${u.file} ${bad}`);
      // A founder who leaves a number out of the update leaves it out of the page too. It is never worked out.
      if (!u.revenue && !u.burn && !u.runway) problems.push(`${un}: quote at least one of revenue, burn and runway`);
      via(un, o.update, u.via);
      // Cash in the bank, when the founder gives it: the page sets it beside burn to see if the stated runway holds.
      unit(un, o.update, u.unit, u.file);
      for (const k of ["revenue", "burn", "cash", "runway"]) {
        const f = u[k]; if (!f) continue;
        // A correction sent after the update is a mail of its own: a figure can name the file it stands in.
        const other = f.file && f.file !== u.file ? { file: f.file } : {}, q = quote(un + " " + k, { text: f.quote, file: f.file || u.file }, "the quote");
        if (k === "runway") { const n = +f.months; if (!(n > 0 && n < 200)) problems.push(`${un}: runway is a number of months`); else if (q && q.text && !saysMonths(n, q.text)) problems.push(`${un}: the runway quote does not say ${n}`); o.update.runway = Object.assign({ months: n, quote: q && q.text }, other); }
        else { const value = need(un + " " + k, f.value, k, 30); if (q && q.text && value && !numberIn(value, q.text)) problems.push(`${un}: the ${k} ${value} is not in its quote`); o.update[k] = Object.assign({ value, quote: q && q.text }, other); }
      }
    }
    logo(name, o, x.logo);
    // Older months, copied from the update each came in. The newest one is in update.
    if (x.history && x.history.length) {
      const had = new Set(); o.history = [];
      for (const h of x.history) {
        const hn = `${name} ${h && h.month}`;
        if (!h || !/^\d{4}-\d\d$/.test(h.month || "") || had.has(h.month)) { problems.push(`${hn}: an older month is YYYY-MM, used once`); continue; }
        if (o.update && h.month >= o.update.month) continue;
        had.add(h.month); const e = { month: h.month }; if (h.file) e.file = h.file; unit(hn, e, h.unit, h.file);
        for (const k of ["revenue", "cash"]) { const f = h[k]; if (!f) continue; const value = need(`${hn} ${k}`, f.value, k, 30), q = quote(`${hn} ${k}`, { text: f.quote, file: h.file }, "the quote"); if (q && q.text && value && !numberIn(value, q.text)) problems.push(`${hn}: the ${k} ${value} is not in its quote`); e[k] = { value, quote: q && q.text }; }
        if (e.revenue || e.cash) o.history.push(e);
      }
      o.history.sort((a, b) => a.month.localeCompare(b.month)); o.history = o.history.slice(-11);
    }
    // What the fund put in, what it is held at and what it owns: only as the fund admin's report writes them.
    if (x.position) {
      const p = x.position, pn = name + " position", q = quote(pn, { text: p.quote, file: p.file }, "the line from the report");
      if (!p.cost && !p.value && !p.owned) problems.push(`${pn}: give at least one of cost, value and owned`);
      o.position = { day: day(pn, p.day, "the day it is valued at") };
      for (const k of ["cost", "value", "owned"]) { if (!p[k]) continue; const v = need(pn, p[k], k, 30); if (q && q.text && !numberIn(v, q.text)) problems.push(`${pn}: ${v} is not in its line from the report. Quote it, never work it out`); o.position[k] = v; }
      if (q) { o.position.quote = q.text; o.position.file = q.file; }
    }
    if (x.funding) {
      const f = x.funding, fn = name + " funding";
      if (!FUNDING[f.status]) problems.push(`${fn}: the status is one of ${Object.keys(FUNDING).join(", ")}`);
      else if (f.hand) o.funding = { status: f.status, hand: true, by: line(f.by || "you", 60), on: isDay(f.on) ? f.on : today() };
      else { const q = quote(fn, { text: f.quote, file: f.file }, "the founder's own sentence"); if (q) o.funding = { status: f.status, quote: q.text, file: q.file }; }
    }
    if (x.askedOn) o.askedOn = stamp(x.askedOn);
    l.companies.push(o);
  }
  const compIds = new Set(l.companies.map((c) => c.id));
  // A board meeting names a portfolio company (once the portfolio is there; the calendar may come first).
  if (compIds.size) for (const m of l.meetings) if (m.kind === "board" && !compIds.has(m.company)) problems.push(`Meeting ${m.id}: a board meeting names a portfolio company`);
  const board = seen("Board brief");
  for (const x of g.boards || []) {
    const name = board(x); if (!name) continue;
    const c = l.companies.find((y) => y.id === x.company);
    if (!c) { problems.push(`${name}: the company ${x.company || "(none)"} is not in the portfolio`); continue; }
    if (!c.update) { problems.push(`${name}: ${c.name} has no monthly update to brief from`); continue; }
    const o = { id: x.id, company: c.id, asks: [], changed: [] }, askIds = new Set();
    for (const a of x.asks || []) {
      const an = `${name} ask ${a && a.id}`;
      if (!a || !ID.test(a.id || "") || askIds.has(a.id)) { problems.push(`${an}: the id is lower case letters, numbers and hyphens, used once`); continue; }
      askIds.add(a.id);
      const q = quote(an, { text: a.text, file: a.file || c.update.file }, "the ask");
      const ao = { id: a.id, text: q && q.text, file: q && q.file };
      if (a.done) { ao.done = true; ao.doneBy = line(a.doneBy || "you", 60); ao.doneOn = isDay(a.doneOn) ? a.doneOn : today(); }
      o.asks.push(ao);
    }
    for (const t of x.changed || []) { const q = quote(name + " change", { text: t && t.text != null ? t.text : t, file: (t && t.file) || c.update.file }, "what changed"); if (q) o.changed.push({ text: q.text, file: q.file }); }
    l.boards.push(o);
  }
  if (g.metrics) {
    const m = g.metrics, name = "The fund metrics";
    l.metrics = { fund: need(name, m.fund, "the fund", 40), quarter: need(name, m.quarter, "the quarter", 20), admin: need(name, m.admin, "the fund admin", 80), received: day(name, m.received, "received"), file: m.file, rows: [] };
    via(name, l.metrics, m.via);
    const bad = !loose && fileProblem(m.file, true); if (bad) problems.push(`${name}: the report ${m.file} ${bad}`);
    for (const set of [["rows", m.rows], ["prior", m.prior && m.prior.rows]]) {
      if (set[0] === "prior" && !m.prior) continue;
      const out = [], keys = new Set();
      for (const r of set[1] || []) {
        const rn = `${name} ${set[0] === "prior" ? "(prior) " : ""}${r && r.key}`;
        if (!r || !METRICS.includes(r.key) || keys.has(r.key)) { problems.push(`${rn}: a metric is one of ${METRICS.join(", ")}, used once`); continue; }
        keys.add(r.key);
        const q = quote(rn, { text: r.quote, file: m.file }, "the line from the report"), value = need(rn, r.value, "the value", 20);
        if (q && q.text && value && !numberIn(value, q.text)) problems.push(`${rn}: ${value} is not in its line from the report. Quote it, never work it out`);
        out.push({ key: r.key, value, quote: q && q.text });
      }
      out.sort((a, b) => METRICS.indexOf(a.key) - METRICS.indexOf(b.key));
      if (set[0] === "rows") l.metrics.rows = out; else l.metrics.prior = { quarter: need(name, m.prior.quarter, "the prior quarter", 20), rows: out };
    }
  }
  // The fund's value one report at a time: kept from the reports saved before.
  if (l.metrics && g.metrics.history && g.metrics.history.length) l.metrics.history = g.metrics.history.filter((h) => h && h.quarter && h.value).map((h) => ({ quarter: line(h.quarter, 20), value: line(h.value, 20) })).slice(-12);
  if (g.letter) {
    const m = g.letter, name = "The LP letter";
    l.letter = { quarter: need(name, m.quarter, "the quarter", 20), drafted: day(name, m.drafted, "drafted"), by: line(m.by || "Portfolio analyst", 60), paras: [] };
    const ids = new Set();
    for (const p of m.paras || []) {
      const pn = `${name} paragraph ${p && p.id}`;
      if (!p || !ID.test(p.id || "") || ids.has(p.id)) { problems.push(`${pn}: the id is lower case letters, numbers and hyphens, used once`); continue; }
      ids.add(p.id);
      const o = { id: p.id, text: need(pn, p.text, "the text", 1200) };
      if (p.hand) { o.hand = true; o.handBy = line(p.handBy || "you", 60); }
      l.letter.paras.push(o);
    }
    if (!l.letter.paras.length) problems.push(`${name}: a letter has at least one paragraph`);
    // Fund-level figures only: an agent's paragraph never carries one company's figures (a person's own words stay theirs).
    for (const p of l.letter.paras) { if (!p.hand && p.text) { const why = companyFigure(p.text, l.companies); if (why) problems.push(`${name} paragraph ${p.id}: ${why}. Fund-level figures only`); } }
    if (m.askedOn) l.letter.askedOn = stamp(m.askedOn);
    if (m.sentOn) l.letter.sentOn = day(name, m.sentOn, "sentOn");
  }
  const pros = seen("Prospect");
  for (const x of g.prospects || []) {
    const name = pros(x); if (!name) continue;
    const o = { id: x.id, name: need(name, x.name, "the name", 80), kind: need(name, x.kind, "the kind of LP", 40), contact: need(name, x.contact, "the contact", 60), next: need(name, x.next, "the next step", 120) };
    if (x.touch) o.touch = { day: day(name, x.touch.day, "the last touch"), subject: need(name, x.touch.subject, "the subject of the last mail", 120, true) };
    via(name, o, x.via);
    if (x.askedOn) o.askedOn = stamp(x.askedOn);
    l.prospects.push(o);
  }
  // Who invested: each amount copied from the person's own list, with its row.
  const lp = seen("LP");
  for (const x of g.lps || []) {
    const name = lp(x); if (!name) continue;
    const o = { id: x.id, name: need(name, x.name, "the name", 80), type: LP_TYPES.includes(x.type) ? x.type : (problems.push(`${name}: the type is one of ${LP_TYPES.join(", ")}`), x.type), amount: need(name, x.amount, "the amount", 30) };
    if (o.amount && !/\d/.test(o.amount)) problems.push(`${name}: the amount is a number as the list writes it`);
    const q = quote(name, { text: x.quote, file: x.file }, "its row in the list");
    if (q && q.text && !loose) { if (!numberIn(o.amount, q.text)) problems.push(`${name}: ${o.amount} is not in its row`); if (!numberIn(o.name, q.text)) problems.push(`${name}: the name is not in its row`); }
    if (q) { o.quote = q.text; o.file = q.file; }
    via(name, o, x.via); l.lps.push(o);
  }
  // News from the companies, for the next letter. in: a person or the first draft put it in the letter. used: it went out.
  const nws = seen("News");
  for (const x of g.news || []) {
    const name = nws(x); if (!name) continue;
    if (compIds.size && !compIds.has(x.company)) { problems.push(`${name}: the company ${x.company || "(none)"} is not in the portfolio`); continue; }
    const o = { id: x.id, company: x.company, day: day(name, x.day, "the day"), text: need(name, x.text, "what happened", 110), line: need(name, x.line, "the sentence for the letter", 240) };
    const q = quote(name, { text: x.quote, file: x.file }, "the founder's own sentence"); if (q) { o.quote = q.text; o.file = q.file; }
    const why = companyFigure(o.line, l.companies); if (why) problems.push(`${name}: ${why}. Fund-level figures only`);
    if (x.in) o.in = true; if (x.used) o.used = true;
    via(name, o, x.via); l.news.push(o);
  }
  l.news.sort((a, b) => String(b.day).localeCompare(String(a.day)));
  if (g.letterPlan) {
    const m = g.letterPlan, name = "The letter dates", o = {};
    if (m.last) o.last = day(name, m.last, "the day the last letter went out");
    if (m.due) o.due = day(name, m.due, "the day the next one is due");
    if (m.hand) { o.hand = true; o.by = line(m.by || "you", 60); }
    if (o.last || o.due) l.letterPlan = o;
  }
  l.meetings.sort((a, b) => String(a.day).localeCompare(String(b.day)) || String(a.time || "").localeCompare(String(b.time || "")));
  l.intros.sort((a, b) => String(b.day || "").localeCompare(String(a.day || "")));
  l.companies.sort((a, b) => a.name.localeCompare(b.name));
  return { l, problems, counts: counts(l) };
}

const PRIVATE = /\b(burn(s|ed|ing)?|runway|bridge|mrr|arr|months? of (cash|money)|(low|short|out) (on|of) (cash|money)|cash (left|balance|position|flow)|in the bank)\b/;
/** Why a letter paragraph carries a company's own figures (cash, revenue, burn, runway, what it is held at), or "". */
export function companyFigure(text, companies) {
  const t = words(text).toLowerCase();
  for (const c of companies) {
    if (!c || !c.name) continue; const u = c.update || {}, p = c.position || {};
    if (u.runway && u.runway.quote && t.includes(words(u.runway.quote).toLowerCase())) return `it quotes ${c.name}'s runway`;
    // A figure is only a company's when the paragraph names it: a fund's own fee can be the same amount.
    if (!new RegExp("(?<![\\p{L}\\d])" + rx(words(c.name).toLowerCase()) + "(?![\\p{L}\\d])", "u").test(t)) continue;
    for (const [k, v] of [["burn", u.burn], ["cash", u.cash], ["revenue", u.revenue]]) if (v && v.value && (numberIn(v.value, t) || (/^\d+$/.test(v.value) && numberIn(Number(v.value).toLocaleString("en-US"), t)))) return `it gives ${c.name}'s ${k}`;
    for (const k of ["cost", "value", "owned"]) if (p[k] && numberIn(p[k], t)) return `it gives what the fund holds in ${c.name}`;
    if (PRIVATE.test(t)) return `it gives ${c.name}'s burn, cash or runway`;
  }
  return "";
}
/** The next partner meeting on the calendar, today or later. */
export function nextPartner(l, from) { const n = from || today(); return l.meetings.filter((m) => m.kind === "partner" && m.day >= n)[0] || null; }
/** The partner meeting a decision is for: the next one on the calendar, else today. */
export function decisionDay(l) { return (nextPartner(l) || {}).day || today(); }
/** Days since the last mail or meeting with a deal's founders, or null when none is saved. */
export function quietFor(d, from) { const t = (d.touches || [])[0]; return t ? Math.round((Date.parse((from || today()) + "T12:00:00Z") - Date.parse(t.day + "T12:00:00Z")) / 86400000) : null; }
/** The month of the newest founder update in the portfolio: the month every company's update is expected for. */
export function updateMonth(l) { return l.companies.reduce((m, c) => (c.update && c.update.month > m ? c.update.month : m), ""); }

/** The numbers the page and the jobs both use. */
export function counts(l) {
  const n = today(), month = updateMonth(l);
  return {
    deals: l.deals.filter((d) => !closed(d)).length,
    partner: l.deals.filter((d) => d.stage === "partner" || d.stage === "ic").length,
    nextPartner: (nextPartner(l) || {}).day || null,
    newIntros: l.intros.filter((i) => i.status === "new").length,
    missingDocs: l.checks.filter((c) => !c.file).length,
    companies: l.companies.length,
    missingUpdates: month ? l.companies.filter((c) => !c.update || c.update.month < month).length : 0,
    underSixMonths: l.companies.filter((c) => c.update && c.update.runway && c.update.runway.months < 6).length,
    boardsAhead: l.meetings.filter((m) => m.kind === "board" && m.day >= n && m.day <= addDays(n, 21)).length,
    prospects: l.prospects.length,
    quietDeals: l.deals.filter((d) => !closed(d) && quietFor(d) >= 14).length,
    letterDue: (l.letterPlan || {}).due || null,
    newsForLetter: l.news.filter((x) => !x.used).length,
    lps: l.lps.length,
  };
}

export function commit(l) {
  const out = Object.assign({}, l, { updated: new Date().toISOString() });
  // Meetings older than two weeks fall off; everything else is kept.
  out.meetings = l.meetings.filter((m) => m.day >= addDays(today(), -14));
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(out, null, 1) + "\n");
  if (!mine()) { fs.rmSync(tmp, { force: true }); throw no(409, BUSY); }
  fs.renameSync(tmp, FILE);
  return out;
}

const copy = (x) => JSON.parse(JSON.stringify(x));
const unite = (a, b, key, keep) => { const m = new Map(); for (const x of [].concat(a || [], b || [])) if (x && keep(x)) m.set(key(x), x); return [...m.values()]; };
const newsId = (n) => ("news-" + n.id).slice(0, 60).replace(/-+$/, "");
/** The words of a letter: an OK the person was asked for holds only for these. */
const wording = (m) => JSON.stringify(((m && m.paras) || []).map((p) => p.text));
/** Puts one piece of news in the letter, or takes it out. Starts a letter when there is none. */
export function newsInLetter(l, n, on) {
  const id = newsId(n);
  if (!l.letter || l.letter.sentOn) { if (!on) return; startLetter(l); }
  const ps = l.letter.paras, at = ps.findIndex((p) => p.id === id);
  if (on && at < 0) { let i = ps.length; while (i > 0 && !/^(news-|open|hello)/.test(ps[i - 1].id)) i--; ps.splice(i || Math.min(2, ps.length), 0, { id, text: n.line }); }
  if (!on && at >= 0) ps.splice(at, 1);
  delete l.letter.askedOn;
}
/** A new letter with a greeting and a close, for news to go into. Every word can be changed. It is for the quarter of two
    months ago: a fund's report, and its letter, come about two months after the quarter ends. */
export function startLetter(l) {
  const d = today(), e = addDays(d, -60), q = Math.floor((+e.slice(5, 7) - 1) / 3) + 1, name = String(l.business || "").replace(/\s*\[DEMO\]/g, "").trim();
  l.letter = { quarter: `Q${q} ${e.slice(0, 4)}`, drafted: d, by: "You", paras: [{ id: "hello", text: "Dear partners," }, { id: "open", text: name ? `Thank you for another quarter with ${name}.` : "Thank you for another quarter with us." }, { id: "close", text: "Thank you for your trust." }] };
}
/** Lays an agent's items over what is on disk now, by id. What a person changed by hand stays theirs. */
export function merge(cur, incoming, list) {
  const next = copy(cur), kept = [];
  for (const g of (incoming && incoming[list]) || []) {
    if (!g || typeof g !== "object") continue;
    const e = next[list].find((x) => x.id === g.id);
    if (!e) { const n = copy(g); delete n.hand; delete n.handBy; delete n.askedOn; delete n.decision; delete n.in; delete n.used; if (n.funding) delete n.funding.hand; if (list === "boards") for (const a of n.asks || []) { delete a.done; delete a.doneBy; delete a.doneOn; } next[list].push(n); continue; }
    if (list === "deals") {
      if (e.hand && e.hand.stage && g.stage && g.stage !== e.stage) kept.push(`${e.company}: kept the stage ${e.handBy || "the person"} moved it to (${STAGE_NAMES[e.stage]})`);
      const touches = unite(e.touches, g.touches, (t) => t.day + " " + t.kind, (t) => t.day >= addDays(today(), -TOUCH_DAYS)), changes = unite(e.changes, g.changes, (c) => c.day + " " + c.text, (c) => c.day >= addDays(today(), -35)), decision = e.decision;
      Object.assign(e, g, e.hand && e.hand.stage ? { stage: e.stage, moved: e.moved, hand: e.hand, handBy: e.handBy } : { hand: e.hand, handBy: e.handBy }, { touches, changes, decision });
      for (const k of ["hand", "handBy", "moved", "decision"]) if (e[k] === undefined) delete e[k];
    } else if (list === "intros") {
      if (e.status !== "new" && g.status !== e.status) kept.push(`${e.company}: kept what ${e.handBy || "the person"} chose (${e.status})`);
      if (e.hand && e.hand.reply && g.reply && g.reply !== e.reply) kept.push(`${e.company}: kept the reply ${e.handBy || "the person"} wrote`);
      const mine = { status: e.status !== "new" ? e.status : g.status || e.status, deal: e.deal, reply: e.hand && e.hand.reply ? e.reply : g.reply || e.reply, hand: e.hand, handBy: e.handBy, askedOn: e.askedOn };
      Object.assign(e, g, mine);
      for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k];
    } else if (list === "boards") {
      const asks = (g.asks || []).map((a) => { const was = (e.asks || []).find((x) => x.id === a.id); if (was && was.file && !a.file && (was.done || words(was.text) === words(a.text))) a = Object.assign({}, a, { file: was.file }, was.done ? { text: was.text } : {}); if (was && was.done && !a.done) kept.push(`${e.id}: kept the ask ${was.doneBy || "the person"} marked done`); return was && was.done ? Object.assign({}, a, { done: true, doneBy: was.doneBy, doneOn: was.doneOn }) : (() => { const o = Object.assign({}, a); delete o.done; delete o.doneBy; delete o.doneOn; return o; })(); });
      for (const was of e.asks || []) if (was.done && !asks.some((a) => a.id === was.id)) asks.push(was);
      Object.assign(e, g, { asks });
    } else if (list === "companies") {
      // A newer update moves the month before it into the history, so the page can draw the months one after the other.
      const was = e.update, now = g.update, older = [];
      // A month in the history has one file, so a figure corrected in another mail goes with the mail it stands in.
      if (was && now && was.month < now.month) { const own = ["cash", "revenue"].filter((k) => was[k]), file = (was.cash && was.cash.file) || was.file, h = { month: was.month, file, ...(was.unit && file === was.file ? { unit: was.unit } : {}) }; for (const k of own) if ((was[k].file || was.file) === file) h[k] = { value: was[k].value, quote: was[k].quote }; older.push(h); }
      if (was && now && now.month < was.month) { kept.push(`${e.name}: kept its ${was.month} update, newer than ${now.month}`); g.update = was; }
      const months = new Map(); for (const h of [].concat(e.history || [], older.filter((h) => h.revenue || h.cash), g.history || [])) if (h && h.month) months.set(h.month, h);
      // The board brief was written from the update before: its quotes stay tied to that one.
      if (was && was.file) for (const b of next.boards) if (b.company === e.id) for (const q of [].concat(b.asks || [], b.changed || [])) if (q && !q.file) q.file = was.file;
      const mine = e.funding && e.funding.hand ? e.funding : null;
      if (mine && g.funding && g.funding.status !== mine.status) kept.push(`${e.name}: kept the funding status ${mine.by || "the person"} set (${FUNDING[mine.status]})`);
      const f = mine || g.funding || e.funding; if (f && f !== mine) delete f.hand;
      Object.assign(e, g, { history: [...months.values()] }, f ? { funding: f } : {}, e.askedOn ? { askedOn: e.askedOn } : {});
      // The missing update came in, so the ask for it is over.
      if (was !== e.update && now && (!was || now.month > was.month)) delete e.askedOn;
    } else if (list === "news") {
      const mine = { in: e.in, used: e.used }; Object.assign(e, g, mine); for (const k of ["in", "used"]) if (!e[k]) delete e[k];
    } else Object.assign(e, g, e.askedOn ? { askedOn: e.askedOn } : {});
  }
  return { next, kept };
}
/** The letter an agent writes, laid over the one on disk: a paragraph a person rewrote stays theirs. */
export function mergeLetter(cur, g) {
  const kept = [], was = cur.letter;
  // Who wrote a paragraph, and what was asked or sent, is the page's to say, never the agent's.
  if (!was || !g || g.quarter !== was.quarter) { const m = Object.assign({}, g, { paras: ((g && g.paras) || []).map((p) => p && { id: p.id, text: p.text }) }); delete m.askedOn; delete m.sentOn; return { letter: m, kept }; }
  const paras = (g.paras || []).map((p) => { const e = was.paras.find((x) => x.id === p.id); if (e && e.hand) { if (p.text !== e.text) kept.push(`paragraph ${e.id}: kept the words ${e.handBy || "the person"} wrote`); return e; } return { id: p.id, text: p.text }; });
  for (const e of was.paras) if (e.hand && !paras.some((p) => p.id === e.id)) paras.push(e);
  return { letter: Object.assign({}, g, { paras, askedOn: undefined, sentOn: was.sentOn }), kept };
}

/* ── Files the person adds on the page ──
   A mail goes to mail/, a calendar file to calendar/ and the rest to data-room/, where the agents read them. Nothing is
   ever written over: the same file twice stays one, and another file with the same name gets a number. */
export const MAX_FILE = 50 * 1024 * 1024;
export function fileName(given) {
  const name = String(given || "").normalize("NFC").split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().replace(/^[.\s]+/, "");
  if (!DOCUMENT.test(name) || !name.replace(DOCUMENT, "").trim()) throw no(400, "That kind of file cannot be read here. Add a PDF, Word, PowerPoint, Excel, CSV, text, .eml or .ics file.");
  if (/\[DEMO\]/i.test(name)) throw no(400, "That name is kept for the example. Rename the file first.");
  const ext = path.extname(name); let stem = name.slice(0, -ext.length); while (Buffer.byteLength(stem + ext) > 180) stem = [...stem].slice(0, -1).join("");
  return stem.trim() + ext;
}
export function addFile(given, buf) {
  const name = fileName(given), ext = path.extname(name), dir = /^\.eml$/i.test(ext) ? "mail" : /^\.ics$/i.test(ext) ? "calendar" : "data-room", at = path.join(root, dir);
  fs.mkdirSync(at, { recursive: true });
  const inside = path.relative(fs.realpathSync(root), fs.realpathSync(at)); if (inside.startsWith("..") || path.isAbsolute(inside)) throw no(409, `The ${dir} folder is a link to another place. Put the file there yourself.`);
  for (let k = 1; k < 200; k++) {
    const as = k === 1 ? name : `${name.slice(0, -ext.length)} (${k})${ext}`, full = path.join(at, as);
    try { fs.writeFileSync(full, buf, { flag: "wx" }); return { file: `${dir}/${as}`, folder: dir }; }
    catch (e) { if (e.code !== "EEXIST") throw e; const st = fs.lstatSync(full); if (st.isFile() && st.size === buf.length && fs.readFileSync(full).equals(buf)) return { file: `${dir}/${as}`, folder: dir, same: true }; }
  }
  throw no(409, "There are too many files with that name. Rename it first.");
}

/** Saves a desk after a change, or says why not. */
export function save(l, loose) {
  const b = build(l, loose);
  if (b.problems.length) return { ok: false, problems: b.problems };
  return { ok: true, l: commit(b.l), counts: b.counts };
}

/** The kind no-thanks the page drafts when a person passes on an intro. The person can change every word. */
export function noThanks(intro) {
  // It says only what is true for every intro: nobody may have read the deck yet.
  const no = "It is not a fit for us right now, so we will not take a meeting. We would be glad to hear how it goes.", from = String(intro.from || "").trim();
  // A deck that came in directly (from a drive or the founders themselves) has no one who sent it our way.
  if (!from || /^came in directly/i.test(from)) return `Hi, thank you for sending us ${intro.company}. ${no}`;
  return `Hi ${from.split(/[ ,]/)[0]}, thank you for sending ${intro.company} our way. ${no}`;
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
const HELP = "Commands: show [deals|portfolio], own [\"Fund name\"], business \"Name\", keep <company-id> \"<path>\" [--text <file>], quote <file> \"words\", meetings @meetings.json, deals @deals.json, move <deal-id> <stage>, intros @intros.json, intro replied <id>, checks @checks.json, memo @memo.json, companies @companies.json, boards @boards.json, metrics @metrics.json, letter @letter.json, letter sent, prospects @prospects.json, lps @lps.json, news @news.json, letter-dates @dates.json, logo <id> \"<picture>\"";

const READS = ["show", "quote", undefined];
export function cli(argv) {
  try { READS.includes(argv[0]) ? command(argv) : locked(() => command(argv)); } catch (e) { if (!e.status) throw e; fail(e.message); }
}
function command(argv) {
  const [cmd, ...rest] = argv;
  const cur = current();
  const done = (l, extra) => { const r = save(l); if (!r.ok) return fail("Nothing was saved.", { problems: r.problems }); out(Object.assign({ ok: true, saved: true, counts: r.counts }, extra || {})); };
  if (cmd === "show") {
    const part = rest[0], deals = part !== "portfolio", port = part !== "deals";
    // Records saved before via existed: the page cannot say where they came from until they are saved again with it.
    const noVia = isExample(cur) ? [] : [].concat(
      cur.meetings.filter((x) => !x.via).map((x) => "meeting " + x.id),
      deals ? cur.deals.filter((x) => !x.via).map((x) => "deal " + x.id).concat(cur.intros.filter((x) => !x.via).map((x) => "intro " + x.id), cur.checks.filter((x) => x.file && !x.via).map((x) => "check " + x.id)) : [],
      port ? cur.companies.filter((x) => x.update && !x.update.via).map((x) => "company " + x.id).concat(cur.prospects.filter((x) => !x.via).map((x) => "prospect " + x.id), cur.lps.filter((x) => !x.via).map((x) => "lp " + x.id), cur.news.filter((x) => !x.via).map((x) => "news " + x.id), cur.metrics && !cur.metrics.via ? ["metrics"] : []) : []);
    return out(Object.assign({ ok: true, today: today(), example: isExample(cur), business: cur.business, counts: counts(cur), meetings: cur.meetings },
      noVia.length ? { needs: "Save these again with via (where you read them), even if nothing else changed: " + noVia.join(", ") } : {},
      deals ? { deals: cur.deals, intros: cur.intros.filter((i) => i.status === "new" || (i.status === "passed" && !i.repliedOn)), checks: cur.checks, memo: cur.memo } : {},
      port ? { companies: cur.companies, boards: cur.boards, metrics: cur.metrics, letter: cur.letter, letterPlan: cur.letterPlan, news: cur.news, prospects: cur.prospects, lps: cur.lps } : {},
      { note: (isExample(cur) ? "This desk is the made-up example. Run own first: it drops every example item, then add only what you found. " : "") + "A deal or intro under hand, an ask marked done and a letter paragraph with hand were changed by a person. The helper keeps them; leave them. Quote every number word for word; never work one out." }));
  }
  if (cmd === "quote") {
    const bad = quoteProblem(rest[0], rest.slice(1).join(" "));
    return bad ? fail(bad) : out({ ok: true, note: "Word for word in the file." });
  }
  // The first real run: every example item goes, so the page never mixes the example with the person's own.
  if (cmd === "own") {
    if (!isExample(cur)) {
      // A fresh cabinet (the page's Sample, no desk yet) is already the person's own: it only takes the fund's name.
      const name = rest.join(" ").replace(/\[DEMO\]/g, "").trim();
      if (name && !cur.business) return done(Object.assign(copy(cur), { business: name }), { note: "The desk is the person's own. It now carries the fund's name." });
      return out({ ok: true, saved: false, note: "The desk is already the person's own. Nothing was dropped." });
    }
    const next = EMPTY(); next.business = rest.join(" ").replace(/\[DEMO\]/g, "").trim();
    return done(next, { note: "Every example item is gone. Add only what you found in connected services, the person's own files or your own web search." });
  }
  // A deck or data room document from a connected drive (or anywhere outside the cabinet), copied into
  // data-room/<company-id>/ as it is. A PDF, Word or slide file also needs its words beside it as <file>.txt, written
  // from what you read in it (--text <file with the words>), so its quotes can be checked.
  if (cmd === "keep") {
    const args = rest.slice(), ti = args.indexOf("--text"); let textFrom = null;
    if (ti >= 0) { textFrom = args[ti + 1]; args.splice(ti, 2); }
    const [cid, src] = args;
    if (!ID.test(cid || "") || !src) return fail('Say the company id and the file: keep <company-id> "<path to the file>" [--text <file with its words>]');
    const from = path.resolve(src);
    let st; try { st = fs.statSync(from); } catch { return fail(`${src} is not there`); }
    if (!st.isFile()) return fail(`${src} is a folder. Keep each file in it on its own.`);
    const base = path.basename(from);
    if (/\[DEMO\]/.test(base)) return fail("That file is the example's, not the person's.");
    if (!DOCUMENT.test(base) || base.startsWith(".")) return fail(`${base} is not a document (pdf, Word, PowerPoint, Excel, Keynote or a text file)`);
    const rel = `data-room/${cid}/${base}`, dest = path.join(root, rel), buf = fs.readFileSync(from);
    // The words are checked before anything is written, so a document never stands beside the words of the one before.
    let text = null;
    if (textFrom && !SOURCE.test(base)) {
      try { text = fs.readFileSync(path.resolve(textFrom), "utf8"); } catch { return fail(`${textFrom} cannot be read. Nothing was changed.`); }
      if (words(text).split(" ").length < 5) return fail("The text is too short to be the document's words. Nothing was changed.");
    }
    let was = null; try { was = fs.readFileSync(dest); } catch { /* new */ }
    const status = !was ? "KEPT" : was.equals(buf) ? "UNCHANGED" : "UPDATED";
    // A changed file's old words go first, so nothing is quoted from the version before.
    if (status === "UPDATED") fs.rmSync(path.join(root, rel + ".txt"), { force: true });
    if (status !== "UNCHANGED") { fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, buf); fs.utimesSync(dest, st.atime, st.mtime); }
    const res = { ok: true, status, file: rel };
    if (SOURCE.test(base)) return out(Object.assign(res, { note: "Quote it as " + rel }));
    const txt = path.join(root, rel + ".txt");
    if (text != null) {
      fs.writeFileSync(txt, text.trim() + "\n");
      return out(Object.assign(res, { text: rel + ".txt", note: "Quote it as " + rel + "; the quotes are checked against " + rel + ".txt" }));
    }
    if (status === "UNCHANGED" && fs.existsSync(txt)) return out(Object.assign(res, { text: rel + ".txt", note: "Unchanged since you kept it. Quote it as " + rel }));
    return out(Object.assign(res, { text: null, next: `READ_IT_YOURSELF: open ${rel} with your Read tool, write its words exactly as they read to a file under fund/data/.work/, then run: node fund/fund.mjs keep ${cid} "${src}" --text <that file>` }));
  }
  if (cmd === "business") { if (!rest[0]) return fail('Give the name: business "Name"'); return done(Object.assign(copy(cur), { business: rest.join(" ") })); }
  if (["deals", "intros", "checks", "companies", "boards", "prospects", "lps", "news"].includes(cmd)) {
    const v = json(rest[0], cmd);
    if (!v) return fail(`Give them as JSON: ${cmd} @${cmd}.json, shaped { "${cmd}": [...] }`);
    const m = merge(cur, v, cmd);
    // A number with no currency shows as "currency not given" on the page. Often the sheet's heading does name it.
    const bare = cmd !== "companies" ? [] : v.companies.filter((c) => c && c.update && !(c.update.unit && c.update.unit.currency) && ["revenue", "burn", "cash"].some((k) => c.update[k] && /^[\d.,\s]+(k|m|mm|bn?)?$/i.test(String(c.update[k].value || "")))).map((c) => c.id);
    return done(m.next, Object.assign({ kept: m.kept }, bare.length ? { noCurrency: `No currency with the numbers of ${bare.join(", ")}. When the file's heading names it, save the update again with unit. When nothing names it, leave it: the page says so.` } : {}));
  }
  if (cmd === "meetings") {
    const v = json(rest[0], "meetings"); if (!v) return fail('Give them as JSON: meetings @meetings.json, shaped { "meetings": [...] }');
    // The calendar is the source: the coming meetings are replaced, the past ones stay.
    const n = today(), next = copy(cur); next.meetings = cur.meetings.filter((m) => m.day < n).concat(v.meetings.filter((m) => m && m.day >= n));
    return done(next);
  }
  if (cmd === "move") {
    const next = copy(cur), d = next.deals.find((x) => x.id === rest[0]);
    if (!d) return fail("No deal " + rest[0] + ". Run show to see the ids.");
    if (!STAGES.includes(rest[1])) return fail("The stage is one of " + STAGES.join(", "));
    if (d.hand && d.hand.stage) return fail(`${d.company} was moved by ${d.handBy || "a person"} to ${STAGE_NAMES[d.stage]}. Leave it where they put it.`);
    Object.assign(d, { stage: rest[1], moved: today() });
    return done(next);
  }
  if (cmd === "intro" && rest[0] === "replied") {
    const next = copy(cur), i = next.intros.find((x) => x.id === rest[1]);
    if (!i) return fail("No intro " + rest[1] + ". Run show to see the ids.");
    if (i.status !== "passed") return fail(`${i.company} was not passed on, so there is no reply to mark.`);
    if (!i.askedOn) return fail(`The person has not asked to send the reply about ${i.company}. Mark it only after they said yes and the mail went out.`);
    i.repliedOn = today();
    return done(next, { note: "Marked replied. Only mark it after the person said yes and the mail went out." });
  }
  if (cmd === "memo") {
    const v = json(rest[0]); if (!v || typeof v !== "object") return fail('Give the memo as JSON: memo @memo.json, shaped { "deal", "drafted", "sections": [{ "key", "text", "quotes": [{ "text", "file", "at" }] }] }');
    const next = copy(cur); next.memo = Object.assign({}, v, cur.memo && cur.memo.deal === v.deal && cur.memo.askedOn ? { askedOn: cur.memo.askedOn } : {});
    return done(next);
  }
  if (cmd === "letter-dates") {
    const v = json(rest[0]); if (!v || typeof v !== "object") return fail('Give the dates as JSON: letter-dates @dates.json, shaped { "last": "YYYY-MM-DD", "due": "YYYY-MM-DD" }');
    const was = cur.letterPlan || {}, kept = was.hand && v.due && v.due !== was.due ? [`kept the due date ${was.by || "the person"} set`] : [];
    return done(Object.assign(copy(cur), { letterPlan: Object.assign({}, was, v.last ? { last: v.last } : {}, v.due && !was.hand ? { due: v.due } : {}) }), { kept });
  }
  // A company's logo, from its deck, its data room or its own website, copied in beside its documents.
  if (cmd === "logo") {
    const [id, src] = rest, from = path.resolve(src || ""), next = copy(cur);
    const hit = [].concat(next.deals, next.companies, next.intros).filter((x) => x.id === id);
    if (!hit.length) return fail(`No deal, company or intro ${id || "(none)"}. Run show to see the ids.`);
    if (!src || !IMAGE.test(from)) return fail('Give the picture: logo <id> "<path to a png, jpg, webp or svg>"');
    let buf; try { buf = fs.readFileSync(from); } catch { return fail(`${src} is not there`); }
    if (buf.length > 300 * 1024) return fail("Keep a logo under 300 KB.");
    const rel = `data-room/${id}/logo${path.extname(from).toLowerCase()}`; fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
    if (path.join(root, rel) !== from) fs.writeFileSync(path.join(root, rel), buf);
    for (const x of hit) x.logo = rel;
    return done(next, { logo: rel });
  }
  if (cmd === "metrics") {
    const v = json(rest[0]); if (!v || typeof v !== "object") return fail('Give the metrics as JSON: metrics @metrics.json, shaped { "fund", "quarter", "admin", "received", "file", "rows": [{ "key", "value", "quote" }] }');
    // The value in the report before stays, so the page can draw one report after another.
    const was = cur.metrics, m = new Map(), tv = (x, rows) => { const t = (rows || []).find((y) => y && y.key === "tvpi"); if (t && x) { m.delete(x); m.set(x, { quarter: x, value: t.value }); } };
    for (const h of (was && was.history) || []) m.set(h.quarter, h);
    if (v.prior) tv(v.prior.quarter, v.prior.rows);
    if (was) tv(was.quarter, was.rows);
    tv(v.quarter, v.rows);
    return done(Object.assign(copy(cur), { metrics: Object.assign({}, v, { history: [...m.values()] }) }));
  }
  if (cmd === "letter") {
    if (rest[0] === "sent") {
      const next = copy(cur); if (!next.letter) return fail("There is no letter yet.");
      if (!next.letter.askedOn) return fail("The person has not asked to send the letter as it reads now. Mark it only after they said yes to these words and the mails went out.");
      next.letter.sentOn = today(); next.letterPlan = { last: today() };
      for (const x of next.news) if (x.in) { delete x.in; x.used = true; }
      return done(next, { note: "Marked sent." });
    }
    const v = json(rest[0]); if (!v || typeof v !== "object") return fail('Give the letter as JSON: letter @letter.json, shaped { "quarter", "drafted", "paras": [{ "id", "text" }] }');
    const m = mergeLetter(cur, v), next = Object.assign(copy(cur), { letter: m.letter });
    // The news already chosen for the letter stays in it, and news nobody chose stays out.
    if (!next.letter.sentOn) {
      const chosen = new Set(next.news.filter((x) => x.in).map(newsId)), out = next.letter.paras.filter((p) => p && /^news-/.test(p.id || "") && !p.hand && !chosen.has(p.id));
      if (out.length) { next.letter.paras = next.letter.paras.filter((p) => !out.includes(p)); m.kept.push(`left out ${out.map((p) => p.id).join(", ")}: the person did not choose it`); }
      for (const x of next.news) if (x.in) newsInLetter(next, x, true);
    }
    // The OK the person was asked for is for the words they saw. Other words need a new one.
    if (cur.letter && cur.letter.askedOn && !cur.letter.sentOn && next.letter.quarter === cur.letter.quarter && wording(next.letter) === wording(cur.letter)) next.letter.askedOn = cur.letter.askedOn;
    return done(next, { kept: m.kept });
  }
  fail(HELP);
}
