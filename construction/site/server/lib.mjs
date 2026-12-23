// The site helper. One file holds the whole job board (site/data/latest.json): the sites, their plan sheets and
// revisions, the questions to the architect (RFIs), the punch list, the daily logs, the inspections and the safety
// cards. Since 0.1.4 a punch item may carry a due day and a sub, an inspection a result and its re-inspection, an RFI a
// short title, and a sheet revision what changed and the name of the file a person uploaded. Both doors write it through here: the page's server (main.mjs) for what a person does by hand, and the
// agents' CLI (site.mjs). The rules it enforces:
// - a quote from a sheet is word for word in that sheet's notes file, or nothing is saved;
// - what a person changed by hand (a daily log field, an RFI's question, a renewed card) stays theirs, whatever an
//   agent writes later, even from data it read before the change;
// - nothing here sends anything. An RFI is marked sent only after the person said yes to it in the chat.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const abs = (v) => (v && path.isAbsolute(v) ? v : null);
const appDir = abs(process.env.CABINET_APP_DIR) || path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const root = abs(process.env.CABINET_WORKSPACE_DIR) || path.dirname(appDir);
const FILE = path.join(appDir, "data", "latest.json");

const ID = /^[a-z0-9][a-z0-9-]{1,59}$/;
const DASH = /[–—]|\s-\s/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const SHEET_FILE = /\.(svg|png|jpe?g|webp|pdf)$/i;
const PHOTO = /\.(jpe?g|png|webp)$/i;
export const LOG_FIELDS = ["crew", "weather", "work", "delays"];
export const DRAWING_NAME = /\.(svg|png|jpe?g|webp|pdf)$/i;
export const TRADES = ["General", "Concrete", "Framing", "Drywall", "Electrical", "Plumbing", "Mechanical", "Fire protection", "Doors and hardware", "Paint", "Roofing", "Glazing", "Flooring", "Site work", "Steel"];

