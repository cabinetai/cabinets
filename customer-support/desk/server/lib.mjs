// Customer support: the helper. One file holds everything the desk knows, desk/data/support.json: the tickets with
// their messages, drafts and escalations, the customers and their orders, the saved answers and help articles, what
// keeps coming back, the rules, reply targets and support hours, and past weeks' numbers.
// The page's server (main.mjs) and the agents' door (desk/desk.mjs) both write through here, so they never disagree.
// The sums live in core.js, shared with the page.
//
// Three rules that matter:
// - What the owner did by hand (an approval, an edited draft, a decision, a status, an assignee, a note, a tag, a
//   snooze, a VIP, customer notes) is kept when an agent saves. Only the owner changes it.
// - The Customer Manager never drafts money or a promise: a patch that gives a draft to an escalated ticket, or a draft
//   that offers a refund, a discount, credit or anything free, is refused or left out.
// - Nothing here sends. An email goes out only from a SEND_EMAIL card the owner approves in the chat (`card <id>`
//   prints it, and only for a reply the owner approved on the page); a WhatsApp reply is copied by the owner.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "./core.js";

export const C = globalThis.SupportCore;
const fromEnv = process.env.CABINET_APP_DIR;
export const appDir = fromEnv && path.isAbsolute(fromEnv) ? fromEnv : path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const root = path.dirname(appDir);
export const dataDir = path.join(appDir, "data");
export const FILE = path.join(dataDir, "support.json");
const UNDO = path.join(dataDir, ".undo.json");
const { DAY, CHANNELS, STATUSES, PRIORITIES, ESC_KINDS, SCORES } = C;

export const one = (v, max = 200) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
// Our own words never use a dash as a sentence break.
export const plainDash = (s) => String(s || "").replace(/\s*[\u2013\u2014]\s*/g, ", ").replace(/ - /g, ", ");
export const text = (v, max = 4000) => String(v == null ? "" : v).replace(/\r/g, "").trim().slice(0, max);
const line = (v, max = 300) => plainDash(one(v, max));
export const slug = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/\[[^\]]*\]/g, " ").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
const num = (v) => (v === "" || v == null ? NaN : Number(String(v).replace(/[$,%\s]/g, "")));
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const TID = /^[A-Za-z0-9._:-]{1,60}$/;
const today = (now) => C.dayOf(now.getTime());
const firstName = (n) => String(n || "").split(" ")[0] || "there";
// Words a draft of the Customer Manager's never carries: money and promises are the owner's.
export const MONEY = /\b(refund(s|ed)?|money back|reimburs\w*|discount\w*|store credit|credit note|compensat\w*|for free|free of charge|on the house|we promise|i promise|guarantee\w*)\b/i;

export function current() {
  try { const d = JSON.parse(fs.readFileSync(FILE, "utf8")); return d && Array.isArray(d.tickets) ? d : null; } catch { return null; }
}
/** True when support.json is there but cannot be read (half-written, cut short, not JSON). A save over it would lose
    what it held, so the page's server and the helper refuse every change until it is put right. */
export function damaged() { return fs.existsSync(FILE) && !current(); }
export const DAMAGED = "The saved Customer support file (desk/data/support.json) cannot be read, so nothing was changed and the file was left as it is.";

// ── The example and the person's own records are never mixed. The file is the example's when its business carries
// the [DEMO] tag. ──
export const isExample = (d) => C.isExample(d);
function shipped() {
  try {
    const t = fs.readFileSync(path.join(appDir, "sample.js"), "utf8");
    return JSON.parse(t.slice(t.indexOf("{", t.indexOf("SUPPORT_SAMPLE")), t.lastIndexOf("}") + 1));
  } catch { return null; }
}
/** The example as the page shows it today (moved so its today is today), tagged [DEMO]. */
export function exampleNow(now = new Date()) {
  const x = shipped(); if (!x) return null;
  const d = C.shift(x, C.daysBetween(x.anchor, today(now)));
  d.business = "[DEMO] " + d.business; delete d.anchor;
  return d;
}
/** The person's own records out of a file that still holds the example: an empty desk, plus the saved answers and
    rules the person added by hand. Null when the file holds no example. */
export function ownedOf(d) {
  if (!d || !isExample(d)) return null;
  const out = C.empty();
  out.answers = (d.answers || []).filter((a) => a.by === "you");
  out.rules = [...out.rules, ...(d.rules || []).filter((r) => r.by === "you")];
  return out;
}
/** True when a desk holds something of the person's own: a ticket, a customer, a saved answer, an article or a rule
    they added. Until it does, a round writes no file, so the page keeps showing the example instead of an empty desk. */
export function holdsRecords(d) {
  if (!d) return false;
  return ["tickets", "customers", "answers", "articles"].some((k) => Array.isArray(d[k]) && d[k].length > 0) || (d.rules || []).some((r) => r && r.by === "you");
}
export const NOTHING_YET = "Nothing of the person's own came in yet, so no desk file was written and the page keeps showing the example. That is right: do not save anything else to make a file. The round's lines in desk/data/reading.json show it ran.";
/** Keeps a copy of a file that holds the example (desk/data/.work/example-kept.json), once. */
export function keepExample(d) {
  const dir = path.join(dataDir, ".work"), f = path.join(dir, "example-kept.json");
  fs.mkdirSync(dir, { recursive: true }); if (!fs.existsSync(f)) fs.writeFileSync(f, JSON.stringify(d, null, 2) + "\n");
}

