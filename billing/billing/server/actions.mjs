// Every change the owner can make on the page, in one place. The page's server (main.mjs) runs these and saves the
// ledger; the page itself runs the same code to show the change at once, and for its made-up example, which is never
// saved. Nothing here sends or pays anything: a reminder or an invoice goes out only from the chat, as a card the owner
// approves, and "paid" on a bill only records that the owner paid it.
import * as M from "./money-lib.mjs";
import * as P from "./spend-lib.mjs";
import * as Plan from "./plan-lib.mjs";
import * as I from "./invoice-lib.mjs";
import { answerJob } from "./jobs-lib.mjs";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const id = (b) => String(b.id || "");
const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);

/** route: [what it does, the words Cabinet's history shows]. Each returns { note } or { error, code?, missing? }. */
const ROUTES = {
  // Money in
  "paid": [(l, b, who, now) => M.setPaid(l, id(b), String(b.on || now), "hand", "", now), "Marked paid in Money Drawer"],
  "part": [(l, b, who, now) => M.setPart(l, id(b), b.amount, String(b.on || now), "hand", "", now), "Part payment saved in Money Drawer"],
  "part-fix": [(l, b, who, now) => M.fixPart(l, id(b), Number(b.i), b.on === null ? null : String(b.on || ""), "hand", now, b.was), "Payment corrected in Money Drawer"],
  "credit": [(l, b, who, now) => M.setCredit(l, id(b), b.amount, b.why, "hand", now), "Money taken off an invoice in Money Drawer"],
  "refund": [(l, b, who, now) => M.setRefund(l, id(b), b.amount, String(b.on || now), "hand", now), "Money given back, saved in Money Drawer"],
  "line-off": [(l, b, who, now) => M.dropLine(l, id(b), String(b.kind || ""), Number(b.i), now, b.was), "Invoice line removed in Money Drawer"],
  "fix-invoice": [(l, b, who, now) => M.fixInvoice(l, id(b), b, "hand", now), "Invoice corrected in Money Drawer"],
  "take-off": [(l, b, who, now) => M.takeOff(l, id(b), "hand", now), "Invoice taken off the list in Money Drawer"],
  "put-on": [(l, b) => M.putOn(l, id(b)), "Invoice back on the list in Money Drawer"],
  "not-twin": [(l, b) => M.notTwin(l, id(b), String(b.other || "")), "Two invoices kept apart in Money Drawer"],
  "undo": [(l, b) => undo(l, id(b), String(b.kind || "invoices"), b.n), "Last change undone in Money Drawer"],
  "promised": [(l, b, who, now) => String(b.date || "") < now ? { error: "A promised date is today or later." } : M.setPromised(l, id(b), String(b.date), "hand", now), "Promised date saved in Money Drawer"],
  "no-chase": [(l, b, who, now) => M.setNoChase(l, id(b), b.why, "hand", now), "Set to not chase in Money Drawer"],
  "back": [(l, b, who, now) => M.putBack(l, id(b), "hand", now), "Put back on the list in Money Drawer"],
  "draft": [(l, b, who, now) => M.setDraft(l, id(b), b.text, "hand", {}, now), "Reminder edited in Money Drawer"],
  "asked": [(l, b, who, now) => M.setAsked(l, id(b), who, !!b.cancel, now), "Reminder handed to the chat for approval"],
  "sent": [(l, b, who, now) => M.setSent(l, id(b), now, now), "Reminder marked as sent in Money Drawer"],
  "email": [(l, b) => {
    const x = l.invoices.find((v) => v.id === id(b)); if (!x) return { missing: true };
    if (!EMAIL.test(line(b.email, 120))) return { error: "Type a full email address." };
    x.email = line(b.email, 120); x.fixed = [...new Set([...(x.fixed || []), "email"])]; return { note: "Address saved" };
  }, "Client email saved in Money Drawer"],
  // Invoices for a job
  "draft-invoice": [(l, b, who, now) => I.draftJob(l, b, "hand", now), "Invoice drafted in Money Drawer"],
  "edit-invoice": [(l, b) => I.editDraft(l, id(b), b), "Draft invoice changed in Money Drawer"],
  "discard-invoice": [(l, b) => I.discardDraft(l, id(b)), "Draft invoice discarded"],
  "invoice-asked": [(l, b, who, now) => I.setDraftAsked(l, id(b), who, !!b.cancel, now), "Invoice handed to the chat for approval"],
  "invoice-sent": [(l, b, who, now) => I.invoiceSent(l, id(b), now, now), "Invoice marked as sent in Money Drawer"],
  // Finished jobs
  "job-invoice": [(l, b, who, now) => {
    const j = (l.jobs || []).find((x) => x.id === id(b)); if (!j) return { missing: true };
    if (j.draft && (l.drafts || []).concat(l.invoices).some((x) => x.id === j.draft)) return { error: "This job has an invoice already.", code: 409 };
    // Everything typed on the job's invoice goes with it. Another customer never gets this one's address.
    const own = !b.client || String(b.client).trim().toLowerCase() === String(j.client).trim().toLowerCase();
    return I.draftJob(l, { ...b, client: b.client || j.client, ...(own ? { contact: j.contact, email: b.email || j.email } : {}), lines: Array.isArray(b.lines) ? b.lines : j.lines }, "hand", now, j);
  }, "Finished job invoiced in Money Drawer"],
  "job-answer": [(l, b, who, now) => answerJob(l, id(b), b.how === undefined ? null : b.how, "hand", now), "Finished job answered in Money Drawer"],
  // Money out
  "bill-paid": [(l, b, who, now) => P.setBillPaid(l, id(b), String(b.on || now), "hand", "", now), "Bill marked paid in Money Drawer"],
  "bill-snooze": [(l, b, who, now) => P.setBillSnooze(l, id(b), String(b.until || ""), "hand", now), "Bill snoozed in Money Drawer"],
  "bill-not": [(l, b, who, now) => P.setNotBill(l, id(b), "hand", now), "Set aside as not a bill"],
  "bill-back": [(l, b, who, now) => P.billBack(l, id(b), "hand", now), "Bill back on the list to pay"],
  "twin": [(l, b, who, now) => typeof b.same !== "boolean" ? { error: "Say same: true or false." } : P.setTwin(l, id(b), String(b.other || ""), b.same, "hand", now), "A cost that was in twice, answered in Money Drawer"],
  "add-cost": [(l, b, who, now) => P.addCost(l, b, "hand", now, M.mainCurrency(l)), "Cost typed in on Money Drawer"],
  "drop-cost": [(l, b) => P.dropCost(l, id(b)), "Cost removed in Money Drawer"],
  "category": [(l, b) => P.setCategory(l, id(b), String(b.category || ""), "hand"), "Category changed in Money Drawer"],
  "personal": [(l, b, who, now) => typeof b.personal !== "boolean" ? { error: "Say personal: true or false." } : P.setPersonal(l, id(b), b.personal, "hand", now), "Business cost changed in Money Drawer"],
  // Planning ahead
  "budget": [(l, b, who, now) => "limit" in b ? Plan.setBudget(l, String(b.category || ""), b.limit, "hand", now) : { error: "Say the limit, or null to take the budget away." }, "Budget set in Money Drawer"],
  "tax-rate": [(l, b, who, now) => "rate" in b ? Plan.setTaxRate(l, b.rate, "hand", now, b.base) : { error: "Say the rate, or null for no tax set-aside." }, "Tax set-aside changed in Money Drawer"],
  "not-recurring": [(l, b, who, now) => typeof b.not !== "boolean" ? { error: "Say not: true or false." } : Plan.setNotRecurring(l, b.key, b.not, "hand", now, (M.build(l, now).l.recurring || []).map((x) => x.key)), "Regular cost changed in Money Drawer"],
  "drop-broken": [(l, b) => M.dropBroken(l, Number(b.i)), "Unreadable row removed in Money Drawer"],
  // Who the reminders and invoices are from
  "business": [(l, b) => {
    l.business = l.business || {};
    if (b.currency) { if (!/^[A-Z]{3}$/.test(b.currency)) return { error: "The currency is three letters, like USD." }; l.business.currency = b.currency; }
    for (const [k, max] of Object.entries(M.BIZ)) if (k in b) { const v = line(b[k], max); if (v) l.business[k] = v; else delete l.business[k]; }
    return { note: "Saved" };
  }, "Business details saved in Money Drawer"],
};
/** What a press can change about an invoice or a bill, so Undo puts back exactly what was there: a dispute, a promised day, a payment. */
const MARKS = ["paid", "promised", "dispute", "noChase", "asked", "back", "draft", "payments", "credits", "refunds", "snoozed", "notBill", "sameAs", "number", "client", "amount", "tax", "due", "issued", "currency", "lines", "fixed"];
const UNDOABLE = { paid: "invoices", part: "invoices", "part-fix": "invoices", credit: "invoices", refund: "invoices", "line-off": "invoices", promised: "invoices", "no-chase": "invoices", back: "invoices", "fix-invoice": "invoices", "bill-paid": "bills", "bill-snooze": "bills", "bill-not": "bills", "bill-back": "bills" };
const marks = (x) => JSON.stringify(MARKS.map((k) => (x[k] === undefined ? null : x[k])));
/** Short, to tell whether anything changed since. */
const sign = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36) + s.length; };
/** `n` names the change to take back. Somebody else's, or one the list has moved on from, is never undone. */
function undo(l, key, kind, n) {
  const x = (kind === "bills" ? l.bills : l.invoices).find((v) => v.id === key); if (!x) return { missing: true };
  if (!x.before || !x.before.was) return { error: "There is nothing to undo." };
  if ((n && x.before.n !== n) || x.before.sig !== sign(marks(x))) return { error: "This changed since, so it was not undone. Open it to correct it.", code: 409 };
  for (const [k, v] of Object.entries(x.before.was)) if (v === null) delete x[k]; else x[k] = v;
  delete x.before; return { note: "Undone" };
}
export const ACTIONS = Object.keys(ROUTES);