const DAY = /^\d{4}-\d\d-\d\d$/;
export const isDay = (d) => DAY.test(d || "") && new Date(d + "T12:00:00Z").toISOString().slice(0, 10) === d;
export const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
export const between = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const text = (v, max) => String(v == null ? "" : v).replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, max);
// Word for word means the same words in the same order. Line breaks, extra spaces and curly quotes do not count.
const words = (v) => String(v || "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();
const EMPTY = () => ({ business: "", updated: null, sites: [], sheets: [], rfis: [], punch: [], logs: [], inspections: [], cards: [] });

/** Why the board on disk cannot be read, or null. A missing file is a new cabinet; a damaged one is never written over. */
export function damaged() {
  if (!fs.existsSync(FILE)) return null;
  try { const l = JSON.parse(fs.readFileSync(FILE, "utf8")); return l && typeof l === "object" && Array.isArray(l.sites) ? null : "it is not a site board"; }
  catch { return "it is cut off or not JSON"; }
}
const DAMAGED = "site/data/latest.json cannot be read, so nothing was saved over it. Put back a good copy (or ask the person to), then try again.";

export function current() {
  try {
    const l = JSON.parse(fs.readFileSync(FILE, "utf8"));
    if (!l || typeof l !== "object" || !Array.isArray(l.sites)) throw 0;
    const e = EMPTY(); for (const k of Object.keys(e)) if (Array.isArray(e[k]) && !Array.isArray(l[k])) l[k] = [];
    return l;
  } catch { return EMPTY(); }
}

/** A path as the cabinet sees it: inside the cabinet, of the right kind, and really there. */
function fileProblem(p, kind) {
  const clean = path.posix.normalize(String(p || "").replace(/\\/g, "/"));
  if (!p || clean !== p || clean.startsWith("../") || clean.startsWith("/") || clean.split("/").some((s) => s.startsWith("."))) return "is not a path inside this cabinet";
  if (!kind.test(clean)) return kind === PHOTO ? "is not a jpg, png or webp picture" : kind === SHEET_FILE ? "is not a drawing (svg, pdf, png or jpg)" : "is not a text file";
  if (!fs.existsSync(path.join(root, clean))) return "is not there";
  return null;
}
const notesCache = new Map();
function notesOf(file) {
  if (!notesCache.has(file)) { try { notesCache.set(file, fs.readFileSync(path.join(root, file), "utf8")); } catch { notesCache.set(file, null); } }
  return notesCache.get(file);
}
/** The revision of a sheet (the newest when rev is empty). */
export function revOf(sheet, rev) { return sheet && (rev ? sheet.revs.find((r) => r.rev === rev) : sheet.revs[sheet.revs.length - 1]) || null; }
/** Why a quote is not word for word in a sheet's notes, or null when it is. */
export function quoteProblem(l, sheetId, rev, quote) {
  const s = l.sheets.find((x) => x.id === sheetId), r = revOf(s, rev);
  if (!s) return `there is no sheet ${sheetId}`;
  if (!r) return `sheet ${s.number} has no revision ${rev}`;
  const q = words(quote);
  if (q.split(" ").length < 3) return "a quote is at least three words from the sheet's notes";
  const notes = notesOf(r.notes);
  if (notes == null) return `the notes of ${s.number} rev ${r.rev} cannot be read`;
  if (!words(notes).includes(q)) return `the quote is not word for word in the notes of ${s.number} rev ${r.rev}. Copy it from the notes exactly`;
  return null;
}
const pinOk = (p) => p && typeof p.x === "number" && typeof p.y === "number" && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
const pin = (p) => ({ x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000 });

// Checks a whole board and counts it. Writes nothing.
function build(given) {
  notesCache.clear();
  const g = given || {}, problems = [], l = EMPTY();
  l.business = line(g.business, 80); l.updated = g.updated || null;
  // The example as the page showed it, saved on its first change: the page still asks no agent about it.
  if (g.fromPage && isExample(g)) l.fromPage = true;
  const seen = (list, kind) => { const ids = new Set(); return (x) => { const name = `${kind} ${x && x.id ? x.id : "(no id)"}`; if (!x || !ID.test(x.id || "")) { problems.push(`${name}: the id is lower case letters, numbers and hyphens`); return null; } if (ids.has(x.id)) { problems.push(`${name}: the id is used twice`); return null; } ids.add(x.id); return name; }; };
  const need = (name, v, what, max) => { const t = line(v, 400); if (!t) problems.push(`${name}: ${what} is missing`); else if (t.length > max) problems.push(`${name}: ${what} is at most ${max} characters`); else if (DASH.test(t)) problems.push(`${name}: ${what} uses a dash as a break. Write two sentences instead`); return t.slice(0, max); };
  const site = seen(l.sites, "Site");
  for (const x of g.sites || []) {
    const name = site(x); if (!name) continue;
    const s = { id: x.id, name: need(name, x.name, "the name", 60), address: need(name, x.address, "the address", 100), lat: +x.lat, lng: +x.lng, phase: need(name, x.phase, "the phase", 60), super: need(name, x.super, "the superintendent", 60) };
    if (!(s.lat >= -90 && s.lat <= 90 && s.lng >= -180 && s.lng <= 180) || x.lat == null || x.lng == null) problems.push(`${name}: lat and lng are the map position, as numbers`);
    if (x.architect) s.architect = line(x.architect, 80);
    // The last working day whose missing log the person asked the Site Reporter about, so the page asks once.
    if (isDay(x.logAsked)) s.logAsked = x.logAsked;
    l.sites.push(s);
  }
  const siteIds = new Set(l.sites.map((s) => s.id)), siteOf = (name, id) => { if (!siteIds.has(id)) problems.push(`${name}: the site ${id || "(none)"} is not on the list of sites`); return id; };
  const sheet = seen(l.sheets, "Sheet");
  for (const x of g.sheets || []) {
    const name = sheet(x); if (!name) continue;
    const s = { id: x.id, site: siteOf(name, x.site), number: need(name, x.number, "the sheet number", 12), title: need(name, x.title, "the title", 70), revs: [] };
    const revs = new Set();
    for (const r of x.revs || []) {
      const rn = `${name} rev ${r && r.rev}`;
      if (!r || !/^[A-Z0-9]{1,3}$/.test(r.rev || "") || revs.has(r.rev)) { problems.push(`${rn}: a revision is 1 to 3 capital letters or numbers, used once`); continue; }
      revs.add(r.rev);
      if (!isDay(r.date)) problems.push(`${rn}: the date is YYYY-MM-DD`);
      let bad = fileProblem(r.file, SHEET_FILE); if (bad) problems.push(`${rn}: the drawing ${r.file} ${bad}`);
      bad = fileProblem(r.notes, /\.(txt|md)$/i); if (bad) problems.push(`${rn}: the notes ${r.notes} ${bad}`);
      const rv = { rev: r.rev, date: r.date, file: r.file, notes: r.notes };
      // What changed in this revision, in one line; and, for a revision a person added on the page, the name of the
      // file they chose (the drawing shown stays the earlier one until the file itself is in the cabinet).
      if (line(r.what, 200)) { rv.what = line(r.what, 200); if (DASH.test(rv.what)) problems.push(`${rn}: what changed uses a dash as a break. Write two sentences instead`); }
      if (line(r.upload, 120)) rv.upload = line(r.upload, 120);
      s.revs.push(rv);
    }
    if (!s.revs.length) problems.push(`${name}: a sheet has at least one revision`);
    s.revs.sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.rev.localeCompare(b.rev));
    l.sheets.push(s);
  }
  const sheetById = new Map(l.sheets.map((s) => [s.id, s]));
  const onSheet = (name, x, o) => {
    const s = sheetById.get(x.sheet);
    if (!s) { problems.push(`${name}: the sheet ${x.sheet || "(none)"} is not in the plan index`); return; }
    if (s.site !== o.site) problems.push(`${name}: sheet ${s.number} belongs to another site`);
    o.sheet = s.id; o.rev = revOf(s, x.rev) ? (x.rev || revOf(s).rev) : (problems.push(`${name}: sheet ${s.number} has no revision ${x.rev}`), x.rev);
    if (x.pin != null) { if (pinOk(x.pin)) o.pin = pin(x.pin); else problems.push(`${name}: a pin is { x, y }, each from 0 to 1 across the sheet`); }
  };
  const rfi = seen(l.rfis, "RFI");
  for (const x of g.rfis || []) {
    const name = rfi(x); if (!name) continue;
    const o = { id: x.id, number: /^RFI-\d{3}$/.test(x.number || "") ? x.number : (problems.push(`${name}: the number is RFI- and three digits`), x.number), site: siteOf(name, x.site) };
    o.status = ["draft", "sent", "answered"].includes(x.status) ? x.status : "draft";
    // A question the person already sent about a sheet that is not in the plans is kept, never lost: it has no sheet,
    // only the sheet's name as they wrote it, and no quote to check. A draft still needs its sheet and quote.
    const loose = o.status !== "draft" && !x.sheet && line(x.sheetLabel, 40);
    if (loose) {
      o.sheet = null; o.sheetLabel = line(x.sheetLabel, 40); if (x.rev) o.rev = line(x.rev, 6);
      o.question = need(name, x.question, "the question", 600);
      if (line(x.quote, 300)) o.quote = line(x.quote, 300);
    } else {
      onSheet(name, x, o);
      o.question = need(name, x.question, "the question", 600);
      o.quote = need(name, x.quote, "the quote from the sheet", 300);
      if (o.quote && o.sheet) { const bad = quoteProblem(l, o.sheet, o.rev, o.quote); if (bad) problems.push(`${name}: ${bad}`); }
    }
    if (x.needBy != null && x.needBy !== "") o.needBy = isDay(x.needBy) ? x.needBy : (problems.push(`${name}: needBy is the day the answer is needed, YYYY-MM-DD`), x.needBy);
    o.drafted = isDay(x.drafted) ? x.drafted : (problems.push(`${name}: drafted is the day it was written, YYYY-MM-DD`), x.drafted);
    o.by = line(x.by || "Project Coordinator", 60);
    if (x.askedOn) o.askedOn = String(x.askedOn).slice(0, 30);
    if (x.from) o.from = line(x.from, 120);
    // A few words for the log's title column; without one the page shows the start of the question.
    if (line(x.title, 80)) { o.title = line(x.title, 80); if (DASH.test(o.title)) problems.push(`${name}: the title uses a dash as a break`); }
    // When the person asked for a follow-up on a question already sent (the card is in the chat; nothing is sent here).
    if (x.followAskedOn && o.status === "sent") o.followAskedOn = String(x.followAskedOn).slice(0, 30);
    if (o.status !== "draft") {
      if (!isDay(x.sentOn)) problems.push(`${name}: a sent question has sentOn, YYYY-MM-DD`);
      o.sentOn = x.sentOn; o.to = need(name, x.to, "who it was sent to", 80);
    }
    if (o.status === "answered") { o.answer = need(name, x.answer, "the answer", 1200); o.answeredOn = isDay(x.answeredOn) ? x.answeredOn : (problems.push(`${name}: answeredOn is YYYY-MM-DD`), x.answeredOn); if (x.answerFrom) o.answerFrom = line(x.answerFrom, 160); }
    if (x.hand && x.hand.question) { o.hand = { question: true }; if (x.handBy) o.handBy = line(x.handBy, 60); }
    l.rfis.push(o);
  }
  const punch = seen(l.punch, "Punch item");
  for (const x of g.punch || []) {
    const name = punch(x); if (!name) continue;
    const o = { id: x.id, site: siteOf(name, x.site) };
    onSheet(name, x, o);
    o.title = need(name, x.title, "the title", 80); o.where = need(name, x.where, "where it is", 80);
    o.trade = TRADES.includes(x.trade) ? x.trade : (problems.push(`${name}: the trade is one of ${TRADES.join(", ")}`), x.trade);
    if (x.photo) { const bad = fileProblem(x.photo, PHOTO); if (bad) problems.push(`${name}: the photo ${x.photo} ${bad}`); o.photo = x.photo; }
    o.opened = isDay(x.opened) ? x.opened : (problems.push(`${name}: opened is YYYY-MM-DD`), x.opened);
    o.by = line(x.by || "Project Coordinator", 60);
    if (x.due != null && x.due !== "") o.due = isDay(x.due) ? x.due : (problems.push(`${name}: due is the day it should be fixed by, YYYY-MM-DD`), x.due);
    if (line(x.sub, 60)) o.sub = line(x.sub, 60);
    o.status = x.status === "closed" ? "closed" : "open";
    if (o.status === "closed") { o.closedOn = isDay(x.closedOn) ? x.closedOn : today(); o.closedBy = line(x.closedBy || "you", 60); o.closedNote = need(name, x.closedNote, "the closing note", 200); }
    l.punch.push(o);
  }
  const log = seen(l.logs, "Daily log");
  for (const x of g.logs || []) {
    if (x && x.site && x.day && !x.id) x = Object.assign({}, x, { id: x.site + "-" + x.day });
    const name = log(x); if (!name) continue;
    const o = { id: x.id, site: siteOf(name, x.site), day: isDay(x.day) ? x.day : (problems.push(`${name}: the day is YYYY-MM-DD`), x.day) };
    if (o.id !== o.site + "-" + o.day) problems.push(`${name}: a log's id is its site and day, like ${o.site}-${o.day}`);
    o.crew = Number.isInteger(+x.crew) && +x.crew >= 0 && +x.crew <= 2000 && x.crew !== "" && x.crew != null ? +x.crew : (problems.push(`${name}: crew is how many people were on site, a whole number`), x.crew);
    o.weather = need(name, x.weather, "the weather", 60);
    o.work = need(name, x.work, "the work done", 280);
    o.delays = line(x.delays, 200); if (DASH.test(o.delays)) problems.push(`${name}: the delays use a dash as a break`);
    o.by = line(x.by || "Site Reporter", 60);
    if (x.from) o.from = line(x.from, 120);
    const hand = {}; for (const f of LOG_FIELDS) if (x.hand && x.hand[f]) hand[f] = true;
    if (Object.keys(hand).length) { o.hand = hand; o.handBy = line(x.handBy || "you", 60); }
    l.logs.push(o);
  }
  const insp = seen(l.inspections, "Inspection");
  for (const x of g.inspections || []) {
    const name = insp(x); if (!name) continue;
    const o = { id: x.id, site: siteOf(name, x.site), day: isDay(x.day) ? x.day : (problems.push(`${name}: the day is YYYY-MM-DD`), x.day), what: need(name, x.what, "what is inspected", 80), inspector: need(name, x.inspector, "the inspector", 60) };
    if (x.time) { if (TIME.test(x.time)) o.time = x.time; else problems.push(`${name}: the time is HH:MM`); }
    o.from = need(name, x.from, "where it came from (the calendar, the mail or the file)", 160);
    // The result a person (or the inspector's report) gave, and the re-inspection booked after a fail. `hand` marks an
    // inspection a person booked on the page: the calendar's list never replaces it.
    if (x.result != null && x.result !== "") {
      if (x.result === "pass" || x.result === "fail") { o.result = x.result; if (line(x.resultNote, 200)) o.resultNote = line(x.resultNote, 200); if (x.resultBy) o.resultBy = line(x.resultBy, 60); }
      else problems.push(`${name}: a result is pass or fail`);
    }
    if (x.reinspect) o.reinspect = String(x.reinspect).slice(0, 60);
    if (x.hand === true) o.hand = true;
    l.inspections.push(o);
  }
  const card = seen(l.cards, "Safety card");
  for (const x of g.cards || []) {
    const name = card(x); if (!name) continue;
    const o = { id: x.id, person: need(name, x.person, "the person", 60), crew: need(name, x.crew, "the crew", 60), card: need(name, x.card, "the card", 60), expires: isDay(x.expires) ? x.expires : (problems.push(`${name}: expires is YYYY-MM-DD`), x.expires) };
    if (x.site) o.site = siteOf(name, x.site);
    if (x.renewedOn) { o.renewedOn = isDay(x.renewedOn) ? x.renewedOn : today(); o.renewedBy = line(x.renewedBy || "you", 60); }
    if (x.askedOn) o.askedOn = String(x.askedOn).slice(0, 30);
    l.cards.push(o);
  }
  for (const i of l.inspections) if (i.reinspect && !l.inspections.some((x) => x.id === i.reinspect)) delete i.reinspect;
  l.logs.sort((a, b) => String(b.day).localeCompare(String(a.day)) || a.site.localeCompare(b.site));
  l.inspections.sort((a, b) => String(a.day).localeCompare(String(b.day)) || String(a.time || "").localeCompare(String(b.time || "")));
  l.cards.sort((a, b) => String(a.expires).localeCompare(String(b.expires)));
  return { l, problems, counts: counts(l) };
}

