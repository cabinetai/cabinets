// The Online Store page's helper. Two doors into the same files: node shop/shop.mjs (the agent's command line)
// and shop/server/main.mjs (the page's own server, for what the person does by hand).
//
// The shop's numbers come only from the exports the person drops in exports/: a Shopify orders export
// (orders_export.csv), an Etsy order items export (EtsySoldOrderItems*.csv), a Shopify inventory export
// (inventory_export.csv), an Etsy listings export (EtsyListingsDownload.csv) and a Shopify Payments payouts export
// (payment_transactions_export*.csv, for each order's real fee). The kind of each file is told from its header row,
// never from its name. Nothing here connects to a store.
//
// build() reads the exports, the agent's emails and the person's hand changes, and writes nothing; commit()
// writes shop/data/latest.json. What the person did by hand (an order marked shipped, a reorder level, a reply
// edited, an email done, a tracking number, an item's cost, a supplier, a reorder on the way or received, a return) lives under `hand`
// and wins over anything an export or an agent read says.
//
//   node shop/shop.mjs                  what needs doing today
//   node shop/shop.mjs sync             read the exports again, write latest.json
//   node shop/shop.mjs ship             every order to ship, oldest first
//   node shop/shop.mjs shipments        orders that have gone out, newest first, with their tracking numbers
//   node shop/shop.mjs picklist         the items to pack, summed across those orders
//   node shop/shop.mjs order <id>       one order: items, status, when it shipped
//   node shop/shop.mjs stock            every item: on the shelf, promised to orders, free, sold in 4 weeks, low or slow
//   node shop/shop.mjs emails           customer emails still open, with their drafts
//   node shop/shop.mjs week             the last 7 days of sales
//   node shop/shop.mjs profit           profit per item and per shop, last 30 days, after fees and costs
//   node shop/shop.mjs returns          what came back, why, and what was decided
//   node shop/shop.mjs read @file.json  add what the agent read: { shop, emails, replied, returns }
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

// The server runs from a read-only copy of this code, so the host names the app folder in the data tree.
const fromEnv = process.env.CABINET_APP_DIR;
const appDir = fromEnv && path.isAbsolute(fromEnv) ? fromEnv : path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const root = path.dirname(appDir);
const dataDir = path.join(appDir, "data");
const exportsDir = path.join(root, "exports");
const LATEST = path.join(dataDir, "latest.json");
const REORDER_AT = 5; // the reorder level until the person sets one for an item
const SLOW_STOCK = 4; // an item with at least this many left and no sale in 4 weeks is slow
const MAX_EXPORT = 20 * 1024 * 1024;
const SHIP_DAYS = 3; // an order goes out within this many working days of being placed, until the person sets their own
const PROFIT_DAYS = 30; // profit is counted over the last 30 days
// What a shop takes per order, until the person sets their own: a percent of the items and shipping, plus a fixed
// amount. Estimates from the stores' published US rates; a payouts export gives Shopify's real fee per order.
const FEES = {
  Etsy: { pct: 9.5, fixed: 0.45, why: "Etsy's 6.5% transaction fee, 3% + $0.25 processing and a $0.20 listing fee" },
  Shopify: { pct: 2.9, fixed: 0.3, why: "Shopify Payments' online rate on the Basic plan" },
};
// Why something came back: a short fixed list, so returns can be counted by reason.
const REASONS = { damaged: "Damaged or faulty", different: "Not as described", wrong: "Wrong item", unsuited: "Does not suit", late: "Arrived too late", mind: "Changed their mind", other: "Something else" };
const OUTCOMES = { refund: "Refund", exchange: "Exchange", credit: "Store credit" };

export class Refused extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const no = (code, msg) => { throw new Refused(code, msg); };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const hash = (s) => createHash("sha1").update(s).digest("hex").slice(0, 10);
// Etsy titles run to 140 characters and often start alike, so a long one keeps a mark of all of it.
const slug = (s) => { const t = String(s).replace(/\[demo\]\s*/gi, "").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, "-").replace(/^-|-$/g, ""); return (t.length > 60 ? t.slice(0, 49) + "-" + hash(t) : t) || "item"; };
const rel = (abs) => path.relative(root, abs).split(path.sep).join("/");
const p2 = (n) => String(n).padStart(2, "0");
function today(d = new Date()) { return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; }
function daysBetween(a, b) { const t = (s) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((t(b) - t(a)) / 864e5); }
function addDays(day, n) { const [y, m, d] = day.split("-").map(Number); return today(new Date(y, m - 1, d + n, 12)); }
// One line of plain text, with no dash used as a sentence break.
const line = (v, max = 300) => String(v == null ? "" : v).replace(/\s+/g, " ").replace(/\s[–—-]\s/g, ", ").replace(/[–—]/g, ", ").trim().slice(0, max);
const money = (v) => { const n = parseFloat(String(v == null ? "" : v).replace(/[^0-9.\-]/g, "")); return isFinite(n) ? Math.round(n * 100) / 100 : 0; };
const whole = (v) => { const n = parseInt(String(v == null ? "" : v).replace(/[^0-9\-]/g, ""), 10); return isFinite(n) ? n : null; };
// The day an order has to leave: so many days after it was placed, weekends left out unless the person ships on them.
function dueDay(on, n, weekends) { if (weekends) return addDays(on, n); let d = on; while (n > 0) { d = addDays(d, 1); const [y, m, x] = d.split("-").map(Number), w = new Date(y, m - 1, x, 12).getDay(); if (w && w < 6) n--; } return d; }
const DAY = /^(\d{4})-(\d\d)-(\d\d)$/;
const isDay = (s) => { const m = DAY.exec(String(s || "")); return !!m && new Date(+m[1], m[2] - 1, +m[3]).getDate() === +m[3]; };
const r2 = (n) => Math.round(n * 100) / 100;

// ---- Reading a CSV: quotes, commas and line breaks inside quotes, a byte order mark. ----
function csv(text) {
  const rows = []; let row = [], cell = "", q = false;
  text = String(text).replace(/^﻿/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const head = (rows.shift() || []).map((h) => h.trim());
  return { head, rows: rows.filter((r) => r.some((c) => c.trim())).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || "").trim()]))) };
}
// "2026-11-20 14:03:11 -0500" (Shopify) or "11/20/26" and "11/20/2026" (Etsy) as YYYY-MM-DD.
function dayOf(s) {
  s = String(s || "").trim(); let m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})\b/.exec(s);
  if (m) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; const d = `${y}-${p2(m[1])}-${p2(m[2])}`; return isDay(d) ? d : null; }
  return null;
}
const has = (head, ...cols) => cols.every((c) => head.includes(c));
// Word for word, for what a buyer typed: only the line breaks and the file's own codes are tidied.
const typed = (v, max = 600) => { const s = String(v == null ? "" : v).replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim(); return s.length > max ? s.slice(0, max) + "…" : s; };
const cell = (r, ...names) => { for (const n of names) if (r[n]) return r[n]; return ""; };
const col = (head, start) => head.find((h) => h === start) || head.find((h) => h.startsWith(start)) || null;
// Shopify's other stock layout has no Location column: after the item's own columns comes one column per location, with
// what is available there. A products export has a Handle and a Title too, but also a description.
const ITS_OWN = /^(Handle|Title|Option ?[123] (Name|Value)|SKU|HS Code|COO|Bin name)$/;
function places(head) { return head.includes("Location") || head.some((h) => /^(Body|Variant|Vendor|Image|Status|Published)/.test(h)) ? [] : head.filter((h) => h && !ITS_OWN.test(h)); }
// The kind of export, from its header row.
function kindOf(head) {
  if (has(head, "Name", "Fulfillment Status", "Lineitem name", "Lineitem quantity")) return "shopify-orders";
  if (has(head, "Type", "Order", "Amount", "Fee", "Net")) return "shopify-payouts";
  if (has(head, "Order ID", "Item Name", "Quantity", "Date Shipped")) return "etsy-orders";
  if (has(head, "Order ID", "Number of Items")) return "etsy-orders-no-items";
  if (has(head, "Handle", "Title", "Location") && (col(head, "Available") || col(head, "On hand"))) return "shopify-inventory";
  if (has(head, "Handle", "Title") && places(head).length) return "shopify-inventory";
  if (has(head, "TITLE", "QUANTITY")) return "etsy-listings";
  return null;
}
const KIND_WORDS = { "shopify-orders": "Shopify orders", "etsy-orders": "Etsy orders", "shopify-inventory": "Shopify stock", "etsy-listings": "Etsy listings", "shopify-payouts": "Shopify payouts" };

const notUsed = (kind) => kind === "etsy-orders-no-items" ? "Etsy's Orders file does not say what was bought. Download Order Items instead" : "not an order, stock or payout export from Shopify or Etsy";