// ── Checking a whole file. Writes nothing. Every problem is a sentence an agent can act on. ──
export function build(given, now = new Date()) {
  const problems = [], g = given || {}, d = {}, say = (m) => problems.push(m);
  const later = C.addDays(today(now), 1);
  const day = (v, at, k) => { if (v == null || v === "") return undefined; if (!DAY.test(String(v))) { say(`${at}: ${k} must be a day like 2026-12-15`); return undefined; } return String(v); };
  const time = (v, at, k, opt = true) => {
    if (v == null || v === "") { if (!opt) say(`${at}: ${k} is missing (a time like 2026-12-15T09:40)`); return undefined; }
    const s = C.normTime(v); if (!s) { say(`${at}: ${k} must be a time like 2026-12-15T09:40`); return undefined; }
    if (s.slice(0, 10) > later) { say(`${at}: ${k} is in the future`); return undefined; }
    return s;
  };
  const n = (v, at, k) => { if (v == null || v === "") return null; const x = num(v); if (!isFinite(x) || x < 0) { say(`${at}: ${k} must be a number of 0 or more`); return null; } return Math.round(x * 100) / 100; };
  const uniq = (list, kind) => { const seen = new Set(); for (const v of list) { if (seen.has(v.id)) say(`two ${kind} share the id ${v.id}`); seen.add(v.id); } };
  const from = (r, o) => { const via = slug(r && r.via), file = one(r && r.file, 200), src = line(r && r.src, 160); if (via) o.via = via; if (file) o.file = file; if (src) o.src = src; };

  for (const [k, max] of [["business", 120], ["about", 200], ["signoff", 120], ["owner", 80]]) { const v = one(g[k], max); if (v) d[k] = v; }
  if (isExample(g)) {
    if (/^\d\d:\d\d$/.test(String(g.now || ""))) d.now = g.now;
    if (g.connected && typeof g.connected === "object") d.connected = { gmail: !!g.connected.gmail, whatsapp: !!g.connected.whatsapp, shopify: !!g.connected.shopify };
  }

  d.team = [];
  for (const m of g.team || []) { const o = { id: slug(m && (m.id || m.name)), name: one(m && m.name, 60), role: one(m && m.role, 60) || "Teammate" }; if (!o.id || !o.name) { say("every teammate needs an id and a name"); continue; } d.team.push(o); }
  uniq(d.team, "teammates");
  const team = new Set(d.team.map((m) => m.id));
  if (g.me && team.has(slug(g.me))) d.me = slug(g.me);

  if (Array.isArray(g.hours) && g.hours.length === 7) d.hours = g.hours.map((h, i) => { if (h == null) return null; if (Array.isArray(h) && h.length === 2 && h.every((x) => Number.isInteger(+x) && +x >= 0 && +x <= 1440) && +h[0] < +h[1]) return [+h[0], +h[1]]; say(`hours for day ${i} (0 is Sunday) must be null or [open, close] in minutes from midnight`); return null; });
  else { if (g.hours != null) say("hours must list 7 days, Sunday first"); d.hours = C.clone(C.HOURS); }
  d.targets = {};
  for (const p of PRIORITIES) { const t = (g.targets || {})[p] || {}, o = {}; for (const k of ["first", "resolve"]) { const x = num(t[k]); if (isFinite(x) && x > 0 && x <= 20160) o[k] = Math.round(x); else { if (t[k] != null) say(`targets.${p}.${k} must be minutes above 0`); o[k] = C.TARGETS[p][k]; } } d.targets[p] = o; }

  d.rules = [];
  for (const r of g.rules || []) { const o = { id: one(r && r.id, 60) || slug(r && r.text), text: line(r && r.text, 200), on: !(r && r.on === false), hits: n(r && r.hits, "rule", "hits") || 0 }; if (!o.text) { say("every rule needs its words"); continue; } if (r.by === "you") o.by = "you"; d.rules.push(o); }
  uniq(d.rules, "rules");

  d.answers = [];
  for (const a of g.answers || []) {
    const at = `saved answer ${(a && a.id) || "(no id)"}`, o = { id: slug(a && (a.id || a.title)), title: line(a && a.title, 120), topic: line(a && a.topic, 60) || "Any", used: n(a && a.used, at, "used") || 0, text: text(a && a.text, 3000) };
    if (!o.id || !o.title || !o.text) { say(`${at}: every saved answer needs an id, a title and its text`); continue; }
    if (a.status === "draft") o.status = "draft"; if (a.by === "you") o.by = "you"; if (a.from) o.from = line(a.from, 160);
    d.answers.push(o);
  }
  uniq(d.answers, "saved answers");
  d.articles = [];
  for (const a of g.articles || []) {
    const at = `article ${(a && a.id) || "(no id)"}`, o = { id: slug(a && (a.id || a.title)), title: line(a && a.title, 160), type: line(a && a.type, 40) || "FAQ", status: a && a.status === "published" ? "published" : "draft", review: day(a && a.review, at, "review") || null, from: (Array.isArray(a && a.from) ? a.from : []).map((x) => one(x, 60)).filter(Boolean), by: line(a && a.by, 160) || "Customer Manager", body: (Array.isArray(a && a.body) ? a.body : String((a && a.body) || "").split(/\n+/)).map((p) => line(p, 1000)).filter(Boolean) };
    if (!o.id || !o.title || !o.body.length) { say(`${at}: every article needs an id, a title and a body`); continue; }
    if (o.status === "draft") o.review = null;
    d.articles.push(o);
  }
  uniq(d.articles, "articles");
  const hasSrc = (s) => { const m = /^([ak]):(.+)$/.exec(String(s || "")); return !m || (m[1] === "a" ? d.answers : d.articles).some((x) => x.id === m[2]); };
  d.topics = [];
  for (const x of g.topics || []) { const o = { name: line(x && x.name, 80), n: n(x && x.n, "topic", "n") || 0, cov: x && x.cov ? one(x.cov, 80) : null }; if (!o.name) { say("every topic needs a name"); continue; } if (o.cov && (!/^[ak]:/.test(o.cov) || !hasSrc(o.cov))) { say(`topic ${o.name}: cov "${o.cov}" is not a saved answer (a:<id>) or an article (k:<id>)`); o.cov = null; } if (x.asked) o.asked = true; d.topics.push(o); }
  d.topics.sort((a, b) => b.n - a.n);
  d.weeks = [];
  for (const w of g.weeks || []) { const at = "week " + ((w && w.d) || "(no day)"), o = { d: day(w && w.d, at, "d") }; if (!o.d) { say(`${at}: d, the week's Monday, is missing`); continue; } for (const k of ["n", "email", "wa", "first", "res", "breach", "good", "rated", "soFar", "soFarWd"]) { const v = n(w[k], at, k); if (!/^soFar/.test(k) || v != null) o[k] = v; } if (o.n == null) say(`${at}: n, the tickets that week, is missing`); d.weeks.push(o); }
  d.weeks.sort((a, b) => a.d.localeCompare(b.d));

  d.customers = [];
  for (const c of g.customers || []) {
    const at = `customer ${(c && c.id) || "(no id)"}`, o = { id: slug(c && (c.id || c.name)), name: one(c && c.name, 80) };
    if (!o.id || !o.name) { say("every customer needs an id and a name"); continue; }
    if (c.email) { const e = one(c.email, 120).toLowerCase(); if (EMAIL.test(e)) o.email = e; else say(`${at}: "${e}" is not an email address`); }
    if (c.phone) o.phone = one(c.phone, 40);
    const s = day(c.since, at, "since"); if (s) o.since = s;
    o.orders = [];
    for (const r of c.orders || []) { const x = { no: one(r && r.no, 30), items: line(r && r.items, 200) || "Not in notes", amount: n(r && r.amount, at, "order amount"), state: line(r && r.state, 40) || "Not in notes" }; if (!x.no) { say(`${at}: every order needs its number (no)`); continue; } const od = day(r.d, at, "order d"); if (od) x.d = od; const sh = day(r.shipped, at, "order shipped"); if (sh) x.shipped = sh; if (r.track) x.track = one(r.track, 60); if (r.flag) x.flag = line(r.flag, 120); o.orders.push(x); }
    o.notes = text(c.notes, 2000); if (c.vip) o.vip = true; if (c.hand && typeof c.hand === "object") o.hand = c.hand;
    from(c, o); d.customers.push(o);
  }
  uniq(d.customers, "customers");
  const custs = new Set(d.customers.map((c) => c.id));

  d.tickets = [];
  for (const t of g.tickets || []) {
    const id = one(t && t.id, 60), at = `ticket ${id || "(no id)"}`;
    if (!TID.test(id)) { say(`${at}: every ticket needs an id of letters, digits, dots and dashes`); continue; }
    const o = { id, c: slug(t.c), ch: t.ch, subj: line(t.subj, 160), st: STATUSES.includes(t.st) ? t.st : "open", pri: PRIORITIES.includes(t.pri) ? t.pri : "normal" };
    if (!custs.has(o.c)) say(`${at}: c "${t.c}" is not one of the customers: add the customer too`);
    if (!CHANNELS.includes(o.ch)) say(`${at}: ch must be email or wa`);
    if (!o.subj) say(`${at}: subj, what it is about in a few words, is missing`);
    const sa = time(t.stAt, at, "stAt"); if (sa) o.stAt = sa;
    if (t.why) o.why = line(t.why, 200);
    o.tags = [...new Set((Array.isArray(t.tags) ? t.tags : []).map((x) => one(x, 30).toLowerCase()).filter(Boolean))];
    o.who = t.who ? slug(t.who) : null; if (o.who && !team.has(o.who)) { say(`${at}: who "${t.who}" is not on the team (${[...team].join(", ") || "none yet"})`); o.who = null; }
    if (t.sum) o.sum = line(t.sum, 400);
    o.msgs = [];
    for (const m of Array.isArray(t.msgs) ? t.msgs : []) {
      const [f, w, x, ex] = Array.isArray(m) ? m : [m && m.from, m && m.at, m && m.text, m && m.extra];
      if (!["them", "us", "note"].includes(f)) { say(`${at}: a message's sender must be them, us or note`); continue; }
      const tm = time(w, `${at}: a message`, "its time", false), tx = text(x, 6000); if (!tm || !tx) { if (!tx) say(`${at}: a message has no words`); continue; }
      const e = {}; if (ex && typeof ex === "object") { if (CHANNELS.includes(ex.ch)) e.ch = ex.ch; if (ex.by) e.by = slug(ex.by); if (ex.en) e.en = text(ex.en, 4000); if (ex.file) e.file = one(ex.file, 200); }
      o.msgs.push(Object.keys(e).length ? [f, tm, tx, e] : [f, tm, tx]);
    }
    o.msgs.sort((a, b) => a[1].localeCompare(b[1]));
    if (!o.msgs.length) say(`${at}: msgs, the conversation, is empty`);
    if (t.esc) { const e = t.esc, x = { kind: ESC_KINDS.includes(e.kind) ? e.kind : "other", reason: line(e.reason, 400) }; if (!x.reason) say(`${at}: an escalation needs its reason in one sentence`); const a = n(e.amount, at, "esc.amount"); if (a != null) x.amount = a; if (e.decision) { x.decision = line(e.decision, 160); const da = time(e.at, at, "esc.at"); if (da) x.at = da; } if (e.replied) x.replied = true; o.esc = x; }
    if (t.nod) o.nod = line(t.nod, 300);
    if (t.draft && typeof t.draft === "object" && (t.draft.text || t.draft.orig != null)) {
      const r = t.draft, x = { text: text(r.text, 6000), src: one(r.src, 120) || "typed" };
      if (!/^(typed|[akofn]:.+)$/.test(x.src)) say(`${at}: draft.src must be a:<saved answer id>, k:<article id>, o:<order number>, f:<file name>, n:<why> or typed`);
      else if (!hasSrc(x.src)) say(`${at}: draft.src ${x.src} is not one of the saved answers or articles`);
      if (r.via) { x.via = one(r.via, 120); if (!hasSrc(x.via)) say(`${at}: draft.via ${x.via} is not one of the saved answers or articles`); }
      if (Array.isArray(r.ins) && r.ins.length) x.ins = r.ins.map((s) => one(s, 120)).filter(hasSrc);
      for (const k of ["notes", "round", "en"]) if (r[k]) x[k] = k === "en" ? text(r[k], 6000) : line(r[k], 300);
      if (r.nudge) x.nudge = true; if (r.orig != null) x.orig = text(r.orig, 6000);
      o.draft = x;
    }
    if (t.dup) o.dup = line(t.dup, 300); if (t.lang) o.lang = one(t.lang, 30);
    const sz = day(t.snooze, at, "snooze"); if (sz) o.snooze = sz;
    if (t.fromSrc) o.fromSrc = one(t.fromSrc, 120);
    if (t.rating) { const r = t.rating, x = { score: SCORES.includes(r.score) ? r.score : null, at: time(r.at, at, "rating.at", false) }; if (!x.score) say(`${at}: rating.score must be good, okay or bad`); if (r.text) x.text = line(r.text, 300); else x.text = ""; if (x.score && x.at) o.rating = x; }
    if (["draft", "approved", "sent"].includes(t.survey)) o.survey = t.survey;
    for (const k of ["card", "rcard"]) if (t[k] && typeof t[k] === "object") { const r = t[k], x = { to: one(r.to, 120).toLowerCase(), subject: one(r.subject, 200), text: text(r.text, 6000), at: time(r.at, at, `${k}.at`) || C.stamp(now.getTime()) }; if (!EMAIL.test(x.to)) say(`${at}: ${k}.to is not an email address`); if (r.asked) x.asked = one(r.asked, 40); o[k] = x; }
    if (t.copied) { o.copied = text(t.copied, 6000); const ca = time(t.copiedAt, at, "copiedAt"); if (ca) o.copiedAt = ca; }
    if (t.asked) o.asked = true;
    if (t.hand && typeof t.hand === "object") o.hand = Object.fromEntries(Object.entries(t.hand).filter(([, v]) => typeof v === "string"));
    from(t, o); if (!o.via && !o.file) o.via = o.ch === "wa" ? "whatsapp" : "gmail";
    d.tickets.push(o);
  }
  uniq(d.tickets, "tickets");
  for (const a of d.articles) a.from = a.from.filter((x) => d.tickets.some((t) => t.id === x) || /^T-|^g-|^w-/.test(x));

  const ra = time(g.roundAt, "roundAt", "roundAt"); if (ra) d.roundAt = ra;
  if (C.TIME.test(String(g.readAt || ""))) d.readAt = String(g.readAt);
  if (C.TIME.test(String(g.at || ""))) d.at = String(g.at);
  return { d, problems };
}

