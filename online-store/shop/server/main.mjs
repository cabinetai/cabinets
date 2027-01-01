// The Online Store page's own server. Cabinet starts it once the owner allows it; the page reaches it at
// /api/app-server/run/<cabinet>/shop/~/<route>. Every change goes through the helper the agent uses.
//
//   GET  /ping
//   POST /sync          {}                     read the exports in exports/ again
//   POST /export-add?name=&at=   a CSV file as it is: put in exports/ when it is one the page can read
//   POST /shipped       { order, shipped, tracking }  mark an order shipped by hand, or take that back
//   POST /packed        { order, packed }      the box is ready and waits to go, or take that back
//   POST /ship-days     { shop, days, weekends }  within how many days a shop's orders go out, or "" for 3
//   POST /lead          { item, days }         an item made to order takes this many days, or "" for the shop's own
//   POST /order-add     { channel, id, on, customer, items, note }  an order the shop's file does not have yet
//   POST /order-remove  { order }              one added that way
//   POST /postage       { shop, cost }         what posting one parcel costs, or "" for what the buyer paid
//   POST /tracking      { order, tracking }    a shipped order's tracking number, or "" to take it away
//   POST /reorder-at    { item, at }           an item's reorder level, or "" for the default
//   POST /reorder       { item, qty, supplier, arrives }  a reorder was handed to the chat
//   POST /reorder-sent  { item }               the person sent it to the supplier
//   POST /received      { item, qty }          it came in: the stock is added
//   POST /reorder-clear { item }               the reorder is off
//   POST /supplier      { name, email }        a supplier on the person's list
//   POST /supplier-remove { supplier }
//   POST /cost          { item, cost }         what one item costs the person, or "" to take it away
//   POST /fees          { shop, pct, fixed }   a shop's fee, or both "" for the estimate
//   POST /return        { order, item, qty, reason | email, outcome, on }  something came back
//   POST /return-outcome { return, outcome }   refund, exchange, credit or "" (not decided)
//   POST /return-why    { return, why }        the kind of reason, from the short list, or ""
//   POST /return-remove { return }
//   POST /draft         { email, text }        the reply to a customer, as the person edited it
//   POST /done          { email, done }        a customer email is answered, or open again
//   POST /asked         { email }              the reply was handed to the chat for the person's OK
//   POST /unasked       { email }              it no longer waits there
//   POST /promo         { items, off }         a promotion for slow items was asked in the chat
//   POST /example       { shop, orders, stock, emails, hand }  the example the page shows, saved before the first
//                                                change on it; only when there is no data file yet
import http from "node:http";
import { build, commit, current, unchanged, setShipped, setPacked, setShipDays, setTracking, setWhy, setReorderAt, setLead, addOrder, removeOrder, setPostage, markReorder, markSent, markReceived, clearReorder, addSupplier, removeSupplier, setCost, setFees, addReturn, setOutcome, removeReturn, setDraft, setDone, markAsked, clearAsked, markPromo, saveExample, addExport, Refused } from "./lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const APP = process.env.CABINET_APP_PATH || "";
const LIMIT = 64 * 1024, MAX_FILE = 20 * 1024 * 1024;

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
// The host names the person on every request. With no name at all (an older Cabinet on a computer) it is the owner.
function who(req) {
  const h = req.headers["x-cabinet-user"];
  if (!h) return { name: "You", role: "owner" };
  try { const u = JSON.parse(decodeURIComponent(h)); return { name: (u && u.name) || "You", role: (u && u.role) || "viewer" }; }
  catch { return { name: "You", role: "viewer" }; }
}
function bytes(req, max, words) {
  return new Promise((resolve, reject) => {
    // Past the cap the rest is read and dropped, so the answer still reaches the page.
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= max) chunks.push(c); });
    req.on("end", () => size > max ? reject(new Refused(400, words)) : resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}
