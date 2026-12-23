// Sales: what the page added in 0.3.1, kept under one key of desk/data/sales.json, `more`, so the records the
// agents already write (deals, customers, timeline, meetings, quotes) keep their shape. Checked here, on every save.
//   more.deals[<deal id>]         { forecast: commit|best|pipeline, stageAt: "<ISO time>", people: [{ name, role }], competitors, notes }
//   more.customers[<customer id>] { brief: true }           the research brief was asked for
//   more.meetings[<meeting id>]   { notes, questions: [], agenda: [], recap: { summary, actions: [{ text, who, on }] } }
//   more.updates                  [{ id, deal, field: stage|value|close|forecast|person, to, why, src, meeting?, state?: accepted|rejected, at }]
//   more.sequences                [{ id, name, steps: [{ day, what }] }]
//   more.enrolled                 [{ id, seq, deal, contact, start: "YYYY-MM-DD", done, status: active|stopped, why?, stopped? }]
export const FORECAST = ["commit", "best", "pipeline"];
export const FIELDS = ["stage", "value", "close", "forecast", "person"];
const DAY = /^\d{4}-\d\d-\d\d$/;
const one = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const text = (v, max) => String(v == null ? "" : v).replace(/\r/g, "").replace(/\s*[–—]\s*/g, ", ").trim().slice(0, max);
const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
const list = (v, max, n) => (Array.isArray(v) ? v : []).map((x) => text(x, max)).filter(Boolean).slice(0, n);