/** Writes the file. prev: the file before a change made on the page, kept once so Undo can put it back. */
export function commit(d, now = new Date(), prev = null) {
  d.at = now.toISOString();
  fs.mkdirSync(dataDir, { recursive: true });
  const tmp = FILE + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(d, null, 2) + "\n"); fs.renameSync(tmp, FILE);
  try { if (prev) fs.writeFileSync(UNDO, JSON.stringify({ at: d.at, prev })); else fs.rmSync(UNDO, { force: true }); } catch { /* Undo is a convenience */ }
  return d;
}
/** Undo of the page's last change, only while nothing was saved after it. */
export function undo(cur, at) {
  let u = null; try { u = JSON.parse(fs.readFileSync(UNDO, "utf8")); } catch { /* none kept */ }
  if (!u || !cur || u.at !== at || cur.at !== at) return { error: "Something changed since, so that cannot be undone now.", code: 409 };
  return { next: u.prev, message: "Undone", undoable: false };
}

// ── An agent's patch laid over the file. Lists are matched by their id; what the owner did by hand stays. ──
const sameMsg = (a, b) => a[0] === b[0] && a[1] === b[1] && String(a[2]).trim() === String(b[2]).trim();
export function merge(cur, patch, now = new Date()) {
  const next = C.clone(cur || C.empty()), kept = [], p = patch || {};
  for (const k of ["business", "about", "signoff", "owner"]) if (p[k] != null) next[k] = p[k];
  if (Array.isArray(p.team)) for (const m of p.team) { if (!m) continue; const id = slug(m.id || m.name), i = (next.team = next.team || []).findIndex((x) => x.id === id); if (i < 0) next.team.push({ ...m, id }); else next.team[i] = { ...next.team[i], ...m, id }; }
  if (p.me) next.me = p.me;
  for (const k of ["hours", "targets"]) if (p[k] != null) kept.push(`${k}: only the owner changes them, on the Rules screen`);
  if (Array.isArray(p.rules)) for (const r of p.rules) { const x = r && (next.rules || []).find((y) => y.id === r.id); if (x && r.hits != null) x.hits = r.hits; else if (r) kept.push(`rule ${r.id || r.text}: only the owner adds or changes rules; give hits only`); }
  // customers: what the owner wrote (notes, VIP) stays
  for (const raw of Array.isArray(p.customers) ? p.customers : []) {
    if (!raw || typeof raw !== "object") continue;
    const id = slug(raw.id || raw.name), list = (next.customers = next.customers || []), i = list.findIndex((c) => c.id === id);
    if (i < 0) { const f = { ...raw, id }; delete f.hand; list.push(f); continue; }
    const old = list[i], m = { ...old, ...raw, id };
    for (const h of ["notes", "vip"]) if (old.hand && old.hand[h]) { if (raw[h] != null && raw[h] !== old[h]) kept.push(`${id}: the owner set ${h === "vip" ? "VIP" : "the notes"}, so it stays`); if (old[h] === undefined) delete m[h]; else m[h] = old[h]; }
    m.hand = old.hand; if (!m.hand) delete m.hand; list[i] = m;
  }
  // tickets: new messages join the thread; the owner's hand stays; money and promises are never drafted
  for (const raw of Array.isArray(p.tickets) ? p.tickets : []) {
    if (!raw || typeof raw !== "object") continue;
    const id = one(raw.id, 60), list = (next.tickets = next.tickets || []), i = list.findIndex((t) => t.id === id), fresh = { ...raw, id };
    for (const h of ["card", "rcard", "copied", "copiedAt", "hand", "asked"]) delete fresh[h];
    if (fresh.esc) { fresh.esc = { ...fresh.esc }; delete fresh.esc.decision; delete fresh.esc.at; }
    const old = i >= 0 ? list[i] : null;
    if (fresh.draft && fresh.draft.text) {
      // an escalation is the owner's to decide and to answer: it never gets a draft from the Customer Manager
      if (fresh.esc || (old && old.esc)) { kept.push(`${id}: it is escalated, so it gets no draft; the owner decides and writes that reply`); delete fresh.draft; }
      else if (MONEY.test(fresh.draft.text)) { kept.push(`${id}: the draft offers money or a promise, so it was left out. Escalate it with the reason instead`); delete fresh.draft; }
    }
    if (!old) { list.push(fresh); continue; }
    const m = { ...old, ...fresh };
    const msgs = (old.msgs || []).slice(); for (const x of Array.isArray(fresh.msgs) ? fresh.msgs : []) if (Array.isArray(x) && !msgs.some((y) => sameMsg(y, x))) msgs.push(x);
    m.msgs = msgs;
    const wroteAgain = (fresh.msgs || []).some((x) => Array.isArray(x) && x[0] === "them" && !(old.msgs || []).some((y) => sameMsg(y, x)));
    const hand = old.hand || {};
    if (old.card || old.copied) { for (const h of ["card", "copied", "copiedAt"]) if (old[h] !== undefined) m[h] = old[h]; if (fresh.draft) kept.push(`${id}: the owner approved its reply already, so the draft stays`); m.draft = old.draft; }
    else if (hand.draft && fresh.draft && !wroteAgain) { kept.push(`${id}: the draft stays as the owner changed it`); m.draft = old.draft; }
    for (const h of ["st", "who", "pri", "tags", "snooze"]) if (hand[h] && fresh[h] !== undefined && !(h === "st" && wroteAgain)) { if (JSON.stringify(fresh[h]) !== JSON.stringify(old[h])) kept.push(`${id}: the owner set ${h === "st" ? "the status" : h === "who" ? "who has it" : h === "pri" ? "the priority" : h}, so it stays`); m[h] = old[h]; if (h === "st") m.stAt = old.stAt; if (h === "pri") m.why = old.why; }
    if (old.esc) m.esc = { ...old.esc, ...(fresh.esc || {}), ...(old.esc.decision ? { decision: old.esc.decision, at: old.esc.at } : {}), ...(old.esc.replied ? { replied: true } : {}) };
    for (const h of ["rcard", "asked"]) if (old[h] !== undefined) m[h] = old[h];
    if (old.survey === "approved" || old.survey === "sent") m.survey = old.survey;
    m.hand = old.hand; if (!m.hand) delete m.hand;
    list[i] = m;
  }
  // saved answers and articles: the Customer Manager's are drafts until the owner publishes them
  for (const [k, words] of [["answers", "saved answer"], ["articles", "article"]]) for (const raw of Array.isArray(p[k]) ? p[k] : []) {
    if (!raw || typeof raw !== "object") continue;
    const id = slug(raw.id || raw.title), list = (next[k] = next[k] || []), i = list.findIndex((x) => x.id === id);
    if (i < 0) { const f = { ...raw, id, status: "draft" }; delete f.by; if (k === "articles") f.review = null; list.push(f); continue; }
    const old = list[i];
    if (old.status !== "draft") { if (raw.used != null && k === "answers") old.used = raw.used; else if (raw.from && k === "articles") old.from = [...new Set([...(old.from || []), ...raw.from])]; else kept.push(`${id}: the owner published this ${words}; propose a change as a new draft instead`); continue; }
    list[i] = { ...old, ...raw, id, status: "draft" };
  }
  if (Array.isArray(p.topics)) { const was = next.topics || []; next.topics = p.topics.map((x) => ({ ...x, ...(was.some((y) => y.name === (x && x.name) && y.asked) && !(x && x.cov) ? { asked: true } : {}) })); }
  if (Array.isArray(p.weeks)) for (const w of p.weeks) { if (!w) continue; const list = (next.weeks = next.weeks || []), i = list.findIndex((x) => x.d === w.d); if (i < 0) list.push(w); else list[i] = { ...list[i], ...w }; }
  if (p.round) next.roundAt = C.stamp(now.getTime());
  return { next, kept };
}

