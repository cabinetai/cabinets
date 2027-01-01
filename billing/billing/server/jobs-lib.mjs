// Finished jobs that were never invoiced: work the calendar, a client's email or a photo of a job note shows was
// done, with no invoice for it. The owner decides on the page: make the invoice, already billed, or not a job.
//
// A job says where it was seen, and never carries a price nobody stated:
//   calendar   { title, when }          the calendar entry, as it is written there
//   said       { text, on, path }       the client's own words, checked word for word against the saved email
//   photo      the photo of the owner's note, with the words read from it in a .txt file beside it
//   price      { path, quote }          the line that states the price (an accepted quote, an email, the note)
//
// What the owner answered is kept: an agent that finds the same job again changes nothing.
import { cell, checkQuote, amountForms, showsAmount, fold, freeId } from "./spend-lib.mjs";
import { calendar } from "./files-lib.mjs";

const ID = /^[a-z0-9][a-z0-9-]{0,60}$/;
const PHOTO = /^incoming\/photos\/[^/]+\.(jpe?g|png|webp)$/i;
const LOOK_BACK = 180;
const utc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const realDay = (s) => /^\d{4}-\d\d-\d\d$/.test(String(s || "")) && new Date(utc(s)).toISOString().slice(0, 10) === s;
const gap = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
const text = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max || 110);
const plain = (s) => String(s || "").replace(/^\[DEMO\]\s*/, "").trim().toLowerCase();
const slug = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60).replace(/-$/, "");
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Invoices and drafts for the same client dated on the job's day or up to 60 days after: one may be for this job. */
function near(l, job) {
  // An invoice made here from another finished job is for that job, not this one.
  const taken = new Set((l.jobs || []).filter((x) => x.id !== job.id && x.draft).map((x) => x.draft));
  return (l.invoices || []).concat(l.drafts || []).filter((x) => x.id !== job.draft && !taken.has(x.id) && plain(x.client) === plain(job.client) && x.issued && gap(job.on, x.issued) >= 0 && gap(job.on, x.issued) <= 60);
}

/** Where a job stands: open, drafted, invoiced, billed (the owner said), notjob (the owner said), covered. */
export function buildJobs(given, l, problems) {
  const out = [], seen = new Set(), all = { ...l, jobs: Array.isArray(given) ? given : [] };
  for (const raw of Array.isArray(given) ? given : []) {
    const j = JSON.parse(JSON.stringify(raw)), at = "job " + (j.id || j.client || "?");
    if (!ID.test(j.id || "") || seen.has(j.id)) { problems.push(`${at}: its id is missing or used twice`); continue; }
    seen.add(j.id);
    if (!text(j.client) || !text(j.what) || !realDay(j.on)) problems.push(`${at}: it needs a client, what was done and the day`);
    if (!Array.isArray(j.lines) || !j.lines.length || j.lines.some((x) => !text(x.description) || (x.amount != null && !(x.amount > 0)))) { problems.push(`${at}: its lines need what was done, and a price above 0 or none`); continue; }
    // Taken off the list, its invoice can be put back, so the job still knows it.
    const on = (l.drafts || []).concat(l.invoices || []).some((x) => x.id === j.draft);
    if (j.draft && !on && !(l.removed && Object.hasOwn(l.removed, j.draft))) delete j.draft;
    j.amount = j.lines.every((x) => x.amount != null) ? j.lines.reduce((c, x) => c + Math.round(x.amount * 100), 0) / 100 : null;
    const clash = j.checked ? null : near(all, j)[0];
    if (clash) j.covered = clash.number; else delete j.covered;
    j.state = j.answer ? (j.answer.how === "billed" ? "billed" : "notjob") : j.draft && on ? ((l.drafts || []).some((x) => x.id === j.draft) ? "drafted" : "invoiced") : clash ? "covered" : "open";
    out.push(j);
  }
  const rank = { open: 0, drafted: 1, covered: 2, invoiced: 3, billed: 4, notjob: 5 };
  return out.sort((a, b) => rank[a.state] - rank[b.state] || a.on.localeCompare(b.on) || a.id.localeCompare(b.id));
}