/** Runs one change on a copy of the ledger. Returns { l, note, message, draft } or { error, code }. */
export function act(ledger, route, b, who, now) {
  const l = JSON.parse(JSON.stringify(ledger)), [run, message] = ROUTES[route];
  for (const k of ["invoices", "drafts", "jobs", "bills", "receipts"]) l[k] = l[k] || [];
  const at = UNDOABLE[route] && l[UNDOABLE[route]].find((x) => x.id === id(b || {})), was = at && JSON.parse(JSON.stringify(at));
  const r = run(l, b || {}, who, now);
  if (r.missing) return { error: "That is not on the list any more. Reload and try again.", code: 404 };
  if (r.error) return { error: r.error, code: r.code || 400 };
  const { l: next, problems } = M.build(l, now);
  if (problems.length) return { error: "The list could not be written: " + problems.join("; "), code: 409 };
  const x = was && next[UNDOABLE[route]].find((v) => v.id === was.id), s = JSON.stringify;
  if (x) x.before = { n: String((b || {}).n || "").slice(0, 40), sig: sign(marks(x)), was: Object.fromEntries(MARKS.filter((k) => s(x[k]) !== s(was[k])).map((k) => [k, was[k] === undefined ? null : was[k]])) };
  return { l: next, note: r.note, message: b && b.cancel ? "Taken back from the chat in Money Drawer" : message, draft: r.draft };
}