// What a line sold for: the discount comes off. A gift card is money held for a later order, not a sale.
const worth = (i) => i.price * i.qty - (i.off || 0);
const giftCard = (i) => i.out === "digital" && /gift card/i.test(i.name);
// An order's sales: its items after discounts and refunds. Postage, tax, gift cards and unpaid orders are not sales.
const kept = (o) => o.refunded && o.total + o.refunded > 0 ? o.total / (o.total + o.refunded) : 1;
const soldOf = (o) => o.unpaid || o.hold ? 0 : r2(o.items.filter((i) => !giftCard(i)).reduce((n, i) => n + worth(i), 0) * kept(o));
const FAST = /express|overnight|expedited|same[- ]?day|next[- ]?day|\b(?:1|2|one|two)[- ]?day/i;
const address = (...parts) => parts.map((p) => typed(p, 120).replace(/^'/, "")).filter(Boolean).join("\n") || undefined;
// Shopify: one row per item; the first row of an order carries the order's own fields.
function shopifyOrders(rows, file) {
  const by = new Map();
  for (const r of rows) {
    const id = r["Name"]; if (!id) continue;
    let o = by.get(id);
    if (!o) by.set(id, o = { id, channel: "Shopify", file, items: [] });
    if (r["Created at"] && !o.on) {
      o.on = dayOf(r["Created at"]); o.customer = line(r["Shipping Name"] || r["Billing Name"], 80) || null; o.email = line(r["Email"], 120) || null;
      o.city = line(r["Shipping City"], 60) || null; o.total = money(r["Total"]); o.currency = r["Currency"] || "USD"; o.shipping = money(r["Shipping"]);
      o.to = address(r["Shipping Name"], r["Shipping Company"], r["Shipping Address1"] || r["Shipping Street"], r["Shipping Address2"], [r["Shipping City"], r["Shipping Province"], r["Shipping Zip"]].map((x) => String(x || "").replace(/^'/, "")).filter(Boolean).join(" "), r["Shipping Country"]);
      o.method = line(r["Shipping Method"], 80) || undefined; o.fast = FAST.test(o.method || "") || undefined;
      o.sub = r["Subtotal"] ? money(r["Subtotal"]) : null; o.cut = money(r["Discount Amount"]);
      const f = String(r["Fulfillment Status"] || "").toLowerCase();
      // Money given back is taken off the order. All of it back before anything left means there is nothing to send.
      o.refunded = money(r["Refunded Amount"]) || undefined; const paid = String(r["Financial Status"] || "").toLowerCase(), back = paid === "refunded" || paid === "voided";
      o.total = r2(o.total - (o.refunded || 0)); o.note = line(r["Notes"], 300) || undefined;
      // Refunded after a part had left: the rest stays here too.
      const left = f === "fulfilled" || f === "partial";
      o.exportSays = r["Cancelled at"] || (back && !left) ? "cancelled" : f === "fulfilled" || (back && left) ? "shipped" : "to-ship";
      if (o.exportSays === "cancelled" && !r["Cancelled at"]) o.back = true;
      if (/^(pending|partially[_ ]paid|expired)$/.test(paid) && o.exportSays === "to-ship") o.unpaid = true;
      // Shopify holds the money and the shop has not taken it: it can be packed, and it is not a sale yet.
      if (paid === "authorized" && o.exportSays !== "cancelled") o.hold = true;
      o.shippedOn = o.exportSays === "shipped" ? dayOf(r["Fulfilled at"]) || null : null;
    }
    const qty = whole(r["Lineitem quantity"]) || 0;
    if (r["Lineitem name"] && qty > 0) o.items.push({ name: line(r["Lineitem name"], 300), sku: line(r["Lineitem sku"], 60) || null, qty, price: money(r["Lineitem price"]),
      // Nothing to pack: a gift card or a download, or a piece of a part-shipped order that already went.
      out: /^false$/i.test(r["Lineitem requires shipping"] || "") ? "digital" : o.exportSays === "to-ship" && r["Lineitem fulfillment status"] === "fulfilled" ? "sent" : undefined });
  }
  for (const o of by.values()) {
    // The subtotal is what the items came to after every discount. The difference is spread over them by price.
    const all = o.items.reduce((n, i) => n + i.price * i.qty, 0), cut = Math.min(all, Math.max(0, o.sub != null ? all - o.sub : o.cut || 0));
    if (cut > 0.004) for (const i of o.items) i.off = r2(cut * i.price * i.qty / all);
    delete o.sub; delete o.cut;
  }
  for (const o of by.values()) { if (o.items.length && o.items.every((i) => i.out === "digital")) o.noParcel = true; if (o.exportSays === "to-ship" && o.items.length && !toPack(o).length) o.exportSays = "shipped"; }
  return [...by.values()].filter((o) => o.on);
}
// What of an order still has to go in a box.
const toPack = (o) => o.items.filter((i) => !i.out);
const PERSONAL = /^\s*(?:personali[sz]|custom|engrav|your (?:text|name|message)|[^:]*\b(?:message|note)\b[^:]*:)/i;
// "Add Roses: Yes" needs its question; "Size: Small" does not.
const picked = (x) => { const [, ask, v] = /^([^:]*):\s*([^]*)$/.exec(x) || [null, "", x]; return /^(?:yes|no|none|blank)$/i.test(v.trim()) && ask ? ask.trim() + ": " + v.trim() : v.trim(); };
// Etsy's order items: one row per item, the order by its Order ID. Date Shipped stays empty until it ships.
function etsyOrders(rows, file) {
  const by = new Map();
  for (const r of rows) {
    const id = r["Order ID"]; if (!id) continue;
    let o = by.get(id);
    if (!o) by.set(id, o = { id, channel: "Etsy", file, items: [], on: dayOf(r["Sale Date"]), customer: line(r["Ship Name"] || r["Buyer"], 80) || null, email: null,
      city: line(r["Ship City"], 60) || null, total: 0, currency: r["Currency"] || "USD", shippedOn: dayOf(r["Date Shipped"]), shipping: money(r["Order Shipping"]),
      to: address(r["Ship Name"], r["Ship Address1"], r["Ship Address2"], [r["Ship City"], r["Ship State"], r["Ship Zipcode"]].filter(Boolean).join(" "), r["Ship Country"]) });
    // What the buyer picked names the item. What they typed (a name, a date) stays word for word beside it.
    const said = typed(r["Variations"]), picks = said.split(/,\s*(?=[^,:]{1,40}:)/), v = line(picks.filter((x) => !PERSONAL.test(x)).map(picked).filter(Boolean).join(" / "), 100), qty = whole(r["Quantity"]) || 0;
    const price = money(r["Price"]), sum = r["Item Total"] ? money(r["Item Total"]) : price * qty, off = r2(Math.min(price * qty, sum < price * qty - 0.004 ? price * qty - sum : money(r["Discount Amount"])));
    o.total = r2(o.total + price * qty - off);
    if (r["Item Name"] && qty > 0) o.items.push({ name: line(r["Item Name"], 200) + (v ? ", " + v : ""), title: line(r["Item Name"], 200), pick: v || undefined, listing: r["Listing ID"] || undefined, sku: line(r["SKU"], 60) || null, qty, price, off: off || undefined, say: said || undefined });
  }
  for (const o of by.values()) o.exportSays = o.shippedOn ? "shipped" : "to-ship";
  return [...by.values()].filter((o) => o.on);
}
// Shopify Payments' payouts (transactions) export: one row per charge, refund or adjustment, with the order's name
// and the fee Shopify took. Only charges count; an order paid in parts adds up.
// Overlapping exports repeat a charge, so each one is kept once, by its time and amounts.
function shopifyPayouts(rows, seen) {
  const here = {};
  for (const r of rows) {
    const id = line(r["Order"], 40); if (!id || String(r["Type"] || "").trim().toLowerCase() !== "charge") continue;
    const k = [r["Transaction Date"], id, r["Amount"], r["Fee"]].join("|"); here[k] = (here[k] || 0) + 1; seen.set(k + "|" + here[k], { id, fee: money(r["Fee"]) });
  }
}
// Stock: Shopify's inventory export per variant and location (summed), Etsy's listings per listing. What counts is
// what stands on the shelf. Shopify's "On hand" says it ("Available" plus "Committed" is the same number). A file with
// only an available or listed quantity has already taken the waiting orders of its own shop off: `net` names that
// shop, and stockNow() adds them back.
function shopifyStock(head, rows) {
  const hand = col(head, "On hand"), av = col(head, "Available"), com = col(head, "Committed"), at = places(head), by = new Map();
  for (const r of rows) {
    if (!r["Title"]) continue;
    const opts = [1, 2, 3].map((n) => cell(r, `Option${n} Value`, `Option ${n} Value`)).filter((v) => v && v !== "Default Title"), name = line(r["Title"] + (opts.length ? ", " + opts.join(" / ") : ""), 300), sku = line(r["SKU"], 60) || null;
    const h = hand ? whole(r[hand]) : null, a = av ? whole(r[av]) : at.length ? at.map((p) => whole(r[p])).filter((n) => n != null).reduce((n, x) => (n || 0) + x, null) : null, c = com ? whole(r[com]) : null;
    const n = h != null ? h : a != null ? a + (c || 0) : null; if (n == null) continue;
    const key = sku || slug(name), s = by.get(key) || { key, sku, name, count: 0 };
    if (h == null && c == null) s.net = "Shopify";
    s.count += n; by.set(key, s);
  }
  return [...by.values()];
}
function etsyStock(rows) {
  return rows.filter((r) => r["TITLE"] && whole(r["QUANTITY"]) != null).map((r) => { const name = line(r["TITLE"], 200), sku = line(r["SKU"], 60) || null; return { key: sku || slug(name), sku, name, count: whole(r["QUANTITY"]), net: "Etsy" }; });
}
// A seller changes a listing's title ("ON SALE ..."). It is still the same item: every order of it takes the newest title,
// and what the person set on the old name moves along.
function renameListings(orders, stock, hand) {
  const newest = {}, moved = {}, name = (t, i) => t + (i.pick ? ", " + i.pick : "");
  for (const o of [...orders].sort((a, b) => a.on < b.on ? -1 : a.on > b.on ? 1 : 0)) for (const i of o.items) if (i.listing) newest[i.listing] = i.title;
  for (const o of orders) for (const i of o.items) { const t = i.listing && newest[i.listing]; if (!t || t === i.title) continue; moved[slug(i.title)] = [slug(t), t]; moved[slug(i.name)] = [slug(name(t, i)), name(t, i)]; i.name = name(t, i); i.title = t; }
  for (const [was, [now, title]] of Object.entries(moved)) {
    const s = stock.get(was); if (s) { stock.delete(was); if (!stock.has(now)) stock.set(now, { ...s, key: now, name: title }); }
    for (const k of ["lead", "reorderAt", "reorder", "cost", "received"]) if (hand[k][was] != null) { const { [was]: v, ...rest } = hand[k]; hand[k] = { [now]: v, ...rest }; }
    if (hand.returns.some((r) => r.item === was)) hand.returns = hand.returns.map((r) => r.item === was ? { ...r, item: now } : r);
  }
}
// The same item can have a SKU in one shop and none in the other. Where the names match, the one without takes the SKU.
function sameItems(orders, stock) {
  const sku = {}, note = (x) => { if (x.sku && !sku[slug(x.name)]) sku[slug(x.name)] = x.sku; };
  stock.forEach(note); orders.forEach((o) => o.items.forEach(note));
  const give = (x) => x.sku || !sku[slug(x.name)] ? x : { ...x, sku: sku[slug(x.name)] };
  const out = new Map();
  for (const s of stock) { const g = give(s), key = g.sku || g.key, was = out.get(key); if (!was || s.sku) out.set(key, { ...g, key }); }
  // An item goes by its stock name everywhere, so a long Etsy listing title does not read as another item.
  // Etsy's file has one count for all sizes and colours of a listing: they share its number, and each keeps its own name.
  const known = new Map([...out.values()].map((s) => [s.key, s.name])), whole_ = new Map([...out.values()].filter((s) => s.net === "Etsy").map((s) => [slug(s.name), s.key])), call = ({ title, pick, listing, ...x }) => {
    const g = give(x), own = keyOf(g), lot = title && (!known.has(own) || whole_.get(slug(title)) === own) ? whole_.get(slug(title)) : null; if (lot) g.key = lot;
    const n = lot ? null : known.get(own), name = n || g.name, low = name.toLowerCase();
    // Whatever the item's name does not say (a colour the stock file leaves out, words the buyer typed) is kept beside it.
    const extra = g.say ? g.say.split(/,\s*(?=[^,:]{1,40}:)/).some((p) => PERSONAL.test(p) || !low.includes(p.replace(/^[^:]*:/, "").trim().toLowerCase())) : false;
    return { ...g, name, say: extra ? g.say : undefined };
  };
  return { orders: orders.map((o) => ({ ...o, items: o.items.map(call) })), stock: [...out.values()] };
}
const keyOf = (it) => it.key || it.sku || slug(it.name);

export function current() {
  try {
    const ledger = JSON.parse(fs.readFileSync(LATEST, "utf8"));
    const validRows = rows => Array.isArray(rows) && rows.every(row => row && typeof row === "object" && !Array.isArray(row));
    if (!Array.isArray(ledger?.orders) ||
        ["orders", "stock", "emails"].some(key => ledger[key] !== undefined && !validRows(ledger[key]))) {
      throw new Error("Invalid saved record list");
    }
    return ledger;
  } catch (error) {
    if (error.code === "ENOENT") return { schema: 1, orders: [], stock: [], emails: [], hand: {} };
    no(409, "Couldn’t read the saved shop records. Restore a readable copy before saving changes.");
  }
}
function handOf(cur) {
  const h = cur.hand || {};
  return { shipped: h.shipped || {}, packed: h.packed || {}, shipDays: h.shipDays || null, lead: h.lead || {}, postage: h.postage || {}, orders: h.orders || [], reorderAt: h.reorderAt || {}, reorder: h.reorder || {}, tracking: h.tracking || {}, draft: h.draft || {}, done: h.done || {}, asked: h.asked || {}, promos: h.promos || [],
    cost: h.cost || {}, fees: h.fees || {}, suppliers: h.suppliers || [], received: { ...h.received }, returns: h.returns || [] };
}

// True when this copy of an order is from before the one already read. A file's date is when it was copied here, so an
// old export can come last: an order that shipped, was cancelled, refunded or paid never goes back.
function older(o, was) {
  const step = { "to-ship": 0, shipped: 1, cancelled: 2 }, at = step[o.exportSays] - step[was.exportSays], sent = (x) => x.items.filter((i) => i.out === "sent").length;
  return at < 0 || (o.refunded || 0) < (was.refunded || 0) || (at === 0 && (sent(o) < sent(was) || (!!o.unpaid && !was.unpaid) || (!!o.hold && !was.hold)));
}
// What the exports say now, joined with the agent's emails and the person's hand changes. Writes nothing.
export function build(cur = current(), now = new Date()) {
  const files = [], skipped = [], orders = new Map(), stock = new Map(), fees = {}, charges = new Map(), counts = {};
  // An item's count in each stock file of its shop, oldest first: what changed between two files says what the shop knew.
  const shelf = (s, shop, on, from) => { const k = shop + "|" + s.key, past = counts[k] || (counts[k] = []); stock.set(s.key, { ...s, shop, on, from, past: past.slice() }); past.push({ count: s.count, on }); };
  const list = fs.existsSync(exportsDir) ? fs.readdirSync(exportsDir).filter((f) => /\.csv$/i.test(f) && !f.startsWith(".")).sort() : [];
  // Oldest file first, so a newer export of the same order or item wins.
  const keep = (o) => { const k = o.channel + " " + o.id, was = orders.get(k); if (!was || !older(o, was)) orders.set(k, o); };
  const stats = list.map((f) => ({ f, abs: path.join(exportsDir, f), st: fs.statSync(path.join(exportsDir, f)) })).filter((x) => x.st.isFile()).sort((a, b) => a.st.mtimeMs - b.st.mtimeMs);
  for (const { abs, st } of stats) {
    const r = rel(abs);
    if (st.size > MAX_EXPORT) { skipped.push({ path: r, why: "over 20 MB" }); continue; }
    const { head, rows } = csv(fs.readFileSync(abs, "utf8")), kind = kindOf(head);
    if (!KIND_WORDS[kind]) { skipped.push({ path: r, why: notUsed(kind) }); continue; }
    const on = today(st.mtime), dated = (o) => keep({ ...o, fileOn: on });
    files.push({ path: r, kind, what: KIND_WORDS[kind], rows: rows.length, on: today(st.mtime) });
    if (kind === "shopify-orders") shopifyOrders(rows, r).forEach(dated);
    if (kind === "etsy-orders") etsyOrders(rows, r).forEach(dated);
    if (kind === "shopify-inventory") for (const s of shopifyStock(head, rows)) shelf(s, "Shopify", on, r);
    if (kind === "etsy-listings") for (const s of etsyStock(rows)) shelf(s, "Etsy", on, r);
    if (kind === "shopify-payouts") shopifyPayouts(rows, charges);
  }
  for (const c of charges.values()) fees[c.id] = r2((fees[c.id] || 0) + c.fee);
  // The newest order each shop's files hold. After that day the page knows nothing, which is not the same as no sales.
  const upTo = {}; for (const o of orders.values()) if (!upTo[o.channel] || o.on > upTo[o.channel]) upTo[o.channel] = o.on;
  // The example the page showed, saved by the person's first change to it (saveExample). Its orders and stock stand
  // in for exports until the person's own exports arrive; then the example goes, with every change made on it.
  if (cur.example && files.length) cur = {};
  const ex = cur.example ? cur : null;
  if (ex) {
    for (const o of ex.orders || []) orders.set(o.channel + " " + o.id, o);
    for (const s of ex.stock || []) stock.set(s.key, { key: s.key, sku: s.sku, name: s.name, count: s.exported ?? s.onHand, net: s.net, from: s.from });
  }
  const hand = handOf(cur), day = today(now);
  const sd = hand.shipDays || {}, shipDays = { Shopify: sd.Shopify || SHIP_DAYS, Etsy: sd.Etsy || SHIP_DAYS, weekends: !!sd.weekends };
  // An order the person added, because its shop's file does not have it yet, stands in until the file does.
  hand.orders = hand.orders.filter((o) => !orders.has(o.channel + " " + o.id));
  for (const o of hand.orders) orders.set(o.channel + " " + o.id, { ...o, items: o.items.map((i) => ({ price: 0, sku: null, ...i })), exportSays: "to-ship", added: true, email: null, city: null, total: 0, currency: ([...orders.values()][0] || {}).currency || "USD", shipping: 0 });
  renameListings([...orders.values()], stock, hand);
  const same_ = sameItems([...orders.values()], [...stock.values()]);
  const out = same_.orders.map((o) => {
    const h = hand.shipped[o.id];
    // The person's word wins; an export that later says shipped agrees with it anyway.
    const state = o.exportSays === "cancelled" ? "cancelled" : h ? (h.shipped ? "shipped" : "to-ship") : o.exportSays;
    const shippedOn = state === "shipped" ? (o.exportSays === "shipped" ? o.shippedOn : null) || (h && h.on) || null : null;
    const fee = o.channel === "Shopify" && fees[o.id] != null ? fees[o.id] : ex ? o.fee : undefined;
    const within = Math.max(shipDays[o.channel] || SHIP_DAYS, ...o.items.filter((i) => !i.out).map((i) => hand.lead[keyOf(i)] || 0));
    const shipBy = ex && !hand.shipDays && o.shipBy && within === SHIP_DAYS ? o.shipBy : dueDay(o.on, within, shipDays.weekends);
    return { exportSays: o.exportSays, id: o.id, sold: soldOf(o), added: o.added, fileOn: o.fileOn, to: o.to, method: o.method, fast: o.fast, channel: o.channel, on: o.on, customer: o.customer, email: o.email, city: o.city, total: o.total, currency: o.currency, shipping: o.shipping || 0, fee, items: o.items.map((i) => ({ ...i, key: keyOf(i) })), state, shippedOn, shipBy: state === "to-ship" || (ex && o.shipBy) ? shipBy : undefined, packed: state !== "cancelled" ? hand.packed[o.id] : undefined, tracking: state === "shipped" && hand.tracking[o.id] ? hand.tracking[o.id].number : undefined, byHand: h ? { shipped: h.shipped, by: h.by, on: h.on } : undefined, refunded: o.refunded, back: o.back, note: o.note, unpaid: state === "to-ship" ? o.unpaid : undefined, hold: state === "cancelled" ? undefined : o.hold, noParcel: o.noParcel, file: o.file };
  }).sort((a, b) => a.on < b.on ? -1 : a.on > b.on ? 1 : String(a.id).localeCompare(String(b.id)));
  const l = { schema: 1, example: ex ? true : undefined, generatedAt: now.toISOString(), shop: cur.shop ?? null, mailOn: cur.mailOn, files, skipped, upTo: ex || !Object.keys(upTo).length ? undefined : upTo, shipDays, orders: out, stock: [], emails: (cur.emails || []).map((e) => ({ ...e })), hand };
  l.stock = stockNow(l, same_.stock, day);
  tally(l, day);
  return { l };
}
// What left by a shop's own parcels between two of its stock files. The day of a file can fall on either side.
const ownOut = (s, uses, a, b, any) => [0, 1].map((late) => uses.reduce((n, [o, q]) => { const d = s.net ? o.on : o.shippedOn;
  return n + (o.channel === s.shop && (s.net ? o.state !== "cancelled" : o.state === "shipped" && (any || o.exportSays === "shipped")) && d && (late ? d > a && d <= b : d >= a && d < b) ? q : 0); }, 0));
/** Pieces the other shop sold that this shop's newer stock file still counts: its number fell by its own parcels and no more. */
function unseen(s, uses) {
  const all = (s.past || []).concat({ count: s.count, on: s.on }); let n = 0;
  for (let i = 1; i < all.length; i++) {
    const a = all[i - 1], b = all[i], other = uses.reduce((t, [o, q]) => t + (o.channel !== s.shop && o.state === "shipped" && o.shippedOn >= a.on && o.shippedOn < b.on ? q : 0), 0);
    n = ownOut(s, uses, a.on, b.on).some((own) => a.count - b.count === own) || ownOut(s, uses, a.on, b.on, true).some((own) => a.count - b.count === own) ? n + other : 0;
  }
  return n;
}
/** The day from which a parcel marked shipped here is already out of the stock file's number: the number fell by exactly those too. */
function knows(s, uses) {
  const a = (s.past || [])[(s.past || []).length - 1]; if (!a || s.net) return null;
  const marked = uses.reduce((n, [o, q]) => n + (o.channel === s.shop && o.exportSays === "to-ship" && o.state === "shipped" && o.shippedOn >= a.on && o.shippedOn <= s.on ? q : 0), 0);
  return marked && ownOut(s, uses, a.on, s.on).some((own) => a.count - s.count === own + marked) ? a.on : null;
}
// Each item: what is on the shelf (from the newest stock export), how much of it the waiting orders take and what
// stays free, what sold in the last 28 days (from the orders), its reorder level, low and slow. An item that only
// shows up in orders has no stock number.
function stockNow(l, items, day) {
  const sold = {}, uses = {}, from28 = addDays(day, -27);
  for (const o of l.orders) if (o.state !== "cancelled") for (const it of o.items) {
    const k = keyOf(it), s = sold[k] || (sold[k] = { s28: 0, last: null });
    if (o.on >= from28 && o.on <= day) s.s28 += it.qty;
    if (!s.last || o.on > s.last) s.last = o.on;
    if (!it.out) (uses[k] || (uses[k] = [])).push([o, it.qty]);
  }
  return items.map((s) => {
    const k = s.key, so = sold[k] || { s28: 0, last: null }, at = l.hand.reorderAt[k] != null ? l.hand.reorderAt[k] : REORDER_AT;
    let promised = 0, own = 0, gone = unseen(s, uses[k] || []);
    const told = knows(s, uses[k] || []);
    for (const [o, qty] of uses[k] || []) {
      if (o.state === "to-ship") promised += qty;
      const there = o.exportSays === "to-ship", mine = o.channel === s.shop, on = o.shippedOn;
      // Marked shipped here, and the stock file is newer than both that and the order file: the store has counted it.
      const counted = there && mine && s.on && o.state === "shipped" && on && ((on < s.on && o.fileOn && o.fileOn <= on) || (told && on >= told && on <= s.on));
      if (counted) continue;
      if (there && s.net === o.channel && !(s.on && o.on > s.on)) own += qty;
      if (o.state !== "shipped") continue;
      // Gone from the shelf but still in the file's count: a parcel the store does not know of, one that left after the
      // file was made, or one sold in the other shop, which this shop's count never sees.
      if (!s.on ? there : !mine ? on && on >= s.on : there || (on && on > s.on && (!s.net || o.on > s.on))) gone += qty;
    }
    // Stock the person marked received is added to the export's number until the store has counted it: until an export
    // shows more than was there when it came in, less what has gone out since. Then the note goes for good.
    const left = (r) => r.base - (uses[k] || []).reduce((n, [o, q]) => { const d = s.net ? o.on : o.shippedOn; return n + (o.channel === s.shop && o.exportSays === "shipped" && d && d > r.on && s.on && d <= s.on ? q : 0); }, 0);
    const waiting = (l.hand.received[k] || []).filter((r) => s.count <= left(r)), added = waiting.reduce((n, r) => n + r.qty, 0);
    if (waiting.length) l.hand.received[k] = waiting; else delete l.hand.received[k];
    const onHand = Math.max(0, s.count + own - gone + added), free = onHand - promised, h = l.hand.reorder[k];
    const ro = h ? { ...h, supplierName: (l.hand.suppliers.find((x) => x.id === h.supplier) || {}).name || null, late: !!h.sent && !!h.arrives && h.arrives < day } : null;
    return { key: k, sku: s.sku, name: s.name, onHand, promised, free, exported: s.count, net: s.net, shop: s.shop, on: s.on, lead: l.hand.lead[k], received: added || undefined, from: s.from, sold28: so.s28, lastSold: so.last,
      daysLeft: so.s28 ? Math.floor(Math.max(0, free) / (so.s28 / 28)) : null, reorderAt: at,
      low: free <= at, slow: onHand >= SLOW_STOCK && so.s28 === 0, reorder: ro };
  }).sort((a, b) => a.name.localeCompare(b.name));
}
const named = (l, k, it) => (l.stock.find((s) => s.key === k) || it).name;
// The numbers the page shows, counted here and never typed.
function tally(l, day = today()) {
  const toShip = l.orders.filter((o) => o.state === "to-ship");
  // A packed order's items are in its box already: they are off the pick list, and no other order can have them.
  // Sizes that share one stock number are still a line each: the packer has to take the right one.
  const pick = {}, boxed = {}, need = {};
  for (const o of toShip) if (o.packed) for (const it of toPack(o)) boxed[keyOf(it)] = (boxed[keyOf(it)] || 0) + it.qty;
  for (const o of toShip) if (!o.packed && !o.unpaid) for (const it of toPack(o)) { const k = keyOf(it), at = k + "|" + it.name, p = pick[at] || (pick[at] = { key: k, name: it.name, sku: it.sku, qty: 0, orders: [] }); p.qty += it.qty; need[k] = (need[k] || 0) + it.qty; if (!p.orders.includes(o.id)) p.orders.push(o.id); }
  // An item the stock export has fewer of than the pack needs comes first: it has to be made or found today.
  for (const p of Object.values(pick)) { const st = l.stock.find((s) => s.key === p.key); p.short = !!st && st.onHand - (boxed[p.key] || 0) < need[p.key]; }
  l.picklist = Object.values(pick).sort((a, b) => b.short - a.short || b.qty - a.qty || a.name.localeCompare(b.name));
  for (const e of l.emails) { e.done = l.hand.done[e.id] || (e.replied ? { by: "Gmail", on: e.replied } : null); e.asked = l.hand.asked[e.id] || null;
    if (l.hand.draft[e.id]) { e.draft = l.hand.draft[e.id].text; e.draftBy = "hand"; } }
  const oldest = toShip[0] || null;
  l.totals = { toShip: toShip.length, items: l.picklist.reduce((n, p) => n + p.qty, 0), oldest: oldest ? { id: oldest.id, channel: oldest.channel, customer: oldest.customer, on: oldest.on, days: daysBetween(oldest.on, day) } : null,
    longWait: toShip.filter((o) => !o.unpaid && o.shipBy <= day).length, unpaid: toShip.filter((o) => o.unpaid).length, packed: toShip.filter((o) => o.packed).length, soldOut: l.stock.filter((s) => s.free <= 0).length, low: l.stock.filter((s) => s.low).length, slow: l.stock.filter((s) => s.slow).length,
    emailsOpen: l.emails.filter((e) => !e.done).length };
  l.week = week(l, day);
  l.trend = trend(l, day);
  l.lacks = lacks(l, toShip);
  l.profit = profit(l, day);
  l.returnsNow = returnsNow(l, day);
  return l;
}
// The fee a shop takes: the person's own setting, or the estimate.
function feeOf(l, ch) { const h = l.hand.fees[ch]; if (h) return { pct: h.pct, fixed: h.fixed, by: h.by, on: h.on }; const d = FEES[ch] || { pct: 0, fixed: 0, why: "" }; return { pct: d.pct, fixed: d.fixed, estimate: true, why: d.why }; }
/*
 * Profit over the last 30 days, per item and per shop: what the items sold for, less the shop's fee and the
 * person's cost per item. The fee is the payouts export's where an order is in it, otherwise the shop's setting,
 * split across an order's items by their price. Once the person says what postage costs them, the shipping a buyer paid
 * comes in and the postage goes out; until then the two are taken as equal. A return the person refunded takes that sale
 * out, but not what it cost: Shopify keeps its fee, and a damaged item is gone. An exchange costs the second parcel. An item with no cost shows its sales and
 * is left out of the profit.
 */
function profit(l, day = today()) {
  const from = addDays(day, -(PROFIT_DAYS - 1)), refunded = {}, broken = {}, swapped = {}, items = {}, shops = {}, cur = (l.week && l.week.currency) || "USD";
  for (const r of l.hand.returns) if (r.outcome === "refund") { const k = r.order + "|" + r.item; refunded[k] = (refunded[k] || 0) + r.qty; if (r.why === "damaged") broken[k] = true; }
  // A swap: the buyer keeps paying for one item, and a second parcel goes out. A damaged one is lost as well.
  for (const r of l.hand.returns) if (r.outcome === "exchange") { const k = r.order + "|" + r.item, x = swapped[k] || (swapped[k] = { lost: 0, parcels: 0 }); x.parcels++; if (r.why === "damaged") x.lost += r.qty; }
  for (const o of l.orders) {
    if (o.state === "cancelled" || o.on < from || o.on > day || o.currency !== cur || o.unpaid || o.hold) continue;
    const sub = o.items.reduce((n, i) => n + worth(i), 0); if (!(sub > 0)) continue;
    // Money the export says went back comes off the sales, unless the person recorded that refund under Returns.
    const part = o.items.some((i) => refunded[o.id + "|" + keyOf(i)]) ? 1 : kept(o), post = l.hand.postage[o.channel];
    const f = feeOf(l, o.channel), fee = o.fee != null ? o.fee : (sub + (o.shipping || 0)) * f.pct / 100 + f.fixed;
    const sh = shops[o.channel] || (shops[o.channel] = { shop: o.channel, orders: 0, sales: 0, fees: 0, feesFromExport: 0, feesEstimated: 0, left: 0, counted: 0, covered: 0, freePost: 0, noCost: [] });
    sh.orders++; if (o.fee != null) sh.feesFromExport++; else sh.feesEstimated++;
    if (!o.noParcel && !post && !o.shipping) sh.freePost++;
    const boxed = o.items.filter((i) => i.out !== "digital"), boxSum = boxed.reduce((n, i) => n + worth(i), 0);
    const carriage = post && !o.noParcel ? (o.shipping || 0) * part - post.cost : 0;
    for (const it of o.items) {
      if (giftCard(it)) continue;
      const k = keyOf(it), back = Math.min(it.qty, refunded[o.id + "|" + k] || 0), qty = it.qty - back;
      const x = items[k] || (items[k] = { key: k, name: named(l, k, it), sku: it.sku, qty: 0, sales: 0, fees: 0, post: 0, lost: 0, refunded: 0, cost: l.hand.cost[k] ? l.hand.cost[k].cost : null });
      x.refunded += back; refunded[o.id + "|" + k] = (refunded[o.id + "|" + k] || 0) - back;
      const bit = worth(it) / sub, sales = worth(it) * qty / it.qty * part, share = fee * bit * qty / it.qty, moved = it.out === "digital" ? 0 : carriage * (boxSum > 0 ? worth(it) / boxSum : 1 / boxed.length), swap = swapped[o.id + "|" + k]; delete swapped[o.id + "|" + k];
      const lost = (back ? (o.channel === "Shopify" ? fee * bit * back / it.qty : 0) + (x.cost != null && broken[o.id + "|" + k] ? x.cost * back : 0) : 0) + (swap ? (x.cost != null ? x.cost * swap.lost : 0) + (post ? post.cost * swap.parcels : 0) : 0);
      x.qty += qty; x.sales += sales; x.fees += share; x.post += moved; x.lost += lost; sh.sales += sales; sh.fees += share;
      if (x.cost != null) { sh.left += sales - share + moved - lost - x.cost * qty; sh.covered += sales; sh.counted++; } else if (!sh.noCost.includes(k)) sh.noCost.push(k);
    }
  }
  const list = Object.values(items).filter((x) => x.qty > 0 || x.lost > 0).map((x) => {
    const left = x.cost == null ? null : r2(x.sales - x.fees + x.post - x.lost - x.cost * x.qty);
    return { ...x, sales: r2(x.sales), fees: r2(x.fees), post: r2(x.post), lost: r2(x.lost), price: x.qty ? r2(x.sales / x.qty) : 0, left, each: left == null || !x.qty ? null : r2(left / x.qty) };
  }).sort((a, b) => (a.left == null) - (b.left == null) || (b.left == null ? b.sales - a.sales : b.left - a.left) || a.name.localeCompare(b.name));
  const sh = Object.values(shops).map((s) => ({ ...s, sales: r2(s.sales), fees: r2(s.fees), covered: r2(s.covered), left: r2(s.left) })).sort((a, b) => b.left - a.left || a.shop.localeCompare(b.shop));
  // Every item the person sells that has no cost yet: in the stock export or sold in these 30 days.
  const known = new Map(); for (const s of l.stock) known.set(s.key, s.name); for (const x of list) if (!known.has(x.key)) known.set(x.key, x.name);
  const missing = [...known].filter(([k]) => !l.hand.cost[k]).map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name));
  const fees = {}; for (const c of new Set(["Etsy", "Shopify", ...l.orders.map((o) => o.channel)])) fees[c] = feeOf(l, c);
  return { from, to: day, currency: cur, items: list, shops: sh, left: r2(sh.reduce((n, s) => n + s.left, 0)), missing, fees };
}
// Returns in the last 30 days (as Profit counts), and the item that comes back most (only when one came back
// more than once). A rolling window, so the box does not empty out on the first of the month.
function returnsNow(l, day = today()) {
  const from = addDays(day, -(PROFIT_DAYS - 1)), mine = l.hand.returns.filter((r) => r.on >= from && r.on <= day), by = {};
  for (const r of mine) { const x = by[r.item] || (by[r.item] = { key: r.item, name: r.name, qty: 0 }); x.qty += r.qty; }
  const top = Object.values(by).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name))[0] || null;
  const why = {}; for (const r of mine) if (r.why) why[r.why] = (why[r.why] || 0) + r.qty;
  const reasons = Object.keys(why).map((k) => ({ why: k, name: REASONS[k] || k, qty: why[k] })).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name));
  return { from, to: day, reasons, count: mine.length, items: mine.reduce((n, r) => n + r.qty, 0), top: top && top.qty > 1 ? top : null };
}
// The last 7 days (today included): orders and sales per day, by channel, and the best seller.
// Sales count the shop's main currency; orders in another currency are counted apart.
function week(l, day = today()) {
  const from = addDays(day, -6), os = l.orders.filter((o) => o.state !== "cancelled" && o.on >= from && o.on <= day);
  const cur = {}; for (const o of l.orders) cur[o.currency] = (cur[o.currency] || 0) + 1;
  const main = Object.keys(cur).sort((a, b) => cur[b] - cur[a])[0] || "USD";
  const days = []; for (let i = 6; i >= 0; i--) { const d = addDays(day, -i), x = os.filter((o) => o.on === d && o.currency === main); days.push({ day: d, orders: x.length, sales: Math.round(x.reduce((n, o) => n + o.sold, 0) * 100) / 100 }); }
  const byChannel = {}; for (const o of os.filter((o) => o.currency === main)) { const c = byChannel[o.channel] || (byChannel[o.channel] = { orders: 0, sales: 0 }); c.orders++; c.sales = Math.round((c.sales + o.sold) * 100) / 100; }
  const items = {}; for (const o of os) for (const it of o.items) { const k = keyOf(it); items[k] = items[k] || { name: named(l, k, it), qty: 0 }; items[k].qty += it.qty; }
  const top = Object.values(items).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name))[0] || null;
  return { from, to: day, currency: main, days, orders: days.reduce((n, d) => n + d.orders, 0), sales: Math.round(days.reduce((n, d) => n + d.sales, 0) * 100) / 100, byChannel, top, otherCurrency: os.filter((o) => o.currency !== main).length };
}
// Sales a day for four weeks, in the shop's main currency, and the last 7 days beside the 7 before.
function trend(l, day = today()) {
  const main = l.week.currency, by = {}, to = l.upTo ? Object.values(l.upTo).sort().pop() : null; for (const o of l.orders) if (o.state !== "cancelled" && o.currency === main) { const d = by[o.on] || (by[o.on] = { orders: 0, sales: 0 }); d.orders++; d.sales += o.sold; }
  const days = []; for (let i = 27; i >= 0; i--) { const d = addDays(day, -i), x = by[d] || { orders: 0, sales: 0 }; days.push({ day: d, orders: x.orders, sales: r2(x.sales), unknown: to && d > to && !x.orders ? true : undefined }); }
  const weeks = [0, 7, 14, 21].map((n) => r2(days.slice(n, n + 7).reduce((t, d) => t + d.sales, 0)));
  return { currency: main, days, last7: weeks[3], before: weeks[2], upTo: to || undefined, partial: to && to < addDays(day, -1) ? true : undefined, best: weeks[3] > 0 && weeks[2] > 0 && weeks[3] > Math.max(weeks[0], weeks[1], weeks[2]) };
}
// Which waiting orders the shelf cannot fill, given to the packed orders and then oldest first: { order id: { item key: how many are missing } }.
function lacks(l, toShip) {
  const left = {}, out = {}; for (const s of l.stock) left[s.key] = s.onHand;
  for (const o of [...toShip.filter((o) => o.packed), ...toShip.filter((o) => !o.packed && !o.unpaid), ...toShip.filter((o) => !o.packed && o.unpaid)]) {
    const need = {}; for (const it of toPack(o)) need[keyOf(it)] = (need[keyOf(it)] || 0) + it.qty;
    const miss = {}; for (const k of Object.keys(need)) if (left[k] != null && left[k] < need[k]) miss[k] = need[k] - left[k];
    if (Object.keys(miss).length) out[o.id] = miss; else for (const k of Object.keys(need)) if (left[k] != null) left[k] -= need[k];
  }
  return out;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// True when building again would change nothing the page shows (the time it was built aside).
export function unchanged(was, l) { const strip = (x) => { const { generatedAt, ...rest } = x || {}; return rest; }; return same(strip(was), strip(JSON.parse(JSON.stringify(l)))); }
// Writes latest.json, built again from the exports with the hand changes and emails in l, so a change made
// by hand shows in the orders and the stock at once. Returns what was written.
export function commit(given) {
  const { l } = build(given);
  fs.mkdirSync(dataDir, { recursive: true });
  const tmp = LATEST + "." + process.pid + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(l, null, 2) + "\n");
  fs.renameSync(tmp, LATEST);
  return l;
}