/** The numbers the page and the morning job both use. */
export function counts(l) {
  const n = today(), waiting = l.rfis.filter((r) => r.status === "sent").sort((a, b) => a.sentOn.localeCompare(b.sentOn));
  return {
    waiting: waiting.length,
    pastWeek: waiting.filter((r) => between(r.sentOn, n) > 7).length,
    oldest: waiting[0] ? waiting[0].id : null,
    drafts: l.rfis.filter((r) => r.status === "draft").length,
    openPunch: l.punch.filter((p) => p.status === "open").length,
    inspectionsThisWeek: l.inspections.filter((i) => i.day >= n && i.day <= addDays(n, 6)).length,
    cardsDue: l.cards.filter((c) => c.expires <= addDays(n, 30)).length,
  };
}

function commit(l) {
  if (damaged()) throw new Error(DAMAGED);
  // Every record is kept, however old: the page picks what each box shows, the file never loses a true record.
  const out = Object.assign({}, l, { updated: new Date().toISOString() });
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(out, null, 1) + "\n");
  fs.renameSync(tmp, FILE);
  return out;
}

const copy = (x) => JSON.parse(JSON.stringify(x));
/** Lays an agent's items over what is on disk now, by id. Fields a person changed by hand stay theirs. */
function merge(cur, incoming, list) {
  const next = copy(cur), kept = [];
  for (const g of (incoming && incoming[list]) || []) {
    if (!g || typeof g !== "object") continue;
    const id = g.id || (list === "logs" && g.site && g.day ? g.site + "-" + g.day : null);
    const e = next[list].find((x) => x.id === id);
    if (!e) { const n = Object.assign({}, g, { id }); delete n.hand; delete n.handBy; delete n.renewedOn; delete n.renewedBy; next[list].push(n); continue; }
    if (list === "logs") {
      const mine = e.hand || {};
      for (const f of LOG_FIELDS) if (mine[f] && g[f] != null && String(g[f]) !== String(e[f])) kept.push(`${e.id}: kept the ${f} ${e.handBy || "the person"} wrote`);
      const o = Object.assign({}, e, g, { id: e.id, hand: e.hand, handBy: e.handBy });
      for (const f of LOG_FIELDS) if (mine[f]) o[f] = e[f];
      // a log a person wrote on the page keeps saying so
      if (/^Page\b/.test(e.from || "")) { o.from = e.from; o.by = e.by; }
      Object.assign(e, o);
    } else if (list === "cards") {
      if (e.renewedOn && g.expires !== e.expires) kept.push(`${e.id}: kept the date ${e.renewedBy || "the person"} entered when they marked it renewed`);
      Object.assign(e, g, e.renewedOn ? { expires: e.expires, renewedOn: e.renewedOn, renewedBy: e.renewedBy } : {}, { askedOn: e.askedOn });
      if (!e.askedOn) delete e.askedOn;
    } else if (list === "punch") {
      if (e.status === "closed") { kept.push(`${e.id}: closed by ${e.closedBy}, left as it is`); continue; }
      Object.assign(e, g, { status: "open" });
    } else Object.assign(e, g);
  }
  return { next, kept };
}