// ── Hand changes, shared by the page's server and the CLI. Each returns { next, message, extra } or { error, code }. ──
const need = (cur) => (cur ? null : { error: "There is nothing in Customer support yet.", code: 409 });
const gone = (what) => ({ error: `That ${what} is not in Customer support any more. Reload and try again.`, code: 404 });
function uid(list, base) { let id = slug(base).slice(0, 50) || "x", k = 2; const b = id; while ((list || []).some((x) => x.id === id)) id = `${b}-${k++}`; return id; }
/** The time of a hand change: the example keeps its own clock, the person's own desk the real one. */
export function nowStamp(d, now) { return isExample(d) && /^\d\d:\d\d$/.test(String(d.now || "")) ? `${today(now)}T${d.now}` : C.stamp(now.getTime()); }
const meOf = (d) => ((d.team || []).some((m) => m.id === d.me) ? d.me : (d.team && d.team[0] && d.team[0].id) || "owner");
function onTicket(cur, id, fn) {
  const n0 = need(cur); if (n0) return n0;
  const next = C.clone(cur), t = (next.tickets || []).find((x) => x.id === id); if (!t) return gone("ticket");
  const out = fn(t, next); if (out && out.error) return out;
  return { next, ...(out || {}) };
}
const handSet = (o, k, now) => { o.hand = { ...(o.hand || {}), [k]: now.toISOString() }; };
const custOf = (d, t) => (d.customers || []).find((c) => c.id === t.c) || { name: "the customer" };
const PH = /\{\w+\}/;