async function body(req) {
  const t = await bytes(req, LIMIT, "That is too much text.");
  try { const b = t.length ? JSON.parse(t.toString("utf8")) : {}; if (!b || typeof b !== "object" || Array.isArray(b)) throw 0; return b; } catch { throw new Refused(400, "The request was not JSON."); }
}
const ROUTES = {
  "/sync": () => "Read your exports",
  "/shipped": (l, b, me) => { setShipped(l, b.order, b.shipped !== false, me, b.tracking); return b.shipped !== false ? "Order marked shipped" : "Order back on the list to ship"; },
  "/packed": (l, b, me) => { setPacked(l, b.order, b.packed !== false, me); return b.packed !== false ? "Order marked packed" : "Order not packed"; },
  "/ship-days": (l, b, me) => { setShipDays(l, b, me); return "Shipping days saved"; },
  "/lead": (l, b) => { setLead(l, b.item, b.days); return "Days to make it saved"; },
  "/order-add": (l, b, me) => { addOrder(l, b, me); return "Order added"; },
  "/order-remove": (l, b) => { removeOrder(l, b.order); return "Order removed"; },
  "/postage": (l, b, me) => { setPostage(l, b.shop, b.cost, me); return "Postage saved"; },
  "/tracking": (l, b, me) => { setTracking(l, b.order, b.tracking, me); return "Tracking number saved"; },
  "/reorder-at": (l, b) => { setReorderAt(l, b.item, b.at); return "Reorder level saved"; },
  "/reorder": (l, b, me) => { markReorder(l, b.item, b.qty, b.supplier, b.arrives, me); return "Reorder asked in the chat"; },
  "/reorder-sent": (l, b, me) => { markSent(l, b.item, me); return "Reorder marked sent"; },
  "/received": (l, b, me) => { markReceived(l, b.item, b.qty, me); return "Stock received"; },
  "/reorder-clear": (l, b) => { clearReorder(l, b.item); return "Reorder taken off"; },
  "/supplier": (l, b, me) => { addSupplier(l, b.name, b.email, me); return "Supplier added"; },
  "/supplier-remove": (l, b) => { removeSupplier(l, b.supplier); return "Supplier removed"; },
  "/cost": (l, b, me) => { setCost(l, b.item, b.cost, me); return "Cost saved"; },
  "/fees": (l, b, me) => { setFees(l, b.shop, b.pct, b.fixed, me); return "Fees saved"; },
  "/return": (l, b, me) => { addReturn(l, b, me); return "Return logged"; },
  "/return-outcome": (l, b, me) => { setOutcome(l, b.return, b.outcome, me); return "Outcome saved"; },
  "/return-why": (l, b) => { setWhy(l, b.return, b.why); return "Return reason saved"; },
  "/return-remove": (l, b) => { removeReturn(l, b.return); return "Return removed"; },
  "/draft": (l, b, me) => { setDraft(l, b.email, b.text, me); return "Reply saved"; },
  "/done": (l, b, me) => { setDone(l, b.email, b.done !== false, me); return b.done !== false ? "Email marked answered" : "Email open again"; },
  "/asked": (l, b, me) => { markAsked(l, b.email, me); return "Reply asked in the chat"; },
  "/unasked": (l, b) => { clearAsked(l, b.email); return "Reply no longer waiting"; },
  "/promo": (l, b, me) => { markPromo(l, b.items, b.off, me); return "Promotion asked in the chat"; },
};
async function handle(req, res) {
  if (!TOKEN || req.headers["x-cabinet-app-token"] !== TOKEN) return json(res, 403, { error: "Not from this cabinet." });
  const url = new URL(req.url || "/", "http://shop"), route = url.pathname;
  if (req.method === "GET" && route === "/ping") return json(res, 200, { ok: true });
  if (req.method !== "POST" || !(ROUTES[route] || route === "/example" || route === "/export-add")) return json(res, 404, { error: "Not found" });
  const me = who(req);
  if (me.role !== "owner" && me.role !== "editor") return json(res, 403, { error: "Only the cabinet's owner and editors can change this." });
  try {
    if (route === "/export-add") {
      const file = addExport(url.searchParams.get("name"), await bytes(req, MAX_FILE, "That file is over 20 MB. Export a shorter date range."), url.searchParams.get("at"));
      const out = commit(build(current()).l);
      if (typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message: "Export added" });
      return json(res, 200, { ok: true, latest: out, file });
    }
    const b = await body(req);
    if (route === "/example") {
      const out = saveExample(b);
      if (typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message: "Example saved" });
      return json(res, 200, { ok: true, latest: out });
    }
    const was = current(), { l } = build(was);
    // Opening the page asks for a sync. When the exports say nothing new, nothing is written.
    // With no exports and no data yet nothing is written either, so the page keeps showing the example.
    if (route === "/sync" && (unchanged(was, l) || (!was.generatedAt && !l.orders.length && !l.stock.length))) return json(res, 200, { ok: true, latest: was, same: true });
    const message = ROUTES[route](l, b, me.name);
    const out = commit(l);
    if (typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message });
    return json(res, 200, { ok: true, latest: out });
  } catch (e) {
    if (e instanceof Refused) return json(res, e.code, { error: e.message });
    throw e;
  }
}
const server = http.createServer((req, res) => { handle(req, res).catch((e) => json(res, 500, { error: "That did not save. Try again. " + (e && e.message ? e.message : String(e)) })); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("message", () => { });
const stop = () => server.close(() => process.exit(0));
process.on("SIGTERM", stop); process.on("SIGINT", stop);
