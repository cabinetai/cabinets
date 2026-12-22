// Money out: the bills to pay and the receipts already paid, and from them (with the invoices) the profit.
// money-lib.mjs calls build() here, so latest.json always carries bills, receipts, profit and the 14 day cash strip
// worked out from the same lists. Nothing is ever paid from here: "paid" only records what the owner paid.
//
// Every bill and receipt points to the file it was read from (`path`, inside the cabinet) and quotes the line with
// its amount, word for word (`quote`). The quote is checked against that file when the agent adds it.
import fs from "node:fs";
import path from "node:path";

export const CATS = ["materials", "fuel", "software", "rent", "utilities", "travel", "other"];
export const CAT_LABEL = { materials: "Materials", fuel: "Fuel", software: "Software", rent: "Rent", utilities: "Utilities", travel: "Travel", other: "Other" };
const ID = /^[a-z0-9][a-z0-9-]{0,60}$/;
const DAYRE = /^\d{4}-\d\d-\d\d$/;
const utc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const realDay = (s) => DAYRE.test(String(s || "")) && new Date(utc(s)).toISOString().slice(0, 10) === s;
const addDays = (day, n) => new Date(utc(day) + n * 86400000).toISOString().slice(0, 10);
const cents = (n) => Math.round(Number(n) * 100);
const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max || 160);
const slug = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const flat = (s) => String(s || "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
const TEXT = /\.(md|txt|eml|html?|csv|json|ics)$/i;

/** The ways an amount can be written: 1,234.50 1234.50 and, for a whole amount, 1,234 1234. */
function amountForms(n) {
  const fixed = Number(n).toFixed(2), whole = Number.isInteger(Number(n));
  const commas = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const [i, d] = fixed.split(".");
  const out = [commas(i) + "." + d, i + "." + d];
  if (whole) out.push(commas(i), i);
  return out;
}
/** The amount stands as its own number in the quote, not as part of a bigger one: 50 is not in 150.00. */
const showsAmount = (q, form) => new RegExp(`(?<![\\d.,])${form.replace(/[.,]/g, "\\$&")}(?![\\d]|[.,]\\d)`).test(q);
/**
 * The quote check: the words are in the file, word for word (spaces and curly quotes aside), and they show the amount.
 * Returns { path, quote } cleaned, or { error }.
 */
function checkQuote(root, given, amount, label) {
  const rel = String(given.path || "").replace(/^\/+/, ""), q = line(given.quote, 300);
  if (!rel) return { error: `${label}: say which file it was read from (path).` };
  const abs = path.resolve(root, rel);
  if (!abs.startsWith(path.resolve(root) + path.sep)) return { error: `${label}: the file must be inside the cabinet.` };
  if (/(^|\/)billing\/data\//.test(rel)) return { error: `${label}: quote the email or the file itself, not Money Drawer's own data.` };
  if (!TEXT.test(rel)) return { error: `${label}: ${rel} is not a text file. Save the words you read from it next to it as a .txt file, and quote that.` };
  let text; try { const st = fs.statSync(abs); if (st.size > 1024 * 1024) return { error: `${label}: ${rel} is too big to check.` }; text = fs.readFileSync(abs, "utf8"); } catch { return { error: `${label}: there is no file ${rel}.` }; }
  if (!q) return { error: `${label}: give the line with the amount, copied from ${rel}.` };
  if (q.split(" ").length > 30) return { error: `${label}: the quote is over 30 words. Quote the line with the amount.` };
  if (!flat(text).includes(flat(q))) return { error: `${label}: these words are not in ${rel}: "${q.slice(0, 80)}". Copy the line exactly.` };
  if (!amountForms(amount).some((f) => showsAmount(q, f))) return { error: `${label}: the quote does not show the amount ${Number(amount).toFixed(2)}. Quote the line that says it.` };
  return { path: rel, quote: q };
}

// ── Where a bill stands on `day` ──
function billState(b, day) {
  if (b.paid) return "paid";
  if (b.notBill) return "notbill";
  if (b.snoozed && b.snoozed.until > day) return "snoozed";
  return b.due < day ? "late" : "due";
}

// Checks and counts the two lists. Returns them as they would be written, and what is wrong.
export function buildSpend(given, now) {
  const problems = [], bills = [], receipts = [], seen = new Set();
  for (const raw of (given && given.bills) || []) {
    const b = JSON.parse(JSON.stringify(raw)), at = "bill " + (b.id || b.vendor || "?");
    if (!ID.test(b.id || "") || seen.has(b.id)) { problems.push(`${at}: its id is missing or used twice`); continue; }
    seen.add(b.id);
    if (!line(b.vendor)) problems.push(`${at}: who the bill is from`);
    if (!(typeof b.amount === "number" && b.amount > 0 && isFinite(b.amount))) problems.push(`${at}: the amount must be a number above 0`);
    if (!/^[A-Z]{3}$/.test(b.currency || "")) problems.push(`${at}: the currency is three letters`);
    if (!realDay(b.due)) problems.push(`${at}: the due date must be YYYY-MM-DD`);
    if (!CATS.includes(b.category)) problems.push(`${at}: the category is one of ${CATS.join(", ")}`);
    if (b.paid && (!realDay(b.paid.on) || b.paid.on > now)) problems.push(`${at}: the paid date is YYYY-MM-DD, today or earlier`);
    if (!b.path || !b.quote) problems.push(`${at}: it needs the file it came from and the quote`);
    b.state = billState(b, now);
    b.daysLate = b.state === "late" ? Math.round((utc(now) - utc(b.due)) / 86400000) : 0;
    bills.push(b);
  }
  const rank = { late: 0, due: 1, snoozed: 2, paid: 3, notbill: 4 };
  bills.sort((a, c) => rank[a.state] - rank[c.state] || (a.state === "paid" ? c.paid.on.localeCompare(a.paid.on) : a.due.localeCompare(c.due)) || a.id.localeCompare(c.id));
  const rseen = new Set();
  for (const raw of (given && given.receipts) || []) {
    const r = JSON.parse(JSON.stringify(raw)), at = "receipt " + (r.id || r.vendor || "?");
    if (!ID.test(r.id || "") || rseen.has(r.id)) { problems.push(`${at}: its id is missing or used twice`); continue; }
    rseen.add(r.id);
    if (!line(r.vendor)) problems.push(`${at}: who was paid`);
    if (!(typeof r.amount === "number" && r.amount > 0 && isFinite(r.amount))) problems.push(`${at}: the amount must be a number above 0`);
    if (!/^[A-Z]{3}$/.test(r.currency || "")) problems.push(`${at}: the currency is three letters`);
    if (!realDay(r.date) || r.date > now) problems.push(`${at}: the date is YYYY-MM-DD, today or earlier`);
    if (!CATS.includes(r.category)) problems.push(`${at}: the category is one of ${CATS.join(", ")}`);
    if (!r.path || !r.quote) problems.push(`${at}: it needs the file it came from and the quote`);
    receipts.push(r);
  }
  receipts.sort((a, c) => c.date.localeCompare(a.date) || a.id.localeCompare(c.id));
  return { bills, receipts, problems };
}

/** Money out on one day, in cents, in `cur`: receipts dated that day (not personal) and bills paid that day. */
export function outs(bills, receipts, cur) {
  const list = [];
  for (const r of receipts) if (!r.personal && r.currency === cur) list.push({ day: r.date, c: cents(r.amount), category: r.category });
  for (const b of bills) if (b.paid && b.currency === cur) list.push({ day: b.paid.on, c: cents(b.amount), category: b.category });
  return list;
}
const monthsBack = (now, n) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(+now.slice(0, 4), +now.slice(5, 7) - 1 - (n - 1 - i), 1)).toISOString().slice(0, 7));