/** The value a proposed update carries, checked for its field; null when it is not usable. */
export function updateValue(field, to, stages) {
  if (field === "stage") return stages.includes(to) && to !== "lost" ? to : null;
  if (field === "value") { const n = Number(String(to).replace(/[$,\s]/g, "")); return isFinite(n) && n >= 0 && n <= 10000000 ? Math.round(n * 100) / 100 : null; }
  if (field === "close") return DAY.test(String(to)) ? to : null;
  if (field === "forecast") return FORECAST.includes(to) ? to : null;
  if (field === "person") { const name = one(to && to.name, 80); return name ? { name, ...(one(to.role, 60) ? { role: one(to.role, 60) } : {}), ...(one(to.dealRole, 60) ? { dealRole: one(to.dealRole, 60) } : {}) } : null; }
  return null;
}
/** Lays the checked `more` of `g` onto `d` (already built), adding to `problems` what cannot be kept. */
export function extend(d, g, problems, stages) {
  const m = (g && g.more) || {}, out = {};
  const deals = new Set(d.deals.map((x) => x.id)), customers = new Set(d.customers.map((c) => c.id)), meetings = new Set(d.meetings.map((x) => x.id));
  for (const [id, v] of Object.entries(m.deals || {})) {
    if (!deals.has(id) || !v || typeof v !== "object") continue; // a deal that is gone takes its extras with it
    const o = {};
    if (v.forecast != null) { if (FORECAST.includes(v.forecast)) o.forecast = v.forecast; else problems.push(`deal ${id}: forecast must be commit, best or pipeline`); }
    if (v.stageAt && !isNaN(Date.parse(v.stageAt))) o.stageAt = String(v.stageAt);
    const people = []; for (const p of Array.isArray(v.people) ? v.people : []) { const name = one(p && p.name, 80); if (name && !people.some((q) => q.name === name)) people.push({ name, ...(one(p.role, 60) ? { role: one(p.role, 60) } : {}) }); }
    if (people.length) o.people = people.slice(0, 12);
    for (const k of ["competitors", "notes"]) if (text(v[k], 600)) o[k] = text(v[k], 600);
    if (Object.keys(o).length) (out.deals = out.deals || {})[id] = o;
  }
  for (const [id, v] of Object.entries(m.customers || {})) if (customers.has(id) && v && v.brief) (out.customers = out.customers || {})[id] = { brief: true };
  for (const [id, v] of Object.entries(m.meetings || {})) {
    if (!meetings.has(id) || !v || typeof v !== "object") continue;
    const o = {};
    if (text(v.notes, 4000)) o.notes = text(v.notes, 4000);
    if (list(v.questions, 200, 8).length) o.questions = list(v.questions, 200, 8);
    if (list(v.agenda, 200, 8).length) o.agenda = list(v.agenda, 200, 8);
    if (v.recap && text(v.recap.summary, 800)) {
      const actions = [];
      for (const a of Array.isArray(v.recap.actions) ? v.recap.actions : []) { const t = text(a && a.text, 240); if (!t) continue; if (a.on && !DAY.test(String(a.on))) { problems.push(`meeting ${id}: an action item's day must be YYYY-MM-DD`); continue; } actions.push({ text: t, who: one(a.who, 60) || "You", ...(a.on ? { on: a.on } : {}) }); }
      o.recap = { summary: text(v.recap.summary, 800), actions: actions.slice(0, 12) };
    }
    if (Object.keys(o).length) (out.meetings = out.meetings || {})[id] = o;
  }
  const seen = new Set();
  for (const u of Array.isArray(m.updates) ? m.updates : []) {
    const id = slug(u && u.id); if (!id || seen.has(id) || !deals.has(u.deal)) continue;
    if (!FIELDS.includes(u.field)) { problems.push(`proposed update ${id}: field must be one of ${FIELDS.join(", ")}`); continue; }
    const to = updateValue(u.field, u.to, stages); if (to == null) { problems.push(`proposed update ${id}: "${one(JSON.stringify(u.to), 60)}" is not a usable ${u.field}`); continue; }
    if (!text(u.why, 400) || !one(u.src, 160)) { problems.push(`proposed update ${id}: say why, and where it came from (src)`); continue; }
    seen.add(id);
    const o = { id, deal: u.deal, field: u.field, to, why: text(u.why, 400), src: one(u.src, 160) };
    if (u.meeting && meetings.has(u.meeting)) o.meeting = u.meeting;
    if (u.state === "accepted" || u.state === "rejected") { o.state = u.state; if (u.at && !isNaN(Date.parse(u.at))) o.at = String(u.at); }
    (out.updates = out.updates || []).push(o);
  }
  if (out.updates) out.updates = out.updates.slice(-200);
  const seqs = new Set();
  for (const s of Array.isArray(m.sequences) ? m.sequences : []) {
    const id = slug(s && (s.id || s.name)), name = one(s && s.name, 80); if (!id || !name || seqs.has(id)) continue;
    const steps = []; for (const st of Array.isArray(s.steps) ? s.steps : []) { const day = Number(st && st.day), what = text(st && st.what, 200); if (Number.isInteger(day) && day >= 0 && day <= 365 && what) steps.push({ day, what }); }
    if (!steps.length) { problems.push(`sequence ${id}: it needs at least one step with a day and what to do`); continue; }
    seqs.add(id); (out.sequences = out.sequences || []).push({ id, name, steps: steps.sort((a, b) => a.day - b.day).slice(0, 10) });
  }
  const en = new Set();
  for (const e of Array.isArray(m.enrolled) ? m.enrolled : []) {
    const id = slug(e && e.id); if (!id || en.has(id) || !deals.has(e.deal) || !seqs.has(e.seq)) continue;
    if (!DAY.test(String(e.start)) || !one(e.contact, 80)) { problems.push(`enrollment ${id}: it needs a contact and a start day (YYYY-MM-DD)`); continue; }
    en.add(id);
    const o = { id, seq: e.seq, deal: e.deal, contact: one(e.contact, 80), start: e.start, done: Math.max(0, Math.min(20, Number(e.done) || 0)), status: e.status === "stopped" ? "stopped" : "active" };
    if (o.status === "stopped") { if (one(e.why, 120)) o.why = one(e.why, 120); if (DAY.test(String(e.stopped))) o.stopped = e.stopped; }
    (out.enrolled = out.enrolled || []).push(o);
  }
  if (Object.keys(out).length) d.more = out;
}
/** The person's own part of `more`, for the deals, customers and meetings that stay when the example leaves. */
export function ownedMore(more, own, sample) {
  if (!more) return undefined;
  const deals = new Set(own.deals.map((x) => x.id)), customers = new Set(own.customers.map((c) => c.id)), meetings = new Set(own.meetings.map((x) => x.id));
  const pick = (o, keep) => Object.fromEntries(Object.entries(o || {}).filter(([id]) => keep.has(id)));
  const sSeq = new Set(((sample && sample.more && sample.more.sequences) || []).map((s) => s.id));
  const sequences = (more.sequences || []).filter((s) => !sSeq.has(s.id)), seqs = new Set(sequences.map((s) => s.id));
  return { deals: pick(more.deals, deals), customers: pick(more.customers, customers), meetings: pick(more.meetings, meetings), updates: (more.updates || []).filter((u) => deals.has(u.deal)), sequences, enrolled: (more.enrolled || []).filter((e) => deals.has(e.deal) && seqs.has(e.seq)) };
}
