// The Brain's helper. Two doors use it: node brain/brain.mjs (the agent) and brain/server/main.mjs (what the
// owner does by hand on the page). It keeps brain/data/latest.json, the small index the Ask box reads:
//   answers  saved question and answer pairs, each with the file it came from and the words quoted
//   staff    questions staff asked in a chat or by email, each with a drafted answer and its source
//   gaps     what no source answers, and places where two sources disagree
//   notes    team answers: short answers the owner or an editor typed on the page, each with who added or changed
//            it and when (written on the page only; the agent never changes them)
//   sources  what was read, with counts
//   asked    a log of every question staff asked, each with a topic and the message quoted from its file, and
//            who answered it in the thread when someone did (their words quoted too)
//   changes  rules a newer source replaced: the old and the new words quoted, and the answers that used the old
//   sheets   a starter sheet per role: day-one kit, rules, who to call, first week. Every line quoted
//   roles    the roles the files name, each quoted, offered when the owner makes a starter sheet
//   settings the owner's settings. Written on the page only
//   edits    the team's changes on the page, newest last: who, when, what, and the answers, notes, gaps and rule
//            changes as they were before and after, so any of them can be undone. Written on the page only
//   asks     questions typed into the page's ask bar: who asked (from Cabinet, not the page) and what it found
//   checks   the last five texts the team checked against the rules (Check it against our rules): the text, who, when,
//            and the findings, each the pasted words beside the rule's checked quote. Brain may add findings to one
//   flags    "This is wrong": anyone flags a saved answer with one line; it waits in Needs your call until someone with
//            edit access says Still true, changes it or removes it. Staff who reply "that's wrong" in a chat are a flag
//            too, put by Brain with their message quoted
//   sites    the company's customers and sites, each with other names (aliases) and the files the team linked or
//            unlinked. The helper builds a view of each from the files (siteViews): every line quoted
//   rights   documents someone read again and said are still right: the file, who and when. Written on the page only
//   fixes    who was told an answer before it was corrected: the old and the new words, a drafted message, and each
//            person with where they were told and whether they know by now. Worked out here when an answer changes
//   docs     every text file Brain can quote: its title, what kind it is, the date written in it, and how many saved
//            answers stand on it. Worked out here on every write, never given
//   private  files and folders only managers see, or only the owner (level "owner"). An answer can be managers-only too
//   held     new documents nobody has shared with staff yet. One that looks personal (pay, a warning letter) says why,
//            and only the owner sees it. A file that is private, or held after it was added on the page, is kept in
//            brain/.data/private/, where the people a cabinet is shared with cannot open it. Its path here stays the same
// Managers are the people Cabinet gives edit access (the owner and editors); staff are viewers and anyone asking in
// a chat or by email. The whole index is kept in brain/.data/full.json, which Cabinet never hands to a page (a hidden
// folder). brain/data/latest.json is the staff copy: nothing managers-only is in it. The page's server hands managers
// the whole index and staff the copy, and a staff question about a managers-only answer gets only "That one is for
// managers. Ask <the owner>."
// The helper works out the numbers the page shows (stats, what each source answered, files never used).
// A quote must be found, word for word, in the file it names, or the helper refuses it. So nothing on the
// page can be made up.
//
//   node brain/brain.mjs                 what is there now, and today's date (safe on an empty cabinet)
//   node brain/brain.mjs find <words>    saved answers and the owner's notes that match a question
//   node brain/brain.mjs find --staff <words>  the same, for a staff member: a managers-only answer prints only who to ask
//   node brain/brain.mjs site <name>     a customer or site: how to get in, the rules there, the files, open flags
//   node brain/brain.mjs check           saved answers whose quote is no longer in its file
//   node brain/brain.mjs show <list> [id]  a list of the whole index as JSON: staff, asked, asks, gaps, checks, answers
//   node brain/brain.mjs compare <old> <new>  the lines two versions of a list or price file say differently
//   node brain/brain.mjs compare <file>       the same, for a copy keep has just replaced: the earlier copy against it
//   node brain/brain.mjs check <file>    a text checked against the saved rules: what clashes, matches or is out of date
//   node brain/brain.mjs changes         open rule changes, and answers waiting to be redone
//   node brain/brain.mjs who <gap id>    the colleague who probably knows, with what shows it
//   node brain/brain.mjs put @file.json  add or change answers, staff, gaps, sources, asked, changes, sheets and roles;
//                                        keeps hand changes
//   node brain/brain.mjs own             clears the made-up example company out of the index, before the company's own
//                                        material is saved. Does nothing to an index that is already the company's own
//   node brain/brain.mjs questions [days]  every message of the last days (seven) in the chat and mail files that asks
//                                        something: NEW ones, with what colleagues wrote next, and how many are saved
//   node brain/brain.mjs keep <service> [--id <id>] <file>...   a copy of a file from a connected account under read/<service>/,
//                                        made by the helper so its words are the file's own: text as it is, a Word file's
//                                        text, a PDF's text when it can be read out. The same text under two names is kept once.
//                                        A download needs --id before it: the document's id or link in the account
//                                        --date YYYY-MM-DD: the day the account says the file was last changed
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const fromEnv = process.env.CABINET_APP_DIR;
export const appDir = fromEnv && path.isAbsolute(fromEnv) ? fromEnv : path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const root = path.dirname(appDir);
export const appName = path.basename(appDir);
export const latestFile = path.join(appDir, "data", "latest.json");
export const fullFile = path.join(appDir, ".data", "full.json");
export const notesFile = path.join(root, "notes.md");

const ID = /^[a-z0-9][a-z0-9-]{1,70}$/;
const WHERE = ["slack", "whatsapp", "email", "other"];
// Only what is finished is ever let go to save space, the oldest first. Answers, team answers, access marks, customers
// and anything still open are never dropped.
const MAX = { staff: 200, gaps: 200, sources: 200, asked: 2000, changes: 100, roles: 30, edits: 300, asks: 2000, checks: 5, flags: 300, fixes: 200 };
const trim = (list, max, live) => { let over = list.length - max; return over <= 0 ? list : list.filter((x) => live(x) || !(over-- > 0)); };
const LISTS = ["answers", "staff", "gaps", "notes", "sources", "asked", "changes", "sheets", "roles", "edits", "asks", "checks", "flags", "sites", "private", "rights", "fixes", "held"];

// The made-up example company: its name starts with [DEMO]. Its files carry [DEMO] in their name or their title.
export const isExample = (l) => /^\[DEMO\]/.test(String((l && l.company) || ""));
export const demoFile = (rel, text) => /\[DEMO\]/.test(rel) || /\[DEMO\]/.test(String(text || "").slice(0, 300));
// While a company's own index is being built, an example file is never a source. Everywhere else it may be.
let demoOk = true;

// The example company's documents ship as one file, so a new cabinet holds no made-up files among its own.
let demoDocs = null;
const demoText = (rel) => { if (!demoDocs) demoDocs = readJson(path.join(appDir, "data", "EXAMPLE-docs.json")) || {}; return Object.hasOwn(demoDocs, rel) ? demoDocs[rel] : null; };
const demoPaths = () => { demoText(""); return Object.keys(demoDocs); };
export function readJson(file) { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } }
const count = (s) => (String(s || "").trim().match(/\S+/g) || []).length;
// One line, a sane length, and no dash used as a sentence break. A range keeps its dash, as a plain one: 9-5, Mon-Fri.
const DAYISH = "(?:mon|tue|wed|thu|fri|sat|sun|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?", RANGE = new RegExp("(\\d\\s?(?:am|pm|%)?|\\b" + DAYISH + ")\\s?(?:[\\u2013\\u2014]|(?<=\\s)-(?=\\s))\\s?(?=[$\\u20ac\\u00a3]?\\d|" + DAYISH + "(?![a-z]))", "gi");
export const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").replace(RANGE, (m, a) => a.trimEnd() + "-").replace(/(?<=\p{L})\u2013(?=\p{L})/gu, "-").replace(/\s[\u2013\u2014]\s|\s-\s/g, ", ").replace(/[\u2013\u2014]/g, ", ").trim().slice(0, max || 400);
const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
// An id made from words. Words this alphabet cannot spell, or a long question cut short, get a stamp of the whole of them, so two are never one.
const idText = (s) => { const t = String(s || ""), short = slug(t), whole = t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""); return short === whole && !/(?![a-z])\p{L}/iu.test(t) ? short : (short.slice(0, 50).replace(/-+$/, "") || "x") + "-" + crypto.createHash("sha1").update(plain(t)).digest("hex").slice(0, 8); };
export const now = () => new Date().toISOString();
export function empty() { const l = { schema: 2, company: "", generatedAt: null, readAt: null }; for (const k of LISTS) l[k] = []; l.settings = {}; l.docs = []; return l; }
// The saved index, or undefined when the file is not there. A file that is there and cannot be read (cut short,
// not JSON, a list that is not a list) throws: nothing may be written over it, or what it held would be lost.
function readIndex(file) {
  let raw; try { raw = fs.readFileSync(file, "utf8"); } catch (e) { if (e && e.code === "ENOENT") return undefined; throw unreadable(file); }
  let l; try { l = JSON.parse(raw); } catch { throw unreadable(file); }
  if (!l || typeof l !== "object" || Array.isArray(l) || LISTS.some((k) => l[k] !== undefined && !(Array.isArray(l[k]) && l[k].every((r) => r && typeof r === "object" && !Array.isArray(r))))) throw unreadable(file);
  return l;
}
function unreadable(file) { const e = new Error(`the saved answers (${path.relative(root, file)}) cannot be read, so nothing was changed. The file is kept as it is. Reload the page, and if it stays, put back an earlier copy of that file`); e.code = "unreadable-index"; return e; }
// ── One writer at a time. The page's server and the agent's commands are separate processes: each takes the lock before it
// reads the index and lets go after it wrote, so neither writes an older copy over the other's change. ──
const lockFile = path.join(appDir, ".data", "lock"), LOCK_OLD = 120000;
let lockMine = null;
export function lock(wait = 10000) {
  if (lockMine) return;
  fs.mkdirSync(path.dirname(lockFile), { recursive: true });
  const mine = `${process.pid} ${os.hostname()} ${crypto.randomUUID()}`, end = Date.now() + wait;
  for (;;) {
    try { fs.writeFileSync(lockFile, mine, { flag: "wx" }); break; } catch (e) { if (!e || e.code !== "EEXIST") throw e; }
    // Left behind by a process that is gone: it is moved aside, and put back if it turns out to be somebody's new one.
    const left = leftBehind();
    if (left != null) { const aside = `${lockFile}.${crypto.randomUUID()}`; try { fs.renameSync(lockFile, aside); if (fs.readFileSync(aside, "utf8") !== left) try { fs.linkSync(aside, lockFile); } catch { } fs.unlinkSync(aside); } catch { } continue; }
    if (Date.now() > end) { const e = new Error("the answers are being saved by something else right now, so nothing was changed. Try again in a moment"); e.code = "busy"; throw e; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40);
  }
  lockMine = mine;
  try { mend(); } catch (e) { unlock(); throw e; }
}
export function unlock() { if (!lockMine) return; try { if (fs.readFileSync(lockFile, "utf8") === lockMine) fs.unlinkSync(lockFile); } catch { } lockMine = null; }
function leftBehind() {
  try {
    const t = fs.readFileSync(lockFile, "utf8"), [pid, host] = t.split(" "); if (Date.now() - fs.statSync(lockFile).mtimeMs > LOCK_OLD) return t;
    if (!t || host !== os.hostname()) return null;
    try { process.kill(+pid, 0); return null; } catch (e) { return e && e.code === "ESRCH" ? t : null; }
  } catch { return null; }
}
// A save that stopped between its two files is finished here: the staff copy carries the stamp of the index it was made from.
export function mend() {
  if (!fs.existsSync(fullFile)) return;
  const l = current(), s = readJson(latestFile); if (!s || s.generatedAt !== l.generatedAt) stage(latestFile, viewFor(l))();
}
// Writes a file beside its place. What it returns puts it there in one step.
function stage(file, v) { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(v) + "\n"); return () => fs.renameSync(tmp, file); }

// A new cabinet shows the shipped example until the first read. The first save by hand stores that example as the
// index (it is the made-up company, so the next read clears it with own), then the save is applied. Never over a file.
export function seedExample() {
  if (fs.existsSync(fullFile) || fs.existsSync(latestFile)) return;
  try { fs.copyFileSync(path.join(appDir, "data", "EXAMPLE-latest.json"), latestFile, fs.constants.COPYFILE_EXCL); } catch { }
}
export function current() {
  // The whole index when there is one. The staff copy stands in only when the whole index was never written.
  let l = readIndex(fullFile); if (l === undefined) l = readIndex(latestFile); if (l === undefined) l = empty();
  for (const k of LISTS) if (!Array.isArray(l[k])) l[k] = [];
  if (!l.settings || typeof l.settings !== "object") l.settings = {};
  // WhatsApp answers are copied by a person, never sent: an old "answer on its own" switch is dropped.
  delete l.settings.auto;
  return l;
}

// ── Matching a typed question to a saved one. build.js copies this block into the page, so both always agree. ──
// <match>
const STOP = new Set("a an the is are was do does did i we you our us my me to of for in on at it and or be can what whats how when where who which much many need needs have has get if with that this there about from will should each both per".split(" "));
export function tokens(s) {
  return [...new Set(String(s || "").toLowerCase().replace(/(\d),(?=\d{3})/g, "$1").replace(/[^\p{L}\p{M}\p{N}.]+/gu, " ").split(" ").map((w) => w.replace(/^\.+|\.+$/g, "")).filter((w) => w && !STOP.has(w)).map((w) => w.length > 3 ? w.replace(/(ing|es|ed|s|e)$/, "") : w))];
}
const isNum = (w) => /^\d/.test(w), asksOf = (item) => [item.q].concat(item.also || []);
// Close enough to suggest, never enough to answer: "hols" and "holiday", or one letter wrong in a longer word.
function akin(a, b) {
  if (isNum(a) || isNum(b)) return false; const [x, y] = a.length <= b.length ? [a, b] : [b, a]; if (x.length > 2 && y.startsWith(x)) return true;
  if (x.length < 5 || y.length - x.length > 1) return false; let i = 0; while (i < x.length && x[i] === y[i]) i++; return x.slice(i + 1) === y.slice(i + 1) || x.slice(i) === y.slice(i + 1);
}
const alike = (a, b, loose) => { const both = a.filter((w) => b.includes(w) || (loose && b.some((v) => akin(w, v)))).length; return a.length && b.length ? (2 * both) / (a.length + b.length) : 0; };
export function score(q, item, loose) { const a = tokens(q); return Math.max(0, ...asksOf(item).map((p) => alike(a, tokens(p), loose))); }
export const GOOD = 0.6;
// How surely a saved answer (its words in text) answers a question, or 0. A question about $950 is never the one about
// $650, and a plain yes or no is given only to nearly the same question with the same amounts.
export function sure(q, item) {
  const a = tokens(q), n = a.filter(isNum), yes = /^\W*(yes|no)\b/i.test(item.text || ""); let best = 0;
  for (const p of asksOf(item)) {
    const b = tokens(p), m = b.filter(isNum), s = alike(a, b);
    if (n.length && m.length && !n.every((w) => m.includes(w))) continue;
    if (yes && (s < 0.8 || n.length !== m.length)) continue;
    if (s >= GOOD) best = Math.max(best, s);
  }
  return best;
}
// "Lockout and lost key, how much for each?" asks two things.
export const parts = (q) => String(q).split(/[?;]\s*|,\s+(?=(?:and\s+)?(?:how|what|who|when|where|which|why|can|do|does|is|are)\b)|\s+(?:and|plus|also)\s+/i).map((t) => t.replace(/^[\s,.]+|[\s,.]+$/g, "")).filter((t) => tokens(t).length);
// Looks a question up in items ({ q, also, text, quotes }). hit: the one that answers it. which: several could be meant.
// rows: it asks more than one thing, each with its hit or none. near: the closest ones, to offer when nothing answers it.
export function lookup(items, q) {
  const near = (t) => items.map((p) => [p, score(t, p, true)]).filter((x) => x[1] >= 0.3).sort((x, y) => y[1] - x[1]).slice(0, 3).map((x) => x[0]);
  const one = (t) => {
    const w = tokens(t);
    if (w.length === 1) { const l = items.filter((p) => asksOf(p).some((x) => tokens(x).includes(w[0]))); return l.length === 1 ? { hit: l[0], s: 0 } : l.length ? { which: l.sort((x, y) => score(t, y) - score(t, x)).slice(0, 5) } : {}; }
    const l = items.map((p) => [p, sure(t, p)]).filter((x) => x[1]).sort((x, y) => y[1] - x[1]); return l.length ? { hit: l[0][0], s: l[0][1] } : {};
  };
  const says = (p, t) => { const b = tokens([...asksOf(p), p.text, ...(p.quotes || [])].join(" ")); return tokens(t).every((w) => b.includes(w)); };
  const all = one(q), ps = parts(q);
  if (ps.length > 1 && !(all.s >= 0.9)) {
    const rows = ps.map((t) => { const o = one(t); return { q: t, hit: all.hit && says(all.hit, t) ? all.hit : o.hit || null, near: o.which || null }; });
    if (all.hit && !rows.some((x) => x.hit)) rows.slice().sort((x, y) => score(y.q, all.hit) - score(x.q, all.hit))[0].hit = all.hit;
    if (rows.every((x) => x.hit && x.hit === rows[0].hit)) return { hit: rows[0].hit, near: [] };
    if (rows.some((x) => x.hit)) return { rows: rows.map((x) => ({ q: x.q, hit: x.hit, near: x.hit ? [] : x.near || near(x.q) })), near: [] };
  }
  return all.hit ? { hit: all.hit, near: [] } : all.which ? { which: all.which, near: [] } : { near: near(q) };
}
// The readable copy of an added PDF or Word file, and the file itself, are one document.
export const canon = (p) => { const m = /^read\/files\/(.+\.(?:pdf|docx))\.md$/i.exec(p || ""); return m ? "files/" + m[1] : p || ""; };
// </match>
// The saved answers as lookup reads them. A correction stands in for its answer.
export const itemsOf = (l) => l.answers.map((a) => { const n = a.note && l.notes.find((x) => x.id === a.note); return { id: a.id, q: a.q, also: a.also, text: n ? n.text : a.a, quotes: a.sources.map((x) => x.quote).filter(Boolean) }; })
  .concat(l.notes.filter((n) => !n.answer).map((n) => ({ id: n.id, q: n.q, text: n.text, quotes: n.from ? [n.from.quote] : [] })));
export function find(l, q) {
  const rows = [];
  for (const n of l.notes) rows.push({ kind: "note", score: score(q, n), item: n });
  for (const a of l.answers) rows.push({ kind: "answer", score: score(q, a), item: a });
  return rows.filter((r) => r.score >= 0.34).sort((x, y) => y.score - x.score || (x.kind === "note" ? -1 : 1)).slice(0, 5);
}

// ── Where a file really is. A private one sits in brain/.data/private/ under the same path; everything else asks here. ──
export const vault = path.join(appDir, ".data", "private");
export const at = (rel) => { const v = path.join(vault, rel); return fs.existsSync(v) ? v : path.join(root, rel); };
const stat = (rel) => { try { return fs.statSync(at(rel)); } catch { return null; } };
const ls = (rel) => { const m = new Map(); for (const b of [root, vault]) try { for (const e of fs.readdirSync(path.join(b, rel), { withFileTypes: true })) if (!m.has(e.name)) m.set(e.name, e); } catch { } return [...m.values()]; };

// One spelling for a path, whatever way it was given: files\\pay.md and files/./pay.md are files/pay.md.
export const norm = (p) => path.posix.normalize(String(p || "").replace(/\\/g, "/")).replace(/^\/+/, "");