/** The first save on the example the page shows: that example, with its days as shown and [DEMO] in its name,
    becomes the board on disk, and the change lands on it. A board that is already there is never written over. */
export function example(l) {
  if (fs.existsSync(FILE)) return { ok: true, l: current() };
  if (!l || l.sample !== true) return { ok: false, problems: ["Only the example is saved this way"] };
  const b = Object.assign({}, l, { business: line(l.business, 72).replace(/\s*\[DEMO\]/g, "") + " [DEMO]", fromPage: true });
  delete b.sample; delete b.note;
  return save(b);
}

/** Saves a board after a change, or says why not. */
export function save(l) {
  if (damaged()) return { ok: false, problems: [DAMAGED] };
  const b = build(l);
  if (b.problems.length) return { ok: false, problems: b.problems };
  return { ok: true, l: commit(b.l), counts: b.counts };
}

// ── The agents' commands. Every one prints JSON. ─────────────────────────────────────────────────────────────
const readArg = (v) => (v && v.startsWith("@") ? fs.readFileSync(path.resolve(v.slice(1)), "utf8") : v);
const out = (o) => console.log(JSON.stringify(o, null, 1));
const fail = (msg, more) => { out(Object.assign({ ok: false, error: msg }, more || {})); process.exitCode = 1; };
export const nextNumber = (l, site) => "RFI-" + String(1 + Math.max(0, ...l.rfis.filter((r) => r.site === site).map((r) => +r.number.slice(4) || 0))).padStart(3, "0");
function json(arg, key, cmd) {
  let v; try { v = JSON.parse(readArg(arg || "")); } catch { return null; }
  if (key && !Array.isArray(v && v[key])) return null;
  return v;
}
/** The example board: demo files carry [DEMO] in the business name. */
export const isExample = (l) => /\[DEMO\]/.test((l && l.business) || "");
const HELP = "Commands: show [site], own [\"Business name\"], sheets [site], notes <sheet-id> [rev], business \"Name\", sites @sites.json, plans @sheets.json, revision <sheet-id> --file <path> --notes <path> [--rev C] [--on YYYY-MM-DD] [--what \"...\"], rfi draft @rfi.json, rfi log @rfis.json, rfi sent <id> --to \"Firm\", rfi answered <id> --answer @answer.txt, punch add @punch.json, logs @logs.json, inspections @inspections.json, inspection result <id> pass|fail [--note \"...\"], inspection rebook <id> --day YYYY-MM-DD --time HH:MM [--from \"...\"], cards @cards.json";
/** The revision after this one: B after A, 3 after 2. Null when it cannot be named (after Z, or a mixed name). */
export function nextRev(rev) {
  if (/^[A-Y]$/.test(rev)) return String.fromCharCode(rev.charCodeAt(0) + 1);
  if (/^\d{1,2}$/.test(rev)) return String(+rev + 1);
  return null;
}
/** Records what the inspector said. Returns the problem, or null. */
export function inspectionResult(l, id, result, note, by) {
  const i = l.inspections.find((x) => x.id === id); if (!i) return "there is no inspection " + id;
  if (result !== "pass" && result !== "fail") return "a result is pass or fail";
  if (i.day > today()) return "that inspection has not happened yet";
  i.result = result; if (line(note, 200)) i.resultNote = line(note, 200); else delete i.resultNote;
  if (by) i.resultBy = line(by, 60);
  if (result === "pass") delete i.reinspect;
  return null;
}
/** Books the re-inspection of a failed one, as its own inspection. Returns { problem } or { id }. */
export function inspectionRebook(l, id, day, time, from, hand) {
  const i = l.inspections.find((x) => x.id === id); if (!i) return { problem: "there is no inspection " + id };
  if (i.result !== "fail") return { problem: "only a failed inspection gets a re-inspection" };
  if (!isDay(day) || day < today()) return { problem: "the re-inspection day is today or later, YYYY-MM-DD" };
  if (!TIME.test(time || "")) return { problem: "the time is HH:MM" };
  const old = i.reinspect && l.inspections.find((x) => x.id === i.reinspect);
  if (old && !old.result) { Object.assign(old, { day, time }); return { id: old.id }; }
  let n = 1; while (l.inspections.some((x) => x.id === `${i.id}-re${n}`.slice(-60))) n++;
  const nid = `${i.id}-re${n}`.slice(-60).replace(/^-+/, "");
  l.inspections.push(Object.assign({ id: nid, site: i.site, day, time, what: line(i.what.replace(/ \(re-inspection\)$/, "") + " (re-inspection)", 80), inspector: i.inspector, from: line(from, 160) }, hand ? { hand: true } : {}));
  i.reinspect = nid;
  return { id: nid };
}