/** Two jobs for one client on one day: the same one, unless the calendar, the email or the photo shows they are two. */
function sameJob(a, b) {
  if (fold(a.client) !== fold(b.client)) return false;
  if (fold(a.what) === fold(b.what)) return true;
  if (a.photo && b.photo) return a.photo === b.photo;
  if (a.calendar && b.calendar) return fold(a.calendar.title) === fold(b.calendar.title);
  return !(a.said && b.said) || a.said.path === b.said.path;
}

/** The jobs the agent found. Every fact is checked; a job that may be on an invoice already is refused until it says why not. */
export function upsertJobs(l, list, root, now) {
  const notes = [], problems = [], entries = calendar(root);
  l.jobs = l.jobs || [];
  for (const raw of Array.isArray(list) ? list : []) {
    const client = text(raw.client, 80), what = text(raw.what || (raw.lines && raw.lines[0] && raw.lines[0].description)), at = `job for ${client || "?"}`;
    if (!client || !what) { problems.push(`${at}: say the client and what was done`); continue; }
    if (!realDay(raw.on) || raw.on > now) { problems.push(`${at}: the day it was done is YYYY-MM-DD, today or earlier`); continue; }
    if (gap(raw.on, now) > LOOK_BACK) { problems.push(`${at}: that is more than ${LOOK_BACK} days ago. Leave it out.`); continue; }
    if (raw.email && !EMAIL.test(raw.email)) { problems.push(`${at}: that email address does not look right`); continue; }
    const id = ID.test(raw.id || "") ? raw.id : freeId(l.jobs, slug(`job-${client}-${raw.on}`), (x) => sameJob(x, { ...raw, client, what })), old = l.jobs.find((x) => x.id === id || (raw.photo && x.photo === raw.photo));
    if (old && (old.answer || old.draft || old.edited)) { notes.push(`kept: the owner already answered ${old.id}`); continue; }
    const j = { id: old ? old.id : id, client, what, on: raw.on };
    if (raw.contact) j.contact = text(raw.contact, 80);
    if (raw.email) j.email = raw.email;
    if (raw.calendar && text(raw.calendar.title)) j.calendar = { title: text(raw.calendar.title), when: text(raw.calendar.when, 40) };
    // A calendar file in the cabinet settles the day: the entry with that title is on it, and was not cancelled.
    const named = j.calendar ? entries.filter((e) => fold(e.title) === fold(j.calendar.title)) : [];
    if (named.length && !named.some((e) => !e.cancelled && (e.repeats || (gap(e.from, raw.on) >= (e.utc ? -1 : 0) && gap(raw.on, e.to) >= (e.utc ? -1 : 0))))) {
      const live = named.filter((e) => !e.cancelled);
      problems.push(live.length ? `${at}: the calendar has "${j.calendar.title}" on ${live.map((e) => e.from).join(" and ")}, not on ${raw.on}` : `${at}: "${j.calendar.title}" was cancelled in the calendar. Leave it out.`); continue;
    }
    if (raw.said) {
      const q = checkQuote(root, { path: raw.said.path, quote: raw.said.text }, null, at + ", their words"); if (q.error) { problems.push(q.error); continue; }
      if (!realDay(raw.said.on) || raw.said.on > now) { problems.push(`${at}: the day they wrote is YYYY-MM-DD, today or earlier`); continue; }
      j.said = { text: q.quote, on: raw.said.on, path: q.path };
    }
    if (raw.photo) { if (!PHOTO.test(raw.photo)) { problems.push(`${at}: the photo is one of the files photos prints`); continue; } j.photo = raw.photo; }
    if (!j.calendar && !j.said && !j.photo) { problems.push(`${at}: say where it shows the job was done: the calendar entry, their words, or the photo`); continue; }
    const lines = (Array.isArray(raw.lines) && raw.lines.length ? raw.lines : [{ description: what }]).slice(0, 12).map((x) => {
      const n = x.amount == null || x.amount === "" ? null : Number(String(x.amount).replace(/[$,\s]/g, ""));
      return { description: text(x.description), amount: n };
    });
    if (lines.some((x) => !x.description || (x.amount !== null && !(x.amount > 0 && x.amount < 1000000)))) { problems.push(`${at}: each line is what was done, and its price or none`); continue; }
    const priced = lines.filter((x) => x.amount !== null);
    if (priced.length) {
      const p = raw.price || (j.photo ? { path: j.photo.replace(/\.[^.]+$/, ".txt"), quote: raw.quote } : null);
      if (!p) { problems.push(`${at}: a price needs the line that states it (price: { path, quote }). Without one, leave the amount out and the owner types it.`); continue; }
      const q = checkQuote(root, p, null, at + ", the price"); if (q.error) { problems.push(q.error); continue; }
      const total = priced.reduce((c, x) => c + Math.round(x.amount * 100), 0) / 100, shows = (n) => amountForms(n).some((f) => showsAmount(q.quote, f));
      if (!shows(total) && !priced.every((x) => shows(x.amount))) { problems.push(`${at}: the quote does not show ${total.toFixed(2)}. Quote the line that says it, or leave the price out.`); continue; }
      j.price = { path: q.path, quote: q.quote, from: text((raw.price || {}).from, 80) || (j.photo ? "your note" : "") };
    }
    j.lines = lines;
    if (raw.checked || j.photo) j.checked = text(raw.checked, 160) || "the owner's own note";
    const clash = j.checked ? null : near(l, j)[0];
    if (clash) { problems.push(`${at}: ${clash.number} went to them on ${clash.issued}, after this job. If it is for this job, leave the job out. If it is for other work, add "checked": "<why it is not this job>".`); continue; }
    if (old) l.jobs[l.jobs.indexOf(old)] = j; else { l.jobs.push(j); notes.push(`new: ${id}`); }
  }
  return { notes, problems };
}

