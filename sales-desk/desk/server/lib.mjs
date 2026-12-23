// Sales: the helper. One file holds everything Sales knows, desk/data/sales.json: the team and its targets,
// customers and their people, deals, the timeline of mail, WhatsApp and call notes, today's meetings, quotes,
// the price list and the playbook. The page's server (main.mjs) and the agents' shim (desk/desk.mjs) both write
// through here, so they never disagree. The sums live in core.js, shared with the page.
//
// The rule that matters: what a person changed by hand (a stage, a next step, the steps to close, a reply they
// edited, "what to sell next") is kept when an agent saves, until the agent brings newer mail than that change.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import "./core.js";

export const C = globalThis.SalesCore;
const fromEnv = process.env.CABINET_APP_DIR;
export const appDir = fromEnv && path.isAbsolute(fromEnv) ? fromEnv : path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const root = path.dirname(appDir);
export const dataDir = path.join(appDir, "data");
export const FILE = path.join(dataDir, "sales.json");
export const { STAGES, OPEN, LOST, VIA, QUOTE_STATUS, PLAY_LISTS, DAY, dayOf, addDays, money, round2 } = C;
import { extend, ownedMore } from "./more.mjs";
const ROLES = ["rep", "manager"];
const MAX_VALUE = 10000000;

const one = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const words = (s) => (String(s || "").trim().match(/\S+/g) || []).length;
// Our own words never use a dash as a sentence break. What a customer wrote is quoted as written.
export const plain = (s) => String(s || "").replace(/\s*[\u2013\u2014]\s*/g, ", ").replace(/ - /g, ", ");
const text = (v, max) => plain(String(v == null ? "" : v).replace(/\r/g, "").trim()).slice(0, max);
export const slug = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/\[[^\]]*\]/g, " ").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
const isTime = (v) => !DAY.test(String(v || "")) && !isNaN(Date.parse(v || ""));
const stamp = (v) => (isTime(v) ? String(v) : null);
const num = (v) => (v === "" || v == null ? NaN : Number(String(v).replace(/[$,\s]/g, "")));

export function current() {
  try { const d = JSON.parse(fs.readFileSync(FILE, "utf8")); return d && Array.isArray(d.deals) ? d : null; } catch { return null; }
}
/** True when sales.json is there but cannot be read as Sales (half-written, cut short, not JSON). A save over it
    would lose what it held, so the page's server and the helper refuse every change until it is put right. */
export function damaged() { return fs.existsSync(FILE) && !current(); }
export const DAMAGED = "The saved Sales file (desk/data/sales.json) cannot be read, so nothing was changed and the file was left as it is.";

// ── The example and the person's own records are never mixed. A Sales file is the example's when its business
// carries the [DEMO] tag; a record is the example's when it is tagged, or the shipped Sample has the same id. ──
const tagged = (s) => /\[DEMO\]/.test(String(s || ""));
export const isExample = (d) => !!d && tagged(d.business);
function shipped() {
  try {
    const t = fs.readFileSync(path.join(appDir, "sample.js"), "utf8");
    return JSON.parse(t.slice(t.indexOf("{", t.indexOf("SALES_SAMPLE")), t.lastIndexOf("}") + 1));
  } catch { return null; }
}
/** The Sample as the page shows it today (moved so its newest day is today), tagged [DEMO]: what the first change on
    the example saves as Sales, so the change has something to land on. */
export function exampleNow(now = new Date()) {
  const x = shipped(); if (!x) return null;
  const d = C.shift(x, C.daysBetween(C.dayOf(x.at), C.dayOf(now.getTime())));
  d.business = "[DEMO] " + d.business;
  return d;
}
/** The person's own records out of a Sales file that still holds the example, or null when it holds none of it. */
export function ownedOf(d, sample = shipped()) {
  if (!d) return null;
  const ex = isExample(d), anyTag = (d.customers || []).some((c) => tagged(c.company));
  if (!ex && !anyTag) return null;
  const S = ex && sample ? sample : {}, idsOf = (list) => new Set((list || []).map((v) => v.id));
  const out = empty();
  d = JSON.parse(JSON.stringify(d));
  if (!ex) { for (const k of ["business", "currency", "about", "targets"]) if (d[k] != null) out[k] = d[k]; }
  else if (d.currency) out.currency = d.currency;
  const sTeam = idsOf(S.team); out.team = (d.team || []).filter((r) => !sTeam.has(r.id));
  const team = idsOf(out.team);
  const sCust = idsOf(S.customers); out.customers = (d.customers || []).filter((c) => !tagged(c.company) && !sCust.has(c.id));
  const cust = idsOf(out.customers), sDeal = idsOf(S.deals);
  out.deals = (d.deals || []).filter((x) => cust.has(x.customer) && !sDeal.has(x.id)).map((x) => { if (x.owner && !team.has(x.owner)) { const y = { ...x }; delete y.owner; return y; } return x; });
  const deals = idsOf(out.deals);
  out.timeline = (d.timeline || []).filter((e) => deals.has(e.deal));
  out.meetings = (d.meetings || []).filter((m) => m.deal && deals.has(m.deal)).map((m) => { if (m.rep && !team.has(m.rep)) { const y = { ...m }; delete y.rep; return y; } return m; });
  out.quotes = (d.quotes || []).filter((q) => deals.has(q.deal));
  const sPrice = new Set((S.prices || []).map((p) => String(p.item).toLowerCase()));
  out.prices = (d.prices || []).filter((p) => !sPrice.has(String(p.item).toLowerCase()));
  for (const list of PLAY_LISTS) { const sp = idsOf(S.playbook && S.playbook[list]); out.playbook[list] = ((d.playbook && d.playbook[list]) || []).filter((p) => !sp.has(p.id)); }
  if (out.targets) for (const t of Object.values(out.targets)) if (t.reps) for (const id of Object.keys(t.reps)) if (!team.has(id)) delete t.reps[id];
  out.imported = (d.imported || []).filter((f) => !tagged(f.file));
  const more = ownedMore(d.more, out, ex ? sample : null); if (more) out.more = more;
  return out;
}
/** Keeps a copy of a Sales file that holds the example (desk/data/.work/example-kept.json), once. */
export function keepExample(d) {
  const dir = path.join(dataDir, ".work"), f = path.join(dir, "example-kept.json");
  fs.mkdirSync(dir, { recursive: true }); if (!fs.existsSync(f)) fs.writeFileSync(f, JSON.stringify(d, null, 2) + "\n");
}
export const empty = () => ({ team: [], customers: [], deals: [], timeline: [], meetings: [], quotes: [], prices: [], playbook: { objections: [], questions: [], snippets: [] } });

