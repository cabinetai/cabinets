// Money Drawer's own server. Cabinet starts it from a read-only copy of billing/server/ once the cabinet's owner has
// allowed it, and the page reaches it at /api/app-server/run/<cabinet>/billing/~/<route>. It writes what the
// person does by hand on the page, through the same helpers the agents use.
// It never sends anything and never pays anything: a reminder or an invoice goes out only from the chat, as a card
// the owner approves, and "paid" on a bill only records that the owner paid it.
//
// Money in (money-lib.mjs)
//   POST /paid     { id, on }          they paid on that day; it leaves the list
//   POST /promised { id, date }        they promised a date; no chasing until it has passed
//   POST /no-chase { id, why? }        do not chase this one
//   POST /back     { id }              put it back on the list (undoes paid, a promise, don't chase, a dispute)
//   POST /draft    { id, text }        the person's own words for the reminder ("" restores the standard one)
//   POST /asked    { id, cancel? }     the reminder waits in the chat for the owner's OK (cancel: take it back)
//   POST /refresh                      count the days again (a new day changes who is late and the tone)
//   POST /start                        leave the sample: an empty list of your own
// Invoices for a job (invoice-lib.mjs)
//   POST /draft-invoice   { client, lines: [{ description, amount }], email? }
//   POST /discard-invoice { id }            throw the draft away
//   POST /invoice-asked   { id, cancel? }   the draft waits in the chat for the owner's OK
// Money out (spend-lib.mjs)
//   POST /bill-paid  { id, on }        the owner paid this bill on that day
//   POST /bill-snooze { id, until }    hide it until that day
//   POST /bill-not   { id }            not a bill: set aside, counted nowhere
//   POST /bill-back  { id }            back on the list to pay (undoes paid, snoozed, not a bill)
//   POST /category   { id, category }  a receipt's or a bill's kind of cost
//   POST /personal   { id, personal }  a receipt that is not a business cost (or is again)
//   POST /export     { year }          the year's costs as a CSV in Exports/ for the accountant
// Planning ahead (plan-lib.mjs). Only the owner and editors set these; an agent's write never changes them.
//   POST /budget        { category, limit }   a monthly limit for a kind of cost (limit null takes it away)
//   POST /tax-rate      { rate }              the percent of each payment in to set aside for tax (null: none)
//   POST /not-recurring { key, not }          a payee the helper found coming back is not a regular cost (not: false undoes it)
//   POST /year-end      { year }              the year in one CSV in Exports/ for the accountant (the PDF is the page's)
//   GET  /ledger                       the saved ledger when it exceeds Cabinet’s small-file reader
//   GET  /ping
import http from "node:http";
import * as M from "./money-lib.mjs";
import * as P from "./spend-lib.mjs";
import { draftJob, discardDraft, setDraftAsked, addDraftEmail } from "./invoice-lib.mjs";
import * as Plan from "./plan-lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const WS = process.env.CABINET_WORKSPACE || "";
const LIMIT = 64 * 1024;

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
const refuse = (res, code, error, more) => json(res, code, Object.assign({ error }, more));
function who(req) {
  try { const u = JSON.parse(decodeURIComponent(req.headers["x-cabinet-user"] || "")); return { name: (u && u.name) || "you", role: (u && u.role) || "owner" }; }
  catch { return { name: "you", role: "owner" }; }
}
function body(req) {
  return new Promise((resolve, reject) => {
    // Past the cap the rest is read and dropped, so the answer still reaches the page.
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= LIMIT) chunks.push(c); });
    req.on("end", () => { if (size > LIMIT) return reject(new Error("too large")); try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}); } catch { reject(new Error("not JSON")); } });
    req.on("error", reject);
  });
}
function changed(paths, message) {
  if (typeof process.send === "function") process.send({ type: "changed", paths: paths.filter(Boolean).map((p) => (WS ? WS + "/" : "") + p), message });
}
// Every answer carries the list as it now stands, so the page never shows one half old.
const both = (more) => Object.assign({ ok: true, latest: M.build(M.current(), M.today()).l }, more);