const find = (l, id) => (l.jobs || []).find((x) => x.id === id);
/** The owner's answer: "billed" (it is on an invoice already), "not" (not a job), or null to put it back. */
export function answerJob(l, id, how, by, now) {
  const j = find(l, id); if (!j) return { error: "That job is not on the list any more. Reload and try again.", code: 404 };
  if (how === null) { if (!j.answer) return { error: "It is on the list already.", code: 409 }; delete j.answer; return { note: `${j.client}: back on the list` }; }
  if (how !== "billed" && how !== "not") return { error: "Say billed or not.", code: 400 };
  if (j.draft && (l.drafts || []).some((x) => x.id === j.draft)) return { error: "Its invoice is drafted. Discard the draft first.", code: 409 };
  j.answer = { how, by, on: now };
  return { note: `${j.client}: ${how === "billed" ? "already billed" : "not a job"}` };
}

/** The jobs as the agent reads them, one line each. */
export function jobsText(l, money) {
  const open = (l.jobs || []).filter((j) => j.state === "open"), cur = (l.profit || {}).currency || (l.business || {}).currency || "USD";
  const say = { open: "NOT INVOICED", drafted: "drafted", invoiced: "invoiced", billed: "the owner said it is billed", notjob: "the owner said it is not a job" };
  return [open.length ? `Finished jobs not invoiced: ${open.length}.` : "Every finished job on the list is dealt with."]
    .concat((l.jobs || []).map((j) => `- ${j.id} | ${j.on} | ${cell(j.client)} | ${cell(j.what)} | ${j.amount == null ? "no price stated" : money(j.amount, cur)} | ${j.state === "covered" ? `hidden: ${j.covered} came after it and may be for it` : say[j.state]}`)).join("\n");
}