/**
 * Profit: money in (invoices paid, by the day paid) minus money out (receipts, and bills by the day paid), by month,
 * for the last six months, in the main currency. Plus the biggest kinds of spending over those six months.
 */
export function profit(invoices, bills, receipts, now, cur) {
  const keys = monthsBack(now, 6), m = Object.fromEntries(keys.map((k) => [k, { month: k, in: 0, out: 0, cats: {} }])), cat = {};
  for (const inv of invoices) if (inv.paid && inv.paid.on && inv.currency === cur && m[inv.paid.on.slice(0, 7)] && inv.paid.on <= now) m[inv.paid.on.slice(0, 7)].in += cents(inv.amount);
  for (const o of outs(bills, receipts, cur)) {
    const k = m[o.day.slice(0, 7)]; if (!k || o.day > now) continue;
    k.out += o.c; k.cats[o.category] = (k.cats[o.category] || 0) + o.c; cat[o.category] = (cat[o.category] || 0) + o.c;
  }
  const months = keys.map((k) => ({ month: k, in: m[k].in / 100, out: m[k].out / 100, left: (m[k].in - m[k].out) / 100, cats: Object.fromEntries(Object.entries(m[k].cats).map(([a, c]) => [a, c / 100])) }));
  const sum = (f) => keys.reduce((s, k) => s + m[k][f], 0);
  return { currency: cur, months, thisMonth: months[months.length - 1], six: { in: sum("in") / 100, out: sum("out") / 100, left: (sum("in") - sum("out")) / 100 },
    categories: Object.entries(cat).map(([category, c]) => ({ category, amount: c / 100 })).sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category)) };
}

