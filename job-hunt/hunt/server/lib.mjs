// Job Hunt's helper. One file holds the search (hunt/data/latest.json): her CV as numbered lines and her own notes, the
// jobs she saved or applied to with each post's must-haves, a tailored CV and cover letter per job, the mail about her
// applications, and her interviews. Both doors write it through here: the page's server (main.mjs) for what she does by
// hand, and the Job Coach's CLI (hunt.mjs). The rules it enforces:
//   - every tailored CV and cover letter line names the lines of her CV or notes it came from, and brings in no
//     employer, title, date, degree or number those lines do not have. Rewording is fine; new facts are refused;
//   - a must-have from the post with no line of her CV behind it is a gap: listed, never covered;
//   - what she moved, typed or edited by hand is kept, whatever an agent writes later;
//   - no scores or match percentages on her, and nothing is sent from here.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const abs = (v) => (v && path.isAbsolute(v) ? v : null);
export const appDir = abs(process.env.CABINET_APP_DIR) || path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FILE = path.join(appDir, "data", "latest.json");

export const STAGES = ["saved", "applied", "interview", "offer", "closed"];
export const MAIL = ["reply", "invite", "rejection", "confirmation"];
export const MEET = ["video", "phone", "in person"];
export const QUIET_DAYS = 14;
const ID = /^[a-z0-9][a-z0-9-]{2,59}$/;
const LINE_ID = /^[a-z][a-z0-9-]{0,19}$/;
const SRC_ID = /^[cn]\d{1,3}$/;
const DAY = /^\d{4}-\d\d-\d\d$/;
const DASH = /[–—]|\s-\s/;
// Words that judge her. No field holds a score, a rank, a fit or a match percentage.
const JUDGE = /^(score|scores|rank|ranking|rating|ratings|fit|fitscore|match(es)?percent|matchscore|percent|percentage|grade)$/i;

export const isDay = (d) => DAY.test(d || "") && new Date(d + "T12:00:00Z").toISOString().slice(0, 10) === d;
export const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const localDay = (iso) => { const t = new Date(iso); return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const between = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const text = (v, max) => String(v == null ? "" : v).replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").trim().slice(0, max);
const plain = (s) => String(s || "").replace(/\s*\[DEMO\]/g, "");

export function empty() { return { person: { name: "" }, cv: { from: "", lines: [] }, notes: [], jobs: [], mail: [], interviews: [], search: blankSearch() }; }

/* ── Pay, as the post gives it ──
   { text, min, max, cur, per }: the post's own words, and the numbers in them so the page can place the job on its map.
   Never a guess: a post that names no pay has none. */
const PER = ["year", "month", "week", "day", "hour"];
function cleanPay(p, where, problems, postText) {
  if (p == null || p === "") return null;
  const bad = (t) => { problems.push(`${where}: ${t}`); return null; };
  if (typeof p !== "object" || Array.isArray(p)) return bad('"pay" is { text, min, max, cur, per }, or left out when the post names none');
  const o = { text: line(p.text, 80), min: Number(p.min), max: Number(p.max == null || p.max === "" ? p.min : p.max), cur: String(p.cur || "").toUpperCase(), per: p.per };
  if (!o.text) return bad('"pay.text" is the pay in the post\'s own words');
  if (!(o.min > 0) || !(o.max >= o.min) || o.max > 1e9) return bad('"pay.min" and "pay.max" are the numbers in the post, the smaller one first');
  if (!/^[A-Z]{3}$/.test(o.cur)) return bad('"pay.cur" is the three letter currency, like USD, EUR or ILS');
  if (!PER.includes(o.per)) return bad(`"pay.per" is one of ${PER.join(", ")}`);
  const flat = (t) => String(t).toLowerCase().replace(/[\u2013\u2014]/g, "-").replace(/\s+/g, " ");
  if (postText && !flat(postText).includes(flat(o.text))) return bad(`the pay "${o.text}" is not word for word in the post. Copy it as the post has it, or leave it out`);
  return o;
}
/** What an opening asks for, each with the lines of their CV or notes that show it. An empty "from" is a gap. */
function cleanAsks(list, ids, where, problems) {
  const out = [];
  for (const a of (Array.isArray(list) ? list : []).slice(0, 8)) {
    const t = line(a && a.text, 200);
    if (!t) { problems.push(`${where}: each of "asks" has the post's words in "text"`); continue; }
    out.push({ text: t, from: [...new Set((Array.isArray(a.from) ? a.from : []).map(String).filter((id) => ids.has(id)))].slice(0, 6) });
  }
  return out;
}
/** The same post has one address: tracking words, a trailing slash and a #place do not make it a new one. */
export function linkKey(u) {
  try {
    const x = new URL(String(u).trim()), li = /(^|\.)linkedin\.com$/.test(x.hostname) && ((x.pathname.match(/\/jobs\/view\/(?:.*-)?(\d{6,})/) || [])[1] || x.searchParams.get("currentJobId"));
    if (li) return "linkedin:" + li;
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|trk|ref$|refid|trackingid|src$|source$|gclid|fbclid|mc_)/i.test(k)) x.searchParams.delete(k);
    x.searchParams.sort();
    return x.hostname.replace(/^www\./, "") + x.pathname.replace(/\/+$/, "") + (x.searchParams.size ? "?" + x.searchParams : "");
  } catch { return String(u || "").trim(); }
}
// A skipped link is refused for as long as it is here, so the list is long. show prints only the newest of them.
const KEEP_MATCH_DAYS = 30, KEEP_LINKS = 5000;

/* ── The job search: what they want, and the openings the Job Coach found for them to save or skip ──
   Nothing here applies anywhere. A saved match becomes a saved job, and goes on like a link they pasted. */
const SOURCES = ["web", "linkedin", "alert"];
export function blankSearch() { return { prefs: null, matches: [], skipped: [], log: [] }; }
function cleanSearch(g, cvIds, problems) {
  const o = blankSearch(), src = g || {};
  if (src.prefs && typeof src.prefs === "object") {
    const p = src.prefs, n = Number(p.perWeek);
    o.prefs = { roles: line(p.roles, 200), places: line(p.places, 200), remote: p.remote === true, salary: line(p.salary, 60), level: line(p.level, 60), skip: line(p.skip, 200), perWeek: Number.isInteger(n) && n >= 1 && n <= 30 ? n : 10 };
    if (p.by) { o.prefs.by = line(p.by, 60); o.prefs.on = isDay(p.on) ? p.on : today(); }
    if (!o.prefs.roles) problems.push("Job search: say at least one kind of role");
  }
  const seen = new Set();
  for (const m of (src.matches || []).slice(-300)) {
    const name = `Match ${m && m.id}`;
    if (!m || !/^m-[a-z0-9][a-z0-9-]{0,40}$/.test(m.id || "") || seen.has(m.id)) { problems.push(`${name}: ids are m-<word>, each used once`); continue; }
    seen.add(m.id);
    const x = { id: m.id, company: line(m.company, 80), title: line(m.title, 120), city: line(m.city, 120), link: String(m.link || "").trim().slice(0, 500), source: m.source, found: m.found || new Date().toISOString(), lines: (m.lines || []).filter((id) => cvIds.has(id)).slice(0, 6), gaps: Number.isInteger(m.gaps) && m.gaps >= 0 && m.gaps <= 20 ? m.gaps : 0, why: line(m.why, 240) };
    if (isDay(m.closes)) x.closes = m.closes;
    const pay = cleanPay(m.pay, name, problems); if (pay) x.pay = pay;
    // What it asks for, line by line, once it was compared. The older "lines" and "gaps" follow from it.
    if (Array.isArray(m.asks) && m.asks.length) { x.asks = cleanAsks(m.asks, cvIds, name, problems); x.lines = [...new Set(x.asks.flatMap((a) => a.from))].slice(0, 6); x.gaps = x.asks.filter((a) => !a.from.length).length; }
    if (!x.company || !x.title) problems.push(`${name}: it needs the company and the role`);
    if (!/^https?:\/\/[^\s/]+\.[^\s]+$/.test(x.link)) problems.push(`${name}: "link" is the post's full web address`);
    if (!SOURCES.includes(x.source)) problems.push(`${name}: "source" is web, linkedin or alert`);
    if (DASH.test(x.why)) problems.push(`${name}: "why" uses a dash as a break. Write two sentences instead`);
    for (const k of Object.keys(m)) if (JUDGE.test(k)) problems.push(`${name}: "${k}" is not kept. Job Hunt never scores or rates how well someone fits`);
    o.matches.push(x);
  }
  o.skipped = (src.skipped || []).map((u) => String(u).slice(0, 500)).filter(Boolean).slice(-KEEP_LINKS);
  o.log = (src.log || []).filter(isDay).slice(-120);
  return o;
}
/** They open a match's listing from the page, so its link has to be that listing and not the site's front page or a search. */
function notOneListing(link) { try { const u = new URL(link); return (u.pathname === "/" && !u.search && !u.hash) || /\/(search|search-results|results)\/?$/i.test(u.pathname); } catch { return false; } }
/** How many more matches this week may bring, under the number they chose. */
export function room(l, day = today()) { const s = l.search || blankSearch(), from = addDays(day, -6); return Math.max(0, ((s.prefs && s.prefs.perWeek) || 10) - s.log.filter((d) => d >= from).length); }
export function current() {
  try {
    const l = JSON.parse(fs.readFileSync(FILE, "utf8"));
    const validRows = (rows) => Array.isArray(rows) && rows.every((row) => row && typeof row === "object" && !Array.isArray(row));
    if (!l || !(Array.isArray(l.jobs) || (l.cv && Array.isArray(l.cv.lines))) ||
        ["notes", "jobs", "mail", "interviews"].some(function (key) { return l[key] !== undefined && !validRows(l[key]); }) ||
        (l.cv != null && !validRows(l.cv.lines))) throw new Error("The saved job records are unreadable.");
    if (!l.person || typeof l.person !== "object") l.person = { name: "" };
    if (!l.cv || !Array.isArray(l.cv.lines)) l.cv = { from: "", lines: [] };
    for (const k of ["notes", "jobs", "mail", "interviews"]) if (!Array.isArray(l[k])) l[k] = [];
    return l;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    return empty();
  }
}

