// Money Drawer's money helper: the one place the money list is checked, counted and written: invoices (money in),
// bills and receipts (money out, in spend-lib.mjs) and the profit worked out from them.
// The page's server (main.mjs) and the agents (through ../money.mjs) all use it, so the page, the agents and the
// file never disagree. Every total, every "days late", every month's profit and every reminder's numbers come
// from here. An agent never types one. Invoices drafted for a job: see invoice-lib.mjs.
//
//   node billing/money.mjs show                      who owes, most overdue first, with the totals
//   node billing/money.mjs add @<file.json>          add or update invoices from what was read (a list)
//   node billing/money.mjs import <file.csv>         the same, from an accounting tool's export
//   node billing/money.mjs paid <id> <date> [how]    a payment was found
//   node billing/money.mjs said <id> <date> "<their words>" [--promised <date>] [--dispute "<why>"]
//   node billing/money.mjs draft <id>                the reminder to send: to, subject, words (or why not)
//   node billing/money.mjs draft <id> --set @<file> [--asked]   new words, when the owner asked for them
//   node billing/money.mjs asked <id> [--cancel]     a reminder waits in the chat for the owner's OK (or no longer does)
//   node billing/money.mjs sent <id> [date]          a reminder went out after the owner approved it
//   node billing/money.mjs remove <id>               the owner said this is not an invoice of theirs
//   node billing/money.mjs business [--name ..] [--from ..] [--pay ..] [--currency ..] [--terms <days>]
//   node billing/money.mjs check                     checks and counts, writes nothing
//   node billing/money.mjs bills [@<file.json>]      list the bills, or add or update them from what was read (a list)
//   node billing/money.mjs receipts [@<file.json>]   list the receipts, or add or update them (a list)
//   node billing/money.mjs bill-paid <id> <date> [how]   the owner paid a bill (a payment confirmation was found)
//   node billing/money.mjs profit                    money in, money out and what is left, by month
//   node billing/money.mjs plan                      budgets this month, the tax set-aside, costs that come back, the next 90 days
//   node billing/money.mjs year-end <year>           the year for the accountant, saved as Exports/Year-end <year>.csv
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSpend, profit, cash, billsSum, upsertSpend, setBillPaid, CAT_LABEL } from "./spend-lib.mjs";
import { checkPlan, budget, taxSum, recurring, recurringSum, expected, forecast, years, yearEnd, byKind, yearCsv } from "./plan-lib.mjs";

const fromEnv = process.env.CABINET_APP_DIR;
export const appDir = fromEnv && path.isAbsolute(fromEnv) ? fromEnv : path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const root = path.dirname(appDir);
export const dataDir = path.join(appDir, "data");
const FILE = path.join(dataDir, "latest.json");

export const DAY = /^\d{4}-\d\d-\d\d$/;
const ID = /^[a-z0-9][a-z0-9-]{0,60}$/;
const FACTS = ["number", "client", "contact", "email", "amount", "currency", "issued", "due", "for", "payLink", "source", "ref"];
const SOURCES = ["gmail", "csv", "stripe", "file", "billing"];
export const TONES = ["heads-up", "nudge", "firm", "final"];
export const TONE_LABEL = { "heads-up": "Heads-up", nudge: "Friendly nudge", firm: "Firm reminder", final: "Final notice" };
// Words a reminder never uses: no threats, no legal action, no fees the invoice did not state.
const HARSH = /\b(legal|lawyers?|attorneys?|solicitors?|court|sue|lawsuit|collections?|debt collector|late fees?|interest|penalt(y|ies)|surcharge|credit (score|rating|bureau)|report you)\b/i;
const DASH = /[–—]| - /;
const SYMBOL = { "$": "USD", "€": "EUR", "£": "GBP", "₪": "ILS" };

export const iso = (d) => { const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
export const today = () => iso(new Date());
const utc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
const addDays = (day, n) => new Date(utc(day) + n * 86400000).toISOString().slice(0, 10);
const realDay = (s) => DAY.test(String(s || "")) && new Date(utc(s)).toISOString().slice(0, 10) === s;
const cents = (n) => Math.round(Number(n) * 100);
export function money(n, cur) {
  // Cents only when there are any: "$1,900", "$1,091.50".
  const d = Math.round(n * 100) % 100 ? 2 : 0;
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency: cur, minimumFractionDigits: d, maximumFractionDigits: d }).format(n); } catch { return `${Number(n).toFixed(d)} ${cur}`; }
}
// "November 18", with the year only when it is not the year of `ref`.
export function longDate(day, ref) {
  const d = new Date(utc(day));
  return d.toLocaleDateString("en-US", Object.assign({ month: "long", day: "numeric", timeZone: "UTC" }, ref && ref.slice(0, 4) !== day.slice(0, 4) ? { year: "numeric" } : {}));
}
export const weekday = (day) => new Date(utc(day)).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max || 160);
export const slug = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

export function current() {
  let raw;
  try { raw = fs.readFileSync(FILE, "utf8"); } catch (error) {
    if (error.code === "ENOENT") return { business: {}, invoices: [], drafts: [], bills: [], receipts: [] };
    throw error;
  }
  const ledger = JSON.parse(raw);
  if (!Array.isArray(ledger?.invoices) || ["drafts", "bills", "receipts"].some(key => ledger[key] != null && !Array.isArray(ledger[key]))) {
    throw Error("The saved ledger has an invalid record list.");
  }
  return ledger;
}
export const hasList = () => fs.existsSync(FILE);
export const relFile = () => path.relative(root, FILE).split(path.sep).join("/");

// Where an invoice stands on `day`. One word, used by the page, the agent and the drafts.
export function stateOf(inv, day) {
  if (inv.paid) return "paid";
  if (inv.dispute) return "disputed";
  if (inv.noChase) return "quiet";
  if (inv.promised && inv.promised.date >= day) return "promised";
  return daysBetween(inv.due, day) > 0 ? "overdue" : "notdue";
}
// The tone follows how late it is, and never jumps ahead of the reminders already sent:
// a first message is at most firm, however old the invoice.
export function toneOf(inv, day) {
  const late = daysBetween(inv.due, day);
  const byAge = late <= 0 ? 0 : late <= 14 ? 1 : late <= 44 ? 2 : 3;
  return TONES[Math.min(byAge, late <= 0 ? 0 : (inv.reminders || []).length + 2)];
}
export function bucketOf(late) { return late <= 0 ? "notDue" : late <= 30 ? "d1to30" : late <= 60 ? "d31to60" : "over60"; }

