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
//   private  files and folders only managers see. A saved answer or team answer can be managers-only too (managers)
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
//   node brain/brain.mjs check <file>    a text checked against the saved rules: what clashes, matches or is out of date
//   node brain/brain.mjs changes         open rule changes, and answers waiting to be redone
//   node brain/brain.mjs who <gap id>    the colleague who probably knows, with what shows it
//   node brain/brain.mjs put @file.json  add or change answers, staff, gaps, sources, asked, changes, sheets and roles;
//                                        keeps hand changes
//   node brain/brain.mjs own             clears the made-up example company out of the index, before the company's own
//                                        material is saved. Does nothing to an index that is already the company's own
//   node brain/brain.mjs questions [days]  every message of the last days (seven) in the chat and mail files that asks
//                                        something: NEW ones, with what colleagues wrote next, and how many are saved
//   node brain/brain.mjs keep <service> <file>...   a copy of a file from a connected account under read/<service>/,
//                                        made by the helper so its words are the file's own: text as it is, a Word file's
//                                        text, a PDF's text when it can be read out. The same text under two names is kept once.
//                                        --date YYYY-MM-DD: the day the account says the file was last changed
import fs from "node:fs";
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
const MAX = { answers: 500, staff: 200, gaps: 200, notes: 500, sources: 40, asked: 2000, changes: 100, sheets: 30, roles: 30, edits: 300, asks: 2000, checks: 5, flags: 300, sites: 60, private: 100, rights: 300, fixes: 200 };
const LISTS = ["answers", "staff", "gaps", "notes", "sources", "asked", "changes", "sheets", "roles", "edits", "asks", "checks", "flags", "sites", "private", "rights", "fixes"];

// The made-up example company: its name starts with [DEMO]. Its files carry [DEMO] in their name or their title.
export const isExample = (l) => /^\[DEMO\]/.test(String((l && l.company) || ""));
const demoFile = (rel, text) => /\[DEMO\]/.test(rel) || /\[DEMO\]/.test(String(text || "").slice(0, 300));
// While a company's own index is being built, an example file is never a source. Everywhere else it may be.
let demoOk = true;

// The example company's documents ship as one file, so a new cabinet holds no made-up files among its own.
let demoDocs = null;
const demoText = (rel) => { if (!demoDocs) demoDocs = readJson(path.join(appDir, "data", "EXAMPLE-docs.json")) || {}; return Object.hasOwn(demoDocs, rel) ? demoDocs[rel] : null; };
const demoPaths = () => { demoText(""); return Object.keys(demoDocs); };
export function readJson(file) { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } }
const count = (s) => (String(s || "").trim().match(/\S+/g) || []).length;
// One line, a sane length, and no dash used as a sentence break.
export const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").replace(/\s[\u2013\u2014]\s|\s-\s/g, ", ").replace(/[\u2013\u2014]/g, ", ").trim().slice(0, max || 400);
const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
export const now = () => new Date().toISOString();
export function empty() { const l = { schema: 1, company: "", generatedAt: null, readAt: null }; for (const k of LISTS) l[k] = []; l.settings = {}; return l; }
// The saved index, or undefined when the file is not there. A file that is there and cannot be read (cut short,
// not JSON, a list that is not a list) throws: nothing may be written over it, or what it held would be lost.
function readIndex(file) {
  let raw; try { raw = fs.readFileSync(file, "utf8"); } catch (e) { if (e && e.code === "ENOENT") return undefined; throw unreadable(file); }
  let l; try { l = JSON.parse(raw); } catch { throw unreadable(file); }
  if (!l || typeof l !== "object" || Array.isArray(l) || LISTS.some((k) => l[k] !== undefined && !(Array.isArray(l[k]) && l[k].every((r) => r && typeof r === "object" && !Array.isArray(r))))) throw unreadable(file);
  return l;
}
function unreadable(file) { const e = new Error(`the saved answers (${path.relative(root, file)}) cannot be read, so nothing was changed. The file is kept as it is. Reload the page, and if it stays, put back an earlier copy of that file`); e.code = "unreadable-index"; return e; }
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