const STEP = { draft: 0, sent: 1, answered: 2 };
/** The person's own RFI log (questions they already sent): each row is added or brought up to date by site and number.
 *  A row that breaks a rule is skipped and named; the others are saved. A status never goes back, and a question the
 *  person rewrote on the page stays theirs. */
function rfiLog(cur, arg) {
  const v = json(arg, "rfis");
  if (!v) return fail('Give the log as JSON: rfi log @rfis.json, shaped { "rfis": [{ number, site, sheet, rev, question, quote, status, sentOn, to, needBy?, answer?, answeredOn?, pin? }] }. A sheet not in the plans is kept by its name: sheet null, sheetLabel "A-301".');
  let next = copy(cur); const added = [], updated = [], skipped = [], kept = [];
  for (const g of v.rfis) {
    if (!g || typeof g !== "object") continue;
    const label = `${g.number || "(no number)"} on ${g.site || "(no site)"}`;
    if (!/^RFI-\d{3}$/.test(g.number || "")) { skipped.push(`${label}: the number is RFI- and three digits`); continue; }
    const trial = copy(next), e = trial.rfis.find((r) => r.site === g.site && r.number === g.number);
    const row = { site: g.site, sheet: g.sheet, rev: g.rev, question: g.question, quote: g.quote, status: STEP[g.status] != null ? g.status : "sent", sentOn: g.sentOn, to: g.to, from: g.from };
    // A sheet that is not in the plan index: the question is still tracked, under the sheet's name as written.
    if (!g.sheet || !next.sheets.some((s) => s.id === g.sheet)) {
      const named = String(g.sheetLabel || g.sheet || "").trim(), site = String(g.site || "");
      row.sheet = null; row.sheetLabel = (named.toLowerCase().startsWith(site.toLowerCase() + "-") ? named.slice(site.length + 1) : named).toUpperCase();
      if (!row.sheetLabel) { skipped.push(`${label}: no sheet named. Give the sheet as it is written (for example A-301)`); continue; }
      if (!row.quote) delete row.quote;
    }
    if (g.needBy != null && g.needBy !== "") row.needBy = g.needBy;
    if (g.pin) row.pin = g.pin;
    if (!row.from) delete row.from;
    if (row.status === "answered") Object.assign(row, { answer: g.answer, answeredOn: g.answeredOn }, g.answerFrom ? { answerFrom: g.answerFrom } : {});
    if (e) {
      if (STEP[e.status] > STEP[row.status]) { Object.assign(row, { status: e.status, sentOn: e.sentOn, to: e.to }); if (e.answer) Object.assign(row, { answer: e.answer, answeredOn: e.answeredOn, answerFrom: e.answerFrom }); }
      if (e.hand && e.hand.question && row.question !== e.question) { kept.push(`${e.number} on ${e.site}: kept the question ${e.handBy || "the person"} wrote`); row.question = e.question; }
      if (!row.pin && e.pin) row.pin = e.pin;
      Object.assign(e, row);
    } else trial.rfis.push(Object.assign({ id: "rfi-" + g.site + "-" + g.number.toLowerCase(), number: g.number, drafted: isDay(g.drafted) ? g.drafted : (isDay(g.sentOn) ? g.sentOn : today()), by: g.by || "You" }, row));
    const b = build(trial);
    if (b.problems.length) { skipped.push(`${label}: ${b.problems.join("; ")}`); continue; }
    next = trial; (e ? updated : added).push(label);
  }
  const r = save(next); if (!r.ok) return fail("Nothing was saved.", { problems: r.problems });
  out({ ok: true, saved: true, added, updated, skipped, kept, counts: r.counts, note: skipped.length ? "Skipped rows were not saved. Say which and why in your last words; do not invent what they lack." : undefined });
}

