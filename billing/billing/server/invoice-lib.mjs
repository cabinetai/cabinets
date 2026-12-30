// An invoice for a job: who it is for, what was done, and the price of each part. The helper gives it the next
// number, today's date and a due date from the client's usual terms, and adds the total. It stays a draft until
// the owner approves it in the chat and the Billing Assistant sends it; then it joins the invoices as owed.
// Each change here works on the ledger it is given and returns { note } or { error, code }; the caller saves it.
//
//   draft      made on the page (New invoice, or a finished job) or by the Billing Assistant (invoice-draft).
//   asked      the owner pressed Send; the Billing Assistant has it in the chat.
//   sent       it went out after the owner's OK (invoice-sent). It is owed from then on.
import { daysBetween, money, longDate, slug, mainCurrency, firstName } from "./money-lib.mjs";
import { amountIn, leftOf } from "./spend-lib.mjs";

const plain = (s) => String(s || "").replace(/^\[DEMO\]\s*/, "").trim().toLowerCase();
const shown = (s) => String(s || "").replace(/^\[DEMO\]\s*/, "");
const clean = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const addDays = (day, n) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) + n * 86400000).toISOString().slice(0, 10);
const ofClient = (l, client) => l.invoices.filter((x) => plain(x.client) === plain(client)).sort((a, b) => String(b.issued || b.due).localeCompare(String(a.issued || a.due)));
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GONE = { error: "That draft is not there any more. Reload and try again.", code: 404 };
const at = (l, id) => (l.drafts || []).find((x) => x.id === id);

/** Everything that has a number or an id, also what the owner took off the list: it can be put back. */
const every = (l) => l.invoices.concat(l.drafts || [], Object.entries(l.removed || {}).filter(([, r]) => r && r.inv).map(([id, r]) => ({ ...r.inv, id })));
/** The next number after the highest one in use, in the same style: INV-1044 then INV-1045. */
function nextNumber(l) {
  let best = null;
  for (const x of every(l)) {
    const m = /^(.*?)(\d{1,12})$/.exec(String(x.number || "")); if (!m || /\d$/.test(m[1])) continue;
    if (!best || +m[2] > best.n) best = { pre: m[1], n: +m[2], width: m[2].length };
  }
  if (!best) return "INV-1001";
  const used = new Set(every(l).map((x) => x.number).concat(l.retired || []));
  let n = best.n + 1, num;
  do num = best.pre + String(n++).padStart(best.width, "0"); while (used.has(num));
  return num;
}
/** The days a client has to pay: what their last two invoices agree on, else the business's, else their last one's, else 30.
    One invoice due the same day is a deposit, not how they always pay. */
function termsFor(l, client) {
  const days = ofClient(l, client).filter((x) => x.issued && x.due).map((x) => Math.max(0, daysBetween(x.issued, x.due))), own = (l.business || {}).terms;
  if (days.length > 1 && days[0] === days[1]) return days[0];
  return Number.isInteger(own) ? own : days.find((n) => n > 0) || 30;
}
/** The sales tax on the lines: "8.25%" of them, or an amount. Returns { tax, rate? } or { error }. */
function taxOn(v, lines) {
  const s = String(v == null ? "" : v).trim(), pct = s.endsWith("%"), n = pct ? Number(s.slice(0, -1).trim().replace(",", ".")) : amountIn(s); if (!s || n === 0) return { tax: 0 };
  const sum = lines.reduce((c, x) => c + Math.round(x.amount * 100), 0);
  if (!(n > 0) || !isFinite(n) || (pct && n > 50)) return { error: "Type the sales tax as 8.25% or as an amount.", code: 400 };
  return pct ? { tax: Math.round(sum * n / 100) / 100, rate: n } : { tax: Math.round(n * 100) / 100 };
}
const isDay = (s) => /^\d{4}-\d\d-\d\d$/.test(String(s || "")) && !isNaN(Date.parse(s));
/** What else a draft can say: the customer's address, their PO or job number, the due date, the number and sales tax. */
function details(l, d, g) {
  if ("address" in g) { const v = clean(g.address, 160); if (v) d.address = v; else delete d.address; }
  if ("po" in g) { const v = clean(g.po, 60); if (v) d.po = v; else delete d.po; }
  if (g.number && clean(g.number, 60) !== d.number) { const v = clean(g.number, 60); if (l.invoices.concat(l.drafts).some((x) => x !== d && x.number === v)) return { error: `${v} is another invoice on the list.`, code: 409 }; d.number = v; }
  if (g.due) { if (!isDay(g.due) || daysBetween(d.issued, g.due) < 0 || daysBetween(d.issued, g.due) > 365) return { error: "The due date is the day of the invoice or later.", code: 400 }; if (g.due !== d.due) d.dueSet = true; d.due = g.due; d.terms = daysBetween(d.issued, g.due); }
  if ("tax" in g) { const t = taxOn(g.tax, d.lines); if (t.error) return t; delete d.tax; delete d.taxRate; if (t.tax) d.tax = t.tax; if (t.rate) d.taxRate = t.rate; }
  else if (d.taxRate) d.tax = taxOn(d.taxRate + "%", d.lines).tax;
  if (!(d.lines.reduce((c, x) => c + Math.round(x.amount * 100), 0) > 0)) return { error: "What is taken off is more than the invoice comes to.", code: 400 };
  return deposit(d, g);
}
/**
 * A deposit the customer paid before this invoice. It comes off after the sales tax, which is due on the whole job, and
 * it is money that came in on its own day. One that had its own invoice is counted there already: `depositBilled`.
 */
