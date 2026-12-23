// The routes and commands the 0.3.1 page added (the record desk). They write the `more` part of Sales (see more.mjs)
// and a few fields of a deal and a customer the older routes had no door for.
//   POST /forecast   { deal, bucket: commit|best|pipeline }
//   POST /deal-edit  { deal, title?, value?, close?, owner?, competitors?, notes? }   ("" clears value, close, owner)
//   POST /person     { deal, name, role?, dealRole? }       a person at the deal's customer, with their part in the deal
//   POST /contact    { name, company, role?, email?, phone? }   a person at a customer (the customer is made if new)
//   POST /followup   { deal, op: done|tomorrow, step?, on? } done: a note on the timeline, and the step after it when given
//   POST /update     { id, ok: true|false }                 accept or reject one proposed update; accept changes the deal
//   POST /recap      { meeting, notes, summary, actions: [{ text, who, on? }], updates?: [{ field, to, why }], draft? }
//   POST /brief      { customer }                           the research brief was asked for
//   POST /enroll     { seq, deal, contact }                 start a sequence for a contact (never twice at once)
//   POST /sequence   { name, steps: [{ day, what }] }       add a sequence, or replace the one with that name
import { C, STAGES, setStage, setNext, addNote, dayOf, addDays, slug } from "../lib.mjs";
import { FORECAST, FIELDS, updateValue } from "../more.mjs";

const EMPTY = { error: "There is nothing in Sales yet.", code: 409 };
const GONE = { error: "That deal is not in Sales any more. Reload and try again.", code: 404 };
const DAY = /^\d{4}-\d\d-\d\d$/;
const one = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const deal = (cur, id) => (cur.deals || []).find((x) => x.id === id);
const who = (cur, x) => C.plain((C.customer(cur, x.customer) || {}).company || x.id);
const more = (cur) => (cur.more = cur.more || {});
const dealMore = (cur, id) => { const m = more(cur); m.deals = m.deals || {}; return (m.deals[id] = m.deals[id] || {}); };
const num = (v) => (v === "" || v == null ? NaN : Number(String(v).replace(/[$,\s]/g, "")));

