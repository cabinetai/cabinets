// Planning ahead, from the same lists: a monthly budget for each kind of cost, the tax to set aside from what came
// in, the costs that come back every month or year, the next 90 days of cash, and the year in one page for the
// accountant. money-lib.mjs build() calls these, so every number here is the helper's and the page only shows it.
//
// What the owner sets is kept in the money list beside the invoices, bills and receipts, and only the owner sets it
// (an agent's write never touches it):
//   budgets       { <kind of cost>: { limit, by, on } }    a monthly limit
//   tax           { rate, by, on }                          the share of each payment in to set aside, in percent
//   notRecurring  { <payee key>: { by, on } }               "this is not a regular cost", kept by the payee
// Nothing here pays anything or files anything. The tax set-aside is an estimate, not tax advice.
import fs from "node:fs";
import path from "node:path";
import { amountIn, CATS, CAT_LABEL, outs, twice, ins, leftOf } from "./spend-lib.mjs";

const utc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const addDays = (day, n) => new Date(utc(day) + n * 86400000).toISOString().slice(0, 10);
const gap = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
const cents = (n) => Math.round(Number(n) * 100);
const plainName = (s) => String(s || "").replace(/^\[DEMO\]\s*/, "").trim();
/** The key a payee is known by: its name in plain letters. The same for a bill and a receipt from them. */
const payeeKey = (s) => plainName(s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
/** The same day `n` months later, on the month's last day when it is shorter. */
function addMonths(day, n) {
  const y = +day.slice(0, 4), m = +day.slice(5, 7) - 1 + n, d = +day.slice(8, 10);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
}

// ── What the owner set, checked when the list is built ──
const BUDGET_MAX = 1000000;
export function checkPlan(given, problems) {
  const out = {};
  const b = given && given.budgets;
  if (b && typeof b === "object") {
    out.budgets = {};
    for (const [k, v] of Object.entries(b)) {
      if (!CATS.includes(k)) { problems.push(`budget ${k}: not a kind of cost`); continue; }
      if (!v || !(typeof v.limit === "number" && v.limit > 0 && v.limit <= BUDGET_MAX)) { problems.push(`budget ${k}: the limit is a number above 0`); continue; }
      out.budgets[k] = { limit: Math.round(v.limit * 100) / 100, by: v.by || "hand", on: v.on };
    }
  }
  const t = given && given.tax;
  if (t && typeof t === "object") {
    if (!(typeof t.rate === "number" && t.rate >= 0 && t.rate <= 100)) problems.push("tax: the rate is a percent from 0 to 100");
    else out.tax = { rate: t.rate, ...(t.base === "left" ? { base: "left" } : {}), by: t.by || "hand", on: t.on };
  }
  const nr = given && given.notRecurring;
  if (nr && typeof nr === "object") out.notRecurring = Object.fromEntries(Object.entries(nr).filter(([k]) => /^[a-z0-9][a-z0-9-]{0,60}$/.test(k)));
  return out;
}

// ── Changes the owner makes on the page. Each returns { note } or { error }. ──
/** A monthly limit for a kind of cost; `limit` null takes it away. */
export function setBudget(l, category, limit, by, now) {
  if (!CATS.includes(category)) return { error: "Pick one of: " + CATS.map((c) => CAT_LABEL[c].toLowerCase()).join(", ") + "." };
  if (limit === null) {
    if (!l.budgets || !l.budgets[category]) return { error: `There is no budget for ${CAT_LABEL[category].toLowerCase()}.` };
    delete l.budgets[category];
    return { note: `${CAT_LABEL[category]}: no budget` };
  }
  const n = typeof limit === "string" ? amountIn(limit) : limit;
  if (typeof n !== "number" || !isFinite(n)) return { error: "A budget is an amount, like 600." };
  if (n < 0) return { error: "A budget cannot be below zero." };
  if (n === 0) return { error: "A budget is more than 0. Remove it instead." };
  if (n > BUDGET_MAX) return { error: "A budget is at most 1,000,000 a month." };
  if (Math.round(n * 100) !== n * 100) return { error: "A budget has at most two decimals, like 600 or 612.50." };
  l.budgets = l.budgets || {};
  l.budgets[category] = { limit: n, by, on: now };
  return { note: `${CAT_LABEL[category]}: a budget of ${n} a month` };
}
/** The share to set aside for tax, in percent, of each payment in, or (base "left") of what is left after costs; null takes it away. */
export function setTaxRate(l, rate, by, now, base) {
  if (rate === null) { if (!l.tax) return { error: "There is no tax rate to remove." }; delete l.tax; return { note: "No tax set-aside" }; }
  const n = typeof rate === "string" ? Number(rate.replace(/[%\s]/g, "").replace(",", ".")) : rate;
  if (typeof n !== "number" || !isFinite(n)) return { error: "The rate is a percent, like 25." };
  if (n < 0) return { error: "The rate cannot be below 0%." };
  if (n > 100) return { error: "The rate is at most 100%." };
  if (Math.round(n * 10) !== n * 10) return { error: "The rate has at most one decimal, like 25 or 27.5." };
  l.tax = { rate: n, ...(base === "left" ? { base } : {}), by, on: now };
  return { note: `Tax set-aside: ${n}% of ${base === "left" ? "what is left after costs" : "each payment in"}` };
}
/** "Not recurring" on a payee the helper found coming back (or, with not false, recurring again). */
export function setNotRecurring(l, key, not, by, now, known) {
  const k = String(key || "");
  const marked = !!(l.notRecurring && Object.hasOwn(l.notRecurring, k));
  if (not) {
    if (!known.includes(k)) return { error: "That is not on the list of costs that come back. Reload and try again.", missing: true };
    if (marked) return { error: "It is already marked not recurring." };
    l.notRecurring = l.notRecurring || {}; l.notRecurring[k] = { by, on: now };
    return { note: `${k}: not recurring` };
  }
  if (!marked) return { error: "It is not marked not recurring.", missing: !known.includes(k) };
  delete l.notRecurring[k];
  return { note: `${k}: recurring again` };
}

// ── Budget against actual, this month ──
/** For each kind of cost with a limit: what went out this month (receipts, and bills by the day paid), and how much is left. */
export function budget(budgets, bills, receipts, now, cur) {
  const month = now.slice(0, 7), spent = {}, end = addMonths(month + "-01", 1);
  for (const o of outs(bills, receipts, cur)) if (o.day.slice(0, 7) === month && o.day <= now) spent[o.category] = (spent[o.category] || 0) + o.c;
  const daysLeft = gap(now, end) - 1;
  const rows = CATS.filter((c) => budgets && budgets[c]).map((c) => {
    const limit = cents(budgets[c].limit), s = spent[c] || 0, pct = Math.round(s / limit * 100);
    return { category: c, limit: limit / 100, spent: s / 100, left: (limit - s) / 100, pct, state: s > limit ? "over" : pct >= 85 ? "near" : "ok" };
  });
  const free = CATS.filter((c) => !(budgets && budgets[c])).map((c) => ({ category: c, spent: (spent[c] || 0) / 100 }));
  return { currency: cur, month, daysLeft, rows, free, near: rows.filter((r) => r.state !== "ok").length };
}

// ── Tax set-aside, by the US estimated-tax dates ──
// Each payment period and the day its estimated tax is due: Jan to Mar by Apr 15, Apr and May by Jun 15,
// Jun to Aug by Sep 15, Sep to Dec by Jan 15 of the next year.
/** The day a tax date moves to when it falls on a weekend, on Martin Luther King Day (January) or on Emancipation Day (April). */
function taxDay(day) {
  const dow = (d) => new Date(utc(d)).getUTCDay(), y = day.slice(0, 4), off = new Set();
  if (day.slice(5, 7) === "01") { const first = dow(`${y}-01-01`); off.add(addDays(`${y}-01-01`, (8 - first) % 7 + 14)); }
  if (day.slice(5, 7) === "04") { const d = dow(`${y}-04-16`); off.add(addDays(`${y}-04-16`, d === 6 ? -1 : d === 0 ? 1 : 0)); }
  while (dow(day) === 0 || dow(day) === 6 || off.has(day)) day = addDays(day, 1);
  return day;
}
function taxPeriod(now) {
  const y = +now.slice(0, 4), list = [];
  for (const yr of [y - 1, y]) list.push([`${yr}-01-01`, `${yr}-03-31`, `${yr}-04-15`], [`${yr}-04-01`, `${yr}-05-31`, `${yr}-06-15`], [`${yr}-06-01`, `${yr}-08-31`, `${yr}-09-15`], [`${yr}-09-01`, `${yr}-12-31`, `${yr + 1}-01-15`]);
  const [from, to, due] = list.map((p) => [p[0], p[1], taxDay(p[2])]).find((p) => p[2] >= now);
  return { from, to, due, days: gap(now, due) };
}
const REMIND_DAYS = 14;
export function taxSum(tax, invoices, bills, receipts, now, cur) {
  const p = taxPeriod(now), s = { currency: cur, rate: tax ? tax.rate : null, from: p.from, to: p.to, due: p.due, days: p.days, remind: p.days <= REMIND_DAYS, in: 0, setAside: 0 };
  const within = (x) => x.day >= p.from && x.day <= p.to && x.day <= now, sum = (list, f) => list.filter(within).reduce((c, x) => c + f(x), 0);
  // Sales tax in a payment is not the owner's money, so no share of it is kept for income tax.
  const c = sum(ins(invoices, cur).list, (x) => x.c - x.tax), left = c - sum(outs(bills, receipts, cur), (x) => x.c);
  s.in = c / 100; s.left = left / 100; s.base = tax && tax.base === "left" ? "left" : "in";
  if (tax) s.setAside = Math.max(0, Math.round((s.base === "left" ? left : c) * tax.rate / 100)) / 100;
  return s;
}

// ── Costs that come back: the same payee at a regular interval ──
// Monthly: three or more, each 26 to 35 days after the last. Yearly: two or more, 350 to 380 days apart. The amount
// stays the same, or changes once (a price rise is flagged with the old and the new amount). An amount that changes
// more often (power, a supplier's account) is a running cost, not a subscription, and is not listed.
export function recurring(bills, receipts, now, cur, notRecurring) {
  const by = Object.create(null); // a payee can be called "Constructor"
  for (const b of bills) if (!b.notBill && !b.sameAs && b.currency === cur) (by[payeeKey(b.vendor)] = by[payeeKey(b.vendor)] || []).push({ day: b.due, c: cents(b.amount), vendor: b.vendor, category: b.category, kind: "bill", id: b.id });
  for (const r of receipts) if (!r.personal && !r.refund && !r.sameAs && r.currency === cur) (by[payeeKey(r.vendor)] = by[payeeKey(r.vendor)] || []).push({ day: r.date, c: cents(r.amount), vendor: r.vendor, category: r.category, kind: "receipt", id: r.id });
  const out = [];
  for (const [key, raw] of Object.entries(by)) {
    const seen = new Set(), list = raw.sort((a, b) => a.day.localeCompare(b.day)).filter((x) => !seen.has(x.day) && seen.add(x.day));
    const gaps = list.slice(1).map((x, i) => gap(list[i].day, x.day));
    const every = list.length >= 3 && gaps.every((g) => g >= 26 && g <= 35) ? "month" : list.length >= 2 && gaps.every((g) => g >= 350 && g <= 380) ? "year" : null;
    if (!every) continue;
    const changes = list.slice(1).filter((x, i) => x.c !== list[i].c);
    if (changes.length > 1) continue;
    const last = list[list.length - 1], first = list[0], c = {
      key, vendor: last.vendor, category: last.category, every, amount: last.c / 100, count: list.length, first: first.day, last: last.day,
      next: every === "month" ? addMonths(last.day, 1) : addMonths(last.day, 12), yearly: (every === "month" ? last.c * 12 : last.c) / 100,
      seen: list.map((x) => ({ day: x.day, amount: x.c / 100, kind: x.kind, id: x.id })),
    };
    if (changes.length === 1 && last.c > list[0].c) { c.was = list[0].c / 100; c.since = changes[0].day; }
    if (notRecurring && Object.hasOwn(notRecurring, key)) c.not = { by: notRecurring[key].by, on: notRecurring[key].on };
    out.push(c);
  }
  return out.sort((a, b) => !!a.not - !!b.not || !!b.was - !!a.was || b.yearly - a.yearly || a.key.localeCompare(b.key));
}

/** The costs that come back, in all: what they cost over a year, and how many went up. */
export function recurringSum(list) {
  const on = list.filter((r) => !r.not);
  return { count: on.length, yearly: on.reduce((c, r) => c + cents(r.yearly), 0) / 100, rises: on.filter((r) => r.was != null).length };
}

// ── What is expected in and out on each day from today: the 14 day strip's days ahead and the 90 day forecast ──
//   in    an invoice not due yet, on its due date; a promised one, on the day promised
//   out   a bill to pay, on its due date (a snoozed one on the day it comes back); a cost that comes back, on the
//         day it next falls, when no bill for it is on the list yet
// Late invoices and late bills are not placed on a day: they are in Who owes you and Bills to pay.
const AHEAD = 90;
export function expected(invoices, bills, regular, now, cur, stateOf) {
  const to = addDays(now, AHEAD), days = {};
  const at = (d) => (d >= now && d <= to ? (days[d] = days[d] || { in: 0, out: 0 }) : null);
  for (const inv of invoices) {
    if (inv.currency !== cur) continue;
    const st = stateOf(inv, now), d = st === "promised" ? at(inv.promised.date) : st === "notdue" ? at(inv.due) : null;
    if (d) d.in += leftOf(inv);
  }
  for (const b of bills) {
    if (b.currency !== cur || b.paid || b.notBill || b.sameAs) continue;
    const d = b.snoozed && b.snoozed.until > now ? at(b.snoozed.until) : b.due >= now ? at(b.due) : null;
    if (d) d.out += cents(b.amount);
  }
  for (const r of regular) {
    if (r.not) continue;
    for (let i = 1, day = r.next; day <= to; i++, day = r.every === "month" ? addMonths(r.last, i) : addMonths(r.last, 12 * i)) { const d = at(day); if (d) d.out += cents(r.amount); }
  }
  return { to, days };
}
/** The next 90 days in all, and the weeks after the 14 day strip's week ahead, so no day is shown twice. */
export function forecast(exp, now, cur) {
  let tin = 0, tout = 0;
  for (const d of Object.values(exp.days)) { tin += d.in; tout += d.out; }
  const weeks = [];
  for (let w = 0; w < 12; w++) {
    const start = addDays(now, 7 + w * 7), end = addDays(start, 6);
    let a = 0, b = 0;
    for (const [day, d] of Object.entries(exp.days)) if (day >= start && day <= end) { a += d.in; b += d.out; }
    weeks.push({ start, end, in: a / 100, out: b / 100 });
  }
  return { currency: cur, from: now, to: exp.to, in: tin / 100, out: tout / 100, net: (tin - tout) / 100, weeks };
}

// ── The year in one page, for the accountant ──
export function yearEnd(invoices, bills, receipts, year, now, cur) {
  const months = Array.from({ length: 12 }, (_, i) => ({ month: `${year}-${String(i + 1).padStart(2, "0")}`, in: 0, out: 0, tax: 0 })), cat = {}, others = {};
  let paidCount = 0;
  // Money in another currency is never added in: it is said beside the total instead.
  const other = (c) => (others[c] = others[c] || { currency: c, in: 0, out: 0 }), inYear = (x) => x.day.slice(0, 4) === year && x.day <= now;
  for (const p of ins(invoices).list.filter(inYear)) { if (p.inv.currency !== cur) { other(p.inv.currency).in += p.c / 100; continue; } const m = months[+p.day.slice(5, 7) - 1]; m.in += p.c; m.tax += p.tax; paidCount++; }
  let costs = 0, costTax = 0;
  for (const o of outs(bills, receipts).filter(inYear)) { if (o.currency !== cur) { other(o.currency).out += o.c / 100; continue; } costTax += o.tax; months[+o.day.slice(5, 7) - 1].out += o.c; cat[o.category] = (cat[o.category] || 0) + o.c; costs++; }
  const tin = months.reduce((s, m) => s + m.in, 0), tout = months.reduce((s, m) => s + m.out, 0), stax = months.reduce((s, m) => s + m.tax, 0);
  return { year, currency: cur, soFar: year === now.slice(0, 4), through: year === now.slice(0, 4) ? now : `${year}-12-31`, in: tin / 100, out: tout / 100, left: (tin - stax - tout) / 100, tax: stax / 100, costTax: costTax / 100, twice: twice(bills, receipts, cur, (d) => d.slice(0, 4) === year && d <= now), paidCount, costs, others: Object.values(others).map((o) => ({ currency: o.currency, in: Math.round(o.in * 100) / 100, out: Math.round(o.out * 100) / 100 })),
    months: months.map((m) => ({ month: m.month, in: m.in / 100, out: m.out / 100, tax: m.tax / 100, left: (m.in - m.tax - m.out) / 100 })),
    categories: Object.entries(cat).map(([category, c]) => ({ category, amount: c / 100 })).sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category)) };
}
/** Every year with money in or out, newest first. */
export function years(invoices, bills, receipts, now, cur) {
  const ys = new Set();
  for (const p of ins(invoices).list) if (p.day <= now) ys.add(p.day.slice(0, 4));
  for (const o of outs(bills, receipts)) if (o.day <= now) ys.add(o.day.slice(0, 4));
  return [...ys].sort().reverse().map((y) => yearEnd(invoices, bills, receipts, y, now, cur));
}
const csvCell = (v) => { const s = String(v == null ? "" : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
/** The year as a CSV in Exports/: one row per month (in, out, left, and each kind of cost), then the year. */
export function yearCsv(y, root) {
  if (!y || !(y.in || y.out || (y.others || []).length)) return { error: `There is nothing in or out in ${y ? y.year : "that year"} to save.` };
  const kinds = CATS.filter((c) => y.categories.some((x) => x.category === c));
  const head = ["Month", "Came in", ...(y.tax ? ["Sales tax in it"] : []), "Went out", "Left"].concat(kinds.map((c) => CAT_LABEL[c]));
  const byMonth = {};
  // Costs by kind for each month, from the same list the year was added up from.
  for (const m of y.months) byMonth[m.month] = Object.fromEntries(kinds.map((c) => [c, 0]));
  for (const row of y.byKind || []) byMonth[row.month][row.category] = row.amount;
  const fix = (n) => Number(n).toFixed(2);
  const rows = y.months.filter((m) => m.month.slice(0, 4) === y.year && (m.in || m.out)).map((m) => [m.month, fix(m.in), ...(y.tax ? [fix(m.tax)] : []), fix(m.out), fix(m.left)].concat(kinds.map((c) => fix(byMonth[m.month][c] || 0))));
  rows.push([y.soFar ? `${y.year} so far` : y.year, fix(y.in), ...(y.tax ? [fix(y.tax)] : []), fix(y.out), fix(y.left)].concat(kinds.map((c) => fix((y.categories.find((x) => x.category === c) || {}).amount || 0))));
  const count = rows.length - 1, note = (a, b) => rows.push([a, b]);
  rows.push([]); note("Currency", y.currency);
  for (const o of y.others || []) note(`Not in these sums, in ${o.currency}`, `${fix(o.in)} in and ${fix(o.out)} out`);
  if (y.undated && y.undated.count) note("Not in any year", `${y.undated.count} paid with no payment day, ${y.undated.sums.map((s) => `${fix(s.amount)} ${s.currency}`).join(" and ")}`);
  if (y.twice && y.twice.count) note("May be in twice", `${y.twice.count} ${y.twice.count === 1 ? "cost" : "costs"}, ${fix(y.twice.amount)}, still counted here`);
  const text = [head].concat(rows).map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
  const rel = `Exports/Year-end ${y.year}.csv`, abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs + ".tmp", text); fs.renameSync(abs + ".tmp", abs);
  return { file: rel, rows: count };
}
/** Costs by kind for each month of a year, for the CSV. */
export function byKind(bills, receipts, year, now, cur) {
  const m = {};
  for (const o of outs(bills, receipts, cur)) if (o.day.slice(0, 4) === year && o.day <= now) { const k = o.day.slice(0, 7) + "|" + o.category; m[k] = (m[k] || 0) + o.c; }
  return Object.entries(m).map(([k, c]) => ({ month: k.slice(0, 7), category: k.slice(8), amount: c / 100 }));
}