export function approve(cur, id, words, now) {
  return onTicket(cur, id, (t, d) => {
    if (t.card || t.copied) return { error: "It is approved already. Take it back first to change it.", code: 409 };
    if (t.esc && !t.esc.decision && !t.esc.replied) return { error: "Record your decision first. It is logged on the ticket before any reply goes out.", code: 409 };
    const tx = text(words != null ? words : t.draft && t.draft.text, 6000);
    if (!tx) return { error: "Write the reply first, or insert a saved answer.", code: 400 };
    if (PH.test(tx)) return { error: `Fill in ${tx.match(PH)[0]} first. It is not in the records for this customer.`, code: 400 };
    const c = custOf(d, t), dr = t.draft || { text: "", src: "typed" };
    if (dr.orig == null) dr.orig = dr.text || ""; dr.text = tx; t.draft = dr;
    if (t.ch === "email") {
      if (!c.email) return { error: `${c.name}'s email address is not in the records, so no send card can be made. Add it to their notes, or reply from your own mail.`, code: 409 };
      t.card = { to: c.email, subject: /^re:/i.test(t.subj) ? t.subj : `Re: ${t.subj}`, text: tx, at: nowStamp(d, now) };
    } else { t.copied = tx; t.copiedAt = nowStamp(d, now); }
    handSet(t, "draft", now);
    return { message: "Approved", undoable: false };
  });
}
export function markAsked(cur, id, which, now) {
  return onTicket(cur, id, (t) => { const k = which === "rcard" ? "rcard" : "card"; if (!t[k]) return { error: "Only an approved reply goes to the Customer Manager.", code: 409 }; t[k].asked = now.toISOString(); return { message: "Asked", undoable: false }; });
}
export function takeBack(cur, id) {
  return onTicket(cur, id, (t) => { if (!t.card && !t.copied) return { error: "Nothing is waiting to be sent on this ticket.", code: 409 }; delete t.card; delete t.copied; delete t.copiedAt; return { message: "Taken back" }; });
}
/** The approved reply went out: a Gmail one the Customer Manager found in the Sent mail (`sent <id> [time]`), or a
 *  WhatsApp one the owner sent by hand ("I sent it" on the page). The page cannot know a Gmail card was OKed in the
 *  chat, so it never marks one sent: byPage refuses that. */
