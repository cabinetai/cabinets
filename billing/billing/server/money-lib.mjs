// Money Drawer's money helper: the one place the money list is checked, counted and written: invoices (money in),
// bills and receipts (money out, in spend-lib.mjs) and the profit worked out from them.
// The page's server (main.mjs) and the agents (through ../money.mjs) all use it, so the page, the agents and the
// file never disagree. Every total, every "days late", every month's profit and every reminder's numbers come
// from here. An agent never types one. Invoices drafted for a job: see invoice-lib.mjs.
//
//   node billing/money.mjs show                      who owes, most overdue first, with the totals
//   node billing/money.mjs add @<file.json>          add or update invoices from what was read (a list)
//   node billing/money.mjs import <file.csv> [--check] [--dates dmy|mdy]   the same, from an accounting tool's export (--check only shows)
//   node billing/money.mjs paid <id> <date or ?> [how]    a payment was found
//   node billing/money.mjs part-paid <id> <amount> <date or ?> [how]   a payment for part of an invoice was found
//   node billing/money.mjs credit <id> <amount> "<why>"   the owner took money off an invoice (only when they ask)
//   node billing/money.mjs refund <id> <amount> <date>    the owner gave money back (only when they ask)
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
import { cell, amountIn, buildSpend, profit, cash, billsSum, upsertSpend, setBillPaid, markTwins, ins, outs, twice, netOf, leftOf, fold, freeId, knownCurrency, CAT_LABEL } from "./spend-lib.mjs";
import { buildJobs, jobsText } from "./jobs-lib.mjs";
import { notCounted, setAside, waiting } from "./files-lib.mjs";
import { checkPlan, budget, taxSum, recurring, recurringSum, expected, forecast, years, byKind, yearCsv } from "./plan-lib.mjs";

const fromEnv = process.env.CABINET_APP_DIR;
const appDir = fromEnv && path.isAbsolute(fromEnv) ? fromEnv : path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const root = path.dirname(appDir);
const dataDir = path.join(appDir, "data");
const FILE = path.join(dataDir, "latest.json");

const DAY = /^\d{4}-\d\d-\d\d$/;
const ID = /^[a-z0-9][a-z0-9-]{0,60}$/;
const FACTS = ["number", "client", "contact", "email", "address", "po", "amount", "tax", "currency", "issued", "due", "for", "payLink", "source", "ref"];
/** What is kept about the business, and how long each may be. */
export const BIZ = { name: 80, from: 80, pay: 200, address: 160, phone: 40, taxId: 60 };
const SOURCES = ["gmail", "csv", "stripe", "file", "billing"];
const TONES = ["heads-up", "nudge", "firm", "final"];
const TONE_LABEL = { "heads-up": "Heads-up", nudge: "Friendly nudge", firm: "Firm reminder", final: "Final notice" };
// Words a reminder never uses: no threats, no legal action, no fees the invoice did not state.
const HARSH = /\b(legal|lawyers?|attorneys?|solicitors?|court|sue|lawsuit|collections?|debt collector|late fees?|interest|penalt(y|ies)|surcharge|credit (score|rating|bureau)|report you)\b/i;
const DASH = /[–—]| - /;
const DOLLARS = { A: "AUD", AU: "AUD", C: "CAD", CA: "CAD", NZ: "NZD", HK: "HKD", S: "SGD", R: "BRL", MX: "MXN", US: "USD" };
const SYMBOL = { "$": "USD", "€": "EUR", "£": "GBP", "₪": "ILS" };

const iso = (d) => { const p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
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
const weekday = (day) => new Date(utc(day)).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max || 160);
export const slug = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

export function current() {
  let raw;
  try { raw = fs.readFileSync(FILE, "utf8"); } catch (error) {
    if (error.code === "ENOENT") return { business: {}, invoices: [], drafts: [], jobs: [], bills: [], receipts: [] };
    throw error;
  }
  const ledger = JSON.parse(raw);
  if (!Array.isArray(ledger?.invoices) || ["drafts", "jobs", "bills", "receipts"].some(key => ledger[key] != null && !Array.isArray(ledger[key]))) {
    throw Error("The saved ledger has an invalid record list.");
  }
  return sift(ledger);
}
const LISTS = ["invoices", "drafts", "jobs", "bills", "receipts"];
/** A saved row that cannot be read is set aside and named (`broken`), so one bad row never blocks the rest or hides what is owed. */
export function sift(given, now = today()) {
  const fine = (l) => { try { return !build(l, now).problems.length; } catch { return false; } };
  if (fine(given)) return given;
  const l = { ...given, broken: (given.broken || []).slice() };
  for (const k of LISTS) {
    const ids = new Set();
    l[k] = (Array.isArray(given[k]) ? given[k] : []).filter((row) => {
      const x = row && typeof row === "object" ? row : {};
      if (row === x && !ids.has(x.id) && fine({ business: given.business, invoices: [], [k]: [row] })) { ids.add(x.id); return true; }
      l.broken.push({ kind: k, name: [x.client || x.vendor, x.number].filter((v) => typeof v === "string" && v).join(", ").slice(0, 80), row }); return false;
    });
  }
  // Two lists that share an id, or settings that cannot be read: the rows stay, and what is wrong is said.
  return l;
}
export function dropBroken(l, i) {
  const b = (l.broken || [])[i]; if (!b) return { error: "no such row", missing: true };
  l.broken.splice(i, 1); if (!l.broken.length) delete l.broken;
  return { note: "A row that could not be read is removed" };
}
export const hasList = () => fs.existsSync(FILE);
export const relFile = () => path.relative(root, FILE).split(path.sep).join("/");

/** The business's own currency: what the owner set, else the one most of the records are in. One job abroad never changes it. */
export function mainCurrency(l) {
  if (/^[A-Z]{3}$/.test((l.business || {}).currency || "")) return l.business.currency;
  const n = {};
  for (const x of [].concat(l.invoices || [], l.bills || [], l.receipts || [], l.drafts || [])) if (x.currency) n[x.currency] = (n[x.currency] || 0) + 1;
  return (Object.entries(n).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] || ["USD"])[0];
}
const NOT_NAME = /^(dr|mr|mrs|ms|miss|mx|prof|professor|sir|rev|eng|the|accounts?|accounting|billing|finance|payables?|receivables?|office|admin|team|info|support|sales|service|customer|manager|owner|reception|front|property|department|dept)$/i;
/** The first name to greet somebody by, or "" for a title, a department or an address: then it is "Hello,". */
export function firstName(contact) {
  const w = line(contact, 60).split(" ")[0].replace(/[.,]+$/, "");
  return !w || NOT_NAME.test(w) || /[@\d&]/.test(w) ? "" : w;
}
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
function toneOf(inv, day) {
  const late = daysBetween(inv.due, day);
  const byAge = late <= 0 ? 0 : late <= 14 ? 1 : late <= 44 ? 2 : 3;
  return TONES[Math.min(byAge, late <= 0 ? 0 : (inv.reminders || []).length + 2)];
}
function bucketOf(late) { return late <= 0 ? "notDue" : late <= 30 ? "d1to30" : late <= 60 ? "d31to60" : "over60"; }

// The helper's own reminder: short, specific, polite. Number, amount, due date, how to pay.
function reminder(inv, business, day, also) {
  const tone = toneOf(inv, day), late = daysBetween(inv.due, day), left = leftOf(inv) / 100, total = netOf(inv) / 100, due = longDate(inv.due, day);
  const first = firstName(inv.contact);
  // Money already paid is never asked for again: a part payment is named, and only the rest is asked for.
  const what = left < total ? `${inv.number}, with ${money(left, inv.currency)} of ${money(total, inv.currency)} still to pay,` : `${inv.number} for ${money(left, inv.currency)}`;
  const pay = inv.payLink ? `You can pay here: ${inv.payLink}` : business && business.pay ? `How to pay: ${business.pay}` : "The payment details are on the invoice.";
  const broke = inv.promised && inv.promised.date < day ? ` You mentioned it would be paid by ${longDate(inv.promised.date, day)}.` : "";
  const days = late === 1 ? "1 day" : `${late} days`;
  const already = "If you have already paid, thank you, and please ignore this.";
  const body = {
    "heads-up": [`A quick note that invoice ${what} is due on ${due}.`, pay],
    nudge: [`Invoice ${what} was due on ${due} and is still open on my side.${broke} Could you take a look?`, pay, already],
    firm: [`Invoice ${what} was due on ${due} and is now ${days} late.${broke} Please pay it this week, or reply to tell me when it will be paid.`, pay, already],
    final: [`This is a final reminder about invoice ${what.replace(/,$/, "")}. It was due on ${due} and is now ${days} late.${broke} Please pay it by ${longDate(addDays(day, 7), day)}, or reply today so we can agree a date.`, pay, "If something on the invoice is wrong, tell me and I will fix it."],
  }[tone];
  const subject = { "heads-up": `Invoice ${inv.number} is due ${due}`, nudge: `Invoice ${inv.number}, due ${due}`, firm: `Reminder: invoice ${inv.number} is ${days} late`, final: `Final reminder: invoice ${inv.number}` }[tone];
  const from = (business && (business.from || business.name)) || "";
  // Several late invoices of one customer go in one message, with what they come to together.
  if (also && also.length) {
    const all = [inv, ...also], sum = all.reduce((c, x) => c + leftOf(x), 0) / 100, days1 = (x) => { const n = daysBetween(x.due, day); return n === 1 ? "1 day" : `${n} days`; };
    const list = all.map((x) => `Invoice ${x.number}: ${money(leftOf(x) / 100, x.currency)}${leftOf(x) < netOf(x) ? ` still to pay of ${money(netOf(x) / 100, x.currency)}` : ""}, due ${longDate(x.due, day)}, ${days1(x)} late`).join("\n");
    const ask = { nudge: "Could you take a look?", firm: "Please pay them this week, or reply to tell me when they will be paid.", final: `Please pay them by ${longDate(addDays(day, 7), day)}, or reply today so we can agree a date.` }[tone];
    const lead = tone === "final" ? "This is a final reminder about these invoices." : "These invoices are still open on my side.";
    return { tone, also: also.map((x) => x.id), total: sum, subject: tone === "final" ? `Final reminder: ${all.length} open invoices` : `${all.length} open invoices, ${money(sum, inv.currency)}`,
      text: [first ? `Hi ${first},` : "Hello,", lead + broke, list, `Together that is ${money(sum, inv.currency)}. ${ask}`, pay, tone === "final" ? "If something on an invoice is wrong, tell me and I will fix it." : already, "Thank you," + (from ? "\n" + from : "")].join("\n\n") };
  }
  return { tone, subject, text: [first ? `Hi ${first},` : "Hello,", ...body, "Thank you," + (from ? "\n" + from : "")].join("\n\n") };
}
// What is wrong with reminder words someone else wrote, or null. The owner's own words are theirs:
// the page saves them as typed and the agent is told when they read as a threat.
function harsh(text) { const m = HARSH.exec(String(text || "")); return m ? m[0] : null; }