/**
 * The hero's 14 days, a week back and a week ahead (today is the 8th): money that came in and went out on each day
 * that has passed, and from today on what is expected in and out, the same days as the 90 day forecast
 * (plan-lib.mjs expected()): invoices due or promised, bills due, and costs that come back.
 * Late invoices and late bills are not on it: they are in Who owes you and Bills to pay.
 */
export function cash(invoices, bills, receipts, now, cur, stateOf, exp) {
  const from = addDays(now, -7), to = addDays(now, 6), days = Array.from({ length: 14 }, (_, i) => ({ day: addDays(from, i), in: 0, out: 0, expIn: 0, expOut: 0 }));
  const at = (d) => days.find((x) => x.day === d);
  for (const inv of invoices) {
    if (inv.currency !== cur || stateOf(inv, now) !== "paid") continue;
    const d = inv.paid.on && at(inv.paid.on); if (d && inv.paid.on <= now) d.in += cents(inv.amount);
  }
  for (const o of outs(bills, receipts, cur)) { const d = o.day <= now && at(o.day); if (d) d.out += o.c; }
  for (const d of days) { const e = d.day >= now && exp.days[d.day]; if (e) { d.expIn = e.in; d.expOut = e.out; } }
  return { currency: cur, from, to, days: days.map((d) => ({ day: d.day, in: d.in / 100, out: d.out / 100, expIn: d.expIn / 100, expOut: d.expOut / 100 })) };
}
/** Bills still to pay: all of them, the late ones, and the ones to pay this week (late ones included, snoozed ones not). */
export function billsSum(bills, now, cur) {
  const s = { currency: cur, open: 0, openAmount: 0, late: 0, lateAmount: 0, week: 0, weekAmount: 0 }, end = addDays(now, 6);
  for (const b of bills) {
    if (b.paid || b.notBill || b.currency !== cur) continue;
    const c = cents(b.amount);
    s.open++; s.openAmount += c;
    if (b.snoozed && b.snoozed.until > now) continue;
    if (b.due < now) { s.late++; s.lateAmount += c; }
    if (b.due <= end) { s.week++; s.weekAmount += c; }
  }
  for (const k of ["openAmount", "lateAmount", "weekAmount"]) s[k] /= 100;
  return s;
}