// The helper's own reminder: short, specific, polite. Number, amount, due date, how to pay.
export function reminder(inv, business, day) {
  const tone = toneOf(inv, day), late = daysBetween(inv.due, day), amt = money(inv.amount, inv.currency), due = longDate(inv.due, day);
  const first = line(inv.contact, 60).split(" ")[0];
  const pay = inv.payLink ? `You can pay here: ${inv.payLink}` : business && business.pay ? `How to pay: ${business.pay}` : "The payment details are on the invoice.";
  const broke = inv.promised && inv.promised.date < day ? ` You mentioned it would be paid by ${longDate(inv.promised.date, day)}.` : "";
  const days = late === 1 ? "1 day" : `${late} days`;
  const already = "If you have already paid, thank you, and please ignore this.";
  const body = {
    "heads-up": [`A quick note that invoice ${inv.number} for ${amt} is due on ${due}.`, pay],
    nudge: [`Invoice ${inv.number} for ${amt} was due on ${due} and is still open on my side.${broke} Could you take a look?`, pay, already],
    firm: [`Invoice ${inv.number} for ${amt} was due on ${due} and is now ${days} late.${broke} Please pay it this week, or reply to tell me when it will be paid.`, pay, already],
    final: [`This is a final reminder about invoice ${inv.number} for ${amt}. It was due on ${due} and is now ${days} late.${broke} Please pay it by ${longDate(addDays(day, 7), day)}, or reply today so we can agree a date.`, pay, "If something on the invoice is wrong, tell me and I will fix it."],
  }[tone];
  const subject = { "heads-up": `Invoice ${inv.number} is due ${due}`, nudge: `Invoice ${inv.number}, due ${due}`, firm: `Reminder: invoice ${inv.number} is ${days} late`, final: `Final reminder: invoice ${inv.number}` }[tone];
  const from = (business && (business.from || business.name)) || "";
  return { tone, subject, text: [first ? `Hi ${first},` : "Hello,", ...body, "Thank you," + (from ? "\n" + from : "")].join("\n\n") };
}
// What is wrong with reminder words someone else wrote, or null. The owner's own words are theirs:
// the page saves them as typed and the agent is told when they read as a threat.
export function harsh(text) { const m = HARSH.exec(String(text || "")); return m ? m[0] : null; }