export function setForecast(cur, id, bucket) {
  if (!cur) return EMPTY; const x = deal(cur, id); if (!x) return GONE;
  if (!FORECAST.includes(bucket)) return { error: "Use commit, best or pipeline.", code: 400 };
  if (!C.isOpen(x)) return { error: "That deal is closed, so it is out of the forecast.", code: 409 };
  dealMore(cur, id).forecast = bucket;
  return { next: cur, message: `${who(cur, x)} moved to ${bucket === "best" ? "best case" : bucket} in the forecast` };
}
export function editDeal(cur, b, at) {
  if (!cur) return EMPTY; const x = deal(cur, b.deal); if (!x) return GONE;
  if (b.title != null) { const t = one(b.title, 200); if (!t || t.length > 100) return { error: "Say what the deal is for, in one line (100 letters).", code: 400 }; x.title = t; }
  if (b.value != null) { if (b.value === "") delete x.value; else { const n = num(b.value); if (!isFinite(n) || n < 0 || n > 10000000) return { error: "The value must be a number of dollars, like 12,400.", code: 400 }; x.value = Math.round(n * 100) / 100; } }
  if (b.close != null) { if (b.close === "") delete x.close; else { if (!DAY.test(String(b.close)) || isNaN(Date.parse(b.close + "T12:00:00"))) return { error: "Pick a day for the close date.", code: 400 }; x.close = b.close; } }
  if (b.owner != null) { if (b.owner === "") delete x.owner; else { if (!(cur.team || []).some((r) => r.id === b.owner)) return { error: "That person is not on the team.", code: 400 }; x.owner = b.owner; } }
  const m = dealMore(cur, x.id);
  for (const k of ["competitors", "notes"]) if (b[k] != null) { const t = String(b[k]).trim(); if (t.length > 600) return { error: `Keep the ${k} to 600 letters.`, code: 400 }; if (t) m[k] = t; else delete m[k]; }
  x.hand = { ...(x.hand || {}), edit: at };
  return { next: cur, message: `${who(cur, x)} changed` };
}
function addPersonTo(cur, c, b) {
  const name = one(b.name, 200); if (!name) return { error: "Write the person's name.", code: 400 };
  if (name.length > 80) return { error: "Keep the person's name to 80 letters.", code: 400 };
  const email = one(b.email, 200).toLowerCase(); if (email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) return { error: "That is not an email address.", code: 400 };
  let p = (c.people || []).find((v) => C.plain(v.name).toLowerCase() === name.toLowerCase());
  if (!p) { p = { name }; c.people = (c.people || []).concat([p]); }
  if (one(b.role, 60)) p.role = one(b.role, 60); if (email) p.email = email; if (one(b.phone, 40)) p.phone = one(b.phone, 40);
  return { p };
}
export function addPerson(cur, b) {
  if (!cur) return EMPTY; const x = deal(cur, b.deal); if (!x) return GONE;
  const c = C.customer(cur, x.customer), r = addPersonTo(cur, c, b); if (r.error) return r;
  const m = dealMore(cur, x.id), part = one(b.dealRole, 60);
  if (!x.contact) x.contact = r.p.name;
  else if (x.contact !== r.p.name && !(m.people || []).some((q) => q.name === r.p.name)) m.people = (m.people || []).concat([{ name: r.p.name, ...(part ? { role: part } : {}) }]);
  return { next: cur, message: `${r.p.name} added to ${who(cur, x)}` };
}
export function addContact(cur, b) {
  if (!cur) return EMPTY;
  const company = one(b.company, 200); if (!company || company.length > 80) return { error: "Name the company, in 80 letters at most.", code: 400 };
  const cid = slug(company); if (!cid) return { error: "The company name needs a letter or a number.", code: 400 };
  let c = (cur.customers || []).find((v) => v.id === cid);
  if (!c) { c = { id: cid, company, people: [], bought: [] }; cur.customers = (cur.customers || []).concat([c]); }
  const r = addPersonTo(cur, c, b); if (r.error) return r;
  return { next: cur, message: `${r.p.name} added at ${company}`, extra: { customer: cid } };
}
export function followUp(cur, id, op, at, by, then) {
  if (!cur) return EMPTY; const x = deal(cur, id); if (!x) return GONE;
  if (!x.next) return { error: "That deal has no next step.", code: 409 };
  if (op === "tomorrow") return setNext(cur, id, x.next.step, addDays(dayOf(Date.parse(at)), 1), at);
  if (op !== "done") return { error: "Use done or tomorrow.", code: 400 };
  const step = x.next.step, n = addNote(cur, id, `Done: ${step}`, at, null, by); if (n.error) return n;
  const e = n.next.timeline[n.next.timeline.length - 1]; e.via = "note";
  delete x.next; delete x.prep; x.hand = { ...(x.hand || {}), next: at };
  if (then && then.step) { const s = setNext(cur, id, then.step, then.on, at); if (s.error) return s; }
  return { next: cur, message: `Follow-up done on ${who(cur, x)}` };
}
/** Adds one proposed update. An open proposal for the same deal and field is replaced, so only the newest waits. */
export function propose(cur, b) {
  if (!cur) return EMPTY; const x = deal(cur, b.deal); if (!x) return GONE;
  if (!FIELDS.includes(b.field)) return { error: `Propose one of ${FIELDS.join(", ")}.`, code: 400 };
  const to = updateValue(b.field, b.to, STAGES); if (to == null) return { error: `That is not a usable ${b.field}.`, code: 400 };
  const why = String(b.why || "").trim(), src = one(b.src, 160);
  if (!why || !src) return { error: "Say why, in the customer's words where you can, and where it came from.", code: 400 };
  const m = more(cur), key = b.field === "person" ? `${b.field}-${slug(to.name)}` : b.field, id = slug(`up-${x.id}-${key}`);
  m.updates = (m.updates || []).filter((u) => u.id !== id).concat([{ id, deal: x.id, field: b.field, to, why: why.slice(0, 400), src, ...(b.meeting ? { meeting: b.meeting } : {}) }]);
  return { next: cur, message: `Proposed for ${who(cur, x)}: ${b.field}`, extra: { update: id } };
}
export function decide(cur, id, ok, at) {
  if (!cur) return EMPTY;
  const u = ((cur.more && cur.more.updates) || []).find((v) => v.id === id); if (!u) return { error: "That proposed update is not there any more.", code: 404 };
  if (u.state) return { error: `That update was already ${u.state}.`, code: 409 };
  const x = deal(cur, u.deal); if (!x) return GONE;
  if (ok === true) {
    let r = { next: cur };
    if (u.field === "stage") r = setStage(cur, x.id, u.to, null, at);
    if (u.field === "value") r = editDeal(cur, { deal: x.id, value: u.to }, at);
    if (u.field === "close") r = editDeal(cur, { deal: x.id, close: u.to }, at);
    if (u.field === "forecast") r = setForecast(cur, x.id, u.to);
    if (u.field === "person") r = addPerson(cur, { deal: x.id, name: u.to.name, role: u.to.role, dealRole: u.to.dealRole });
    if (r.error) return r;
    if (u.field === "stage") dealMore(cur, x.id).stageAt = at;
  } else if (ok !== false) return { error: "Say ok: true or ok: false.", code: 400 };
  u.state = ok ? "accepted" : "rejected"; u.at = at;
  return { next: cur, message: `${ok ? "Accepted" : "Rejected"} for ${who(cur, x)}: ${u.field}` };
}
export function saveRecap(cur, b, at, by) {
  if (!cur) return EMPTY;
  const mt = (cur.meetings || []).find((v) => v.id === b.meeting); if (!mt) return { error: "That meeting is not on the calendar any more.", code: 404 };
  const x = mt.deal && deal(cur, mt.deal); if (!x) return { error: "That meeting has no deal to put the notes on.", code: 409 };
  const notes = String(b.notes || "").trim(); if (!notes) return { error: "The notes are empty.", code: 400 };
  if (notes.length > 4000) return { error: "Keep the notes to 4,000 letters.", code: 400 };
  const summary = String(b.summary || "").trim() || notes.split(/(?<=[.!?])\s+/).slice(0, 2).join(" ");
  const m = more(cur); m.meetings = m.meetings || {};
  m.meetings[mt.id] = { ...(m.meetings[mt.id] || {}), notes, recap: { summary, actions: (Array.isArray(b.actions) ? b.actions : []).slice(0, 12) } };
  const n = addNote(cur, x.id, notes, at, mt.id, by); if (n.error) return n;
  n.next.timeline[n.next.timeline.length - 1].via = "meeting";
  let made = 0;
  for (const u of Array.isArray(b.updates) ? b.updates.slice(0, 8) : []) { const r = propose(cur, { deal: x.id, field: u.field, to: u.to, why: u.why, src: `Notes from ${C.plain(mt.title)}`, meeting: mt.id }); if (!r.error) made++; }
  const draft = String(b.draft || "").trim();
  if (draft && C.isOpen(x) && !(x.hand && x.hand.draft)) { x.draft = { subject: `After our meeting: ${x.title}`, body: draft.slice(0, 4000), at }; delete x.asked; }
  return { next: cur, message: `Recap written for ${C.plain(mt.title)}`, extra: { updates: made } };
}
export function askBrief(cur, id) {
  if (!cur) return EMPTY; const c = (cur.customers || []).find((v) => v.id === id); if (!c) return { error: "That company is not in Sales.", code: 404 };
  const m = more(cur); m.customers = m.customers || {}; m.customers[id] = { brief: true };
  return { next: cur, message: `Brief written for ${C.plain(c.company)}` };
}
export function addSequence(cur, b) {
  if (!cur) return EMPTY;
  const name = one(b.name, 80), id = slug(b.id || name); if (!name || !id) return { error: "Name the sequence.", code: 400 };
  const steps = (Array.isArray(b.steps) ? b.steps : []).map((s) => ({ day: Number(s && s.day), what: String((s && s.what) || "").trim().slice(0, 200) }));
  if (!steps.length || steps.some((s) => !Number.isInteger(s.day) || s.day < 0 || s.day > 365 || !s.what)) return { error: "Each step needs a day (0 to 365 days after the start) and what to do.", code: 400 };
  const m = more(cur); m.sequences = (m.sequences || []).filter((s) => s.id !== id).concat([{ id, name, steps }]);
  return { next: cur, message: `Sequence saved: ${name}`, extra: { sequence: id } };
}
export function enroll(cur, b, at) {
  if (!cur) return EMPTY; const x = deal(cur, b.deal); if (!x) return GONE;
  const m = more(cur), s = (m.sequences || []).find((v) => v.id === b.seq); if (!s) return { error: "That sequence is not in Sales.", code: 404 };
  const contact = one(b.contact, 80); if (!contact) return { error: "Choose the contact.", code: 400 };
  if (!((C.customer(cur, x.customer) || {}).people || []).some((p) => p.name === contact)) return { error: `${contact} is not a person at that customer.`, code: 400 };
  if (!C.isOpen(x)) return { error: "That deal is closed.", code: 409 };
  const twice = (m.enrolled || []).find((e) => e.contact === contact && e.deal === x.id && e.status === "active");
  if (twice) return { error: `${contact} is already in a sequence. Nobody is enrolled twice.`, code: 409 };
  const id = slug(`en-${x.id}-${contact}-${Date.parse(at).toString(36)}`);
  m.enrolled = (m.enrolled || []).concat([{ id, seq: s.id, deal: x.id, contact, start: dayOf(Date.parse(at)), done: 0, status: "active" }]);
  return { next: cur, message: `${contact} enrolled in ${s.name}`, extra: { enrolled: id } };
}
/** A step of a sequence went out, or the contact replied (stop). */
export function stepSequence(cur, id, op, why, at) {
  if (!cur) return EMPTY; const e = ((cur.more && cur.more.enrolled) || []).find((v) => v.id === id); if (!e) return { error: "That enrollment is not in Sales.", code: 404 };
  if (op === "sent") e.done = (e.done || 0) + 1;
  else if (op === "stop") { e.status = "stopped"; e.why = one(why, 120) || "The contact replied"; e.stopped = dayOf(Date.parse(at)); }
  else return { error: "Use sent or stop.", code: 400 };
  return { next: cur, message: op === "sent" ? "Sequence step counted" : "Sequence stopped" };
}