// ── Matching a typed question to a saved one. The page carries the same few lines. ───────────────────
const STOP = new Set("a an the is are was do does did i we you our us my me to of for in on at it and or be can what whats how when where who which much many need needs have has get if with that this there about from will should".split(" "));
export function tokens(s) {
  return [...new Set(String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").split(" ").filter((w) => w && !STOP.has(w)).map((w) => w.length > 3 ? w.replace(/(ing|es|ed|s|e)$/, "") : w))];
}
export function score(q, item) {
  const a = tokens(q); if (!a.length) return 0;
  let best = 0;
  for (const p of [item.q].concat(item.also || [])) {
    const b = tokens(p); if (!b.length) continue;
    const both = a.filter((w) => b.includes(w)).length;
    best = Math.max(best, (2 * both) / (a.length + b.length));
  }
  return best;
}
export const GOOD = 0.6;
export function find(l, q) {
  const rows = [];
  for (const n of l.notes) rows.push({ kind: "note", score: score(q, n), item: n });
  for (const a of l.answers) rows.push({ kind: "answer", score: score(q, a), item: a });
  return rows.filter((r) => r.score >= 0.34).sort((x, y) => y.score - x.score || (x.kind === "note" ? -1 : 1)).slice(0, 5);
}

// ── Sources: a file in this cabinet and the words quoted from it. ───────────────────────────────
const plain = (s) => String(s || "").toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[*_`>#|]/g, " ").replace(/\s+/g, " ").trim();
// A file's title as a person would name it: an email's subject, a page's first heading or its title line,
// a chat month as "<chat>, <Month YYYY>". The file name only when there is nothing better.
function titleOf(rel) {
  const parts = rel.split("/"), last = parts[parts.length - 1];
  const name = /^index\.md$/i.test(last) && parts.length > 1 ? parts[parts.length - 2] : last.replace(/\.[a-z0-9]+$/i, "");
  let text = ""; try { text = fs.readFileSync(path.join(root, rel), "utf8").slice(0, 4000); } catch { text = demoText(rel) || ""; }
  const pick = (re) => { const m = re.exec(text); return m ? m[1].replace(/^["']|["']$/g, "").trim() : ""; };
  const month = /^(\d{4})-(\d\d)$/.exec(name);
  const monthName = month ? new Date(+month[1], +month[2] - 1, 15).toLocaleDateString("en-US", { month: "long", year: "numeric" }) : "";
  let t = /\.eml$/i.test(last) ? pick(/^Subject:\s*(.+)$/im) : pick(/^title:\s*(.+)$/im) || pick(/^#\s+(.+)$/m);
  if (month && t && !t.includes(monthName.split(" ")[0])) t = t + ", " + monthName;
  if (!t) t = month && parts.length > 1 ? parts[parts.length - 2] + ", " + monthName : name;
  return t.slice(0, 90);
}
// The text of a file that may be a source: inside this cabinet, not hidden, not the Brain's own, text, under 2 MB.
export function sourceText(given) {
  const rel = path.posix.normalize(String(given || "").replace(/\\/g, "/")).replace(/^\/+/, "");
  if (!rel || rel.startsWith("..") || rel.split("/").some((p) => p.startsWith(".")) || rel.startsWith(appName + "/")) return null;
  try { const st = fs.statSync(path.join(root, rel)); if (!st.isFile() || st.size > 2 * 1024 * 1024) return null; const buf = fs.readFileSync(path.join(root, rel)); return buf.includes(0) ? null : buf.toString("utf8"); }
  catch { return demoText(rel); }
}
// Returns { path, quote, title } or a string saying what is wrong.
export function source(s) {
  if (!s || typeof s !== "object") return "a source needs a path and a quote";
  const rel = path.posix.normalize(String(s.path || "").replace(/\\/g, "/")).replace(/^\/+/, "");
  const quote = String(s.quote == null ? "" : s.quote).replace(/\s+/g, " ").trim();
  if (!rel || rel.startsWith("..") || rel.split("/").some((p) => p.startsWith("."))) return `"${s.path}" is not a file in this cabinet`;
  if (rel.startsWith(appName + "/")) return `"${rel}" is the Brain's own file, not a source`;
  if (!quote) return `the source ${rel} has no quote`;
  if (count(quote) > 40) return `the quote from ${rel} is over 40 words. Quote the one or two sentences that answer`;
  const text = sourceText(rel);
  if (text == null) return `${rel} is not a text file in this cabinet (keep what you read from an account under read/ first: node brain/brain.mjs keep)`;
  if (!demoOk && demoFile(rel, text)) return `${rel} belongs to the made-up example company, not to this one. Leave it out`;
  if (!plain(text).includes(plain(quote))) return `these words are not in ${rel}: "${quote.slice(0, 80)}". Copy the quote exactly`;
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
  for (const l of text.split(/\r?\n/)) { const m = /^\*\*(\d{4}-\d\d-\d\d) (\d\d:\d\d) · (.+?):\*\*/.exec(l); if (m && plain(l).includes(plain(quote))) return { who: m[3].trim(), at: iso(new Date(m[1] + "T" + m[2])) }; }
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
const head = (rel) => { if (AUDIO.test(rel)) return ""; try { const fd = fs.openSync(path.join(root, rel), "r"), b = Buffer.alloc(300), n = fs.readSync(fd, b, 0, 300, 0); fs.closeSync(fd); return b.slice(0, n).toString("utf8"); } catch { return ""; } };
const notOurs = (rel) => !demoOk && demoFile(rel, head(rel));
function counted(rel, unit) {
  const dir = path.join(root, rel); let n = 0; const memo = /memo/i.test(unit);
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { if (e.name.startsWith(".")) continue; const f = path.join(d, e.name); if (e.isDirectory()) { if (!(!demoOk && /\[DEMO\]/.test(e.name))) walk(f); } else if (AUDIO.test(e.name) || notOurs(path.relative(root, f).split(path.sep).join("/"))) continue; else if (unit === "messages") n += (fs.readFileSync(f, "utf8").match(/^\*\*[^\n]*?:\*\*/gm) || []).length; else if (memo) n += e.name === "index.md" ? 1 : 0; else n += 1; } };
  try { if (fs.statSync(dir).isDirectory()) walk(dir); else return 1; } catch { return null; }
  return n;
}

// ── The numbers the page shows. Worked out here on every write, never given. ────────────────────────
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function filesUnder(rel) {
  const out = [], walk = (r) => { let st; try { st = fs.statSync(path.join(root, r)); } catch { return; } if (!st.isDirectory()) return void (notOurs(r) || out.push(r)); for (const e of fs.readdirSync(path.join(root, r))) if (!e.startsWith(".") && !(!demoOk && /\[DEMO\]/.test(e))) walk(r + "/" + e); };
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
    const text = sourceText(rel); if (text == null || notOurs(rel)) continue;
    const d = { path: rel, title: titleOf(rel), kind: docKind(rel, text), date: docDate(rel, text), used: n.get(rel) || 0 }, r = l.rights.slice().reverse().find((x) => x.path === rel);
    if (r) d.right = { by: r.by, at: r.at };
    out.push(d);
  }
  return out.sort((a, b) => b.used - a.used || String(b.date).localeCompare(String(a.date))).slice(0, 400);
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
  l.docs = docsOf(l);
  return l;
}

// ── build: checks what is given against what is there, keeps every hand change, writes nothing. ──────
// given: { company?, answers?, staff?, gaps?, sources?, asked?, changes?, sheets?, roles?, drop?: { answers?, staff?, gaps?, changes?, sheets? } }
const cap = (t) => t ? t[0].toUpperCase() + t.slice(1) : t;
export const SHEET = ["kit", "rules", "who", "week"];
export const SHEET_NAMES = { kit: "Day one kit", rules: "Rules that matter most", who: "Who to call", week: "First week" };
export function build(given, cur) { try { return build0(given, cur); } finally { demoOk = true; } }
function build0(given, cur) {
  cur = cur || current();
  const l = JSON.parse(JSON.stringify(cur)), problems = [], kept = [], also = [], at = now();
  for (const k of LISTS) if (!Array.isArray(l[k])) l[k] = []; // an index saved before a list was added
  given = given && typeof given === "object" ? given : {};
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
  if (given.private) problems.push("managers-only marks are the team's: they are set on the page, never here");
  if (given.company != null) l.company = line(given.company, 80);
  // The example company and a real one never share an index: the example is cleared first, and from then on its
  // [DEMO] files are refused as sources.
  if (isExample(cur) && !isExample(l)) problems.push("the saved index is the made-up example company. Run node brain/brain.mjs own first, then put this again");
  demoOk = isExample(l);
  const byId = (list) => new Map(list.map((x) => [x.id, x]));
  const idOf = (x, pre, label, from) => { const id = x.id ? String(x.id) : pre + slug(from || x.q); if (!ID.test(id)) problems.push(`${label}: "${id}" is not a usable id (lowercase letters, digits and hyphens)`); return id; };
  const text = (v, words, what, label) => { const t = line(v, 600); if (!t) problems.push(`${label}: needs ${what}`); else if (count(t) > words) problems.push(`${label}: ${what} is over ${words} words. Say it shorter`); return t; };
  const topicIn = (v, label, need) => { const t = line(v, 30); if (!t) { if (need) problems.push(`${label}: needs a topic of one to three words`); return ""; } if (count(t) > 3) { problems.push(`${label}: the topic is over three words`); return ""; } return cap(t); };
  const answers = byId(l.answers), staff = byId(l.staff), gaps = byId(l.gaps), changes = byId(l.changes), sheets = byId(l.sheets);

  for (const g of Array.isArray(given.gaps) ? given.gaps : []) {
    const label = "gap " + (g.id || g.q || "?"); let id = idOf(g, "g-", label), old = gaps.get(id);
    // The same question under another id is the same gap.
    if (!old) { const twin = [...gaps.values()].find((x) => x.kind === (g.kind === "conflict" ? "conflict" : "none") && tokens(x.q).length && tokens(x.q).slice().sort().join(" ") === tokens(g.q).slice().sort().join(" ")); if (twin) { also.push(`${id} is ${twin.id}, the same question: saved once`); id = twin.id; old = twin; } }
    if (old && old.status === "settled") { kept.push(`${id} is settled by the owner's note`); continue; }
    if (old && old.status === "answered") { kept.push(`${id} was answered by ${old.colleague.who}`); continue; }
    const kind = g.kind === "conflict" ? "conflict" : "none";
    const x = { id, kind, q: text(g.q, 40, "the question", label), askedBy: line(g.askedBy, 120), status: "open", at: (old && old.at) || at };
    if (kind === "conflict") x.sides = sourcesOf(g.sides, 2, label, problems, []);
    if (g.ask) x.ask = line(g.ask, 40);
    const topic = topicIn(g.topic, label) || (old && old.topic); if (topic) x.topic = topic;
    if (old && old.colleague) x.colleague = old.colleague;
    gaps.set(id, x);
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
    if (!CHANGED.test(n.quote)) { problems.push(`${label}: the newer quote does not say the rule changed (no "from", "now", "no longer" or "instead"). If two sources only disagree, save a gap of kind conflict`); continue; }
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

  const doneChange = (aid) => [...changes.values()].find((c) => c.status === "updated" && (c.answers || []).includes(aid));
  const answeredGaps = [];
  for (const g of Array.isArray(given.answers) ? given.answers : []) {
    const label = "answer " + (g.id || g.q || "?"), id = idOf(g, "a-", label), old = answers.get(id);
    if (!old && removedByTeam(l, id)) { kept.push(`${id} was removed by the team after a flag`); continue; }
    const a = { id, q: text(g.q, 30, "the question", label), a: text(g.a, 45, "the answer", label), sources: sourcesOf(g.sources, 1, label, problems, l.notes), at: old && old.a === line(g.a, 600) ? old.at : at };
    const also5 = (Array.isArray(g.also) ? g.also : []).map((x) => line(x, 120)).filter(Boolean).slice(0, 5);
    if (also5.length) a.also = also5;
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

  const sofar = () => ({ notes: l.notes, answers: [...answers.values()], changes: [...changes.values()], private: l.private, flags: l.flags, settings: l.settings });
  const R0 = managersOnly(sofar()), held = [...answers.values()].concat(l.notes).filter((x) => R0.has(x.id)).flatMap((x) => (x.sources || []).concat(x.from ? [x.from] : [])).filter((y) => y.path);
  for (const g of Array.isArray(given.staff) ? given.staff : []) {
    const label = "staff question " + (g.id || g.q || "?"); let id = idOf(g, "s-", label), old = staff.get(id);
    // The same person at the same minute is the same message, whatever id or wording a later read gives it: it is
    // saved once, and what the owner did with it stays.
    if (!old && /^\d{4}-\d\d-\d\dT/.test(String(g.asked)) && !isNaN(new Date(g.asked))) {
      const minute = (t) => new Date(t).toISOString().slice(0, 16), twin = [...staff.values()].find((x) => same(x.who, line(g.who, 60)) && !isNaN(new Date(x.asked)) && minute(x.asked) === minute(g.asked));
      if (twin) { also.push(`${id} is ${twin.id}, the same message: saved once`); id = twin.id; old = twin; }
    }
    // Staff never get a managers-only answer: only the one line that says who to ask.
    const mgr = !!g.answer && R0.has(String(g.answer));
    const s = { id, q: text(g.q, 40, "the question", label), who: line(g.who, 60), where: WHERE.includes(g.where) ? g.where : "other", channel: line(g.channel, 60), asked: /^\d{4}-\d\d-\d\dT/.test(String(g.asked)) ? String(g.asked) : (old && old.asked) || at, draft: mgr ? line(g.draft, 600) : text(g.draft, 60, "the drafted answer", label), sources: mgr ? [] : sourcesOf(g.sources, 1, label, problems, l.notes), status: "waiting" };
    if (mgr) { s.managers = true; if (s.draft !== forManagers(l)) problems.push(`${label}: ${g.answer} is for managers. Staff get only these words: "${forManagers(l)}"`); }
    // Nor the words a managers-only answer stands on, even from a file staff may read.
    for (const x of s.sources) if (privatePath(l, x.path) || held.some((y) => overlaps(x, y))) problems.push(`${label}: ${x.path} is for managers${privatePath(l, x.path) ? "" : " (it holds a managers-only answer)"}. Staff get only these words: "${forManagers(l)}"`);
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
    const id = slug(who + "-" + when.slice(0, 16)), row = { id, q: src.quote, who, where: WHERE.includes(g.where) ? g.where : "other", asked: when, topic: cap(topic), path: src.path };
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
        if (typeof r === "string") problems.push(`${label}, ${SHEET_NAMES[k]}: ${r}`); else if (privatePath(l, r.path)) problems.push(`${label}, ${SHEET_NAMES[k]}: ${r.path} is for managers, and a starter sheet is for staff`); else sections[k].push({ text: t, path: r.path, quote: r.quote, title: r.title });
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
  l.flags = l.flags.slice(-MAX.flags);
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
  l.sites = [...sitesM.values()].slice(-MAX.sites);

  const drop = given.drop && typeof given.drop === "object" ? given.drop : {};
  for (const id of Array.isArray(drop.answers) ? drop.answers : []) { const a = answers.get(id); if (a && (a.note || a.by)) kept.push(`${id} ${a.note ? "carries a team answer" : "is " + a.by.who + "'s answer"}`); else answers.delete(id); }
  for (const id of Array.isArray(drop.staff) ? drop.staff : []) { const s = staff.get(id); if (s && (s.status === "asked" || s.edited)) kept.push(`${id} was touched by the owner`); else staff.delete(id); }
  for (const id of Array.isArray(drop.gaps) ? drop.gaps : []) { const g = gaps.get(id); if (g && (g.status === "settled" || g.colleague)) kept.push(`${id} ${g.status === "settled" ? "is settled by the owner's note" : "went to " + g.colleague.who}`); else gaps.delete(id); }
  for (const id of Array.isArray(drop.changes) ? drop.changes : []) { const c = changes.get(id); if (c && c.status !== "open") kept.push(`${id} was decided by the owner`); else changes.delete(id); }
  for (const id of Array.isArray(drop.sheets) ? drop.sheets : []) sheets.delete(id);

  if (Array.isArray(given.sources)) {
    l.sources = [];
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
  l.answers = [...answers.values()].slice(-MAX.answers); l.staff = [...staff.values()].slice(-MAX.staff); l.gaps = [...gaps.values()].slice(-MAX.gaps);
  l.changes = [...changes.values()].slice(-MAX.changes); l.sheets = [...sheets.values()].slice(-MAX.sheets);
  marks(l);
  // Brain wrote an answer again, from a newer rule or a changed document: when a figure people were given is gone, they were told wrong.
  const gone = (a, b) => { const has = sentences(b).flatMap(figures); return sentences(a).flatMap(figures).some((x) => !has.some((y) => y.kind === x.kind && y.value === x.value)); };
  corrections(cur, l, { ids: l.answers.filter((a) => { const o = (cur.answers || []).find((x) => x.id === a.id); return o && o.a !== a.a && ((o.redo && !a.redo) || gone(o.a, a.a)); }).map((a) => a.id) });
  numbers(l);
  undoable(l);
  l.schema = 1; l.generatedAt = at;
  return { l, problems, kept, also };
}

// The answers an open change makes out of date: those quoting its old words, and any Brain named. An answer whose
// quote is no longer in its file is stale. The page says so on both, and the weekly read fixes them.
function marks(l) {
  const ids = new Set(l.answers.map((a) => a.id));
  for (const c of l.changes) if (c.status === "open") c.answers = [...new Set((c.answers || []).filter((id) => ids.has(id)).concat(l.answers.filter((a) => a.sources.some((s) => overlaps(s, c.old))).map((a) => a.id)))];
  for (const a of l.answers) {
    if (stillThere(a.sources)) delete a.stale; else a.stale = true;
    const c = l.changes.find((x) => x.status === "open" && x.answers.includes(a.id));
    if (c) a.outdated = c.id; else if (a.redo) a.outdated = a.redo; else delete a.outdated;
    // Checked by someone, until What changed flags it: then it waits for someone to check it again.
    if (a.outdated) delete a.checked;
  }
  // "Flagged, being checked" while a flag on it is open.
  for (const x of l.answers.concat(l.notes)) { const f = openFlag(l, x.id); if (f) x.flagged = f.id; else delete x.flagged; }
  l.private = l.private.slice(-MAX.private);
  drafts(l);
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
  const R = managersOnly(was), after = (t, u) => new Date(t).getTime() > new Date(u).getTime();
  for (const id of new Set(o.ids || was.answers.concat(was.notes.filter((n) => !n.answer)).map((x) => x.id).concat(l.fixes.map((f) => f.answer)))) {
    const before = textOf(was, id), text = textOf(l, id); if (before === text || (before && text && plain(before) === plain(text))) continue;
    let f = l.fixes.find((x) => x.answer === id); const people = f ? f.people : [], item = was.answers.find((a) => a.id === id) || was.notes.find((n) => n.id === id);
    const told = before == null ? [] : was.staff.filter((s) => s.status === "sent" && !s.managers && (s.answer ? rootOf(was, s.answer) === id : score(s.q, item) >= GOOD)).map((s) => ({ who: s.who, where: s.where, channel: s.channel, q: s.q, asked: s.asked, at: s.sentAt || s.asked }))
      .concat(was.asks.filter((k) => k.found && rootOf(was, k.found) === id && !(R.has(id) && k.role === "viewer")).map((k) => ({ who: k.who, where: "page", q: k.q, asked: k.at, at: k.at })))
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
  l.fixes = l.fixes.slice(-MAX.fixes); drafts(l);
}
// The message each correction would send. A managers-only answer is never in one, whatever was typed before.
function drafts(l) {
  const R = managersOnly(l);
  for (const f of l.fixes) {
    if (textOf(l, f.answer) != null) { if (R.has(f.answer)) f.managers = true; else delete f.managers; }
    const hide = f.managers || f.paths.some((p) => privatePath(l, p));
    if (hide || !f.edited) { delete f.edited; f.draft = line(hide ? `The answer you got to \u201c${f.q}\u201d has changed. ${forManagers(l)}` : f.now == null ? `The answer you got to \u201c${f.q}\u201d was wrong. Ask ${ownerName(l)} before you go by it.` : `The answer you got to \u201c${f.q}\u201d has changed. It is now: ${f.now}`, 1100); }
  }
}

// ── Managers only. A file or folder in private, or an answer or team answer marked managers, is for managers. ──
const within = (p, top) => !!p && (p === top || p.startsWith(top + "/"));
export const privatePath = (l, p) => (l.private || []).some((x) => within(p, x.path));
// The files an answer or team answer stands on.
const pathsOf = (x) => ((x && x.sources) || []).map((s) => s.path).filter(Boolean).concat(x && x.from && x.from.path ? [x.from.path] : []);
// Every managers-only answer and team answer, by id. A team answer that corrects an answer shares its answer's mark.
export function managersOnly(l) {
  const out = new Set(), mine = (x) => x && (x.managers || pathsOf(x).some((p) => privatePath(l, p)));
  for (const a of l.answers) if (mine(a)) out.add(a.id);
  for (const n of l.notes) if (mine(n)) out.add(n.id);
  for (const a of l.answers) if (a.note && (out.has(a.id) || out.has(a.note))) { out.add(a.id); out.add(a.note); }
  for (const n of l.notes) if (n.answer && out.has(n.answer)) out.add(n.id);
  return out;
}
export const ownerName = (l) => (l.settings && l.settings.owner) || "the owner";
export const forManagers = (l) => `That one is for managers. Ask ${ownerName(l)}.`;
// What staff see: the index with everything managers-only taken out. It is what brain/data/latest.json holds.
export function staffView(full) {
  const l = JSON.parse(JSON.stringify(full)), R = managersOnly(l), priv = (p) => privatePath(l, p);
  const hidden = (x) => !!x && (R.has(x.id) || !!x.managers || pathsOf(x).some(priv));
  l.answers = l.answers.filter((a) => !R.has(a.id)); l.notes = l.notes.filter((n) => !R.has(n.id));
  l.staff = l.staff.filter((x) => !R.has(x.answer) && !x.sources.some((y) => priv(y.path)));
  l.gaps = l.gaps.filter((g) => !(g.sides || []).some((y) => priv(y.path)) && !R.has(g.answer) && !R.has(g.note));
  l.changes = l.changes.filter((c) => !priv(c.old.path) && !priv(c.new.path)).map((c) => Object.assign(c, { answers: c.answers.filter((id) => !R.has(id)) }));
  l.edits = l.edits.filter((e) => !Object.keys(e.after || {}).concat(Object.keys(e.before || {})).some((k) => k.startsWith("private/") || R.has(k.slice(k.indexOf("/") + 1)) || hidden(e.before[k]) || hidden(e.after[k]) || (k.startsWith("flags/") && R.has(((e.before[k] || e.after[k]) || {}).target))));
  for (const c of l.checks) c.findings = c.findings.filter((f) => !R.has(f.answer) && !(f.rule && (priv(f.rule.path) || R.has(f.rule.note))));
  for (const sh of l.sheets) for (const k of SHEET) sh.sections[k] = (sh.sections[k] || []).filter((x) => !priv(x.path));
  l.handbook = (l.handbook || []).map((t) => ({ topic: t.topic, items: t.items.filter((i) => !R.has(i.id)) })).filter((t) => t.items.length);
  l.unused = (l.unused || []).filter((u) => !priv(u.path)); l.unusedCount = l.unused.length; l.docs = (l.docs || []).filter((d) => !priv(d.path)); l.rights = l.rights.filter((x) => !priv(x.path));
  l.flags = l.flags.filter((f) => !R.has(f.target));
  for (const k of l.asks) if (R.has(k.found)) { k.found = null; k.managers = true; }
  for (const v of Object.values(l.siteViews || {})) {
    for (const k of ["access", "rules", "files"]) v[k] = v[k].filter((x) => !priv(x.path) && !R.has(x.answer));
    v.flags = v.flags.filter((f) => !R.has(f.target));
  }
  for (const sh of l.sites) { sh.links = sh.links.filter((p) => !priv(p)); sh.rules = sh.rules.filter((id) => !R.has(id)); }
  // Of the corrections, staff see only the ones for people who asked on the page, and never an old or drafted text.
  l.fixes = l.fixes.filter((f) => !f.managers && !R.has(f.answer) && !f.paths.some(priv)).map((f) => ({ id: f.id, answer: f.answer, q: f.q, now: f.now, at: f.at, people: f.people.filter((p) => p.where === "page").map((p) => ({ who: p.who, where: p.where, at: p.at, status: p.status })) })).filter((f) => f.people.length);
  l.private = []; l.view = "staff";
  return l;
}

// ── Flags: "This is wrong". The answer or team answer a flag is on, and the open flag on an item. ──────────
export const flagTarget = (l, f) => f.kind === "note" ? l.notes.find((n) => n.id === f.target) : l.answers.find((a) => a.id === f.target);
export const openFlag = (l, id) => l.flags.find((f) => f.status === "open" && f.target === id) || null;
const removedByTeam = (l, id) => l.flags.some((f) => f.target === id && f.status === "removed");

// ── Sites and customers: a view of each, built from the files. Every line is copied from its file. ──────
const ACCESS = /\b(gate|gates|keys?|codes?|park|parking|access|entry|enter|buzz|buzzer|intercom|reception|sign in|signs in|alarm|lift|concierge|caretaker|door|doors|lanyard|fob|key safe|loading bay)\b/i;
const RULEISH = /\b(only|never|must|no|not|always|need|needs|before|after|until|between|ask|call)\b/i;
const reOf = (n) => new RegExp("(^|[^a-z0-9])" + String(n).toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+") + "($|[^a-z0-9])", "i");
// The text files Brain can quote: inside this cabinet, not hidden, not the Brain's own, not audio. At most 600.
function textFiles() {
  const out = [], walk = (rel) => {
    let list = []; try { list = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (out.length >= 600 || e.name.startsWith(".")) continue;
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
  if (m) return { quote: words40(m[4]), who: m[3].trim(), at: new Date(m[1] + "T" + m[2]).toISOString() };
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
export function changeAct(l, c, act, person) {
  if (act === "update") {
    if (c.status !== "open") return "This one is already decided. Undo it first.";
    c.before = []; const redo = [];
    for (const id of c.answers) {
      const a = l.answers.find((x) => x.id === id); if (!a) continue;
      c.before.push({ id, a: a.a, sources: a.sources, at: a.at, approved: a.approved || null });
      if (c.swap && a.a.includes(c.swap.from)) {
        a.a = a.a.split(c.swap.from).join(c.swap.to); a.at = now(); delete a.approved;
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
      for (const b of c.before || []) { const a = l.answers.find((x) => x.id === b.id); if (!a) continue; a.a = b.a; a.sources = b.sources; a.at = b.at; if (b.approved) a.approved = b.approved; else delete a.approved; delete a.redo; }
    } else if (c.status === "kept") l.notes = l.notes.filter((n) => n.id !== c.note);
    else return "There is nothing to undo here.";
    c.status = "open"; for (const k of ["before", "redo", "note", "doneAt", "doneBy"]) delete c[k];
    return { redo: [] };
  }
  return "A change is updated, kept or undone.";
}

// ── Check it against our rules: the instant check. No agent, nothing guessed. ─────────────────────────
// It finds figures in the pasted text (money, percentages, times, and counts of days, weeks, hours, minutes, months or
// cents), then the saved rule that talks about the same thing: a checked quote (or a team answer) with a figure of the
// same kind, sharing at least two words with the pasted sentence near it. Same figure: Matches. Another figure: Clashes.
// A rule a newer source replaced: Out of date rule. A figure with no such rule is left alone: it flags only what it can show.
const UNITS = { day: "day", days: "day", week: "week", weeks: "week", hour: "hour", hours: "hour", hr: "hour", hrs: "hour", minute: "minute", minutes: "minute", mins: "minute", month: "month", months: "month", cent: "cent", cents: "cent" };
function figures(sentence) {
  const out = [], re = /\$\s?(\d[\d,]*(?:\.\d+)?)|(\d+(?:\.\d+)?)\s?%|\b(\d{1,2})(?::(\d\d))?\s?(am|pm)\b|\b(\d+(?:\.\d+)?)\s+(days?|weeks?|hours?|hrs?|minutes?|mins|months?|cents?)\b/gi;
  let m; while ((m = re.exec(sentence))) {
    let kind, value;
    if (m[1] != null) { kind = "money"; value = Number(m[1].replace(/,/g, "")); }
    else if (m[2] != null) { kind = "percent"; value = Number(m[2]); }
    else if (m[3] != null) { kind = "time"; value = (Number(m[3]) % 12 + (/pm/i.test(m[5]) ? 12 : 0)) * 60 + Number(m[4] || 0); }
    else { kind = UNITS[m[7].toLowerCase()]; value = Number(m[6]); }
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
  return out;
}
const show = (kind, v) => kind === "money" ? "$" + (Number.isInteger(v) ? v.toLocaleString("en-US") : v.toFixed(2)) : kind === "percent" ? v + "%" : kind === "time" ? (((Math.floor(v / 60) + 11) % 12) + 1) + (v % 60 ? ":" + String(v % 60).padStart(2, "0") : "") + (v >= 720 ? "pm" : "am") : null;
export function ruleCheck(l, text) {
  const all = rules(l), findings = [];
  for (const sen of sentences(text)) for (const f of figures(sen)) {
    const ctx = near(sen, f), cand = all.filter((r) => r.f.kind === f.kind).map((r) => ({ r, n: r.ctx.filter((w) => ctx.includes(w)).length })).filter((x) => x.n >= 2);
    if (!cand.length) continue;
    cand.sort((x, y) => y.n - x.n || (x.r.f.value === f.value ? -1 : 1));
    const same = cand.find((x) => x.r.f.value === f.value && x.n === cand[0].n), best = same || cand[0], r = best.r;
    const state = r.outdated ? "outdated" : r.f.value === f.value ? "match" : "clash";
    const x = { said: f.text, sentence: sen, state, rule: r.rule, answer: r.answer };
    // Fix this line: only a single figure swapped, written the way the rule writes it.
    if (state === "clash") x.to = show(f.kind, r.f.value) || f.text.replace(/^\d+(\.\d+)?/, String(r.f.value));
    findings.push(x);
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
  const rel = path.posix.normalize(String(given || "").replace(/\\/g, "/")).replace(/^\/+/, "");
  if (!rel || rel.startsWith("..") || rel.split("/").some((p) => p.startsWith(".")) || rel.startsWith(appName + "/") || !AUDIO.test(rel)) return null;
  try { const f = path.join(root, rel), st = fs.statSync(f); return st.isFile() ? { file: f, size: st.size } : null; } catch { return null; }
}

// ── The team's edits: every add, change, settle, rule update and undo, kept with what it replaced. ─────
// An edit keeps the answers, notes, gaps and rule changes it touched, as they were before and after. Undo puts
// the before back, and is an edit too, so nothing is ever lost. Undo is refused once someone changed the same
// thing again, so it never overwrites a newer edit. What the helper works out itself is left out of the compare.
const TRACKED = ["answers", "notes", "gaps", "changes", "flags", "sites", "private", "rights"];
const WORKED_OUT = { answers: ["stale", "outdated", "checked", "flagged"], notes: ["checked", "flagged"], gaps: ["suggest"], changes: ["answers"] };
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
export function commit(l) {
  const write = (file, v) => { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(v, null, 2) + "\n"); fs.renameSync(tmp, file); };
  write(fullFile, l); const staff = staffView(l); write(latestFile, staff);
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
const minuteOf = (t) => { const d = new Date(t); return isNaN(d) ? "" : d.toISOString().slice(0, 16); };
export function questionMessages(l, days = 7, today = new Date()) {
  demoOk = isExample(l); let files; try { files = textFiles(); } finally { demoOk = true; }
  const from = new Date(today.getFullYear(), today.getMonth(), today.getDate() - days), out = [];
  const seen = (who, at) => l.asked.some((a) => same(a.who, who) && minuteOf(a.asked) === minuteOf(at)) || l.staff.some((x) => same(x.who, who) && minuteOf(x.asked) === minuteOf(at));
  for (const rel of files) {
    const text = sourceText(rel); if (text == null || (!isExample(l) && demoFile(rel, text))) continue;
    if (/\.eml$/i.test(rel)) {
      const w = said(rel, ""), d = w && w.at ? new Date(w.at) : null; if (!w || !d || d < from || d > today) continue;
      const body = text.slice(text.search(/\r?\n\r?\n/) + 1).split(/\r?\n/).map((x) => x.trim()).filter((x) => x && !x.startsWith(">"));
      const q = body.filter((x) => x.includes("?")).map((x) => words40(x))[0]; if (!q) continue;
      // One mail per file: a mail already logged from this file is saved, even when its sender is a forwarding or shared address.
      out.push({ path: rel, who: w.who, where: "email", asked: d.toISOString(), q, replies: [], seen: seen(w.who, d) || l.asked.some((a) => a.path === rel) });
      continue;
    }
    const rows = []; for (const raw of text.split(/\r?\n/)) { const m = /^\*\*(\d{4}-\d\d-\d\d) (\d\d:\d\d) · (.+?):\*\*\s*(.*)$/.exec(raw); if (m) rows.push({ at: m[1] + "T" + m[2] + ":00", who: m[3].trim(), text: m[4].trim() }); }
    rows.forEach((r, i) => {
      const d = new Date(r.at); if (isNaN(d) || d < from || d > today || !r.text.includes("?")) return;
      // What others wrote next, the same day: a colleague's answer shows here.
      const replies = rows.slice(i + 1, i + 4).filter((x) => x.at.slice(0, 10) === r.at.slice(0, 10) && !same(x.who, r.who)).map((x) => ({ who: x.who, text: words40(x.text) }));
      out.push({ path: rel, who: r.who, where: whereOf(rel), asked: r.at, q: words40(r.text), replies, seen: seen(r.who, r.at) });
    });
  }
  return out.sort((x, y) => String(new Date(x.asked).toISOString()).localeCompare(new Date(y.asked).toISOString()));
}

// ── unread: the text files in this cabinet that arrived or changed since the last read, or that sit outside every
// listed source. The weekly read starts from this list, so a dropped file, a new memo or a changed copy is not missed.
export function unread(l) {
  demoOk = isExample(l); let files; try { files = textFiles(); } finally { demoOk = true; }
  const at = Date.parse(l.readAt || ""), out = [];
  for (const rel of files) {
    if (!isExample(l) && demoFile(rel, sourceText(rel))) continue;
    const listed = l.sources.some((x) => x.path && within(rel, x.path));
    let m = 0; try { m = fs.statSync(path.join(root, rel)).mtimeMs; } catch { continue; }
    // The readable copy of a PDF or Word file dropped on the page is listed once its own folder is.
    if (isNaN(at) || !listed) out.push({ path: rel, why: "never read" }); else if (m > at) out.push({ path: rel, why: "changed since the last read" });
  }
  // A PDF or a Word file dropped into files/ is no text: it needs its readable copy first.
  try { for (const f of fs.readdirSync(path.join(root, "files"))) if (/\.(pdf|docx)$/i.test(f) && !/\[DEMO\]/.test(f) && !fs.existsSync(path.join(root, "read/files", f + ".md"))) out.push({ path: "files/" + f, why: `no readable copy yet: node ${appName}/brain.mjs keep files "files/${f}"` }); } catch { }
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
export function keep(args, out, fail) {
  const di = args.indexOf("--date"), dated = di >= 0 ? String(args[di + 1]) : ""; if (di >= 0) args = args.slice(0, di).concat(args.slice(di + 2));
  if (dated && !/^20\d\d-\d\d-\d\d$/.test(dated)) fail("--date is the day the file was last changed, as YYYY-MM-DD, copied from the account");
  const ti = args.indexOf("--text"), typed = ti >= 0 ? args[ti + 1] : null; if (ti >= 0) args = args.slice(0, ti).concat(args.slice(ti + 2));
  const service = String(args[0] || ""), files = args.slice(1);
  if (!/^[a-z0-9][a-z0-9-]{1,30}$/.test(service) || !files.length) fail('say the account and the file: node brain/brain.mjs keep google-drive "<path to the file>"');
  if (typed && files.length !== 1) fail("--text goes with one file");
  const dir = path.join(root, "read", service); fs.mkdirSync(dir, { recursive: true });
  const body = (t) => t.replace(/^Source: [^\n]*\n(?:Typed out by Brain[^\n]*\n)?(?:Changed: [^\n]*\n)?\n/, ""), sum = (t) => crypto.createHash("sha1").update(t.replace(/\r\n/g, "\n").trim()).digest("hex");
  const have = () => fs.readdirSync(dir).filter((f) => !f.startsWith(".")).map((f) => { let t = ""; try { t = fs.readFileSync(path.join(dir, f), "utf8"); } catch { } return { f, sum: sum(body(t)) }; });
  let bad = 0;
  // A copy ("Copy of ...", "... (1)", "... copy") comes after the file it copies, so the original's name is the one kept.
  const isCopy = (f) => /^copy of |\bcopy\b|\(\d+\)/i.test(path.basename(f));
  files.sort((x, y) => isCopy(x) - isCopy(y));
  for (const given of files) {
    const abs = path.resolve(given), base = path.basename(abs); let st;
    try { st = fs.statSync(abs); } catch { out(`MISSING ${given} is not there`); bad++; continue; }
    if (!st.isFile()) { out(`SKIPPED ${base} is a folder: name its files`); continue; }
    if (st.size > 20 * 1024 * 1024) { out(`TOO_BIG ${base} is over 20 MB. Leave it out and say so`); bad++; continue; }
    if (/\[DEMO\]/.test(base) && !isExample(current())) { out(`SKIPPED ${base} belongs to the made-up example company`); continue; }
    const buf = fs.readFileSync(abs); let text = null, how = "";
    if (typed) { try { text = fs.readFileSync(path.resolve(typed), "utf8"); } catch { fail(`${typed} is not there`); } how = `Typed out by Brain from ${base}, which could not be copied word for word. Check the file itself before relying on a figure.`; }
    else if (/\.docx$/i.test(base)) text = docxText(buf);
    else if (/\.pdf$/i.test(base) || buf.slice(0, 5).toString("latin1") === "%PDF-") text = pdfText(buf);
    else if (!buf.includes(0) && (TEXTY.test(base) || !/\.[a-z0-9]{1,5}$/i.test(base))) text = buf.toString("utf8").replace(/^\uFEFF/, "");
    if (text == null || !text.trim()) { out(`READ_IT_YOURSELF ${base} cannot be copied word for word here. Open it with your Read tool, write its text exactly as it reads to a file under ${appName}/data/.work/, then run: node ${appName}/brain.mjs keep ${service} "${given}" --text <that file>`); bad++; continue; }
    if (Buffer.byteLength(text) > 2 * 1024 * 1024) { out(`TOO_BIG ${base} holds over 2 MB of text. Leave it out and say so`); bad++; continue; }
    const name = /\.(md|txt|eml|csv)$/i.test(base) ? base : base + ".md", rel = "read/" + service + "/" + name, s1 = sum(text);
    const twin = have().find((x) => x.sum === s1 && x.f !== name);
    if (twin) { out(`SAME_AS read/${service}/${twin.f} ${base} holds the same text: kept once, quote that one`); continue; }
    const was = have().find((x) => x.f === name);
    if (was && was.sum === s1) { out(`UNCHANGED ${rel}`); continue; }
    fs.writeFileSync(path.join(dir, name), `Source: ${SERVICE_NAMES[service] || service}, ${base}\n${how ? how + "\n" : ""}${dated ? "Changed: " + dated + "\n" : ""}\n${text.replace(/\r\n/g, "\n").replace(/\s+$/, "")}\n`);
    out(`${was ? "UPDATED" : "KEPT"} ${rel} (${count(text)} words)${was ? ". Run node " + appName + "/brain.mjs check: answers that quoted the old words are stale" : ""}`);
  }
  if (bad) process.exitCode = 2;
}

// ── The agent's commands. ───────────────────────────────────────────────────────────────
export function cli(argv) {
  const [cmd, ...rest] = argv, out = (s) => console.log(s);
  const fail = (m) => { console.error("brain: " + m); process.exit(1); };
  let l; try { l = current(); } catch (e) { if (e && e.code === "unreadable-index") fail(e.message + ". Tell the owner in plain words and stop: do not write a new index"); throw e; }
  if (!cmd) {
    const c = counts(l), d = new Date();
    out(`TODAY ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} (${d.toLocaleDateString("en-US", { weekday: "long" })})`);
    out(`COMPANY ${l.company || "(not known yet)"}`);
    if (isExample(l)) out("EXAMPLE yes (this index is the made-up example company. Before saving anything from the company's own files, chats or mail, run node brain/brain.mjs own)");
    out(`LAST_READ ${l.readAt || "never"}`);
    if (l.asked.length) out("TOPICS " + [...new Set(l.asked.map((a) => a.topic))].join(", "));
    out(`${c.answers} saved answers, ${c.notes} owner's notes, ${c.waiting} staff questions waiting, ${c.open} open in Couldn't answer, ${c.sources} sources.`);
    const asked = l.staff.filter((s) => s.status === "asked"); if (asked.length) out("APPROVED_TO_SEND " + asked.map((s) => s.id).join(" "));
    for (const f of l.fixes) for (const p of f.people) if (p.status === "asked") out(`CORRECTIONS_TO_SEND ${f.id} to ${p.who} by ${p.where}${p.channel ? " (" + p.channel + ")" : ""}, who asked "${p.q}" on ${String(p.asked).slice(0, 10)}. The message: ${f.draft}`);
    if (c.changes) out(`OPEN_CHANGES ${c.changes} (node brain/brain.mjs changes)`);
    const redo = l.answers.filter((a) => a.redo); if (redo.length) out("REDO " + redo.map((a) => a.id).join(" ") + " (the owner moved these onto a newer rule and they could not be reworded: answer each again from the new quote and put it with the same id. node brain/brain.mjs changes shows the quote)");
    const un = unread(l); if (un.length) { out(`UNREAD ${un.length} file${un.length === 1 ? "" : "s"} in this cabinet arrived or changed since the last read. Read each one, then list its folder in sources:`); for (const u of un.slice(0, 25)) out(`  ${u.path} (${u.why})`); if (un.length > 25) out(`  and ${un.length - 25} more`); }
    const waitOn = l.gaps.filter((g) => g.colleague && g.colleague.status === "asked"); if (waitOn.length) out("WAITING_ON_COLLEAGUE " + waitOn.map((g) => `${g.id} (${g.colleague.who}, ${g.colleague.where})`).join(" "));
    if (l.roles.length) out("ROLES " + l.roles.map((r) => r.name).join(", "));
    out(`OWNER ${ownerName(l)}`);
    const R = managersOnly(l); if (R.size) out(`MANAGERS_ONLY ${[...R].join(" ")} (never quote these to staff: run find --staff for a staff question)`);
    if (c.flags) out(`FLAGS_OPEN ${l.flags.filter((f) => f.status === "open").map((f) => f.target).join(" ")} (say so whenever you use one of these)`);
    if (l.sites.length) out("SITES " + l.sites.map((x) => x.name).join(", "));
    if (l.sheets.length) out("SHEETS " + l.sheets.map((s) => `${s.id} (${s.role})`).join(", "));
    return;
  }
  if (cmd === "help") return out("node brain/brain.mjs | find [--staff] <words> | site <name> | check | changes | who <gap id> | put @file.json | own | keep <service> <file>... | questions [days]   (see the top of brain/server/lib.mjs)");
  if (cmd === "own") {
    if (!isExample(l)) return out("NOT_EXAMPLE The index is already the company's own. Nothing was cleared.");
    const r = build({}, empty()); commit(r.l);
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
    const v = (l.siteViews || {})[st.id] || { access: [], rules: [], files: [], asked: [], flags: [] }, R = managersOnly(l);
    out(`SITE ${st.id} ${st.name} (${st.kind})${st.aliases.length ? " also " + st.aliases.join(", ") : ""}`);
    for (const x of v.access) out(`ACCESS "${x.quote}" [${x.path}]${privatePath(l, x.path) ? " MANAGERS_ONLY" : ""}`);
    for (const x of v.rules) out(x.answer ? `RULE ${x.answer} ${x.q} => ${x.a}${R.has(x.answer) ? " MANAGERS_ONLY" : ""}${flagLine(x.answer)}` : `RULE "${x.quote}" [${x.path}]${privatePath(l, x.path) ? " MANAGERS_ONLY" : ""}`);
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
    const rows = find(l, q), R = managersOnly(l); if (!rows.length) return out("Nothing saved matches. Read the sources, then save the answer with put.");
    // For a staff member a managers-only answer is never printed: only who to ask, so it can never be quoted to them.
    for (const r of rows) out(R.has(r.item.id) ? (staff ? `MANAGERS_ONLY ${r.item.id} (${r.score.toFixed(2)}) Staff get only these words: ${forManagers(l)}` : `MANAGERS_ONLY_FOR_YOU ${r.item.id} (${r.score.toFixed(2)}) ${r.item.q} => ${r.item.text || r.item.a} (managers only: never give it to staff)`)
      : r.kind === "note" ? `NOTE ${r.item.id} (${r.score.toFixed(2)}) BY ${(r.item.changed && r.item.changed.by) || r.item.by} ${r.item.q} => ${r.item.text}${flagLine(r.item.id)}` : `ANSWER ${r.item.id} (${r.score.toFixed(2)})${r.item.stale ? " STALE" : ""}${r.item.outdated ? " OUT_OF_DATE " + r.item.outdated : ""}${r.item.by ? " BY " + r.item.by.who : ""}${r.item.note ? " CORRECTED BY " + r.item.note : ""} ${r.item.q} => ${r.item.a} [${r.item.sources.map((s) => s.path || "note " + s.note).join("; ")}]${flagLine(r.item.id)}`);
    return;
  }
  if (cmd === "check" && rest[0]) {
    const f = path.resolve(rest[0].replace(/^@/, "")); let t;
    try { if (fs.statSync(f).size > 64 * 1024) fail("that text is over 64 KB. Check a shorter part"); t = fs.readFileSync(f, "utf8"); } catch (e) { if (e && e.code) fail(`${rest[0]} is not there`); throw e; }
    const found = ruleCheck(l, t);
    if (!found.length) return out("NOTHING No figure in that text matches a saved rule. Read it closely yourself: no source, no finding.");
    for (const x of found) out(`${x.state.toUpperCase()} "${x.said}" in "${x.sentence}" | rule "${x.rule.quote}" [${x.rule.path || "team answer " + x.rule.note}]${x.to ? " | fix: " + x.to : ""}`);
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