// Checks and counts. Writes nothing. Returns the list as it would be written, and what is wrong with it.
export function build(given, now = today()) {
  const problems = [], l = { asOf: now, business: {}, invoices: [] };
  const b = (given && given.business) || {};
  for (const k of ["name", "from", "pay", "currency"]) if (b[k]) l.business[k] = line(b[k], k === "pay" ? 200 : 80);
  if (Number.isInteger(b.terms) && b.terms >= 0 && b.terms <= 120) l.business.terms = b.terms;
  const seen = new Set();
  for (const raw of (given && given.invoices) || []) {
    const inv = JSON.parse(JSON.stringify(raw)), at = inv.number || inv.id || "an invoice";
    if (!ID.test(inv.id || "")) { problems.push(`${at}: the id must be lowercase letters, digits and hyphens`); continue; }
    if (seen.has(inv.id)) { problems.push(`${inv.id}: listed twice`); continue; }
    seen.add(inv.id);
    if (!line(inv.number)) problems.push(`${inv.id}: no invoice number`);
    if (!line(inv.client)) problems.push(`${inv.id}: no client name`);
    if (typeof inv.amount !== "number" || !(inv.amount > 0) || !isFinite(inv.amount)) problems.push(`${inv.id}: the amount must be a number above 0, as the invoice states it`);
    if (!/^[A-Z]{3}$/.test(inv.currency || "")) problems.push(`${inv.id}: the currency must be three letters (USD, EUR, GBP), as on the invoice`);
    if (!realDay(inv.due)) problems.push(`${inv.id}: the due date must be YYYY-MM-DD`);
    if (inv.issued && !realDay(inv.issued)) problems.push(`${inv.id}: the invoice date must be YYYY-MM-DD`);
    if (inv.source && !SOURCES.includes(inv.source)) problems.push(`${inv.id}: source is one of ${SOURCES.join(", ")}`);
    if (inv.paid && inv.paid.on && !realDay(inv.paid.on)) problems.push(`${inv.id}: the paid date must be YYYY-MM-DD`);
    if (inv.promised && !realDay(inv.promised.date)) problems.push(`${inv.id}: the promised date must be YYYY-MM-DD`);
    if (inv.said && (!line(inv.said.text) || !realDay(inv.said.on))) problems.push(`${inv.id}: what they said needs their words and its date`);
    if (problems.length) { l.invoices.push(inv); continue; }
    inv.state = stateOf(inv, now);
    inv.daysLate = Math.max(0, daysBetween(inv.due, now));
    // A reminder exists only for an invoice that may be chased today.
    if (inv.state === "overdue" || inv.state === "notdue") {
      const r = reminder(inv, l.business, now);
      inv.reminder = inv.draft && inv.draft.text ? { tone: r.tone, subject: r.subject, text: inv.draft.text } : r;
    } else delete inv.reminder;
    l.invoices.push(inv);
  }
  // Most overdue first, then what is waiting, then what is not due yet, then paid (newest first).
  const rank = { overdue: 0, promised: 1, disputed: 2, quiet: 3, notdue: 4, paid: 5 };
  l.invoices.sort((a, b2) => (rank[a.state] - rank[b2.state]) || (a.state === "paid" ? (b2.paid.on || "").localeCompare(a.paid.on || "") : a.state === "notdue" ? a.due.localeCompare(b2.due) : b2.daysLate - a.daysLate) || a.id.localeCompare(b2.id));
  l.drafts = buildDrafts(given && given.drafts, seen, problems);
  const sp = buildSpend(given, now); l.bills = sp.bills; l.receipts = sp.receipts; problems.push(...sp.problems);
  // What the owner set for planning: budgets, the tax rate, the payees that are not recurring (plan-lib.mjs).
  Object.assign(l, checkPlan(given, problems));
  if (!problems.length) {
    l.totals = totals(l.invoices);
    const cur = (l.totals[0] || {}).currency || l.business.currency || (l.invoices[0] || l.receipts[0] || l.bills[0] || {}).currency || "USD";
    l.stats = stats(l.invoices, now, cur);
    l.profit = profit(l.invoices, l.bills, l.receipts, now, cur);
    l.recurring = recurring(l.bills, l.receipts, now, cur, l.notRecurring);
    l.recurringSum = recurringSum(l.recurring);
    const exp = expected(l.invoices, l.bills, l.recurring, now, cur, stateOf);
    l.cash = cash(l.invoices, l.bills, l.receipts, now, cur, stateOf, exp);
    l.forecast = forecast(exp, now, cur);
    l.billsSum = billsSum(l.bills, now, cur);
    l.budget = budget(l.budgets, l.bills, l.receipts, now, cur);
    l.taxSum = taxSum(l.tax, l.invoices, now, cur);
    l.years = years(l.invoices, l.bills, l.receipts, now, cur);
  }
  return { l, problems };
}
// Invoices drafted for a job (invoice-lib.mjs), not sent yet. Each line is what was done and its price; the total is
// added here from the lines, in cents, so a draft can never disagree with its own lines.
function buildDrafts(list, invoiceIds, problems) {
  const out = [], seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const d = JSON.parse(JSON.stringify(raw)), at = d.number || d.id || "a draft";
    if (!ID.test(d.id || "") || invoiceIds.has(d.id) || seen.has(d.id)) { problems.push(`draft ${at}: its id is missing or used twice`); continue; }
    seen.add(d.id);
    if (!line(d.number) || !line(d.client) || !realDay(d.issued) || !realDay(d.due) || !/^[A-Z]{3}$/.test(d.currency || "")) problems.push(`draft ${d.id}: it needs a number, a client, a currency and its two dates`);
    if (!Array.isArray(d.lines) || !d.lines.length) { problems.push(`draft ${d.id}: it has no lines`); continue; }
    let c = 0;
    for (const x of d.lines) {
      if (!(x.amount > 0) || !line(x.description)) { problems.push(`draft ${d.id}: a line needs what was done and its amount`); continue; }
      c += cents(x.amount);
    }
    d.amount = c / 100;
    out.push(d);
  }
  return out.sort((a, b) => a.number.localeCompare(b.number));
}
// Sums in cents, one line per currency, largest first. Money that is still owed counts whether or not it is chased,
// but what is not chased (disputed, or the owner said don't chase) is held apart: it is in `outstanding` and in
// `notChased`, never in `overdue` or the ageing buckets, so "overdue" is only money a reminder can go out for.
export function totals(invoices) {
  const by = {};
  for (const inv of invoices) {
    if (inv.state === "paid") continue;
    const t = (by[inv.currency] = by[inv.currency] || { currency: inv.currency, outstanding: 0, overdue: 0, notChased: 0, count: 0, ageing: { notDue: 0, d1to30: 0, d31to60: 0, over60: 0 } });
    const c = cents(inv.amount);
    t.outstanding += c; t.count += 1;
    if (inv.state === "disputed" || inv.state === "quiet") { t.notChased += c; continue; }
    t.ageing[bucketOf(inv.daysLate)] += c;
    if (inv.daysLate > 0) t.overdue += c;
  }
  const unc = (t) => ({ ...t, outstanding: t.outstanding / 100, overdue: t.overdue / 100, notChased: t.notChased / 100, ageing: Object.fromEntries(Object.entries(t.ageing).map(([k, v]) => [k, v / 100])) });
  return Object.values(by).sort((a, b) => b.outstanding - a.outstanding).map(unc);
}
// The numbers behind the Paid and Clients boxes: money in by week and by month, and how each client pays.
// Weeks start on Monday. A payment with no known day is counted in no week. Money in is in one currency (`cur`).
export function stats(invoices, now, cur) {
  const monday = addDays(now, -((new Date(utc(now)).getUTCDay() + 6) % 7));
  const weeks = Array.from({ length: 8 }, (_, i) => ({ start: addDays(monday, (i - 7) * 7), amount: 0, count: 0 }));
  const month = now.slice(0, 7), prev = new Date(Date.UTC(+now.slice(0, 4), +now.slice(5, 7) - 2, 1)).toISOString().slice(0, 7);
  const m = { [month]: 0, [prev]: 0 }, by = {};
  let undated = 0;
  for (const inv of invoices) {
    const key = inv.client + "\u0000" + inv.currency;
    const c = (by[key] = by[key] || { client: inv.client, currency: inv.currency, open: 0, overdue: 0, openCount: 0, paidCount: 0, lateSum: 0, dated: 0, invoices: 0 });
    c.invoices += 1;
    if (inv.state !== "paid") { c.open += cents(inv.amount); c.openCount += 1; if (inv.daysLate > 0 && inv.state !== "disputed" && inv.state !== "quiet") c.overdue += cents(inv.amount); continue; }
    c.paidCount += 1;
    if (!inv.paid.on) { undated += 1; continue; }
    c.lateSum += daysBetween(inv.due, inv.paid.on); c.dated += 1;
    if (inv.currency !== cur) continue;
    const w = weeks.find((x) => inv.paid.on >= x.start && inv.paid.on < addDays(x.start, 7));
    if (w) { w.amount += cents(inv.amount); w.count += 1; }
    const k = inv.paid.on.slice(0, 7); if (k in m) m[k] += cents(inv.amount);
  }
  const clients = Object.values(by).map((c) => ({ client: c.client, currency: c.currency, open: c.open / 100, overdue: c.overdue / 100, openCount: c.openCount, invoices: c.invoices, paidCount: c.paidCount,
    // Days from the due date to the payment, averaged over the payments whose day is known. Below 0 is early.
    usualDaysLate: c.dated ? Math.round(c.lateSum / c.dated) : null })).sort((a, b) => b.open - a.open || a.client.localeCompare(b.client));
  return { currency: cur || null, weeks: weeks.map((w) => ({ ...w, amount: w.amount / 100 })), thisMonth: { month, amount: m[month] / 100 }, lastMonth: { month: prev, amount: m[prev] / 100 }, undated, clients };
}
export function commit(l) {
  fs.mkdirSync(dataDir, { recursive: true });
  const tmp = FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(Object.assign({ generatedAt: new Date().toISOString() }, l), null, 2) + "\n");
  fs.renameSync(tmp, FILE);
  return l;
}
/** The year as a CSV in Exports/ for the accountant: by month, with each kind of cost, then the year. */
export function saveYear(built, y, year, now) {
  if (!y) return { error: `There is nothing in or out in ${year} to save.` };
  return yearCsv(Object.assign({}, y, { byKind: byKind(built.bills, built.receipts, year, now, y.currency) }), root);
}
// Builds and writes, or returns what is wrong.
export function save(given, now = today()) {
  const { l, problems } = build(given, now);
  if (problems.length) return { problems };
  return { latest: commit(l) };
}