// Checks and counts. Writes nothing. Returns the list as it would be written, and what is wrong with it.
export function build(given, now = today()) {
  const problems = [], l = { asOf: now, business: {}, invoices: [] };
  const b = (given && given.business) || {};
  for (const [k, max] of Object.entries(BIZ).concat([["currency", 3]])) if (b[k]) l.business[k] = line(b[k], max);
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
    if (inv.tax != null && !(typeof inv.tax === "number" && inv.tax >= 0 && inv.tax < inv.amount)) problems.push(`${inv.id}: the sales tax is part of the amount, so it is below it`);
    for (const k of ["payments", "credits", "refunds"]) {
      if (inv[k] == null) continue;
      if (!Array.isArray(inv[k]) || inv[k].some((p) => !p || !(p.amount > 0) || !isFinite(p.amount) || (p.on && !realDay(p.on)))) problems.push(`${inv.id}: ${k} need an amount above 0 and a day`);
      else if (!inv[k].length) delete inv[k];
    }
    if (inv.promised && !realDay(inv.promised.date)) problems.push(`${inv.id}: the promised date must be YYYY-MM-DD`);
    if (inv.said && (!line(inv.said.text) || !realDay(inv.said.on))) problems.push(`${inv.id}: what they said needs their words and its date`);
    if (problems.length) { l.invoices.push(inv); continue; }
    if (!inv.paid && (inv.payments || inv.credits) && leftOf(inv) === 0) { const last = (inv.payments || inv.credits).map((p) => p.on).filter(Boolean).sort().pop(); inv.paid = { ...(last ? { on: last } : {}), by: "agent" }; }
    inv.owed = leftOf(inv) / 100;
    inv.state = stateOf(inv, now);
    inv.daysLate = Math.max(0, daysBetween(inv.due, now));
    delete inv.reminder; delete inv.with; delete inv.twin;
    l.invoices.push(inv);
  }
  if (!problems.length) { reminders(l.invoices, l.business, now); twins(l.invoices); }
  // Most overdue first, then what is waiting, then what is not due yet, then paid (newest first).
  const rank = { overdue: 0, promised: 1, disputed: 2, quiet: 3, notdue: 4, paid: 5 };
  l.invoices.sort((a, b2) => (rank[a.state] - rank[b2.state]) || (a.state === "paid" ? (b2.paid.on || "").localeCompare(a.paid.on || "") : a.state === "notdue" ? a.due.localeCompare(b2.due) : b2.daysLate - a.daysLate) || a.id.localeCompare(b2.id));
  l.drafts = buildDrafts(given && given.drafts, seen, problems);
  if (given && Array.isArray(given.retired)) l.retired = given.retired;
  if (given && given.removed && typeof given.removed === "object") l.removed = given.removed;
  if (given && Array.isArray(given.broken) && given.broken.length) l.broken = given.broken;
  // What was dropped in incoming/ and is not in the sums yet: worked out each time the list is saved.
  const files = ((given && Array.isArray(given.files) && given.files) || []).filter((f) => f && typeof f.path === "string");
  if (files.length) l.files = files;
  l.jobs = buildJobs(given && given.jobs, l, problems);
  const sp = buildSpend(given, now); l.bills = sp.bills; l.receipts = sp.receipts; problems.push(...sp.problems);
  // What the owner set for planning: budgets, the tax rate, the payees that are not recurring (plan-lib.mjs).
  Object.assign(l, checkPlan(given, problems));
  if (!problems.length) {
    l.totals = totals(l.invoices);
    const cur = mainCurrency(l), first = l.totals.findIndex((t) => t.currency === cur);
    if (first > 0) l.totals.unshift(...l.totals.splice(first, 1));
    l.stats = stats(l.invoices, now, cur);
    l.profit = profit(l.invoices, l.bills, l.receipts, now, cur);
    l.recurring = recurring(l.bills, l.receipts, cur, l.notRecurring);
    markTwins(l.bills, l.receipts, l.recurring.filter((r) => !r.not));
    l.recurringSum = recurringSum(l.recurring);
    const exp = expected(l.invoices, l.bills, l.recurring, now, cur, stateOf);
    l.cash = cash(l.invoices, l.bills, l.receipts, now, cur, exp);
    l.forecast = forecast(exp, now, cur);
    l.billsSum = billsSum(l.bills, now, cur);
    l.budget = budget(l.budgets, l.bills, l.receipts, now, cur);
    l.taxSum = taxSum(l.tax, l.invoices, l.bills, l.receipts, now, cur);
    l.twice = twice(l.bills, l.receipts, cur, (d) => d <= now && d.slice(0, 7) >= l.profit.months[0].month);
    l.years = years(l.invoices, l.bills, l.receipts, now, cur);
    l.elsewhere = elsewhere(l, now, cur);
    // Paid, but on a day nobody knows: in no month and no year until the owner sets the day.
    const un = ins(l.invoices).undated, sums = {};
    for (const p of un) sums[p.inv.currency] = (sums[p.inv.currency] || 0) + p.c;
    l.undated = { count: un.length, ids: [...new Set(un.map((p) => p.inv.id))], sums: Object.entries(sums).map(([currency, c]) => ({ currency, amount: c / 100 })) };
    for (const y of l.years) y.undated = l.undated;
  }
  return { l, problems };
}
// A reminder exists only for an invoice that may be chased today. A customer with several late ones gets one message:
// it stands on the invoice that is late the longest, and the others point to it (`with`).
function reminders(invoices, business, now) {
  const groups = {};
  for (const inv of invoices) if (inv.state === "overdue") (groups[fold(inv.client) + "|" + inv.currency] = groups[fold(inv.client) + "|" + inv.currency] || []).push(inv);
  const lead = {};
  for (const inv of invoices) {
    // Words or a card about several invoices ask for the wrong sum once one of them is paid or on hold.
    const now1 = new Set((groups[fold(inv.client) + "|" + inv.currency] || []).map((x) => x.id)), off = (m) => m && (m.also || []).some((k) => !now1.has(k));
    if (off(inv.draft)) delete inv.draft; if (off(inv.asked)) delete inv.asked;
  }
  for (const g of Object.values(groups)) {
    if (g.length < 2) continue;
    // One that waits in the chat already keeps the invoices it was asked with.
    const top = g.find((x) => x.asked) || g.slice().sort((a, b) => b.daysLate - a.daysLate || a.id.localeCompare(b.id))[0];
    const rest = g.filter((x) => x !== top && !x.asked && !(x.draft && x.draft.text) && (!top.asked || (top.asked.also || []).includes(x.id)) && (!(top.draft && top.draft.text) || (top.draft.also || []).includes(x.id)));
    if (rest.length) { lead[top.id] = rest; for (const x of rest) x.with = top.id; }
  }
  for (const inv of invoices) {
    if (inv.state !== "overdue" && inv.state !== "notdue") continue;
    const r = reminder(inv, business, now, lead[inv.id]);
    inv.reminder = inv.draft && inv.draft.text ? { ...r, text: inv.draft.text } : r;
  }
}
// The same invoice in twice: under two numbers (the same customer and amount, due within three days of each other), or
// one number that two customers have, which may be one customer under two names.
function twins(invoices) {
  const seen = {}, nums = Object.create(null), apart = (a, b) => (a.notTwin || []).includes(b.id) || (b.notTwin || []).includes(a.id);
  for (const inv of invoices.slice().sort((a, b) => a.due.localeCompare(b.due) || a.id.localeCompare(b.id))) {
    const k = fold(inv.client) + "|" + cents(inv.amount) + "|" + inv.currency;
    const o = (seen[k] = seen[k] || []).find((x) => Math.abs(daysBetween(x.due, inv.due)) <= 3 && !apart(x, inv) && !(x.paid && inv.paid)) || (nums[inv.number] = nums[inv.number] || []).find((x) => !apart(x, inv));
    if (o) { const [a, b] = o.paid ? [inv, o] : [inv, o]; a.twin = b.id; }
    seen[k].push(inv); (nums[inv.number] = nums[inv.number] || []).push(inv);
  }
}
/** Money in other currencies: owed, and in and out over the last six months. Said beside the sums, never added in. */
function elsewhere(l, now, cur) {
  const t = {}, from = l.profit.months[0].month, at = (c) => (t[c] = t[c] || { currency: c, owed: 0, in: 0, out: 0 }), on = (d) => d.slice(0, 7) >= from && d <= now;
  for (const x of l.invoices) if (x.currency !== cur) at(x.currency).owed += leftOf(x);
  for (const p of ins(l.invoices).list) if (p.inv.currency !== cur && on(p.day)) at(p.inv.currency).in += p.c;
  for (const o of outs(l.bills, l.receipts)) if (o.currency !== cur && on(o.day)) at(o.currency).out += o.c;
  return Object.values(t).filter((x) => x.owed || x.in || x.out).map((x) => ({ currency: x.currency, owed: x.owed / 100, in: x.in / 100, out: x.out / 100 }));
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
      if (!isFinite(x.amount) || !x.amount || !line(x.description)) { problems.push(`draft ${d.id}: a line needs what was done and its amount`); continue; }
      c += cents(x.amount);
    }
    c += cents(d.tax || 0);
    if (!(c > 0)) problems.push(`draft ${d.id}: its total is not above 0`);
    d.amount = c / 100; d.owed = leftOf(d) / 100;
    out.push(d);
  }
  return out.sort((a, b) => a.number.localeCompare(b.number));
}
// Sums in cents, one line per currency, largest first. Money that is still owed counts whether or not it is chased,
// but what is not chased (disputed, or the owner said don't chase) is held apart: it is in `outstanding` and in
// `notChased`, never in `overdue` or the ageing buckets, so "overdue" is only money a reminder can go out for.
function totals(invoices) {
  const by = {};
  for (const inv of invoices) {
    if (inv.state === "paid") continue;
    const t = (by[inv.currency] = by[inv.currency] || { currency: inv.currency, outstanding: 0, overdue: 0, notChased: 0, count: 0, ageing: { notDue: 0, d1to30: 0, d31to60: 0, over60: 0 } });
    const c = leftOf(inv);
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
function stats(invoices, now, cur) {
  const monday = addDays(now, -((new Date(utc(now)).getUTCDay() + 6) % 7));
  const weeks = Array.from({ length: 8 }, (_, i) => ({ start: addDays(monday, (i - 7) * 7), amount: 0, count: 0 }));
  const month = now.slice(0, 7), prev = new Date(Date.UTC(+now.slice(0, 4), +now.slice(5, 7) - 2, 1)).toISOString().slice(0, 7);
  const m = { [month]: 0, [prev]: 0 }, by = {};
  const got = ins(invoices), undated = new Set(got.undated.map((p) => p.inv.id)).size;
  for (const p of got.list) {
    if (p.inv.currency !== cur || p.day > now) continue;
    const w = weeks.find((x) => p.day >= x.start && p.day < addDays(x.start, 7));
    if (w) { w.amount += p.c; w.count += p.c > 0 ? 1 : 0; }
    const k = p.day.slice(0, 7); if (k in m) m[k] += p.c;
  }
  for (const inv of invoices) {
    const key = inv.client + "\u0000" + inv.currency;
    const c = (by[key] = by[key] || { client: inv.client, currency: inv.currency, open: 0, overdue: 0, openCount: 0, paidCount: 0, lateSum: 0, dated: 0, invoices: 0 });
    c.invoices += 1;
    if (inv.state !== "paid") { c.open += leftOf(inv); c.openCount += 1; if (inv.daysLate > 0 && inv.state !== "disputed" && inv.state !== "quiet") c.overdue += leftOf(inv); continue; }
    c.paidCount += 1;
    if (!inv.paid.on) continue;
    c.lateSum += daysBetween(inv.due, inv.paid.on); c.dated += 1;
  }
  const clients = Object.values(by).map((c) => ({ client: c.client, currency: c.currency, open: c.open / 100, overdue: c.overdue / 100, openCount: c.openCount, invoices: c.invoices, paidCount: c.paidCount,
    // Days from the due date to the payment, averaged over the payments whose day is known. Below 0 is early.
    usualDaysLate: c.dated ? Math.round(c.lateSum / c.dated) : null })).sort((a, b) => b.open - a.open || a.client.localeCompare(b.client));
  return { currency: cur || null, weeks: weeks.map((w) => ({ ...w, amount: w.amount / 100 })), thisMonth: { month, amount: m[month] / 100 }, lastMonth: { month: prev, amount: m[prev] / 100 }, undated, clients };
}
/**
 * One writer at a time: the page's server and an assistant's command each read the list, change it and write all of
 * it back, so without this the later one would drop what the earlier one saved. Returns what lets go of it.
 */
export function lock() {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, ".lock"), mine = `${process.pid}-${Math.random()}`, until = Date.now() + 8000;
  for (;;) {
    try { fs.writeFileSync(file, mine, { flag: "wx" }); break; } catch (e) {
      if (e.code !== "EEXIST") throw e;
      // One left behind by a run that was stopped is never waited for: no change takes ten seconds.
      try { if (Date.now() - fs.statSync(file).mtimeMs > 10000) { fs.rmSync(file, { force: true }); continue; } } catch { continue; }
      if (Date.now() > until) throw Error("Something else is saving the list. Try again.");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  return () => { try { if (fs.readFileSync(file, "utf8") === mine) fs.rmSync(file, { force: true }); } catch { /* gone already */ } };
}
export function commit(l) {
  fs.mkdirSync(dataDir, { recursive: true });
  l.files = notCounted(root, l); if (!l.files.length) delete l.files;
  const tmp = `${FILE}.${process.pid}.tmp`;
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
const dollars = (v) => { const n = amountIn(v); return n > 0 ? n : null; };
/** Part of an invoice was paid. `on` may be null when an export does not say the day: then it counts in no month yet. */
export function setPart(l, id, amount, on, by, how, now = today()) {
  const inv = find(l, id), n = dollars(amount); if (!inv) return { error: "no such invoice", missing: true };
  if (n == null) return { error: "Type an amount like 450 or 1,280.50." };
  if (on == null ? by === "hand" : !realDay(on)) return { error: "The date must be YYYY-MM-DD." };
  if (on != null && on > now) return { error: "The paid date cannot be in the future." };
  if (inv.paid) return by === "hand" ? { error: `${inv.number} is already paid.` } : { note: `kept: ${inv.number} is paid in full already` };
  if (by !== "hand" && (inv.payments || []).some((p) => cents(p.amount) === cents(n) && (!on || !p.on || p.on === on))) return { note: `kept: ${money(n, inv.currency)} on ${inv.number} is on the list already` };
  // The owner writes the day they noticed it, the bank another one.
  const near = by !== "hand" && on && (inv.payments || []).find((p) => p.by === "hand" && p.on && cents(p.amount) === cents(n) && Math.abs(daysBetween(p.on, on)) <= 7);
  if (near) return { note: `kept: the owner typed ${money(n, inv.currency)} on ${inv.number} for ${near.on}, so this looks like the same payment. If it is a second one, ask the owner to add it on the page` };
  if (by !== "hand" && inv.back && inv.back.by === "hand" && inv.back.on >= (on || "")) return { note: `kept: the owner changed the payments of ${inv.number} on ${inv.back.on}. Ask them.` };
  const left = leftOf(inv), c = cents(n);
  if (c > left) return { error: `That is more than the ${money(left / 100, inv.currency)} still to pay.` };
  if (c === left) return setPaid(l, id, on, by, how, now);
  const p = { ...(on ? { on } : {}), amount: n, by }; if (how) p.how = line(how, 120);
  inv.payments = (inv.payments || []).concat(p).sort((a, b) => (a.on || "").localeCompare(b.on || ""));
  // Words written for the old amount would ask for money that came in.
  delete inv.draft; delete inv.asked;
  return { note: `${inv.number}: ${money(n, inv.currency)} paid, ${money((left - c) / 100, inv.currency)} still to pay` };
}
/** What came in on it so far, less what was given back, in cents. */
const add1 = (list) => (list || []).reduce((s, x) => s + cents(x.amount), 0);
const got = (inv) => { const p = ins([inv]); return p.list.concat(p.undated).reduce((s, x) => s + x.c, 0); };
/** Paid means "the rest of it, on that day". Before a line changes, that rest becomes a payment of its own, so it stays what it was. */
function reopen(inv) {
  if (!inv.paid) return;
  const rest = netOf(inv) - (inv.payments || []).reduce((s, x) => s + cents(x.amount), 0);
  if (rest > 0) inv.payments = (inv.payments || []).concat({ ...inv.paid, amount: rest / 100 });
  delete inv.paid;
}
/** Take away money taken off or given back that was typed wrong. */
export function dropLine(l, id, kind, i, now = today(), was = null) {
  const inv = find(l, id), list = inv && (kind === "credits" || kind === "refunds") && inv[kind]; if (!list || !list[i]) return { error: "no such line", missing: true };
  if (other(list[i], was)) return other(list[i], was);
  if (kind === "credits") { reopen(inv); inv.back = { by: "hand", on: now }; delete inv.draft; delete inv.asked; }
  list.splice(i, 1); return { note: `${inv.number}: ${kind === "credits" ? "nothing taken off by that line now" : "that was not given back"}` };
}
/** The line the page meant: the list may have changed since it was shown, so its amount and day go along. */
const other = (p, was) => was && typeof was === "object" && (cents(p.amount) !== cents(was.amount) || (p.on || "") !== (was.on || "")) ? { error: "The list changed since. Look again, then press it once more." } : null;
/** Correct a part payment: its day, or (day null) take it away. */
export function fixPart(l, id, i, on, by, now = today(), was = null) {
  const inv = find(l, id), p = inv && (inv.payments || [])[i]; if (!p) return { error: "no such payment", missing: true };
  if (other(p, was)) return other(p, was);
  if (on === null) {
    reopen(inv); if (cents(p.amount) > got(inv)) return { error: "Remove what you gave back first." };
    inv.payments.splice(i, 1); inv.back = { by, on: now }; delete inv.draft; return { note: `${inv.number}: payment removed` };
  }
  if (!realDay(on) || on > now) return { error: "The day is today or earlier." };
  p.on = on; return { note: `${inv.number}: paid on ${on}` };
}
/** Money taken off an invoice, for example after a complaint. It is owed no more, and it was never income. */
export function setCredit(l, id, amount, why, by, now = today()) {
  const inv = find(l, id), n = dollars(amount); if (!inv) return { error: "no such invoice", missing: true };
  if (n == null) return { error: "Type an amount like 450 or 1,280.50." };
  if (inv.paid) return { error: `${inv.number} is paid. Record what you gave back instead.` };
  const left = leftOf(inv), c = cents(n);
  if (c > left) return { error: `That is more than the ${money(left / 100, inv.currency)} still to pay.` };
  inv.credits = (inv.credits || []).concat({ on: now, amount: n, by, ...(line(why, 160) ? { why: line(why, 160) } : {}) });
  delete inv.draft; delete inv.asked;
  if (c === left) { inv.paid = { on: now, by }; for (const k of ["promised", "noChase", "dispute", "back"]) delete inv[k]; }
  return { note: `${inv.number}: ${money(n, inv.currency)} taken off` };
}
/** Money given back to a customer after they paid. It comes off the income on the day it was given back. */
export function setRefund(l, id, amount, on, by, now = today()) {
  const inv = find(l, id), n = dollars(amount); if (!inv) return { error: "no such invoice", missing: true };
  if (n == null) return { error: "Type an amount like 450 or 1,280.50." };
  if (!realDay(on) || on > now) return { error: "The day is today or earlier." };
  const has = got(inv);
  if (cents(n) > has) return { error: has > 0 ? `They paid you ${money(has / 100, inv.currency)}, so it cannot be more than that.` : "They have not paid anything yet." };
  inv.refunds = (inv.refunds || []).concat({ on, amount: n, by });
  return { note: `${inv.number}: ${money(n, inv.currency)} given back` };
}
/** The owner corrects an invoice. What they set stays, whatever a later read of the mail or an export says. */
export function fixInvoice(l, id, g) {
  const inv = find(l, id); if (!inv) return { error: "no such invoice", missing: true };
  const next = { client: line(g.client, 80), number: line(g.number, 60), due: String(g.due || ""), amount: dollars(g.amount) };
  if (!next.client) return { error: "Who is the invoice for? Type the client's name." };
  if (!next.number) return { error: "Type the invoice number." };
  if (next.number !== inv.number && l.invoices.concat(l.drafts || []).some((x) => x !== inv && x.number === next.number)) return { error: `${next.number} is another invoice on the list.` };
  if (!realDay(next.due)) return { error: "Pick the day it is due." };
  if (next.amount == null) return { error: "Type an amount like 450 or 1,280.50." };
  const paidIn = (inv.payments || []).concat(inv.credits || []).reduce((s, p) => s + cents(p.amount), 0);
  if (cents(next.amount) < paidIn) return { error: `${money(paidIn / 100, inv.currency)} is already paid or taken off, so the amount is at least that.` };
  if (g.currency != null) { if (!/^[A-Z]{3}$/.test(g.currency)) return { error: "The currency is three letters, like USD." }; next.currency = g.currency; }
  if (g.tax != null) { const t = String(g.tax).trim() === "" || Number(g.tax) === 0 ? 0 : dollars(g.tax); if (t == null || t >= next.amount) return { error: "The sales tax is part of the amount, so it is less than it." }; next.tax = t; }
  if (cents(next.amount) < cents(inv.amount) && inv.refunds && cents(next.amount) < add1(inv.refunds) + add1(inv.credits)) return { error: `You gave back ${money(add1(inv.refunds) / 100, inv.currency)}, so the amount is at least that.` };
  const hand = new Set(inv.fixed || []);
  for (const [k, v] of Object.entries(next)) if (v !== (inv[k] ?? (k === "tax" ? 0 : undefined))) { if (k === "tax" && !v) delete inv.tax; else inv[k] = v; hand.add(k); if (k === "amount" || k === "tax") { delete inv.lines; delete inv.taxRate; } }
  if (hand.size) inv.fixed = [...hand];
  if (inv.issued && inv.issued > inv.due) delete inv.issued;
  delete inv.draft; delete inv.asked;
  return { note: `${inv.number}: changed` };
}
/** The owner said it is not an invoice of theirs. It is kept aside, so a later read never adds it again. */
export function takeOff(l, id, by, now = today()) {
  const i = l.invoices.findIndex((x) => x.id === id); if (i < 0) return { error: "no such invoice", missing: true };
  const [inv] = l.invoices.splice(i, 1);
  l.removed = l.removed || {}; l.removed[id] = { by, on: now, inv };
  return { note: `${inv.number}: taken off the list` };
}
export function putOn(l, id) {
  const r = l.removed && Object.hasOwn(l.removed, id) && l.removed[id]; if (!r) return { error: "no such invoice", missing: true };
  if (find(l, id)) return { error: "It is on the list already." };
  l.invoices.push(r.inv); delete l.removed[id];
  return { note: `${r.inv.number}: back on the list` };
}
/** Two invoices that look the same: the owner said they are two. */
export function notTwin(l, id, other) {
  const inv = find(l, id); if (!inv || !find(l, other)) return { error: "no such invoice", missing: true };
  inv.notTwin = [...new Set([...(inv.notTwin || []), other])];
  return { note: `${inv.number}: two invoices` };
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
/** A reminder went out on `on`: logged with its tone. Clears "waiting in the chat" and the words written for it. */
export function setSent(l, id, on, now = today()) {
  const inv = find(l, id); if (!inv) return { error: "no such invoice", missing: true };
  if (!realDay(on) || on > now) return { error: "The day it was sent is YYYY-MM-DD, today or earlier." };
  const st = stateOf(inv, now); if (st !== "overdue" && st !== "notdue") return { error: whyNot(inv, now) };
  // One message can be about several invoices of theirs: it is logged on each of them.
  const also = (build(l, now).l.invoices.find((x) => x.id === id) || {}).reminder?.also || [];
  for (const x of [inv, ...also.map((k) => find(l, k)).filter(Boolean)]) {
    x.reminders = (x.reminders || []).filter((r) => r.on !== on).concat({ on, tone: toneOf(x, on) }).sort((a, b) => a.on.localeCompare(b.on));
    delete x.asked; delete x.draft;
  }
  return { note: `${inv.number}: reminder logged for ${on}` };
}
function setDispute(l, id, why, by, on = today()) {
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
  // Money cannot be given back that never came in.
  if (inv.refunds && got(inv) < 0) delete inv.refunds;
  inv.back = { by, on };
  return { note: `${inv.number} is back on the list` };
}
export function setDraft(l, id, text, by, opts = {}, on = today()) {
  const inv = find(l, id); if (!inv) return { error: "no such invoice", missing: true };
  const st = stateOf(inv, on);
  if (st !== "overdue" && st !== "notdue") return { error: whyNot(inv, on) };
  if (inv.asked) return { error: `A reminder for ${inv.number} is waiting for the owner's OK in the chat. Take it back first to change the words.` };
  const t = String(text == null ? "" : text).replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").trim();
  if (by !== "hand" && inv.draft && inv.draft.by === "hand" && !opts.asked) return { note: `kept: the owner wrote this reminder by hand on ${inv.draft.on}. Change it only when they ask (--asked).` };
  if (!t) { delete inv.draft; return { note: `${inv.number}: back to the standard reminder` }; }
  if (t.length > 3000) return { error: "A reminder is short: 3000 characters at most." };
  const now1 = (build(l, on).l.invoices.find((x) => x.id === id) || {}).reminder || {}, also = now1.also || [];
  if (by !== "hand") {
    const amt = money(now1.total || leftOf(inv) / 100, inv.currency);
    for (const k of also) if (!t.includes(find(l, k).number)) return { error: `This reminder is about ${also.length + 1} invoices of theirs. Name ${find(l, k).number} too.` };
    if (!t.includes(inv.number) || !t.includes(amt)) return { error: `The reminder must name the invoice (${inv.number}) and its amount exactly as the helper prints it (${amt}).` };
    const h = harsh(t); if (h) return { error: `A reminder never threatens and never adds a fee: remove "${h}".` };
    if (DASH.test(t)) return { error: "No long dashes and no hyphen with a space on each side. Use a comma or a period." };
  }
  inv.draft = { text: t, by, on, ...(also.length ? { also } : {}) };
  return { note: `${inv.number}: reminder saved` };
}
// A reminder was handed to the chat and waits there for the owner's OK. Cancelled when they take it back or say no;
// cleared by itself when it is sent, paid, promised, disputed or set to don't chase.
export function setAsked(l, id, who, cancel, on = today()) {
  const inv = find(l, id); if (!inv) return { error: "no such invoice", missing: true };
  if (cancel) { if (!inv.asked) return { error: `No reminder for ${inv.number} is waiting.` }; delete inv.asked; return { note: `${inv.number}: no longer waiting in the chat` }; }
  const st = stateOf(inv, on); if (st !== "overdue" && st !== "notdue") return { error: whyNot(inv, on) };
  if (inv.asked) return { error: `A reminder for ${inv.number} is already waiting for the owner's OK in the chat.` };
  const r = (build(l, on).l.invoices.find((x) => x.id === id) || {}).reminder || {};
  inv.asked = { on, by: who, ...(r.also ? { also: r.also } : {}) };
  return { note: `${inv.number}: waiting for the owner's OK in the chat` };
}
function whyNot(inv, day) {
  const st = stateOf(inv, day);
  if (st === "paid") return `${inv.number} was paid${inv.paid.on ? " on " + inv.paid.on : ""}. There is nothing to chase.`;
  if (st === "disputed") return `${inv.client} disputes ${inv.number}${inv.dispute.why ? ` (${inv.dispute.why})` : ""}. A reminder would make it worse: the owner settles the dispute first, then puts it back on the list.`;
  if (st === "quiet") return `The owner said not to chase ${inv.number}${inv.noChase.why ? ` (${inv.noChase.why})` : ""}.`;
  if (st === "promised") return `${inv.client} promised to pay ${inv.number} by ${inv.promised.date}. No reminder until that day has passed.`;
  return "";
}
/** The id an invoice has on the list, whatever number the owner gave it since; else the one its number makes. */
function idOf(l, raw) {
  const same = (x) => x.number === line(raw.number, 120) && (!raw.client || fold(x.client) === fold(raw.client));
  const on = raw.number && l.invoices.find(same), off = raw.number && Object.entries(l.removed || {}).find(([, r]) => r.inv && same(r.inv));
  if (on || off) return on ? on.id : off[0];
  // An export may write the same customer shorter: "Becker" is "Becker Homes".
  const near = (a, b) => { const [x, y] = [fold(a), fold(b)].sort((p, q) => p.length - q.length); return !!x && (y + " ").startsWith(x + " "); };
  // The same number for another customer is another invoice: it never writes over the first. One the owner corrected is still itself.
  const its = (x) => (!raw.number || x.number === line(raw.number, 120) || (x.fixed || []).includes("number")) && (!raw.client || !x.client || near(x.client, raw.client) || (x.fixed || []).includes("client"));
  const taken = l.invoices.concat(Object.entries(l.removed || {}).filter(([, r]) => r.inv).map(([k, r]) => ({ ...r.inv, id: k })), (l.drafts || []).map((d) => ({ id: d.id, number: d.number, client: "", draft1: true })));
  const free = (id) => freeId(taken, id, (x) => !x.draft1 && its(x));
  if (ID.test(raw.id || "")) return free(raw.id);
  // "AC/17" and "AC-17" make the same id and are two invoices.
  const id = slug(raw.number) || slug(`${raw.client}-${raw.issued || raw.due}`);
  return id && free(id);
}
/** Said when a new invoice has a number that is on the list for something else. */
function sameNumber(l, raw, id) {
  const n = line(raw.number, 120), o = n && l.invoices.find((x) => x.number === n && x.id !== id), d = n && (l.drafts || []).find((x) => x.number === n);
  return o ? `${n} is on the list for ${o.client} too, so both are kept. The owner is asked on the page if they are one` : d ? `${n} is also a draft for ${d.client} on the page, not marked as sent. If it is this one, tell the owner to throw the draft away` : "";
}
const asks = (inv) => [inv.number, inv.client, inv.amount, inv.currency, inv.due].join("|");
// What the agent learned from the invoices themselves. It never touches what the person did by hand.
function upsert(l, list) {
  const notes = [], problems = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const id = idOf(l, raw);
    if (!id) { problems.push("an invoice with no number and no client"); continue; }
    if (l.removed && Object.hasOwn(l.removed, id)) { notes.push(`kept: the owner said ${line(raw.number, 60) || id} is not an invoice of theirs`); continue; }
    let inv = find(l, id);
    if (!inv) {
      inv = { id }; notes.push(`new: ${id}`);
      const o = sameNumber(l, raw, id); if (o) notes.push(o);
      l.invoices.push(inv);
    }
    const was = asks(inv);
    for (const k of FACTS) if (raw[k] != null && raw[k] !== "" && (inv.fixed || []).includes(k)) { if (String(raw[k]) !== String(inv[k])) notes.push(`kept: the owner set the ${k} of ${id} by hand`); }
    else if (raw[k] != null && raw[k] !== "") inv[k] = typeof raw[k] === "string" ? line(raw[k], k === "payLink" || k === "ref" ? 300 : 120) : raw[k];
    if (typeof inv.amount === "string") inv.amount = amountOf(inv.amount).amount;
    if (!inv.currency && l.business && l.business.currency) inv.currency = l.business.currency;
    // Words written for other facts would ask for the wrong money, or by the wrong day.
    if (asks(inv) !== was && (inv.draft || inv.asked)) { notes.push(`${id} changed, so ${inv.asked ? "the reminder that waited in the chat is out of date: tell the owner not to approve it" : "its own words for the reminder were dropped"}`); delete inv.draft; delete inv.asked; }
    // What happened to an invoice is never taken from a list: each has its own command, which keeps the owner's hand changes.
    for (const k of ["paid", "promised", "dispute", "noChase", "draft", "said", "reminders", "payments", "credits", "refunds"]) if (raw[k] != null && JSON.stringify(raw[k]) !== JSON.stringify(inv[k])) notes.push(`ignored: ${id}.${k} (use the ${k === "paid" ? "paid" : k === "reminders" ? "sent" : k === "draft" ? "draft" : k === "payments" ? "part-paid" : k === "credits" ? "credit" : k === "refunds" ? "refund" : "said"} command)`);
  }
  return { notes, problems };
}
// "$1,900.00", "1.900,00 EUR", "1900" -> { amount, currency }
function amountOf(v) {
  const s = String(v == null ? "" : v).trim();
  const sym = Object.keys(SYMBOL).find((k) => s.includes(k)), code = (/\b([A-Z]{3})\b/.exec(s) || [])[1], own = DOLLARS[(/\b([A-Z]{1,2})\$/.exec(s) || [])[1]];
  return { amount: amountIn(s), currency: code || own || (sym ? SYMBOL[sym] : null) };
}
const SLASHED = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})$/;
/** How the dates in a file are written: "mdy" (as US tools export them) or "dmy". Any day above 12 settles it; else null. */
function dayOrder(values) {
  let a = false, b = false;
  for (const v of values) { const m = SLASHED.exec(String(v || "").trim()); if (!m) continue; if (+m[1] > 12) a = true; if (+m[2] > 12) b = true; if (/\./.test(v)) a = true; }
  return a === b ? null : a ? "dmy" : "mdy";
}
const noTime = (v) => String(v || "").trim().replace(/[T\s]+\d{1,2}:\d{2}.*$/, "");
function dateOf(v, order) {
  const s = noTime(v); let m, d = null;
  if ((m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s))) d = `${m[1]}-${m[2]}-${m[3]}`;
  else if ((m = SLASHED.exec(s))) { const [day, mon] = order === "dmy" ? [m[1], m[2]] : [m[2], m[1]]; d = `${m[3].length === 2 ? "20" + m[3] : m[3]}-${mon.padStart(2, "0")}-${day.padStart(2, "0")}`; }
  // "April 5, 2026" is a day. "April 5" and "5" are not: nothing is guessed.
  else if (/[a-z]{3}/i.test(s) && /\b\d{4}\b/.test(s)) { const t = Date.parse(s + " UTC"); d = isNaN(t) ? null : new Date(t).toISOString().slice(0, 10); }
  return realDay(d) ? d : null;
}
function csvRows(text) {
  const rows = []; let row = [], cell = "", q = false;
  const src = String(text).replace(/^﻿/, ""), top = src.split(/\r?\n/).slice(0, 15), sep = [",", ";", "\t"].map((k) => [k, Math.max(...top.map((x) => x.split(k).length))]).sort((a, b) => b[1] - a[1])[0][0];
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && src[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((c) => c.trim())) rows.push(row); row = []; }
    else cell += ch;
  }
  row.push(cell); if (row.some((c) => c.trim())) rows.push(row);
  rows.unclosed = q; return rows;
}
// An accounting tool's export. Column names differ by tool, so each fact has a few names it goes by. They are compared
// as letters and digits only: "Invoice Number", "InvoiceNumber" and "*Invoice_number" are the same heading.
const COLS = {
  number: ["invoicenumber", "invoiceno", "invoice", "number", "num", "no", "id"], client: ["customer", "client", "customername", "clientname", "contactname", "contact", "customerfullname", "name", "billto"],
  email: ["email", "customeremail", "clientemail", "emailaddress"], total: ["total", "invoicetotal", "totalamount", "amount", "invoiceamount"],
  balance: ["balance", "amountdue", "balancedue", "openbalance", "invoiceamountdue", "outstanding"], tax: ["salestax", "taxtotal", "totaltax", "taxamount", "tax", "vat"],
  currency: ["currency", "currencycode"], issued: ["invoicedate", "date", "issued", "issuedate", "dateissued", "transactiondate"], due: ["duedate", "due", "datedue"], type: ["type", "transactiontype"],
  status: ["status", "invoicestatus"], paidOn: ["paiddate", "datepaid", "paidon", "paymentdate", "fullypaidon", "lastpaymentdate"], po: ["ponumber", "po", "purchaseorder"],
  for: ["description", "memo", "productservice", "item", "itemdescription", "service", "subject", "reference"],
};
const COL_NAME = { number: "invoice number", client: "customer", due: "due date" };
/**
 * Reads an export. Good rows come back in `invoices`, with what was paid on each in `paid`; every row left out is in
 * `skipped`, in plain words. `problems` stops the whole file: a missing column, or days and months that could be either.
 */