/* ── Tracing a line back to her own words ──
   A line may reword freely. What it may not do is bring in a fact the lines it names do not hold:
   a number (written in digits or words), a month, a degree or certificate word, or a name. A name is any capitalised
   word inside a sentence, any word in capitals, or the name of an employer on her list of jobs. */
const NUM_WORDS = { two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000, million: 1000000, dozen: 12 };
const MONTHS = new Set(["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December", "Jan", "Feb", "Mar", "Apr", "Jun", "Jul", "Aug", "Sep", "Sept", "Oct", "Nov", "Dec"]);
const DEGREE = new Set(["bachelor", "bachelors", "bachelor's", "master", "masters", "master's", "mba", "phd", "doctorate", "degree", "degrees", "diploma", "certificate", "certificates", "certified", "certification", "license", "licensed"]);
// Title words are names when written with a capital, even first in a line: "Senior" makes a new title.
const TITLES = new Set(["senior", "junior", "lead", "head", "chief", "principal", "director", "manager", "supervisor", "coordinator", "specialist", "analyst", "officer", "vice", "president", "associate", "assistant", "executive", "vp"]);
const norm = (s) => plain(s).replace(/[‘’]/g, "'");
const words = (s) => norm(s).match(/[A-Za-z][A-Za-z']*/g) || [];
function numbers(s) {
  const out = new Set();
  for (const m of norm(s).match(/\d+(?:[.,]\d+)*/g) || []) out.add(String(Number(m.replace(/,(?=\d{3}\b)/g, "").replace(/,/g, "."))));
  // "twenty-five" is 25, never a 20 and a 5 that a line could borrow from two other places.
  const spelled = norm(s).replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-]+(one|two|three|four|five|six|seven|eight|nine)\b/gi, (_, a, b) => { out.add(String(NUM_WORDS[a.toLowerCase()] + (b.toLowerCase() === "one" ? 1 : NUM_WORDS[b.toLowerCase()]))); return " "; });
  for (const w of words(spelled)) { const n = NUM_WORDS[w.toLowerCase()]; if (n) out.add(String(n)); }
  return out;
}
/** The facts a line brings in that the given source text does not have. Empty when every fact is traced. */
export function untraced(lineText, sourceText, employers = []) {
  const have = new Set(words(sourceText).map((w) => w.toLowerCase().replace(/'s$/, ""))), haveN = numbers(sourceText), out = [];
  const add = (w) => { if (!out.includes(w)) out.push(w); };
  for (const n of numbers(lineText)) if (!haveN.has(n)) add(n);
  for (const sentence of norm(lineText).split(/(?<=[.!?:;])\s+/)) {
    const ws = sentence.match(/[A-Za-z][A-Za-z']*/g) || [];
    // A first word that stands alone as a label ("French, fluent.") is a name too, like a skill or a language.
    const label = /^[A-Za-z][A-Za-z']*\s*([,:.]|$)/.test(sentence.trim());
    ws.forEach((w, i) => {
      const lw = w.toLowerCase().replace(/'s$/, "");
      if (w === "I" || /^I'/.test(w) || have.has(lw) || NUM_WORDS[lw]) return;
      const caps = w.length > 1 && w === w.toUpperCase();
      if (/^[A-Z]/.test(w) && (i > 0 || caps || label || MONTHS.has(w) || TITLES.has(lw))) add(w);
      else if (DEGREE.has(lw)) add(w);
    });
  }
  const flat = (t) => " " + norm(t).toLowerCase().replace(/'s\b/g, "").replace(/[^a-z0-9]+/g, " ") + " ", low = flat(lineText), src = flat(sourceText);
  for (const e of employers) { const first = (norm(e).toLowerCase().match(/[a-z0-9']+/) || [""])[0]; if (first.length > 2 && low.includes(" " + first + " ") && !src.includes(" " + first + " ") && !out.some((w) => w.toLowerCase().replace(/'s$/, "") === first)) add(plain(e).trim()); }
  return out;
}
/** Every source a line may name: her CV lines (c1, c2 ...) and her own notes (n1, n2 ...). */
export function sourceText(l, ids) { return ids.map((id) => { const s = (id[0] === "c" ? l.cv.lines : l.notes).find((x) => x.id === id); return s ? s.text : ""; }).join("\n"); }
const employersOf = (l) => [...new Set(l.jobs.map((j) => j.company).filter(Boolean))];
/** What in a line is not traced now: ["source"] when it names no line, or lines that are gone; else the facts. */
export function lineCheck(l, ln, job, part) {
  const bad = traceProblem(l, ln, job, part);
  if (!bad) return [];
  if (/^names|^a CV line/.test(bad)) return ["source"];
  const post = ln.from.includes("post") && job;
  return untraced(ln.text, sourceText(l, ln.from.filter((x) => x !== "post")) + (post ? "\n" + [job.company, job.title, job.city].join("\n") : ""), employersOf(l).filter((e) => !(post && e === job.company)));
}
/** Why this line can't stand, or null. `post` lets a cover letter line also name the job it is written for. */
export function traceProblem(l, ln, job, part) {
  const from = Array.isArray(ln.from) ? ln.from.map(String) : [];
  const own = from.filter((id) => id !== "post");
  if (!own.length) return "names no line of your CV or notes. Every line says where it came from";
  const bad = own.filter((id) => !SRC_ID.test(id) || !(id[0] === "c" ? l.cv.lines : l.notes).some((x) => x.id === id));
  if (bad.length) return `names ${bad.join(", ")}, which ${bad.length === 1 ? "is not a line" : "are not lines"} of your CV or notes. Run sources to see the ids`;
  if (from.includes("post") && part !== "letter") return "a CV line comes from your own CV or notes, never from the job post";
  let src = sourceText(l, own);
  if (from.includes("post") && job) src += "\n" + [job.company, job.title, job.city].filter(Boolean).join("\n");
  const others = employersOf(l).filter((e) => !(from.includes("post") && job && e === job.company));
  const extra = untraced(ln.text, src, others);
  if (extra.length) return `brings in ${extra.map((x) => '"' + x + '"').join(", ")}, which ${extra.length === 1 ? "is" : "are"} not in ${own.join(", ")}. Reword from those lines, or name the line it comes from`;
  return null;
}

function judged(o, where, problems) {
  for (const k of Object.keys(o || {})) if (JUDGE.test(k)) problems.push(`${where}: "${k}" is not kept. Job Hunt never scores or rates you, or how well you fit`);
}

/* ── Putting a whole hunt in order. Writes nothing. Each tailored line carries `check`: what in it is not traced
   now (empty when all is). Agent lines are refused at the door when they don't trace; this marks what changed since
   (a CV brought in again) and what she typed herself. ── */
export function build(given) {
  const g = given || {}, problems = [];
  const l = { person: { name: line(g.person && g.person.name, 80), city: line(g.person && g.person.city, 60) }, updated: g.updated || null,
    cv: { from: line(g.cv && g.cv.from, 120), lines: [] }, notes: [], jobs: [], mail: [], interviews: [] };
  if (g.cv && g.cv.imported) l.cv.imported = g.cv.imported;
  // A CV file they added on the page, until the Job Coach has read it.
  if (g.cv && g.cv.waiting) l.cv.waiting = line(g.cv.waiting, 160);
  const srcIds = new Set([...((g.cv && g.cv.lines) || []), ...(g.notes || [])].map((c) => c && c.id));
  // The page's own example, stored on its first save: it keeps the example's rules on the page (no asks).
  if (g.sample === true && isExample(g)) l.sample = true;
  l.search = cleanSearch(g.search, new Set([...((g.cv && g.cv.lines) || []), ...(g.notes || [])].map((c) => c && c.id)), problems);
  const seen = new Set(), uniq = (k) => { if (seen.has(k)) return false; seen.add(k); return true; };
  for (const c of (g.cv && g.cv.lines) || []) {
    if (!c || !/^c\d{1,3}$/.test(c.id || "") || !uniq("src:" + c.id)) { problems.push(`CV line ${c && c.id}: ids are c1, c2 ... each used once`); continue; }
    const o = { id: c.id, section: line(c.section, 40) || "CV", text: line(c.text, 400) };
    if (!o.text) problems.push(`CV line ${c.id} has no words`);
    l.cv.lines.push(o);
  }
  for (const n of g.notes || []) {
    if (!n || !/^n\d{1,3}$/.test(n.id || "") || !uniq("src:" + n.id)) { problems.push(`Note ${n && n.id}: ids are n1, n2 ... each used once`); continue; }
    const o = { id: n.id, text: line(n.text, 400) };
    if (!o.text) problems.push(`Note ${n.id} has no words`);
    l.notes.push(o);
  }
  for (const j of g.jobs || []) {
    const name = `Job ${j && j.id ? j.id : "(no id)"}`;
    if (!j || !ID.test(j.id || "") || !uniq("job:" + j.id)) { problems.push(`${name}: the id must be lower case letters, numbers and hyphens, 3 to 60 long, and used once`); continue; }
    judged(j, name, problems);
    const o = { id: j.id, company: line(j.company, 80), title: line(j.title, 100), city: line(j.city, 60), stage: j.stage, saved: j.saved };
    if (j.link) { if (!/^https?:\/\/\S+$/.test(String(j.link))) problems.push(`${name}: "link" is a web address`); else o.link = line(j.link, 500); }
    if (!o.company && !o.link) problems.push(`${name}: a job needs its company, or the link it was saved from`);
    if (!STAGES.includes(o.stage)) problems.push(`${name}: "stage" is one of ${STAGES.join(", ")}`);
    if (!o.saved || Number.isNaN(Date.parse(o.saved))) problems.push(`${name}: "saved" is when it was saved, as an ISO time`);
    else if (Date.parse(o.saved) > Date.now() + 60000) problems.push(`${name}: "saved" is later than now`);
    if (j.closes != null && j.closes !== "") { if (!isDay(j.closes)) problems.push(`${name}: "closes" is the closing day, written YYYY-MM-DD`); else o.closes = j.closes; }
    if (j.applied) { if (!isDay(j.applied) || j.applied > today()) problems.push(`${name}: "applied" is a day, written YYYY-MM-DD, not later than today`); else o.applied = j.applied; }
    if (j.applyTo) { if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(j.applyTo))) problems.push(`${name}: "applyTo" is the email address the post says to apply to`); else o.applyTo = line(j.applyTo, 120); }
    for (const k of ["from", "contact"]) if (j[k]) o[k] = line(j[k], 120);
    if (j.stageBy) { o.stageBy = line(j.stageBy, 60); o.stageOn = isDay(j.stageOn) ? j.stageOn : today(); }
    else if (o.stage === "closed" && isDay(j.stageOn)) o.stageOn = j.stageOn;
    if (j.post) {
      const p = { text: text(j.post.text, 12000), must: [] }, mids = new Set();
      if (!p.text) problems.push(`${name}: the post needs its text, as saved from the page`);
      for (const m of j.post.must || []) {
        if (!m || !LINE_ID.test(m.id || "") || mids.has(m.id)) { problems.push(`${name}: each must-have has its own short id`); continue; }
        mids.add(m.id); const mt = line(m.text, 200);
        if (!mt) problems.push(`${name}: the must-have ${m.id} has no words`);
        else if (p.text && !p.text.toLowerCase().replace(/\s+/g, " ").includes(mt.toLowerCase())) problems.push(`${name}: the must-have "${mt}" is not word for word in the post. Copy it as the post has it`);
        p.must.push({ id: m.id, text: mt });
      }
      if (p.must.length > 8) problems.push(`${name}: at most 8 must-haves`);
      o.post = p;
      // Which of the must-haves their CV shows, before a CV is tailored. With no "shows", nobody compared it yet.
      if (Array.isArray(j.shows)) o.shows = j.shows.filter((x) => x && mids.has(x.must)).map((x) => ({ must: x.must, from: [...new Set((Array.isArray(x.from) ? x.from : []).map(String).filter((id) => srcIds.has(id)))].slice(0, 6) })).filter((x) => x.from.length);
    }
    const pay = cleanPay(j.pay, name, problems, o.post && o.post.text); if (pay) o.pay = pay;
    if (!o.post && Array.isArray(j.asks) && j.asks.length) o.asks = cleanAsks(j.asks, srcIds, name, problems);
    if (j.why) o.why = line(j.why, 240);
    if (j.memo) { o.memo = text(j.memo, 4000); }
    if (j.cv) {
      if (!o.post) problems.push(`${name}: a tailored CV needs the post it was written for`);
      const c = { made: j.cv.made || new Date().toISOString(), lines: [], letter: [], matches: [] };
      for (const [part, list] of [["cv", j.cv.lines], ["letter", j.cv.letter]]) {
        const ids = new Set();
        for (const ln of list || []) {
          if (!ln || !LINE_ID.test(ln.id || "") || ids.has(ln.id)) { problems.push(`${name}: each ${part === "cv" ? "CV" : "letter"} line has its own short id`); continue; }
          ids.add(ln.id); judged(ln, name, problems);
          const x = { id: ln.id, text: line(ln.text, 400), from: (Array.isArray(ln.from) ? ln.from : []).map(String).slice(0, 6) };
          if (part === "cv") x.section = line(ln.section, 40) || "Experience";
          if (!x.text) problems.push(`${name}: line ${ln.id} has no words`);
          if (ln.hand && ln.hand.by) x.hand = { by: line(ln.hand.by, 60), on: isDay(ln.hand.on) ? ln.hand.on : today() };
          (part === "cv" ? c.lines : c.letter).push(x);
        }
      }
      for (const m of j.cv.matches || []) {
        if (!m || !o.post || !o.post.must.some((x) => x.id === m.must)) { problems.push(`${name}: a match names a must-have the post does not have`); continue; }
        const from = (Array.isArray(m.from) ? m.from : []).map(String).filter((id) => SRC_ID.test(id) && (id[0] === "c" ? l.cv.lines : l.notes).some((x) => x.id === id));
        if (from.length) c.matches.push({ must: m.must, from });
      }
      o.cv = c;
    }
    if (j.asked && j.asked.on) o.asked = { on: j.asked.on, by: line(j.asked.by, 60) };
    if (j.follow && j.follow.on) o.follow = { on: j.follow.on, by: line(j.follow.by, 60) };
    if (j.followedOn && isDay(j.followedOn)) o.followedOn = j.followedOn;
    if (j.pending) o.pending = true;
    l.jobs.push(o);
  }
  // The check on every tailored line, against her CV and notes as they are now.
  for (const j of l.jobs) if (j.cv) for (const [part, list] of [["cv", j.cv.lines], ["letter", j.cv.letter]]) for (const ln of list) ln.check = lineCheck(l, ln, j, part);
  const jobIds = new Set(l.jobs.map((j) => j.id));
  for (const m of g.mail || []) {
    const name = `Mail ${m && m.id ? m.id : "(no id)"}`;
    if (!m || !ID.test(m.id || "") || !uniq("mail:" + m.id)) { problems.push(`${name}: the id must be lower case letters, numbers and hyphens, 3 to 60 long, and used once`); continue; }
    const o = { id: m.id, job: m.job, kind: m.kind, who: line(m.who, 80), subject: line(m.subject, 140), at: m.at, text: line(m.text, 300), from: line(m.from, 80) || "Your Gmail" };
    if (!jobIds.has(o.job)) problems.push(`${name}: "job" names a job on the list`);
    if (!MAIL.includes(o.kind)) problems.push(`${name}: "kind" is one of ${MAIL.join(", ")}`);
    if (!o.at || Number.isNaN(Date.parse(o.at))) problems.push(`${name}: "at" is when it came in, as an ISO time`);
    else if (Date.parse(o.at) > Date.now() + 60000) problems.push(`${name}: "at" is later than now`);
    if (m.asked && m.asked.on) o.asked = { on: m.asked.on, by: line(m.asked.by, 60) };
    if (m.done) o.done = m.done;
    l.mail.push(o);
  }
  l.mail.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  for (const v of g.interviews || []) {
    const name = `Interview ${v && v.id ? v.id : "(no id)"}`;
    if (!v || !ID.test(v.id || "") || !uniq("iv:" + v.id)) { problems.push(`${name}: the id must be lower case letters, numbers and hyphens, 3 to 60 long, and used once`); continue; }
    const o = { id: v.id, job: v.job, at: v.at, kind: v.kind, with: line(v.with, 120), where: line(v.where, 120), from: line(v.from, 80) || "Your Google Calendar", brief: [], prep: text(v.prep, 4000) };
    if (!jobIds.has(o.job)) problems.push(`${name}: "job" names a job on the list`);
    if (!o.at || Number.isNaN(Date.parse(o.at))) problems.push(`${name}: "at" is the start, as an ISO time`);
    if (!MEET.includes(o.kind)) problems.push(`${name}: "kind" is one of ${MEET.join(", ")}`);
    for (const b of v.brief || []) {
      const t = line(b && b.text, 240);
      if (!t || !/^https?:\/\/\S+$/.test(String(b.url || ""))) { problems.push(`${name}: each brief point has its words and the web address it came from`); continue; }
      if (DASH.test(t)) problems.push(`${name}: a brief point uses a dash as a break. Write two sentences instead`);
      o.brief.push({ text: t, url: String(b.url).slice(0, 500), site: line(b.site, 60) || String(b.url).replace(/^https?:\/\/(www\.)?/, "").split("/")[0] });
    }
    if (o.brief.length > 6) problems.push(`${name}: at most 6 brief points`);
    if (v.prepBy) { o.prepBy = line(v.prepBy, 60); o.prepOn = isDay(v.prepOn) ? v.prepOn : today(); }
    l.interviews.push(o);
  }
  l.interviews.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  l.jobs.sort((a, b) => String(a.saved).localeCompare(String(b.saved)));
  return { l, problems, counts: counts(l) };
}

/* ── The numbers and lists the page shows, worked out the same way ── */
const findJob = (l, id) => l.jobs.find((j) => j.id === id) || null;
/** Ready to apply to: saved, its post saved, a tailored CV made, not closed, not already in the chat for an OK. */
export function ready(l, day = today()) {
  return l.jobs.filter((j) => j.stage === "saved" && j.post && j.cv && j.cv.lines.length && !j.asked && !(j.closes && j.closes < day))
    .sort((a, b) => (a.closes || "9999").localeCompare(b.closes || "9999") || String(a.saved).localeCompare(String(b.saved)));
}
export function gaps(j) { return !j || !j.post ? [] : j.post.must.filter((m) => !(j.cv && j.cv.matches.some((x) => x.must === m.id))); }
/** When the employer last said anything, or she last followed up: the day an application went quiet from. */
export function lastWord(l, j) {
  let d = j.applied || localDay(j.saved);
  for (const m of l.mail) if (m.job === j.id && localDay(m.at) > d) d = localDay(m.at);
  if (j.followedOn && j.followedOn > d) d = j.followedOn;
  return d;
}
/** What needs her in the mail: a reply or an invite to answer, a no to close, an application quiet for two weeks. */
export function followUps(l, day = today()) {
  const rows = [];
  for (const m of l.mail) {
    if (m.done) continue;
    const j = findJob(l, m.job); if (!j) continue;
    if (m.kind === "reply" && j.stage !== "closed") rows.push({ kind: "reply", id: m.id, job: j.id, at: m.at, asked: !!m.asked });
    else if (m.kind === "invite" && j.stage !== "closed" && !l.interviews.some((v) => v.job === j.id && Date.parse(v.at) >= Date.parse(m.at))) rows.push({ kind: "invite", id: m.id, job: j.id, at: m.at, asked: !!m.asked });
    else if (m.kind === "rejection" && j.stage !== "closed") rows.push({ kind: "rejection", id: m.id, job: j.id, at: m.at });
  }
  for (const j of l.jobs) {
    if (j.stage !== "applied" || rows.some((r) => r.job === j.id)) continue;
    const from = lastWord(l, j), quiet = between(from, day);
    if (quiet >= QUIET_DAYS) rows.push({ kind: "quiet", id: j.id, job: j.id, days: quiet, since: from, asked: !!(j.follow && localDay(j.follow.on) >= from) });
  }
  const order = { rejection: 0, invite: 1, reply: 2, quiet: 3 };
  return rows.sort((a, b) => order[a.kind] - order[b.kind] || String(b.at || "").localeCompare(String(a.at || "")) || (b.days || 0) - (a.days || 0));
}
export function counts(l, day = today()) {
  const r = ready(l, day), by = {};
  for (const s of STAGES) by[s] = l.jobs.filter((j) => j.stage === s).length;
  const now = Date.now();
  return { ready: r.length, first: r[0] ? r[0].id : null, closes: r[0] ? r[0].closes || null : null, stages: by,
    saved: by.saved, follow: followUps(l, day).length, interviews: l.interviews.filter((v) => Date.parse(v.at) >= now).length,
    gaps: r[0] ? gaps(r[0]).length : 0 };
}

// Writes the hunt. A job closed more than two months ago falls off, with its mail and interviews.
export function commit(l) {
  const from = addDays(today(), -60);
  const gone = new Set(l.jobs.filter((j) => j.stage === "closed" && (j.stageOn || localDay(j.saved)) < from).map((j) => j.id));
  // An opening nobody saved falls off when it closes, or after 30 days. Its link stays known, so it does not come back.
  if (l.search && l.search.matches.length) {
    const old = l.search.matches.filter((m) => (m.closes && m.closes < today()) || localDay(m.found) < addDays(today(), -KEEP_MATCH_DAYS));
    if (old.length) l.search = Object.assign({}, l.search, { matches: l.search.matches.filter((m) => !old.includes(m)), skipped: [...l.search.skipped, ...old.map((m) => m.link)].slice(-KEEP_LINKS) });
  }
  const out = Object.assign({}, l, { updated: new Date().toISOString(), jobs: l.jobs.filter((j) => !gone.has(j.id)), mail: l.mail.filter((m) => !gone.has(m.job)), interviews: l.interviews.filter((v) => !gone.has(v.job)) });
  // The page and the Job Coach both write this file. A save built on an older copy would drop the other one's change.
  let disk = null; try { disk = JSON.parse(fs.readFileSync(FILE, "utf8")).updated || null; } catch { /* no file yet */ }
  if (disk && disk !== (l.updated || null)) throw Object.assign(new Error("The page changed at the same moment. Try again."), { status: 409, changed: true });
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(out, null, 1) + "\n");
  fs.renameSync(tmp, FILE);
  return out;
}

/* ── An agent's write laid over what is on disk now ──
   A stage she set by hand stays hers; prep notes are hers alone; mail they sent for an OK keeps that; an application in
   the chat is left alone. */
// A time with no zone means a different hour to each reader. Checked on the way in, so one saved earlier never blocks a save.
const zoned = (t) => /T.*(Z|[+-]\d\d:?\d\d)$/i.test(String(t));
export function merge(cur, incoming) {
  const kept = [], refused = [], inc = incoming || {}, out = JSON.parse(JSON.stringify(cur));
  if (inc.person) out.person = Object.assign({}, out.person, inc.person);
  for (const g of inc.jobs || []) {
    if (!g || !g.id) { refused.push("a job without an id"); continue; }
    for (const k of Object.keys(g)) if (JUDGE.test(k)) refused.push(`Job ${g.id}: "${k}" is not kept. Job Hunt never scores or rates you, or how well you fit`);
    if (g.memo !== undefined) kept.push(`${g.id}: the notes on a job are theirs. Only they write them`);
    if (g.cv) { refused.push(`Job ${g.id}: a tailored CV goes through tailor, so every line is checked`); continue; }
    const e = out.jobs.find((j) => j.id === g.id);
    if (!e) { const n = Object.assign({ saved: new Date().toISOString(), stage: "saved" }, g); delete n.stageBy; delete n.stageOn; delete n.asked; delete n.follow; delete n.pending; delete n.memo; if (n.stage === "closed") n.stageOn = today(); out.jobs.push(n); continue; }
    // They are about to OK this application, so what it is for and where it goes stay as they saw them.
    const held = e.asked ? ["applyTo", "post", "shows"].filter((k) => g[k] !== undefined) : [];
    if (held.length) kept.push(`${e.id}: in the chat for an OK, so ${held.join(", ")} stayed as it was`);
    for (const k of ["company", "title", "city", "link", "closes", "applyTo", "from", "contact", "post", "applied", "pay", "shows"]) if (g[k] !== undefined && !held.includes(k)) e[k] = g[k];
    // A post read again is compared again: what the CV showed for the old one says nothing about this one.
    if (g.post && !e.asked) { delete e.pending; delete e.asks; if (g.shows === undefined) delete e.shows; }
    if (g.stage && g.stage !== e.stage) {
      if (e.stageBy) kept.push(`${e.id}: kept ${e.stage}, where ${e.stageBy} moved it by hand`);
      else if (e.asked) kept.push(`${e.id}: in the chat for an OK, left as it is`);
      else { e.stage = g.stage; if (g.stage === "closed") e.stageOn = today(); else delete e.stageOn; }
    }
  }
  for (const g of inc.mail || []) {
    if (!g || !g.id) { refused.push("a mail without an id"); continue; }
    if (g.at !== undefined && !zoned(g.at)) { refused.push(`Mail ${g.id}: "at" needs its time zone, like 2026-12-10T09:00:00+02:00`); continue; }
    const e = out.mail.find((m) => m.id === g.id);
    if (!e) { const n = Object.assign({}, g); delete n.asked; delete n.done; out.mail.push(n); continue; }
    for (const k of ["job", "kind", "who", "subject", "at", "text", "from"]) if (g[k] !== undefined) e[k] = g[k];
  }
  for (const g of inc.interviews || []) {
    if (!g || !g.id) { refused.push("an interview without an id"); continue; }
    if (g.at !== undefined && !zoned(g.at)) { refused.push(`Interview ${g.id}: "at" needs its time zone, like 2026-12-10T09:00:00+02:00`); continue; }
    const e = out.interviews.find((v) => v.id === g.id);
    if (g.prep !== undefined) kept.push(`${g.id}: prep notes are hers. Only she writes them`);
    if (!e) { const n = Object.assign({}, g, { prep: "" }); delete n.prepBy; delete n.prepOn; out.interviews.push(n); continue; }
    for (const k of ["job", "at", "kind", "with", "where", "from", "brief"]) if (g[k] !== undefined) e[k] = g[k];
  }
  return { given: out, kept, refused };
}

/** A tailored CV and cover letter for one job. Every line is traced before anything is kept; lines she edited stay hers. */
export function tailor(cur, t, now = new Date().toISOString()) {
  const out = JSON.parse(JSON.stringify(cur)), kept = [], refused = [];
  const j = out.jobs.find((x) => x.id === (t && t.job));
  if (!j) return { refused: ["tailor names a job that is not on the list. Run show to see the ids"] };
  if (!j.post) return { refused: [`Job ${j.id}: save the post first, so the CV is written for what it asks`] };
  if (j.asked) return { refused: [`Job ${j.id}: the application is in the chat for an OK. Leave it, or ask her to take it back first`] };
  for (const k of Object.keys(t)) if (JUDGE.test(k)) refused.push(`"${k}" is not kept. Job Hunt never scores or rates you, or how well you fit`);
  const old = j.cv || { lines: [], letter: [] };
  const next = { made: now, lines: [], letter: [], matches: [] };
  for (const [part, list, key] of [["cv", t.lines, "lines"], ["letter", t.letter, "letter"]]) {
    if (part === "cv" && (!Array.isArray(list) || !list.length)) { refused.push("a tailored CV needs its lines"); continue; }
    for (const ln of list || []) {
      if (!ln || !ln.id) { refused.push(`a ${part === "cv" ? "CV" : "letter"} line without an id`); continue; }
      for (const k of Object.keys(ln)) if (JUDGE.test(k)) refused.push(`Line ${ln.id}: "${k}" is not kept. Job Hunt never scores or rates you`);
      const mine = (old[key] || []).find((x) => x.id === ln.id && x.hand);
      if (mine) { if (ln.text !== mine.text) kept.push(`${part === "cv" ? "CV" : "letter"} line ${ln.id}: kept the words ${mine.hand.by} wrote`); next[key].push(mine); continue; }
      if (DASH.test(String(ln.text || ""))) refused.push(`Line ${ln.id}: uses a dash as a break. Write two sentences instead`);
      const bad = traceProblem(out, { text: String(ln.text || ""), from: ln.from }, j, part);
      if (bad) refused.push(`Line ${ln.id}: ${bad}`);
      const x = { id: ln.id, text: ln.text, from: ln.from };
      if (part === "cv") x.section = ln.section;
      next[key].push(x);
    }
    for (const mine of (old[key] || []).filter((x) => x.hand && !(list || []).some((y) => y && y.id === x.id))) { next[key].push(mine); kept.push(`${part === "cv" ? "CV" : "letter"} line ${mine.id}: kept, ${mine.hand.by} edited it`); }
  }
  for (const m of t.matches || []) {
    if (!m || !j.post.must.some((x) => x.id === m.must)) { refused.push(`a match names "${m && m.must}", which is not a must-have of this post`); continue; }
    const from = Array.isArray(m.from) ? m.from.map(String) : [];
    if (!from.length) { refused.push(`Must-have ${m.must}: a match names the line of your CV behind it. With none, it is a gap`); continue; }
    const bad = from.filter((id) => !SRC_ID.test(id) || !(id[0] === "c" ? out.cv.lines : out.notes).some((x) => x.id === id));
    if (bad.length) { refused.push(`Must-have ${m.must}: names ${bad.join(", ")}, not a line of your CV or notes`); continue; }
    next.matches.push({ must: m.must, from });
  }
  j.cv = next;
  return { given: out, kept, refused, gaps: gaps(j).map((m) => m.text) };
}

/** Her CV and notes from her own files. Lines are numbered in order; tailored lines that named a changed line are listed. */
export function importCv(cur, c) {
  const out = JSON.parse(JSON.stringify(cur));
  out.cv = { from: line(c.from, 120), imported: new Date().toISOString(), lines: (c.lines || []).map((x, i) => ({ id: "c" + (i + 1), section: x && x.section, text: x && x.text })) };
  out.notes = c.notes || !cur.notes.length ? (c.notes || []).map((x, i) => ({ id: "n" + (i + 1), text: x && x.text })) : cur.notes;
  // Lines are numbered anew, so what each job was compared with follows its line by its words. A line that is gone is a gap.
  const key = (x) => line(x && x.text, 400).toLowerCase(), was = {}, now = {};
  for (const x of [...out.cv.lines, ...out.notes]) if (!now[key(x)]) now[key(x)] = x.id;
  for (const x of [...cur.cv.lines, ...cur.notes]) was[x.id] = now[key(x)] || null;
  const move = (from) => (from || []).map((id) => was[id]).filter(Boolean);
  for (const j of out.jobs) {
    for (const x of j.shows || []) x.from = move(x.from); for (const a of j.asks || []) a.from = move(a.from);
    // A tailored line follows its source the same way. One whose source is gone or reworded names none, so it is written again.
    if (j.cv) { for (const x of [...j.cv.lines, ...j.cv.letter]) x.from = [...move(x.from), ...(x.from.includes("post") ? ["post"] : [])]; for (const x of j.cv.matches || []) x.from = move(x.from); }
  }
  for (const m of (out.search || blankSearch()).matches) { m.lines = move(m.lines); for (const a of m.asks || []) a.from = move(a.from); }
  return out;
}

/** The jobs and openings nobody compared with the CV yet, or that a new CV may show more of. */
export function toCompare(l) {
  if (!l.cv.lines.length) return { jobs: [], matches: [] };
  return { jobs: l.jobs.filter((j) => j.stage !== "closed" && j.post && !j.cv && !j.shows).map((j) => j.id), matches: ((l.search || {}).matches || []).filter((m) => !m.asks).map((m) => m.id) };
}
/** What each job or opening asks for beside the CV: { jobs: [{ id, shows }], matches: [{ id, asks, pay }] }. */
export function compare(cur, c) {
  const out = JSON.parse(JSON.stringify(cur)), refused = [], ids = new Set([...out.cv.lines, ...out.notes].map((x) => x.id));
  const known = (from, name) => { for (const id of from || []) if (!ids.has(String(id))) refused.push(`${name}: names ${id}, not a line of the CV or notes`); };
  for (const g of c.jobs || []) {
    const j = out.jobs.find((x) => x.id === (g && g.id));
    if (!j || !j.post) { refused.push(`Job ${g && g.id}: it is not on the list, or its post is not saved yet`); continue; }
    for (const x of g.shows || []) { if (!j.post.must.some((m) => m.id === x.must)) refused.push(`Job ${j.id}: "${x.must}" is not one of its must-haves`); known(x.from, `Job ${j.id}`); }
    j.shows = g.shows || []; if (g.pay !== undefined) j.pay = g.pay;
  }
  for (const g of c.matches || []) {
    const m = (out.search || blankSearch()).matches.find((x) => x.id === (g && g.id));
    if (!m) { refused.push(`Match ${g && g.id}: it is not on the list`); continue; }
    if (!Array.isArray(g.asks) || !g.asks.length) { refused.push(`Match ${m.id}: give "asks", what the post asks for`); continue; }
    for (const a of g.asks) known(a && a.from, `Match ${m.id}`);
    m.asks = g.asks; if (g.pay !== undefined) m.pay = g.pay; if (g.closes) m.closes = g.closes;
  }
  return { given: out, refused };
}

/* ── What she does by hand. Each returns { latest, message } or throws { status, message } ── */
/* ── The example, and the first real run ──
   The cabinet starts on a made-up person: their name and every example item carry [DEMO]. own drops every example item
   and keeps what is the person's: a CV and notes with no [DEMO] in them, and anything they added by hand (a link they
   pasted, say). Then the page shows only their own hunt. */
const tagged = (o) => /\[DEMO\]/.test(JSON.stringify(o || ""));
export const isExample = (l) => /\[DEMO\]/.test((l && l.person && l.person.name) || "");
export function own(cur, name = "") {
  const out = JSON.parse(JSON.stringify(cur));
  const jobs = out.jobs.filter((j) => !tagged(j)), ids = new Set(jobs.map((j) => j.id));
  out.person = { name: line(String(name).replace(/\[DEMO\]/g, ""), 80) };
  out.jobs = jobs;
  out.mail = out.mail.filter((m) => !tagged(m) && ids.has(m.job));
  out.interviews = out.interviews.filter((v) => !tagged(v) && ids.has(v.job));
  // The example CV comes with its notes; a CV of their own (no [DEMO] in it) stays, with theirs.
  if (tagged(out.cv)) { out.cv = { from: "", lines: [] }; out.notes = []; }
  const sr = out.search || blankSearch();
  // What the example person wanted is theirs, not the real person's: the search starts empty, with nothing found yet.
  out.search = { prefs: null, matches: (sr.matches || []).filter((m) => !tagged(m)), skipped: [], log: [] };
  return out;
}
const no = (status, message) => Object.assign(new Error(message), { status });
/** The example as the page shows it, stored on the first save made on it so that save has a hunt to land on. A file
    that is there is never replaced. */
export function keepExample(given) {
  if (fs.existsSync(FILE)) return { latest: current() };
  if (!given || !isExample(given)) throw no(400, "Only the example is kept this way.");
  const built = build(Object.assign({}, given, { sample: true }));
  if (built.problems.length) throw no(409, "The example could not be saved. " + built.problems[0]);
  return { latest: commit(built.l), message: "The example was kept so changes to it save" };
}
export function apply(route, b, by) { try { return change(route, b, by); } catch (e) { if (e.changed) return change(route, b, by); throw e; } }
function change(route, b, by) {
  const cur = current(), who = line(by || "you", 60), now = new Date().toISOString();
  let message;
  if (route === "stage") {
    const j = cur.jobs.find((x) => x.id === b.job);
    if (!j) throw no(404, "That job is not here any more. Reload and try again.");
    if (!STAGES.includes(b.stage)) throw no(400, "A job is saved, applied, interview, offer or closed.");
    if (j.asked && b.stage !== "saved") throw no(409, "This application is in the chat for your OK. Take it back first.");
    if (j.stage === b.stage && j.stageBy) return { latest: cur, note: "unchanged" };
    j.stage = b.stage; j.stageBy = who; j.stageOn = today();
    if (b.stage !== "saved" && !j.applied) j.applied = today();
    message = `${who} moved ${plain(j.company) || "a job"} to ${b.stage}`;
  } else if (route === "line") {
    const j = cur.jobs.find((x) => x.id === b.job);
    if (!j || !j.cv) throw no(404, "That CV is not here any more. Reload and try again.");
    if (j.asked) throw no(409, "This application is in the chat for your OK. Take it back first.");
    const set = b.set && typeof b.set === "object" && !Array.isArray(b.set) ? b.set : null;
    if (!set || !Object.keys(set).length) throw no(400, "Say which line changed.");
    let changed = 0;
    for (const [k, v] of Object.entries(set)) {
      const [part, id] = k.split(":"), list = part === "cv" ? j.cv.lines : part === "letter" ? j.cv.letter : null;
      const ln = list && list.find((x) => x.id === id);
      if (!ln) throw no(404, "That line is not here any more. Reload and try again.");
      const t = line(v, 2000);
      if (!t) throw no(400, "A line needs words. To leave it out, ask the Job Coach for a new version.");
      if (t.length > 400) throw no(400, "A line is at most 400 characters.");
      if (t !== ln.text) { ln.text = t; ln.hand = { by: who, on: today() }; changed++; }
    }
    if (!changed) return { latest: cur, note: "unchanged" };
    message = `${who} edited the CV for ${plain(j.company)}`;
  } else if (route === "prep") {
    const v = cur.interviews.find((x) => x.id === b.id);
    if (!v) throw no(404, "That interview is not here any more. Reload and try again.");
    const t = text(b.text, 9000);
    if (t.length > 4000) throw no(400, "Prep notes are at most 4000 characters.");
    if (t === v.prep) return { latest: cur, note: "unchanged" };
    v.prep = t; v.prepBy = who; v.prepOn = today();
    message = `${who} wrote prep notes`;
  } else if (route === "own") {
    // Their own page from here on: every example item goes, what they added stays.
    if (!isExample(cur)) return { latest: cur, note: "unchanged" };
    const o = own(cur); Object.keys(cur).forEach((k) => delete cur[k]); Object.assign(cur, o); message = `${who} started their own job hunt`;
  } else if (route === "remove") {
    const j = cur.jobs.find((x) => x.id === b.job);
    if (!j) throw no(404, "That job is not here any more. Reload and try again.");
    if (j.stage !== "saved" || j.asked || cur.mail.some((m) => m.job === j.id) || cur.interviews.some((v) => v.job === j.id)) throw no(409, "This one has a history. Move it to Closed instead.");
    cur.jobs = cur.jobs.filter((x) => x !== j); message = `${who} removed ${plain(j.company) || "a job"}`;
  } else if (route === "memo") {
    const j = cur.jobs.find((x) => x.id === b.job);
    if (!j) throw no(404, "That job is not here any more. Reload and try again.");
    const t = text(b.text, 9000);
    if (t.length > 4000) throw no(400, "Notes are at most 4000 characters.");
    if (t === (j.memo || "")) return { latest: cur, note: "unchanged" };
    j.memo = t; message = `${who} wrote notes on ${plain(j.company) || "a job"}`;
  } else if (route === "interview") {
    if (b.remove) {
      const v = cur.interviews.find((x) => x.id === b.remove);
      if (!v) throw no(404, "That interview is not here any more. Reload and try again.");
      if (v.from !== "Added by you") throw no(409, "This one came from your mail or calendar. Change it there.");
      cur.interviews = cur.interviews.filter((x) => x !== v); message = `${who} removed an interview`;
    } else {
      const j = cur.jobs.find((x) => x.id === b.job);
      if (!j) throw no(404, "That job is not here any more. Reload and try again.");
      const t = Date.parse(b.at || "");
      if (Number.isNaN(t)) throw no(400, "Pick the day and the time.");
      if (t < Date.now() - 86400000 || t > Date.now() + 400 * 86400000) throw no(400, "Pick a day from today on.");
      if (!MEET.includes(b.kind)) throw no(400, "Pick video, phone or in person.");
      if (!ID.test(b.id || "") || cur.interviews.some((v) => v.id === b.id)) throw no(400, "The interview needs an id.");
      cur.interviews.push({ id: b.id, job: j.id, at: new Date(t).toISOString(), kind: b.kind, with: b.with, where: b.where, from: "Added by you", brief: [], prep: "" });
      if (j.stage === "saved" || j.stage === "applied") { j.stage = "interview"; j.stageBy = who; j.stageOn = today(); if (!j.applied) j.applied = today(); }
      message = `${who} added an interview`;
    }
  } else if (route === "listing") {
    const url = String(b.url || "").trim(), company = line(b.company, 80);
    if (!url && !company) throw no(400, "Paste the job's web address, or type the company.");
    if (url && (!/^https?:\/\/[^\s/]+\.[^\s]+$/.test(url) || url.length > 500)) throw no(400, "Paste the job's web address, starting with https://");
    if (b.stage && !STAGES.includes(b.stage)) throw no(400, "A job is saved, applied, interview, offer or closed.");
    if (!ID.test(b.id || "")) throw no(400, "The listing needs an id.");
    if (cur.jobs.some((x) => x.id === b.id)) throw no(409, "That listing is already saved.");
    const same = url && cur.jobs.find((x) => x.link && linkKey(x.link) === linkKey(url));
    if (same) throw no(409, `You saved that one already${same.company ? ": " + plain(same.company) : ""}.`);
    const stage = b.stage || "saved", j = { id: b.id, company, title: line(b.title, 100), stage, saved: now, from: "Added by you" };
    if (url) { j.link = url; j.pending = true; }
    if (stage !== "saved") { j.applied = isDay(b.applied) && b.applied <= today() ? b.applied : today(); j.stageBy = who; j.stageOn = today(); }
    cur.jobs.push(j);
    message = company ? `${who} added ${plain(company)}` : `${who} saved a job link`;
  } else if (route === "search-prefs") {
    const p = b.prefs && typeof b.prefs === "object" ? b.prefs : null;
    if (!p || !line(p.roles, 200)) throw no(400, "Say at least one kind of role you want.");
    for (const k of ["roles", "places", "skip"]) if (String(p[k] || "").length > 200) throw no(400, "Keep each answer to 200 characters.");
    const n = Number(p.perWeek || 10);
    if (!Number.isInteger(n) || n < 1 || n > 30) throw no(400, "Matches a week is 1 to 30.");
    cur.search = cur.search || blankSearch();
    cur.search.prefs = { roles: p.roles, places: p.places, remote: p.remote === true, salary: p.salary, level: p.level, skip: p.skip, perWeek: n, by: who, on: today() };
    if (JSON.stringify(p).length > 2000) throw no(400, "Keep it shorter.");
    message = `${who} changed what jobs to look for`;
  } else if (route === "match-back") {
    // Undo, for an opening just skipped or saved.
    const sr = cur.search || (cur.search = blankSearch()), m = b.match;
    if (!m || typeof m !== "object" || sr.matches.some((x) => x.id === m.id)) throw no(409, "That one is on your list already.");
    const j = b.job && cur.jobs.find((x) => x.id === b.job);
    if (b.job && (!j || !j.pending || j.stage !== "saved")) throw no(409, "The Job Coach has read that post already. Move it to Closed instead.");
    if (j) cur.jobs = cur.jobs.filter((x) => x !== j); else if (!sr.skipped.includes(m.link)) throw no(409, "That one was not skipped.");
    sr.skipped = sr.skipped.filter((u) => u !== m.link); sr.matches.push(m); message = `${who} put an opening back`;
  } else if (route === "match-skip" || route === "match-save") {
    const sr = cur.search || blankSearch(), m = sr.matches.find((x) => x.id === b.id);
    if (!m) throw no(404, "That match is not here any more. Reload and try again.");
    sr.matches = sr.matches.filter((x) => x !== m);
    if (route === "match-skip") { sr.skipped.push(m.link); message = `${who} skipped ${plain(m.company)}`; }
    else {
      if (!ID.test(b.job || "")) throw no(400, "The listing needs an id.");
      if (cur.jobs.some((x) => (x.link && linkKey(x.link) === linkKey(m.link)) || x.id === b.job)) throw no(409, "That job is saved already.");
      cur.jobs.push({ id: b.job, company: m.company, title: m.title, city: m.city, link: m.link, stage: "saved", saved: now, from: "Found by the Job Coach", pending: true, ...(m.pay ? { pay: m.pay } : {}), ...(m.asks ? { asks: m.asks } : {}), ...(m.closes ? { closes: m.closes } : {}), ...(m.why ? { why: m.why } : {}) });
      message = `${who} saved ${plain(m.company)} from the job search`;
    }
  } else if (route === "asked") {
    const back = b.back === true;
    if (b.kind === "application") {
      const j = cur.jobs.find((x) => x.id === b.id);
      if (!j) throw no(404, "That job is not here any more. Reload and try again.");
      if (back) { if (!j.asked) throw no(409, "This application is not waiting in the chat."); delete j.asked; message = `${who} took an application back`; }
      else {
        if (j.asked) throw no(409, "This application is already in the chat for your OK.");
        if (j.stage !== "saved" || !j.cv) throw no(409, "Only a saved job with a tailored CV can go for approval.");
        if (!j.applyTo) throw no(409, "The post gives no email to apply to. Apply on their site, then mark it applied.");
        const stale = j.cv.lines.concat(j.cv.letter).filter((x) => !x.hand && x.check && x.check.length);
        if (stale.length) throw no(409, "A line no longer matches your CV. Ask for a new version first.");
        j.asked = { on: now, by: who }; message = `${who} sent an application for approval`;
      }
    } else if (b.kind === "reply") {
      const m = cur.mail.find((x) => x.id === b.id);
      if (!m) throw no(404, "That email is not here any more. Reload and try again.");
      if (m.kind !== "reply" && m.kind !== "invite") throw no(409, "Only a reply or an invite gets an answer from here.");
      if (m.done) throw no(409, "This one is already answered.");
      if (back) { if (!m.asked) throw no(409, "This reply is not waiting in the chat."); delete m.asked; message = `${who} took a reply back`; }
      else { if (m.asked) throw no(409, "This reply is already in the chat for your OK."); m.asked = { on: now, by: who }; message = `${who} asked for a reply draft`; }
    } else if (b.kind === "follow") {
      const j = cur.jobs.find((x) => x.id === b.id);
      if (!j) throw no(404, "That job is not here any more. Reload and try again.");
      const row = followUps(cur).find((r) => r.kind === "quiet" && r.job === j.id);
      if (back) { if (!j.follow) throw no(409, "This follow-up is not waiting in the chat."); delete j.follow; message = `${who} took a follow-up back`; }
      else { if (!row) throw no(409, "This application is not quiet for two weeks."); if (row.asked) throw no(409, "This follow-up is already in the chat for your OK."); j.follow = { on: now, by: who }; message = `${who} asked for a follow-up draft`; }
    } else throw no(400, "That is not something to send for approval.");
  } else throw no(404, "Not found.");
  const built = build(cur);
  if (built.problems.length) throw no(409, "That could not be saved. " + built.problems[0]);
  return { latest: commit(built.l), message };
}

/* ── A tailored CV and letter as plain files for the application, once every line traces ── */
export function exportFiles(l, id, root) {
  const j = l.jobs.find((x) => x.id === id);
  if (!j || !j.cv) return { error: "That job has no tailored CV yet." };
  const stale = j.cv.lines.concat(j.cv.letter).filter((x) => !x.hand && x.check && x.check.length);
  if (stale.length) return { error: "Lines " + stale.map((x) => x.id).join(", ") + " no longer match their CV. Tailor it again first." };
  const name = plain(l.person.name).trim() || "My CV", dir = path.join(root, "applications", j.id), secs = [];
  for (const ln of j.cv.lines) { let s = secs.find((x) => x.name === ln.section); if (!s) secs.push((s = { name: ln.section, lines: [] })); s.lines.push(ln.text); }
  const cv = `# ${name}\n\n` + secs.map((s) => `## ${s.name}\n\n` + s.lines.map((t) => "- " + t).join("\n")).join("\n\n") + "\n";
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "cv.md"), cv);
  const files = [path.join("applications", j.id, "cv.md")];
  if (j.cv.letter.length) { fs.writeFileSync(path.join(dir, "cover-letter.md"), j.cv.letter.map((x) => x.text).join("\n\n") + "\n"); files.push(path.join("applications", j.id, "cover-letter.md")); }
  return { files };
}

/* ── The Job Coach's commands. Every one prints JSON ── */
const readArg = (v) => (v && v.startsWith("@") ? fs.readFileSync(path.resolve(v.slice(1)), "utf8") : v);
const out = (o) => console.log(JSON.stringify(o, null, 1));
const fail = (msg, more) => { out(Object.assign({ ok: false, error: msg }, more || {})); process.exitCode = 1; };
const json = (v, shape) => { try { const j = JSON.parse(readArg(v || "")); if (!j || typeof j !== "object") throw 0; return j; } catch { return fail("Give it as JSON: " + shape), null; } };
const USAGE = 'Commands: show, own ["Their name"], sources, counts, trace "<line>" --from c1,n2 [--job <id> --letter], check @hunt.json, save @hunt.json, tailor @cv.json, import-cv @cv.json, export <job>, applied <job>, replied <mail>, followed <job>, matches @matches.json, compare @compare.json';

//   matches @matches.json        openings found for their search: { matches: [{ id, company, title, city, link, source, asks, pay, closes, why }] }
//   compare @compare.json        what each job asks for beside the CV: { jobs: [{ id, shows }], matches: [{ id, asks, pay }] }
//   show                         what needs her: jobs by stage, ready to apply to, follow-ups, interviews; what is hers
//   own ["Their name"]           the first real run: drops every example item, keeps their own CV and hand-added jobs
//   sources                      her CV lines and notes, with ids (c1, n1 ...). Every tailored line names these
//   counts                       the numbers the page shows
//   trace "<line>" --from c1,c2  would this line stand? Add --job <id> --letter for a letter line that names "post"
//   check @hunt.json             would save accept it? Writes nothing
//   save @hunt.json              add or update { person, jobs, mail, interviews }: posts, stages, replies, briefs
//   tailor @cv.json              a tailored CV and letter: { job, lines: [{ id, section, text, from }], letter, matches }
//   import-cv @cv.json           her CV and notes from her files: { from, lines: [{ section, text }], notes: [{ text }] }
//   export <job>                 writes applications/<job>/cv.md and cover-letter.md for the application email
//   applied <job>                after they OK'd it in the chat and the application went out
//   replied <mail>               after they OK'd the reply in the chat and it went out
//   followed <job>               after they OK'd the follow-up in the chat and it went out
export function cli(argv) { try { run(argv); } catch (e) { if (!e.changed) throw e; fail("Nothing was saved: they changed something on the page at the same moment. Run the same command again."); } }
function run(argv) {
  const [cmd, ...rest] = argv;
  const cur = current(), opt = (n) => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : null; };
  const save = (given, extra) => { const b = build(given); if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems }); commit(b.l); out(Object.assign({ ok: true, saved: true }, extra || {}, { counts: b.counts })); };
  if (cmd === "show") {
    const d = today();
    return out({ ok: true, today: d, example: isExample(cur), person: cur.person,
      jobs: cur.jobs.map((j) => Object.assign({}, j, { post: j.post ? { must: j.post.must, chars: j.post.text.length } : null, gaps: gaps(j).map((m) => m.id), lastWord: lastWord(cur, j) })),
      waiting: { cv: cur.cv.waiting || null, links: cur.jobs.filter((j) => j.pending && j.link).map((j) => ({ id: j.id, link: j.link })), compare: toCompare(cur) },
      ready: ready(cur).map((j) => j.id), followUps: followUps(cur), interviews: cur.interviews.filter((v) => Date.parse(v.at) >= Date.now()),
      search: { prefs: (cur.search || {}).prefs || null, room: room(cur), known: [...cur.jobs.map((j) => j.link), ...((cur.search || {}).matches || []).map((m) => m.link), ...((cur.search || {}).skipped || []).slice(-300)].filter(Boolean) },
      note: (isExample(cur) ? "This is the made-up example. Run own first: it drops every example item, then add only what you found. " : "") + "A stage under stageBy, a line under hand, prep notes, and anything asked are theirs. The helper keeps them." });
  }
  if (cmd === "own") {
    if (!isExample(cur)) return out({ ok: true, saved: false, note: "The hunt is already the person's own. Nothing was dropped." });
    return save(own(cur, rest.join(" ")), { note: "Every example item is gone. Their own CV and the jobs they added stay. Add only what you found in connected services, their own files or your own web search." });
  }
  if (cmd === "sources") return out({ ok: true, cv: cur.cv, notes: cur.notes });
  if (cmd === "matches") {
    const inc = json(rest[0], 'matches @hunt/data/.work/matches.json, shaped { "matches": [{ id, company, title, city, link, source, asks, pay, closes, why }] }'); if (!inc) return;
    const sr = cur.search || blankSearch();
    if (!sr.prefs) return fail("They have not said what jobs to look for yet. Nothing was saved.");
    const known = new Set([...cur.jobs.map((j) => j.link), ...sr.matches.map((m) => m.link), ...sr.skipped].filter(Boolean).map(linkKey)), skip = sr.prefs.skip.toLowerCase().split(/\s*,\s*/).filter(Boolean);
    // Checked on the way in only, so a match saved before these rules never blocks a later save.
    const words = (inc.matches || []).flatMap((m) => [/\b[cn]\d{1,3}\b/.test(String((m && m.why) || "")) ? `Match ${m.id}: "why" is read by them: say what their CV shows in words, never line ids like c4 (those go in "lines")` : null, String((m && m.city) || "").length > 60 ? `Match ${m.id}: "city" is the place in a few words, like "Tel Aviv" or "Remote"` : null]).filter(Boolean);
    for (const m of inc.matches || []) if (cur.cv.lines.length && !(m && Array.isArray(m.asks) && m.asks.length)) words.push(`Match ${m && m.id}: give "asks", what the post asks for, each { text, from: [the CV line ids that show it, or none] }. The map is drawn from it`);
    for (const m of inc.matches || []) if (m && notOneListing(m.link)) words.push(`Match ${m.id}: "link" opens a homepage or a search, not this job. Give the address of its own listing`);
    if (words.length) return fail("Nothing was saved.", { problems: words });
    let left = room(cur), added = 0; const passed = [];
    for (const m of inc.matches || []) {
      const why = !m || !m.link ? "no link" : known.has(linkKey(m.link)) ? "already saved, matched or skipped" : skip.some((c) => String(m.company || "").toLowerCase().includes(c)) ? "a company they skip" : !left ? "over the number a week they chose" : null;
      if (why) { passed.push(`${(m && m.company) || "?"}: ${why}`); continue; }
      sr.matches.push(Object.assign({}, m, { found: new Date().toISOString() })); sr.log.push(today()); known.add(linkKey(m.link)); left--; added++;
    }
    cur.search = sr;
    return save(cur, { added, passed, room: left });
  }
  if (cmd === "compare") {
    const inc = json(rest[0], 'compare @hunt/data/.work/compare.json, shaped { "jobs": [{ id, shows: [{ must, from }] }], "matches": [{ id, asks: [{ text, from }], pay }] }'); if (!inc) return;
    const c = compare(cur, inc);
    if (c.refused.length) return fail("Nothing was saved.", { problems: c.refused });
    return save(c.given, { left: toCompare(build(c.given).l) });
  }
  if (cmd === "counts") return out(Object.assign({ ok: true }, counts(cur)));
  if (cmd === "trace") {
    const t = rest[0], from = String(opt("--from") || "").split(",").map((s) => s.trim()).filter(Boolean), j = opt("--job") ? cur.jobs.find((x) => x.id === opt("--job")) : null;
    if (!t || t.startsWith("--")) return fail('Give the line in quotes: trace "<line>" --from c1,c2');
    const bad = traceProblem(cur, { text: t, from }, j, rest.includes("--letter") ? "letter" : "cv");
    return bad ? fail("This line " + bad + ".") : out({ ok: true, trace: "every fact is in " + from.filter((x) => x !== "post").join(", ") });
  }
  if (cmd === "check" || cmd === "save") {
    const inc = json(rest[0], cmd + " @hunt.json, shaped { person, jobs, mail, interviews }"); if (!inc) return;
    if (inc.cv || inc.notes) return fail("Their CV and notes come in through import-cv; a tailored CV through tailor.");
    const m = merge(cur, inc);
    if (m.refused.length) return fail("Nothing was saved.", { problems: m.refused });
    const b = build(m.given);
    if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    if (cmd === "save") commit(b.l);
    return out({ ok: true, saved: cmd === "save", kept: m.kept, counts: b.counts });
  }
  if (cmd === "tailor") {
    const inc = json(rest[0], "tailor @cv.json, shaped { job, lines, letter, matches }"); if (!inc) return;
    const t = tailor(cur, inc);
    if (t.refused.length) return fail("Nothing was saved.", { problems: t.refused });
    return save(t.given, { kept: t.kept, gaps: t.gaps });
  }
  if (cmd === "import-cv") {
    const inc = json(rest[0], 'import-cv @cv.json, shaped { "from": "...", "lines": [{ section, text }], "notes": [{ text }] }'); if (!inc) return;
    if (!Array.isArray(inc.lines) || !inc.lines.length) return fail('Give their CV as { "lines": [{ section, text }] }, one line per bullet or heading line');
    const given = importCv(cur, inc), b = build(given);
    if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    commit(b.l);
    const redo = b.l.jobs.filter((j) => j.cv && j.cv.lines.concat(j.cv.letter).some((x) => !x.hand && x.check.length)).map((j) => j.id);
    return out({ ok: true, saved: true, lines: b.l.cv.lines.length, notes: b.l.notes.length, redo, compare: { jobs: b.l.jobs.filter((j) => j.stage !== "closed" && j.post && !j.cv).map((j) => j.id), matches: b.l.search.matches.map((m) => m.id) } });
  }
  if (cmd === "export") {
    const r = exportFiles(cur, rest[0], path.dirname(appDir));
    return r.error ? fail(r.error) : out({ ok: true, files: r.files });
  }
  if (cmd === "applied" || cmd === "followed") {
    const j = cur.jobs.find((x) => x.id === rest[0]);
    if (!j) return fail("No job has the id " + rest[0] + ". Run show to see the ids.");
    if (cmd === "applied") {
      if (!j.asked && j.stage !== "saved") return fail("That job is past the saved stage already. Nothing was changed.");
      delete j.asked; j.stage = "applied"; j.applied = today();
    } else {
      if (j.stage !== "applied") return fail("Only a job they applied to gets a follow-up. Nothing was changed.");
      delete j.follow; j.followedOn = today();
    }
    return save(cur, { job: j.id });
  }
  if (cmd === "replied") {
    const m = cur.mail.find((x) => x.id === rest[0]);
    if (!m) return fail("No mail has the id " + rest[0] + ". Run show to see the ids.");
    if (m.done) return fail("That one is marked answered already. Nothing was changed.");
    delete m.asked; m.done = new Date().toISOString();
    return save(cur, { mail: m.id });
  }
  fail(USAGE);
}