// --- Changes. Each returns { note } or { error }. `by` is "hand" for the person on the page, "agent" otherwise.
// A change the person made by hand wins over anything the agent learned on or before that day.
const find = (l, id) => l.invoices.find((x) => x.id === id);
const handAfter = (mark, day) => mark && mark.by === "hand" && mark.on >= day;
export function setPaid(l, id, on, by, how, now = today()) {
  const inv = find(l, id); if (!inv) return { error: "no such invoice", missing: true };
  // An export can say "paid" without the day. Then no day is written: nothing is made up.
  const noDay = on == null && by !== "hand";
  if (!noDay && !realDay(on)) return { error: "The date must be YYYY-MM-DD." };
  if (!noDay && on > now) return { error: "The paid date cannot be in the future." };
  if (by !== "hand") {
    if (inv.paid && inv.paid.by === "hand") return { note: `kept: ${inv.number} was marked paid by hand on ${inv.paid.on}` };
    if (inv.back && inv.back.by === "hand" && (noDay || inv.back.on >= on)) return { note: `kept: the owner put ${inv.number} back as unpaid on ${inv.back.on}, after that payment. Ask them.` };
  }
  inv.paid = noDay ? { by } : { on, by }; if (how) inv.paid.how = line(how, 120);
  delete inv.promised; delete inv.noChase; delete inv.dispute; delete inv.asked; delete inv.back;
  return { note: `${inv.number} is paid${noDay ? ", the day is not in the export" : ` (${on})`}` };
}
export function setPromised(l, id, date, by, on = today()) {
  const inv = find(l, id); if (!inv) return { error: "no such invoice", missing: true };
  if (!realDay(date)) return { error: "The date must be YYYY-MM-DD." };
  if (inv.paid) return { error: `${inv.number} is already paid.` };
  if (by !== "hand" && (handAfter(inv.promised, on) || handAfter(inv.back, on))) return { note: `kept: the owner set this by hand on ${(inv.promised || inv.back).on}` };
  inv.promised = { date, by, on }; delete inv.asked;
  return { note: `${inv.number}: promised for ${date}, no chasing until then` };
}
export function setNoChase(l, id, why, by, on = today()) {
  const inv = find(l, id); if (!inv) return { error: "no such invoice", missing: true };
  if (inv.paid) return { error: `${inv.number} is already paid.` };
  inv.noChase = { by, on }; if (why) inv.noChase.why = line(why, 160); delete inv.asked;
  return { note: `${inv.number}: not chased` };
}
export function setDispute(l, id, why, by, on = today()) {
  const inv = find(l, id); if (!inv) return { error: "no such invoice", missing: true };
  if (inv.paid) return { note: `kept: ${inv.number} is paid` };
  if (by !== "hand" && handAfter(inv.back, on)) return { note: `kept: the owner put ${inv.number} back to chase on ${inv.back.on}` };
  inv.dispute = { why: line(why, 200), by, on }; delete inv.asked;
  return { note: `${inv.number}: disputed, not chased` };
}
// Puts an invoice back to plain "owed and chased": undoes paid, a promise, don't chase or a dispute.
export function putBack(l, id, by, on = today()) {
  const inv = find(l, id); if (!inv) return { error: "no such invoice", missing: true };
  if (!inv.paid && !inv.promised && !inv.noChase && !inv.dispute) return { error: `${inv.number} is already being chased.` };
  delete inv.paid; delete inv.promised; delete inv.noChase; delete inv.dispute;
  inv.back = { by, on };
  return { note: `${inv.number} is back on the list` };
}
export function setDraft(l, id, text, by, opts = {}, on = today()) {
  const inv = find(l, id); if (!inv) return { error: "no such invoice", missing: true };
  const st = stateOf(inv, on);
  if (st !== "overdue" && st !== "notdue") return { error: whyNot(inv, on) };
  if (inv.asked) return { error: `A reminder for ${inv.number} is waiting for the owner's OK in the chat. Take it back first to change the words.` };
  const t = String(text == null ? "" : text).replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").trim();
  if (!t) { delete inv.draft; return { note: `${inv.number}: back to the standard reminder` }; }
  if (t.length > 3000) return { error: "A reminder is short: 3000 characters at most." };
  if (by !== "hand") {
    if (inv.draft && inv.draft.by === "hand" && !opts.asked) return { note: `kept: the owner wrote this reminder by hand on ${inv.draft.on}. Change it only when they ask (--asked).` };
    const amt = money(inv.amount, inv.currency);
    if (!t.includes(inv.number) || !t.includes(amt)) return { error: `The reminder must name the invoice (${inv.number}) and its amount exactly as the helper prints it (${amt}).` };
    const h = harsh(t); if (h) return { error: `A reminder never threatens and never adds a fee: remove "${h}".` };
    if (DASH.test(t)) return { error: "No long dashes and no hyphen with a space on each side. Use a comma or a period." };
  }
  inv.draft = { text: t, by, on };
  return { note: `${inv.number}: reminder saved` };
}
// A reminder was handed to the chat and waits there for the owner's OK. Cancelled when they take it back or say no;
// cleared by itself when it is sent, paid, promised, disputed or set to don't chase.
export function setAsked(l, id, who, cancel, on = today()) {
  const inv = find(l, id); if (!inv) return { error: "no such invoice", missing: true };
  if (cancel) { if (!inv.asked) return { error: `No reminder for ${inv.number} is waiting.` }; delete inv.asked; return { note: `${inv.number}: no longer waiting in the chat` }; }
  const st = stateOf(inv, on); if (st !== "overdue" && st !== "notdue") return { error: whyNot(inv, on) };
  if (inv.asked) return { error: `A reminder for ${inv.number} is already waiting for the owner's OK in the chat.` };
  inv.asked = { on, by: who };
  return { note: `${inv.number}: waiting for the owner's OK in the chat` };
}
export function whyNot(inv, day) {
  const st = stateOf(inv, day);
  if (st === "paid") return `${inv.number} was paid${inv.paid.on ? " on " + inv.paid.on : ""}. There is nothing to chase.`;
  if (st === "disputed") return `${inv.client} disputes ${inv.number}${inv.dispute.why ? ` (${inv.dispute.why})` : ""}. A reminder would make it worse: the owner settles the dispute first, then puts it back on the list.`;
  if (st === "quiet") return `The owner said not to chase ${inv.number}${inv.noChase.why ? ` (${inv.noChase.why})` : ""}.`;
  if (st === "promised") return `${inv.client} promised to pay ${inv.number} by ${inv.promised.date}. No reminder until that day has passed.`;
  return "";
}
// What the agent learned from the invoices themselves. It never touches what the person did by hand.
export function upsert(l, list) {
  const notes = [], problems = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const id = ID.test(raw.id || "") ? raw.id : slug(raw.number) || slug(`${raw.client}-${raw.issued || raw.due}`);
    if (!id) { problems.push("an invoice with no number and no client"); continue; }
    let inv = find(l, id);
    if (!inv) { inv = { id }; l.invoices.push(inv); notes.push(`new: ${id}`); }
    for (const k of FACTS) if (raw[k] != null && raw[k] !== "") inv[k] = typeof raw[k] === "string" ? line(raw[k], k === "payLink" || k === "ref" ? 300 : 120) : raw[k];
    if (typeof inv.amount === "string") inv.amount = amountOf(inv.amount).amount;
    if (!inv.currency && l.business && l.business.currency) inv.currency = l.business.currency;
    // What happened to an invoice is never taken from a list: each has its own command, which keeps the owner's hand changes.
    for (const k of ["paid", "promised", "dispute", "noChase", "draft", "said", "reminders"]) if (raw[k] != null && JSON.stringify(raw[k]) !== JSON.stringify(inv[k])) notes.push(`ignored: ${id}.${k} (use the ${k === "paid" ? "paid" : k === "reminders" ? "sent" : k === "draft" ? "draft" : "said"} command)`);
  }
  return { notes, problems };
}
// "$1,900.00", "1.900,00 EUR", "1900" -> { amount, currency }
export function amountOf(v) {
  const s = String(v == null ? "" : v).trim();
  const sym = Object.keys(SYMBOL).find((k) => s.includes(k)), code = (/\b([A-Z]{3})\b/.exec(s) || [])[1];
  let n = s.replace(/[^\d.,-]/g, "");
  if (/,\d{2}$/.test(n) && !/\.\d{2}$/.test(n)) n = n.replace(/\./g, "").replace(",", "."); else n = n.replace(/,/g, "");
  const amount = parseFloat(n);
  return { amount: isFinite(amount) ? Math.round(amount * 100) / 100 : NaN, currency: code || (sym ? SYMBOL[sym] : null) };
}
function dateOf(v) {
  const s = String(v || "").trim(); let m;
  if ((m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s))) return `${m[1]}-${m[2]}-${m[3]}`;
  if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s))) return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`; // US order, as QuickBooks, FreshBooks and Wave export it
  const t = Date.parse(s); return isNaN(t) ? null : iso(new Date(t));
}
export function csvRows(text) {
  const rows = []; let row = [], cell = "", q = false;
  const src = String(text).replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && src[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((c) => c.trim())) rows.push(row); row = []; }
    else cell += ch;
  }
  row.push(cell); if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}
// An accounting tool's export. Column names differ by tool, so each fact has a few names it goes by.
const COLS = {
  number: ["invoice number", "invoice no", "invoice #", "invoice", "number", "num", "no.", "id"], client: ["customer", "client", "customer name", "client name", "contact name", "name", "bill to"],
  email: ["email", "customer email", "client email", "email address"], amount: ["balance", "amount due", "balance due", "open balance", "total", "amount", "invoice total"],
  currency: ["currency"], issued: ["invoice date", "date", "issued", "issue date", "date issued"], due: ["due date", "due", "date due"],
  status: ["status", "invoice status"], paidOn: ["paid date", "date paid", "paid on", "payment date", "fully paid on"], total: ["total", "invoice total", "amount"],
};
export function fromCsv(text, ref, fallbackCurrency) {
  const rows = csvRows(text), problems = [];
  if (rows.length < 2) return { invoices: [], paid: [], problems: ["the file has no rows"] };
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (k) => COLS[k].map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1;
  const at = Object.fromEntries(Object.keys(COLS).map((k) => [k, col(k)]));
  for (const k of ["number", "client", "due"]) if (at[k] < 0) problems.push(`no column for the ${k === "due" ? "due date" : k === "number" ? "invoice number" : "client"} (looked for: ${COLS[k].join(", ")})`);
  if (at.amount < 0) problems.push(`no column for the amount (looked for: ${COLS.amount.join(", ")})`);
  if (problems.length) return { invoices: [], paid: [], problems };
  const invoices = [], paid = [];
  rows.slice(1).forEach((r, i) => {
    const get = (k) => (at[k] >= 0 ? (r[at[k]] || "").trim() : "");
    const status = get("status").toLowerCase(), isPaid = /^(paid|closed|settled)/.test(status) || !!get("paidOn");
    if (/^(draft|void|cancel|deleted)/.test(status)) return;
    // A paid row's balance is 0, so its amount is the invoice total.
    const a = amountOf(isPaid && at.total >= 0 ? get("total") : get("amount"));
    const inv = { number: get("number"), client: get("client"), amount: a.amount, currency: (get("currency") || a.currency || fallbackCurrency || "").toUpperCase(), due: dateOf(get("due")), source: "csv", ref };
    if (get("email")) inv.email = get("email");
    if (get("issued")) inv.issued = dateOf(get("issued"));
    if (!inv.number || !inv.client) { problems.push(`row ${i + 2}: no invoice number or client`); return; }
    if (!inv.currency) { problems.push(`row ${i + 2} (${inv.number}): no currency in the file. Run business --currency <the currency of these invoices> first.`); return; }
    invoices.push(inv);
    if (isPaid) paid.push({ id: slug(inv.number), on: dateOf(get("paidOn")) });
  });
  return { invoices, paid, problems };
}

export function showText(l, now = today()) {
  const out = [], b = l.business || {};
  out.push(b.name || b.from ? `Business: ${b.name || "?"}. Reminders are signed ${b.from || b.name}. How to pay: ${b.pay || "not set, the reminder points to the invoice"}.` : "Business: not set yet. Ask the owner (see your persona).");
  if (b.terms != null) out.push(`Payment terms: ${b.terms} days, unless a client's own invoices show other terms.`);
  for (const d of l.drafts || []) out.push(`- draft ${d.id} | ${d.client} | ${d.number} | ${money(d.amount, d.currency)} for ${d.lines.map((x) => x.description).join("; ")} | due ${d.due} | ${d.asked ? `waiting for the owner's OK in the chat since ${d.asked.on}, do not ask again` : "not sent"}`);
  const p = l.profit;
  if (p) out.push(`This month: ${money(p.thisMonth.in, p.currency)} came in, ${money(p.thisMonth.out, p.currency)} went out, ${money(p.thisMonth.left, p.currency)} left.`);
  const t = l.taxSum;
  if (t && t.rate != null) out.push(`Tax set-aside (an estimate, not tax advice): ${t.rate}% of the ${money(t.in, t.currency)} paid to you since ${longDate(t.from, now)} is ${money(t.setAside, t.currency)}. US estimated tax for that period is due ${longDate(t.due, now)}${t.remind ? `, in ${t.days === 1 ? "1 day" : t.days + " days"}: REMIND the owner once today. You never pay it` : ""}.`);
  if (l.billsSum && l.billsSum.open) out.push(`Bills to pay: ${l.billsSum.open} (${money(l.billsSum.openAmount, l.billsSum.currency)}), ${l.billsSum.late} late, ${l.billsSum.week} to pay this week (${money(l.billsSum.weekAmount, l.billsSum.currency)}).`);
  if (!l.invoices.length) return out.concat("No invoices yet.").join("\n");
  for (const t of l.totals || []) {
    const a = t.ageing, m = (n) => money(n, t.currency);
    out.push(`Owed to you: ${m(t.outstanding)} on ${t.count} invoice${t.count === 1 ? "" : "s"}. Overdue: ${m(t.overdue)}.${t.notChased ? ` Not chased (disputed or the owner said so): ${m(t.notChased)}, counted in the total, not in overdue.` : ""}`);
    out.push(`Ageing: not due ${m(a.notDue)}, 1 to 30 days ${m(a.d1to30)}, 31 to 60 days ${m(a.d31to60)}, over 60 days ${m(a.over60)}.`);
  }
  if (!(l.totals || []).length) out.push("Nobody owes you anything.");
  if (l.stats && l.stats.currency) out.push(`Paid to you this month: ${money(l.stats.thisMonth.amount, l.stats.currency)}. Last month: ${money(l.stats.lastMonth.amount, l.stats.currency)}.`);
  for (const inv of l.invoices) {
    const bits = [inv.id, inv.client, inv.number, money(inv.amount, inv.currency), `due ${inv.due}`];
    bits.push(inv.state === "paid" ? `PAID ${inv.paid.on || "(day not known)"}` : inv.state === "overdue" ? `${inv.daysLate} days late, ${TONE_LABEL[inv.reminder.tone].toLowerCase()} ready` : inv.state === "notdue" ? "not due" : inv.state === "promised" ? `promised for ${inv.promised.date}, do not chase` : inv.state === "disputed" ? `DISPUTED, do not chase: ${inv.dispute.why}` : `owner said do not chase${inv.noChase.why ? ": " + inv.noChase.why : ""}`);
    if (inv.state === "overdue" && inv.promised) bits.push(`BROKEN PROMISE: they said on ${inv.promised.on} they would pay by ${inv.promised.date} (a ${weekday(inv.promised.date)}) and did not`);
    if (inv.asked && inv.reminder) bits.push(`a reminder is waiting for the owner's OK in the chat since ${inv.asked.on}, do not propose another`);
    if (inv.said && inv.state !== "paid") bits.push(`they said "${inv.said.text}" on ${inv.said.on}`);
    if (inv.draft && inv.draft.by === "hand" && inv.reminder) bits.push("reminder written by the owner");
    if ((inv.reminders || []).length && inv.state !== "paid") bits.push(`reminded ${inv.reminders.map((r) => r.on).join(", ")}`);
    out.push("- " + bits.join(" | "));
  }
  return out.join("\n");
}