function fromCsv(text, ref, l, order0) {
  const rows = csvRows(text), problems = [], skipped = [], invoices = [], paid = [], gaps = [], payRows = [], own = knownCurrency(l), none = { invoices, paid, skipped, gaps, problems };
  if (rows.length < 2) { problems.push("the file has no rows"); return none; }
  if (rows.unclosed) { problems.push("a quote mark in the file is never closed, so the rows after it cannot be told apart. Export it again"); return none; }
  const colsOf = (row) => { const head = row.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, "")); return Object.fromEntries(Object.entries(COLS).map(([k, names]) => [k, names.map((n) => head.indexOf(n)).find((i) => i >= 0) ?? -1])); };
  // QuickBooks writes the business, the report's name and its dates above the headings.
  const top = Math.max(0, rows.slice(0, 15).findIndex((row) => { const c = colsOf(row); return c.number >= 0 && c.client >= 0 && c.due >= 0 && (c.total >= 0 || c.balance >= 0); }));
  rows.splice(0, top); const at = colsOf(rows[0]);
  for (const k of ["number", "client", "due"]) if (at[k] < 0) problems.push(`no column for the ${COL_NAME[k]} (the file has: ${rows[0].map((h) => h.trim()).filter(Boolean).join(", ")})`);
  if (at.total < 0 && at.balance < 0) problems.push("no column for the amount (a total or a balance)");
  if (problems.length) return none;
  const at2 = (r, k) => (at[k] >= 0 ? (r[at[k]] || "").trim() : ""), dates = rows.slice(1).flatMap((r) => ["issued", "due", "paidOn"].map((k) => noTime(at2(r, k))));
  const noCur = { ...none, wait: "currency", problems: ["the file does not say its currency, and neither does anything else on the list. It is read by itself as soon as the currency is known"] };
  let order = order0 || dayOrder(dates);
  if (!order && dates.some((d) => SLASHED.test(d))) {
    // 04/12 can be April 12 or December 4. Dollars are written the US way; for the rest, somebody has to say.
    const cur = rows.slice(1).map((r) => at2(r, "currency").toUpperCase() || amountOf(at2(r, "total") || at2(r, "balance")).currency || own).find(Boolean);
    if (cur === "USD") order = "mdy";
    // The currency often settles it, so that is asked first.
    else if (!cur) return noCur;
    else { problems.push(`the dates can be read two ways: is ${dates.find((d) => SLASHED.test(d))} day first or month first? Ask the owner, then run it again with --dates dmy or --dates mdy`); return { ...none, wait: "dates", eg: dates.find((d) => SLASHED.test(d)) }; }
  }
  const seen = new Map(); let noCurrency = false;
  rows.slice(1).forEach((r, i) => {
    const get = (k) => at2(r, k), type = get("type").toLowerCase(), number = get("number"), client = get("client"), at1 = `row ${i + top + 2}${number ? ` (${number})` : ""}`, skip = (why) => skipped.push(`${at1}: ${why}`), gap = (why) => { skip(why); gaps.push(`${at1}: ${why}`); };
    // QuickBooks gives a payment its own row: that is the day the invoice was paid.
    if (/payment/.test(type)) payRows.push({ client: fold(client), c: Math.abs(cents(amountOf(get("total")).amount)), on: dateOf(get("issued"), order) });
    if (type && !/invoice/.test(type)) return skip(`it is a ${type}, not an invoice`);
    if (!number || !client) return skip(/^(grand )?total/i.test(r.find((c) => c.trim()) || "") ? "a total line" : "no invoice number or customer");
    const status = get("status").toLowerCase();
    if (/^(draft|void|cancel|deleted|declined|estimate|quote|refund|writ|uncollect|bad debt)/.test(status)) return skip(`it is marked ${status}`);
    const id = idOf({ invoices: l.invoices || [], drafts: l.drafts, removed: l.removed }, { number, client }), same = number + "|" + fold(client); const T = amountOf(get("total")), B = amountOf(get("balance")), currency = (get("currency") || T.currency || B.currency || own || "").toUpperCase();
    // One row for each line of the invoice, as Xero exports it: the total stands on every one.
    if (seen.has(same)) { if (get("total") !== seen.get(same)) gap("the same invoice again with another amount. Check its total on the page"); return; }
    if (T.amount < 0 || B.amount < 0) return skip("a credit, not an invoice. Take it off the invoice it belongs to, on the page");
    if (!currency) { noCurrency = true; return; }
    const total = T.amount > 0 ? T.amount : null, balance = isNaN(B.amount) ? null : B.amount, old = (l.invoices || []).find((x) => x.id === id);
    const part = /^part/.test(status) || (total != null && balance > 0 && balance < total), done = !part && (/^(paid|closed|settled)/.test(status) || balance === 0 || (!!get("paidOn") && !(balance > 0)));
    const amount = total != null ? total : balance > 0 ? Math.max(balance, old ? old.amount : 0) : old ? old.amount : null;
    if (!(amount > 0)) return gap("no amount");
    const due = dateOf(get("due"), order); if (!due) return gap(`the due date "${get("due")}" is not a day`);
    const inv = { number, client, amount, currency, due, source: "csv", ref }, tax = amountOf(get("tax")).amount;
    if (tax > 0 && tax < amount) inv.tax = tax;
    if (get("for")) inv.for = line(get("for"), 110);
    if (get("po")) inv.po = get("po");
    if (get("email")) inv.email = get("email");
    if (get("issued")) { const d = dateOf(get("issued"), order); if (d) inv.issued = d; }
    seen.set(same, get("total")); invoices.push(inv);
    const on = dateOf(get("paidOn"), order);
    if (done) paid.push({ number, client, on, all: true });
    // Paid so far is the total less what is left. Only what the list does not have yet is added.
    else if (balance > 0 && balance < amount) paid.push({ number, client, on, soFar: Math.round((amount - balance) * 100) / 100 });
    else if (part) gap(`partly paid, but the file does not say how much. It is on the list with the whole amount`);
  });
  // Blank means the business's own currency, as QuickBooks writes it. Nobody guesses which one that is.
  if (noCurrency) return { ...noCur, invoices: [], paid: [] };
  for (const p of paid) if (!p.on) {
    const x = invoices.find((v) => v.number === p.number && v.client === p.client), c = p.all ? cents(x.amount) : cents(p.soFar), hit = payRows.filter((q) => q.client === fold(p.client) && q.c === c && q.on);
    if (hit.length === 1) p.on = hit[0].on;
  }
  return { ...none, order };
}
/** Where a file given to import stands in incoming/, or null when it came from somewhere else. */
const inIncoming = (ref) => { const rel = path.relative(root, path.resolve(process.cwd(), String(ref).replace(/^@/, ""))).split(path.sep).join("/"); return rel.startsWith("incoming/") ? rel : null; };
/** An export, read into the list: { notes }, or { problems } when nothing was. What the file waits for, or what could not be counted in it, is kept for the page. */
function importCsv(l, text, rel, ref, order, now) {
  const r = fromCsv(text, ref, l, order), aside = (x) => { if (rel) setAside(root, [{ path: rel, ...x }], now); };
  if (r.problems.length) { if (r.wait) aside({ why: r.problems[0], wait: r.wait, eg: r.eg }); return r; }
  if (!r.invoices.length) return { ...r, problems: ["no invoice in this file"] };
  const u = upsert(l, r.invoices), notes = u.notes.concat(r.paid.map((p) => importPaid(l, p, "marked paid in " + path.basename(ref), now)).filter(Boolean), r.skipped.map((s) => "left out: " + s));
  aside(r.gaps.length ? { why: r.gaps.slice(0, 3).join(". "), missing: true } : { why: "imported" });
  return { ...r, notes };
}
/** One export from incoming/, with the owner's answer when it asked which comes first, the day or the month. */
export function readExport(l, rel, now, order) {
  let text; try { text = fs.readFileSync(path.join(root, rel), "utf8"); } catch { return { problems: ["the file is not there any more"] }; }
  return importCsv(l, text, rel, rel, order, now);
}
/** The exports that waited for a currency, read now that there is one. Gives what happened, in plain lines. */
export function readWaiting(l, now) {
  if (!knownCurrency(l)) return [];
  const notes = [];
  for (const rel of waiting(root)) { const r = readExport(l, rel, now); notes.push(r.problems.length ? `${rel}: ${r.problems[0]}` : `${rel}: read, ${r.invoices.length} invoices`, ...(r.notes || [])); }
  return notes;
}
/** Saves the list again after a file was set aside, so the page says what is left. */
export const refresh = (now = today()) => { const l = current(); if (hasList() || notCounted(root, l).length) save(l, now); };
/** Records what an export says was paid, on top of the payments the list has already. */
function importPaid(l, p, how, now) {
  const id = idOf(l, p), inv = find(l, id); if (!inv || inv.paid) return null;
  const on = p.on && p.on <= now ? p.on : null;
  if (p.all) return setPaid(l, id, on, "agent", how, now).note;
  const known = (inv.payments || []).concat(inv.credits || []).reduce((c, x) => c + cents(x.amount), 0), more = cents(p.soFar) - known;
  if (more <= 0) return null;
  const r = setPart(l, id, more / 100, on, "agent", how, now); return r.note || r.error;
}

