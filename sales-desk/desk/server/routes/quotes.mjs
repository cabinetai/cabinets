// Quotes' routes and commands. Owned by the Quotes section (desk/sections/quotes.js).
//   POST /quote         { deal, lines: [{ item, qty }] }   a draft quote from the price list; the helper adds it up
//   POST /quote-edit    { id, lines: [{ item, qty }] }     new lines for a draft that has not gone to the chat
//   POST /quote-status  { id, status: asked|draft|sent|accepted, on? }   asked: it went to the chat for approval
//   POST /quote-extend  { id, until }                    a sent quote is good until a later day
//   POST /quote-remove  { id }                           delete a draft
//   POST /price         { item, price, unit?, sku? }     add a price to the list, or change it
//   POST /price-remove  { item }
//   POST /billing       {}                               is Money Drawer in this workspace? (answers, writes nothing)
//   POST /quote-billed  { id }                           an accepted quote went to the Sales Assistant to bill in Money Drawer
import fs from "node:fs";
import path from "node:path";
import { C, root, dataDir, addQuote, setQuote, extendQuote, removeQuote, setPrice, removePrice } from "../lib.mjs";

const clone = (v) => JSON.parse(JSON.stringify(v));
const find = (cur, id) => ((cur && cur.quotes) || []).find((q) => q.id === id);

/** New lines for a draft. The lines are checked and priced exactly as a new quote's are, so a typed price never counts. */
export function editQuote(cur, id, lines, at) {
  const q = find(cur, id); if (!q) return { error: "That quote is not in Sales any more.", code: 404 };
  if (q.status !== "draft") return { error: "Only a draft can change. A quote that went out stays as it was sent.", code: 409 };
  if (q.asked) return { error: `${q.number} waits for your OK in the chat. Take it back first.`, code: 409 };
  const made = addQuote(clone(cur), q.deal, lines, at); if (made.error) return made;
  q.lines = made.next.quotes[made.next.quotes.length - 1].lines;
  return { next: cur, message: `Quote ${q.number} changed` };
}

// Money Drawer (the billing template) bills by the job. It counts when it is in the same workspace as Sales: Sales'
// own cabinet, or the workspace it sits in (a folder above whose .cabinet is not the home). One elsewhere on the
// computer is another business's books, so it is never used.
const kindOf = (dir) => { try { return (fs.readFileSync(path.join(dir, ".cabinet"), "utf8").match(/^kind:\s*(\S+)/m) || [])[1] || ""; } catch { return ""; } };
function workspace() {
  let dir = root;
  for (;;) { const up = path.dirname(dir), k = kindOf(up); if (up === dir || !k || k === "home") return dir; dir = up; }
}
/** Money Drawer's helper (money.mjs beside server/invoice-lib.mjs), or null. */
export function moneyDrawer(ws = workspace()) {
  const look = (dir, depth) => {
    if (fs.existsSync(path.join(dir, "money.mjs")) && fs.existsSync(path.join(dir, "server", "invoice-lib.mjs"))) return path.join(dir, "money.mjs");
    if (!depth) return null;
    let names = []; try { names = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".") && e.name !== "node_modules").map((e) => e.name).sort(); } catch { }
    for (const n of names) { const f = look(path.join(dir, n), depth - 1); if (f) return f; }
    return null;
  };
  return look(ws, 3);
}
/** What Money Drawer's invoice-draft takes, from an accepted quote: one line per quote line, the helper's own totals. */
export function job(cur, q) {
  const x = C.deal(cur, q.deal) || {}, c = C.customer(cur, x.customer) || {}, who = C.contactOf(cur, x) || {}, cy = cur.currency;
  const lines = q.lines.map((n) => ({ description: `${n.item}, ${n.qty} x ${C.money(n.price, cy)}${n.unit ? " " + n.unit : ""}`.slice(0, 110), amount: n.total }));
  lines[0].description = `${q.number}: ${lines[0].description}`.slice(0, 110);
  const o = { client: C.plain(c.company) || C.plain(x.contact), lines };
  if (who.name) o.contact = C.plain(who.name);
  if (who.email) o.email = who.email;
  return o;
}
function billable(cur, id) {
  const q = find(cur, id); if (!q) return { error: "That quote is not in Sales any more.", code: 404 };
  if (q.status !== "accepted") return { error: "Only an accepted quote can be billed.", code: 409 };
  if (q.lines.length > 12) return { error: "Money Drawer takes up to 12 lines on an invoice. This quote has " + q.lines.length + ".", code: 409 };
  return { q };
}