// Bills or receipts as the agent reads them: one line each, with its id.
export function spendText(l, kind) {
  const out = [];
  if (kind === "bills") {
    const s = l.billsSum; out.push(s && s.open ? `Bills to pay: ${s.open}, ${money(s.openAmount, s.currency)}. Late: ${s.late}. To pay this week: ${s.week}, ${money(s.weekAmount, s.currency)}.` : "No bills to pay.");
    for (const b of l.bills) out.push(`- ${b.id} | ${b.vendor} | ${money(b.amount, b.currency)} | due ${b.due} | ${CAT_LABEL[b.category].toLowerCase()} | ${b.state === "paid" ? "PAID " + b.paid.on : b.state === "notbill" ? "NOT A BILL (the owner said)" : b.state === "snoozed" ? "snoozed until " + b.snoozed.until : b.state === "late" ? b.daysLate + " days late" : "to pay"}`);
  } else {
    out.push(`Receipts: ${l.receipts.length}.`);
    for (const r of l.receipts) out.push(`- ${r.id} | ${r.date} | ${r.vendor} | ${money(r.amount, r.currency)} | ${CAT_LABEL[r.category].toLowerCase()}${r.categoryBy === "hand" ? " (set by the owner)" : ""}${r.personal ? " | NOT A BUSINESS COST (the owner said)" : ""}`);
  }
  return out.join("\n");
}
export function profitText(l) {
  const p = l.profit, m = (n) => money(n, p.currency), name = (k) => new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const out = [`Last six months: ${m(p.six.in)} in, ${m(p.six.out)} out, ${m(p.six.left)} left.`];
  for (const x of p.months) out.push(`- ${name(x.month)}: ${m(x.in)} in, ${m(x.out)} out, ${m(x.left)} left`);
  if (p.categories.length) out.push("Biggest costs: " + p.categories.slice(0, 4).map((c) => `${CAT_LABEL[c.category].toLowerCase()} ${m(c.amount)}`).join(", ") + ".");
  return out.join("\n");
}