export const routes = {
  "/forecast": ({ b, cur }) => setForecast(cur, b.deal, b.bucket),
  "/deal-edit": ({ b, cur, at }) => editDeal(cur, b, at),
  "/person": ({ b, cur }) => addPerson(cur, b),
  "/contact": ({ b, cur }) => addContact(cur, b),
  "/followup": ({ b, cur, at, person }) => followUp(cur, b.deal, b.op, at, person.name, b),
  "/update": ({ b, cur, at }) => decide(cur, b.id, b.ok, at),
  "/recap": ({ b, cur, at, person }) => saveRecap(cur, b, at, person.name),
  "/brief": ({ b, cur }) => askBrief(cur, b.customer),
  "/enroll": ({ b, cur, at }) => enroll(cur, b, at),
  "/sequence": ({ b, cur }) => addSequence(cur, b),
};

const json = (s, fail) => { try { const v = JSON.parse(s); if (!v || typeof v !== "object") throw 0; return v; } catch { fail("that needs one JSON object in single quotes"); } };
export const commands = {
  propose: { help: "propose <deal-id> <stage|value|close|forecast|person> <value or JSON> '<why, in their words>' '<where it came from>' [meeting-id]   a change that waits for the person's yes on the page; never change these fields yourself from a message",
    run: (a, { cur, save, fail }) => { if (a.length < 5) fail("propose needs a deal, a field, a value, why and the source"); save(propose(cur, { deal: a[0], field: a[1], to: a[1] === "person" ? json(a[2], fail) : a[2], why: a[3], src: a[4], meeting: a[5] })); } },
  proposed: { help: "proposed   the proposed updates that still wait, and the ones decided",
    run: (a, { cur, print }) => { const l = (cur && cur.more && cur.more.updates) || []; print(l.length ? l.map((u) => `${u.id} | ${u.deal} | ${u.field} -> ${typeof u.to === "object" ? u.to.name : u.to} | ${u.state || "WAITS"} | ${u.src}`).join("\n") : "No proposed updates."); } },
  forecast: { help: "forecast <deal-id> <commit|best|pipeline>   where an open deal sits in the forecast", run: (a, { cur, save }) => save(setForecast(cur, a[0], a[1])) },
  "deal-edit": { help: "deal-edit <deal-id> '<json: title, value, close, owner, competitors, notes>'   fields of a deal the person asked you to change", run: (a, { cur, save, fail, at }) => save(editDeal(cur, { ...json(a[1], fail), deal: a[0] }, at)) },
  person: { help: "person <deal-id> '<json: name, role, email, phone, dealRole>'   a person at the deal's customer, with their part in the deal", run: (a, { cur, save, fail }) => save(addPerson(cur, { ...json(a[1], fail), deal: a[0] })) },
  followup: { help: "followup <deal-id> <done|tomorrow>   the next step was done (a note is added), or moves to tomorrow", run: (a, { cur, save, at }) => save(followUp(cur, a[0], a[1], at, "Sales Assistant")) },
  recap: { help: "recap <meeting-id> '<json: notes, summary, actions: [{ text, who, on }], updates: [{ field, to, why }], draft>'   after a meeting: the notes, the recap, proposed updates and the follow-up draft",
    run: (a, { cur, save, fail, at }) => save(saveRecap(cur, { ...json(a[1], fail), meeting: a[0] }, at, "Sales Assistant")) },
  "meeting-brief": { help: "meeting-brief <meeting-id> '<json: questions: [], agenda: []>'   the open questions and a suggested agenda for a meeting's brief",
    run: (a, { cur, save, fail }) => { const b = json(a[1], fail); if (!cur || !(cur.meetings || []).some((m) => m.id === a[0])) fail("that meeting is not on the calendar"); const m = more(cur); m.meetings = m.meetings || {}; m.meetings[a[0]] = { ...(m.meetings[a[0]] || {}), questions: b.questions || [], agenda: b.agenda || [] }; save({ next: cur, message: "Brief saved" }); } },
  sequence: { help: "sequence '<json: name, steps: [{ day, what }]>'   add a sequence, or replace the one with that name", run: (a, { cur, save, fail }) => save(addSequence(cur, json(a[0], fail))) },
  enroll: { help: "enroll <sequence-id> <deal-id> '<contact name>'   start a sequence for a contact; each step is drafted on its day and waits for a yes", run: (a, { cur, save, at }) => save(enroll(cur, { seq: a[0], deal: a[1], contact: a[2] }, at)) },
  "sequence-step": { help: "sequence-step <enrollment-id> <sent|stop> ['why it stopped']   a step went out after a yes, or the contact replied and the sequence stops", run: (a, { cur, save, at }) => save(stepSequence(cur, a[0], a[1], a[2], at)) },
  sequences: { help: "sequences   the sequences and who is enrolled, with the step that is due", run: (a, { cur, print }) => { const m = (cur && cur.more) || {}; print([...(m.sequences || []).map((s) => `${s.id} | ${s.name} | ${s.steps.map((x) => `day ${x.day}: ${x.what}`).join("; ")}`), ...(m.enrolled || []).map((e) => `  ${e.id} | ${e.seq} | ${e.deal} | ${e.contact} | started ${e.start} | ${e.done} sent | ${e.status}`)].join("\n") || "No sequences."); } },
};
