// Money out: the bills to pay and the receipts already paid, and from them (with the invoices) the profit.
// money-lib.mjs calls build() here, so latest.json always carries bills, receipts, profit and the 14 day cash strip
// worked out from the same lists. Nothing is ever paid from here: "paid" only records what the owner paid.
//
// Every bill and receipt points to the file it was read from (`path`, inside the cabinet) and quotes the line with
// its amount, word for word (`quote`). The quote is checked against that file when the agent adds it.
import fs from "node:fs";
import path from "node:path";

export const CAT_LABEL = { materials: "Materials", subcontractors: "Subcontractors", wages: "Wages", fuel: "Fuel", tools: "Tools", software: "Software", rent: "Rent", utilities: "Utilities", insurance: "Insurance", travel: "Travel", fees: "Fees and licenses", other: "Other" };
export const CATS = Object.keys(CAT_LABEL);
const ID = /^[a-z0-9][a-z0-9-]{0,60}$/;
const DAYRE = /^\d{4}-\d\d-\d\d$/;
const utc = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const realDay = (s) => DAYRE.test(String(s || "")) && new Date(utc(s)).toISOString().slice(0, 10) === s;
const addDays = (day, n) => new Date(utc(day) + n * 86400000).toISOString().slice(0, 10);
const cents = (n) => Math.round(Number(n) * 100);
const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max || 160);
const slug = (s) => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const flat = (s) => String(s || "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
/** A name to compare: letters and numbers of any script, without accents, case or punctuation. */
export const fold = (s) => String(s || "").normalize("NFKD").replace(/\p{M}+/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** The first id nobody else has: an id made from a name and a day can be the same for two different things. */
export function freeId(list, id, same) {
  for (let n = 1, k = id; ; k = `${id.slice(0, 56)}-${++n}`) { const x = (list || []).find((v) => v.id === k); if (!x || same(x)) return k; }
}
/**
 * An amount as a person or a file writes it: 1280.5, 1,280.50, 1.280,50 or 12,50, with or without a currency, below zero with
 * a minus or in brackets. No money has three decimals, so 1.900 is 1900. Anything else is NaN, never a guess.
 */
export function amountIn(v) {
  if (typeof v === "number") return isFinite(v) && Math.abs(Math.round(v * 100) - v * 100) < 1e-6 ? Math.round(v * 100) / 100 : NaN;
  const s = String(v == null ? "" : v).trim(), m = /^(\(?)\s*([-−]?)\s*(?:\p{L}{1,4}\.?)?\p{Sc}?\s*([-−]?)\s*(\d[\d.,\s'’]*|\.\d+)\s*\p{L}{0,4}\.?\p{Sc}?\s*([-−]?)\)?$/u.exec(s); if (!m || (m[2] && m[3])) return NaN;
  let n = m[4].trim().replace(/[\s'’](?=\d{3}(?!\d))/g, "");
  if (/^\d+,\d{1,2}$/.test(n) || /^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(n)) n = n.replace(/\./g, "").replace(",", ".");
  else if (/^[1-9]\d{0,2}(,\d{3})+(\.\d{1,2})?$/.test(n)) n = n.replace(/,/g, "");
  else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(n)) n = n.replace(/\./g, "");
  else if (!/^\d*(\.\d{1,2})?$/.test(n)) return NaN;
  return (m[1] || m[2] || m[3] || m[5] ? -1 : 1) * Math.round(Number(n) * 100) / 100;
}
/** A name or a quote inside a line the helper prints: it never looks like the helper's own columns. */
export const cell = (v) => String(v == null ? "" : v).replace(/\|/g, "/");
/** One day ahead is fine: the helper's computer and the person's may be a time zone apart. */
const tomorrow = (day) => new Date(utc(day) + 86400000).toISOString().slice(0, 10);
const TEXT = /\.(md|txt|eml|html?|csv|json|ics)$/i;

/** The ways an amount can be written: 1,234.50 1234.50 and, for a whole amount, 1,234 1234. */
export function amountForms(n) {
  const fixed = Number(n).toFixed(2), whole = Number.isInteger(Number(n));
  const commas = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const [i, d] = fixed.split(".");
  const out = [commas(i) + "." + d, i + "." + d];
  if (whole) out.push(commas(i), i);
  // As written in much of Europe: 1.234,50 and 1 234,50.
  for (const sep of [".", " ", ""]) { const j = commas(i).replace(/,/g, sep); out.push(j + "," + d); if (whole && sep) out.push(j); }
  return out;
}
/** The amount stands as its own number in the quote, not as part of a bigger one: 50 is not in 150.00. */
export const showsAmount = (q, form) => new RegExp(`(?<![\\d.,])${form.replace(/[.,]/g, "\\$&")}(?![\\d]|[.,]\\d)`).test(q);
/**
 * The quote check: the words are in the file, word for word (spaces and curly quotes aside), and they show the amount.
 * With no amount (null), only the words are checked. Returns { path, quote } cleaned, or { error }.
 */
export function checkQuote(root, given, amount, label) {
  const rel = path.posix.normalize(String(given.path || "").replace(/^\/+/, "")).replace(/^\.$/, ""), q = line(given.quote, 300);
  if (!rel) return { error: `${label}: say which file it was read from (path).` };
  const abs = path.resolve(root, rel);
  if (!abs.startsWith(path.resolve(root) + path.sep)) return { error: `${label}: the file must be inside the cabinet.` };
  // Where the file really is: a link in the cabinet may point out of it, or at Money Drawer's own list.
  let real; try { real = path.relative(fs.realpathSync(root), fs.realpathSync(abs)).split(path.sep).join("/"); } catch { return { error: `${label}: there is no file ${rel}.` }; }
  if (real.startsWith("..") || path.isAbsolute(real)) return { error: `${label}: the file must be inside the cabinet.` };
  if (/(^|\/)billing\/data\//i.test(rel + "\n" + real)) return { error: `${label}: quote the email or the file itself, not Money Drawer's own data.` };
  if (!TEXT.test(rel)) return { error: `${label}: ${rel} is not a text file. Save the words you read from it next to it as a .txt file, and quote that.` };
  let text; try { const st = fs.statSync(abs); if (st.size > 1024 * 1024) return { error: `${label}: ${rel} is too big to check.` }; text = fs.readFileSync(abs, "utf8"); } catch { return { error: `${label}: there is no file ${rel}.` }; }
  if (!q) return { error: `${label}: give the line with the amount, copied from ${rel}.` };
  if (q.split(" ").length > 30) return { error: `${label}: the quote is over 30 words. Quote the line with the amount.` };
  if (!flat(text).includes(flat(q))) return { error: `${label}: these words are not in ${rel}: "${q.slice(0, 80)}". Copy the line exactly.` };
  if (amount !== null && !amountForms(amount).some((f) => showsAmount(q, f))) return { error: `${label}: the quote does not show the amount ${Number(amount).toFixed(2)}. Quote the line that says it.` };
  return { path: rel, quote: q };
}

// ── Money that came in: every payment on its own day, refunds taken off ──
const add = (list) => (list || []).reduce((s, x) => s + cents(x.amount), 0);
/** What an invoice comes to once the credits given on it are taken off, in cents. */
export const netOf = (inv) => cents(inv.amount) - add(inv.credits);
/** What is still owed on it, in cents: never below zero, and nothing once it is marked paid. */
export const leftOf = (inv) => (inv.paid ? 0 : Math.max(0, netOf(inv) - add(inv.payments)));
/**
 * Every payment on the invoices (in `cur`, or all of them), in cents, each with its share of the invoice's sales tax.
 * "Paid" is the rest of the invoice on its day; part payments come before it; a refund counts below zero.
 * A payment whose day nobody knows is in `undated`, never in a month.
 */
export function ins(invoices, cur) {
  const list = [], undated = [];
  for (const inv of invoices) {
    if (cur && inv.currency !== cur) continue;
    const net = netOf(inv), billed = add((inv.credits || []).filter((x) => x.billed));
    // A deposit that had its own invoice is not in what this one brings in, and all the job's sales tax is.
    const share = inv.tax ? Math.min(1, cents(inv.tax) / Math.max(1, cents(inv.amount) - billed)) : 0;
    const put = (on, c, how) => {
      if (!c) return;
      const x = { day: on || "", c, tax: Math.round(c * share), inv, how: how || "" };
      if (on) list.push(x); else undated.push(x);
      return x;
    };
    const mine = [];
    for (const p of inv.payments || []) mine.push(put(p.on, cents(p.amount), p.how));
    if (inv.paid) {
      mine.push(put(inv.paid.on, Math.max(0, net - add(inv.payments)), inv.paid.how));
      // The last payment has what is left of the tax, so the parts always come to the whole.
      const l = mine.filter(Boolean), last = l[l.length - 1]; if (last) last.tax = Math.round(net * share) - l.slice(0, -1).reduce((s, x) => s + x.tax, 0);
    }
    for (const r of inv.refunds || []) put(r.on, -cents(r.amount), "Given back");
  }
  return { list, undated };
}

// ── Where a bill stands on `day` ──
function billState(b, day) {
  if (b.paid && !b.sameAs) return "paid";
  if (b.notBill || b.sameAs) return "notbill";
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
    if (b.paid && (!realDay(b.paid.on) || b.paid.on > tomorrow(now))) problems.push(`${at}: the paid date is YYYY-MM-DD, today or earlier`);
    if (b.source !== "hand" && (!b.path || !b.quote)) problems.push(`${at}: it needs the file it came from and the quote`);
    if (b.tax != null && !(b.tax >= 0 && b.tax < b.amount)) problems.push(`${at}: the tax is part of the amount`);
    b.state = billState(b, now);
    b.daysLate = b.state === "late" ? Math.round((utc(now) - utc(b.due)) / 86400000) : 0;
    bills.push(b);
  }
  const rank = { late: 0, due: 1, snoozed: 2, paid: 3, notbill: 4 };
  bills.sort((a, c) => rank[a.state] - rank[c.state] || (a.state === "paid" && c.state === "paid" ? c.paid.on.localeCompare(a.paid.on) : a.due.localeCompare(c.due)) || a.id.localeCompare(c.id));
  const rseen = new Set();
  for (const raw of (given && given.receipts) || []) {
    const r = JSON.parse(JSON.stringify(raw)), at = "receipt " + (r.id || r.vendor || "?");
    if (!ID.test(r.id || "") || rseen.has(r.id)) { problems.push(`${at}: its id is missing or used twice`); continue; }
    rseen.add(r.id);
    if (!line(r.vendor)) problems.push(`${at}: who was paid`);
    if (!(typeof r.amount === "number" && r.amount > 0 && isFinite(r.amount))) problems.push(`${at}: the amount must be a number above 0`);
    if (!/^[A-Z]{3}$/.test(r.currency || "")) problems.push(`${at}: the currency is three letters`);
    if (!realDay(r.date) || r.date > tomorrow(now)) problems.push(`${at}: the date is YYYY-MM-DD, today or earlier`);
    if (!CATS.includes(r.category)) problems.push(`${at}: the category is one of ${CATS.join(", ")}`);
    if (r.source !== "hand" && (!r.path || !r.quote)) problems.push(`${at}: it needs the file it came from and the quote`);
    if (r.tax != null && !(r.tax >= 0 && r.tax < r.amount)) problems.push(`${at}: the tax is part of the amount`);
    receipts.push(r);
  }
  // Counted once, with another one that is gone or not counted any more: then this one counts again.
  const kept = new Map(bills.concat(receipts).map((x) => [x.id, x]));
  for (const x of kept.values()) { const o = x.sameAs && kept.get(x.sameAs.id); if (x.sameAs && (!o || o.personal || o.notBill || o.sameAs)) delete x.sameAs; }
  for (const b of bills) b.state = billState(b, now);
  receipts.sort((a, c) => c.date.localeCompare(a.date) || a.id.localeCompare(c.id));
  return { bills, receipts, problems };
}

/**
 * The same cost in twice: a bill and its receipt, or a second notice. Each such cost gets `twin`, the id of the one it
 * looks the same as, and the owner says which it is. The same supplier and amount, up to 45 days apart; two of the same
 * kind about a month apart, or from a supplier whose cost comes back, are two costs and are left alone.
 */
export function markTwins(bills, receipts, regular) {
  const back = new Set(regular.map((r) => fold(r.vendor))), seen = {};
  const all = bills.filter((b) => !b.notBill && !b.sameAs).map((b) => ({ x: b, day: b.paid ? b.paid.on : b.due, bill: true }))
    .concat(receipts.filter((r) => !r.personal && !r.refund && !r.sameAs).map((r) => ({ x: r, day: r.date, bill: false }))).sort((a, b) => a.day.localeCompare(b.day) || b.bill - a.bill);
  for (const b of bills) delete b.twin;
  for (const r of receipts) delete r.twin;
  for (const e of all) {
    const key = fold(e.x.vendor) + "|" + cents(e.x.amount) + "|" + e.x.currency;
    const near = (seen[key] = seen[key] || []).find((o) => {
      const d = Math.abs(utc(e.day) - utc(o.day)) / 86400000;
      if (e.x.number && o.x.number && fold(e.x.number) !== fold(o.x.number)) return false;
      if (d > 45 || (e.x.notSame || []).includes(o.x.id) || (o.x.notSame || []).includes(e.x.id)) return false;
      return e.bill !== o.bill ? d <= 20 || !back.has(fold(e.x.vendor)) : !back.has(fold(e.x.vendor)) && !(d >= 26 && d <= 35);
    });
    if (near) e.x.twin = near.x.id;
    seen[key].push(e);
  }
}

/** Money out on one day, in cents, in `cur`: receipts dated that day (not personal, a refund below zero) and bills paid that day. */
export function outs(bills, receipts, cur) {
  const list = [];
  for (const r of receipts) if (!r.personal && !r.sameAs && (!cur || r.currency === cur)) list.push({ day: r.date, c: (r.refund ? -1 : 1) * cents(r.amount), tax: (r.refund ? -1 : 1) * cents(r.tax || 0), category: r.category, currency: r.currency, twin: !!r.twin });
  for (const b of bills) if (b.paid && !b.sameAs && (!cur || b.currency === cur)) list.push({ day: b.paid.on, c: cents(b.amount), tax: cents(b.tax || 0), category: b.category, currency: b.currency, twin: !!b.twin });
  return list;
}
/** Costs counted now that look like they are in twice, until the owner says: how many, and what they come to. */
export function twice(bills, receipts, cur, inTime) {
  const l = outs(bills, receipts, cur).filter((o) => o.twin && inTime(o.day));
  return { count: l.length, amount: l.reduce((s, o) => s + o.c, 0) / 100 };
}
const monthsBack = (now, n) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(+now.slice(0, 4), +now.slice(5, 7) - 1 - (n - 1 - i), 1)).toISOString().slice(0, 7));

/**
 * Profit: money in (each payment, by the day it came) minus money out (receipts, and bills by the day paid), by month,
 * for the last six months, in the main currency. Sales tax in the payments is kept apart (`tax`): it is owed to the
 * tax office, so it is not in what is left. Plus the biggest kinds of spending over those six months.
 */
export function profit(invoices, bills, receipts, now, cur) {
  const keys = monthsBack(now, 6), m = Object.fromEntries(keys.map((k) => [k, { month: k, in: 0, out: 0, tax: 0, cats: {} }])), cat = {};
  for (const p of ins(invoices, cur).list) { const k = m[p.day.slice(0, 7)]; if (k && p.day <= now) { k.in += p.c; k.tax += p.tax; } }
  for (const o of outs(bills, receipts, cur)) {
    const k = m[o.day.slice(0, 7)]; if (!k || o.day > now) continue;
    k.out += o.c; k.cats[o.category] = (k.cats[o.category] || 0) + o.c; cat[o.category] = (cat[o.category] || 0) + o.c;
  }
  const months = keys.map((k) => ({ month: k, in: m[k].in / 100, out: m[k].out / 100, tax: m[k].tax / 100, left: (m[k].in - m[k].tax - m[k].out) / 100, cats: Object.fromEntries(Object.entries(m[k].cats).map(([a, c]) => [a, c / 100])) }));
  const sum = (f) => keys.reduce((s, k) => s + m[k][f], 0);
  return { currency: cur, months, thisMonth: months[months.length - 1], six: { in: sum("in") / 100, out: sum("out") / 100, tax: sum("tax") / 100, left: (sum("in") - sum("tax") - sum("out")) / 100 },
    categories: Object.entries(cat).map(([category, c]) => ({ category, amount: c / 100 })).sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category)) };
}

/**
 * The hero's 14 days, a week back and a week ahead (today is the 8th): money that came in and went out on each day
 * that has passed, and from today on what is expected in and out, the same days as the 90 day forecast
 * (plan-lib.mjs expected()): invoices due or promised, bills due, and costs that come back.
 * Late invoices and late bills are not on it: they are in Who owes you and Bills to pay.
 */
export function cash(invoices, bills, receipts, now, cur, exp) {
  const from = addDays(now, -7), to = addDays(now, 6), days = Array.from({ length: 14 }, (_, i) => ({ day: addDays(from, i), in: 0, out: 0, expIn: 0, expOut: 0 }));
  const at = (d) => days.find((x) => x.day === d);
  for (const p of ins(invoices, cur).list) { const d = p.day <= now && at(p.day); if (d) d.in += p.c; }
  for (const o of outs(bills, receipts, cur)) { const d = o.day <= now && at(o.day); if (d) d.out += o.c; }
  for (const d of days) { const e = d.day >= now && exp.days[d.day]; if (e) { d.expIn = e.in; d.expOut = e.out; } }
  return { currency: cur, from, to, days: days.map((d) => ({ day: d.day, in: d.in / 100, out: d.out / 100, expIn: d.expIn / 100, expOut: d.expOut / 100 })) };
}
/** Bills still to pay: all of them, the late ones, and the ones to pay this week (late ones included, snoozed ones not). */
export function billsSum(bills, now, cur) {
  const s = { currency: cur, open: 0, openAmount: 0, late: 0, lateAmount: 0, week: 0, weekAmount: 0 }, end = addDays(now, 6);
  for (const b of bills) {
    if (b.paid || b.notBill || b.sameAs || b.currency !== cur) continue;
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
  const inThis = new Set();
  const other = l[kind === "bills" ? "receipts" : "bills"] || []; // no bill and receipt share an id
  for (const raw of Array.isArray(list) ? list : []) {
    const label = (kind === "bills" ? "bill " : "receipt ") + line(raw.vendor || raw.id || "?", 40);
    let amount = typeof raw.amount === "string" ? amountIn(raw.amount) : raw.amount;
    // Money a supplier gave back: a receipt below zero, or one that says it is a refund. It lowers the costs.
    const refund = kind === "receipts" && (raw.refund === true || amount < 0);
    if (refund) amount = Math.abs(amount);
    if (kind === "bills" && amount < 0) { problems.push(`${label}: a credit from a supplier is not a bill. Add it to the receipts, with "refund": true.`); continue; }
    if (!(amount > 0)) { problems.push(`${label}: the amount must be a number above 0`); continue; }
    const day = kind === "bills" ? raw.due : raw.date;
    if (!realDay(day)) { problems.push(`${label}: the ${kind === "bills" ? "due date" : "date"} must be YYYY-MM-DD`); continue; }
    if (kind === "receipts" && day > now) { problems.push(`${label}: the date is later than today`); continue; }
    if (raw.category != null && !CATS.includes(raw.category)) { problems.push(`${label}: the category is one of ${CATS.join(", ")}`); continue; }
    const q = checkQuote(root, raw, amount, label); if (q.error) { problems.push(q.error); continue; }
    if (!raw.id && !line(raw.vendor)) { problems.push(`${label}: no vendor`); continue; }
    // Read again, it is the same one: the same vendor and day, with the same amount or from the same line or file.
    // Two numbers are two, whatever else is the same.
    const same = (x) => !(x.number && raw.number && fold(x.number) !== fold(raw.number)) && fold(x.vendor) === fold(raw.vendor) && !!x.refund === refund && (cents(x.amount) === cents(amount) || x.quote === q.quote || (kind === "bills" && x.path === q.path));
    const id = ID.test(raw.id || "") && !findIn(other, raw.id) ? raw.id : freeId(l[key].concat(other), slug(`${raw.vendor}-${day}${kind === "receipts" ? "-" + Math.round(amount) + (refund ? "-refund" : "") : ""}`), (x) => l[key].includes(x) && same(x));
    let x = findIn(l[key], id);
    if (inThis.has(id)) notes.push(`kept one: two in this list look like the same ${kind === "bills" ? "bill" : "receipt"} (${id}). If they are two, give each its own "number" and run it again`);
    inThis.add(id);
    if (!x) { x = { id }; l[key].push(x); notes.push(`new: ${id}`); }
    const facts = kind === "bills" ? ["vendor", "number", "what", "currency", "due", "issued", "from", "subject", "source"] : ["vendor", "number", "what", "currency", "date", "from", "subject", "source"];
    for (const k of facts) if (raw[k] != null && raw[k] !== "") x[k] = line(raw[k], 120);
    if (refund) x.refund = true;
    if (typeof raw.tax === "number" && raw.tax >= 0 && raw.tax < amount) x.tax = Math.round(raw.tax * 100) / 100;
    x.amount = Math.round(amount * 100) / 100; x.path = q.path; x.quote = q.quote;
    if (!x.currency && knownCurrency(l)) x.currency = knownCurrency(l);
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
  delete b.snoozed; delete b.notBill; delete b.back; delete b.sameAs;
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
  if (b.sameAs) { delete b.sameAs; b.back = { by, on: now }; return { note: `${b.vendor}: counted on its own again` }; }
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
/** The currency a paper that names none is in: what the owner set, else the one every other paper on the list is in. "" when nobody knows. */
export function knownCurrency(l) {
  const set = (l.business || {}).currency; if (/^[A-Z]{3}$/.test(set || "")) return set;
  const all = new Set([].concat(l.invoices || [], l.bills || [], l.receipts || []).filter((x) => !["hand", "billing"].includes(x.source)).map((x) => x.currency).filter(Boolean));
  return all.size === 1 ? [...all][0] : "";
}
/** A cost the owner typed in: cash, card or wages that never reached the email. Below zero is money given back. */
export function addCost(l, given, by, now, cur) {
  const vendor = line(given.vendor, 80), what = line(given.what, 110), n = amountIn(given.amount), day = String(given.date || now);
  if (!vendor) return { error: "Who was paid?" };
  if (!(Math.abs(n) > 0 && Math.abs(n) < 1000000)) return { error: "Type an amount like 450 or 1,280.50." };
  if (!realDay(day) || day > now) return { error: "The day is today or earlier." };
  if (!CATS.includes(given.category)) return { error: "Pick a kind of cost." };
  const r = { id: freeId(l.receipts.concat(l.bills || []), slug(`${vendor}-${day}-${Math.round(Math.abs(n))}`) || `cost-${day}`, () => false), vendor, amount: Math.abs(n), currency: cur, date: day, category: given.category, categoryBy: by, source: "hand", on: now };
  if (what) r.what = what;
  if (n < 0) r.refund = true;
  l.receipts.push(r);
  return { note: `${vendor}: added`, id: r.id };
}
/** Takes away a cost the owner typed in. One that was read from a file stays, marked "not a business cost". */
export function dropCost(l, id) {
  const r = findIn(l.receipts, id); if (!r) return { error: "no such receipt", missing: true };
  if (r.source !== "hand") return { error: "That one was read from a file. Say it is not a business cost instead." };
  l.receipts = l.receipts.filter((x) => x !== r);
  return { note: `${r.vendor}: removed` };
}
/** The owner's answer to "is this in twice?": the same one (counted once) or two costs. */
export function setTwin(l, id, other, same, by, now) {
  const x = findIn(l.receipts, id) || findIn(l.bills, id), o = findIn(l.bills, other) || findIn(l.receipts, other);
  if (!x || !o || x === o) return { error: "no such cost", missing: true };
  if (same) {
    x.sameAs = { id: other, by, on: now };
    // The receipt of a bill that was still open: the bill is paid, on the receipt's day.
    if (x.date && o.due && !o.paid) { o.paid = { on: x.date, by, how: "Its receipt" }; delete o.snoozed; x.sameAs.paidIt = true; }
    return { note: `${x.vendor}: counted once` };
  }
  if (x.sameAs && x.sameAs.paidIt && o.paid) delete o.paid;
  delete x.sameAs; x.notSame = [...new Set([...(x.notSame || []), other])];
  return { note: `${x.vendor}: two costs` };
}

// ── For the accountant: a year's spending as a CSV in Exports/ in the cabinet ──
const csvCell = (v) => { const s = String(v == null ? "" : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const MAYBE = "May be in twice";
export function expensesCsv(l, year, root, plain) {
  const rows = [];
  const tax = (x) => (x.tax == null ? "" : ((x.refund ? -1 : 1) * x.tax).toFixed(2));
  for (const r of l.receipts || []) if (!r.personal && !r.sameAs && r.date.slice(0, 4) === year) rows.push([r.date, plain(r.vendor), r.what || "", CAT_LABEL[r.category], ((r.refund ? -1 : 1) * r.amount).toFixed(2), tax(r), r.currency, r.refund ? "Refund" : r.source === "hand" ? "Typed in" : "Receipt", r.path || "", r.quote || "", r.twin ? MAYBE : ""]);
  for (const b of l.bills || []) if (b.paid && !b.sameAs && b.paid.on.slice(0, 4) === year) rows.push([b.paid.on, plain(b.vendor), b.what || "", CAT_LABEL[b.category], b.amount.toFixed(2), tax(b), b.currency, "Bill paid", b.path || "", b.quote || "", b.twin ? MAYBE : ""]);
  if (!rows.length) return { error: `There is nothing spent in ${year} to save.` };
  rows.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  return writeCsv(root, `Exports/Expenses ${year}.csv`, ["Date", "Paid to", "What", "Category", "Amount", "Sales tax in it", "Currency", "Kind", "From the file", "The line it says", "Note"], rows, 4, 6);
}
/** Every payment that came in during the year, with who paid it and for which invoice. Refunds are below zero. */
export function paymentsCsv(l, year, root) {
  const { list, undated } = ins(l.invoices || []), rows = [];
  for (const p of list) if (p.day.slice(0, 4) === year) rows.push([p.day, p.inv.client, p.inv.number, p.inv.for || "", (p.c / 100).toFixed(2), p.inv.tax ? (p.tax / 100).toFixed(2) : "", p.inv.currency, p.how]);
  rows.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  for (const p of undated) rows.push(["day not known", p.inv.client, p.inv.number, p.inv.for || "", (p.c / 100).toFixed(2), p.inv.tax ? (p.tax / 100).toFixed(2) : "", p.inv.currency, "Not in any year's total"]);
  if (!rows.length) return { error: `Nothing came in in ${year}.` };
  return writeCsv(root, `Exports/Payments in ${year}.csv`, ["Date", "Customer", "Invoice", "For", "Amount", "Sales tax in it", "Currency", "Note"], rows, 4, 6);
}
/** Who still owed money at the end of the year (or today, in this year), and how much. */
export function owedCsv(l, year, root, now) {
  const end = year === now.slice(0, 4) ? now : `${year}-12-31`, rows = [];
  for (const inv of l.invoices || []) {
    if ((inv.issued || inv.due) > end || (inv.paid && !inv.paid.on)) continue;
    const upTo = (list) => add((list || []).filter((x) => !x.on || x.on <= end)), c = cents(inv.amount) - upTo(inv.credits) - upTo(inv.payments);
    if (c > 0 && !(inv.paid && inv.paid.on <= end)) rows.push([inv.client, inv.number, inv.issued || "", inv.due, inv.amount.toFixed(2), (c / 100).toFixed(2), inv.currency]);
  }
  if (!rows.length) return { error: `Nobody owed anything at the end of ${year}.` };
  rows.sort((a, b) => a[3].localeCompare(b[3]));
  return writeCsv(root, `Exports/Still owed ${year}.csv`, ["Customer", "Invoice", "Date", "Due", "Invoice total", `Still owed on ${end}`, "Currency"], rows, 5, 6);
}
// A cell that starts like a formula would run in a spreadsheet: it gets a quote mark in front, unless it is a number.
const safe = (v) => { const s = String(v == null ? "" : v); return /^[=+\-@\t]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? "'" + s : s; };
/** Rows as a CSV in Exports/. `amountAt` and `curAt` say which columns hold the amount and its currency: totals are per currency. */
function writeCsv(root, rel, head, rows, amountAt, curAt) {
  const abs = path.join(root, rel), totals = {};
  for (const r of rows) totals[r[curAt]] = (totals[r[curAt]] || 0) + cents(r[amountAt]);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs + ".tmp", "\ufeff" + [head].concat(rows).map((r) => r.map((v) => csvCell(safe(v))).join(",")).join("\r\n") + "\r\n"); fs.renameSync(abs + ".tmp", abs);
  return { file: rel, rows: rows.length, totals: Object.fromEntries(Object.entries(totals).map(([k, c]) => [k, c / 100])) };
}