// Budgets, the tax set-aside, the costs that come back and the next 90 days, as the agent reads them.
export function planText(l, now = today()) {
  const out = [], b = l.budget, m = (n, c) => money(n, c || (b && b.currency) || "USD");
  if (b && b.rows.length) {
    out.push(`Budgets for ${new Date(Date.UTC(+b.month.slice(0, 4), +b.month.slice(5, 7) - 1, 1)).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" })} (${b.daysLeft === 1 ? "1 day" : b.daysLeft + " days"} left):`);
    for (const r of b.rows) out.push(`- ${CAT_LABEL[r.category]}: ${m(r.spent)} of ${m(r.limit)}${r.state === "over" ? ", OVER by " + m(-r.left) : r.state === "near" ? ", near the limit" : ""}`);
  } else out.push("No budgets set. Only the owner sets them, on the page.");
  const t = l.taxSum;
  out.push(t && t.rate != null ? `Tax set-aside (an estimate, not tax advice): ${t.rate}% of ${m(t.in)} paid since ${t.from} is ${m(t.setAside)}, due ${t.due}${t.remind ? " (soon)" : ""}. Money Drawer never pays it.` : "No tax set-aside. Only the owner sets the rate, on the page.");
  const rec = (l.recurring || []).filter((r) => !r.not);
  out.push(rec.length ? "Costs that come back:" : "No costs that come back found yet.");
  for (const r of rec) out.push(`- ${r.key} | ${r.vendor} | ${m(r.amount)} a ${r.every}${r.was != null ? ` | PRICE UP from ${m(r.was)} since ${r.since}` : ""} | next ${r.next}`);
  for (const r of (l.recurring || []).filter((r) => r.not)) out.push(`- ${r.key} | ${r.vendor} | NOT RECURRING (the owner said)`);
  const f = l.forecast;
  if (f) out.push(`Next 90 days (to ${f.to}): ${m(f.in)} expected in from invoices sent, ${m(f.out)} going out in bills and costs that come back. New jobs are not in it.`);
  return out.join("\n");
}
export function yearText(y) {
  const m = (n) => money(n, y.currency);
  return [`${y.year}${y.soFar ? " so far" : ""}: ${m(y.in)} came in, ${m(y.out)} went out, ${m(y.left)} left.`].concat(y.categories.map((c) => `- ${CAT_LABEL[c.category]}: ${m(c.amount)}`)).join("\n");
}