// ── Invoices ──
const MONEY = ["/refresh", "/paid", "/promised", "/no-chase", "/back", "/draft", "/asked"];
function moneyRoute(res, name, b, person) {
  const l = M.current(), now = M.today(), id = String(b.id || "");
  let r, message;
  if (name === "/refresh") { r = { note: "counted again" }; message = "Counted the days again"; }
  else if (name === "/paid") { r = M.setPaid(l, id, String(b.on || now), "hand", "", now); message = "Marked paid in Money Drawer"; }
  else if (name === "/promised") {
    if (String(b.date || "") < now) return refuse(res, 400, "A promised date is today or later.");
    r = M.setPromised(l, id, String(b.date || ""), "hand", now); message = "Promised date saved in Money Drawer";
  }
  else if (name === "/no-chase") { r = M.setNoChase(l, id, b.why, "hand", now); message = "Set to not chase in Money Drawer"; }
  else if (name === "/back") { r = M.putBack(l, id, "hand", now); message = "Put back on the list in Money Drawer"; }
  else if (name === "/draft") { r = M.setDraft(l, id, b.text, "hand", {}, now); message = "Reminder edited in Money Drawer"; }
  else { r = M.setAsked(l, id, person.name, !!b.cancel, now); message = b.cancel ? "Reminder taken back in Money Drawer" : "Reminder handed to the chat for approval"; }
  if (r.missing) return refuse(res, 404, "That invoice is not on the list any more. Reload and try again.");
  if (r.error) return refuse(res, 400, r.error);
  const { l: next, problems } = M.build(l, now);
  if (problems.length) return refuse(res, 409, "The list could not be written: " + problems.join("; "));
  M.commit(next);
  changed([M.relFile()], message);
  return json(res, 200, both({ note: r.note }));
}

// ── Invoices for a job ──
function billRoute(res, name, b, person) {
  let r, message;
  if (name === "/draft-invoice") { r = draftJob(b, "hand"); message = "Invoice drafted in Money Drawer"; }
  else if (name === "/invoice-email") { r = addDraftEmail(String(b.id || ""), b.email); if (!r.error) r.paths = [r.path]; message = "Client email saved on invoice draft"; }
  else if (name === "/discard-invoice") { r = discardDraft(String(b.id || "")); message = "Draft invoice discarded"; }
  else { r = setDraftAsked(String(b.id || ""), person.name, !!b.cancel); message = b.cancel ? "Invoice taken back from the chat" : "Invoice handed to the chat for approval"; }
  if (r.error) return refuse(res, r.code || 400, r.error);
  changed(r.paths, message);
  return json(res, 200, both({ note: r.note, draft: r.draft ? r.draft.id : undefined }));
}

// ── Money out ──
function spendRoute(res, name, b) {
  const l = M.current(), now = M.today(), id = String(b.id || "");
  if (name === "/start") {
    if (M.hasList()) return json(res, 200, both());
    M.commit(M.build({ business: {}, invoices: [] }, now).l);
    changed([M.relFile()], "Started your own billing");
    return json(res, 200, both());
  }
  if (name === "/export") {
    const year = String(b.year || "");
    if (!/^\d{4}$/.test(year) || year > now.slice(0, 4)) return refuse(res, 400, "Which year? Four digits, this year or before.");
    const out = P.expensesCsv(M.build(l, now).l, year, M.root, (v) => String(v || "").replace(/^\[DEMO\]\s*/, ""));
    if (out.error) return refuse(res, 409, out.error);
    changed([out.file], "Costs saved for the accountant");
    return json(res, 200, both({ export: out }));
  }
  let r, message;
  if (name === "/bill-paid") { r = P.setBillPaid(l, id, String(b.on || now), "hand", "", now); message = "Bill marked paid in Money Drawer"; }
  else if (name === "/bill-snooze") { r = P.setBillSnooze(l, id, String(b.until || ""), "hand", now); message = "Bill snoozed in Money Drawer"; }
  else if (name === "/bill-not") { r = P.setNotBill(l, id, "hand", now); message = "Set aside as not a bill"; }
  else if (name === "/bill-back") { r = P.billBack(l, id, "hand", now); message = "Bill back on the list to pay"; }
  else if (name === "/category") { r = P.setCategory(l, id, String(b.category || ""), "hand"); message = "Category changed in Money Drawer"; }
  else { if (typeof b.personal !== "boolean") return refuse(res, 400, "Say personal: true or false."); r = P.setPersonal(l, id, b.personal, "hand", now); message = b.personal ? "Set as not a business cost" : "Counted as a business cost again"; }
  if (r.missing) return refuse(res, 404, "That is not on the list any more. Reload and try again.");
  if (r.error) return refuse(res, 400, r.error);
  const { l: next, problems } = M.build(l, now);
  if (problems.length) return refuse(res, 409, "The list could not be written: " + problems.join("; "));
  M.commit(next);
  changed([M.relFile()], message);
  return json(res, 200, both({ note: r.note }));
}