export function markSent(cur, id, now, opts = {}) {
  return onTicket(cur, id, (t, d) => {
    const words = t.card ? t.card.text : t.copied; if (!words) return { error: "Approve the reply first. Only an approved reply is marked sent.", code: 409 };
    if (opts.byPage && t.card) return { error: "A Gmail reply is marked sent by the Customer Manager once it is in your Sent mail.", code: 409 };
    const at = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(String(opts.at || "")) ? opts.at : nowStamp(d, now);
    t.msgs.push(["us", at, words, { by: meOf(d) }]);
    t.fromSrc = (t.draft && t.draft.src) || "typed";
    // a reply that asks something waits on the customer; anything else closes
    t.st = /\?/.test(words) ? "pending" : "closed"; t.stAt = at;
    if (t.esc) t.esc.replied = true;
    delete t.draft; delete t.card; delete t.copied; delete t.copiedAt; handSet(t, "st", now);
    return { message: t.st === "pending" ? "Sent, waiting on the customer" : "Sent and closed" };
  });
}
export function setDraft(cur, id, b, now) {
  return onTicket(cur, id, (t) => {
    if (t.card || t.copied) return { error: "It is approved already. Take it back first to change it.", code: 409 };
    const dr = t.draft || { text: "", src: "typed" }; if (dr.orig == null) dr.orig = dr.text || "";
    if (b.text != null) dr.text = text(b.text, 6000);
    if (b.src && /^(typed|[ak]:.+)$/.test(String(b.src))) dr.src = String(b.src);
    if (Array.isArray(b.ins)) dr.ins = b.ins.map((s) => one(s, 120)).filter((s) => /^[ak]:/.test(s));
    t.draft = dr; handSet(t, "draft", now);
    return { message: "Draft changed" };
  });
}
export function revert(cur, id) {
  return onTicket(cur, id, (t) => { if (!t.draft || t.draft.orig == null) return { error: "The draft is as it was written.", code: 409 }; t.draft.text = t.draft.orig; t.draft.ins = []; if (t.hand) delete t.hand.draft; return { message: "Back to the draft as it was written" }; });
}
export function decide(cur, id, decision, now) {
  return onTicket(cur, id, (t, d) => { if (!t.esc) return { error: "This ticket was not escalated.", code: 409 }; const x = line(decision, 160); if (!x) return { error: "Choose a decision first.", code: 400 }; t.esc.decision = x; t.esc.at = nowStamp(d, now); return { message: "Decision logged" }; });
}
export function undecide(cur, id) {
  return onTicket(cur, id, (t) => { if (!t.esc || !t.esc.decision) return { error: "There is no decision to change.", code: 409 }; delete t.esc.decision; delete t.esc.at; return { message: "Decision cleared" }; });
}
export function askAnswer(cur, id) {
  return onTicket(cur, id, (t, d) => { t.asked = true; const g = (d.topics || []).find((x) => !x.cov && t.tags.some((tag) => x.name.toLowerCase().includes(tag))); if (g) g.asked = true; return { message: "Asked for a saved answer" }; });
}
export function setField(cur, id, k, v, now) {
  return onTicket(cur, id, (t, d) => {
    if (k === "st") { if (!STATUSES.includes(v)) return { error: "Status is open, pending, on hold or closed.", code: 400 }; t.st = v; t.stAt = nowStamp(d, now); }
    else if (k === "who") { const w = v ? slug(v) : null; if (w && !(d.team || []).some((m) => m.id === w)) return { error: "That person is not on the team.", code: 400 }; t.who = w; }
    else if (k === "pri") { if (!PRIORITIES.includes(v)) return { error: "Priority is urgent, normal or low.", code: 400 }; t.pri = v; t.why = "Set by you"; }
    else return { error: "Not a field of a ticket.", code: 400 };
    handSet(t, k, now); return { message: "Changed" };
  });
}
export function snooze(cur, id, days, now) {
  return onTicket(cur, id, (t) => { const k = Math.round(num(days) || 0); if (k < 0 || k > 30) return { error: "Snooze for 1 to 30 days.", code: 400 }; if (k) t.snooze = C.addDays(today(now), k); else delete t.snooze; handSet(t, "snooze", now); return { message: k ? "Snoozed" : "Awake again" }; });
}
export function tag(cur, id, g, op, now) {
  return onTicket(cur, id, (t) => { const x = one(g, 30).toLowerCase(); if (!x) return { error: "Type the tag first.", code: 400 }; if (op === "remove") t.tags = t.tags.filter((y) => y !== x); else if (!t.tags.includes(x)) t.tags.push(x); handSet(t, "tags", now); return { message: "Tags changed" }; });
}
export function note(cur, id, words, now) {
  return onTicket(cur, id, (t, d) => { const x = text(words, 2000); if (!x) return { error: "Type the note first.", code: 400 }; t.msgs.push(["note", nowStamp(d, now), x, { by: meOf(d) }]); return { message: "Note added" }; });
}
export function onCustomer(cur, id, fn, now, k) {
  const n0 = need(cur); if (n0) return n0;
  const next = C.clone(cur), c = (next.customers || []).find((x) => x.id === id); if (!c) return gone("customer");
  const out = fn(c, next); if (out && out.error) return out; if (k) handSet(c, k, now);
  return { next, ...(out || {}) };
}
export const vip = (cur, id, now) => onCustomer(cur, id, (c) => { if (c.vip) delete c.vip; else c.vip = true; return { message: c.vip ? "VIP" : "No longer a VIP" }; }, now, "vip");
export const custNotes = (cur, id, words, now) => onCustomer(cur, id, (c) => { c.notes = text(words, 2000); return { message: "Notes saved" }; }, now, "notes");