// The words of a quote, as the email will carry them. Made here so neither the page nor an agent adds up a number.
function quoteText(q, d) {
  const x = d.deals.find((v) => v.id === q.deal) || {}, c = d.customers.find((v) => v.id === x.customer) || {}, cur = d.currency;
  const who = C.first(x.contact);
  // Signed as the team signs its mail: the deal's rep by first name, then the business's sign-off, when Sales has them.
  const rep = d.team.find((r) => r.id === x.owner), close = [rep ? C.first(C.plain(rep.name)) : "", (d.about && d.about.signoff) || ""].filter(Boolean);
  return [`Hi${who ? " " + who : ""},`, "", `Here is quote ${q.number} for ${C.plain(c.company) || "you"}:`, "",
    ...q.lines.map((n) => `- ${n.item}: ${n.qty} x ${money(n.price, cur)}${n.unit ? " " + n.unit : ""} = ${money(n.total, cur)}`), "",
    `Total: ${money(q.total, cur)}`, "", ...close].join("\n").trim();
}

// Checks a whole Sales file and tidies it. Writes nothing. Every problem is a sentence an agent can act on.
export function build(given, now = new Date()) {
  const problems = [], g = given || {}, d = empty();
  const later = now.getTime() + 36 * 3600000; // a message dated after this is a mistake
  if (one(g.business, 120)) d.business = one(g.business, 120);
  d.currency = one(g.currency, 4) || "$";
  const about = {}; for (const k of ["sells", "signoff"]) { const v = text(g.about && g.about[k], 300); if (v) about[k] = v; }
  if (Object.keys(about).length) d.about = about;

  const ids = (list, kind) => { const seen = new Set(); for (const v of list) { if (seen.has(v.id)) problems.push(`two ${kind} share the id ${v.id}`); seen.add(v.id); } };
  for (const r of g.team || []) {
    const o = { id: slug(r && (r.id || r.name)), name: one(r && r.name, 80), role: ROLES.includes(r && r.role) ? r.role : "rep" };
    if (!o.id || !o.name) { problems.push("every team member needs a name"); continue; }
    const email = one(r.email, 120).toLowerCase(); if (email) o.email = email;
    d.team.push(o);
  }
  ids(d.team, "team members");
  const team = new Set(d.team.map((r) => r.id));

  if (g.targets && typeof g.targets === "object") {
    d.targets = {};
    for (const [m, t] of Object.entries(g.targets)) {
      if (!/^\d{4}-\d\d$/.test(m)) { problems.push(`target month "${m}" must look like 2026-11`); continue; }
      const o = {};
      if (t && t.team != null) { const n = num(t.team); if (isFinite(n) && n >= 0 && n <= MAX_VALUE * 10) o.team = round2(n); else problems.push(`target for ${m}: the team target must be a number`); }
      if (t && t.reps) { o.reps = {}; for (const [id, v] of Object.entries(t.reps)) { const n = num(v); if (!team.has(id)) problems.push(`target for ${m}: ${id} is not on the team`); else if (!isFinite(n) || n < 0 || n > MAX_VALUE * 10) problems.push(`target for ${m}: ${id} needs a number`); else o.reps[id] = round2(n); } if (!Object.keys(o.reps).length) delete o.reps; }
      if (Object.keys(o).length) d.targets[m] = o;
    }
    if (!Object.keys(d.targets).length) delete d.targets;
  }

  for (const c of g.customers || []) {
    const o = { id: slug(c && (c.id || c.company)), company: one(c && c.company, 100) };
    if (!o.id || !o.company) { problems.push("every customer needs a company name"); continue; }
    if (one(c.city, 60)) o.city = one(c.city, 60);
    o.people = [];
    for (const p of c.people || []) {
      const name = one(p && p.name, 80); if (!name) { problems.push(`customer ${o.id}: every person needs a name`); continue; }
      const q = { name }; if (one(p.role, 60)) q.role = one(p.role, 60);
      const email = one(p.email, 120).toLowerCase();
      if (email) { if (/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) q.email = email; else problems.push(`customer ${o.id}: "${email}" is not an email address`); }
      if (one(p.phone, 40)) q.phone = one(p.phone, 40);
      if (!o.people.some((v) => v.name === name)) o.people.push(q);
    }
    o.bought = [];
    for (const b of c.bought || []) {
      const amount = num(b && b.amount);
      if (!DAY.test(String(b && b.on)) || !one(b.what, 120) || !isFinite(amount) || amount < 0) { problems.push(`customer ${o.id}: a purchase needs on (YYYY-MM-DD), what and amount`); continue; }
      if (C.when(b.on) > later) { problems.push(`customer ${o.id}: a purchase is dated in the future`); continue; }
      o.bought.push({ on: b.on, what: text(b.what, 120), amount: round2(amount) });
    }
    o.bought.sort((a, b) => b.on.localeCompare(a.on));
    if (text(c.next, 300)) o.next = text(c.next, 300);
    if (c.hand && stamp(c.hand.next)) o.hand = { next: c.hand.next };
    d.customers.push(o);
  }
  ids(d.customers, "customers");
  const customers = new Set(d.customers.map((c) => c.id));

  for (const x of g.deals || []) {
    const o = { id: slug(x && x.id) };
    const at = `deal ${o.id || "(no id)"}`;
    if (!o.id) { problems.push("every deal needs an id"); continue; }
    o.customer = slug(x.customer);
    if (!customers.has(o.customer)) problems.push(`${at}: customer "${x.customer || ""}" is not on the list of customers`);
    if (one(x.contact, 80)) o.contact = one(x.contact, 80);
    o.title = text(x.title, 100) || "New deal";
    if (x.value != null && x.value !== "") { const n = num(x.value); if (isFinite(n) && n >= 0 && n <= MAX_VALUE) o.value = round2(n); else problems.push(`${at}: value must be a number of dollars, with no sign`); }
    o.stage = STAGES.includes(x.stage) ? x.stage : null;
    if (!o.stage) problems.push(`${at}: stage must be one of ${STAGES.join(", ")}`);
    if (x.owner) { if (team.has(x.owner)) o.owner = x.owner; else problems.push(`${at}: owner "${x.owner}" is not on the team`); }
    for (const k of ["created", "close", "closed"]) if (x[k]) { if (DAY.test(String(x[k]))) o[k] = x[k]; else problems.push(`${at}: ${k} must be YYYY-MM-DD`); }
    if (o.created && C.when(o.created) > later) problems.push(`${at}: created is in the future`);
    if (x.next && (x.next.step || x.next.on)) {
      const step = text(x.next.step, 140);
      if (!step || !DAY.test(String(x.next.on || ""))) problems.push(`${at}: next needs a step and a day (YYYY-MM-DD)`);
      else o.next = { step, on: x.next.on };
    }
    if (x.last && (x.last.on || x.last.by)) {
      const t = C.when(x.last.on);
      if (!isTime(x.last.on)) problems.push(`${at}: last.on must be the message's date and time, like 2026-11-24T08:40:00-05:00`);
      else if (t > later) problems.push(`${at}: last.on is in the future`);
      if (x.last.by !== "them" && x.last.by !== "you") problems.push(`${at}: last.by must be "them" or "you"`);
      const quote = one(x.last.quote, 400);
      if (words(quote) > 30) problems.push(`${at}: the quote has ${words(quote)} words; keep their one key sentence, 30 words at most`);
      o.last = { on: String(x.last.on), by: x.last.by, via: VIA.includes(x.last.via) ? x.last.via : "gmail" };
      if (x.last.app === "outlook" && o.last.via === "gmail") o.last.app = "outlook"; // an email read through Outlook, not Gmail
      if (quote) o.last.quote = quote;
      if (one(x.last.subject, 160)) o.last.subject = one(x.last.subject, 160);
      if (one(x.last.file, 200)) o.last.file = one(x.last.file, 200); // read from a file dropped into Incoming, not a connection
    }
    if (x.first && x.first.on) {
      const a = C.when(x.first.on), b = x.first.replied ? C.when(x.first.replied) : null;
      if (!isTime(x.first.on) || (b != null && (!isTime(x.first.replied) || b < a))) problems.push(`${at}: first.on and first.replied must be message times, the reply after the ask`);
      else { o.first = { on: String(x.first.on) }; if (b != null) o.first.replied = String(x.first.replied); }
    }
    if (o.stage === "lost") {
      const reason = x.lost && x.lost.reason;
      if (!LOST.includes(reason)) problems.push(`${at}: a lost deal needs lost.reason, one of ${LOST.join(", ")}`);
      else { o.lost = { reason }; const note = text(x.lost.note, 140); if (note) o.lost.note = note; }
    }
    if (o.stage === "won" || o.stage === "lost") o.closed = o.closed || (o.last && dayOf(o.last.on)) || dayOf(now.getTime());
    else delete o.closed;
    if (Array.isArray(x.checklist)) {
      o.checklist = [];
      for (const c of x.checklist) { const t2 = text(c && c.text, 120); if (!t2) continue; o.checklist.push({ id: slug(c.id) || slug(t2), text: t2, done: !!c.done }); }
      ids(o.checklist, `steps on ${o.id}`);
    }
    if (x.draft && String(x.draft.body || "").trim()) {
      o.draft = { body: text(x.draft.body, 4000) };
      if (one(x.draft.subject, 160)) o.draft.subject = one(x.draft.subject, 160);
      if (isTime(x.draft.at)) o.draft.at = x.draft.at; // when it was written, so the page can tell a draft older than their newest message
    }
    // What the assistant prepared besides a draft: why the deal does not move, what to say on a call, a next step to suggest.
    if (x.prep && typeof x.prep === "object") {
      const p = {}, talk = (Array.isArray(x.prep.talk) ? x.prep.talk : []).map((t) => text(t, 160)).filter(Boolean).slice(0, 5);
      if (text(x.prep.why, 200)) p.why = text(x.prep.why, 200);
      if (talk.length) p.talk = talk;
      if (text(x.prep.next, 140)) p.next = text(x.prep.next, 140);
      if (Object.keys(p).length) { if (isTime(x.prep.at)) p.at = x.prep.at; o.prep = p; }
    }
    if (x.handled && isTime(x.handled.at)) o.handled = { at: x.handled.at }; // the person answered another way: nobody waits until they write again
    if (x.asked && isTime(x.asked.at)) o.asked = { at: x.asked.at };
    if (DAY.test(String(x.snoozed || ""))) o.snoozed = x.snoozed; // Replies: off the queue until this day
    if (x.answered && isTime(x.answered.at) && x.answered.via === "whatsapp") o.answered = { at: x.answered.at, via: "whatsapp" }; // Replies: copied and answered by hand on WhatsApp
    if (one(x.source, 80)) o.source = one(x.source, 80);
    if (x.hand && typeof x.hand === "object") { const h = {}; for (const k of ["stage", "next", "checklist", "draft"]) if (stamp(x.hand[k])) h[k] = x.hand[k]; if (Object.keys(h).length) o.hand = h; }
    d.deals.push(o);
  }
  ids(d.deals, "deals");
  const deals = new Set(d.deals.map((x) => x.id));

  for (const e of g.timeline || []) {
    const o = { id: slug(e && e.id), deal: e && e.deal };
    const at = `timeline entry ${o.id || "(no id)"}`;
    if (!o.id) { problems.push("every timeline entry needs an id"); continue; }
    if (!deals.has(o.deal)) { problems.push(`${at}: deal "${e.deal || ""}" is not on the list of deals`); continue; }
    if (!isTime(e.on)) { problems.push(`${at}: on must be a date and time`); continue; }
    if (C.when(e.on) > later) { problems.push(`${at}: on is in the future`); continue; }
    o.on = String(e.on);
    o.via = VIA.includes(e.via) ? e.via : null; if (!o.via) problems.push(`${at}: via must be one of ${VIA.join(", ")}`);
    if (e.app === "outlook" && o.via === "gmail") o.app = "outlook";
    o.by = e.by === "them" ? "them" : "you";
    if (one(e.who, 80)) o.who = one(e.who, 80);
    if (one(e.subject, 160)) o.subject = one(e.subject, 160);
    if (one(e.file, 200)) o.file = one(e.file, 200); // read from a file dropped into Incoming, not a connection
    const body = o.by === "them" ? String(e.text || "").replace(/\r/g, "").trim().slice(0, 2000) : text(e.text, 2000);
    if (!body) problems.push(`${at}: it has no text`); else o.text = body;
    if (e.meeting) o.meeting = slug(e.meeting);
    d.timeline.push(o);
  }
  ids(d.timeline, "timeline entries");
  d.timeline.sort((a, b) => C.when(a.on) - C.when(b.on));

  for (const m of g.meetings || []) {
    const o = { id: slug(m && m.id) };
    const at = `meeting ${o.id || "(no id)"}`;
    if (!o.id) { problems.push("every meeting needs an id"); continue; }
    if (!isTime(m.on) || (m.end && !isTime(m.end))) { problems.push(`${at}: on and end must be dates and times`); continue; }
    o.on = String(m.on); if (m.end) o.end = String(m.end);
    o.title = one(m.title, 120) || "Meeting";
    if (m.deal) { if (deals.has(m.deal)) o.deal = m.deal; else problems.push(`${at}: deal "${m.deal}" is not on the list of deals`); }
    if (m.rep) { if (team.has(m.rep)) o.rep = m.rep; else problems.push(`${at}: rep "${m.rep}" is not on the team`); }
    if (one(m.with, 120)) o.with = one(m.with, 120);
    if (one(m.where, 120)) o.where = one(m.where, 120);
    if (one(m.file, 200)) o.file = one(m.file, 200); // from a calendar file in Incoming, not a connected calendar
    d.meetings.push(o);
  }
  ids(d.meetings, "meetings");
  d.meetings.sort((a, b) => C.when(a.on) - C.when(b.on));
  for (const e of d.timeline) if (e.meeting && !d.meetings.some((m) => m.id === e.meeting)) delete e.meeting;

  const seenItem = new Set();
  for (const p of g.prices || []) {
    const item = text(p && p.item, 80), price = num(p && p.price), key = item.toLowerCase();
    if (!item || !isFinite(price) || price < 0) { problems.push(`price "${item || "(no name)"}": needs a name and a price as a number`); continue; }
    if (seenItem.has(key)) { problems.push(`price "${item}" is on the list twice`); continue; }
    seenItem.add(key);
    const o = { item, unit: text(p.unit, 30), price: round2(price) };
    if (one(p.sku, 30)) o.sku = one(p.sku, 30);
    d.prices.push(o);
  }

  // Quotes: every line total and the total are worked out here, never taken as given.
  for (const q of g.quotes || []) {
    const id = slug(q && q.id), at = `quote ${id || "(no id)"}`;
    if (!id) { problems.push("every quote needs an id"); continue; }
    if (!deals.has(q.deal)) { problems.push(`${at}: deal "${q.deal || ""}" is not on the list of deals`); continue; }
    const lines = [];
    for (const n of q.lines || []) {
      const qty = num(n && n.qty), price = num(n && n.price);
      if (!one(n && n.item, 80) || !isFinite(qty) || qty <= 0 || qty > 100000 || !isFinite(price) || price < 0) { problems.push(`${at}: every line needs an item, a quantity above zero and a price`); continue; }
      lines.push({ item: one(n.item, 80), unit: one(n.unit, 30), qty: round2(qty), price: round2(price), total: round2(qty * price) });
    }
    if (!lines.length) { problems.push(`${at}: it has no lines`); continue; }
    const o = { id, number: one(q.number, 20) || id.toUpperCase(), deal: q.deal, on: DAY.test(String(q.on || "")) ? q.on : dayOf(now.getTime()), status: QUOTE_STATUS.includes(q.status) ? q.status : "draft", lines, total: round2(lines.reduce((s, n) => s + n.total, 0)) };
    if (C.when(o.on) > later) problems.push(`${at}: it is dated in the future`);
    for (const k of ["sent", "accepted"]) if (q[k]) { if (DAY.test(String(q[k]))) o[k] = q[k]; else problems.push(`${at}: ${k} must be YYYY-MM-DD`); }
    if (o.status === "draft") { delete o.sent; delete o.accepted; }
    if (o.status === "sent") delete o.accepted;
    if (o.status !== "draft" && !o.sent) o.sent = o.on;
    if (o.status === "accepted" && !o.accepted) o.accepted = o.sent;
    if (o.sent && o.on > o.sent) o.on = o.sent; // a quote is never dated after the day it went out
    if (o.status === "sent" && DAY.test(String(q.until || "")) && q.until > o.sent) o.until = q.until; // extended by the person
    if (q.asked && isTime(q.asked.at) && o.status === "draft") o.asked = { at: q.asked.at };
    if (q.billed && isTime(q.billed.at) && o.status === "accepted") o.billed = { at: q.billed.at }; // Quotes: billing asked in Money Drawer
    d.quotes.push(o);
  }
  ids(d.quotes, "quotes");
  for (const q of d.quotes) q.text = quoteText(q, d);

  for (const list of PLAY_LISTS) {
    for (const p of (g.playbook && g.playbook[list]) || []) {
      const body = text(p && p.text, 1200), title = text(p && p.title, 100);
      if (!body) { problems.push(`playbook ${list}: every entry needs text`); continue; }
      const o = { id: slug(p.id) || slug(title || body) };
      if (title) o.title = title;
      o.text = body;
      // How often the assistant drafted from it (play used), and the last day it did.
      if (Number.isInteger(p.used) && p.used > 0) { o.used = Math.min(p.used, 1e6); if (DAY.test(String(p.last || "")) && p.last <= dayOf(later)) o.last = p.last; }
      d.playbook[list].push(o);
    }
    ids(d.playbook[list], `playbook ${list} entries`);
  }

  if (Array.isArray(g.imported)) d.imported = g.imported.slice(-40).map((f) => ({ file: one(f.file, 200), on: one(f.on, 10), added: Number(f.added) || 0 }));
  if (isTime(g.readAt)) d.readAt = new Date(Date.parse(g.readAt)).toISOString();
  // What the page added in 0.3.1 (forecast, proposed updates, recaps, sequences), checked in more.mjs.
  extend(d, g, problems, STAGES);
  return { d, problems };
}