// ── Planning ahead ──
function planRoute(res, name, b, person) {
  const l = M.current(), now = M.today();
  if (name === "/year-end") {
    const year = String(b.year || "");
    if (!/^\d{4}$/.test(year) || year > now.slice(0, 4)) return refuse(res, 400, "Which year? Four digits, this year or before.");
    const built = M.build(l, now).l, y = (built.years || []).find((x) => x.year === year);
    const out = M.saveYear(built, y, year, now);
    if (out.error) return refuse(res, 409, out.error);
    changed([out.file], "The year saved for the accountant");
    return json(res, 200, both({ export: out }));
  }
  let r, message;
  if (name === "/budget") {
    if (!("limit" in b)) return refuse(res, 400, "Say the limit, or null to take the budget away.");
    r = Plan.setBudget(l, String(b.category || ""), b.limit, "hand", now); message = b.limit === null ? "Budget taken away in Money Drawer" : "Budget set in Money Drawer";
  } else if (name === "/tax-rate") {
    if (!("rate" in b)) return refuse(res, 400, "Say the rate, or null for no tax set-aside.");
    r = Plan.setTaxRate(l, b.rate, "hand", now); message = "Tax set-aside changed in Money Drawer";
  } else {
    if (typeof b.not !== "boolean") return refuse(res, 400, "Say not: true or false.");
    const known = (M.build(l, now).l.recurring || []).map((x) => x.key);
    r = Plan.setNotRecurring(l, b.key, b.not, "hand", now, known); message = b.not ? "Marked not recurring in Money Drawer" : "Recurring again in Money Drawer";
  }
  if (r.missing) return refuse(res, 404, r.error);
  if (r.error) return refuse(res, 400, r.error);
  const { l: next, problems } = M.build(l, now);
  if (problems.length) return refuse(res, 409, "The list could not be written: " + problems.join("; "));
  M.commit(next);
  changed([M.relFile()], message);
  return json(res, 200, both({ note: r.note }));
}

const PLAN = ["/budget", "/tax-rate", "/not-recurring", "/year-end"];
const BILL = ["/draft-invoice", "/discard-invoice", "/invoice-asked", "/invoice-email"];
const SPEND = ["/start", "/export", "/bill-paid", "/bill-snooze", "/bill-not", "/bill-back", "/category", "/personal"];
async function handle(req, res) {
  if (TOKEN && req.headers["x-cabinet-app-token"] !== TOKEN) return refuse(res, 403, "Not from this cabinet.");
  const url = new URL(req.url || "/", "http://billing");
  if (req.method === "GET" && url.pathname === "/ping") return json(res, 200, { ok: true });
  if (req.method === "GET" && url.pathname === "/ledger") {
    if (!M.hasList()) return refuse(res, 404, "The ledger file is missing.");
    return json(res, 200, M.current());
  }
  const name = url.pathname, area = MONEY.includes(name) ? moneyRoute : SPEND.includes(name) ? spendRoute : BILL.includes(name) ? billRoute : PLAN.includes(name) ? planRoute : null;
  if (req.method !== "POST" || !area) return refuse(res, 404, "Not found");
  const person = who(req);
  if (person.role !== "owner" && person.role !== "editor") return refuse(res, 403, "Only the cabinet's owner and editors can change Money Drawer.");
  let b;
  try { b = await body(req); } catch (e) { return refuse(res, 400, "The request was " + e.message + "."); }
  if (!b || typeof b !== "object" || Array.isArray(b)) return refuse(res, 400, "The request was not an object.");
  return area(res, name, b, person);
}

const server = http.createServer((req, res) => { handle(req, res).catch((e) => { try { refuse(res, 500, "Money Drawer's server hit a snag: " + (e && e.message ? e.message : String(e))); } catch { } }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("message", () => { /* the host's replies; this server asks nothing */ });
const stop = () => server.close(() => process.exit(0));
process.on("SIGTERM", stop); process.on("SIGINT", stop);