export const routes = {
  "/quote": ({ b, cur, at }) => addQuote(cur, b.deal, Array.isArray(b.lines) ? b.lines : [], at),
  "/quote-edit": ({ b, cur, at }) => (cur ? editQuote(cur, b.id, Array.isArray(b.lines) ? b.lines : [], at) : { error: "There is nothing in Sales yet.", code: 409 }),
  "/quote-status": ({ b, cur, at }) => setQuote(cur, b.id, b.status, b.on, at),
  "/quote-extend": ({ b, cur, at }) => extendQuote(cur, b.id, b.until, at),
  "/quote-remove": ({ b, cur }) => removeQuote(cur, b.id),
  "/price": ({ b, cur }) => (cur ? setPrice(cur, b.item, b.price, b.unit, b.sku) : { error: "There is nothing in Sales yet.", code: 409 }),
  "/price-remove": ({ b, cur }) => removePrice(cur, b.item),
  "/billing": () => ({ reply: { moneyDrawer: !!moneyDrawer() } }),
  "/quote-billed": ({ b, cur, at }) => {
    if (!cur) return { error: "There is nothing in Sales yet.", code: 409 };
    const r = billable(cur, b.id); if (r.error) return r;
    if (r.q.billed) return { error: `${r.q.number} already went to Money Drawer.`, code: 409 };
    if (!moneyDrawer()) return { error: "Money Drawer is not in this workspace, so this quote can't be billed from here.", code: 409 };
    r.q.billed = { at };
    return { next: cur, message: `Quote ${r.q.number} sent to be billed in Money Drawer` };
  },
};

export const commands = {
  prices: { help: "prices   the price list", run: (a, { cur, print }) => print(((cur && cur.prices) || []).map((p) => `${p.item} | ${C.money(p.price, cur.currency)}${p.unit ? " " + p.unit : ""}`).join("\n") || "No prices yet. Add one only when the person tells you a price.") },
  price: {
    help: 'price "<item>" <price> "<unit>"   add or change a price; price remove "<item>" drops one',
    run: (a, { cur, save }) => save(a[0] === "remove" ? removePrice(cur, a[1]) : setPrice(cur, a[0], a[1], a[2])),
  },
  quote: {
    help: 'quote <deal-id> "<item>=<qty>" ...   a draft quote from the price list; the helper adds it up and prints the words',
    run: (a, { cur, at, save, print }) => {
      const lines = a.slice(1).map((s) => { const i = s.lastIndexOf("="); return { item: i < 0 ? s : s.slice(0, i), qty: i < 0 ? 1 : s.slice(i + 1) }; });
      const d = save(addQuote(cur, a[0], lines, at));
      const q = d.quotes[d.quotes.length - 1]; print(`Total ${C.money(q.total, d.currency)}.\n\n${q.text}`);
    },
  },
  "quote-sent": { help: "quote-sent <id> [YYYY-MM-DD]   record that a quote went out (after an approved send)", run: (a, { cur, at, save }) => save(setQuote(cur, a[0], "sent", a[1], at)) },
  "quote-accepted": { help: "quote-accepted <id> [YYYY-MM-DD]   record that the customer accepted it", run: (a, { cur, at, save }) => save(setQuote(cur, a[0], "accepted", a[1], at)) },
  bill: {
    help: "bill <quote-id>   an accepted quote as a Money Drawer invoice: writes its lines to a file and prints the command that drafts it",
    run: (a, { cur, at, fail, print, save }) => {
      const r = billable(cur, a[0]); if (r.error) fail(r.error);
      const helper = moneyDrawer(); if (!helper) fail("Money Drawer is not in this workspace, so this quote can't be billed from here. Say so to the person in one sentence.");
      const dir = path.join(dataDir, ".work"), file = path.join(dir, `bill-${r.q.id}.json`);
      fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(job(cur, r.q), null, 2) + "\n");
      if (!r.q.billed) { r.q.billed = { at }; save({ next: cur, message: `Quote ${r.q.number} marked as sent to Money Drawer.` }); }
      const real = (f) => { try { return fs.realpathSync(f); } catch { return f; } }, rel = (f) => path.relative(real(process.cwd()), real(f)) || f;
      print(`Now run: node ${rel(helper)} invoice-draft @${rel(file)}\nMoney Drawer gives the number, the dates and the total. It drafts the invoice and sends nothing.`);
    },
  },
};