// The person's first change on the example the page shows: that example (its dates as the page shows them) becomes
// this shop's data, marked example: true, so the change has something to land on. A data file that exists is never
// overwritten.
export function saveExample(given) {
  if (fs.existsSync(LATEST)) { const was = current(); if (was.example) return was; no(409, "Your own shop's data is here now. Reload the page to see it."); }
  const rows = (v) => Array.isArray(v) && v.every((r) => r && typeof r === "object" && !Array.isArray(r)) ? v : no(400, "That is not the example shop.");
  const orders = rows(given.orders).map((o) => Array.isArray(o.items) ? { ...o, exportSays: o.exportSays || (o.byHand && o.byHand.shipped ? "to-ship" : o.state) } : no(400, "That is not the example shop."));
  const hand = given.hand && typeof given.hand === "object" && !Array.isArray(given.hand) ? given.hand : {};
  return commit({ example: true, shop: line(given.shop, 80) || null, orders, stock: rows(given.stock || []), emails: rows(given.emails || []), hand });
}

/** A file the person added on the page goes into exports/, only when it is one this page can read. No file there is replaced. */
export function addExport(name, buf, at) {
  const ask = String(name || "").split(/[\\/]/).pop().replace(/[\u0000-\u001f<>:"|?*]/g, "").replace(/^\.+/, "").trim();
  if (!/\.csv$/i.test(ask)) no(400, "Only CSV files work here. Export it again as CSV.");
  if (buf.length > MAX_EXPORT) no(400, "That file is over 20 MB. Export a shorter date range.");
  const kind = kindOf(csv(buf.toString("utf8")).head);
  if (!KIND_WORDS[kind]) { const why = notUsed(kind); no(400, why.charAt(0).toUpperCase() + why.slice(1) + "."); }
  fs.mkdirSync(exportsDir, { recursive: true });
  const here = fs.readdirSync(exportsDir), twin = here.find((f) => { if (!/\.csv$/i.test(f)) return false; const p = path.join(exportsDir, f), st = fs.statSync(p); return st.isFile() && st.size === buf.length && fs.readFileSync(p).equals(buf); });
  if (twin) return { name: twin, same: true };
  const base = ask.slice(0, -4).slice(0, 100).trim() || "export", taken = new Set(here.map((f) => f.toLowerCase()));
  let file = base + ".csv"; for (let n = 2; taken.has(file.toLowerCase()); n++) file = `${base} (${n}).csv`;
  const to = path.join(exportsDir, file); fs.writeFileSync(to, buf, { flag: "wx" });
  // The newest file wins, so an old export added today stays old.
  const t = Number(at); if (t > 0 && t < Date.now()) fs.utimesSync(to, new Date(t), new Date(t));
  return { name: file };
}

// ---- What the person does by hand. Each takes the built copy, changes it, and throws Refused when it can't. ----
function order(l, id) { return l.orders.find((o) => o.id === String(id)) || no(404, `There is no order "${id}" in your exports.`); }
function item(l, key) { return l.stock.find((s) => s.key === String(key)) || no(404, `There is no item "${key}" in your stock export.`); }
function email(l, id) { return l.emails.find((e) => e.id === String(id)) || no(404, "That email is gone. Reload and try again."); }
const stamp = (by) => ({ by: line(by, 80) || "You", on: today() });
export function setShipped(l, id, shipped, by, tracking) {
  const o = order(l, id);
  if (o.state === "cancelled") no(409, `Order ${o.id} was cancelled.`);
  // Undo takes the hand mark away, so the order is again what its export says.
  if (!shipped) { delete l.hand.shipped[o.id]; if (o.exportSays !== "shipped") delete l.hand.tracking[o.id]; return o; }
  const t = trackingOf(tracking);
  l.hand.shipped[o.id] = { shipped: true, ...stamp(by) };
  if (t) l.hand.tracking[o.id] = { number: t, ...stamp(by) };
  return o;
}
// Packed: the box is ready and waits for its label or the post. It stays on the list to ship.
export function setPacked(l, id, packed, by) {
  const o = order(l, id);
  if (o.state !== "to-ship") no(409, `Order ${o.id} is not waiting to ship.`);
  if (packed) l.hand.packed[o.id] = stamp(by); else delete l.hand.packed[o.id];
  return o;
}
// Within how many days of being placed each shop's orders go out, and whether weekends count. "" goes back to the usual 3.
export function setShipDays(l, g, by) {
  const h = { ...l.hand.shipDays };
  if (g.weekends != null) h.weekends = !!g.weekends;
  if (g.shop != null) {
    if (!FEES[g.shop]) no(400, "The shop is Etsy or Shopify.");
    const n = Number(g.days);
    if (g.days === "" || g.days == null) delete h[g.shop];
    else if (!Number.isInteger(n) || n < 1 || n > 60) no(400, "Give a whole number of days, from 1 to 60."); else h[g.shop] = n;
  }
  l.hand.shipDays = { ...h, ...stamp(by) };
}
// An item made to order takes longer than the shop's usual days. "" takes that away.
export function setLead(l, key, days) {
  const s = item(l, key), n = Number(days);
  if (days === "" || days == null) { delete l.hand.lead[s.key]; return s; }
  if (!Number.isInteger(n) || n < 1 || n > 180) no(400, "Give a whole number of days, from 1 to 180.");
  l.hand.lead[s.key] = n; return s;
}
// An order the shop's file does not have yet: Etsy holds back its newest ones for about two weeks. No price is asked for,
// so it adds nothing to the sales until the file brings the real one, which takes its place.
export function addOrder(l, g, by) {
  const channel = String(g.channel || ""); if (!FEES[channel]) no(400, "The shop is Etsy or Shopify.");
  let id = line(g.id, 40).replace(/\s/g, ""); if (channel === "Shopify" && /^\d+$/.test(id)) id = "#" + id; if (channel === "Etsy") id = id.replace(/^#/, "");
  if (!/^#?[A-Za-z0-9-]{1,39}$/.test(id)) no(400, "Give the order number, as the shop shows it.");
  if (l.orders.some((o) => o.id === id)) no(409, `Order ${id} is already here.`);
  const on = String(g.on || ""); if (!isDay(on) || on > today() || on < addDays(today(), -365)) no(400, "Give the day it was ordered, not later than today.");
  // "2 Stoneware mug" is two of them when the shop has a Stoneware mug, and a name when it has not ("12 inch plate").
  const known = new Set([...l.stock.map((x) => x.name), ...l.orders.flatMap((o) => o.items.map((i) => i.name))].map((n) => slug(n)));
  const items = String(g.items || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 40).map((x) => { const bare = /^(\d{1,4})\s+(\S.*)$/.exec(x), m = /^(\d{1,4})\s*[x×]\s*(\S.*)$/i.exec(x) || (bare && !known.has(slug(x)) && known.has(slug(bare[2])) ? bare : null); return { qty: m ? +m[1] : 1, name: line(m ? m[2] : x, 300) }; }).filter((i) => i.qty > 0 && i.name);
  if (!items.length) no(400, "Say what was ordered, one item on each line.");
  const o = { ...stamp(by), id, channel, on, customer: line(g.customer, 80) || null, items, note: typed(g.note) || undefined };
  l.hand.orders = l.hand.orders.concat(o).slice(-300); return o;
}
export function removeOrder(l, id) {
  const o = order(l, id); if (!o.added) no(409, `Order ${o.id} comes from your ${o.channel} file.`);
  l.hand.orders = l.hand.orders.filter((x) => x.id !== o.id); for (const k of ["shipped", "packed", "tracking"]) delete l.hand[k][o.id];
  return o;
}
// What the person pays to post one parcel, on average, for each shop. "" goes back to: the same as the buyer paid.
export function setPostage(l, shop, cost, by) {
  if (!FEES[shop]) no(400, "The shop is Etsy or Shopify.");
  if (cost === "" || cost == null) { delete l.hand.postage[shop]; return; }
  const n = Number(cost); if (!isFinite(n) || n < 0 || n > 500) no(400, "Postage is an amount from 0 to 500, like 6.50.");
  l.hand.postage[shop] = { cost: r2(n), ...stamp(by) };
}
// The exports carry no tracking number, so the person types it: letters and digits, spaces and hyphens taken out.
function trackingOf(v) {
  const t = String(v == null ? "" : v).replace(/[\s-]/g, "").toUpperCase(); if (!t) return null;
  if (!/^[A-Z0-9]{6,40}$/.test(t)) no(400, "A tracking number is letters and numbers, at least 6 of them.");
  return t;
}
export function setTracking(l, id, tracking, by) {
  const o = order(l, id), t = trackingOf(tracking);
  if (o.state !== "shipped") no(409, `Order ${o.id} has not shipped yet. Mark it shipped first.`);
  if (t) l.hand.tracking[o.id] = { number: t, ...stamp(by) }; else delete l.hand.tracking[o.id];
  return o;
}
export function setReorderAt(l, key, at) {
  const s = item(l, key);
  if (at === "" || at == null) { delete l.hand.reorderAt[s.key]; return s; }
  const n = Number(at); if (!Number.isInteger(n) || n < 0 || n > 9999) no(400, "A reorder level is a whole number, like 5.");
  l.hand.reorderAt[s.key] = n;
  return s;
}
// A reorder: how many, from which supplier on the person's list, and the day it should arrive (today or later).
export function markReorder(l, key, qty, supplier, arrives, by) {
  const s = item(l, key), n = Number(qty);
  if (!Number.isInteger(n) || n < 1 || n > 99999) no(400, "Say how many to reorder, a whole number like 12.");
  const sp = l.hand.suppliers.find((x) => x.id === String(supplier == null ? "" : supplier)) || no(400, l.hand.suppliers.length ? "Pick a supplier from your list." : "Add a supplier to your list first.");
  if (!isDay(arrives)) no(400, "Give the day it should arrive, like 2026-12-02.");
  if (arrives < today()) no(400, "That arrival day is in the past. Give a day from today on.");
  l.hand.reorder[s.key] = { qty: n, supplier: sp.id, arrives, sent: null, ...stamp(by) };
  return s;
}
function reorderOf(l, key) { const s = item(l, key); return [s, l.hand.reorder[s.key] || no(404, `No reorder of ${s.name} is on the way.`)]; }
export function markSent(l, key, by) { const [s, ro] = reorderOf(l, key); ro.sent = stamp(by); return s; }
// Received: the stock is added to the item through the helper, and the reorder is done.
export function markReceived(l, key, qty, by) {
  const [s, ro] = reorderOf(l, key), n = qty === "" || qty == null ? ro.qty : Number(qty);
  if (!Number.isInteger(n) || n < 1 || n > 99999) no(400, "Say how many came in, a whole number like 24.");
  l.hand.received[s.key] = [{ qty: n, base: s.exported, supplier: ro.supplier, ...stamp(by) }].concat(l.hand.received[s.key] || []).slice(0, 10);
  delete l.hand.reorder[s.key];
  return s;
}
export function clearReorder(l, key) { const s = item(l, key); delete l.hand.reorder[s.key]; return s; }
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function addSupplier(l, name, mail, by) {
  const n = line(name, 80), m = line(mail, 120);
  if (!n) no(400, "Give the supplier's name.");
  if (m && !EMAIL_RE.test(m)) no(400, `"${m}" is not an email address.`);
  if (l.hand.suppliers.some((x) => x.name.toLowerCase() === n.toLowerCase())) no(409, `${n.replace(/\[DEMO\]\s*/gi, "")} is already on your list.`);
  if (l.hand.suppliers.length >= 20) no(400, "Keep the list to 20 suppliers.");
  let id = slug(n), i = 2; while (l.hand.suppliers.some((x) => x.id === id)) id = slug(n) + "-" + i++;
  const sp = { id, name: n, email: m || null, ...stamp(by) }; l.hand.suppliers.push(sp);
  return sp;
}
export function removeSupplier(l, id) {
  const sp = l.hand.suppliers.find((x) => x.id === String(id)) || no(404, "That supplier is not on your list.");
  if (Object.values(l.hand.reorder).some((r) => r.supplier === sp.id)) no(409, `A reorder from ${sp.name.replace(/\[DEMO\]\s*/gi, "")} is still on the way.`);
  l.hand.suppliers = l.hand.suppliers.filter((x) => x !== sp);
  return sp;
}
// What one item costs the person: entered once, kept by hand. "" takes it away.
export function setCost(l, key, cost, by) {
  const k = String(key == null ? "" : key);
  if (!l.stock.some((s) => s.key === k) && !l.orders.some((o) => o.items.some((i) => keyOf(i) === k))) no(404, `There is no item "${k}" in your exports.`);
  if (cost === "" || cost == null) { delete l.hand.cost[k]; return k; }
  const n = typeof cost === "number" ? cost : typeof cost === "string" && cost.trim() ? Number(cost) : NaN;
  if (!isFinite(n)) no(400, "A cost is a number, like 5.10.");
  if (n < 0) no(400, "A cost cannot be below zero.");
  if (n > 99999) no(400, "That cost is too high. Check the number.");
  l.hand.cost[k] = { cost: r2(n), ...stamp(by) };
  return k;
}
// A shop's fee: a percent of items and shipping, plus a fixed amount per order. Both "" goes back to the estimate.
export function setFees(l, shop, pct, fixed, by) {
  const ch = String(shop || ""); if (!FEES[ch]) no(400, "The shop is Etsy or Shopify.");
  if ((pct === "" || pct == null) && (fixed === "" || fixed == null)) { delete l.hand.fees[ch]; return ch; }
  const p = Number(pct), f = fixed === "" || fixed == null ? 0 : Number(fixed);
  if (!isFinite(p) || !isFinite(f)) no(400, "A fee is a number, like 6.5 and 0.25.");
  if (p < 0 || f < 0) no(400, "A fee cannot be below zero.");
  if (p > 30) no(400, "A fee over 30% looks wrong. Check the number.");
  if (f > 10) no(400, "A fixed fee over $10 an order looks wrong. Check the number.");
  l.hand.fees[ch] = { pct: r2(p), fixed: r2(f), ...stamp(by) };
  return ch;
}
// ---- Returns: what came back, why (the customer's own words when it came by email) and what the owner decided. ----
function outcomeOf(v) { if (v === "" || v == null) return null; if (!OUTCOMES[v]) no(400, "The outcome is refund, exchange or store credit, or not decided yet."); return v; }
function whyOf(v) { if (v === "" || v == null) return null; if (!Object.hasOwn(REASONS, v)) no(400, `The kind of reason is one of: ${Object.keys(REASONS).join(", ")}.`); return v; }
export function setWhy(l, id, why) { const r = returnOf(l, id); r.why = whyOf(why); return r; }
export function addReturn(l, g, by, fromAgent) {
  const o = order(l, g.order), want = String(g.item == null ? "" : g.item);
  const it = o.items.find((i) => i.name === want) || o.items.find((i) => keyOf(i) === want || i.sku === want) || (o.items.length === 1 && !want ? o.items[0] : null) || no(400, `Order ${o.id} has no item "${want}".`);
  const k = keyOf(it), qty = g.qty == null || g.qty === "" ? 1 : Number(g.qty);
  const sum = (rows, of) => rows.reduce((n, x) => n + (of(x) ? x.qty : 0), 0), left = sum(o.items, (i) => keyOf(i) === k) - sum(l.hand.returns, (r) => r.order === o.id && r.item === k);
  const on = g.on == null || g.on === "" ? today() : String(g.on);
  if (!isDay(on) || on > today()) no(400, "Give the day it came back (YYYY-MM-DD), not later than today.");
  if (on < o.on) no(400, `That day is before order ${o.id} was placed.`);
  const fits = () => { if (left < 1) no(409, `Every ${it.name} in order ${o.id} is already logged as returned.`); if (!Number.isInteger(qty) || qty < 1 || qty > left) no(400, `Say how many came back, from 1 to ${left}.`); };
  let reason, quote = null, mail = null;
  if (g.email) {
    const e = email(l, g.email); mail = e.id; reason = e.quote; quote = { path: e.path, quote: e.quote };
    if (l.hand.returns.some((r) => r.email === e.id && r.item === k)) no(409, `This return from ${e.name.replace(/\[DEMO\]\s*/gi, "")}'s email is already logged.`);
  } else if (g.path || g.quote) { quote = quoted(g, "return", 60); reason = quote.quote; }
  else { reason = line(g.reason, 300); if (!reason) no(400, "Say why it came back, in a few words."); }
  fits();
  const why = whyOf(g.why);
  const r = { id: "r-" + hash([o.id, k, on, mail || reason, l.hand.returns.length].join("|")), order: o.id, channel: o.channel, customer: o.customer, item: k, name: it.name, qty, reason, why, quote, email: mail,
    outcome: fromAgent ? null : outcomeOf(g.outcome), ...stamp(by), on };
  l.hand.returns = [r].concat(l.hand.returns).sort((a, b) => a.on < b.on ? 1 : a.on > b.on ? -1 : 0).slice(0, 200);
  return r;
}
function returnOf(l, id) { return l.hand.returns.find((r) => r.id === String(id)) || no(404, "That return is gone. Reload and try again."); }
export function setOutcome(l, id, outcome, by) { const r = returnOf(l, id); r.outcome = outcomeOf(outcome); r.decided = r.outcome ? stamp(by) : null; return r; }
export function removeReturn(l, id) { const r = returnOf(l, id); l.hand.returns = l.hand.returns.filter((x) => x !== r); return r; }
// A drafted reply never promises a refund until the owner has recorded one for that order. Offering it as the
// customer's choice ("or a refund if you prefer") is fine.
const PROMISE = /\b(?:i|we)(?:'ll| will| shall| have|'ve| am going to|'m going to| are going to|'re going to)\s+(?:now\s+|happily\s+|gladly\s+|just\s+)?(?:issue|send|give|process|make|get)\w*(?:\s+you)?(?:\s+(?:a|your|the))?(?:\s+full)?\s+refund|\b(?:i|we)(?:'ll| will| shall| have|'ve| just| already)\s+(?:fully\s+)?refund(?:ed)?\b|\byour (?:full )?refund (?:is|has been|will be|was)\b|\brefund (?:is|has been|was) (?:issued|sent|processed|on its way)\b|\b(?:i|we)(?:'ve| have) (?:issued|sent|processed) (?:a|your|the) (?:full )?refund|\b(?:i am|i'm|we are|we're)\s+(?:now\s+)?refunding\b|\byou(?:'ll| will) (?:get|receive|have|see) (?:a|your|the) (?:full )?refund|\byour money back (?:is|will)\b/i;
function promisesRefund(text) { return PROMISE.test(String(text == null ? "" : text).replace(/[‘’]/g, "'")); }
function refundRecorded(l, e) { return l.hand.returns.some((r) => r.outcome === "refund" && (r.email === e.id || (e.order && r.order === e.order))); }
export function setDraft(l, id, text, by) {
  const e = email(l, id), t = String(text == null ? "" : text).replace(/\r\n/g, "\n").trim();
  if (!t) no(400, "The reply is empty. Write a few words, or leave the draft as it was.");
  if (t.length > 3000) no(400, "That reply is too long. Keep it under 3000 characters.");
  if (promisesRefund(t) && !refundRecorded(l, e)) no(400, "This reply promises a refund. Record the refund under Returns first, or offer it as their choice.");
  l.hand.draft[e.id] = { text: t, ...stamp(by) };
  return e;
}
export function setDone(l, id, done, by) { const e = email(l, id); if (done) l.hand.done[e.id] = stamp(by); else delete l.hand.done[e.id]; return e; }
export function markAsked(l, id, by) { const e = email(l, id); if (l.hand.done[e.id] || e.replied) no(409, "This email is already answered."); l.hand.asked[e.id] = stamp(by); return e; }
export function clearAsked(l, id) { const e = email(l, id); delete l.hand.asked[e.id]; return e; }
export function markPromo(l, keys, off, by) {
  const ks = [...new Set(Array.isArray(keys) ? keys.map(String) : [])];
  if (!ks.length) no(400, "Pick at least one item for the promotion.");
  if (ks.length > 12) no(400, "Pick at most 12 items.");
  for (const k of ks) { const s = item(l, k); if (!s.slow) no(409, `${s.name} is selling, so it is not on the slow list.`); }
  let o = null;
  if (off !== "" && off != null) { o = Number(off); if (!Number.isInteger(o) || o < 5 || o > 70) no(400, "The discount is a whole percent from 5 to 70, or none."); }
  const p = { keys: ks, off: o, ...stamp(by) };
  l.hand.promos = [p].concat(l.hand.promos).slice(0, 20);
  return p;
}

// ---- What the agent read: customer emails, quoted word for word from the file they were saved in. ----
const plain = (s) => String(s || "").toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/=\r?\n/g, "").replace(/[*_`>#|]/g, " ").replace(/\s+/g, " ").trim();
function textOf(relPath) {
  const r = path.posix.normalize(String(relPath || "").replace(/\\/g, "/")).replace(/^\/+/, "");
  if (!r || r.startsWith("..") || r.split("/").some((p) => p.startsWith(".")) || r.startsWith(path.basename(appDir) + "/")) return { r, text: null };
  try { const abs = path.join(root, r), st = fs.statSync(abs); if (!st.isFile() || st.size > 2 * 1024 * 1024) return { r, text: null }; const b = fs.readFileSync(abs); return { r, text: b.includes(0) ? null : b.toString("utf8") }; }
  catch { return { r, text: null }; }
}
function quoted(given, label, max = 60) {
  const q = String((given && given.quote) == null ? "" : given.quote).replace(/\s+/g, " ").trim(), { r, text } = textOf(given && given.path);
  if (!r || r.startsWith("..")) no(400, `${label}: "${given && given.path}" is not a file in this cabinet.`);
  if (!q) no(400, `${label}: give the quote, copied from ${r}.`);
  if ((q.match(/\S+/g) || []).length > max) no(400, `${label}: the quote is over ${max} words. Quote the sentences that ask.`);
  if (text == null) no(400, `${label}: ${r} is not a text file in this cabinet (save the email as a file first).`);
  if (!plain(text).includes(plain(q))) no(400, `${label}: these words are not in ${r}: "${q.slice(0, 80)}". Copy the quote exactly.`);
  return { path: r, quote: q };
}
const KINDS = ["where", "return", "question", "complaint", "other"];
export function read(l, given) {
  const done = { emails: 0, kept: 0, replied: 0, returns: 0, skipped: [] };
  // The agent reading for the person ends the example, with every change made on it.
  if (l.example) { for (const k of Object.keys(l)) delete l[k]; Object.assign(l, build({}).l); }
  if (given.mail === true || (Array.isArray(given.emails) && given.emails.length)) l.mailOn = today();
  if (given.shop) l.shop = line(given.shop, 80);
  for (const g of Array.isArray(given.emails) ? given.emails : []) {
    const id = line(g.id, 120), label = `email ${id || "?"}`;
    if (!id) no(400, "Each email needs its id (the Gmail message id or the file name).");
    const name = line(g.name, 80), from = line(g.from, 120), subject = line(g.subject, 140), on = String(g.on || "");
    if (!name) no(400, `${label}: give the customer's name.`);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from)) no(400, `${label}: "${from}" is not an email address.`);
    if (!isDay(on) || on > today()) no(400, `${label}: give on, the day it came (YYYY-MM-DD, not later than today).`);
    const kind = KINDS.includes(g.kind) ? g.kind : "other", q = quoted(g, label, 60);
    const draft = String(g.draft == null ? "" : g.draft).replace(/\r\n/g, "\n").trim().slice(0, 3000);
    if (promisesRefund(draft) && !refundRecorded(l, { id, order: g.order == null || g.order === "" ? null : String(g.order).trim() })) no(400, `${label}: the draft promises a refund. Only the owner decides a refund; offer it as their choice.`);
    const ord = g.order == null || g.order === "" ? null : String(g.order).trim();
    const was = l.emails.find((e) => e.id === id);
    const e = { id, via: g.via === "Etsy" ? "Etsy" : undefined, name, from, subject, on, kind, path: q.path, quote: q.quote, order: ord, draft: draft || (was && was.draft) || "", replied: was && was.replied || null };
    // A reply the person edited, an email they closed or handed to the chat: the hand fields win in tally().
    if (was && l.hand.draft[id] && draft) done.skipped.push(`${id}: the reply you edited by hand was kept`);
    if (was) { Object.assign(was, e); done.kept++; } else { l.emails.push(e); done.emails++; }
  }
  for (const r of Array.isArray(given.replied) ? given.replied : []) {
    const e = l.emails.find((x) => x.id === String(r.id || r)), on = isDay(r.on) && r.on <= today() ? r.on : today();
    if (!e) no(404, `There is no email "${r.id || r}" to mark as answered.`);
    if (!e.replied) { e.replied = on; done.replied++; }
  }
  l.emails.sort((a, b) => a.on < b.on ? 1 : a.on > b.on ? -1 : 0);
  // Returns asked for by email, logged with the customer's words. The agent never sets the outcome; one the person
  // logged already stays as they left it.
  for (const g of Array.isArray(given.returns) ? given.returns : []) {
    const label = `return for order ${g && g.order || "?"}`;
    if (!g || (!g.email && !g.path)) no(400, `${label}: give the email it came in (its id), or the file and the customer's words.`);
    const o = order(l, g.order), it = o.items.find((i) => keyOf(i) === String(g.item) || i.name === String(g.item)) || (o.items.length === 1 ? o.items[0] : null);
    const k = it ? keyOf(it) : null, mail = g.email ? String(g.email) : null;
    if (k && l.hand.returns.some((r) => r.order === o.id && r.item === k && (mail ? r.email === mail : r.quote && r.quote.quote === String(g.quote || "").replace(/\s+/g, " ").trim()))) { done.skipped.push(`${o.id}: this return is already logged, kept as it is`); continue; }
    addReturn(l, { ...g, outcome: null }, "Shop Assistant", true); done.returns++;
  }
  return done;
}

// ---- The command line ----
const n_ = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const cur = (n, c = "USD") => { try { return new Intl.NumberFormat("en-US", { style: "currency", currency: c }).format(n); } catch { return c + " " + n; } };
const items = (o) => o.items.map((i) => `${i.qty} x ${i.name}${i.sku ? " (" + i.sku + ")" : ""}${i.say ? ` [buyer's own words and choices: ${i.say}]` : ""}${i.out === "sent" ? " [already sent]" : i.out === "digital" ? " [nothing to ship]" : ""}`).join("; ");
const orderLine = (o, day) => `${o.channel} ${o.id}  ${o.customer || "?"}${o.city ? ", " + o.city : ""}. Placed ${o.on}` + (o.state === "to-ship" ? `, ship by ${o.shipBy}${o.shipBy < day ? " (LATE)" : ""}${o.packed ? ", packed" : ""}, waiting ${n_(daysBetween(o.on, day), "day", "days")}` : o.state === "shipped" ? `, shipped${o.shippedOn ? " " + o.shippedOn : ""}${o.byHand && o.byHand.shipped ? " (marked by hand)" : ""}${o.tracking ? ", tracking " + o.tracking : ", no tracking number saved"}` : o.back ? ", refunded before it shipped" : ", cancelled") + `. ${items(o)}. ${cur(o.total, o.currency)}${o.refunded ? ` after ${cur(o.refunded, o.currency)} refunded` : ""}.` + (o.unpaid ? " NOT PAID YET." : "") + (o.fast ? ` Shipping: ${o.method}.` : "") + (o.email ? "" : " No email address.") + (o.note ? ` Note on the order: "${o.note}"` : "");
export function cli(argv) {
  const [cmd, ...args] = argv;
  try {
    const { l } = build(), day = today(), t = l.totals;
    if (!cmd) {
      console.log(`Today is ${day}.` + (l.shop ? ` Shop: ${l.shop}.` : ""));
      if (!l.files.length) return console.log("No exports yet. Put a Shopify orders export, an Etsy order items export or a stock export in exports/, then: node shop/shop.mjs sync");
      console.log(`Read: ${l.files.map((f) => `${f.what} (${f.path}, ${f.rows} rows)`).join("; ")}.`);
      if (l.upTo) console.log("Newest order in the files: " + Object.entries(l.upTo).map(([c, d]) => `${c} ${d}`).join(", ") + "." + (l.upTo.Etsy ? " Etsy's file leaves out about the last two weeks." : ""));
      for (const s of l.skipped) console.log(`Skipped ${s.path}: ${s.why}.`);
      console.log(`To ship: ${t.toShip} orders, ${t.items} items.` + (t.oldest ? ` Oldest: ${t.oldest.channel} ${t.oldest.id} for ${t.oldest.customer}, ${n_(t.oldest.days, "day", "days")}.` : ""));
      console.log(`Packed and waiting to go: ${t.packed}. Due today or late: ${t.longWait}.`);
      console.log(`Low stock: ${t.low}, of which nothing is left to sell of ${t.soldOut}. Slow, no sale in 4 weeks: ${t.slow}. Customer emails open: ${t.emailsOpen}.`);
      const w = l.week; return console.log(`Last 7 days: ${w.orders} orders, ${cur(w.sales, w.currency)}.`);
    }
    if (cmd === "sync") { commit(l); return console.log(`Wrote shop/data/latest.json: ${l.orders.length} orders (${t.toShip} to ship), ${l.stock.length} items, ${l.emails.length} emails.`); }
    if (cmd === "ship") { const os = l.orders.filter((o) => o.state === "to-ship"); if (!os.length) return console.log("Nothing to ship."); return os.forEach((o) => console.log(orderLine(o, day))); }
    if (cmd === "shipments") {
      const os = l.orders.filter((o) => o.state === "shipped" && !o.noParcel).sort((a, b) => (b.shippedOn || "").localeCompare(a.shippedOn || "")).slice(0, 60); if (!os.length) return console.log("Nothing has shipped yet.");
      return os.forEach((o) => console.log(orderLine(o, day)));
    }
    if (cmd === "picklist") { if (!l.picklist.length) return console.log("Nothing to pack."); return l.picklist.forEach((p) => console.log(`${p.qty} x ${p.name}${p.sku ? " (" + p.sku + ")" : ""} for ${p.orders.join(", ")}` + (p.short ? `. Only ${l.stock.find((s) => s.key === p.key).onHand} on the shelf.` : ""))); }
    if (cmd === "order") { const id = args.join(" ").trim(), o = l.orders.find((x) => x.id === id || x.id === "#" + id) || no(404, `There is no order "${id}" in your exports.`); return console.log(orderLine(o, day) + (o.state === "to-ship" ? " Not shipped yet." : "")); }
    if (cmd === "stock") {
      if (!l.stock.length) return console.log("No stock export yet. Put a Shopify inventory export or an Etsy listings export in exports/.");
      return l.stock.forEach((s) => { const ro = s.reorder; console.log(`${s.key}  ${s.name}: ${s.onHand} on the shelf${s.received ? ` (${s.received} received by hand)` : ""}, ${s.promised} for waiting orders, ${s.free < 0 ? -s.free + " SHORT" : s.free + " free"}, sold ${s.sold28} in 4 weeks, reorder at ${s.reorderAt}.` + (s.low ? " LOW." : "") + (s.slow ? " SLOW." : "") +
        (ro ? ` Reorder of ${ro.qty} from ${ro.supplierName || ro.supplier}, due ${ro.arrives}, ` + (ro.late ? "LATE." : ro.sent ? `sent ${ro.sent.on}.` : "waits for the person's OK.") : "")); });
    }
    if (cmd === "profit") {
      const p = l.profit; if (!p.items.length) return console.log("No sales in the last 30 days.");
      console.log(`${p.from} to ${p.to}, after fees and costs. `+ (Object.keys(l.hand.postage).length ? "The postage the person set is counted." : "Shipping the buyer paid is taken as spent on the label."));
      p.shops.forEach((s) => console.log(`  ${s.shop}: ${n_(s.orders, "order", "orders")}, ${cur(s.sales, p.currency)} sales, ${cur(s.fees, p.currency)} fees (${s.feesFromExport} from the payouts export, ${s.feesEstimated} estimated), ` + (s.counted ? `${cur(s.left, p.currency)} profit` : "no cost entered yet, so no profit to show") + (s.counted && s.noCost.length ? `, not counting ${n_(s.noCost.length, "item", "items")} with no cost` : "") + "."));
      p.items.forEach((x) => console.log(`  ${x.name}: ${x.qty} sold at ${cur(x.price, p.currency)}, ` + (x.left == null ? "no cost entered, so not counted in the profit." : `${cur(x.each, p.currency)} profit each, ${cur(x.left, p.currency)} in all.`)));
      if (p.missing.length) console.log(`No cost yet: ${p.missing.map((m) => m.name).join(", ")}.`);
      return;
    }
    if (cmd === "returns") {
      const rs = l.hand.returns; if (!rs.length) return console.log("No returns logged.");
      const t2 = l.returnsNow; if (t2.top) console.log(`Most returned: ${t2.top.name} (${t2.top.qty} in 30 days).`);
      if (t2.reasons.length) console.log(`Reasons in 30 days: ${t2.reasons.map((x) => `${x.name} ${x.qty}`).join(", ")}.`);
      return rs.forEach((r) => console.log(`${r.id}  ${r.on}  ${r.channel} ${r.order}, ${r.qty} x ${r.name}: "${r.reason}"${r.why ? " [" + REASONS[r.why] + "]" : ""}. ${r.outcome ? OUTCOMES[r.outcome] : "Not decided yet"}.`));
    }
    if (cmd === "emails") {
      const es = l.emails.filter((e) => !e.done); if (!es.length) return console.log("No customer email waits for a reply.");
      return es.forEach((e) => console.log(`${e.id}  ${e.name} <${e.from}>, ${e.on}, ${e.kind}${e.order ? ", order " + e.order : ""}: "${e.quote}"` + (e.asked ? " A reply waits for the person's OK in the chat." : "") + (e.draft ? `\n  Draft${e.draftBy === "hand" ? " (edited by the person)" : ""}: ${e.draft.replace(/\s*\n+\s*/g, " / ")}` : "")));
    }
    if (cmd === "week") { const w = l.week; console.log(`${w.from} to ${w.to}: ${w.orders} orders, ${cur(w.sales, w.currency)}.`); w.days.forEach((d) => console.log(`  ${d.day}: ${n_(d.orders, "order", "orders")}, ${cur(d.sales, w.currency)}`)); Object.entries(w.byChannel).forEach(([c, x]) => console.log(`  ${c}: ${n_(x.orders, "order", "orders")}, ${cur(x.sales, w.currency)}`)); if (w.top) console.log(`  Best seller: ${w.top.name}, ${w.top.qty} sold.`); return; }
    if (cmd === "read") {
      const f = (args[0] || "").replace(/^@/, ""), given = readJson(path.isAbsolute(f) ? f : path.join(process.cwd(), f));
      if (!given || typeof given !== "object") no(400, "Give a JSON file: node shop/shop.mjs read @emails.json");
      const r = read(l, given); commit(l);
      console.log(`Added ${r.emails} emails, updated ${r.kept}, ${r.replied} marked answered, ${r.returns} returns logged.`);
      return r.skipped.forEach((s) => console.log("  " + s));
    }
    no(400, `Unknown command "${cmd}". Run with no arguments to see what is there.`);
  } catch (e) {
    if (!(e instanceof Refused)) throw e;
    console.error("shop: " + e.message); process.exitCode = 1;
  }
}