export function cli(argv) {
  const [cmd, ...rest] = argv;
  const bad = damaged(); if (bad) return fail(DAMAGED, { why: bad, note: "Read nothing from it and write nothing. Say so in your last words." });
  const cur = current();
  const opt = (name) => { const i = rest.indexOf("--" + name); return i >= 0 ? readArg(rest[i + 1]) : null; };
  const done = (l, extra) => { const r = save(l); if (!r.ok) return fail("Nothing was saved.", { problems: r.problems }); out(Object.assign({ ok: true, saved: true, counts: r.counts }, extra || {})); };
  if (cmd === "show") {
    const site = rest[0], pick = (list) => (site ? list.filter((x) => x.site === site) : list);
    // A source names a connection only when the record came through it, and a file as a file: "Mail: ..." says neither.
    const SRC = /^(Gmail|Outlook|Google Calendar|Outlook Calendar|Your Google Calendar|Google Drive|Drive|Dropbox|OneDrive|SharePoint|WhatsApp|Slack|Microsoft Teams|Telegram|Discord|Notion|File|Crew chat|Page)\b/;
    const fix = [].concat(cur.inspections.filter((i) => i.from && !SRC.test(i.from)).map((i) => `inspection ${i.id}: from "${i.from}"`),
      cur.rfis.filter((r) => r.answerFrom && !SRC.test(r.answerFrom)).map((r) => `${r.number} on ${r.site}: answerFrom "${r.answerFrom}"`),
      cur.rfis.filter((r) => r.from && !SRC.test(r.from)).map((r) => `${r.number} on ${r.site}: from "${r.from}"`),
      cur.logs.filter((l) => l.from && !SRC.test(l.from)).map((l) => `log ${l.id}: from "${l.from}"`));
    return out({ ok: true, today: today(), example: isExample(cur), business: cur.business, counts: counts(cur), sites: site ? cur.sites.filter((s) => s.id === site) : cur.sites, rfis: pick(cur.rfis), punch: pick(cur.punch).filter((p) => p.status === "open"), logs: pick(cur.logs).slice(0, 18), inspections: pick(cur.inspections), cards: cur.cards,
      ...(fix.length ? { fix, fixNote: "These do not name their true source. Save them again with from \"Gmail: <subject>\" (or another connection) only if they came through it, else \"File: incoming/<file name>\" or \"Drive: <file name>\"; for an answer use rfi answered <id> --from." } : {}),
      note: (isExample(cur) ? "This board is the made-up example. Run own first: it drops every example item, then add only what you found. " : "") + "A log field under hand, an RFI question under hand, a card with renewedOn, an inspection under hand or with a result, and a punch item, RFI or revision a person added on the page were changed by a person. The helper keeps them; leave them." });
  }
  if (cmd === "sheets") return out({ ok: true, sheets: cur.sheets.filter((s) => !rest[0] || s.site === rest[0]).map((s) => ({ id: s.id, site: s.site, number: s.number, title: s.title, current: revOf(s).rev, revs: s.revs })) });
  if (cmd === "notes") {
    const s = cur.sheets.find((x) => x.id === rest[0]), r = revOf(s, rest[1]);
    if (!r) return fail("No sheet " + rest[0] + (rest[1] ? " rev " + rest[1] : "") + ". Run sheets to see the ids.");
    return out({ ok: true, sheet: s.id, number: s.number, rev: r.rev, notes: notesOf(r.notes) || "" });
  }
  // The first real run: every example item goes, so the page never mixes the example with the person's own.
  if (cmd === "own") {
    if (!isExample(cur)) return out({ ok: true, saved: false, note: "The board is already the person's own. Nothing was dropped." });
    const next = EMPTY(); next.business = rest.join(" ").replace(/\[DEMO\]/g, "").trim();
    return done(next, { note: "Every example item is gone. Add only what you found in connected services, the person's own files or your own web search." });
  }
  if (cmd === "business") { if (!rest[0]) return fail('Give the name: business "Name"'); return done(Object.assign(copy(cur), { business: rest.join(" ") })); }
  if (cmd === "sites" || cmd === "plans" || cmd === "logs" || cmd === "cards") {
    const list = cmd === "plans" ? "sheets" : cmd, v = json(rest[0], list);
    if (!v) return fail(`Give them as JSON: ${cmd} @${cmd}.json, shaped { "${list}": [...] }`);
    if (cmd === "plans") { // a new revision joins the sheet's list; the older ones stay, as superseded
      const next = copy(cur);
      for (const g of v.sheets) {
        const e = next.sheets.find((x) => x.id === g.id);
        if (!e) next.sheets.push(g);
        else { Object.assign(e, { title: g.title || e.title, number: g.number || e.number }); for (const r of g.revs || []) { const i = e.revs.findIndex((x) => x.rev === r.rev); if (i >= 0) e.revs[i] = r; else e.revs.push(r); } }
      }
      return done(next);
    }
    const m = merge(cur, v, list);
    return done(m.next, { kept: m.kept });
  }
  if (cmd === "inspections") {
    const v = json(rest[0], "inspections"); if (!v) return fail('Give them as JSON: inspections @inspections.json, shaped { "inspections": [...] }');
    // The calendar is the source: the coming inspections are replaced, the past ones stay.
    // An inspection a person booked on the page (hand) stays, and so does a result already recorded, by id.
    const n = today(), next = copy(cur), mine = cur.inspections.filter((i) => i.day >= n && i.hand), kept = [];
    const coming = v.inspections.filter((i) => i && i.day >= n && !mine.some((m) => m.id === i.id)).map((i) => {
      const e = cur.inspections.find((x) => x.id === i.id);
      if (e && (e.result || e.reinspect)) { kept.push(`${e.id}: kept its result`); return Object.assign({}, i, { result: e.result, resultNote: e.resultNote, resultBy: e.resultBy, reinspect: e.reinspect }); }
      return i;
    });
    if (mine.length) kept.push(...mine.map((m) => `${m.id}: booked on the page, left as it is`));
    next.inspections = cur.inspections.filter((i) => i.day < n).concat(coming, mine);
    return done(next, { kept });
  }
  if (cmd === "inspection") {
    const [sub, id] = rest, next = copy(cur);
    if (sub === "result") {
      const bad = inspectionResult(next, id, rest[2], opt("note"), "Project Coordinator"); if (bad) return fail("Nothing was saved: " + bad + ".");
      return done(next, { note: "Record a result only from the inspector's own report or the person's message." });
    }
    if (sub === "rebook") {
      const r = inspectionRebook(next, id, opt("day"), opt("time"), opt("from") || "", false); if (r.problem) return fail("Nothing was saved: " + r.problem + ".");
      return done(next, { inspection: r.id });
    }
    return fail('inspection result <id> pass|fail [--note "..."], or inspection rebook <id> --day YYYY-MM-DD --time HH:MM --from "Google Calendar: <event>"');
  }
  // A new revision of a sheet already in the plans: the drawing and its notes are files in the cabinet.
  if (cmd === "revision") {
    const next = copy(cur), s = next.sheets.find((x) => x.id === rest[0]); if (!s) return fail("No sheet " + rest[0] + ". Run sheets to see the ids.");
    const rev = opt("rev") || nextRev(revOf(s).rev); if (!rev) return fail("Name the revision: --rev C");
    if (s.revs.some((r) => r.rev === rev)) return fail(`${s.number} already has rev ${rev}.`);
    s.revs.push({ rev, date: isDay(opt("on")) ? opt("on") : today(), file: opt("file"), notes: opt("notes"), what: opt("what") || undefined });
    return done(next, { sheet: s.id, rev });
  }
  if (cmd === "punch" && rest[0] === "add") {
    const v = json(rest[1], "punch"); if (!v) return fail('Give them as JSON: punch add @punch.json, shaped { "punch": [...] }');
    const m = merge(cur, { punch: v.punch.map((p) => Object.assign({ opened: today(), status: "open" }, p, { status: "open" })) }, "punch");
    return done(m.next, { kept: m.kept });
  }
  if (cmd === "rfi") {
    const [sub, a1] = rest;
    if (sub === "draft") {
      const v = json(a1); if (!v || typeof v !== "object") return fail('Give the question as JSON: rfi draft @rfi.json, shaped { "site", "sheet", "rev"?, "title"?, "question", "quote", "pin"? }');
      const next = copy(cur), e = v.id && next.rfis.find((r) => r.id === v.id);
      if (e && e.status !== "draft") return fail(`${e.number} was already sent. Write a new question instead.`);
      if (v.quote) { const bad = quoteProblem(next, v.sheet || (e && e.sheet), v.rev || (e && e.rev), v.quote); if (bad) return fail("Nothing was saved: " + bad + "."); }
      const kept = [];
      if (e) {
        if (e.hand && e.hand.question && v.question && v.question !== e.question) kept.push(`${e.number}: kept the question ${e.handBy || "the person"} wrote`);
        Object.assign(e, v, { id: e.id, number: e.number, status: "draft", question: e.hand && e.hand.question ? e.question : v.question || e.question, hand: e.hand, handBy: e.handBy });
      } else {
        const site = v.site || (cur.sheets.find((s) => s.id === v.sheet) || {}).site;
        const id = "rfi-" + site + "-" + Date.now().toString(36);
        next.rfis.push({ id, number: nextNumber(cur, site), site, sheet: v.sheet, rev: v.rev, title: v.title, question: v.question, quote: v.quote, pin: v.pin, status: "draft", drafted: today(), by: v.by || "Project Coordinator" });
      }
      const r = save(next); if (!r.ok) return fail("Nothing was saved.", { problems: r.problems });
      const saved = e ? r.l.rfis.find((x) => x.id === e.id) : r.l.rfis[r.l.rfis.length - 1];
      return out({ ok: true, saved: true, rfi: saved, kept, note: "It is a draft. The person presses Send on its draft on the page, which asks you in the chat; you send it only after they say yes in the chat." });
    }
    if (sub === "log") return rfiLog(cur, a1);
    // A number is only unique within a site, so a bare number that two sites use names neither.
    const next = copy(cur), site = opt("site"), hits = next.rfis.filter((r) => r.id === a1 || (r.number === a1 && (!site || r.site === site)));
    if (hits.length > 1) return fail(`${a1} is used on ${hits.map((r) => r.site).join(" and ")}. Give its id, or add --site <site>.`);
    const e = hits[0];
    if (!e) return fail("No RFI " + a1 + ". Run show to see the ids.");
    if (sub === "sent") {
      if (e.status !== "draft") return fail(`${e.number} is already marked sent.`);
      const to = opt("to"); if (!to) return fail('Say who it went to: rfi sent <id> --to "Firm"');
      Object.assign(e, { status: "sent", sentOn: isDay(opt("on")) ? opt("on") : today(), to });
      return done(next, { note: `${e.number} is marked sent. Only mark it after the person said yes and the mail went out.` });
    }
    if (sub === "answered") {
      if (e.status === "answered") {
        // The same answer again changes nothing; only a truer source for it (--from) is taken.
        const from = opt("from") ? line(opt("from"), 160) : null;
        if (from && from !== e.answerFrom) { e.answerFrom = from; return done(next, { note: `${e.number}: only where its answer came from was corrected.` }); }
        return out({ ok: true, saved: false, note: `${e.number} already has its answer from ${e.answeredOn}. Nothing changed; a forward or a copy of the same answer is not a new one.` });
      }
      if (e.status !== "sent") return fail(`${e.number} has not been sent, so it has no answer yet.`);
      const answer = opt("answer"); if (!answer || !answer.trim()) return fail("Give the architect's answer: rfi answered <id> --answer @answer.txt");
      Object.assign(e, { status: "answered", answer: text(answer, 1200), answeredOn: isDay(opt("on")) ? opt("on") : today() }, opt("from") ? { answerFrom: line(opt("from"), 160) } : {});
      return done(next);
    }
  }
  fail(HELP);
}