// ── Changes. Each returns { note } or { error } (with `missing` when the id is unknown). `by` is "hand" or "agent". ──
const findIn = (list, id) => (list || []).find((x) => x.id === id);
/** What the agent read from email or a file. Never touches what happened to a bill, or a category the owner chose. */
export function upsertSpend(l, kind, list, root, now) {
  const notes = [], problems = [], key = kind === "bills" ? "bills" : "receipts";
  l[key] = l[key] || [];
  for (const raw of Array.isArray(list) ? list : []) {
    const label = (kind === "bills" ? "bill " : "receipt ") + line(raw.vendor || raw.id || "?", 40);
    const amount = typeof raw.amount === "string" ? parseFloat(raw.amount.replace(/[^\d.]/g, "")) : raw.amount;
    if (!(amount > 0)) { problems.push(`${label}: the amount must be a number above 0`); continue; }
    const day = kind === "bills" ? raw.due : raw.date;
    if (!realDay(day)) { problems.push(`${label}: the ${kind === "bills" ? "due date" : "date"} must be YYYY-MM-DD`); continue; }
    if (kind === "receipts" && day > now) { problems.push(`${label}: the date is later than today`); continue; }
    if (raw.category != null && !CATS.includes(raw.category)) { problems.push(`${label}: the category is one of ${CATS.join(", ")}`); continue; }
    const q = checkQuote(root, raw, amount, label); if (q.error) { problems.push(q.error); continue; }
    const id = ID.test(raw.id || "") ? raw.id : slug(`${raw.vendor}-${day}${kind === "receipts" ? "-" + Math.round(amount) : ""}`);
    if (!id) { problems.push(`${label}: no vendor`); continue; }
    let x = findIn(l[key], id);
    if (!x) { x = { id }; l[key].push(x); notes.push(`new: ${id}`); }
    const facts = kind === "bills" ? ["vendor", "what", "currency", "due", "issued", "from", "subject", "source"] : ["vendor", "what", "currency", "date", "from", "subject", "source"];
    for (const k of facts) if (raw[k] != null && raw[k] !== "") x[k] = line(raw[k], 120);
    x.amount = Math.round(amount * 100) / 100; x.path = q.path; x.quote = q.quote;
    if (!x.currency && l.business && l.business.currency) x.currency = l.business.currency;
    if (raw.category) {
      if (x.categoryBy === "hand" && x.category !== raw.category) notes.push(`kept: the owner set ${id} to ${x.category} by hand`);
      else x.category = raw.category;
    }
    if (!x.category) x.category = "other";
    for (const k of ["paid", "snoozed", "notBill", "personal"]) if (raw[k] != null) notes.push(`ignored: ${id}.${k} (${k === "paid" ? "use bill-paid" : "only the owner sets it"})`);
    if (x.notBill) notes.push(`kept: the owner said ${id} is not a bill`);
  }
  return { notes, problems };
}
export function setBillPaid(l, id, on, by, how, now) {
  const b = findIn(l.bills, id); if (!b) return { error: "no such bill", missing: true };
  if (!realDay(on)) return { error: "The date must be YYYY-MM-DD." };
  if (on > now) return { error: "The paid date cannot be in the future." };
  if (by !== "hand") {
    if (b.notBill) return { note: `kept: the owner said ${id} is not a bill` };
    if (b.paid && b.paid.by === "hand") return { note: `kept: the owner marked ${id} paid on ${b.paid.on}` };
    if (b.back && b.back.by === "hand" && b.back.on >= on) return { note: `kept: the owner put ${id} back to pay on ${b.back.on}, after that payment. Ask them.` };
  }
  b.paid = { on, by }; if (how) b.paid.how = line(how, 120);
  delete b.snoozed; delete b.notBill; delete b.back;
  return { note: `${b.vendor}: paid on ${on}` };
}
export function setBillSnooze(l, id, until, by, now) {
  const b = findIn(l.bills, id); if (!b) return { error: "no such bill", missing: true };
  if (!realDay(until) || until <= now) return { error: "Snooze it to a day after today." };
  if (until > addDays(now, 90)) return { error: "Snooze it for 90 days at most." };
  if (b.paid || b.notBill) return { error: `${b.vendor} is not waiting to be paid.` };
  b.snoozed = { until, by, on: now };
  return { note: `${b.vendor}: snoozed until ${until}` };
}
export function setNotBill(l, id, by, now) {
  const b = findIn(l.bills, id); if (!b) return { error: "no such bill", missing: true };
  if (b.paid) return { error: `${b.vendor} is marked paid. Put it back first.` };
  if (b.notBill) return { error: `${b.vendor} is already set aside.` };
  b.notBill = { by, on: now }; delete b.snoozed;
  return { note: `${b.vendor}: not a bill` };
}
/** Back on the list to pay: undoes paid, snoozed and not a bill. */
export function billBack(l, id, by, now) {
  const b = findIn(l.bills, id); if (!b) return { error: "no such bill", missing: true };
  if (!b.paid && !b.snoozed && !b.notBill) return { error: `${b.vendor} is already on the list to pay.` };
  delete b.paid; delete b.snoozed; delete b.notBill; b.back = { by, on: now };
  return { note: `${b.vendor}: back on the list to pay` };
}
export function setCategory(l, id, category, by) {
  const r = findIn(l.receipts, id) || findIn(l.bills, id); if (!r) return { error: "no such receipt", missing: true };
  if (!CATS.includes(category)) return { error: "Pick one of: " + CATS.map((c) => CAT_LABEL[c].toLowerCase()).join(", ") + "." };
  r.category = category; r.categoryBy = by;
  return { note: `${r.vendor}: ${category}` };
}
export function setPersonal(l, id, personal, by, now) {
  const r = findIn(l.receipts, id); if (!r) return { error: "no such receipt", missing: true };
  if (personal) r.personal = { by, on: now }; else delete r.personal;
  return { note: `${r.vendor}: ${personal ? "not a business cost" : "a business cost again"}` };
}

// ── For the accountant: a year's spending as a CSV in Exports/ in the cabinet ──
const csvCell = (v) => { const s = String(v == null ? "" : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
export function expensesCsv(l, year, root, plain) {
  const rows = [];
  for (const r of l.receipts || []) if (!r.personal && r.date.slice(0, 4) === year) rows.push([r.date, plain(r.vendor), r.what || "", CAT_LABEL[r.category], r.amount.toFixed(2), r.currency, "Receipt", r.path, r.quote]);
  for (const b of l.bills || []) if (b.paid && b.paid.on.slice(0, 4) === year) rows.push([b.paid.on, plain(b.vendor), b.what || "", CAT_LABEL[b.category], b.amount.toFixed(2), b.currency, "Bill paid", b.path, b.quote]);
  if (!rows.length) return { error: `There is nothing spent in ${year} to save.` };
  rows.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  const text = [["Date", "Paid to", "What", "Category", "Amount", "Currency", "Kind", "From the file", "The line it says"]].concat(rows).map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  const rel = `Exports/Expenses ${year}.csv`, abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs + ".tmp", text); fs.renameSync(abs + ".tmp", abs);
  return { file: rel, rows: rows.length, total: rows.reduce((s, r) => s + cents(r[4]), 0) / 100 };
}