/* saved answers and help articles */
function onList(cur, k, id, fn) {
  const n0 = need(cur); if (n0) return n0;
  const next = C.clone(cur), x = (next[k] || []).find((y) => y.id === id); if (!x) return gone(k === "answers" ? "saved answer" : "article");
  const out = fn(x, next); if (out && out.error) return out; return { next, ...(out || {}) };
}
export function addAnswer(cur, b) {
  const n0 = need(cur); if (n0) return n0;
  const title = line(b.title, 120), tx = text(b.text, 3000); if (!title || !tx) return { error: "Give it a title and a text.", code: 400 };
  const next = C.clone(cur); next.answers = next.answers || []; const id = uid(next.answers, title);
  next.answers.unshift({ id, title, topic: line(b.topic, 60) || "Any", used: 0, text: tx, by: "you" });
  return { next, message: "Saved answer added", extra: { answer: id } };
}
export const editAnswer = (cur, id, b) => onList(cur, "answers", id, (a) => { const title = line(b.title, 120), tx = text(b.text, 3000); if (!title || !tx) return { error: "Give it a title and a text.", code: 400 }; a.title = title; a.text = tx; return { message: "Saved answer changed" }; });
export const publishAnswer = (cur, id) => onList(cur, "answers", id, (a) => { if (a.status !== "draft") return { error: "It is in use already.", code: 409 }; delete a.status; return { message: "Saved answer published" }; });
export const publishArticle = (cur, id, now) => onList(cur, "articles", id, (a) => { if (a.status !== "draft") return { error: "It is published already.", code: 409 }; a.status = "published"; a.review = C.addDays(today(now), 90); a.by = `${String(a.by || "Customer Manager").split(",")[0]}, published by you`; return { message: "Published" }; });
export const reviewedArticle = (cur, id, now) => onList(cur, "articles", id, (a) => { if (a.status !== "published") return { error: "Publish it first.", code: 409 }; a.review = C.addDays(today(now), 90); return { message: "Reviewed" }; });
export function deleteArticle(cur, id) {
  return onList(cur, "articles", id, (a, next) => { if (a.status !== "draft") return { error: "Only a draft is deleted here.", code: 409 }; next.articles = next.articles.filter((x) => x.id !== id); for (const t of next.tickets || []) if (t.draft && /^k:/.test(t.draft.src) && t.draft.src === `k:${id}`) t.draft.src = "typed"; return { message: "Draft deleted" }; });
}
export function askTopic(cur, name) {
  const n0 = need(cur); if (n0) return n0;
  const next = C.clone(cur), x = (next.topics || []).find((y) => y.name === name); if (!x) return gone("topic");
  if (x.cov) return { error: "Something covers it already.", code: 409 }; x.asked = true; return { next, message: "Asked for a saved answer" };
}
/** A rating question for a closed ticket: the owner's OK first; an email one goes out from its card in the chat. */
export function approveSurvey(cur, id, now) {
  return onTicket(cur, id, (t, d) => {
    if (t.survey !== "draft") return { error: "There is no rating question waiting on this ticket.", code: 409 };
    const c = custOf(d, t), words = `Hi ${firstName(c.name)}, how did we do with "${t.subj}"? Reply great, okay or not good.\n\n${d.signoff || C.plain(d.business) || ""}`.trim();
    // a WhatsApp question is copied on the page and sent by the owner, so it counts as sent at once
    t.survey = t.ch === "email" ? "approved" : "sent";
    if (t.ch === "email") { if (!c.email) return { error: `${c.name}'s email address is not in the records.`, code: 409 }; t.rcard = { to: c.email, subject: "How did we do?", text: words, at: nowStamp(d, now) }; }
    return { message: "Rating question approved", undoable: false, extra: { words } };
  });
}

