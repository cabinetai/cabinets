// An invoice for a job: who it is for, what was done, and the price of each part. The helper gives it the next
// number, today's date and a due date from the client's usual terms, and adds the total. It stays a draft until
// the owner approves it in the chat and the Billing Assistant sends it; then it joins the invoices as owed.
//
//   draft      made on the page (Invoice a job) or by the Billing Assistant (invoice-draft).
//   asked      the owner pressed Send for approval; the Billing Assistant has it in the chat.
//   sent       the Billing Assistant sent it after the owner's OK (invoice-sent). It is owed from then on.
//
//   node billing/money.mjs invoice-draft @<file.json>  { client, lines: [{ description, amount }], contact?, email? }
//   node billing/money.mjs invoice <id>                the email to send for a draft: to, subject, words
//   node billing/money.mjs invoice-asked <id> [--cancel]   the draft waits in the chat for the owner's OK (or no longer)
//   node billing/money.mjs invoice-sent <id> [date]    it went out after the owner approved it
//   node billing/money.mjs discard <id>                the owner said to throw the draft away
import fs from "node:fs";
import path from "node:path";
import { current, build, commit, relFile, today, daysBetween, money, longDate, slug, cli as moneyCli } from "./money-lib.mjs";

const plain = (s) => String(s || "").replace(/^\[DEMO\]\s*/, "").trim().toLowerCase();
const shown = (s) => String(s || "").replace(/^\[DEMO\]\s*/, "");
const clean = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const addDays = (day, n) => new Date(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) + n * 86400000).toISOString().slice(0, 10);
const ofClient = (l, client) => l.invoices.filter((x) => plain(x.client) === plain(client)).sort((a, b) => String(b.issued || b.due).localeCompare(String(a.issued || a.due)));