export function commit(d, now = new Date()) {
  d.at = now.toISOString();
  fs.mkdirSync(dataDir, { recursive: true });
  const tmp = FILE + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(d, null, 2) + "\n"); fs.renameSync(tmp, FILE);
  return d;
}

/** Notes when a draft or a preparation was written. The same words saved again keep their time. */
function stampMade(m, old, now) {
  for (const k of ["draft", "prep"]) {
    if (!m[k] || typeof m[k] !== "object") continue;
    const was = old && old[k], bare = (v) => { const { at, ...rest } = v || {}; return JSON.stringify(rest); };
    m[k] = { ...m[k], at: was && was.at && bare(was) === bare(m[k]) ? was.at : now.toISOString() };
  }
}
// An agent's findings laid over Sales. What it does not mention stays as it is. Lists are matched by id.
// What a person changed by hand stays until the agent brings newer mail than the change.
export function merge(cur, patch, now = new Date()) {
  const next = JSON.parse(JSON.stringify(cur || empty())), kept = [], p = patch || {};
  for (const k of ["business", "currency"]) if (p[k] != null) next[k] = p[k];
  if (p.about) next.about = { ...(next.about || {}), ...p.about };
  const upsert = (list, items, fn) => {
    for (const raw of items || []) {
      if (!raw || typeof raw !== "object") continue;
      const id = slug(raw.id || raw.company || raw.name);
      const i = list.findIndex((v) => v.id === id);
      if (i < 0) { const fresh = { ...raw, id }; delete fresh.hand; stampMade(fresh, null, now); list.push(fresh); continue; }
      list[i] = fn ? fn(list[i], raw) : { ...list[i], ...raw, id };
    }
  };
  if (p.team) upsert(next.team, p.team);
  if (p.customers) upsert(next.customers, p.customers, (old, raw) => {
    const m = { ...old, ...raw, id: old.id };
    const people = (old.people || []).slice();
    for (const q of raw.people || []) { const j = people.findIndex((v) => v.name === q.name); if (j < 0) people.push(q); else people[j] = { ...people[j], ...q }; }
    m.people = people;
    const bought = (old.bought || []).slice();
    for (const b of raw.bought || []) if (!bought.some((v) => v.on === b.on && v.what === b.what)) bought.push(b);
    m.bought = bought;
    if (old.hand && old.hand.next) { if (raw.next != null && raw.next !== old.next) kept.push(`${old.id}: "what to sell next" stays as the person wrote it`); m.next = old.next; m.hand = old.hand; }
    return m;
  });
  if (p.deals) upsert(next.deals, p.deals, (old, raw) => {
    const hand = { ...(old.hand || {}) }, m = { ...old, ...raw, id: old.id };
    const mail = raw.last && isTime(raw.last.on) ? C.when(raw.last.on) : null;
    const newer = (t) => mail != null && mail > Date.parse(t);
    const hold = (k, field, say) => {
      if (!hand[k]) return;
      if (newer(hand[k]) && (k !== "draft" || raw.last.by === "them")) { delete hand[k]; return; }
      const changes = (field === "stage" ? raw.stage != null && raw.stage !== old.stage : JSON.stringify(raw[field]) !== JSON.stringify(old[field]) && raw[field] !== undefined);
      if (changes) kept.push(`${old.id}: ${say}`);
      m[field] = old[field]; if (field === "stage") { m.lost = old.lost; m.closed = old.closed; }
      if (old[field] === undefined) delete m[field];
    };
    hold("stage", "stage", `stage stays ${old.stage} (set by hand)`);
    hold("next", "next", "the next step stays as the person set it");
    hold("checklist", "checklist", "the steps to close stay as the person left them");
    hold("draft", "draft", "the reply stays as the person wrote it");
    // A draft answers one message: when they have written again and the agent brings no new draft, the old one goes.
    if (!hand.draft && !raw.draft && mail != null && raw.last.by === "them" && old.last && mail > C.when(old.last.on)) delete m.draft;
    if (!raw.prep && mail != null && raw.last.by === "them" && old.last && mail > C.when(old.last.on)) delete m.prep;
    stampMade(m, old, now);
    m.handled = old.handled; if (!m.handled) delete m.handled;
    if (old.snoozed) m.snoozed = old.snoozed; else delete m.snoozed;
    if (m.snoozed && mail != null && raw.last.by === "them" && old.last && mail > C.when(old.last.on)) delete m.snoozed; // they wrote again: back on Today
    // Answered by hand on WhatsApp: an agent that read older messages does not put the lead back as waiting.
    if (old.answered && old.last && mail != null && mail < Date.parse(old.answered.at)) m.last = old.last;
    m.asked = old.asked;
    if (old.asked && mail != null && mail >= Date.parse(old.asked.at) - 60000) { delete m.asked; if (raw.last.by === "you" && !raw.draft) delete m.draft; } // it went out (the draft is used), or they wrote again
    if (Object.keys(hand).length) m.hand = hand; else delete m.hand;
    return m;
  });
  if (p.timeline) upsert(next.timeline, p.timeline);
  if (p.meetings) upsert(next.meetings, p.meetings);
  return { next, kept };
}