// ── Sources: a file in this cabinet and the words quoted from it. ───────────────────────────────
const plain = (s) => String(s || "").toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[*_`>#|]/g, " ").replace(/\s+/g, " ").trim();
// Words found whole: "5 days" is not in "15 days", "200" is not in "1,200" and "3 days" is not in "2-3 days". Scripts that put
// no spaces between words are found anywhere.
const NOSPACE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u, WORDCH = /[\p{L}\p{N}]/u;
const cutsInto = (x, y) => WORDCH.test(x) && WORDCH.test(y) && !NOSPACE.test(x) && !NOSPACE.test(y);
function holds(text, q) {
  if (!q) return true;
  for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + 1)) {
    const a = [...text.slice(Math.max(0, i - 3), i)], z = text.slice(i + q.length, i + q.length + 2), first = [...q.slice(0, 2)][0], last = [...q.slice(-2)].pop();
    if (a.length && cutsInto(a[a.length - 1], first) || z && cutsInto(last, [...z][0])) continue;
    if (/^\d/.test(q) && /\d[.,:/\u2013-]$/.test(a.join("")) || /\d$/.test(q) && /^[.,:/\u2013-]\d/.test(z)) continue;
    return true;
  }
  return false;
}
// A file's title as a person would name it: an email's subject, a page's first heading or its title line,
// a chat month as "<chat>, <Month YYYY>". The file name only when there is nothing better.
function titleIn(rel) {
  const parts = rel.split("/"), last = parts[parts.length - 1];
  const name = /^index\.md$/i.test(last) && parts.length > 1 ? parts[parts.length - 2] : last.replace(/\.[a-z0-9]+$/i, "");
  let text = ""; try { text = (AUDIO.test(rel) ? "" : decode(fs.readFileSync(at(rel))) || "").slice(0, 4000); } catch { text = demoText(rel) || ""; }
  const pick = (re) => { const m = re.exec(text); return m ? m[1].replace(/^["']|["']$/g, "").trim() : ""; };
  const month = /^(\d{4})-(\d\d)$/.exec(name);
  const monthName = month ? new Date(+month[1], +month[2] - 1, 15).toLocaleDateString("en-US", { month: "long", year: "numeric" }) : "";
  let t = /\.eml$/i.test(last) ? pick(/^Subject:\s*(.+)$/im) : pick(/^title:\s*(.+)$/im) || pick(/^#\s+(.+)$/m);
  if (month && t && !t.includes(monthName.split(" ")[0])) t = t + ", " + monthName;
  if (!t) t = month && parts.length > 1 ? parts[parts.length - 2] + ", " + monthName : name;
  return t.slice(0, 90);
}
// The text of a file that may be a source: inside this cabinet, not hidden, not the Brain's own, text, under 2 MB.
// While an index is built each file is read once (SNAP): a long document is quoted many times, and it does not change under us.
let SNAP = null;
const snap = (rel) => { let s = SNAP && SNAP.get(rel); if (!s) { s = {}; if (SNAP) SNAP.set(rel, s); } return s; };
export function sourceText(given) { const rel = norm(given), s = snap(rel); return "text" in s ? s.text : (s.text = readText(rel)); }
const plainOf = (rel) => { const s = snap(rel); return "plain" in s ? s.plain : (s.plain = plain(sourceText(rel))); };
const titleOf = (rel) => { const s = snap(rel); return "title" in s ? s.title : (s.title = titleIn(rel)); };
// The words of a text file: UTF-8, what Excel and Notepad call Unicode, or an older Windows file. Null when it is not text.
export function decode(buf) {
  const as = (name, fatal) => { try { return new TextDecoder(name, { fatal }).decode(buf); } catch { return null; } };
  if (buf[0] === 0xff && buf[1] === 0xfe) return as("utf-16le", true); if (buf[0] === 0xfe && buf[1] === 0xff) return as("utf-16be", true);
  return buf.includes(0) ? null : as("utf-8", true) ?? as("windows-1252", false);
}
function readText(rel) {
  if (!rel || rel.startsWith("..") || rel.split("/").some((p) => p.startsWith(".")) || rel.startsWith(appName + "/")) return null;
  try { const f = at(rel), st = fs.statSync(f); if (!st.isFile() || st.size > 2 * 1024 * 1024) return null; return decode(fs.readFileSync(f)); }
  catch { return demoText(rel); }
}
// Returns { path, quote, title } or a string saying what is wrong.
export function source(s) {
  if (!s || typeof s !== "object") return "a source needs a path and a quote";
  const rel = norm(s.path);
  const quote = String(s.quote == null ? "" : s.quote).replace(/\s+/g, " ").trim();
  if (!rel || rel.startsWith("..") || rel.split("/").some((p) => p.startsWith("."))) return `"${s.path}" is not a file in this cabinet`;
  if (rel.startsWith(appName + "/")) return `"${rel}" is the Brain's own file, not a source`;
  if (!quote) return `the source ${rel} has no quote`;
  if (count(quote) > 40) return `the quote from ${rel} is over 40 words. Quote the one or two sentences that answer`;
  const text = sourceText(rel);
  if (text == null) return `${rel} is not a text file in this cabinet (keep what you read from an account under read/ first: node brain/brain.mjs keep)`;
  if (!demoOk && demoFile(rel, text)) return `${rel} belongs to the made-up example company, not to this one. Leave it out`;
  if (!holds(plainOf(rel), plain(quote))) return `these words are not in ${rel}: "${quote.slice(0, 80)}". Copy the quote exactly`;
  const out = { path: rel, quote, title: line(s.title, 80) || titleOf(rel) };
  if (s.date && /^\d{4}-\d\d-\d\d/.test(String(s.date))) out.date = String(s.date).slice(0, 10);
  return out;
}
function sourcesOf(list, min, label, problems, notes) {
  const out = [];
  for (const s of Array.isArray(list) ? list.slice(0, 3) : []) {
    if (s && s.note) { if (notes.some((n) => n.id === s.note)) out.push({ note: s.note }); else problems.push(`${label}: there is no note ${s.note}`); continue; }
    const r = source(s);
    if (typeof r === "string") problems.push(`${label}: ${r}`); else out.push(r);
  }
  if (out.length < min && !problems.some((p) => p.startsWith(label + ":"))) problems.push(`${label}: needs ${min === 2 ? "two sources, one for each side" : "a source with a quote"}`);
  return out;
}
const stillThere = (srcs) => (srcs || []).every((s) => s.note || typeof source(s) !== "string");
const same = (a, b) => plain(a) === plain(b);
// Who wrote the quoted words, and when: an email's sender and date, or the chat message that holds them.
// Null for a document.
export function said(rel, quote) {
  const text = sourceText(rel); if (text == null) return null;
  const iso = (d) => isNaN(d) ? null : d.toISOString();
  if (/\.eml$/i.test(rel)) { const m = /^From:\s*(.+)$/im.exec(text), d = /^Date:\s*(.+)$/im.exec(text); return m ? { who: m[1].replace(/<[^>]*>/g, "").replace(/["']/g, "").trim(), at: d ? iso(new Date(d[1])) : null } : null; }
  for (const l of text.split(/\r?\n/)) { const m = /^\*\*(\d{4}-\d\d-\d\d) (\d\d:\d\d) · (.+?):\*\*/.exec(l); if (m && holds(plain(l), plain(quote))) return { who: m[3].trim(), at: iso(new Date(m[1] + "T" + m[2])) }; }
  return null;
}
export const whoSaid = (rel, quote) => { const s = said(rel, quote); return s ? s.who : null; };
const whereOf = (rel) => /\.eml$/i.test(rel) ? "email" : /whatsapp/i.test(rel) ? "whatsapp" : /slack/i.test(rel) ? "slack" : "other";
// Two quotes of the same file that share words: the shorter is inside the longer.
const overlaps = (s, src) => !!(s && src && s.path === src.path && (plain(s.quote).includes(plain(src.quote)) || plain(src.quote).includes(plain(s.quote))));
// A newer source states a new rule only in words that say so: "From November 1", "now", "no longer", "instead".
const CHANGED = /\b(from|starting|as of|effective|no longer|instead|now|new|changed?|changes|replaces?)\b/i;
// The one number that changed, with the word after it on both sides ("58 cents" to "67 cents"), or null.
function numberSwap(oldQ, newQ) {
  const nums = (q) => [...String(q).matchAll(/(\$?\d[\d,.]*%?)\s+([a-z]+)/gi)].map((m) => ({ n: m[1].replace(/[.,]$/, ""), w: m[2].toLowerCase(), all: m[1].replace(/[.,]$/, "") + " " + m[2] }));
  const a = nums(oldQ), b = nums(newQ), pairs = [];
  for (const x of a) for (const y of b) if (x.w === y.w && x.n !== y.n && !b.some((z) => z.n === x.n && z.w === x.w)) pairs.push({ from: x.all, to: y.all });
  return pairs.length === 1 ? pairs[0] : null;
}

// A Gmail label reads as the mail it holds: "Gmail, label Team" is "Gmail, Team emails". Every source name passes here.
export const sourceName = (n) => String(n || "").replace(/^((?:\[DEMO\]\s*)?Gmail),\s*(?:the\s+)?label\s+["'\u201c]?(.+?)["'\u201d]?$/i, (m, a, b) => a + ", " + b.replace(/\s+(e-?mails?|mail)$/i, "") + " emails");

// How many things a source holds: files in its folder, messages in a chat's files, or voice memos (a memo is a
// folder with its transcript, index.md, beside its audio).
export const AUDIO = /\.(m4a|mp3|wav|aac)$/i;
// In a company's own index the example's files are not there: not counted, not listed, not offered.
const head = (rel) => { if (AUDIO.test(rel)) return ""; try { const fd = fs.openSync(at(rel), "r"), b = Buffer.alloc(300), n = fs.readSync(fd, b, 0, 300, 0); fs.closeSync(fd); return b.slice(0, n).toString("utf8"); } catch { return ""; } };
const notOurs = (rel) => !demoOk && demoFile(rel, head(rel));
function counted(rel, unit) {
  const memo = /memo/i.test(unit), st = stat(rel); let n = 0; if (!st) return null; if (!st.isDirectory()) return 1;
  const walk = (d) => { for (const e of ls(d)) { if (e.name.startsWith(".")) continue; const f = d + "/" + e.name; if (e.isDirectory()) { if (!(!demoOk && /\[DEMO\]/.test(e.name))) walk(f); } else if (AUDIO.test(e.name) || notOurs(f)) continue; else if (unit === "messages") n += (fs.readFileSync(at(f), "utf8").match(/^\*\*[^\n]*?:\*\*/gm) || []).length; else if (memo) n += e.name === "index.md" ? 1 : 0; else n += 1; } };
  walk(rel); return n;
}

// ── The numbers the page shows. Worked out here on every write, never given. ────────────────────────
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function filesUnder(rel) {
  const out = [], walk = (r) => { const st = stat(r); if (!st) return; if (!st.isDirectory()) return void (notOurs(r) || out.push(r)); for (const e of ls(r)) if (!e.name.startsWith(".") && !(!demoOk && /\[DEMO\]/.test(e.name))) walk(r + "/" + e.name); };
  walk(rel); if (demoOk) for (const p of demoPaths()) if ((p === rel || p.startsWith(rel + "/")) && !out.includes(p)) out.push(p);
  return out;
}
// The date written in a document, or null: a mail's own date, a chat's last message, a memo's recording day, the date its
// copy was saved with, a date in its front matter, "Last updated January 12, 2026", or one date near the top or in its name.
// The day a file landed on this computer is never used: for a copy it says nothing about how old the words are.
const MONTHS = "january february march april may june july august september october november december".split(" ");
function dayIn(t) {
  let m = /\b(20\d\d)-(\d\d)-(\d\d)\b/.exec(t); if (m) return m[0];
  const mo = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
  const iso = (y, name, d) => `${y}-${String(MONTHS.findIndex((x) => x.startsWith(name.toLowerCase().slice(0, 3))) + 1).padStart(2, "0")}-${String(d || 1).padStart(2, "0")}`;
  if ((m = new RegExp("\\b" + mo + "\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d\\d)\\b", "i").exec(t))) return iso(m[3], m[1], m[2]);
  if ((m = new RegExp("\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+" + mo + ",?\\s+(20\\d\\d)\\b", "i").exec(t))) return iso(m[3], m[2], m[1]);
  if ((m = new RegExp("\\b" + mo + "\\s+(20\\d\\d)\\b", "i").exec(t))) return iso(m[2], m[1], 1);
  return null;
}
export function docDate(rel, text) {
  const real = (d) => d && !isNaN(Date.parse(d + "T12:00:00Z")) ? d : null;
  if (/\.eml$/i.test(rel)) { const m = /^Date:\s*(.+)$/im.exec(text), d = m && new Date(m[1]); return d && !isNaN(d) ? d.toISOString().slice(0, 10) : null; }
  const chat = [...text.matchAll(/^\*\*(\d{4}-\d\d-\d\d) \d\d:\d\d · /gm)].pop(); if (chat) return real(chat[1]);
  let m = /^Changed: (\d{4}-\d\d-\d\d)$/m.exec(text.slice(0, 600)) || /^(?:updated|modified|last_updated|last_modified|recorded|date):\s*["']?(\d{4}-\d\d-\d\d)/im.exec(text.slice(0, 600)); if (m) return real(m[1]);
  for (const l of text.split(/\r?\n/)) if (/\b(last )?(updated|revised|changed|reviewed|effective|valid)\b/i.test(l) && l.length < 160) { const d = real(dayIn(l)); if (d && Date.parse(d) <= Date.now()) return d; }
  return real(dayIn(rel.split("/").slice(-2).join(" "))) || real(dayIn(text.replace(/^---[\s\S]*?\n---/, "").slice(0, 240)));
}
const docKind = (rel, text) => /^Voice Memos\//i.test(rel) ? "memo" : /\.eml$/i.test(rel) ? "email" : /^whatsapp\//i.test(rel) ? "whatsapp" : /slack/i.test(rel.split("/").slice(0, 2).join("/")) ? "slack" : /google-drive/i.test(rel) ? "drive" : /^read\/notion\//.test(rel) ? "notion" : "file";
function docsOf(l) {
  const n = new Map(), add = (p) => p && n.set(p, (n.get(p) || 0) + 1);
  for (const a of l.answers) { const note = a.note && l.notes.find((x) => x.id === a.note); if (note) continue; for (const p of new Set(a.sources.map((s) => s.path))) add(p); }
  for (const x of l.notes) if (x.from) add(x.from.path);
  const out = [];
  // The example company lists its own documents only, never a file someone dropped in beside it.
  for (const rel of demoOk ? demoPaths() : textFiles()) {
    const m = metaOf(rel); if (!m || (!demoOk && m.demo)) continue;
    const d = { path: rel, title: m.title, kind: m.kind, date: m.date, used: n.get(rel) || 0 }, r = l.rights.slice().reverse().find((x) => x.path === rel);
    if (r) d.right = { by: r.by, at: r.at };
    out.push(d);
  }
  // A PDF or Word file with no readable copy yet: it is here, and Brain has still to read it.
  if (!demoOk) for (const rel of uncopied()) out.push({ path: rel, title: path.basename(rel), kind: "file", date: null, used: 0, wait: true });
  return out.sort((a, b) => b.used - a.used || String(b.date).localeCompare(String(a.date)));
}
// What a document says about itself, read again only when the file changed.
const META = new Map();
function metaOf(rel) {
  const st = stat(rel), key = st ? st.mtimeMs + ":" + st.size : "example", old = META.get(rel); if (old && old.key === key) return old;
  const text = sourceText(rel); if (text == null) return null;
  const m = { key, title: titleOf(rel), kind: docKind(rel, text), date: docDate(rel, text), demo: demoFile(rel, text), why: personal(rel, text) }; META.set(rel, m); return m;
}
const uncopied = () => ls("files").filter((e) => e.isFile() && /\.(pdf|docx)$/i.test(e.name) && !e.name.startsWith(".") && !/\[DEMO\]/.test(e.name) && !stat("read/files/" + e.name + ".md")).map((e) => "files/" + e.name);
// Words that make a document about one person, or private by its own account. It only decides who sees a new document
// until the owner says: a policy that mentions pay is not caught, a pay list or a letter to someone is.
function personal(rel, text) {
  const name = path.basename(rel).replace(/[-_.]+/g, " "), top = String(text || "").slice(0, 600), t = String(text || "");
  if (/\b(confidential|private and confidential|strictly private)\b/i.test(name) || /^\W*(strictly |private (and|&) )?confidential\b/im.test(top)) return "It says it is confidential";
  if (/\b(salar(y|ies)|payroll|pay ?slips?|wages|compensation)\b/i.test(name) || (/^.*\b(salary|salaries|wages?|net pay|gross pay|payroll)\b.*$/im.test(top) && (t.match(/^[^\n]*[A-Z][a-z]+ [A-Z][^\n]*[$\u20ac\u00a3]\s?\d/gm) || []).length > 1)) return "It looks like pay";
  if (/\b(written warning|disciplinary|grievance|dismissal|termination letter|performance review|appraisal|offer letter|employment contract)\b/i.test(name) || (/^\s*Dear \w+/m.test(t) && /\b(written warning|disciplinary|your (dismissal|salary|performance)|termination of your)\b/i.test(t))) return "It looks like a letter about one person";
  if (/\b(medical|sick note|diagnosis)\b/i.test(name) || /\b\d{3}-\d{2}-\d{4}\b|\b(IBAN|sort code|routing number|social security number|passport (no|number))\b\W+\w*\d/i.test(t)) return "It holds personal details";
  return null;
}
// A document nobody has seen before waits: staff get it, and the answers from it, once a manager says who sees it.
// Staff chats are theirs already. An index from before this keeps its documents as they were, except the personal ones.
function hold(cur, l) {
  if (demoOk) { l.held = []; return; }
  const old = !Array.isArray(cur.docs), first = cur.schema !== 2, known = new Set((cur.docs || []).map((d) => canon(d.path))), here = new Set(l.docs.map((d) => canon(d.path)));
  for (const d of l.docs) {
    const key = canon(d.path), why = d.wait ? null : (metaOf(d.path) || {}).why, h = l.held.find((x) => canon(x.path) === key);
    if (h) { h.path = d.path; if (why && !h.why) h.why = why; continue; }
    if ((known.has(key) && !(first && why)) || (old && !why) || /slack|whatsapp/.test(d.kind) || marked(l, d.path).length) continue;
    const row = { id: idFor("h-", key), path: d.path, at: now() }; if (why) row.why = why; if (fs.existsSync(path.join(vault, key))) row.added = true; l.held.push(row);
  }
  l.held = l.held.filter((x) => here.has(canon(x.path)));
}
export function numbers(l, today) {
  today = today || new Date();
  for (const s of l.sources) s.name = sourceName(s.name);
  // A question's topic: the one Brain gave it, or the topic of the staff message that asks the same thing.
  const topicOf = (q, given) => {
    if (given) return given;
    let best = null; for (const a of l.asked) { const s = score(q, a); if (s >= 0.5 && (!best || s > best.s)) best = { s, t: a.topic }; }
    return best ? best.t : "";
  };
  // Staff questions: by topic this month, and per week (Monday to Sunday) for the last six weeks.
  const month = ymd(today).slice(0, 7), topics = new Map();
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  const weeks = [5, 4, 3, 2, 1, 0].map((k) => ({ start: ymd(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7 * k)), n: 0 }));
  // Both what staff asked in a chat or by email and what the team typed into the ask bar; an ask bar question
  // takes the topic of the answer it found, or of the staff message that asks the same thing.
  for (const k of l.asks) { const f = k.found && (l.answers.find((a) => a.id === k.found) || l.notes.find((n) => n.id === k.found)); const t = (f && (f.topic || topicOf(f.q))) || topicOf(k.q); if (t) k.topic = t; else delete k.topic; }
  let inMonth = 0; const people = new Map();
  for (const a of l.asked.map((x) => ({ at: x.asked, topic: x.topic, who: x.who })).concat(l.asks.map((x) => ({ at: x.at, topic: x.topic, who: x.who })))) {
    const d = new Date(a.at); if (isNaN(d)) continue; const day = ymd(d);
    if (day.slice(0, 7) === month) { inMonth++; if (a.topic) topics.set(a.topic, (topics.get(a.topic) || 0) + 1); if (a.who) people.set(a.who, (people.get(a.who) || 0) + 1); }
    for (let i = weeks.length - 1; i >= 0; i--) if (day >= weeks[i].start) { if (i === weeks.length - 1 ? day <= ymd(today) : day < weeks[i + 1].start) weeks[i].n++; break; }
  }
  l.stats = { month, inMonth, topics: [...topics].map(([topic, n]) => ({ topic, n })).sort((x, y) => y.n - x.n || x.topic.localeCompare(y.topic)).slice(0, 6), weeks,
    people: [...people].map(([who, n]) => ({ who, n })).sort((x, y) => y.n - x.n || x.who.localeCompare(y.who)).slice(0, 3) };
  // Sources: how many saved answers quote each one, and the files no answer, draft or note has used.
  const used = new Set();
  for (const a of l.answers) for (const s of a.sources) if (s.path) used.add(s.path);
  for (const a of l.staff) for (const s of a.sources) if (s.path) used.add(s.path);
  for (const n of l.notes) if (n.from && n.from.path) used.add(n.from.path);
  for (const g of l.gaps) for (const x of g.sides || []) if (x.path) used.add(x.path);
  for (const a of l.asked) { used.add(a.path); if (a.answer) used.add(a.answer.path); }
  for (const c of l.changes) { used.add(c.old.path); used.add(c.new.path); }
  for (const sh of l.sheets) for (const k of SHEET) for (const x of sh.sections[k] || []) used.add(x.path);
  const unused = [];
  for (const s of l.sources) {
    if (!s.path) { delete s.answered; delete s.asked; continue; }
    const inside = (p) => p === s.path || p.startsWith(s.path + "/");
    s.answered = l.answers.filter((a) => a.sources.some((x) => x.path && inside(x.path))).length;
    s.asked = l.asked.filter((a) => inside(a.path)).length;
    for (const f of filesUnder(s.path)) if (!used.has(f) && !AUDIO.test(f)) unused.push({ path: f, title: titleOf(f), source: s.name });
  }
  l.unusedCount = unused.length; l.unused = unused.slice(0, 30);


  // Who answers what: the colleagues who answered staff questions in a thread, per topic, from the asked log.
  const experts = {};
  for (const a of l.asked) if (a.answer) {
    const t = (experts[a.topic] = experts[a.topic] || {}), e = (t[a.answer.who] = t[a.answer.who] || { who: a.answer.who, n: 0, where: {}, since: a.asked, ids: [] });
    e.n++; e.where[a.answer.where] = (e.where[a.answer.where] || 0) + 1; if (a.asked < e.since) e.since = a.asked; e.ids.push(a.id);
  }
  // "Nothing found": the colleague who answered most questions on that topic, never the person who asked.
  for (const g of l.gaps) {
    delete g.suggest; if (g.kind !== "none" || g.status === "settled") continue;
    const topic = topicOf(g.q, g.topic), people = Object.values(experts[topic] || {}).filter((e) => !String(g.askedBy || "").toLowerCase().startsWith(e.who.toLowerCase()));
    people.sort((x, y) => y.n - x.n || x.since.localeCompare(y.since));
    const e = people[0]; if (!e) continue;
    const where = Object.entries(e.where).sort((x, y) => y[1] - x[1])[0][0];
    g.suggest = { who: e.who, where, n: e.n, since: e.since.slice(0, 10), topic, evidence: e.ids.slice(0, 5) };
  }
  // The team: everyone who asked or answered in a staff chat or by email, with where they were last seen. "Ask someone"
  // picks from this list each time; nobody owns a topic.
  const team = new Map(), owner = String((l.settings && l.settings.owner) || "").toLowerCase();
  const meet = (who, where, at) => { if (!who || !["slack", "whatsapp", "email"].includes(where) || String(who).toLowerCase() === owner) return; const k = String(who).toLowerCase(), t = team.get(k); if (!t || String(at) > String(t.at)) team.set(k, { who: String(who), where, at }); };
  for (const a of l.asked) { meet(a.who, a.where, a.asked); if (a.answer) meet(a.answer.who, a.answer.where, a.asked); }
  for (const s of l.staff) meet(s.who, s.where, s.asked);
  l.team = [...team.values()].map(({ who, where }) => ({ who, where })).sort((x, y) => x.who.localeCompare(y.who)).slice(0, 60);
  // The handbook: every saved answer and the owner's own answers, by topic. A correction stands in for its answer.
  const book = new Map(), put = (t, item) => { t = t || "Other"; if (!book.has(t)) book.set(t, []); book.get(t).push(item); };
  for (const a of l.answers) put(topicOf(a.q, a.topic), { kind: "answer", id: a.id });
  for (const n of l.notes) {
    if (n.answer) continue;
    const ch = n.change && l.changes.find((c) => c.id === n.change), gap = n.gap && l.gaps.find((g) => g.id === n.gap);
    put(ch ? ch.topic : topicOf(n.q, gap && gap.topic), { kind: "note", id: n.id });
  }
  l.handbook = [...book].map(([topic, items]) => ({ topic, items })).sort((x, y) => (x.topic === "Other") - (y.topic === "Other") || y.items.length - x.items.length || x.topic.localeCompare(y.topic));
  l.siteViews = siteViews(l);
  l.docs = docsOf(l); if (l.docs.length >= FILES) l.over = FILES; else delete l.over;
  return l;
}

// ── build: checks what is given against what is there, keeps every hand change, writes nothing. ──────
// given: { company?, answers?, staff?, gaps?, sources?, asked?, changes?, sheets?, roles?, drop?: { answers?, staff?, gaps?, changes?, sheets? } }
const cap = (t) => t ? t[0].toUpperCase() + t.slice(1) : t;
export const SHEET = ["kit", "rules", "who", "week"];
export const SHEET_NAMES = { kit: "Day one kit", rules: "Rules that matter most", who: "Who to call", week: "First week" };
export function build(given, cur) { SNAP = new Map(); try { return build0(given, cur); } finally { demoOk = true; SNAP = null; } }
function build0(given, cur) {
  cur = cur || current();
  const l = JSON.parse(JSON.stringify(cur)), problems = [], kept = [], also = [], at = now();
  for (const k of LISTS) if (!Array.isArray(l[k])) l[k] = []; // an index saved before a list was added
  if (given == null || typeof given !== "object" || Array.isArray(given)) { problems.push('the file holds one object, like { "answers": [ ... ] }'); given = {}; }
  given = { ...given }; const known = ["company", "answers", "staff", "gaps", "sources", "asked", "changes", "sheets", "roles", "drop", "fixes", "flags", "personal", "sites", "notes", "settings", "edits", "asks", "rights", "private", "held", "checks"];
  for (const [k, v] of Object.entries(given)) {
    if (!known.includes(k)) problems.push(`"${k}" is not a list Brain keeps. Use: ${known.slice(0, 13).join(", ")}`);
    else if (LISTS.includes(k) && v != null) { if (!Array.isArray(v)) { problems.push(`${k} is a list: [ ... ]`); delete given[k]; } else if (v.some((x) => !x || typeof x !== "object" || Array.isArray(x))) { problems.push(`every row of ${k} is an object: { ... }`); given[k] = v.filter((x) => x && typeof x === "object" && !Array.isArray(x)); } }
  }
  if (given.notes) problems.push("notes are the owner's: they are written on the page, never here");
  if (given.settings) problems.push("settings are the owner's: they change on the page, never here");
  if (given.edits || given.asks) problems.push("edits and asks are the team's: they are written on the page, never here");
  if (given.rights) problems.push("a document marked still right is the team's: it is set on the page, never here");
  // A correction the owner approved went out: that is all Brain may say about one.
  for (const g of Array.isArray(given.fixes) ? given.fixes : []) {
    const f = l.fixes.find((x) => x.id === String((g && g.id) || "")), ppl = f ? f.people.filter((p) => p.status === "asked" && (!g.who || same(p.who, line(g.who, 60)))) : [];
    if (!f || g.status !== "sent" || !ppl.length) problems.push(`fix ${(g && g.id) || "?"}: only a correction the owner approved is put, with status sent. The ids are under CORRECTIONS_TO_SEND`);
    else for (const p of ppl) toldNow(f, p);
  }
  if (given.private || given.held) problems.push("who sees a document is the team's: it is set on the page, never here");
  if (given.company != null) l.company = line(given.company, 80);
  // The example company and a real one never share an index: the example is cleared first, and from then on its
  // [DEMO] files are refused as sources.
  if (isExample(cur) && !isExample(l)) problems.push("the saved index is the made-up example company. Run node brain/brain.mjs own first, then put this again");
  demoOk = isExample(l);
  const byId = (list) => new Map(list.map((x) => [x.id, x]));
  const LISTED = { "a-": l.answers, "g-": l.gaps, "s-": l.staff, "c-": l.changes }, made = (pre, from) => { const old = pre + slug(from); return (LISTED[pre] || []).some((y) => y.id === old && same(y.title || y.q, from)) ? old : pre + idText(from); };
  const idOf = (x, pre, label, from) => { const id = x.id ? String(x.id) : made(pre, from || x.q); if (!ID.test(id)) problems.push(`${label}: "${id}" is not a usable id (lowercase letters, digits and hyphens)`); return id; };
  const text = (v, words, what, label) => { const t = line(v, 600); if (!t) problems.push(`${label}: needs ${what}`); else if (count(t) > words) problems.push(`${label}: ${what} is over ${words} words. Say it shorter`); return t; };
  const topicIn = (v, label, need) => { const t = line(v, 30); if (!t) { if (need) problems.push(`${label}: needs a topic of one to three words`); return ""; } if (count(t) > 3) { problems.push(`${label}: the topic is over three words`); return ""; } return cap(t); };
  const answers = byId(l.answers), staff = byId(l.staff), gaps = byId(l.gaps), changes = byId(l.changes), sheets = byId(l.sheets);

  for (const g of Array.isArray(given.gaps) ? given.gaps : []) {
    const label = "gap " + (g.id || g.q || "?"); let id = idOf(g, "g-", label), old = gaps.get(id);
    // The question someone typed on the page (its ask id), or the same question under another id, is the same gap.
    const typed = !old && g.ask && [...gaps.values()].find((x) => x.ask === line(g.ask, 40)); if (typed) { id = typed.id; old = typed; }
    if (!old) { const twin = [...gaps.values()].find((x) => x.kind === (g.kind === "conflict" ? "conflict" : "none") && tokens(x.q).length && tokens(x.q).slice().sort().join(" ") === tokens(g.q).slice().sort().join(" ")); if (twin) { also.push(`${id} is ${twin.id}, the same question: saved once`); id = twin.id; old = twin; } }
    if (old && old.status === "settled") { kept.push(`${id} is settled by the owner's note`); continue; }
    if (old && old.status === "answered") { kept.push(`${id} was answered by ${old.colleague.who}`); continue; }
    const kind = g.kind === "conflict" ? "conflict" : "none";
    const x = { id, kind, q: text(g.q, 40, "the question", label), askedBy: line(g.askedBy, 120), status: "open", at: (old && old.at) || at };
    if (kind === "conflict") x.sides = sourcesOf(g.sides, 2, label, problems, []);
    if (g.ask) x.ask = line(g.ask, 40);
    const topic = topicIn(g.topic, label) || (old && old.topic); if (topic) x.topic = topic;
    if (old && old.colleague) x.colleague = old.colleague;
    if (old && old.by) { for (const k of ["by", "own", "need", "ask"]) if (old[k] != null) x[k] = old[k]; x.askedBy = old.askedBy; }
    x.looked = true; gaps.set(id, x);
  }

  // A rule a newer source replaced. Both quotes are checked, and the newer one must say the rule changed.
  for (const g of Array.isArray(given.changes) ? given.changes : []) {
    const label = "change " + (g.id || g.title || "?"), id = idOf(g, "c-", label, g.title), old = changes.get(id);
    if (old && old.status !== "open") { kept.push(`${id} was decided by the owner`); continue; }
    const title = text(g.title, 14, "a title (the rule, old to new)", label), q = text(g.q, 30, "the question the rule answers", label), topic = topicIn(g.topic, label, true);
    const side = (s, which) => {
      const r = source(s || {}); if (typeof r === "string") { problems.push(`${label}, ${which}: ${r}`); return null; }
      if (!r.date) { problems.push(`${label}, ${which}: needs its date (YYYY-MM-DD), copied from the source`); return null; }
      const by = whoSaid(r.path, r.quote); if (by) r.by = by; return r;
    };
    const o = side(g.old, "the old rule"), n = side(g.new, "the new rule");
    if (!o || !n) continue;
    if (n.date <= o.date) { problems.push(`${label}: the new rule must be dated after the old one. If two sources only disagree, save a gap of kind conflict`); continue; }
    // The same line in a newer list, with another figure, is a changed rule too.
    const bare = (t) => plain(t).replace(/[\d$\u20ac\u00a3%.,\s]+/g, " ").trim(), sameLine = bare(o.quote).length > 3 && bare(o.quote) === bare(n.quote) && !same(o.quote, n.quote);
    if (!CHANGED.test(n.quote) && !sameLine) { problems.push(`${label}: the newer quote does not say the rule changed (no "from", "now", "no longer" or "instead"). If two sources only disagree, save a gap of kind conflict`); continue; }
    let swap = null;
    if (g.swap) {
      const f = line(g.swap.from, 80), t = line(g.swap.to, 80);
      if (!f || !t || !plain(o.quote).includes(plain(f)) || !plain(n.quote).includes(plain(t))) problems.push(`${label}: swap.from must be words of the old quote and swap.to words of the new one`); else swap = { from: f, to: t };
    } else swap = numberSwap(o.quote, n.quote);
    const c = { id, title, topic, q, old: o, new: n, status: "open", at: (old && old.at) || at, answers: Array.isArray(g.answers) ? g.answers.map(String) : [] };
    if (/^\d{4}-\d\d-\d\d$/.test(String(g.from || ""))) c.from = g.from;
    if (swap) c.swap = swap;
    changes.set(id, c);
    for (const [gid, x] of gaps) if (x.kind === "conflict" && x.status === "open" && x.sides.some((s) => overlaps(s, o)) && x.sides.some((s) => overlaps(s, n))) { gaps.delete(gid); also.push(`the disagreement ${gid} is the change ${id} now`); }
  }

  const doneChange = (aid) => [...changes.values()].find((c) => c.status === "updated" && !c.due && (c.answers || []).includes(aid));
  const answeredGaps = [];
  for (const g of Array.isArray(given.answers) ? given.answers : []) {
    const label = "answer " + (g.id || g.q || "?"), id = idOf(g, "a-", label), old = answers.get(id);
    if (!old && removedByTeam(l, id)) { kept.push(`${id} was removed by the team after a flag`); continue; }
    const a = { id, q: text(g.q, 30, "the question", label), a: text(g.a, 45, "the answer", label), sources: sourcesOf(g.sources, 1, label, problems, l.notes), at: old && old.a === line(g.a, 600) ? old.at : at };
    const also5 = (Array.isArray(g.also) ? g.also : []).map((x) => line(x, 120)).filter(Boolean).slice(0, 5);
    if (also5.length) a.also = also5;
    // Every price, time and count in the answer is in one of its quotes, or the answer says more than it can show.
    const shown = digits(a.sources.map((x) => x.quote || (l.notes.find((y) => y.id === x.note) || {}).text || "").join(" \n "));
    for (const f of a.sources.length ? sentences(a.a).flatMap(figures) : []) if (![...digits(f.text)].every((d) => shown.has(d))) problems.push(`${label}: "${f.text}" is in none of its quotes. Quote the sentence that says it (up to three sources), or leave it out`);
    if (g.ask) a.ask = line(g.ask, 40);
    const topic = topicIn(g.topic, label) || (old && old.topic); if (topic) a.topic = topic;
    if (old) {
      if (old.managers) { a.managers = old.managers; kept.push(`${id} stays managers-only (${old.managers.by})`); }
      // The owner moved this answer onto a newer rule: an older read does not bring the old rule back.
      const c = doneChange(id);
      if (c && a.sources.some((s) => overlaps(s, c.old))) { kept.push(`${id} stays on the newer rule the owner chose (${c.id})`); continue; }
      if (old.by && !g.by) { kept.push(`${id} is ${old.by.who}'s answer`); continue; }
      if (old.note) { a.note = old.note; kept.push(`the team answer on ${id}`); }
      if (old.approved && old.a === a.a) a.approved = old.approved;
      if (old.checked && old.a === a.a) a.checked = old.checked;
      const r = old.redo && changes.get(old.redo); if (r && a.sources.some((s) => overlaps(s, r.old))) a.redo = old.redo;
    }
    // A colleague's reply to a question the owner asked them: the words must be theirs, in the file it came in.
    if (g.by) {
      const who = line(g.by.who || g.by, 60), gap = gaps.get(String(g.gap || ""));
      if (!a.sources.length) { /* its quote was refused above */ }
      else if (!gap || gap.kind !== "none" || !gap.colleague || !same(gap.colleague.who, who)) problems.push(`${label}: ${who} was not asked about gap "${g.gap || ""}". Only the colleague the owner asked answers it`);
      else if (a.sources.some((s) => s.note || !same(whoSaid(s.path, s.quote) || "", who))) problems.push(`${label}: the quote is not ${who}'s own words in that file`);
      else { const w = said(a.sources[0].path, a.sources[0].quote); a.by = { who: gap.colleague.who, where: whereOf(a.sources[0].path), at: (w && w.at) || at }; a.gap = gap.id; answeredGaps.push([gap.id, id]); }
    }
    answers.set(id, a);
  }
  for (const [gid, aid] of answeredGaps) { const g = gaps.get(gid); g.status = "answered"; g.answer = aid; g.colleague = Object.assign({}, g.colleague, { status: "answered", answeredAt: at }); }

  // A question typed on the page that has its answer now does not wait any more.
  for (const [gid, g] of gaps) if (g.by && g.status === "open" && !g.colleague && (Array.isArray(given.answers) ? given.answers : []).some((x) => { const a = answers.get(String(x.id || made("a-", x.q))); return a && ((g.ask && x.ask === g.ask) || (!g.need && sure(g.q, { ...a, text: a.a }))); })) { gaps.delete(gid); also.push(`${gid} is answered`); }
  // A document Brain sees is about one person, though nothing in its name says so: only the owner sees it.
  for (const g of Array.isArray(given.personal) ? given.personal : []) {
    const rel = String((g && g.path) || g || ""), why = line(g && g.why, 80) || "Brain says it is personal"; if (sourceText(rel) == null) { problems.push(`personal: ${rel} is not a file in this cabinet`); continue; }
    if (marked(l, rel).length) { kept.push(`who sees ${rel} was set by a person, so personal changes nothing there`); continue; } const h = l.held.find((x) => canon(x.path) === canon(rel)); if (h) h.why = h.why || why; else l.held.push({ id: idFor("h-", canon(rel)), path: rel, at, why });
  }

  const sofar = () => ({ notes: l.notes, answers: [...answers.values()], changes: [...changes.values()], private: l.private, held: l.held, flags: l.flags, settings: l.settings });
  const R0 = managersOnly(sofar(), "staff"), held = [...answers.values()].concat(l.notes).filter((x) => R0.has(x.id)).flatMap((x) => (x.sources || []).concat(x.from ? [x.from] : [])).filter((y) => y.path);
  for (const g of Array.isArray(given.staff) ? given.staff : []) {
    const label = "staff question " + (g.id || g.q || "?"); let id = idOf(g, "s-", label), old = staff.get(id);
    // The same person at the same minute is the same message, whatever id or wording a later read gives it: it is
    // saved once, and what the owner did with it stays. Only when they wrote two in that minute are the words compared.
    if (!old && /^\d{4}-\d\d-\d\dT/.test(String(g.asked)) && !isNaN(new Date(g.asked))) {
      const minute = (t) => new Date(t).toISOString().slice(0, 16), twin = [...staff.values()].find((x) => same(x.who, line(g.who, 60)) && !isNaN(new Date(x.asked)) && minute(x.asked) === minute(g.asked) && sameMessage(l, x, g));
      if (twin) { also.push(`${id} is ${twin.id}, the same message: saved once`); id = twin.id; old = twin; }
    }
    // Staff never get a managers-only answer: only the one line that says who to ask.
    const mgr = !!g.answer && R0.has(String(g.answer));
    const s = { id, q: text(g.q, 40, "the question", label), who: line(g.who, 60), where: WHERE.includes(g.where) ? g.where : "other", channel: line(g.channel, 60), asked: /^\d{4}-\d\d-\d\dT/.test(String(g.asked)) ? String(g.asked) : (old && old.asked) || at, draft: mgr ? line(g.draft, 600) : text(g.draft, 60, "the drafted answer", label), sources: mgr ? [] : sourcesOf(g.sources, 1, label, problems, l.notes), status: "waiting" };
    if (mgr) { s.managers = true; if (s.draft !== forManagers(l)) problems.push(`${label}: ${g.answer} is for managers. Staff get only these words: "${forManagers(l)}"`); }
    // Nor the words a managers-only answer stands on, even from a file staff may read.
    for (const x of s.sources) if (privatePath(l, x.path, "staff") || held.some((y) => overlaps(x, y))) problems.push(`${label}: ${x.path} is for managers${privatePath(l, x.path, "staff") ? "" : " (it holds a managers-only answer)"}. Staff get only these words: "${forManagers(l)}"`);
    if (!s.who) problems.push(`${label}: say who asked`);
    if (g.answer) { const ref = String(g.answer); if (answers.has(ref) || l.notes.some((n) => n.id === ref)) s.answer = ref; else problems.push(`${label}: there is no saved answer ${ref}`); }
    else if (old && old.answer) s.answer = old.answer;
    if (old) {
      if (old.edited) { s.draft = old.draft; s.edited = true; kept.push(`the owner's wording on ${id}`); }
      if (old.status === "asked" && g.status === "sent") {
        s.status = "sent"; s.sentAt = at;
        const a = s.answer && answers.get(s.answer); if (a) a.approved = { at, text: s.draft };
      } else if (old.status !== "waiting") { s.status = old.status; if (old.copied) s.copied = true; if (old.askedAt) s.askedAt = old.askedAt; if (old.sentAt) s.sentAt = old.sentAt; if (g.status && g.status !== old.status) kept.push(`${id} stays "${old.status}"`); }
    } else if (g.status && g.status !== "waiting") problems.push(`${label}: a new question starts as waiting. Only the owner approves it`);
    staff.set(id, s);
  }

  // The log of what staff asked: one row per message, the message quoted from its file, a short topic.
  const asked = new Map(l.asked.map((x) => [x.id, x]));
  for (const g of Array.isArray(given.asked) ? given.asked : []) {
    const label = "asked " + ((g && (g.who || g.quote)) || "?");
    const when = /^\d{4}-\d\d-\d\dT/.test(String(g.asked)) && !isNaN(new Date(g.asked)) ? String(g.asked) : "";
    if (!when) { problems.push(`${label}: needs asked, the message's own time (ISO)`); continue; }
    const src = source({ path: g.path, quote: g.quote });
    if (typeof src === "string") { problems.push(`${label}: ${src}`); continue; }
    const topic = line(g.topic, 30), who = line(g.who, 60);
    if (!topic || count(topic) > 3) { problems.push(`${label}: needs a topic of one to three words`); continue; }
    if (!who) { problems.push(`${label}: say who asked`); continue; }
    // The message's own file and words are part of its id: one person can ask twice in a minute. One saved already keeps its id.
    const had = [...asked.values()].find((x) => same(x.who, who) && minuteOf(x.asked) === minuteOf(when) && overlaps({ path: x.path, quote: x.q }, src));
    const id = had ? had.id : slug(who + "-" + when.slice(0, 16)) + "-" + crypto.createHash("sha1").update(src.path + "\n" + plain(src.quote)).digest("hex").slice(0, 8), row = { id, q: src.quote, who, where: WHERE.includes(g.where) ? g.where : "other", asked: when, topic: cap(topic), path: src.path };
    // Who answered it in the thread, in their own words.
    if (g.answer) {
      const r = source({ path: g.answer.path || g.path, quote: g.answer.quote }), by = line(g.answer.who, 60);
      if (typeof r === "string") { problems.push(`${label}, the answer: ${r}`); continue; }
      const said = whoSaid(r.path, r.quote);
      if (!by || !said || !same(by, said)) { problems.push(`${label}: the answer quoted from ${r.path} is not ${by || "anyone"}'s words`); continue; }
      if (same(by, who)) { problems.push(`${label}: the person who asked did not answer it`); continue; }
      row.answer = { who: said, where: whereOf(r.path), path: r.path, quote: r.quote };
    }
    asked.set(id, row);
  }
  l.asked = [...asked.values()].sort((x, y) => String(x.asked).localeCompare(String(y.asked))).slice(-MAX.asked);

  // Starter sheets: four parts, every line with a quote checked against its file.
  for (const g of Array.isArray(given.sheets) ? given.sheets : []) {
    const role = line(g && g.role, 40), label = "sheet " + (g.id || role || "?");
    if (!role || count(role) > 4) { problems.push(`${label}: needs a role of one to four words`); continue; }
    const id = idOf(g, "sh-", label, role), sections = {};
    for (const k of SHEET) {
      const list = g.sections && Array.isArray(g.sections[k]) ? g.sections[k] : [];
      if (!list.length) problems.push(`${label}: ${SHEET_NAMES[k]} needs at least one line`);
      if (list.length > 8) problems.push(`${label}: ${SHEET_NAMES[k]} has over 8 lines`);
      sections[k] = [];
      for (const x of list.slice(0, 8)) {
        const t = text(x && x.text, 25, "a line", label), r = source({ path: x && x.path, quote: x && x.quote });
        if (typeof r === "string") problems.push(`${label}, ${SHEET_NAMES[k]}: ${r}`); else if (privatePath(l, r.path, "staff")) problems.push(`${label}, ${SHEET_NAMES[k]}: ${r.path} is for managers, and a starter sheet is for staff`); else sections[k].push({ text: t, path: r.path, quote: r.quote, title: r.title });
      }
    }
    sheets.set(id, { id, role: cap(role), made: at, sections });
  }
  if (Array.isArray(given.roles)) {
    l.roles = [];
    for (const g of given.roles.slice(0, MAX.roles)) {
      const name = line(g && g.name, 40), r = source({ path: g && g.path, quote: g && g.quote }), label = "role " + (name || "?");
      if (!name || count(name) > 4) problems.push(`${label}: needs a name of one to four words`);
      else if (typeof r === "string") problems.push(`${label}: ${r}`);
      else if (!name.toLowerCase().split(/\s+/).some((w) => w.length > 3 && plain(r.quote).includes(w))) problems.push(`${label}: the quote does not name the role`);
      else l.roles.push({ name: cap(name), path: r.path, quote: r.quote, title: r.title });
    }
  }

  // Brain's close read of a checked text: each finding names words of that text and a rule's quote, checked.
  for (const g of Array.isArray(given.checks) ? given.checks : []) {
    const c = l.checks.find((x) => x.id === String(g && g.id || "")), label = "check " + ((g && g.id) || "?");
    if (!c) { problems.push(`${label}: there is no saved check with that id`); continue; }
    for (const f of Array.isArray(g.findings) ? g.findings.slice(0, 20) : []) {
      const said = line(f && f.said, 300), state = ["clash", "match", "outdated"].includes(f && f.state) ? f.state : "";
      if (!said || !plain(c.text).includes(plain(said))) { problems.push(`${label}: "${said.slice(0, 60)}" is not in the checked text. Copy the words exactly`); continue; }
      if (!state) { problems.push(`${label}: a finding is a clash, a match or outdated`); continue; }
      const r = source({ path: f.path, quote: f.quote }); if (typeof r === "string") { problems.push(`${label}: ${r}`); continue; }
      const x = { said, state, rule: { path: r.path, quote: r.quote, title: r.title }, by: "brain" }; if (f.note) x.note = line(f.note, 200);
      if (!c.findings.some((y) => y.said === x.said && y.rule && y.rule.quote === x.rule.quote)) c.findings.push(x);
    }
    c.read = { at, status: "done" };
  }

  // A staff reply in a chat that says an answer is wrong: a flag, with their message quoted from its file.
  for (const g of Array.isArray(given.flags) ? given.flags : []) {
    const tid = String((g && g.answer) || ""), label = "flag " + ((g && g.who) || tid || "?");
    const a = answers.get(tid), n = l.notes.find((x) => x.id === tid);
    if (!a && !n) { problems.push(`${label}: there is no saved answer or team answer "${tid}"`); continue; }
    const r = source({ path: g.path, quote: g.quote }); if (typeof r === "string") { problems.push(`${label}: ${r}`); continue; }
    const w = said(r.path, r.quote), who = line(g.who, 60);
    if (!who || !w || !same(w.who, who)) { problems.push(`${label}: the quote from ${r.path} is not ${who || "anyone"}'s message`); continue; }
    if (l.flags.some((f) => f.path === r.path && same(f.quote || "", r.quote))) { also.push(`${who}'s message is a flag already`); continue; }
    l.flags.push({ id: "f-" + slug(who + "-" + (w.at || at).slice(0, 16)), target: tid, kind: a ? "answer" : "note", q: (a || n).q, text: line(g.text, 200) || r.quote, by: w.who, where: whereOf(r.path), at: w.at || at, status: "open", path: r.path, quote: r.quote, title: r.title });
  }
  l.flags = trim(l.flags, MAX.flags, (f) => f.status === "open");
  // Customers and sites Brain found in the files. One a person added or renamed keeps its name and kind; the files the team
  // linked or unlinked always stay.
  const sitesM = new Map(l.sites.map((x) => [x.id, x]));
  for (const g of Array.isArray(given.sites) ? given.sites : []) {
    const name = line(g && g.name, 60), label = "site " + ((g && g.id) || name || "?");
    if (!name || count(name) > 6) { problems.push(`${label}: needs a name of one to six words`); continue; }
    const id = idOf(g, "st-", label, name), old = sitesM.get(id);
    const aliases = [...new Set((Array.isArray(g.aliases) ? g.aliases : []).map((x) => line(x, 60)).filter((x) => x && !same(x, name)))].slice(0, 8);
    const rules = (Array.isArray(g.rules) ? g.rules : []).map(String).filter((x) => { if (answers.has(x) || l.notes.some((nn) => nn.id === x)) return true; problems.push(`${label}: there is no saved answer "${x}"`); return false; });
    if (old && (old.by || old.changed)) { old.aliases = [...new Set(old.aliases.concat(aliases))].slice(0, 12); old.rules = [...new Set(old.rules.concat(rules))]; kept.push(`${id} is ${(old.changed || old).by}'s: its name, kind and files stay`); continue; }
    sitesM.set(id, { id, name, kind: g.kind === "customer" ? "customer" : "site", aliases, links: old ? old.links : [], unlinks: old ? old.unlinks : [], rules, at: old ? old.at : at });
  }
  l.sites = [...sitesM.values()];

  const drop = given.drop && typeof given.drop === "object" ? given.drop : {};
  for (const id of Array.isArray(drop.answers) ? drop.answers : []) { const a = answers.get(id); if (a && (a.note || a.by)) kept.push(`${id} ${a.note ? "carries a team answer" : "is " + a.by.who + "'s answer"}`); else answers.delete(id); }
  for (const id of Array.isArray(drop.staff) ? drop.staff : []) { const s = staff.get(id); if (s && (s.status === "asked" || s.edited)) kept.push(`${id} was touched by the owner`); else staff.delete(id); }
  for (const id of Array.isArray(drop.gaps) ? drop.gaps : []) { const g = gaps.get(id); if (g && (g.status === "settled" || g.colleague)) kept.push(`${id} ${g.status === "settled" ? "is settled by the owner's note" : "went to " + g.colleague.who}`); else gaps.delete(id); }
  for (const id of Array.isArray(drop.changes) ? drop.changes : []) { const c = changes.get(id); if (c && c.status !== "open") kept.push(`${id} was decided by the owner`); else changes.delete(id); }
  for (const id of Array.isArray(drop.sheets) ? drop.sheets : []) sheets.delete(id);

  if (Array.isArray(given.sources)) {
    l.sources = []; if (given.sources.length > MAX.sources) problems.push(`sources: over ${MAX.sources}. List the folder that holds them once`);
    for (const g of given.sources.slice(0, MAX.sources)) {
      const name = sourceName(line(g && g.name, 80)); if (!name) { problems.push("a source in the list needs a name"); continue; }
      if (!demoOk && /\[DEMO\]/.test(name + " " + (g.path || ""))) { problems.push(`source ${name}: that is the made-up example company's, not this one's. Leave it out`); continue; }
      const unit = /memo/i.test(String(g.unit || "")) ? "memos" : line(g.unit, 20) || "files", rel = g.path ? path.posix.normalize(String(g.path)).replace(/^\/+/, "") : "";
      const s = { name, unit };
      if (rel) { if (rel.startsWith("..")) { problems.push(`source ${name}: ${g.path} is outside this cabinet`); continue; } const n = counted(rel, unit); if (n == null) { problems.push(`source ${name}: there is no ${rel} in this cabinet`); continue; } s.path = rel; s.count = n; }
      else if (Number.isInteger(g.count) && g.count >= 0) s.count = g.count;
      else { problems.push(`source ${name}: give its folder in this cabinet as path, or a count`); continue; }
      l.sources.push(s);
    }
    l.readAt = at;
  }
  // A question read from a connected account lists that account among the sources at once, so the page can say where it
  // came from before the next weekly read writes the list again.
  for (const x of (l.asked || []).concat([...staff.values()])) {
    const m = /^read\/([a-z0-9-]+)\//.exec(String(x.path || "")); if (!m || m[1] === "google-drive" || l.sources.some((s) => s.path && within(x.path, s.path))) continue;
    const unit = /^(gmail|outlook)$/.test(m[1]) ? "emails" : m[1] === "notion" ? "documents" : "messages", n = counted("read/" + m[1], unit);
    if (n != null && l.sources.length < MAX.sources) l.sources.push({ name: unit === "emails" ? "Team emails" : (SERVICE_NAMES[m[1]] || m[1]) + " " + unit, unit, path: "read/" + m[1], count: n });
  }
  const inUse = (id) => l.notes.some((n) => n.gap === id || n.change === id);
  l.answers = [...answers.values()]; l.sheets = [...sheets.values()];
  l.staff = trim([...staff.values()], MAX.staff, (x) => x.status === "waiting" || x.status === "asked"); l.gaps = trim([...gaps.values()], MAX.gaps, (g) => g.status === "open" || inUse(g.id));
  l.changes = trim([...changes.values()], MAX.changes, (c) => c.status === "open" || inUse(c.id) || l.answers.some((a) => a.redo === c.id));
  marks(l); recheck(l);
  // Brain wrote an answer again, from a newer rule or a changed document: when a figure people were given is gone, they were told wrong.
  const gone = (a, b) => { const has = sentences(b).flatMap(figures); return sentences(a).flatMap(figures).some((x) => !has.some((y) => y.kind === x.kind && y.value === x.value)); };
  corrections(cur, l, { ids: l.answers.filter((a) => { const o = (cur.answers || []).find((x) => x.id === a.id); return o && o.a !== a.a && ((o.redo && !a.redo) || gone(o.a, a.a)); }).map((a) => a.id) });
  numbers(l); hold(cur, l); drafts(l);
  undoable(l);
  l.schema = 2; l.generatedAt = at;
  return { l, problems, kept, also };
}

// The answers an open change makes out of date: those quoting its old words, and any Brain named. An answer whose
// quote is no longer in its file is stale. The page says so on both, and the weekly read fixes them.
function marks(l) {
  const ids = new Set(l.answers.map((a) => a.id));
  for (const c of l.changes) if (c.status === "open" || c.due) c.answers = [...new Set((c.answers || []).filter((id) => ids.has(id)).concat(l.answers.filter((a) => a.sources.some((s) => overlaps(s, c.old))).map((a) => a.id)))];
  for (const a of l.answers) {
    if (stillThere(a.sources)) delete a.stale; else a.stale = true;
    const c = l.changes.find((x) => x.status === "open" && x.answers.includes(a.id));
    if (c) a.outdated = c.id; else if (a.redo) a.outdated = a.redo; else delete a.outdated;
    // Already written from a newer rule nobody has approved yet: the page says so.
    const nw = !a.outdated && l.changes.find((x) => x.status === "open" && a.sources.some((y) => overlaps(y, x.new))); if (nw) a.newer = nw.id; else delete a.newer;
    // Checked by someone, until What changed flags it: then it waits for someone to check it again.
    if (a.outdated) delete a.checked;
  }
  // "Flagged, being checked" while a flag on it is open.
  for (const x of l.answers.concat(l.notes)) { const f = openFlag(l, x.id); if (f) x.flagged = f.id; else delete x.flagged; }
  drafts(l);
}
// A checked text is compared again on every write, so an old "matches" never outlives the answer it matched. What Brain
// added on its close read stays while its quote is still there.
// The rules one person may read, so a private one never takes the place of one they can.
function seenBy(l, role) {
  if (!role || role === "owner") return l;
  const R = managersOnly(l, role), ok = (p) => !privatePath(l, p, role);
  return { answers: l.answers.filter((a) => !R.has(a.id)), notes: l.notes.filter((n) => !R.has(n.id)), gaps: l.gaps.filter((g) => (g.sides || []).every((s) => ok(s.path))), changes: l.changes.filter((c) => ok(c.old.path) && ok(c.new.path)) };
}
function recheck(l) {
  const own = {}; l.checks = l.checks.slice().reverse().filter((c) => (own[c.by] = (own[c.by] || 0) + 1) <= MAX.checks).reverse();
  for (const c of l.checks) {
    const f = ruleCheck(seenBy(l, c.role), c.text).concat(c.findings.filter((x) => x.by === "brain" && x.rule && typeof source(x.rule) !== "string"));
    if (JSON.stringify(f) !== JSON.stringify(c.findings)) { c.findings = f; c.again = now(); }
  }
}

// ── Who was told an answer that turned out to be wrong. ─────────────────────────────────────────────
// A person was told an answer in a reply that was sent (staff) or on the page (asks). When the answer changes, each of
// them is kept with the words they heard until they know the new ones. Heard and now are the same again (an undo): nobody
// is told anything. A message goes out only when the owner approves it, and the page tells the people who asked there.
const textOf = (l, id) => { const a = l.answers.find((x) => x.id === id), n = l.notes.find((x) => x.id === (a ? a.note : id)); return n ? n.text : a ? a.a : null; };
const rootOf = (l, id) => { const n = l.notes.find((x) => x.id === id); return n && n.answer ? n.answer : id; };
export const byChat = (p) => p.where === "slack" || p.where === "email";
export const toldNow = (f, p) => { p.status = "sent"; p.sentAt = now(); p.heard = f.now; delete p.askedAt; };
// o: by (who changed it, they know), since (only people told after this), ids (only these answers).
export function corrections(was, l, o = {}) {
  const R = managersOnly(was, "staff"), after = (t, u) => new Date(t).getTime() > new Date(u).getTime();
  for (const id of new Set(o.ids || was.answers.concat(was.notes.filter((n) => !n.answer)).map((x) => x.id).concat(l.fixes.map((f) => f.answer)))) {
    const before = textOf(was, id), text = textOf(l, id); if (before === text || (before && text && plain(before) === plain(text))) continue;
    let f = l.fixes.find((x) => x.answer === id); const people = f ? f.people : [], item = was.answers.find((a) => a.id === id) || was.notes.find((n) => n.id === id);
    const told = before == null ? [] : was.staff.filter((s) => s.status === "sent" && !s.managers && (s.answer ? rootOf(was, s.answer) === id : score(s.q, item) >= GOOD)).map((s) => ({ who: s.who, where: s.where, channel: s.channel, q: s.q, asked: s.asked, at: s.sentAt || s.asked }))
      .concat(was.asks.filter((k) => [k.found].concat(k.also || []).some((x) => x && rootOf(was, x) === id) && !(R.has(id) && k.role === "viewer")).map((k) => ({ who: k.who, where: "page", q: k.q, asked: k.at, at: k.at })))
      .filter((p) => !(o.by && same(p.who, o.by)) && (!o.since || after(p.at, o.since)) && (isExample(l) || Date.now() - new Date(p.at) < 90 * 864e5));
    for (const p of told) {
      const old = people.find((x) => same(x.who, p.who) && x.where === p.where);
      if (!old) people.push(Object.assign(p, { heard: before })); else if (after(p.at, old.sentAt || old.at)) Object.assign(old, p, { heard: before });
    }
    const left = people.filter((p) => text == null || plain(p.heard) !== plain(text));
    l.fixes = l.fixes.filter((x) => x !== f); if (!left.length) continue;
    for (const p of left) { p.status = "waiting"; delete p.sentAt; delete p.askedAt; }
    f = { id: "x-" + id, answer: id, q: item ? item.q : f.q, old: left[0].heard, now: text, at: now(), people: left, paths: [...new Set(pathsOf(item).concat(f ? f.paths : []))] };
    if (o.by) f.by = o.by; if (R.has(id)) f.managers = true;
    l.fixes.push(f);
  }
  l.fixes = trim(l.fixes, MAX.fixes, (f) => f.people.some((p) => p.status === "waiting" || p.status === "asked")); drafts(l);
}
// The message each correction would send. A managers-only answer is never in one, whatever was typed before.
function drafts(l) {
  const R = managersOnly(l, "staff");
  for (const f of l.fixes) {
    if (textOf(l, f.answer) != null) { if (R.has(f.answer)) f.managers = true; else delete f.managers; }
    const hide = f.managers || f.paths.some((p) => privatePath(l, p, "staff"));
    if (hide || !f.edited) { delete f.edited; f.draft = line(hide ? `The answer you got to \u201c${f.q}\u201d has changed. ${forManagers(l)}` : f.now == null ? `The answer you got to \u201c${f.q}\u201d was wrong. Ask ${ownerName(l)} before you go by it.` : `The answer you got to \u201c${f.q}\u201d has changed. It is now: ${f.now}`, 1100); }
  }
}

// ── Who sees what. A file or folder in private is for managers, or for the owner only. A held document is new. ──
// role: "viewer" gets neither. "editor" gets all but the owner's own and the personal ones. "staff" is a reply that goes
// out of Cabinet after the owner approves it: it may use a new document, never a private or a personal one.
const within = (p, top) => !!p && (p === top || p.startsWith(top + "/"));
export const idFor = (pre, rel) => pre + (slug(rel).slice(-40).replace(/^-+/, "") || "x") + "-" + crypto.createHash("sha1").update(rel).digest("hex").slice(0, 8);
// Compared without case or accents' spelling: on many computers PAY.md opens pay.md.
// The same goes for letters that fold into others there, like a long s or a joined fi.
const low = (p) => p.normalize("NFKC").toUpperCase().normalize("NFKC"), key1 = (p) => low(norm(p)), key2 = (p) => low(canon(low(norm(p))));
// The name a file really has on this computer, whatever spelling opened it.
export function trueName(p) {
  const rel = norm(p); if (!rel || rel.startsWith("..") || rel.includes("\0")) return rel;
  for (const base of [vault, root]) try { const top = fs.realpathSync.native(base), r = path.relative(top, fs.realpathSync.native(path.join(base, rel))).split(path.sep).join("/"); return r.startsWith("..") || r.startsWith(appName + "/") ? rel : r; } catch { }
  return rel;
}
const marked = (l, p) => { const a = key1(p), b = key2(p); return (l.private || []).filter((x) => within(a, key1(x.path)) || within(b, key2(x.path))); };
export function privatePath(l, p, role = "viewer") {
  if (!p || role === "owner") return false;
  if (marked(l, p).some((x) => role !== "editor" || x.level === "owner")) return true;
  const k = key2(p), h = (l.held || []).find((x) => key2(x.path) === k); return !!h && (role === "viewer" || !!h.why);
}
// The files an answer or team answer stands on.
const pathsOf = (x) => ((x && x.sources) || []).map((s) => s.path).filter(Boolean).concat(x && x.from && x.from.path ? [x.from.path] : []);
// Every file named anywhere inside something, like the two sides of a disagreement or the old and new words of a rule.
const allPaths = (v, k) => typeof v === "string" ? (k === "path" || k === "links" || k === "unlinks" || k === "paths" ? [v] : []) : Array.isArray(v) ? v.flatMap((x) => allPaths(x, k)) : v && typeof v === "object" ? Object.entries(v).flatMap(([n, x]) => allPaths(x, n)) : [];
// Every answer and team answer this role may not see, by id. A team answer that corrects an answer shares its answer's mark.
export function managersOnly(l, role = "viewer") {
  const out = new Set(), mine = (x) => x && ((x.managers && role !== "editor" && role !== "owner") || pathsOf(x).some((p) => privatePath(l, p, role)));
  for (const a of l.answers) if (mine(a)) out.add(a.id);
  for (const n of l.notes) if (mine(n)) out.add(n.id);
  // An answer that quotes a team answer is as private as that one, and so is what stands on it in turn.
  for (let n = -1; n !== out.size;) {
    n = out.size;
    for (const a of l.answers) if ((a.note && (out.has(a.id) || out.has(a.note))) || (a.sources || []).some((s) => s.note && out.has(s.note))) { out.add(a.id); if (a.note) out.add(a.note); }
    for (const x of l.notes) if (x.answer && out.has(x.answer)) out.add(x.id);
  }
  return out;
}
export const ownerName = (l) => (l.settings && l.settings.owner) || "the owner";
export const forManagers = (l) => `That one is for managers. Ask ${ownerName(l)}.`;
// What one person sees. What they may not read is taken out, and so is what is somebody else's own: the words another
// person typed into Ask, the texts they checked, and, for staff, who asked what. With no name it is the copy everyone
// shares (brain/data/latest.json), so it holds nobody's questions.
export function viewFor(full, who = {}) {
  const l = JSON.parse(JSON.stringify(full)), role = who.role === "owner" || who.role === "editor" ? who.role : "viewer", viewer = role === "viewer", me = (n) => !!who.name && same(n || "", who.name);
  const R = managersOnly(l, role), priv = (p) => privatePath(l, p, role), hidden = (x) => !!x && (R.has(x.id) || (viewer && !!x.managers) || allPaths(x).some(priv));
  if (role !== "owner") {
    // What was taken away stays as private as it was when it was last here. One nobody knows about any more counts as private.
    const here = new Set(l.answers.concat(l.notes).map((x) => x.id)), last = new Map(); for (const e of l.edits) for (const k of Object.keys({ ...e.before, ...e.after })) if (/^(answers|notes)\//.test(k) && (e.after[k] || e.before[k])) last.set(k.slice(k.indexOf("/") + 1), e.after[k] || e.before[k]);
    for (const id of l.flags.map((f) => f.target).concat(l.asks.map((k) => k.found), l.fixes.map((f) => f.answer))) if (id && !here.has(id) && !last.has(id)) R.add(id);
    for (let n = -1; n !== R.size;) { n = R.size; for (const [id, x] of last) if (!here.has(id) && (hidden(x) || R.has(x.answer) || R.has(x.note) || (x.sources || []).some((s) => R.has(s.note)))) R.add(id); }
    l.answers = l.answers.filter((a) => !R.has(a.id)); l.notes = l.notes.filter((n) => !R.has(n.id));
    l.staff = l.staff.filter((x) => !R.has(x.answer) && !x.sources.some((y) => priv(y.path)));
    l.gaps = l.gaps.filter((g) => !(g.sides || []).some((y) => priv(y.path)) && !R.has(g.answer) && !R.has(g.note));
    l.changes = l.changes.filter((c) => !priv(c.old.path) && !priv(c.new.path)).map((c) => Object.assign(c, { answers: c.answers.filter((id) => !R.has(id)) }, c.redo && { redo: c.redo.filter((id) => !R.has(id)) }, c.before && { before: viewer ? [] : c.before.filter((x) => !hidden(x) && !(x.note && R.has(x.note.id))) }));
    // A newer rule they may not read yet changed this answer: they are told it is being checked, not that it is fine.
    for (const a of l.answers) for (const k of ["outdated", "newer"]) if (a[k] && !l.changes.some((c) => c.id === a[k])) { delete a[k]; a.checking = true; }
    l.asked = l.asked.filter((x) => !priv(x.path) && !(x.answer && priv(x.answer.path)));
    l.edits = l.edits.filter((e) => !Object.keys(e.after || {}).concat(Object.keys(e.before || {})).some((k) => k.startsWith("private/") || k.startsWith("held/") || R.has(k.slice(k.indexOf("/") + 1)) || hidden(e.before[k]) || hidden(e.after[k]) || (k.startsWith("flags/") && R.has(((e.before[k] || e.after[k]) || {}).target))));
    for (const sh of l.sheets) for (const k of SHEET) sh.sections[k] = (sh.sections[k] || []).filter((x) => !priv(x.path));
    l.roles = l.roles.filter((x) => !priv(x.path));
    l.handbook = (l.handbook || []).map((t) => ({ topic: t.topic, items: t.items.filter((i) => !R.has(i.id)) })).filter((t) => t.items.length);
    // A folder counts only the documents they may open, and one they may open nothing in is not named.
    l.sources = l.sources.filter((s) => { if (!s.path) return true; if (priv(s.path)) return false; const inside = (p) => within(p, s.path), n = (l.docs || []).filter((d) => inside(d.path) && priv(d.path)).length; if (!n) return true; if (s.unit !== "messages") s.count = Math.max(0, s.count - n); s.answered = l.answers.filter((a) => (a.sources || []).some((x) => x.path && inside(x.path))).length; s.asked = l.asked.filter((a) => inside(a.path)).length; return (l.docs || []).some((d) => inside(d.path) && !priv(d.path)); });
    l.unused = (l.unused || []).filter((u) => !priv(u.path)); l.unusedCount = l.unused.length; l.docs = (l.docs || []).filter((d) => !priv(d.path)); l.rights = l.rights.filter((x) => !priv(x.path));
    // A flag that quotes a document they may not open says only that the answer is being checked.
    l.flags = l.flags.filter((f) => !R.has(f.target)).map((f) => { if (!allPaths(f).some(priv)) return f; const { path: p, paths, quote, title, ...rest } = f; return { ...rest, text: "This answer is being checked." }; });
    for (const k of l.asks) { if (k.also) k.also = k.also.filter((x) => !R.has(x)); if (R.has(k.found)) { k.found = null; k.managers = true; delete k.topic; } }
    if (l.stats) { const open = new Set(l.handbook.map((t) => t.topic).concat(l.asked.map((x) => x.topic), l.asks.map((k) => k.topic))); l.stats.topics = (l.stats.topics || []).filter((t) => open.has(t.topic)); }
    for (const v of Object.values(l.siteViews || {})) {
      for (const k of ["access", "rules", "files", "asked"]) v[k] = v[k].filter((x) => !priv(x.path) && !R.has(x.answer));
      v.flags = v.flags.filter((f) => !R.has(f.target)).map((f) => { const x = l.flags.find((y) => y.id === f.id); return x ? { ...f, text: x.text } : f; });
    }
    for (const sh of l.sites) { sh.links = sh.links.filter((p) => !priv(p)); sh.rules = sh.rules.filter((id) => !R.has(id)); }
    l.private = viewer ? [] : l.private.filter((x) => x.level !== "owner"); l.held = viewer ? [] : l.held.filter((x) => !x.why);
    l.fixes = l.fixes.filter((f) => !R.has(f.answer) && !(viewer && f.managers) && !f.paths.some(priv));
  }
  l.checks = l.checks.filter((c) => me(c.by)); for (const c of l.checks) c.findings = c.findings.map((f) => R.has(f.answer) || (f.rule && (priv(f.rule.path) || R.has(f.rule.note))) ? { said: f.said, sentence: f.sentence, state: "unknown" } : f);
  l.asks = l.asks.map((k) => me(k.who) ? k : Object.assign({ id: k.id, at: k.at, found: k.found }, k.topic ? { topic: k.topic } : {}));
  // A manager's own unanswered question is theirs, and the owner's. Staff questions are for every manager.
  l.gaps = l.gaps.filter((g) => me(g.by) || (viewer ? false : !g.own || (role === "owner" && g.own === "owner")));
  for (const v of Object.values(l.siteViews || {})) v.asked = viewer ? [] : v.asked.filter((x) => x.where !== "ask bar" || me(x.who));
  if (viewer) {
    l.staff = l.staff.map((x) => ({ id: x.id, answer: x.answer, asked: x.asked, status: x.status === "sent" ? "sent" : "asked", sources: [] })); l.asked = l.asked.map((x) => ({ id: x.id, asked: x.asked, topic: x.topic }));
    l.edits = l.edits.map(({ id, by, kind, q, text, at, undone }) => ({ id, by, kind, q, text, at, undone, before: {}, after: {} })); l.team = []; if (l.stats) delete l.stats.people;
    for (const id of l.asked) id.id = "m-" + crypto.createHash("sha1").update(id.id).digest("hex").slice(0, 8);
    // Of the corrections, only their own, and never an old or drafted text.
    l.fixes = l.fixes.map((f) => ({ id: f.id, answer: f.answer, q: f.q, now: f.now, at: f.at, people: f.people.filter((p) => p.where === "page" && me(p.who)).map((p) => ({ who: p.who, where: p.where, at: p.at, status: p.status })) })).filter((f) => f.people.length);
    l.view = "staff";
  }
  return l;
}
// Puts each file where who sees it says: a private one, a new copy under read/, and a new file added on the page go into
// the vault, and one that is shared goes back to its place. A file someone put into files/ by hand moves only once it is
// marked. Files outside files/ and read/ are other people's places, and stay.
export function shelve(l) {
  if (isExample(l)) return;
  const move = (from, to) => { if (!fs.existsSync(from) || fs.existsSync(to)) return; fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(from, to); };
  const walk = (base, rel, f) => { let list = []; try { list = fs.readdirSync(path.join(base, rel), { withFileTypes: true }); } catch { return; } for (const e of list) { if (e.name.startsWith(".")) continue; const r = rel ? rel + "/" + e.name : e.name; if (e.isDirectory()) walk(base, r, f); else if (e.isFile()) f(r); } };
  const added = (r) => (l.held || []).some((x) => x.added && canon(x.path) === canon(r));
  for (const top of ["files", "read"]) walk(root, top, (r) => { if (top === "read" ? privatePath(l, r) : marked(l, r).length || added(r)) move(path.join(root, r), path.join(vault, r)); });
  walk(vault, "", (r) => { if (!privatePath(l, r)) move(path.join(vault, r), path.join(root, r)); });
  // Still in the cabinet's own files, where anyone the cabinet is shared with can open it: the page says so.
  for (const x of l.private.concat(l.held)) if (fs.existsSync(path.join(root, x.path))) x.loose = true; else delete x.loose;
}

// ── Flags: "This is wrong". The answer or team answer a flag is on, and the open flag on an item. ──────────
export const flagTarget = (l, f) => f.kind === "note" ? l.notes.find((n) => n.id === f.target) : l.answers.find((a) => a.id === f.target);
export const openFlag = (l, id) => l.flags.find((f) => f.status === "open" && f.target === id) || null;
const removedByTeam = (l, id) => l.flags.some((f) => f.target === id && f.status === "removed");

// ── Sites and customers: a view of each, built from the files. Every line is copied from its file. ──────
const ACCESS = /\b(gate|gates|keys?|codes?|park|parking|access|entry|enter|buzz|buzzer|intercom|reception|sign in|signs in|alarm|lift|concierge|caretaker|door|doors|lanyard|fob|key safe|loading bay)\b/i;
const RULEISH = /\b(only|never|must|no|not|always|need|needs|before|after|until|between|ask|call)\b/i;
const reOf = (n) => new RegExp("(^|[^a-z0-9])" + String(n).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+") + "($|[^a-z0-9])", "i");
// The text files Brain can quote: inside this cabinet, not hidden, not the Brain's own, not audio. At most FILES, and the page says when there are more.
const FILES = 5000;
function textFiles() {
  const out = [], walk = (rel) => {
    for (const e of ls(rel)) {
      if (out.length >= FILES || e.name.startsWith(".")) continue;
      const r = rel ? rel + "/" + e.name : e.name;
      if (!demoOk && /\[DEMO\]/.test(r)) continue;
      if (e.isDirectory()) { if (r !== appName) walk(r); } else if (!AUDIO.test(e.name) && /\.(md|txt|eml|csv)$/i.test(e.name)) out.push(r);
    }
  };
  walk(""); if (demoOk) for (const p of demoPaths()) if (!out.includes(p)) out.push(p);
  return out.filter((r) => r !== "notes.md" && r !== "index.md");
}
const words40 = (t) => { const w = String(t).trim().split(/\s+/); return w.length > 40 ? w.slice(0, 40).join(" ") : w.join(" "); };
// One line of a file as a quote: its words without the markdown around them, or a chat message with who and when.
function lineQuote(raw) {
  const m = /^\*\*(\d{4}-\d\d-\d\d) (\d\d:\d\d) · (.+?):\*\*\s*(.*)$/.exec(raw);
  if (m) { const d = new Date(m[1] + "T" + m[2]); return isNaN(d) ? null : { quote: words40(m[4]), who: m[3].trim(), at: d.toISOString() }; }
  const t = raw.replace(/^\s*(?:[-*]|\d+\.)\s+/, "").replace(/^\s*>\s*/, "").replace(/\|/g, " ").replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();
  return t && /[a-z]/i.test(t) && !/^[-: ]+$/.test(t) ? { quote: words40(t) } : null;
}
function siteView(l, site, files, cache) {
  const names = [site.name].concat(site.aliases || []).filter(Boolean), res = names.map(reOf);
  const named = (t) => res.some((r) => r.test(t)), v = { access: [], rules: [], files: [], asked: [], flags: [] }, seen = new Set();
  const keep = (list, rel, q, extra) => { const key = list + "|" + rel + "|" + q.quote; if (seen.has(key)) return; const r = source({ path: rel, quote: q.quote }); if (typeof r === "string") return; seen.add(key); v[list].push(Object.assign({ path: r.path, quote: r.quote, title: r.title }, q.who ? { who: q.who, at: q.at } : {}, extra || {})); };
  for (const rel of files) {
    const text = cache(rel); if (text == null) continue;
    const linked = (site.links || []).includes(rel), unlinked = (site.unlinks || []).includes(rel);
    if (unlinked) continue;
    const lines = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").split(/\r?\n/);
    let section = 0, first = null, hit = false;
    const body = /\.eml$/i.test(rel) ? lines.slice(Math.max(0, lines.findIndex((x) => !x.trim()))) : lines;
    for (const raw of body) {
      const h = /^(#{1,4})\s+(.*)$/.exec(raw);
      if (h) { section = named(h[2]) ? h[1].length : section && h[1].length > section ? section : 0; if (named(h[2])) { hit = true; if (!first) first = lineQuote(h[2]); } continue; }
      const q = lineQuote(raw); if (!q) continue;
      const here = named(raw);
      if (!here && !section) continue;
      hit = true; if (!first && here) first = q;
      if (/\?\s*$/.test(q.quote)) continue; // a question is not a rule: it shows under what the team asked
      if (ACCESS.test(q.quote)) keep("access", rel, q);
      else if (section && RULEISH.test(q.quote)) keep("rules", rel, q);
    }
    if (hit || linked) {
      // A linked file that never names the place: its first real sentence, or the mail's subject.
      if (!first) { const subj = /\.eml$/i.test(rel) && /^Subject:\s*(.+)$/im.exec(text); first = subj ? { quote: words40(subj[1].trim()) } : null; for (const raw of body) { if (first) break; const q = lineQuote(raw.replace(/^#+\s*/, "")); if (q && q.quote.split(" ").length >= 4) first = q; } }
      if (first) keep("files", rel, first, linked ? { linked: true } : {});
    }
  }
  // Saved answers that name the place, and the ones Brain linked: each with the quote it stands on.
  for (const a of l.answers) {
    if (!(site.rules || []).includes(a.id) && !named([a.q, a.a].concat(a.also || [], a.sources.map((x) => x.quote || "")).join(" \n "))) continue;
    const s0 = a.sources.find((x) => x.path); const n = a.note ? l.notes.find((x) => x.id === a.note) : null;
    v.rules.push({ answer: a.id, q: a.q, a: n ? n.text : a.a, path: s0 ? s0.path : undefined, quote: s0 ? s0.quote : undefined, title: s0 ? s0.title : undefined, team: n ? (n.changed || n).by : undefined });
  }
  // A saved answer standing on a line of the sheet stands in for that line.
  v.rules = v.rules.filter((x) => x.answer || !v.rules.some((y) => y.answer && y.path === x.path && same(y.quote || "", x.quote)));
  for (const n of l.notes) if (!n.answer && ((site.rules || []).includes(n.id) || named(n.q + " \n " + n.text))) v.rules.push({ answer: n.id, q: n.q, a: n.text, team: (n.changed || n).by, path: n.from ? n.from.path : undefined, quote: n.from ? n.from.quote : undefined, title: n.from ? n.from.title : undefined });
  // What the team asked about it: staff messages (quoted from their chat), drafted staff questions, and the ask bar.
  for (const x of l.asked) if (named(x.q)) v.asked.push({ q: x.q, who: x.who, where: x.where, at: x.asked, path: x.path, quote: x.q, title: titleOf(x.path) });
  for (const x of l.staff) if (named(x.q) && !v.asked.some((y) => same(y.q, x.q))) v.asked.push({ q: x.q, who: x.who, where: x.where, at: x.asked });
  for (const x of l.asks) if (named(x.q)) v.asked.push({ q: x.q, who: x.who, where: "ask bar", at: x.at });
  v.asked.sort((x, y) => String(y.at).localeCompare(String(x.at))); v.asked = v.asked.slice(0, 12);
  const ids = new Set(v.rules.map((r) => r.answer));
  for (const f of l.flags) if (f.status === "open" && (ids.has(f.target) || named(f.text + " \n " + (f.q || "")))) v.flags.push(f.id);
  v.flags = v.flags.map((id) => l.flags.find((f) => f.id === id)).map((f) => ({ id: f.id, target: f.target, q: f.q, text: f.text, by: f.by, at: f.at }));
  return v;
}
function siteViews(l) {
  const files = l.sites.length ? textFiles() : [], texts = new Map(), cache = (rel) => { if (!texts.has(rel)) texts.set(rel, sourceText(rel)); return texts.get(rel); };
  const out = {}; for (const s of l.sites) out[s.id] = siteView(l, s, files, cache);
  return out;
}
// The files a person can link to a site: path and title.
export const fileList = () => { demoOk = isExample(current()); try { return textFiles().map((rel) => ({ path: rel, title: titleOf(rel) })); } finally { demoOk = true; } };
// Which site a question or an answer names, for the page to offer the site's view from it.
export function sitesNamed(l, text) { return l.sites.filter((s) => [s.name].concat(s.aliases || []).some((n) => reOf(n).test(String(text || "")))).map((s) => s.id); }

// ── What the owner does with a change on the page (the page's server calls these, then commits). ───────
// update: each answer that used the old words moves onto the new quote. Its wording changes only where the one
// changed number or the words Brain named can be swapped; otherwise it is marked for Brain to redo.
// A figure counts only when it stands whole: "5 days" is not in "15 days", and "$78" is not in "$780" or "$78.50".
const wholeOf = (w) => new RegExp("(?<![\\p{L}\\p{N}])(?<!\\d[.,:/–-])" + String(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\p{L}\\p{N}])(?![.,:/]\\d)", "gu");
const says = (t, w) => wholeOf(w).test(t), swapIn = (t, s) => t.replace(wholeOf(s.from), () => s.to);
export function changeAct(l, c, act, person) {
  if (act === "update") {
    if (c.status !== "open") return "This one is already decided. Undo it first.";
    // A rule that starts later: the answers keep the rule that stands today, and startDue moves them on the day.
    if (c.from && c.from > localDay()) { Object.assign(c, { status: "updated", due: true, doneAt: now(), doneBy: person }); return { redo: [] }; }
    c.before = []; const redo = [];
    for (const id of c.answers) {
      const a = l.answers.find((x) => x.id === id); if (!a) continue;
      c.before.push({ id, a: a.a, sources: a.sources, at: a.at, approved: a.approved || null });
      // The page shows the team's correction, not the answer under it. The one changed figure is swapped there too; a
      // correction that says neither figure waits in Needs you for a person, in its own words.
      const n = a.note && l.notes.find((x) => x.id === a.note);
      if (n && c.swap && says(n.text, c.swap.from)) { c.before[c.before.length - 1].note = { id: n.id, text: n.text, changed: n.changed || null }; n.text = swapIn(n.text, c.swap); n.changed = { by: person, at: now() }; delete n.checked; }
      else if (n && !(c.swap && says(n.text, c.swap.to)) && !openFlag(l, id)) {
        const f = { id: "f-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), target: id, kind: "answer", q: a.q, text: line("The rule behind this changed. The newer document says: " + c.new.quote, 300), by: person, where: "page", at: now(), status: "open", paths: [c.new.path] };
        l.flags.push(f); c.before[c.before.length - 1].flag = f.id;
      }
      if (c.swap && says(a.a, c.swap.from)) {
        a.a = swapIn(a.a, c.swap); a.at = now(); delete a.approved;
        a.sources = a.sources.map((s) => overlaps(s, c.old) ? { path: c.new.path, quote: c.new.quote, title: c.new.title, date: c.new.date } : s);
        if (!a.sources.some((s) => s.path === c.new.path && s.quote === c.new.quote)) a.sources = [{ path: c.new.path, quote: c.new.quote, title: c.new.title, date: c.new.date }].concat(a.sources).slice(0, 3);
      } else { a.redo = c.id; redo.push(id); }
    }
    c.status = "updated"; c.doneAt = now(); c.doneBy = person; if (redo.length) c.redo = redo; else delete c.redo;
    return { redo };
  }
  if (act === "keep") {
    if (c.status !== "open") return "This one is already decided. Undo it first.";
    const n = { id: "n-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), q: c.q, text: c.old.quote, by: person, at: now(), from: { path: c.old.path, title: c.old.title, quote: c.old.quote }, change: c.id };
    l.notes.push(n); c.status = "kept"; c.note = n.id; c.doneAt = now(); c.doneBy = person;
    return { redo: [] };
  }
  if (act === "undo") {
    if (c.status === "updated") {
      for (const b of c.before || []) { const a = l.answers.find((x) => x.id === b.id); if (!a) continue; a.a = b.a; a.sources = b.sources; a.at = b.at; if (b.approved) a.approved = b.approved; else delete a.approved; delete a.redo; const n = b.note && l.notes.find((x) => x.id === b.note.id); if (n) { n.text = b.note.text; if (b.note.changed) n.changed = b.note.changed; else delete n.changed; } if (b.flag) l.flags = l.flags.filter((f) => f.id !== b.flag || f.status !== "open"); }
    } else if (c.status === "kept") l.notes = l.notes.filter((n) => n.id !== c.note);
    else return "There is nothing to undo here.";
    c.status = "open"; for (const k of ["before", "redo", "note", "doneAt", "doneBy", "due"]) delete c[k];
    return { redo: [] };
  }
  return "A change is updated, kept or undone.";
}

// The approved changes that start today or earlier take effect. Returns the new index, or null when there is none.
// The press that approved one keeps what moved, so its Undo puts all of it back.
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function startDue(l) {
  let out = null;
  for (const id of l.changes.filter((c) => c.due && c.from <= localDay()).map((c) => c.id)) {
    const was = out || l, next = copy(was), c = next.changes.find((x) => x.id === id), by = c.doneBy, doneAt = c.doneAt;
    delete c.due; c.status = "open"; changeAct(next, c, "update", by); c.doneAt = doneAt;
    out = build({}, next).l;
    const x = logEdit(was, out, { by, kind: "update", q: c.q }), e = out.edits.slice().reverse().find((y) => y !== x && !y.undone && y.kind === "update" && y.after["changes/" + id]);
    if (x) { out.edits = out.edits.filter((y) => y !== x); if (e) { for (const k of Object.keys(x.after)) { if (!(k in e.after)) e.before[k] = x.before[k]; e.after[k] = x.after[k]; } } undoable(out); }
    corrections(was, out, { by });
  }
  return out;
}

// ── Check it against our rules: the instant check. No agent, nothing guessed. ─────────────────────────
// It finds figures in the pasted text (money, percentages, times, and counts of days, weeks, hours, minutes, months or
// cents), then the saved rule that talks about the same thing: a checked quote (or a team answer) with a figure of the
// same kind, sharing at least two words with the pasted sentence near it. Same figure: Matches. Another figure: Clashes.
// A rule a newer source replaced: Out of date rule. A figure with no such rule is unknown, and
// the page says it was not checked.
const NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30, forty: 40, sixty: 60, ninety: 90 };
const digits = (t) => new Set([...String(t).toLowerCase().replace(/(\d),(?=\d{3})/g, "$1").matchAll(/\d+(?:\.\d+)?/g)].map((m) => String(Number(m[0]))).concat(String(t).toLowerCase().split(/[^a-z]+/).filter((w) => NUMBERS[w]).map((w) => String(NUMBERS[w]))));
// A number as people write it: 1,200 and 1.200 euros are twelve hundred, 2,5 is two and a half, and 3-5 is one figure, a range.
const NUM = "\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:[.,]\\d+)?", BIG = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, bn: 1e9, billion: 1e9 };
const valueOf = (t, euro) => Number(euro && /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) ? t.replace(/,/g, "") : t.replace(",", "."));
const FIGURE = new RegExp(`([$\\u20ac\\u00a3])\\s?(\\d{1,3}(?:\\.\\d{3})+(?:,\\d+)?(?![\\d])|${NUM})(?:\\s?[-\\u2013]\\s?[$\\u20ac\\u00a3]?(${NUM}))?(?:\\s?(thousand|million|billion|k|mn?|bn)\\b)?|(?<!\\d|\\d[.,])(?:(${NUM})\\s?(?:[-\\u2013]|(?<!\\bfrom\\s+(?:${NUM})\\s?)to\\b)\\s?)?(${NUM})\\s?%|\\b(\\d{1,2})(?::(\\d\\d))?\\s?(am|pm)\\b|(?<!\\d|\\d[.,])(?:(${NUM})\\s?(?:[-\\u2013]|(?<!\\bfrom\\s+(?:${NUM})\\s?)to\\b)\\s?)?(${NUM})\\s+(days?|weeks?|hours?|hrs?|minutes?|mins|months?|cents?)\\b`, "gi");
const UNITS = { day: "day", days: "day", week: "week", weeks: "week", hour: "hour", hours: "hour", hr: "hour", hrs: "hour", minute: "minute", minutes: "minute", mins: "minute", month: "month", months: "month", cent: "cent", cents: "cent" };
function figures(sentence) {
  const out = [], span = (a, b) => a == null ? b : a + "-" + b;
  for (const m of String(sentence).matchAll(FIGURE)) {
    let kind, value;
    if (m[1]) { const x = (t) => valueOf(t, m[1] === "\u20ac") * (m[4] ? BIG[m[4].toLowerCase()] : 1); kind = "money" + (m[1] === "$" ? "" : m[1]); value = m[3] ? span(x(m[2]), x(m[3])) : x(m[2]); }
    else if (m[6] != null) { kind = "percent"; value = span(m[5] == null ? null : valueOf(m[5]), valueOf(m[6])); }
    else if (m[7] != null) { kind = "time"; value = (Number(m[7]) % 12 + (/pm/i.test(m[9]) ? 12 : 0)) * 60 + Number(m[8] || 0); }
    else { kind = UNITS[m[12].toLowerCase()]; value = span(m[10] == null ? null : valueOf(m[10]), valueOf(m[11])); }
    out.push({ kind, value, text: m[0], at: m.index, end: m.index + m[0].length });
  }
  return out;
}
const words = (s) => tokens(s).filter((w) => !/\d/.test(w));
// The words around a figure, inside its sentence: eight on each side.
function near(sentence, f) {
  const before = sentence.slice(0, f.at).split(/\s+/).filter(Boolean).slice(-8).join(" "), after = sentence.slice(f.end).split(/\s+/).filter(Boolean).slice(0, 8).join(" ");
  return words(before + " " + after);
}
const sentences = (t) => String(t).split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
function rules(l) {
  const out = [], add = (text, from, extra) => { for (const sen of sentences(text)) for (const f of figures(sen)) out.push(Object.assign({ f, ctx: near(sen, f) }, from, extra)); };
  for (const a of l.answers) {
    if (a.stale || a.note) continue;
    for (const s of a.sources) if (!s.note) add(s.quote, { rule: { path: s.path, quote: s.quote, title: s.title } }, { answer: a.id, outdated: !!a.outdated });
  }
  for (const n of l.notes) add(n.text, { rule: { note: n.id, quote: n.text, title: "Team answer by " + String((n.changed || n).by || "").split(" ")[0] } }, { answer: n.answer || n.id, outdated: false });
  // Two documents that disagree, with nobody's decision yet: a figure from either side is disputed, not right.
  for (const g of l.gaps || []) if (g.kind === "conflict" && g.status === "open") for (const x of g.sides) add(x.quote, { rule: { path: x.path, quote: x.quote, title: x.title } }, { gap: g.id, disputed: true });
  return out;
}
// The other numbers in a sentence: a bay, a phone number, a date. They are only ever the same as a saved one, or unknown.
function others(sen, figs) {
  const out = []; for (const m of sen.matchAll(/\d[\d,.:/-]*(?:st|nd|rd|th)?/gi)) { const text = m[0].replace(/[,.:/-]+$/, ""), end = m.index + text.length; if (figs.some((f) => m.index < f.end && end > f.at) || (/^\s*$/.test(sen.slice(0, m.index)) && /^[.)]\s/.test(sen.slice(end)))) continue; out.push({ kind: "number", text, at: m.index, end }); }
  return out;
}
const show = (kind, v) => kind.startsWith("money") ? (kind[5] || "$") + (Number.isInteger(v) ? v.toLocaleString("en-US") : v.toFixed(2)) : kind === "percent" ? v + "%" : kind === "time" ? (((Math.floor(v / 60) + 11) % 12) + 1) + (v % 60 ? ":" + String(v % 60).padStart(2, "0") : "") + (v >= 720 ? "pm" : "am") : null;
export function ruleCheck(l, text) {
  const all = rules(l), findings = [], said = l.answers.filter((a) => !a.stale && !a.note && !a.outdated).flatMap((a) => a.sources.filter((x) => x.path).map((x) => ({ text: x.quote, rule: { path: x.path, quote: x.quote, title: x.title }, answer: a.id }))).concat(l.notes.map((n) => ({ text: n.text, rule: n.from ? { path: n.from.path, quote: n.from.quote, title: n.from.title } : { note: n.id, quote: n.text, title: "Team answer by " + ((n.changed && n.changed.by) || n.by || "the team") }, answer: n.answer || n.id })));
  for (const sen of sentences(text)) {
    const figs = figures(sen);
    for (const f of figs) {
      const ctx = near(sen, f), cand = all.filter((r) => r.f.kind === f.kind).map((r) => ({ r, n: r.ctx.filter((w) => ctx.includes(w)).length })).filter((x) => x.n >= 2);
      if (!cand.length) { findings.push({ said: f.text, sentence: sen, state: "unknown" }); continue; }
      cand.sort((x, y) => y.n - x.n || (y.r.disputed ? 1 : 0) - (x.r.disputed ? 1 : 0) || (x.r.f.value === f.value ? -1 : 1));
      const top = cand.filter((x) => x.n === cand[0].n), best = top.find((x) => x.r.disputed) || top.find((x) => x.r.f.value === f.value) || cand[0]; let r = best.r;
      const state = r.disputed ? "disputed" : r.outdated ? "outdated" : r.f.value === f.value ? "match" : "clash";
      // "8am to 5pm" holds two times. The ones this sentence says already are right; a fix is offered only when one is left.
      let sureOf = false;
      if (state === "clash") { const left = top.map((x) => x.r).filter((y) => !y.disputed && !y.outdated && !figs.some((z) => z !== f && z.kind === f.kind && z.value === y.f.value)); if (new Set(left.map((y) => y.f.value)).size === 1) { r = left[0]; sureOf = true; } }
      const x = { said: f.text, sentence: sen, state, rule: r.rule, answer: r.answer }; if (r.gap) x.gap = r.gap;
      const a = state === "outdated" && l.answers.find((y) => y.id === r.answer), c = a && l.changes.find((y) => y.id === a.outdated); if (c) x.rule = { path: c.new.path, quote: c.new.quote, title: c.new.title };
      // Fix this line: only a single figure swapped, written the way the rule writes it.
      if (sureOf) x.to = typeof f.value === "string" || typeof r.f.value === "string" || /[a-z]/i.test(r.f.text) && f.kind.startsWith("money") ? r.f.text : show(f.kind, r.f.value) || f.text.replace(/^\d[\d.,]*/, r.f.value.toLocaleString("en-US"));
      findings.push(x);
    }
    for (const f of others(sen, figs)) {
      const ctx = near(sen, f), hit = said.find((x) => new RegExp("(?<!\\d|\\d[.,:/-])" + f.text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?!\\d|[.,:/-]\\d)", "i").test(x.text) && words(x.text).filter((w) => ctx.includes(w)).length >= 2);
      findings.push(hit ? { said: f.text, sentence: sen, state: "match", rule: hit.rule, answer: hit.answer } : { said: f.text, sentence: sen, state: "unknown" });
    }
  }
  return findings;
}

// ── Voice memos: Cabinet keeps each as Voice Memos/<date-slug>/ with <date-slug>.m4a and index.md (title, transcript).
// The length is read from the audio file itself (an MP4's mvhd box), never guessed.
export function seconds(file) {
  try {
    const b = fs.readFileSync(file), i = b.indexOf("mvhd"); if (i < 0) return null;
    const v1 = b[i + 4] === 1, scale = b.readUInt32BE(i + (v1 ? 24 : 16)), dur = v1 ? Number(b.readBigUInt64BE(i + 28)) : b.readUInt32BE(i + 20);
    return scale ? Math.round((dur / scale) * 10) / 10 : null;
  } catch { return null; }
}
export function memos(dir = "Voice Memos") {
  const out = [], own = !isExample(current());
  let list = []; try { list = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { return out; }
  for (const e of list) {
    if (!e.isDirectory() || e.name.startsWith(".")) continue;
    const rel = dir + "/" + e.name, text = sourceText(rel + "/index.md"); if (text == null || (own && demoFile(rel, text))) continue;
    const audio = fs.readdirSync(path.join(root, rel)).find((f) => AUDIO.test(f) && !f.startsWith("."));
    const rec = /^recorded:\s*(\d{4}-\d\d-\d\d)/m.exec(text) || /^(\d{4}-\d\d-\d\d)/.exec(e.name);
    out.push({ path: rel + "/index.md", title: titleOf(rel + "/index.md"), recorded: rec ? rec[1] : null, audio: audio ? rel + "/" + audio : null, seconds: audio ? seconds(path.join(root, rel, audio)) : null });
  }
  return out.sort((a, b) => String(b.recorded).localeCompare(String(a.recorded)));
}
// An audio file a memo holds, inside this cabinet, or null.
export function audioFile(given) {
  const rel = norm(given);
  if (!rel || rel.startsWith("..") || rel.split("/").some((p) => p.startsWith(".")) || rel.startsWith(appName + "/") || !AUDIO.test(rel)) return null;
  try { const f = path.join(root, rel), st = fs.statSync(f); return st.isFile() ? { file: f, size: st.size } : null; } catch { return null; }
}

// The line of a document that says what a person wrote as an answer, or null. It holds every figure they wrote.
export function lineFor(rel, text) {
  const t = sourceText(rel); if (t == null) return null; const w = tokens(text), F = sentences(text).flatMap(figures); let best = null;
  const body = /\.eml$/i.test(rel) ? t.slice(Math.max(0, t.search(/\r?\n\r?\n/))) : t.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "").replace(/^Source: [^\n]*\n/, "");
  for (const raw of body.split(/\r?\n/).flatMap((x) => /\.csv$/i.test(rel) ? [x] : sentences(x))) {
    const q = lineQuote(raw); if (!q || /^>/.test(raw.trim())) continue; const b = tokens(q.quote), n = w.filter((x) => b.includes(x)).length, G = sentences(q.quote).flatMap(figures);
    if (n < Math.min(2, w.length) || !n || F.some((x) => !G.some((y) => y.kind === x.kind && y.value === x.value))) continue;
    if (!best || n > best.n) best = { n, quote: q.quote };
  }
  const r = best && source({ path: rel, quote: best.quote }); return r && typeof r !== "string" ? r : null;
}

// ── The team's edits: every add, change, settle, rule update and undo, kept with what it replaced. ─────
// An edit keeps the answers, notes, gaps and rule changes it touched, as they were before and after. Undo puts
// the before back, and is an edit too, so nothing is ever lost. Undo is refused once someone changed the same
// thing again, so it never overwrites a newer edit. What the helper works out itself is left out of the compare.
const TRACKED = ["answers", "notes", "gaps", "changes", "flags", "sites", "private", "held", "rights"];
const WORKED_OUT = { private: ["loose"], held: ["why", "path", "loose", "added"], answers: ["stale", "outdated", "newer", "checked", "flagged"], notes: ["checked", "flagged"], gaps: ["suggest", "looked"], changes: ["answers"] };
const stable = (v) => Array.isArray(v) ? "[" + v.map(stable).join(",") + "]" : v && typeof v === "object" ? "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}" : JSON.stringify(v);
function core(key, x) { if (!x) return "null"; const y = Object.assign({}, x); for (const k of WORKED_OUT[key.split("/")[0]] || []) delete y[k]; return stable(y); }
function items(l) { const m = {}; for (const k of TRACKED) for (const x of l[k]) m[k + "/" + x.id] = x; return m; }
const copy = (v) => JSON.parse(JSON.stringify(v));
// was: the index before the press; l: after it, built. Adds the edit to l and returns it, or null if nothing changed.
export function logEdit(was, l, row) {
  const a = items(was), b = items(l), before = {}, after = {};
  for (const key of new Set(Object.keys(a).concat(Object.keys(b)))) if (core(key, a[key]) !== core(key, b[key])) { before[key] = a[key] ? copy(a[key]) : null; after[key] = b[key] ? copy(b[key]) : null; }
  if (!Object.keys(before).length) return null;
  const e = { id: "e-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), at: now(), by: row.by, kind: row.kind, q: line(row.q, 300) };
  if (row.text) e.text = line(row.text, 600);
  for (const k of ["of", "ofBy", "ofKind"]) if (row[k]) e[k] = row[k];
  e.before = before; e.after = after;
  l.edits.push(e); l.edits = l.edits.slice(-MAX.edits);
  undoable(l);
  return e;
}
// Puts back what an edit replaced. Returns a string saying why not, or null.
export function undoEdit(l, e) {
  if (e.undone) return "This was undone already.";
  const cur = items(l);
  for (const key of Object.keys(e.after)) if (core(key, cur[key]) !== core(key, e.after[key])) return "Someone changed this again since. Undo the newer change first.";
  for (const [key, val] of Object.entries(e.before)) {
    const [list, id] = [key.slice(0, key.indexOf("/")), key.slice(key.indexOf("/") + 1)], i = l[list].findIndex((x) => x.id === id);
    if (val == null) { if (i >= 0) l[list].splice(i, 1); } else if (i >= 0) l[list][i] = copy(val); else l[list].push(copy(val));
  }
  return null;
}
// Which edits Undo can still put back: not undone, and nothing changed the same things since. Worked out on every write.
export function undoable(l) {
  const cur = items(l);
  for (const e of l.edits) { if (!e.undone && Object.keys(e.after || {}).every((k) => core(k, cur[k]) === core(k, e.after[k]))) e.canUndo = true; else delete e.canUndo; }
}
// The live edit that last touched an item, for "Undo" pressed on the item itself.
export const lastEdit = (l, key, kinds) => l.edits.slice().reverse().find((e) => e.canUndo && key in e.after && (!kinds || kinds.includes(e.kind))) || null;

// ── commit: writes the index and the team's answers as a page. ────────────────────────────────────
// The whole index goes to brain/.data/full.json (no page can read a hidden folder), and the staff copy to latest.json.
// Something people did while the example was open: the whole index is set aside first, so it can be put back by hand.
function setAside(l) {
  const ex = readJson(path.join(appDir, "data", "EXAMPLE-latest.json")) || {}, own = ["edits", "asks", "checks", "flags", "notes", "answers", "staff", "gaps", "changes", "sheets", "sites"].some((k) => { const known = new Map((ex[k] || []).map((x) => [x.id, x])), words = (x) => JSON.stringify([x.q, x.a, x.text, x.draft, x.name, x.role, x.sections, (x.sources || []).map((s) => s.quote)]); return (l[k] || []).some((x) => !known.has(x.id) || words(x) !== words(known.get(x.id))); });
  if (!own) return "";
  const to = `${appName}/.data/example-${Date.now().toString(36)}.json`; stage(path.join(root, to), l)(); return to;
}
export function commit(l, kept) {
  // A company's own index takes the place of the example, whichever way it began.
  if (!kept && !isExample(l)) { const old = current(); if (isExample(old)) setAside(old); }
  // Both are written out before either takes its place, so a full disk or a bad file changes nothing.
  shelve(l); const staff = viewFor(l), places = [stage(fullFile, l), stage(latestFile, staff)]; for (const place of places) place();
  const day = (s) => String(s || "").slice(0, 10);
  const md = ["---", "title: Team answers", "---", "# Team answers", "", "Short answers the team wrote on the Brain page. The Brain uses them before anything else. Change or undo them on the page, under Recent changes.", ""]
    .concat(staff.notes.length ? staff.notes.map((n) => `- **${n.q}** ${n.text} (${n.changed ? "changed by " + n.changed.by + ", " + day(n.changed.at) : (n.by || "the team") + ", " + day(n.at)})`) : ["No team answers yet."]).join("\n") + "\n";
  if (staff.notes.length || fs.existsSync(notesFile)) fs.writeFileSync(notesFile, md);
  return [appName + "/data/latest.json"].concat(fs.existsSync(notesFile) ? ["notes.md"] : []);
}
export const counts = (l) => ({ flags: l.flags.filter((f) => f.status === "open").length,  answers: l.answers.length, notes: l.notes.length, waiting: l.staff.filter((s) => s.status === "waiting").length, open: l.gaps.filter((g) => g.status === "open").length, sources: l.sources.length, changes: l.changes.filter((c) => c.status === "open").length, sheets: l.sheets.length });

// ── questions: every message of the last days that asks something, read out of the chat and mail files. ──────────
// The morning read starts from this list, so no question is missed and none is saved twice. A chat line is
// "**2026-11-27 10:03 · Name:** words"; a mail is a .eml file. A message counts when it holds a question mark.
// Which of the messages one person wrote in a minute a question is about: the one it shares most words with.
const closest = (rows, q) => rows.map((r) => [r, score(q, { q: r.q })]).sort((x, y) => y[1] - x[1])[0][0];
function sameMessage(l, x, y) {
  const rows = questionMessages(l, 60).filter((r) => same(r.who, line(y.who, 60)) && minuteOf(r.asked) === minuteOf(y.asked));
  return rows.length < 2 || closest(rows, x.q) === closest(rows, String(y.q || ""));
}
const minuteOf = (t) => { const d = new Date(t); return isNaN(d) ? "" : d.toISOString().slice(0, 16); };
export function questionMessages(l, days = 7, today = new Date()) {
  const ok0 = demoOk; demoOk = isExample(l); let files; try { files = textFiles(); } finally { demoOk = ok0; }
  const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - days), out = [];
  for (const rel of files) {
    const text = sourceText(rel); if (text == null || (!isExample(l) && demoFile(rel, text))) continue;
    if (/\.eml$/i.test(rel)) {
      const w = said(rel, ""), d = w && w.at ? new Date(w.at) : null; if (!w || !d || d < from || d > today) continue;
      const body = text.slice(text.search(/\r?\n\r?\n/) + 1).split(/\r?\n/).map((x) => x.trim()).filter((x) => x && !x.startsWith(">"));
      const q = body.filter((x) => x.includes("?")).map((x) => words40(x))[0]; if (!q) continue;
      // One mail per file: a mail already logged from this file is saved, even when its sender is a forwarding or shared address.
      out.push({ path: rel, who: w.who, where: "email", asked: d.toISOString(), q, replies: [] });
      continue;
    }
    const rows = []; for (const raw of text.split(/\r?\n/)) { const m = /^\*\*(\d{4}-\d\d-\d\d) (\d\d:\d\d) · (.+?):\*\*\s*(.*)$/.exec(raw); if (m) rows.push({ at: m[1] + "T" + m[2] + ":00", who: m[3].trim(), text: m[4].trim() }); }
    rows.forEach((r, i) => {
      const d = new Date(r.at); if (isNaN(d) || d < from || d > today || !r.text.includes("?")) return;
      // What others wrote next, the same day: a colleague's answer shows here.
      const replies = rows.slice(i + 1, i + 4).filter((x) => x.at.slice(0, 10) === r.at.slice(0, 10) && !same(x.who, r.who)).map((x) => ({ who: x.who, text: words40(x.text) }));
      out.push({ path: rel, who: r.who, where: whereOf(rel), asked: r.at, q: words40(r.text), replies });
    });
  }
  for (const r of out) {
    const at = (x) => same(x.who, r.who) && minuteOf(x.asked) === minuteOf(r.asked), twins = out.filter(at);
    r.seen = l.asked.some((a) => (r.where === "email" && a.path === r.path) || (at(a) && (twins.length < 2 || overlaps({ path: a.path, quote: a.q }, { path: r.path, quote: r.q })))) || l.staff.some((x) => at(x) && (twins.length < 2 || closest(twins, x.q) === r));
  }
  return out.sort((x, y) => String(new Date(x.asked).toISOString()).localeCompare(new Date(y.asked).toISOString()));
}

// ── unread: the text files in this cabinet that arrived or changed since the last read, or that sit outside every
// listed source. The weekly read starts from this list, so a dropped file, a new memo or a changed copy is not missed.
// Where to open a file: the same path, or the vault's when it is kept there.
const where = (rel) => path.relative(root, at(rel)).split(path.sep).join("/");
export function unread(l) {
  demoOk = isExample(l); let files; try { files = textFiles(); } finally { demoOk = true; }
  const at = Date.parse(l.readAt || ""), out = [];
  for (const rel of files) {
    if (!isExample(l) && demoFile(rel, sourceText(rel))) continue;
    const listed = l.sources.some((x) => x.path && within(rel, x.path));
    const st = stat(rel); if (!st) continue; const m = st.mtimeMs;
    // The readable copy of a PDF or Word file dropped on the page is listed once its own folder is.
    if (isNaN(at) || !listed) out.push({ path: rel, why: "never read" }); else if (m > at) out.push({ path: rel, why: "changed since the last read" });
  }
  // A PDF or a Word file dropped into files/ is no text: it needs its readable copy first.
  for (const f of uncopied()) out.push({ path: f, why: `no readable copy yet: node ${appName}/brain.mjs keep files "${where(f)}"` });
  return out;
}

// ── keep: a copy of a file from a connected account, under read/<service>/. ──────────────────────────
// The helper makes the copy, so the words a quote is checked against are the file's own, never retyped. Text files are
// copied as they are. A Word file's text is read out of the file. A PDF's text is read out when it is plain enough;
// when it is not, Brain reads the PDF itself and hands the text in with --text, and the copy says so on its second line.
import zlib from "node:zlib";
import crypto from "node:crypto";
const TEXTY = /\.(md|markdown|txt|text|csv|tsv|eml|json|html?|rtf|log|ics|vcf|yaml|yml)$/i;
const unxml = (t) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&");
// One file out of a zip (a .docx is one), by name. Null when it is not there or cannot be opened.
function unzipOne(buf, name) {
  try {
    const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])); if (end < 0) return null;
    let p = buf.readUInt32LE(end + 16); const n = buf.readUInt16LE(end + 10);
    for (let i = 0; i < n; i++) {
      if (buf.readUInt32LE(p) !== 0x02014b50) return null;
      const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), at = buf.readUInt32LE(p + 42);
      if (buf.slice(p + 46, p + 46 + nl).toString("utf8") === name) {
        const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28), raw = buf.slice(start, start + size);
        return method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw) : null;
      }
      p += 46 + nl + el + cl;
    }
  } catch { }
  return null;
}
function docxText(buf) {
  const xml = unzipOne(buf, "word/document.xml"); if (!xml) return null;
  const paras = xml.toString("utf8").split(/<\/w:p>/).map((p) => unxml(p.replace(/<w:tab\/>/g, "\t").replace(/<w:(br|cr)[^>]*\/>/g, "\n").replace(/<w:t[^>]*>([^<]*)<\/w:t>|<[^>]+>/g, (m, t) => t || "")).replace(/[ \t]+$/gm, ""));
  const text = paras.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return text || null;
}
// A PDF's text when its pages hold plain strings (most office exports of short documents do not: then null).
function pdfText(buf) {
  const s = buf.toString("latin1"), lines = []; let i = 0;
  const unesc = (t) => t.replace(/\\([nrtbf()\\]|[0-7]{1,3}|\r?\n)/g, (m, c) => c === "n" ? "\n" : c === "r" || c === "b" || c === "f" ? "" : c === "t" ? " " : /^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8)) : /^\r?\n$/.test(c) ? "" : c);
  while ((i = s.indexOf("stream", i)) >= 0) {
    const dict = s.slice(Math.max(0, s.lastIndexOf("<<", i)), i), start = i + (s[i + 6] === "\r" ? 8 : 7), end = s.indexOf("endstream", start); if (end < 0) break;
    i = end + 9;
    if (/\/Subtype\s*\/Image|\/FontFile|\/Length1/.test(dict)) continue;
    let body = buf.slice(start, end);
    if (/\/FlateDecode/.test(dict)) { try { body = zlib.inflateSync(body); } catch { try { body = zlib.inflateSync(body, { finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch { continue; } } } else if (/\/Filter/.test(dict)) continue;
    const c = body.toString("latin1"); if (!/\bBT\b/.test(c)) continue;
    let cur = "";
    const re = /\((?:\\[\s\S]|[^\\()])*\)\s*(?:Tj|'|")|\[((?:\((?:\\[\s\S]|[^\\()])*\)|[^\]()])*)\]\s*TJ|\bT\*|-?[\d.]+\s+-?[\d.]+\s+T[dD]\b|\bET\b|<[0-9a-fA-F\s]+>\s*Tj/g; let m;
    while ((m = re.exec(c))) {
      const t = m[0];
      if (/^</.test(t)) return null; // strings in a font's own code: not readable here
      if (/^\[/.test(t)) { if (/<[0-9a-fA-F]{4,}>/.test(m[1])) return null; cur += [...m[1].matchAll(/\(((?:\\[\s\S]|[^\\()])*)\)|(-?\d+(?:\.\d+)?)/g)].map((x) => x[1] != null ? unesc(x[1]) : Number(x[2]) < -200 ? " " : "").join(""); }
      else if (/^\(/.test(t)) { cur += unesc(t.slice(1, t.lastIndexOf(")"))); if (/['"]$/.test(t)) { lines.push(cur); cur = ""; } }
      else { if (cur.trim() || /^T\*$/.test(t)) lines.push(cur); cur = ""; }
    }
    if (cur.trim()) lines.push(cur);
  }
  const text = lines.map((l) => l.replace(/\s+$/, "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  const letters = (text.match(/[A-Za-z]/g) || []).length;
  // Too little, or not words: a scanned page, or letters in a code only the PDF's own font knows.
  if (count(text) < 5 || letters < text.replace(/\s/g, "").length * 0.6 || /[\x00-\x08\x0e-\x1f\x7f-\x9f]/.test(text)) return null;
  return text;
}
const SERVICE_NAMES = { files: "Your files", "google-drive": "Google Drive", gmail: "Gmail", notion: "Notion", slack: "Slack", dropbox: "Dropbox", onedrive: "OneDrive", sharepoint: "SharePoint", "microsoft-365": "Microsoft 365", outlook: "Outlook" };
// The copy keep replaced last, for compare. A hidden folder: no page can open it.
const beforeDir = path.join(appDir, ".data", "before");
export function keep(args, out, fail) {
  const di = args.indexOf("--date"), dated = di >= 0 ? String(args[di + 1]) : ""; if (di >= 0) args = args.slice(0, di).concat(args.slice(di + 2));
  if (dated && !/^20\d\d-\d\d-\d\d$/.test(dated)) fail("--date is the day the file was last changed, as YYYY-MM-DD, copied from the account");
  const ti = args.indexOf("--text"), typed = ti >= 0 ? args[ti + 1] : null; if (ti >= 0) args = args.slice(0, ti).concat(args.slice(ti + 2));
  // --id goes before the file it names: what the account calls that document, the same on every read.
  const service = String(args[0] || ""), files = [], ids = new Map(); let id = "";
  for (let i = 1; i < args.length; i++) if (args[i] === "--id") { id = line(args[++i] || "", 300); if (!id) fail("--id is the document's own id or link in the account"); } else { files.push(args[i]); if (id) ids.set(args[i], "id:" + id); id = ""; }
  if (id) fail("--id goes before the file it names");
  if (!/^[a-z0-9][a-z0-9-]{1,30}$/.test(service) || !files.length) fail('say the account and the file: node brain/brain.mjs keep google-drive "<path to the file>"');
  if (typed && files.length !== 1) fail("--text goes with one file");
  const base0 = "read/" + service;
  const body = (t) => t.replace(/^Source: [^\n]*\n(?:Typed out by Brain[^\n]*\n)?(?:Changed: [^\n]*\n)?\n/, ""), sum = (t) => crypto.createHash("sha1").update(t.replace(/\r\n/g, "\n").trim()).digest("hex");
  const have = () => ls(base0).filter((e) => e.isFile() && !e.name.startsWith(".")).map(({ name: f }) => { let t = ""; try { t = fs.readFileSync(at(base0 + "/" + f), "utf8"); } catch { } return { f, sum: sum(body(t)) }; });
  let bad = 0;
  // Which document each copy was made from: its id in the account, or the path of a file that has a place of its own.
  // Two documents with one name each keep a copy, and one read again replaces its own. A download has no place of its
  // own, so it needs its id: its folder and name do not say which document it is.
  const keptFile = path.join(appDir, ".data", "kept.json"), from = readJson(keptFile) || {}, there = (rel) => fs.existsSync(at(rel));
  const homes = [root, (() => { try { return fs.realpathSync(root); } catch { return root; } })()];
  const temp = (p) => { const h = homes.find((x) => p.startsWith(x + path.sep)); return /\/(tmp|T|\.work|tool-results)\//.test(h ? p.slice(h.length) : p); };
  const nameFor = (abs, name) => {
    const own = Object.keys(from).find((k) => k.startsWith(base0 + "/") && from[k] === abs && there(k)); if (own) return own.slice(base0.length + 1);
    const other = (rel) => there(rel) && from[rel] && from[rel] !== abs;
    const dot = name.search(/(\.[a-z0-9]{1,5}){1,2}$/i), a = dot > 0 ? name.slice(0, dot) : name, z = dot > 0 ? name.slice(dot) : ""; let as = name, n = 2; if (other(base0 + "/" + as)) do as = `${a} ${n++}${z}`; while (there(base0 + "/" + as));
    return as;
  };
  const note1 = (rel, abs) => { if (from[rel] !== abs) { from[rel] = abs; fs.mkdirSync(path.dirname(keptFile), { recursive: true }); fs.writeFileSync(keptFile, JSON.stringify(from) + "\n"); } };
  // A copy ("Copy of ...", "... (1)", "... copy") comes after the file it copies, so the original's name is the one kept.
  const id0 = (k) => k.slice(3), isCopy = (f) => /^copy of |\bcopy\b|\(\d+\)/i.test(path.basename(f));
  files.sort((x, y) => isCopy(x) - isCopy(y));
  for (const given of files) {
    const abs = path.resolve(given), base = path.basename(abs); let st;
    try { st = fs.statSync(abs); } catch { out(`MISSING ${given} is not there`); bad++; continue; }
    if (!st.isFile()) { out(`SKIPPED ${base} is a folder: name its files`); continue; }
    if (st.size > 20 * 1024 * 1024) { out(`TOO_BIG ${base} is over 20 MB. Leave it out and say so`); bad++; continue; }
    const key = ids.get(given) || abs;
    if (key === abs && temp(abs)) { out(`NEEDS_ID ${base} is a download. Run it again with the document's own id or link from the account, the same one on every read: node ${appName}/brain.mjs keep ${service} --id "<id>" "${given}"`); bad++; continue; }
    if (/\[DEMO\]/.test(base) && !isExample(current())) { out(`SKIPPED ${base} belongs to the made-up example company`); continue; }
    const buf = fs.readFileSync(abs); let text = null, how = "";
    if (typed) { try { text = fs.readFileSync(path.resolve(typed), "utf8"); } catch { fail(`${typed} is not there`); } how = `Typed out by Brain from ${base}, which could not be copied word for word. Check the file itself before relying on a figure.`; }
    else if (/\.docx$/i.test(base)) text = docxText(buf);
    else if (/\.pdf$/i.test(base) || buf.slice(0, 5).toString("latin1") === "%PDF-") text = pdfText(buf);
    else if (TEXTY.test(base) || !/\.[a-z0-9]{1,5}$/i.test(base)) text = decode(buf);
    if (text == null || !text.trim()) { out(`READ_IT_YOURSELF ${base} cannot be copied word for word here. Open it with your Read tool, write its text exactly as it reads to a file under ${appName}/data/.work/, then run: node ${appName}/brain.mjs keep ${service} ${ids.has(given) ? `--id "${id0(key)}" ` : ""}"${given}" --text <that file>`); bad++; continue; }
    if (Buffer.byteLength(text) > 2 * 1024 * 1024) { out(`TOO_BIG ${base} holds over 2 MB of text. Leave it out and say so`); bad++; continue; }
    const name = nameFor(key, /\.(md|txt|eml|csv)$/i.test(base) ? base : base + ".md"), rel = base0 + "/" + name, s1 = sum(text);
    const twin = have().find((x) => x.sum === s1 && x.f !== name);
    // Files added on the page are each on the list by their own name, so each keeps its copy.
    if (twin && service !== "files") { out(`SAME_AS read/${service}/${twin.f} ${base} holds the same text: kept once, quote that one`); continue; }
    const was = have().find((x) => x.f === name);
    if (was && was.sum === s1) { note1(rel, key); out(`UNCHANGED ${rel}`); continue; }
    // A new copy starts in the vault: nobody has said yet who may see it. The staff chats' own words are staff's.
    if (was) { const b = path.join(beforeDir, rel); fs.mkdirSync(path.dirname(b), { recursive: true }); fs.copyFileSync(at(rel), b); }
    const to = was || isExample(current()) || /^(slack|whatsapp)$/.test(service) ? at(rel) : path.join(vault, rel); fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, `Source: ${SERVICE_NAMES[service] || service}, ${base}\n${how ? how + "\n" : ""}${dated ? "Changed: " + dated + "\n" : ""}\n${text.replace(/\r\n/g, "\n").replace(/\s+$/, "")}\n`);
    note1(rel, key);
    out(`${was ? "UPDATED" : "KEPT"} ${rel} (${count(text)} words)${where(rel) !== rel ? `. Open it at ${where(rel)}, and quote it as ${rel}` : ""}${was ? ". Run node " + appName + "/brain.mjs check: answers that quoted the old words are stale. Run node " + appName + `/brain.mjs compare "${rel}": the lines that changed` : ""}`);
  }
  if (bad) process.exitCode = 2;
}

// ── The agent's commands. ───────────────────────────────────────────────────────────────
export function cli(argv) {
  const [cmd, ...rest] = argv, out = (s) => console.log(s);
  const fail = (m) => { console.error("brain: " + m); process.exit(1); };
  let l; if (cmd === "put" || cmd === "own" || cmd === "keep") { process.on("exit", unlock); try { lock(30000); } catch (e) { if (e && e.code === "busy") fail(e.message); if (!e || e.code !== "unreadable-index") throw e; } }
  try { l = current(); } catch (e) { if (e && e.code === "unreadable-index") fail(e.message + ". Tell the owner in plain words and stop: do not write a new index"); throw e; }
  l = startDue(l) || l;
  if (!cmd) {
    const c = counts(l), d = new Date();
    out(`TODAY ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} (${d.toLocaleDateString("en-US", { weekday: "long" })})`);
    out(`COMPANY ${l.company || "(not known yet)"}`);
    if (isExample(l)) out("EXAMPLE yes (this index is the made-up example company. Before saving anything from the company's own files, chats or mail, run node brain/brain.mjs own)");
    out(`LAST_READ ${l.readAt || "never"}`);
    if (l.asked.length) out("TOPICS " + [...new Set(l.asked.map((a) => a.topic))].join(", "));
    out(`${c.answers} saved answers, ${c.notes} owner's notes, ${c.waiting} staff questions waiting, ${c.open} open in Couldn't answer, ${c.sources} sources.`);
    const asked = l.staff.filter((s) => s.status === "asked"); for (const x of asked) out(`APPROVED_TO_SEND ${x.id} to ${x.who} by ${x.where}${x.channel ? " (" + x.channel + ")" : ""}, who asked "${x.q}". The draft: ${x.draft}`);
    for (const f of l.fixes) for (const p of f.people) if (p.status === "asked") out(`CORRECTIONS_TO_SEND ${f.id} to ${p.who} by ${p.where}${p.channel ? " (" + p.channel + ")" : ""}, who asked "${p.q}" on ${String(p.asked).slice(0, 10)}. The message: ${f.draft}`);
    if (c.changes) out(`OPEN_CHANGES ${c.changes} (node brain/brain.mjs changes)`);
    const redo = l.answers.filter((a) => a.redo); if (redo.length) out("REDO " + redo.map((a) => a.id).join(" ") + " (the owner moved these onto a newer rule and they could not be reworded: answer each again from the new quote and put it with the same id. node brain/brain.mjs changes shows the quote)");
    const un = unread(l); if (un.length) { out(`UNREAD ${un.length} file${un.length === 1 ? "" : "s"} in this cabinet arrived or changed since the last read. Read each one, then list its folder in sources:`); for (const u of un.slice(0, 25)) out(`  ${u.path} (${u.why})${where(u.path) !== u.path && !/keep files/.test(u.why) ? `. Open it at ${where(u.path)}, and quote it as ${u.path}` : ""}`); if (un.length > 25) out(`  and ${un.length - 25} more`); }
    const waitOn = l.gaps.filter((g) => g.colleague && g.colleague.status === "asked"); if (waitOn.length) out("WAITING_ON_COLLEAGUE " + waitOn.map((g) => `${g.id} (${g.colleague.who}, ${g.colleague.where})`).join(" "));
    if (l.roles.length) out("ROLES " + l.roles.map((r) => r.name).join(", "));
    out(`OWNER ${ownerName(l)}`);
    const secret = l.held.filter((x) => x.why).map((x) => x.path).concat(l.private.map((x) => x.path)); if (secret.length) out(`PRIVATE_FILES ${secret.join(" | ")} (answer nothing from these for staff)`);
    const R = managersOnly(l, "staff"); if (R.size) out(`MANAGERS_ONLY ${[...R].join(" ")} (never quote these to staff: run find --staff for a staff question)`);
    if (c.flags) out(`FLAGS_OPEN ${l.flags.filter((f) => f.status === "open").map((f) => f.target).join(" ")} (say so whenever you use one of these)`);
    if (l.sites.length) out("SITES " + l.sites.map((x) => x.name).join(", "));
    if (l.sheets.length) out("SHEETS " + l.sheets.map((s) => `${s.id} (${s.role})`).join(", "));
    return;
  }
  if (cmd === "help") return out("node brain/brain.mjs | find [--staff] <words> | site <name> | check | changes | who <gap id> | put @file.json | show <list> [id] | compare <old> [<new>] | own | keep <service> [--id <id>] <file>... | questions [days]   (see the top of brain/server/lib.mjs)");
  if (cmd === "own") {
    if (!isExample(l)) return out("NOT_EXAMPLE The index is already the company's own. Nothing was cleared.");
    const aside = setAside(l), r = build({}, empty()); commit(r.l, true);
    if (aside) out(`SET_ASIDE What people changed while the example was open is kept in ${aside}. Tell the owner.`);
    return out("CLEARED The made-up example company is out of the index: its answers, team answers, questions, customers and owner. LAST_READ never. Its [DEMO] files stay in the cabinet and are refused as sources from now on.");
  }
  if (cmd === "keep") return keep(rest, out, fail);
  if (cmd === "questions") {
    const days = Math.min(60, Math.max(1, parseInt(rest[0], 10) || 7)), rows = questionMessages(l, days), fresh = rows.filter((r) => !r.seen);
    if (!rows.length) return out(`NONE No message of the last ${days} days in the chat and mail files of this cabinet asks anything.`);
    for (const r of fresh) { out(`NEW ${r.where} | ${r.who} | asked ${r.asked} | "${r.q}" [${r.path}]`); for (const x of r.replies) out(`    then ${x.who}: "${x.text}"`); }
    out(`${fresh.length} new, ${rows.length - fresh.length} already saved, from the last ${days} days.`);
    if (fresh.length) out('Every NEW line is logged in asked with that path, who and asked time, unless it is small talk or about one person\'s own pay, money, health or performance (those are left out of everything). One a colleague answered underneath gets answer: { who, quote }. One nobody answered also gets a staff draft, or a gap when no source answers it.');
    return;
  }
  const flagLine = (id) => { const f = openFlag(l, id); return f ? ` FLAGGED by ${f.by}: "${f.text}" (say it is being checked)` : ""; };
  if (cmd === "site") {
    const q = rest.join(" ").trim().toLowerCase(); if (!q) fail("say which customer or site: node brain/brain.mjs site <name>");
    const st = l.sites.find((x) => [x.name].concat(x.aliases).some((n) => n.toLowerCase() === q)) || l.sites.find((x) => [x.name].concat(x.aliases).some((n) => n.toLowerCase().includes(q)));
    if (!st) return out(`NO_SITE No customer or site is called "${rest.join(" ")}". Known: ${l.sites.map((x) => x.name).join(", ") || "none yet"}`);
    const v = (l.siteViews || {})[st.id] || { access: [], rules: [], files: [], asked: [], flags: [] }, R = managersOnly(l, "staff");
    out(`SITE ${st.id} ${st.name} (${st.kind})${st.aliases.length ? " also " + st.aliases.join(", ") : ""}`);
    for (const x of v.access) out(`ACCESS "${x.quote}" [${x.path}]${privatePath(l, x.path, "staff") ? " MANAGERS_ONLY" : ""}`);
    for (const x of v.rules) out(x.answer ? `RULE ${x.answer} ${x.q} => ${x.a}${R.has(x.answer) ? " MANAGERS_ONLY" : ""}${flagLine(x.answer)}` : `RULE "${x.quote}" [${x.path}]${privatePath(l, x.path, "staff") ? " MANAGERS_ONLY" : ""}`);
    for (const x of v.files) out(`FILE ${x.path}${x.linked ? " (linked by the team)" : ""}`);
    for (const x of v.flags) out(`FLAG ${x.target} by ${x.by}: "${x.text}"`);
    return;
  }
  if (cmd === "changes") {
    const open = l.changes.filter((c) => c.status === "open"), redo = l.answers.filter((a) => a.redo);
    if (!open.length && !redo.length) return out("No open rule changes, and no answer is waiting to be redone.");
    for (const c of open) out(`CHANGE ${c.id} ${c.title} | old ${c.old.date} ${c.old.path} | new ${c.new.date} ${c.new.path} | answers ${c.answers.join(" ") || "none"}`);
    for (const a of redo) { const c = l.changes.find((x) => x.id === a.redo); out(`REDO ${a.id} ${a.q} => answer it again from "${c ? c.new.quote : "the newer rule"}" [${c ? c.new.path : ""}]`); }
    return;
  }
  if (cmd === "who") {
    const id = rest[0] || "", g = l.gaps.find((x) => x.id === id); if (!g) fail(`there is no gap "${id}". The ids are in brain/data/latest.json under gaps`);
    // The person the owner picked comes first; without one, the colleague who answered the most like it.
    const c = g.colleague && g.colleague.status === "asked" ? g.colleague : null, s = g.suggest;
    if (!c && !s) return out(`NOBODY No colleague answered a question on ${g.topic || "this topic"} in the chats or mail. Suggest no one.`);
    if (c) out(`ASK ${c.who} by ${c.where} (picked by ${c.by || "the owner"})`);
    else out(`ASK ${s.who} by ${s.where} (answered ${s.n} ${s.topic} question${s.n === 1 ? "" : "s"} since ${s.since})`);
    if (s && (!c || same(s.who, c.who))) for (const e of s.evidence) { const a = l.asked.find((x) => x.id === e); if (a) out(`  ${a.asked.slice(0, 10)} ${a.who} asked "${a.q}" and ${a.answer.who} answered "${a.answer.quote}" [${a.answer.path}]`); }
    if (g.colleague) out(`STATE ${g.colleague.status} since ${g.colleague.at}`);
    return;
  }
  if (cmd === "find") {
    const staff = rest.includes("--staff"), q = rest.filter((x) => x !== "--staff").join(" "); if (!q.trim()) fail("say what to find: node brain/brain.mjs find <words>");
    const rows = find(l, q), R = managersOnly(l, "staff"); if (!rows.length) return out("Nothing saved matches. Read the sources, then save the answer with put.");
    // For a staff member a managers-only answer is never printed: only who to ask, so it can never be quoted to them.
    for (const r of rows) out(R.has(r.item.id) ? (staff ? `MANAGERS_ONLY ${r.item.id} (${r.score.toFixed(2)}) Staff get only these words: ${forManagers(l)}` : `MANAGERS_ONLY_FOR_YOU ${r.item.id} (${r.score.toFixed(2)}) ${r.item.q} => ${r.item.text || r.item.a} (managers only: never give it to staff)`)
      : r.kind === "note" ? `NOTE ${r.item.id} (${r.score.toFixed(2)}) BY ${(r.item.changed && r.item.changed.by) || r.item.by} ${r.item.q} => ${r.item.text}${flagLine(r.item.id)}` : `ANSWER ${r.item.id} (${r.score.toFixed(2)})${r.item.stale ? " STALE" : ""}${r.item.outdated ? " OUT_OF_DATE " + r.item.outdated : ""}${r.item.by ? " BY " + r.item.by.who : ""}${r.item.note ? " CORRECTED BY " + r.item.note : ""} ${r.item.q} => ${r.item.a} [${r.item.sources.map((s) => s.path || "note " + s.note).join("; ")}]${flagLine(r.item.id)}`);
    return;
  }
  if (cmd === "show") {
    const k = rest[0]; if (!["staff", "asked", "asks", "gaps", "checks", "answers", "notes", "changes", "flags", "docs", "held"].includes(k)) fail("say which list: staff, asked, asks, gaps, checks, answers, notes, changes, flags, docs or held");
    return out(JSON.stringify(rest[1] ? l[k].filter((x) => x.id === rest[1]) : l[k], null, 1));
  }
  if (cmd === "compare") {
    // One file: the copy keep replaced last, against the copy there now.
    const linesOf = (t) => t.split(/\r?\n/).map((x) => x.trim()).filter(Boolean), rel0 = norm(rest[0]), old = rest.length === 1 ? (() => { try { return fs.readFileSync(path.join(beforeDir, rel0), "utf8"); } catch { return null; } })() : null;
    if (rest.length === 1 && old == null) fail(`there is no earlier copy of ${rest[0]}. Name two files: compare <old> <new>`);
    const text = (f) => { const t = sourceText(f); if (t == null) fail(`${f || "the second file"} is not a text file in this cabinet`); return t; };
    const head = (t) => t.replace(/^Source: [^\n]*\n(?:Typed out by Brain[^\n]*\n)?(?:Changed: [^\n]*\n)?\n/, ""), [o, n] = (old == null ? [text(rest[0]), text(rest[1])] : [old, text(rest[0])]).map((t) => linesOf(head(t)));
    // A row of a CSV file goes by the cell that names it; any other line by its words, so $1,200 is a figure and not two cells.
    const csv = /\.csv$/i.test(rel0), cells = (t) => [...t.matchAll(/(?:^|,)(?:\s*"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => m[1] ?? m[2]), cell = (t, n) => cells(t)[n] ?? "",
      // The first column that names its row: words, and hardly ever the same twice. A column of row numbers says nothing about the row.
      col = Math.max(0, !csv || !n.length ? 0 : cells(n[0]).findIndex((x, i) => { const v = n.slice(1).map((t) => plain(cell(t, i))); return v.length > 1 && v.filter((y) => /\p{L}/u.test(y)).length > v.length / 2 && new Set(v).size >= v.length * 0.9; })), key = (t) => csv && /,/.test(t) ? plain(cell(t, col)) : plain(t).replace(/[\d$\u20ac\u00a3%.,\s]+/g, " ").trim();
    // Lines that read the same go first, so of two rows with one name the one that changed is told.
    let d = 0; const left = o.slice(), rows = n.filter((x) => { const i = left.findIndex((y) => same(x, y)); if (i >= 0) left.splice(i, 1); return i < 0; });
    for (const x of rows) { const i = left.findIndex((y) => key(y) === key(x)); d++; if (i < 0) out(`ONLY_NEW "${x}"`); else out(`DIFFERS old "${left.splice(i, 1)[0]}" | new "${x}"`); }
    for (const y of left) { out(`ONLY_OLD "${y}"`); d++; }
    return out(d ? `${d} lines differ. Put one change for each DIFFERS line whose old and new words are both rules, then look again at every answer that quotes the old file.` : "Both say the same.");
  }
  if (cmd === "check" && rest[0]) {
    const f = path.resolve(rest[0].replace(/^@/, "")); let t;
    try { if (fs.statSync(f).size > 64 * 1024) fail("that text is over 64 KB. Check a shorter part"); t = fs.readFileSync(f, "utf8"); } catch (e) { if (e && e.code) fail(`${rest[0]} is not there`); throw e; }
    const found = ruleCheck(l, t);
    if (!found.length) return out("NOTHING No figure in that text matches a saved rule. Read it closely yourself: no source, no finding.");
    for (const x of found) out(!x.rule ? `UNKNOWN "${x.said}" in "${x.sentence}" | no saved answer has it: read the sources for it` : `${x.state.toUpperCase()} "${x.said}" in "${x.sentence}" | rule "${x.rule.quote}" [${x.rule.path || "team answer " + x.rule.note}]${x.to ? " | fix: " + x.to : ""}`);
    return;
  }
  if (cmd === "check") {
    const stale = l.answers.filter((a) => !stillThere(a.sources));
    if (!stale.length) return out("Every saved answer's quote is still in its file.");
    for (const a of stale) out(`STALE ${a.id} ${a.q} [${a.sources.map((s) => s.path).join("; ")}]`);
    return;
  }
  if (cmd === "put") {
    const arg = rest[0] || ""; if (!arg.startsWith("@")) fail("give the file: node brain/brain.mjs put @file.json");
    const given = readJson(path.resolve(arg.slice(1))); if (!given) fail(`${arg.slice(1)} is not there or is not JSON`);
    const { l: next, problems, kept, also } = build(given, l);
    if (problems.length) fail("nothing was written. Fix these and run it again:\n- " + problems.join("\n- "));
    commit(next);
    const c = counts(next);
    out(`Written. ${c.answers} saved answers, ${c.waiting} staff questions waiting, ${c.open} open in Couldn't answer, ${c.sources} sources.`);
    for (const k of kept) out("Kept: " + k);
    for (const k of also) out("Also: " + k);
    return;
  }
  fail(`there is no command "${cmd}". Try: node brain/brain.mjs help`);
}