function deposit(d, g) {
  const total = d.lines.reduce((c, x) => c + Math.round(x.amount * 100), 0) + Math.round((d.tax || 0) * 100);
  if ("deposit" in g) {
    delete d.payments; delete d.credits;
    const s = String(g.deposit == null ? "" : g.deposit).trim(), n = Math.abs(amountIn(s));
    if (s && n !== 0) {
      if (!(n > 0)) return { error: "Type the deposit as an amount, like 500.", code: 400 };
      if (g.depositOn && (!isDay(g.depositOn) || daysBetween(g.depositOn, d.on) < 0)) return { error: "The day they paid the deposit is today or earlier.", code: 400 };
      if (g.depositBilled) d.credits = [{ on: d.on, amount: n, by: d.by, billed: true, why: "Deposit, on its own invoice" }];
      else d.payments = [{ ...(g.depositOn ? { on: g.depositOn } : {}), amount: n, by: d.by, how: "Deposit" }];
    }
  }
  const took = (d.payments || d.credits || []).reduce((c, x) => c + Math.round(x.amount * 100), 0);
  return took && took >= total ? { error: "The deposit is less than the whole invoice.", code: 400 } : {};
}

/** Lines as typed or read: 1 to 12, each words and a price. A price below zero takes something off, like a discount. Returns { lines } or { error }. */
function checkLines(given) {
  const list = Array.isArray(given) ? given : [];
  if (!list.length || list.length > 12) return { error: "An invoice has 1 to 12 lines.", code: 400 };
  const lines = [];
  for (const x of list) {
    const description = clean(x && x.description, 110), amount = amountIn(x && x.amount);
    if (!description) return { error: "Say what was done on each line, so the client can read it.", code: 400 };
    if (!(amount && Math.abs(amount) < 1000000)) return { error: `"${description}" needs a price, like 450 or 1,280.50.`, code: 400 };
    // As a line it would lower the sales tax, and the money would never be counted as paid.
    if (amount < 0 && /\bdeposit|\bprepa(id|yment)|already paid|down ?payment/i.test(description)) return { error: "Put a deposit under Deposit they paid, not on a line, so the sales tax and your income stay right.", code: 400 };
    lines.push({ description, amount: Math.round(amount * 100) / 100 });
  }
  return { lines };
}
/** Draft the invoice for one job. `by` is "hand" (the page) or "agent". `job` links it to a finished job on the list. */
export function draftJob(l, given, by, now, job) {
  const g = given && typeof given === "object" ? given : {}; l.drafts = l.drafts || [];
  const typed = clean(g.client, 80);
  if (!typed) return { error: "Who is the invoice for? Type the client's name.", code: 400 };
  const got = checkLines(g.lines); if (got.error) return got;
  // A client already on the list keeps their name as written there, their address and their terms.
  const known = ofClient(l, typed)[0] || null, client = known ? known.client : typed;
  if (by !== "hand") {
    const open = l.drafts.find((d) => plain(d.client) === plain(client));
    if (open) return { error: `The draft ${open.number} for ${shown(open.client)} is still open. The owner sends or discards it first.`, code: 409 };
  }
  const last = ofClient(l, client).find((x) => x.email || x.contact) || {};
  const email = clean(g.email, 120) || last.email || "", contact = clean(g.contact, 80) || last.contact || "";
  if (email && !EMAIL.test(email)) return { error: "That email address does not look right.", code: 400 };
  const number = nextNumber(l), terms = termsFor(l, client);
  const free = (n) => { let id = slug(n) || "draft"; const ids = new Set(every(l).map((x) => x.id)); while (ids.has(id)) id += "-b"; return id; };
  let id = free(number);
  const draft = { id, number, client, currency: known ? known.currency : mainCurrency(l), issued: now, due: addDays(now, terms), terms, lines: got.lines, by, on: now };
  if (contact) draft.contact = contact; if (email) draft.email = email;
  if (known) { const a = ofClient(l, client).find((x) => x.address); if (a) draft.address = a.address; }
  const more = details(l, draft, g); if (more.error) return more;
  if (draft.number !== number) { id = free(draft.number); draft.id = id; }
  l.drafts.push(draft);
  if (job) job.draft = id;
  return { draft: id, note: `${number}: drafted for ${shown(client)}, due ${draft.due}` };
}
/** The owner corrects a draft before it goes out: who, what, the prices or the address. */
export function editDraft(l, id, given) {
  const d = at(l, id); if (!d) return GONE;
  if (d.asked) return { error: `${d.number} is waiting for your OK in the chat. Take it back first.`, code: 409 };
  const client = clean(given.client, 80), email = clean(given.email, 120), got = checkLines(given.lines);
  if (!client) return { error: "Who is the invoice for? Type the client's name.", code: 400 };
  if (email && !EMAIL.test(email)) return { error: "That email address does not look right.", code: 400 };
  if (got.error) return got;
  if (plain(client) !== plain(d.client)) delete d.contact;
  d.client = plain(client) === plain(d.client) ? d.client : client; d.lines = got.lines;
  if (email) d.email = email; else if ("email" in given) delete d.email;
  const more = details(l, d, given); if (more.error) return more;
  return { draft: id, note: `${d.number}: changed` };
}
/** Throw a draft away. A finished job it was made from goes back on the list. */
export function discardDraft(l, id) {
  const d = at(l, id); if (!d) return GONE;
  if (d.asked) return { error: `${d.number} is waiting for your OK in the chat. Take it back first.`, code: 409 };
  l.drafts = l.drafts.filter((x) => x !== d);
  // Its card may still stand in the chat. The number is never used again, so approving that card cannot mark another invoice as sent.
  if (d.handed) l.retired = (l.retired || []).concat(d.number).slice(-200);
  for (const j of l.jobs || []) if (j.draft === id) delete j.draft;
  return { note: `${d.number}: discarded` };
}
/** The draft waits in the chat for the owner's OK (cancel: taken back). The page never sends it itself. */
export function setDraftAsked(l, id, who, cancel, now) {
  const d = at(l, id); if (!d) return GONE;
  if (cancel) { if (!d.asked) return { error: `${d.number} is not waiting in the chat.`, code: 409 }; delete d.asked; }
  else { if (d.asked) return { error: `${d.number} is already waiting for your OK in the chat.`, code: 409 }; if (!d.email) return { error: `There is no email address for ${shown(d.client)} yet.`, code: 409 }; d.asked = { on: now, by: who }; d.handed = true; }
  return { note: `${d.number}: ${cancel ? "no longer waiting" : "waiting for the owner's OK in the chat"}` };
}
/** The day it is due when it goes out on `day`: the date the owner typed, else the client's terms from that day. */
const dueOf = (d, day) => (d.dueSet && d.due >= day ? d.due : addDays(day, d.terms));
/** It went out after the owner approved it: an owed invoice now, due by the client's terms from the day it went. */
export function invoiceSent(l, id, on, now) {
  const d = at(l, id); if (!d) return { error: `No draft ${id}. It may be sent or discarded already.`, code: 404 };
  if (!/^\d{4}-\d\d-\d\d$/.test(on) || on > now) return { error: "The day it was sent is YYYY-MM-DD, today or earlier.", code: 400 };
  l.drafts = l.drafts.filter((x) => x !== d);
  const inv = { id: d.id, number: d.number, client: d.client, amount: (d.lines.reduce((c, x) => c + Math.round(x.amount * 100), 0) + Math.round((d.tax || 0) * 100)) / 100, currency: d.currency, issued: on, due: dueOf(d, on), source: "billing",
    ref: "Made in Money Drawer", for: d.lines.length === 1 ? d.lines[0].description : `${d.lines[0].description}, and ${d.lines.length - 1} more`, lines: d.lines };
  for (const k of ["contact", "email", "address", "po", "tax", "taxRate", "payments", "credits"]) if (d[k]) inv[k] = d[k];
  l.invoices.push(inv);
  return { note: `${d.number} is sent and owed: ${money(inv.amount, d.currency)}, due ${inv.due}` };
}
/** The email the Billing Assistant sends for a draft, after the owner's OK. */
export function invoiceText(d, business, now) {
  const first = firstName(d.contact), from = (business && (business.from || business.name)) || "", total = money(d.amount, d.currency), amt = money(leftOf(d) / 100, d.currency);
  const biz = shown(business && business.name);
  const rows = d.lines.map((x) => `${x.description}: ${money(x.amount, d.currency)}`);
  if (d.tax) rows.push(`Sales tax: ${money(d.tax, d.currency)}`);
  const less = (d.payments || []).map((p) => [`Deposit paid${p.on ? " " + longDate(p.on, now) : ""}`, p.amount]).concat((d.credits || []).map((p) => [p.why, p.amount]));
  const own = business || {}, foot = [own.address, own.phone, own.taxId].filter(Boolean).join(", ");
  // An invoice that says "see below" for a payment line nobody set would send the client looking for nothing.
  const pay = business && business.pay ? `How to pay: ${business.pay}` : "Reply to this email and I will send you how to pay.";
  return { subject: `Invoice ${d.number}${biz ? " from " + biz : ""}`, text: [first ? `Hi ${first},` : "Hello,", `Here is invoice ${d.number} for ${amt}${d.po ? `, your reference ${d.po}` : ""}. It is due on ${longDate(dueOf(d, now), now)}.`, rows.join("\n"), [`Total: ${total}`, ...less.map(([t, n]) => `${t}: ${money(-n, d.currency)}`), ...(less.length ? [`To pay: ${amt}`] : [])].join("\n"), pay, "Thank you," + (from ? "\n" + from : "") + (foot ? "\n" + foot : "")].join("\n\n") };
}