// ── Hand changes, shared by the page's server and the CLI. Each returns { next, message } or { error, code }. ──
const need = (cur) => (cur ? null : { error: "There is nothing in Sales yet.", code: 409 });
const findDeal = (cur, id) => (cur.deals || []).find((x) => x.id === id);
const who = (cur, x) => C.plain((x && x.contact) || (C.customer(cur, x && x.customer) || {}).company || (x && x.id));

export function setStage(cur, id, stage, lost, at) {
  const n = need(cur); if (n) return n;
  const x = findDeal(cur, id); if (!x) return { error: "That deal is not in Sales any more. Reload and try again.", code: 404 };
  if (!STAGES.includes(stage)) return { error: "That is not a stage. Use New, Talking, Quote sent, Won or Lost.", code: 400 };
  if (stage === "lost") {
    if (!lost || !LOST.includes(lost.reason)) return { error: "Say why it was lost: price, competitor, no decision, timing or other.", code: 400 };
    const note = text(lost.note, 400); if (note.length > 140) return { error: "Keep the note to one line (140 letters).", code: 400 };
    x.lost = { reason: lost.reason }; if (note) x.lost.note = note;
  } else delete x.lost;
  if (x.stage !== stage) { x.stage = stage; x.closed = stage === "won" || stage === "lost" ? dayOf(Date.parse(at)) : undefined; if (!x.closed) delete x.closed; }
  x.hand = { ...(x.hand || {}), stage: at };
  return { next: cur, message: `${C.plain(C.customer(cur, x.customer)?.company || x.id)} moved to ${C.STAGE_LABEL[stage]}` };
}
export function setNext(cur, id, step, on, at) {
  const n = need(cur); if (n) return n;
  const x = findDeal(cur, id); if (!x) return { error: "That deal is not in Sales any more. Reload and try again.", code: 404 };
  const today = dayOf(Date.parse(at));
  if (step == null && on == null) { delete x.next; x.hand = { ...(x.hand || {}), next: at }; return { next: cur, message: `Next step cleared on ${who(cur, x)}` }; }
  const s = text(step, 400);
  if (!s) return { error: "Write the next step.", code: 400 };
  if (s.length > 140) return { error: "Keep the next step to one line (140 letters).", code: 400 };
  if (!DAY.test(String(on || "")) || isNaN(Date.parse(on + "T12:00:00"))) return { error: "Pick a day for the next step.", code: 400 };
  if (on < today || on > addDays(today, 366)) return { error: "Pick a day from today up to a year ahead.", code: 400 };
  x.next = { step: s, on }; x.hand = { ...(x.hand || {}), next: at };
  return { next: cur, message: `Next step set on ${who(cur, x)}` };
}
export function editChecklist(cur, id, op, b, at) {
  const n = need(cur); if (n) return n;
  const x = findDeal(cur, id); if (!x) return { error: "That deal is not in Sales any more. Reload and try again.", code: 404 };
  const list = (x.checklist || []).slice();
  if (op === "add") {
    const t = text(b.text, 400); if (!t) return { error: "Write the step.", code: 400 }; if (t.length > 120) return { error: "Keep a step to one line (120 letters).", code: 400 };
    if (list.length >= 20) return { error: "A deal keeps 20 steps at most.", code: 400 };
    let base = slug(t) || "step", sid = base, i = 2; while (list.some((c) => c.id === sid)) sid = base + "-" + i++;
    list.push({ id: sid, text: t, done: false });
  } else if (op === "toggle" || op === "remove") {
    const i = list.findIndex((c) => c.id === b.step); if (i < 0) return { error: "That step is not on the list any more.", code: 404 };
    if (op === "toggle") { if (typeof b.done !== "boolean") return { error: "Say done: true or done: false.", code: 400 }; list[i] = { ...list[i], done: b.done }; }
    else list.splice(i, 1);
  } else return { error: "Use add, toggle or remove.", code: 400 };
  x.checklist = list; x.hand = { ...(x.hand || {}), checklist: at };
  return { next: cur, message: `Steps to close changed on ${who(cur, x)}` };
}
/** A deal added by hand on Deals: a company (new or known), who to talk to, what it is for, and its value. Starts in New. */
export function addDeal(cur, b, at) {
  const n = need(cur); if (n) return n;
  const company = one(b.company, 200); if (!company) return { error: "Name the company.", code: 400 };
  if (company.length > 80) return { error: "Keep the company name to 80 letters.", code: 400 };
  const cid = slug(company); if (!cid) return { error: "The company name needs a letter or a number.", code: 400 };
  const contact = one(b.contact, 200); if (contact.length > 80) return { error: "Keep the person's name to 80 letters.", code: 400 };
  const email = one(b.email, 200).toLowerCase(); if (email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return { error: "That is not an email address.", code: 400 };
  const title = one(b.title, 200); if (title.length > 100) return { error: "Keep what it is for to one line (100 letters).", code: 400 };
  let value;
  if (b.value != null && b.value !== "") { value = num(b.value); if (!isFinite(value) || value < 0 || value > MAX_VALUE) return { error: "The value must be a number of dollars, like 12,400.", code: 400 }; value = round2(value); }
  const owner = b.owner ? String(b.owner) : ""; if (owner && !(cur.team || []).some((r) => r.id === owner)) return { error: "That person is not on the team.", code: 400 };
  let c = (cur.customers || []).find((v) => v.id === cid);
  if (!c) { c = { id: cid, company, people: [], bought: [] }; cur.customers = (cur.customers || []).concat([c]); }
  if (contact) {
    const p = (c.people || []).find((v) => C.plain(v.name).toLowerCase() === contact.toLowerCase());
    if (!p) c.people = (c.people || []).concat([{ name: contact, ...(email ? { email } : {}) }]);
    else if (email && !p.email) p.email = email;
  }
  let id = cid + "-" + (slug(title) || "deal"), i = 2; const base = id.slice(0, 80); id = base;
  while ((cur.deals || []).some((x) => x.id === id)) id = base + "-" + i++;
  const today = dayOf(Date.parse(at));
  cur.deals = (cur.deals || []).concat([{ id, customer: cid, ...(contact ? { contact } : {}), title: title || "New deal", stage: "new", ...(value != null ? { value } : {}), ...(owner ? { owner } : {}), created: today, source: "by hand", hand: { stage: at } }]);
  return { next: cur, message: `Deal added for ${company}`, extra: { deal: id } };
}
export function setSellNext(cur, id, value, at) {
  const n = need(cur); if (n) return n;
  const c = (cur.customers || []).find((v) => v.id === id); if (!c) return { error: "That customer is not in Sales any more.", code: 404 };
  const t = text(value, 600); if (t.length > 300) return { error: "Keep it to two short lines (300 letters).", code: 400 };
  if (t) c.next = t; else delete c.next;
  c.hand = { next: at };
  return { next: cur, message: `What to sell next changed for ${C.plain(c.company)}` };
}
export function setTargets(cur, month, team, reps) {
  const n = need(cur); if (n) return n;
  if (!/^\d{4}-\d\d$/.test(String(month || ""))) return { error: "Name the month, like 2026-11.", code: 400 };
  const o = {}, t = num(team);
  if (team != null && team !== "") { if (!isFinite(t) || t < 0 || t > MAX_VALUE * 10) return { error: "The team target must be a number of dollars.", code: 400 }; o.team = round2(t); }
  if (reps && typeof reps === "object") {
    o.reps = {};
    for (const [id, v] of Object.entries(reps)) {
      if (v === "" || v == null) continue;
      if (!(cur.team || []).some((r) => r.id === id)) return { error: `${id} is not on the team.`, code: 400 };
      const k = num(v); if (!isFinite(k) || k < 0 || k > MAX_VALUE * 10) return { error: `The target for ${C.plain(C.rep(cur, id).name)} must be a number of dollars.`, code: 400 };
      o.reps[id] = round2(k);
    }
    if (!Object.keys(o.reps).length) delete o.reps;
  }
  if (!Object.keys(o).length) return { error: "Set a team target or a target for at least one rep.", code: 400 };
  cur.targets = { ...(cur.targets || {}), [month]: o };
  return { next: cur, message: `Targets set for ${month}` };
}
/** Whether this person may set targets: the cabinet's owner, or a team member who is a manager. */
export function canSetTargets(cur, person) {
  if (person && person.role === "owner") return true;
  const me = C.meOf(cur, person); return !!(me && me.role === "manager");
}

// Replies: the person's own words for a reply, and the note that it went to the chat for approval.
export function setDraft(cur, id, body, at, asked) {
  const n = need(cur); if (n) return n;
  const x = findDeal(cur, id); if (!x) return { error: "That deal is not in Sales any more. Reload and try again.", code: 404 };
  const t = typeof body === "string" ? text(body, 5000) : "";
  if (!t) return { error: "The reply is empty.", code: 400 };
  if (t.length > 4000) return { error: "The reply is too long.", code: 400 };
  if (!x.draft || x.draft.body !== t) { x.draft = { ...(x.draft || {}), body: t, at }; x.hand = { ...(x.hand || {}), draft: at }; }
  if (asked) x.asked = { at };
  return { next: cur, message: asked ? `Reply to ${who(cur, x)} sent to the chat for approval` : `Reply to ${who(cur, x)} edited` };
}
// Replies on WhatsApp: Cabinet reads WhatsApp but cannot send to it. The person copies the reply and sends it
// themselves; this records it: a timeline entry in their words, the deal's newest message, and "answered on WhatsApp".
export function answerWhatsApp(cur, id, body, at, by) {
  const n = need(cur); if (n) return n;
  const x = findDeal(cur, id); if (!x) return { error: "That deal is not in Sales any more. Reload and try again.", code: 404 };
  if (!C.isOpen(x)) return { error: "That deal is closed.", code: 409 };
  const t = typeof body === "string" ? text(body, 5000) : "";
  if (!t) return { error: "The reply is empty.", code: 400 };
  if (t.length > 4000) return { error: "The reply is too long.", code: 400 };
  const nid = `${x.id}-wa-${Date.parse(at).toString(36)}`;
  cur.timeline = (cur.timeline || []).concat([{ id: nid, deal: x.id, on: at, via: "whatsapp", by: "you", who: by || "", text: t }]);
  x.last = { on: at, by: "you", via: "whatsapp" };
  x.answered = { at, via: "whatsapp" };
  delete x.draft; delete x.asked; delete x.snoozed;
  if (x.hand) { delete x.hand.draft; if (!Object.keys(x.hand).length) delete x.hand; }
  return { next: cur, message: `${who(cur, x)} answered on WhatsApp`, extra: { entry: nid } };
}
// Call notes, typed or dictated: one timeline entry on a deal, tied to a meeting when it was one.
export function addNote(cur, id, body, at, meeting, by) {
  const n = need(cur); if (n) return n;
  const x = findDeal(cur, id); if (!x) return { error: "That deal is not in Sales any more. Reload and try again.", code: 404 };
  const t = text(body, 4000); if (!t) return { error: "The notes are empty.", code: 400 };
  if (meeting && !(cur.meetings || []).some((m) => m.id === meeting)) return { error: "That meeting is not on today's calendar any more.", code: 404 };
  const nid = `${x.id}-note-${Date.parse(at).toString(36)}`;
  cur.timeline = (cur.timeline || []).concat([{ id: nid, deal: x.id, on: at, via: "call", by: "you", who: by || "", text: t, ...(meeting ? { meeting } : {}) }]);
  return { next: cur, message: `Call notes added to ${who(cur, x)}`, extra: { note: nid } };
}

/** The person called: what was said goes on the timeline and the next step replaces the call. No answer is a call too. */
export function logCall(cur, id, b, at, by) {
  const said = text(b.text, 4000), miss = b.answered === false;
  if (!said && !miss) return { error: "Write what they said, or press No answer.", code: 400 };
  if (!text(b.step, 400)) return { error: "Add the next step too, so the deal does not go quiet.", code: 400 };
  const r = setNext(cur, id, b.step, b.on, at); if (r.error) return r;
  const n = addNote(cur, id, said || "Called, no answer.", at, null, by); if (n.error) return n;
  const x = findDeal(cur, id); if (!miss) delete x.prep; // the points were for this call
  return { next: cur, message: `Call logged on ${who(cur, x)}` };
}
/** Answered another way (by phone, from their own mail): nobody waits on this deal until the customer writes again. */
export function setHandled(cur, id, at) {
  const n = need(cur); if (n) return n;
  const x = findDeal(cur, id); if (!x) return { error: "That deal is not in Sales any more. Reload and try again.", code: 404 };
  x.handled = { at }; delete x.asked; delete x.snoozed; delete x.draft;
  if (x.hand) { delete x.hand.draft; if (!Object.keys(x.hand).length) delete x.hand; }
  return { next: cur, message: `${who(cur, x)} marked as answered` };
}
/** The person takes back a reply that waits in the chat: the page offers Send again. */
export function unask(cur, id) {
  const n = need(cur); if (n) return n;
  const x = findDeal(cur, id); if (!x || !x.asked) return { error: "Nothing waits in the chat for that deal.", code: 409 };
  delete x.asked;
  return { next: cur, message: `The reply to ${who(cur, x)} is a draft again` };
}
export function extendQuote(cur, id, until, at) {
  const n = need(cur); if (n) return n;
  const q = (cur.quotes || []).find((v) => v.id === id); if (!q) return { error: "That quote is not in Sales any more.", code: 404 };
  const today = dayOf(Date.parse(at));
  if (q.status !== "sent") return { error: "Only a quote that went out can be extended.", code: 409 };
  if (!DAY.test(String(until || "")) || isNaN(Date.parse(until + "T12:00:00")) || until <= today || until > addDays(today, 180)) return { error: "Pick a day after today, up to six months ahead.", code: 400 };
  q.until = until;
  return { next: cur, message: `Quote ${q.number} is good until ${until}` };
}

// Quotes: built only from the price list; the helper adds them up.
export function addQuote(cur, dealId, lines, at) {
  const n = need(cur); if (n) return n;
  if (!findDeal(cur, dealId)) return { error: "That deal is not in Sales.", code: 404 };
  const list = new Map((cur.prices || []).map((p) => [p.item.toLowerCase(), p]));
  const out = [];
  for (const l of lines || []) {
    const p = list.get(String((l && l.item) || "").trim().toLowerCase()), qty = num(l && l.qty);
    if (!p) return { error: `"${String((l && l.item) || "").slice(0, 80)}" is not on your price list. Add its price first.`, code: 400 };
    if (!isFinite(qty) || qty <= 0 || qty > 100000) return { error: `${p.item}: the quantity must be above zero.`, code: 400 };
    out.push({ item: p.item, unit: p.unit, qty, price: p.price });
  }
  if (!out.length) return { error: "Add at least one line to the quote.", code: 400 };
  const top = (cur.quotes || []).reduce((m, q) => Math.max(m, +(String(q.number).match(/(\d+)$/) || [0, 0])[1]), 1000);
  const number = "Q-" + (top + 1), id = slug(number);
  cur.quotes = (cur.quotes || []).concat([{ id, number, deal: dealId, on: dayOf(Date.parse(at)), status: "draft", lines: out }]);
  return { next: cur, message: `Quote ${number} saved`, extra: { quote: id } };
}
export function setQuote(cur, id, status, day, at) {
  const n = need(cur); if (n) return n;
  const q = (cur.quotes || []).find((v) => v.id === id); if (!q) return { error: "That quote is not in Sales any more.", code: 404 };
  if (status === "asked") { if (q.status !== "draft") return { error: "That quote already went out.", code: 409 }; q.asked = { at }; return { next: cur, message: `Quote ${q.number} sent to the chat for approval` }; }
  if (!QUOTE_STATUS.includes(status)) return { error: "Use draft, sent or accepted.", code: 400 };
  const d = day || dayOf(Date.parse(at)); if (!DAY.test(d)) return { error: "The day must be YYYY-MM-DD.", code: 400 };
  if (d > dayOf(Date.parse(at))) return { error: "That day has not come yet.", code: 400 };
  q.status = status; delete q.asked;
  if (status === "sent") { q.sent = d; delete q.accepted; delete q.until; }
  if (status === "accepted") { q.sent = q.sent || d; q.accepted = d; }
  if (status === "draft") { delete q.sent; delete q.accepted; }
  return { next: cur, message: `Quote ${q.number} marked ${status}` };
}
export function removeQuote(cur, id) {
  const n = need(cur); if (n) return n;
  const q = (cur.quotes || []).find((v) => v.id === id); if (!q) return { error: "That quote is not in Sales any more.", code: 404 };
  if (q.status !== "draft") return { error: "Only a draft can be deleted. A quote that went out stays on record.", code: 409 };
  cur.quotes = cur.quotes.filter((v) => v !== q);
  return { next: cur, message: `Quote ${q.number} deleted` };
}
export function setPrice(cur, item, price, unit, sku) {
  const name = String(item || "").replace(/\s+/g, " ").trim(), n = num(price);
  if (!name || !isFinite(n) || n < 0) return { error: "A price needs a name and a number, for example: Task chair, 489.", code: 400 };
  const base = cur || empty(), list = (base.prices || []).slice(), i = list.findIndex((p) => p.item.toLowerCase() === name.toLowerCase());
  const row = { item: name, unit: String(unit || "").trim(), price: n, ...(sku ? { sku: String(sku).trim() } : i >= 0 && list[i].sku ? { sku: list[i].sku } : {}) };
  if (i >= 0) list[i] = row; else list.push(row);
  return { next: { ...base, prices: list }, message: "Price list changed" };
}
export function removePrice(cur, item) {
  const key = String(item || "").toLowerCase();
  if (!cur || !(cur.prices || []).some((p) => p.item.toLowerCase() === key)) return { error: "That item is not on your price list any more.", code: 404 };
  return { next: { ...cur, prices: cur.prices.filter((p) => p.item.toLowerCase() !== key) }, message: "Price removed" };
}
// The playbook: three lists the person keeps. The assistant drafts from them.
export function editPlay(cur, list, op, b) {
  const n = need(cur); if (n) return n;
  if (!PLAY_LISTS.includes(list)) return { error: "Use objections, questions or snippets.", code: 400 };
  const items = ((cur.playbook && cur.playbook[list]) || []).slice();
  if (op === "add" || op === "edit") {
    const body = text(b.text, 2000), title = text(b.title, 200);
    if (!body) return { error: "Write the text.", code: 400 }; if (body.length > 1200) return { error: "Keep it under 1,200 letters.", code: 400 };
    if (title.length > 100) return { error: "Keep the title short (100 letters).", code: 400 };
    if (op === "add") { let base = slug(title || body) || "entry", id = base, i = 2; while (items.some((v) => v.id === id)) id = base + "-" + i++; items.push({ id, ...(title ? { title } : {}), text: body }); }
    else { const i = items.findIndex((v) => v.id === b.id); if (i < 0) return { error: "That entry is not there any more.", code: 404 }; const { id, used, last } = items[i]; items[i] = { id, ...(title ? { title } : {}), text: body, ...(used ? { used, last } : {}) }; }
  } else if (op === "remove") {
    const i = items.findIndex((v) => v.id === b.id); if (i < 0) return { error: "That entry is not there any more.", code: 404 }; items.splice(i, 1);
  } else return { error: "Use add, edit or remove.", code: 400 };
  cur.playbook = { ...(cur.playbook || {}), [list]: items };
  return { next: cur, message: `${C.PLAY_LABEL[list]} changed` };
}

// ── Lead lists dropped in: columns are found by name; rows already in Sales are skipped. ──
function csvRows(t) {
  const rows = []; let row = [], cell = "", q = false;
  const s = String(t || "").replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === "," || c === ";" || c === "\t") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && s[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((v) => v.trim())) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some((v) => v.trim())) rows.push(row);
  return rows;
}
function stageOf(s) {
  const t = String(s || "").toLowerCase();
  if (/won|signed|closed won|customer|client/.test(t)) return "won";
  if (/quot|propos|estimate|offer|bid|sent/.test(t)) return "quoted";
  if (/talk|contact|call|meet|appoint|negot|qualif|progress|repl/.test(t)) return "talking";
  return "new";
}
export function fromCsv(t, cur, file, now = new Date()) {
  const rows = csvRows(t);
  if (rows.length < 2) return { error: "That file has no rows under its heading row." };
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names) => { for (const n of names) { const i = head.findIndex((h) => h === n || h.startsWith(n)); if (i >= 0) return i; } return -1; };
  const c = { company: col("company", "business", "organi", "account"), name: col("contact", "name", "full name", "person"), role: col("title", "role", "job"), email: col("email", "e-mail", "mail"), phone: col("phone", "mobile", "tel"), stage: col("stage", "status"), value: col("value", "amount", "deal size", "budget"), owner: col("owner", "rep", "sales rep", "assigned"), note: col("note", "comment") };
  if (c.company < 0) return { error: "The file needs a heading row with a Company column." };
  const base = cur || empty(), have = new Set(base.deals.map((x) => x.id)), out = { customers: [], deals: [] }; let skipped = 0;
  const get = (r, i) => (i >= 0 ? String(r[i] || "").trim() : "");
  const today = dayOf(now.getTime()), solo = (base.team || []).length === 1 ? base.team[0] : null;
  for (const r of rows.slice(1)) {
    const company = get(r, c.company), cid = slug(company);
    if (!cid) { skipped++; continue; }
    const id = cid.slice(0, 55) + "-lead"; // ids are cut at 60 letters: a long company name keeps its "-lead"
    if (have.has(id) || base.deals.some((x) => x.customer === cid && C.isOpen(x))) { skipped++; continue; }
    have.add(id);
    const name = get(r, c.name), email = get(r, c.email).toLowerCase(), v = num(get(r, c.value)), owner = get(r, c.owner).toLowerCase();
    const rep = (base.team || []).find((m) => m.id === slug(owner) || C.plain(m.name).toLowerCase() === owner || C.first(m.name).toLowerCase() === owner);
    if (!base.customers.some((k) => k.id === cid) && !out.customers.some((k) => k.id === cid)) out.customers.push({ id: cid, company, people: name ? [{ name, ...(get(r, c.role) ? { role: get(r, c.role) } : {}), ...(email ? { email } : {}), ...(get(r, c.phone) ? { phone: get(r, c.phone) } : {}) }] : [] });
    // With one person on the team, a lead with no rep named is theirs: left unassigned it would hide from their own view.
    const whose = rep || solo;
    out.deals.push({ id, customer: cid, ...(name ? { contact: name } : {}), title: get(r, c.note) || "From " + file, stage: stageOf(get(r, c.stage)), ...(isFinite(v) && v >= 0 ? { value: v } : {}), ...(whose ? { owner: whose.id } : {}), created: today, source: file });
  }
  return { patch: out, skipped };
}
export function importFile(rel, now = new Date()) {
  const abs = path.resolve(root, String(rel || ""));
  if (!rel || path.isAbsolute(String(rel)) || (abs !== root && !abs.startsWith(root + path.sep)) || !/\.csv$/i.test(abs)) return { error: "Name a .csv file inside this cabinet, for example incoming/leads.csv.", code: 400 };
  let t; try { t = fs.readFileSync(abs, "utf8"); } catch { return { error: "That file is not there: " + rel, code: 404 }; }
  const cur = current() || empty();
  const got = fromCsv(t, cur, path.basename(abs), now);
  if (got.error) return { error: got.error, code: 400 };
  const { next } = merge(cur, got.patch, now);
  next.imported = (cur.imported || []).filter((f) => f.file !== rel).concat([{ file: rel, on: dayOf(now.getTime()), added: got.patch.deals.length }]);
  return { next, message: `Added ${got.patch.deals.length} leads from ${path.basename(abs)}`, extra: { added: got.patch.deals.length, skipped: got.skipped } };
}