export function cli(argv) {
  const args = argv.slice(), cmd = args.shift();
  const fail = (msg) => { console.error("money: " + msg); process.exit(1); };
  const flag = (name) => { const i = args.indexOf("--" + name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v == null ? "" : v; };
  const has = (name) => { const i = args.indexOf("--" + name); if (i < 0) return false; args.splice(i, 1); return true; };
  const file = (a) => { const p = path.resolve(process.cwd(), String(a || "").replace(/^@/, "")); try { return fs.readFileSync(p, "utf8"); } catch { fail(`cannot read ${a}`); } };
  const l = current(), now = today();
  const write = (notes) => {
    const out = save(l, now);
    if (out.problems) fail("not written:\n- " + out.problems.join("\n- "));
    for (const n of notes || []) console.log("note: " + n);
    console.log(showText(out.latest, now));
  };
  const done = (r) => { if (r.error) fail(r.error); write([r.note]); };
  if (cmd === "show" || cmd === "check") {
    const { l: b, problems } = build(l, now);
    if (problems.length) fail("problems:\n- " + problems.join("\n- "));
    return console.log(cmd === "check" ? `ok: ${b.invoices.length} invoices\n` + showText(b, now) : showText(b, now));
  }
  if (cmd === "add") {
    let list; try { list = JSON.parse(file(args[0])); } catch { fail("that file is not JSON"); }
    const r = upsert(l, Array.isArray(list) ? list : list.invoices);
    if (r.problems.length) fail("not written:\n- " + r.problems.join("\n- "));
    return write(r.notes);
  }
  if (cmd === "import") {
    const ref = args[0], r = fromCsv(file(ref), ref, (l.business || {}).currency);
    if (r.problems.length) fail("not imported:\n- " + r.problems.join("\n- "));
    const u = upsert(l, r.invoices), notes = u.notes;
    for (const p of r.paid) if (!(find(l, p.id) || {}).paid) notes.push(setPaid(l, p.id, p.on || null, "agent", "marked paid in " + path.basename(ref), now).note);
    return write(notes);
  }
  if (cmd === "paid") return done(setPaid(l, args[0], args[1], "agent", args.slice(2).join(" "), now));
  if (cmd === "said") {
    const promised = flag("promised"), dispute = flag("dispute"), [id, on, ...words] = args, inv = find(l, id);
    if (!inv) fail("no such invoice: " + id);
    const text = line(words.join(" ").replace(/^["“]|["”]$/g, ""), 140);
    if (!realDay(on) || !text) fail('usage: said <id> <YYYY-MM-DD> "<their words>"');
    const notes = [];
    if (!inv.said || inv.said.on <= on) inv.said = { text, on }; else notes.push(`kept: a later message from ${inv.said.on} is already there`);
    if (promised != null) { const r = setPromised(l, id, promised, "agent", on); if (r.error) fail(r.error); notes.push(r.note); }
    if (dispute != null) { const r = setDispute(l, id, dispute, "agent", on); if (r.error) fail(r.error); notes.push(r.note); }
    return write(notes);
  }
  if (cmd === "draft") {
    const set = flag("set"), asked = has("asked"), id = args[0];
    if (set != null) return done(setDraft(l, id, file(set), "agent", { asked }, now));
    const { l: b, problems } = build(l, now); if (problems.length) fail("problems:\n- " + problems.join("\n- "));
    const inv = find(b, id); if (!inv) fail("no such invoice: " + id);
    if (!inv.reminder) { console.log("DO NOT SEND. " + whyNot(inv, now)); return; }
    const h = harsh(inv.reminder.text);
    if (h) console.log(`warning: these words say "${h}". Ask the owner once before sending.`);
    if (!inv.email) console.log("warning: no email address for this client. Ask the owner for it.");
    return console.log(`tone: ${TONE_LABEL[inv.reminder.tone]}${inv.draft ? " (words by " + (inv.draft.by === "hand" ? "the owner" : "you") + ")" : ""}\nto: ${inv.email || "?"}\nsubject: ${inv.reminder.subject}\n---\n${inv.reminder.text}`);
  }
  if (cmd === "asked") { const cancel = has("cancel"); return done(setAsked(l, args[0], "agent", cancel, now)); }
  if (cmd === "sent") {
    const inv = find(l, args[0]); if (!inv) fail("no such invoice: " + args[0]);
    const on = args[1] || now; if (!realDay(on)) fail("the date must be YYYY-MM-DD");
    const st = stateOf(inv, now); if (st !== "overdue" && st !== "notdue") fail(whyNot(inv, now));
    inv.reminders = (inv.reminders || []).filter((r) => r.on !== on).concat({ on, tone: toneOf(inv, on) }).sort((a, b) => a.on.localeCompare(b.on));
    delete inv.asked; delete inv.draft;
    return write([`${inv.number}: reminder logged for ${on}`]);
  }
  if (cmd === "remove") {
    const i = l.invoices.findIndex((x) => x.id === args[0]); if (i < 0) fail("no such invoice: " + args[0]);
    const [gone] = l.invoices.splice(i, 1);
    return write([`removed ${gone.number}`]);
  }
  if (cmd === "bills" || cmd === "receipts") {
    if (!args[0]) { const { l: b, problems } = build(l, now); if (problems.length) fail("problems:\n- " + problems.join("\n- ")); return console.log(spendText(b, cmd)); }
    let list; try { list = JSON.parse(file(args[0])); } catch { fail("that file is not JSON"); }
    const r = upsertSpend(l, cmd, Array.isArray(list) ? list : list[cmd], root, now);
    if (r.problems.length) fail("not written:\n- " + r.problems.join("\n- "));
    const out = save(l, now); if (out.problems) fail("not written:\n- " + out.problems.join("\n- "));
    for (const n of r.notes) console.log("note: " + n);
    return console.log(spendText(out.latest, cmd));
  }
  if (cmd === "bill-paid") {
    const r = setBillPaid(l, args[0], args[1], "agent", args.slice(2).join(" "), now); if (r.error) fail(r.error);
    const out = save(l, now); if (out.problems) fail("not written:\n- " + out.problems.join("\n- "));
    console.log("note: " + r.note); return console.log(spendText(out.latest, "bills"));
  }
  if (cmd === "profit") {
    const { l: b, problems } = build(l, now); if (problems.length) fail("problems:\n- " + problems.join("\n- "));
    return console.log(profitText(b));
  }
  if (cmd === "plan") {
    const { l: b, problems } = build(l, now); if (problems.length) fail("problems:\n- " + problems.join("\n- "));
    return console.log(planText(b, now));
  }
  if (cmd === "year-end") {
    const year = String(args[0] || now.slice(0, 4));
    if (!/^\d{4}$/.test(year) || year > now.slice(0, 4)) fail("which year? four digits, this year or before");
    const { l: b, problems } = build(l, now); if (problems.length) fail("problems:\n- " + problems.join("\n- "));
    const y = b.years.find((x) => x.year === year), r = saveYear(b, y, year, now);
    if (r.error) fail(r.error);
    console.log(yearText(y)); return console.log(`saved: ${r.file}`);
  }
  if (cmd === "business") {
    l.business = l.business || {};
    for (const k of ["name", "from", "pay", "currency"]) { const v = flag(k); if (v != null) { if (v) l.business[k] = k === "currency" ? v.toUpperCase() : v; else delete l.business[k]; } }
    const terms = flag("terms");
    if (terms != null) { if (!/^\d{1,3}$/.test(terms) || +terms > 120) fail("terms are the days a client has to pay, like 30"); l.business.terms = +terms; }
    if (l.business.currency && !/^[A-Z]{3}$/.test(l.business.currency)) fail("the currency is three letters, like USD");
    if (DASH.test(l.business.pay || "")) fail("no long dashes in the how to pay line");
    return write([`business: ${JSON.stringify(l.business)}`]);
  }
  fail("commands: show, add @file.json, import file.csv, paid, said, draft, asked, sent, remove, business, check, bills @file.json, receipts @file.json, bill-paid, profit, plan, year-end <year>, and for invoices for a job: invoice-draft @file.json, invoice, invoice-asked, invoice-sent, discard");
}