/** The next number after the highest one in use, in the same style: INV-1044 then INV-1045. */
export function nextNumber(l) {
  let best = null;
  for (const x of l.invoices.concat(l.drafts || [])) {
    const m = /^(.*?)(\d+)$/.exec(String(x.number || "")); if (!m) continue;
    if (!best || +m[2] > best.n) best = { pre: m[1], n: +m[2], width: m[2].length };
  }
  if (!best) return "INV-1001";
  const used = new Set(l.invoices.concat(l.drafts || []).map((x) => x.number));
  let n = best.n + 1, num;
  do num = best.pre + String(n++).padStart(best.width, "0"); while (used.has(num));
  return num;
}
/** The days a client has to pay: the terms on their latest invoice, else the business's, else 30. */
export function termsFor(l, client) {
  const last = ofClient(l, client).find((x) => x.issued && x.due);
  if (last) return Math.max(0, daysBetween(last.issued, last.due));
  return Number.isInteger((l.business || {}).terms) ? l.business.terms : 30;
}
function mainCurrency(l) { return (l.business || {}).currency || ((l.totals || [])[0] || {}).currency || ((l.invoices || [])[0] || {}).currency || "USD"; }
function save(l, now) {
  const { l: next, problems } = build(l, now);
  if (problems.length) return { error: "The list could not be written: " + problems.join("; "), code: 409 };
  commit(next);
  return { latest: next, path: relFile() };
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Draft the invoice for one job. `by` is "hand" (the page) or "agent". Lines: 1 to 12, each words and a price. */
export function draftJob(given, by, now = today()) {
  const g = given && typeof given === "object" ? given : {}, l = current(); l.drafts = l.drafts || [];
  const typed = clean(g.client, 80);
  if (!typed) return { error: "Who is the invoice for? Type the client's name.", code: 400 };
  const lines = Array.isArray(g.lines) ? g.lines : [];
  if (!lines.length || lines.length > 12) return { error: "An invoice has 1 to 12 lines.", code: 400 };
  const out = [];
  for (const x of lines) {
    const description = clean(x && x.description, 110), amount = Number(String(x && x.amount != null ? x.amount : "").replace(/[$,\s]/g, ""));
    if (!description) return { error: "Say what was done on each line, so the client can read it.", code: 400 };
    if (!(amount > 0 && amount < 1000000) || Math.round(amount * 100) !== amount * 100) return { error: `"${description}" needs a price, like 450 or 1,280.50.`, code: 400 };
    out.push({ description, amount });
  }
  // A client already on the list keeps their name as written there, their address and their terms.
  const known = ofClient(l, typed)[0] || null, client = known ? known.client : typed;
  const open = l.drafts.find((d) => plain(d.client) === plain(client));
  if (open) return { error: `The draft ${open.number} for ${shown(open.client)} is still open. Send it or discard it first.`, code: 409 };
  const last = ofClient(l, client).find((x) => x.email || x.contact) || {};
  const email = clean(g.email, 120) || last.email || "", contact = clean(g.contact, 80) || last.contact || "";
  if (email && !EMAIL.test(email)) return { error: "That email address does not look right.", code: 400 };
  const number = nextNumber(l), terms = termsFor(l, client);
  let id = slug(number) || "draft"; while (l.invoices.some((x) => x.id === id) || l.drafts.some((x) => x.id === id)) id += "-b";
  const draft = { id, number, client, currency: mainCurrency(l), issued: now, due: addDays(now, terms), terms, lines: out, by, on: now };
  if (contact) draft.contact = contact; if (email) draft.email = email;
  l.drafts.push(draft);
  const r = save(l, now); if (r.error) return r;
  const d = r.latest.drafts.find((x) => x.id === id);
  return { latest: r.latest, draft: d, paths: [r.path], note: `${number}: drafted for ${shown(client)}, ${money(d.amount, d.currency)}, due ${d.due}` };
}
/** Fill the missing recipient on this draft without changing the client's other invoices. */
export function addDraftEmail(id, address, now = today()) {
  const email = typeof address === "string" ? address.trim() : "";
  if (email.length > 120 || !EMAIL.test(email)) return { error: "Enter a valid client email address.", code: 400 };
  const l = current(), d = (l.drafts || []).find((x) => x.id === id);
  if (!d) return { error: "This draft no longer exists.", code: 404 };
  if (d.asked || (d.email && d.email !== email)) return { error: "This draft has changed. Reload it to review its recipient.", code: 409 };
  d.email = email;
  return save(l, now);
}
/** Throw a draft away. */
export function discardDraft(id, now = today()) {
  const l = current(), d = (l.drafts || []).find((x) => x.id === id);
  if (!d) return { error: "That draft is not there any more. Reload and try again.", code: 404 };
  if (d.asked) return { error: `${d.number} is waiting for your OK in the chat. Take it back first.`, code: 409 };
  l.drafts = l.drafts.filter((x) => x !== d);
  const r = save(l, now); if (r.error) return r;
  return { latest: r.latest, paths: [r.path], note: `${d.number}: discarded` };
}
/** The draft waits in the chat for the owner's OK (cancel: taken back). The page never sends it itself. */
export function setDraftAsked(id, who, cancel, now = today()) {
  const l = current(), d = (l.drafts || []).find((x) => x.id === id);
  if (!d) return { error: "That draft is not there any more. Reload and try again.", code: 404 };
  if (cancel) { if (!d.asked) return { error: `${d.number} is not waiting in the chat.`, code: 409 }; delete d.asked; }
  else { if (d.asked) return { error: `${d.number} is already waiting for your OK in the chat.`, code: 409 }; if (!d.email) return { error: `There is no email address for ${shown(d.client)} yet. Tell the Billing Assistant in the chat.`, code: 409 }; d.asked = { on: now, by: who }; }
  const r = save(l, now); if (r.error) return r;
  return { latest: r.latest, paths: [r.path], note: `${d.number}: ${cancel ? "no longer waiting" : "waiting for the owner's OK in the chat"}` };
}
/** It went out after the owner approved it: an owed invoice now, due by the client's terms from the day it went. */
export function invoiceSent(id, on = today(), now = today()) {
  const l = current(), d = (l.drafts || []).find((x) => x.id === id);
  if (!d) return { error: `No draft ${id}. The owner may have discarded it: ask them.`, code: 404 };
  if (!/^\d{4}-\d\d-\d\d$/.test(on) || on > now) return { error: "The day it was sent is YYYY-MM-DD, today or earlier.", code: 400 };
  l.drafts = l.drafts.filter((x) => x !== d);
  const inv = { id: d.id, number: d.number, client: d.client, amount: d.amount, currency: d.currency, issued: on, due: addDays(on, d.terms), source: "billing",
    ref: "Made in Money Drawer", for: d.lines.length === 1 ? d.lines[0].description : `${d.lines[0].description}, and ${d.lines.length - 1} more`, lines: d.lines };
  if (d.contact) inv.contact = d.contact; if (d.email) inv.email = d.email;
  l.invoices.push(inv);
  const r = save(l, now); if (r.error) return r;
  return { latest: r.latest, paths: [r.path], note: `${d.number} is sent and owed: ${money(d.amount, d.currency)}, due ${inv.due}` };
}
/** The email the Billing Assistant sends for a draft, after the owner's OK. */
export function invoiceText(d, business, now = today()) {
  const first = String(d.contact || "").split(" ")[0], from = (business && (business.from || business.name)) || "", amt = money(d.amount, d.currency);
  const biz = shown(business && business.name);
  const rows = d.lines.map((x) => `${x.description}: ${money(x.amount, d.currency)}`);
  const pay = business && business.pay ? `How to pay: ${business.pay}` : "The payment details are on the invoice.";
  return { subject: `Invoice ${d.number}${biz ? " from " + biz : ""}`, text: [first ? `Hi ${first},` : "Hello,", `Here is invoice ${d.number} for ${amt}. It is due on ${longDate(addDays(now, d.terms), now)}.`, rows.join("\n"), `Total: ${amt}`, pay, "Thank you," + (from ? "\n" + from : "")].join("\n\n") };
}

// The Billing Assistant's commands for invoices for a job; everything else goes to the money helper.
export function cli(argv) {
  const [cmd, ...args] = argv;
  const fail = (msg) => { console.error("money: " + msg); process.exit(1); };
  const done = (r) => { if (r.error) fail(r.error); console.log(r.note); };
  if (cmd === "invoice-draft") {
    let g; try { g = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), String(args[0] || "").replace(/^@/, "")), "utf8")); } catch { fail("give a JSON file: { client, lines: [{ description, amount }] }"); }
    return done(draftJob(g, "agent"));
  }
  if (cmd === "invoice") {
    const l = current(), d = (l.drafts || []).find((x) => x.id === args[0]);
    if (!d) fail("no such draft: " + args[0]);
    const m = invoiceText(build(l).l.drafts.find((x) => x.id === d.id), l.business);
    if (!d.email) console.log("warning: no email address for this client. Ask the owner for it.");
    return console.log(`to: ${d.email || "?"}\nsubject: ${m.subject}\n---\n${m.text}`);
  }
  if (cmd === "invoice-asked") { const cancel = args.includes("--cancel"); return done(setDraftAsked(args.filter((a) => a !== "--cancel")[0], "agent", cancel)); }
  if (cmd === "invoice-sent") return done(invoiceSent(args[0], args[1] || today()));
  if (cmd === "discard") return done(discardDraft(args[0]));
  return moneyCli(argv);
}