const ofTax = (x, cur) => (x.tax ? ` (${money(x.tax, cur)} of it sales tax, not yours to keep)` : "");
function showText(l, now = today()) {
  const out = [], b = l.business || {};
  out.push(b.name || b.from ? `Business: ${b.name || "?"}. Reminders are signed ${b.from || b.name}. How to pay: ${b.pay || "not set, the reminder points to the invoice"}.` : "Business: not set yet. Ask the owner (see your persona).");
  if (b.terms != null) out.push(`Payment terms: ${b.terms} days, unless a client's own invoices show other terms.`);
  for (const d of l.drafts || []) out.push(`- draft ${d.id} | ${cell(d.client)} | ${d.number} | ${money(d.amount, d.currency)} for ${d.lines.map((x) => x.description).join("; ")} | due ${d.due} | ${d.asked ? `waiting for the owner's OK in the chat since ${d.asked.on}, do not ask again` : "not sent"}`);
  const jobs = (l.jobs || []).filter((j) => j.state === "open"); if (jobs.length) out.push(jobsText(l, money));
  const p = l.profit;
  if (p) out.push(`This month: ${money(p.thisMonth.in, p.currency)} came in${ofTax(p.thisMonth, p.currency)}, ${money(p.thisMonth.out, p.currency)} went out, ${money(p.thisMonth.left, p.currency)} left.`);
  const t = l.taxSum;
  if (t && t.rate != null) out.push(`Tax set-aside (an estimate, not tax advice): ${t.rate}% of the ${t.base === "left" ? `${money(t.left, t.currency)} left after costs` : `${money(t.in, t.currency)} paid to you, before costs,`} since ${longDate(t.from, now)} is ${money(t.setAside, t.currency)}. US estimated tax for that period is due ${longDate(t.due, now)}${t.remind ? `, in ${t.days === 1 ? "1 day" : t.days + " days"}: REMIND the owner once today. You never pay it` : ""}.`);
  if (l.billsSum && l.billsSum.open) out.push(`Bills to pay: ${l.billsSum.open} (${money(l.billsSum.openAmount, l.billsSum.currency)}), ${l.billsSum.late} late, ${l.billsSum.week} to pay this week (${money(l.billsSum.weekAmount, l.billsSum.currency)}).`);
  if (!l.invoices.length) return out.concat("No invoices yet.").join("\n");
  for (const t of l.totals || []) {
    const a = t.ageing, m = (n) => money(n, t.currency);
    out.push(`Owed to you: ${m(t.outstanding)} on ${t.count} invoice${t.count === 1 ? "" : "s"}. Overdue: ${m(t.overdue)}.${t.notChased ? ` Not chased (disputed or the owner said so): ${m(t.notChased)}, counted in the total, not in overdue.` : ""}`);
    out.push(`Ageing: not due ${m(a.notDue)}, 1 to 30 days ${m(a.d1to30)}, 31 to 60 days ${m(a.d31to60)}, over 60 days ${m(a.over60)}.`);
  }
  if (l.twice && l.twice.count) out.push(`Costs that may be in twice: ${l.twice.count}, ${money(l.twice.amount, l.profit.currency)}. They are counted until the owner answers on the Bills page.`);
  if ((l.broken || []).length) out.push(`Rows that could not be read and are left out: ${l.broken.map((b) => cell(b.name) || b.kind).join("; ")}. Tell the owner: they can remove them on the page.`);
  if (l.undated && l.undated.count) out.push(`Paid with no payment day: ${l.undated.count}, ${l.undated.sums.map((s) => money(s.amount, s.currency)).join(" and ")}. They are in no month's or year's income until the day is known.`);
  if (!(l.totals || []).length) out.push("Nobody owes you anything.");
  if (l.stats && l.stats.currency) out.push(`Paid to you this month: ${money(l.stats.thisMonth.amount, l.stats.currency)}. Last month: ${money(l.stats.lastMonth.amount, l.stats.currency)}.`);
  for (const inv of l.invoices) {
    const bits = [inv.id, inv.client, inv.number, inv.owed > 0 && inv.owed < inv.amount ? `${money(inv.owed, inv.currency)} still to pay of ${money(inv.amount, inv.currency)}` : money(inv.amount, inv.currency), `due ${inv.due}`];
    bits.push(inv.state === "paid" ? `PAID ${inv.paid.on || "(day not known)"}` : inv.state === "overdue" ? `${inv.daysLate} days late, ${TONE_LABEL[inv.reminder.tone].toLowerCase()} ready` : inv.state === "notdue" ? "not due" : inv.state === "promised" ? `promised for ${inv.promised.date}, do not chase` : inv.state === "disputed" ? `DISPUTED, do not chase: ${inv.dispute.why}` : `owner said do not chase${inv.noChase.why ? ": " + inv.noChase.why : ""}`);
    if (inv.state === "overdue" && inv.promised) bits.push(`BROKEN PROMISE: they said on ${inv.promised.on} they would pay by ${inv.promised.date} (a ${weekday(inv.promised.date)}) and did not`);
    if (inv.with) bits.push(`in the same reminder as ${inv.with}, do not send one for it alone`);
    if (inv.twin) bits.push(`looks the same as ${inv.twin}: the owner is asked on the page`);
    if (inv.asked && inv.reminder) bits.push(`a reminder is waiting for the owner's OK in the chat since ${inv.asked.on}, do not propose another`);
    if (inv.said && inv.state !== "paid") bits.push(`they said "${inv.said.text}" on ${inv.said.on}`);
    if (inv.draft && inv.draft.by === "hand" && inv.reminder) bits.push("reminder written by the owner");
    if ((inv.reminders || []).length && inv.state !== "paid") bits.push(`reminded ${inv.reminders.map((r) => r.on).join(", ")}`);
    out.push("- " + bits.map(cell).join(" | "));
  }
  return out.join("\n");
}

// Bills or receipts as the agent reads them: one line each, with its id.
function spendText(l, kind) {
  const out = [];
  if (kind === "bills") {
    const s = l.billsSum; out.push(s && s.open ? `Bills to pay: ${s.open}, ${money(s.openAmount, s.currency)}. Late: ${s.late}. To pay this week: ${s.week}, ${money(s.weekAmount, s.currency)}.` : "No bills to pay.");
    for (const b of l.bills) out.push(`- ${b.id} | ${cell(b.vendor)} | ${money(b.amount, b.currency)}${b.twin ? ` (looks the same as ${b.twin})` : ""} | due ${b.due} | ${CAT_LABEL[b.category].toLowerCase()} | ${b.state === "paid" ? "PAID " + b.paid.on : b.state === "notbill" ? (b.sameAs ? `THE SAME AS ${b.sameAs.id} (the owner said)` : "NOT A BILL (the owner said)") : b.state === "snoozed" ? "snoozed until " + b.snoozed.until : b.state === "late" ? b.daysLate + " days late" : "to pay"}`);
  } else {
    out.push(`Receipts: ${l.receipts.length}.`);
    for (const r of l.receipts) out.push(`- ${r.id} | ${r.date} | ${cell(r.vendor)} | ${r.refund ? "refund of " : ""}${money(r.amount, r.currency)}${r.twin ? ` (looks the same as ${r.twin})` : ""}${r.sameAs ? ` (the same cost as ${r.sameAs.id}, counted once)` : ""} | ${CAT_LABEL[r.category].toLowerCase()}${r.categoryBy === "hand" ? " (set by the owner)" : ""}${r.personal ? " | NOT A BUSINESS COST (the owner said)" : ""}`);
  }
  return out.join("\n");
}
function profitText(l) {
  const p = l.profit, m = (n) => money(n, p.currency), name = (k) => new Date(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
  const out = [`Last six months: ${m(p.six.in)} in${ofTax(p.six, p.currency)}, ${m(p.six.out)} out, ${m(p.six.left)} left.`];
  for (const x of p.months) out.push(`- ${name(x.month)}: ${m(x.in)} in${ofTax(x, p.currency)}, ${m(x.out)} out, ${m(x.left)} left`);
  if (p.categories.length) out.push("Biggest costs: " + p.categories.slice(0, 4).map((c) => `${CAT_LABEL[c.category].toLowerCase()} ${m(c.amount)}`).join(", ") + ".");
  return out.join("\n");
}

// Budgets, the tax set-aside, the costs that come back and the next 90 days, as the agent reads them.
function planText(l) {
  const out = [], b = l.budget, m = (n, c) => money(n, c || (b && b.currency) || "USD");
  if (b && b.rows.length) {
    out.push(`Budgets for ${new Date(Date.UTC(+b.month.slice(0, 4), +b.month.slice(5, 7) - 1, 1)).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" })} (${b.daysLeft === 1 ? "1 day" : b.daysLeft + " days"} left):`);
    for (const r of b.rows) out.push(`- ${CAT_LABEL[r.category]}: ${m(r.spent)} of ${m(r.limit)}${r.state === "over" ? ", OVER by " + m(-r.left) : r.state === "near" ? ", near the limit" : ""}`);
  } else out.push("No budgets set. Only the owner sets them, on the page.");
  const t = l.taxSum;
  out.push(t && t.rate != null ? `Tax set-aside (an estimate, not tax advice): ${t.rate}% of ${t.base === "left" ? `the ${m(t.left)} left after costs` : `the ${m(t.in)} paid, before costs,`} since ${t.from} is ${m(t.setAside)}, due ${t.due}${t.remind ? " (soon)" : ""}. Money Drawer never pays it.` : "No tax set-aside. Only the owner sets the rate, on the page.");
  const rec = (l.recurring || []).filter((r) => !r.not);
  out.push(rec.length ? "Costs that come back:" : "No costs that come back found yet.");
  for (const r of rec) out.push(`- ${r.key} | ${r.vendor} | ${m(r.amount)} a ${r.every}${r.was != null ? ` | PRICE UP from ${m(r.was)} since ${r.since}` : ""} | next ${r.next}`);
  for (const r of (l.recurring || []).filter((r) => r.not)) out.push(`- ${r.key} | ${r.vendor} | NOT RECURRING (the owner said)`);
  const f = l.forecast;
  if (f) out.push(`Next 90 days (to ${f.to}): ${m(f.in)} expected in from invoices sent, ${m(f.out)} going out in bills and costs that come back. New jobs and money that is late already are not in it.`);
  return out.join("\n");
}
function yearText(y) {
  const m = (n) => money(n, y.currency);
  return [`${y.year}${y.soFar ? " so far" : ""}: ${m(y.in)} came in${ofTax(y, y.currency)}, ${m(y.out)} went out, ${m(y.left)} left.`].concat(y.categories.map((c) => `- ${CAT_LABEL[c.category]}: ${m(c.amount)}`)).join("\n");
}

export function cli(argv) {
  const args = argv.slice(), cmd = args.shift();
  const fail = (msg) => { console.error("money: " + msg); process.exit(1); };
  const flag = (name) => { const i = args.indexOf("--" + name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v == null ? "" : v; };
  const has = (name) => { const i = args.indexOf("--" + name); if (i < 0) return false; args.splice(i, 1); return true; };
  const file = (a) => { const p = path.resolve(process.cwd(), String(a || "").replace(/^@/, "")); try { return fs.readFileSync(p, "utf8"); } catch { fail(`cannot read ${a}`); } };
  const l = current(), now = today();
  const write = (notes) => {
    notes = (notes || []).concat(readWaiting(l, now));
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
    const only = has("check"), order = flag("dates"), ref = args[0];
    if (order != null && !["dmy", "mdy"].includes(order)) fail("--dates is dmy (day first) or mdy (month first)");
    const text = file(ref), r = only ? fromCsv(text, ref, l, order) : importCsv(l, text, inIncoming(ref), ref, order, now), left = r.skipped.length ? `\nleft out:\n- ${r.skipped.join("\n- ")}` : "";
    if (r.problems.length) { if (r.wait) refresh(now); fail("not imported:\n- " + r.problems.join("\n- ") + left); }
    if (!r.invoices.length) fail("no invoice in this file." + left);
    if (only) {
      console.log(`${r.invoices.length} invoices would be added or updated. Nothing is written yet.`);
      for (const x of r.invoices) { const p = r.paid.find((q) => q.number === x.number && q.client === x.client); const id = idOf(l, x), was = find(l, id), o = !was && sameNumber(l, x, id); console.log(`- ${was ? "on the list already" : "new"} | ${x.client} | ${x.number} | ${money(x.amount, x.currency)} | due ${x.due} | ${!p ? "open" : p.all ? `paid ${p.on || "(day not in the file)"}` : `${money(p.soFar, x.currency)} paid so far`}${o ? " | " + o : ""}`); }
      if (left) console.log(left.trim());
      return;
    }
    return write(r.notes);
  }
  if (cmd === "part-paid") return done(setPart(l, args[0], args[1], args[2] === "?" ? null : args[2], "agent", args.slice(3).join(" "), now));
  if (cmd === "credit") return done(setCredit(l, args[0], args[1], args.slice(2).join(" ").replace(/^["“]|["”]$/g, ""), "agent", now));
  if (cmd === "refund") return done(setRefund(l, args[0], args[1], args[2] || now, "agent", now));
  if (cmd === "paid" && !args[1]) fail("on which day? paid <id> <YYYY-MM-DD> [how], or ? when nobody knows the day");
  if (cmd === "paid") return done(setPaid(l, args[0], args[1] === "?" ? null : args[1], "agent", args.slice(2).join(" "), now));
  if (cmd === "said") {
    const promised = flag("promised"), dispute = flag("dispute"), [id, on, ...words] = args, inv = find(l, id);
    if (!inv) fail("no such invoice: " + id);
    const text = line(words.join(" ").replace(/^["“]|["”]$/g, ""), 140);
    if (!realDay(on) || !text) fail('usage: said <id> <YYYY-MM-DD> "<their words>"');
    const notes = [];
    // An older message read again never takes back what a later one said.
    if (inv.said && inv.said.on > on) return write([`kept: a later message from ${inv.said.on} is already there`]);
    inv.said = { text, on };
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
  if (cmd === "sent") return done(setSent(l, args[0], args[1] || now, now));
  if (cmd === "remove") {
    return done(takeOff(l, args[0], "agent", now));
  }
  if (cmd === "bills" || cmd === "receipts") {
    if (!args[0]) { const { l: b, problems } = build(l, now); if (problems.length) fail("problems:\n- " + problems.join("\n- ")); return console.log(spendText(b, cmd)); }
    let list; try { list = JSON.parse(file(args[0])); } catch { fail("that file is not JSON"); }
    const r = upsertSpend(l, cmd, Array.isArray(list) ? list : list[cmd], root, now);
    if (r.problems.length) fail("not written:\n- " + r.problems.join("\n- "));
    const more = readWaiting(l, now), out = save(l, now); if (out.problems) fail("not written:\n- " + out.problems.join("\n- "));
    for (const n of more) console.log("note: " + n);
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
    return console.log(planText(b));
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
    for (const k of [...Object.keys(BIZ), "currency"]) { const v = flag(k === "taxId" ? "tax-id" : k); if (v != null) { if (v) l.business[k] = k === "currency" ? v.toUpperCase() : v; else delete l.business[k]; } }
    const terms = flag("terms");
    if (terms != null) { if (!/^\d{1,3}$/.test(terms) || +terms > 120) fail("terms are the days a client has to pay, like 30"); l.business.terms = +terms; }
    if (l.business.currency && !/^[A-Z]{3}$/.test(l.business.currency)) fail("the currency is three letters, like USD");
    if (DASH.test(l.business.pay || "")) fail("no long dashes in the how to pay line");
    return write([`business: ${JSON.stringify(l.business)}`]);
  }
  fail("commands: show, add @file.json, import file.csv, paid, part-paid, credit, refund, said, draft, asked, sent, remove, business, check, bills @file.json, receipts @file.json, bill-paid, profit, plan, year-end <year>, and for invoices for a job: invoice-draft @file.json, invoice, invoice-asked, invoice-sent, discard, jobs [@file.json], photos");
}