/* rules, targets and hours: the owner's alone */
const OK_MIN = [30, 60, 120, 240, 480, 540, 1080, 1620, 2700];
export function rule(cur, b) {
  const n0 = need(cur); if (n0) return n0;
  const next = C.clone(cur); next.rules = next.rules || [];
  if (b.op === "add") { const t = line(b.text, 200); if (!t) return { error: "Write the rule first.", code: 400 }; next.rules.push({ id: uid(next.rules, "r-" + t), text: t, on: true, hits: 0, by: "you" }); return { next, message: "Rule added" }; }
  const r = next.rules.find((x) => x.id === b.id); if (!r) return gone("rule");
  if (b.op === "remove") next.rules = next.rules.filter((x) => x.id !== b.id); else r.on = !r.on;
  return { next, message: b.op === "remove" ? "Rule removed" : r.on ? "Rule on" : "Rule off" };
}
export function setTarget(cur, pri, k, v) {
  const n0 = need(cur); if (n0) return n0;
  if (!PRIORITIES.includes(pri) || !["first", "resolve"].includes(k)) return { error: "Not a reply target.", code: 400 };
  const x = Math.round(num(v)); if (!OK_MIN.includes(x)) return { error: "Pick a target from the list.", code: 400 };
  const next = C.clone(cur); next.targets = next.targets || C.clone(C.TARGETS); next.targets[pri] = { ...(next.targets[pri] || C.TARGETS[pri]), [k]: x };
  return { next, message: "Target set" };
}
export function setHours(cur, wd, v) {
  const n0 = need(cur); if (n0) return n0;
  const i = Number(wd); if (!(i >= 0 && i <= 6)) return { error: "Not a day of the week.", code: 400 };
  const m = /^(\d{1,4})-(\d{1,4})$/.exec(String(v || "")), next = C.clone(cur); next.hours = Array.isArray(next.hours) && next.hours.length === 7 ? next.hours : C.clone(C.HOURS);
  if (v === "closed") next.hours[i] = null; else if (m && +m[1] < +m[2] && +m[2] <= 1440) next.hours[i] = [+m[1], +m[2]]; else return { error: "Hours are an opening and a closing time.", code: 400 };
  return { next, message: "Hours changed" };
}

/** The SEND_EMAIL card for a reply (or a rating question, id "rating-<ticket>") the owner approved on the page. */
export function cardOf(d, id) {
  const rating = /^rating-/.test(id), tid = rating ? id.slice(7) : id, t = (d.tickets || []).find((x) => x.id === tid);
  if (!t) return { error: `There is no ticket ${tid}.` };
  if (t.ch !== "email") return { error: `${tid} is a WhatsApp conversation. Cabinet does not send on WhatsApp: the owner copies the reply on the page and sends it there. Propose nothing.` };
  const c = rating ? t.rcard : t.card;
  if (!c) return { error: `${id} is not approved on the page, so there is nothing to send. Propose nothing.` };
  return { card: c, block: "```cabinet-actions\n" + JSON.stringify([{ type: "SEND_EMAIL", to: [c.to], subject: c.subject, body: c.text }]) + "\n```" };
}
export function markRatingSent(cur, id) {
  return onTicket(cur, id, (t) => { if (t.survey !== "approved") return { error: "That rating question is not approved.", code: 409 }; t.survey = "sent"; delete t.rcard; return { message: "Rating question sent" }; });
}
