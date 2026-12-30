// Money Drawer's helper (billing/billing/server): the rules that keep an owner's sums right, run on a copy.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fork, spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../billing/billing");
const dirs = [], now = "2026-12-30";
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
function desk() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "money-")), dir = path.join(root, "billing"); dirs.push(root);
  fs.cpSync(SRC, dir, { recursive: true }); fs.mkdirSync(path.join(root, "incoming"));
  const env = { ...process.env, CABINET_APP_DIR: dir };
  const run = (...a) => { const r = spawnSync(process.execPath, [path.join(dir, "money.mjs"), ...a], { env, cwd: root, encoding: "utf8" }); return { ok: r.status === 0, text: r.stdout + r.stderr }; };
  return { root, dir, env, run, put: (n, t) => { fs.writeFileSync(path.join(root, "incoming", n), t); return "incoming/" + n; }, list: () => JSON.parse(fs.readFileSync(path.join(dir, "data/latest.json"), "utf8")) };
}
const D = desk(), M = await import(path.join(D.dir, "server/money-lib.mjs")), { act } = await import(path.join(D.dir, "server/actions.mjs")), S = await import(path.join(D.dir, "server/spend-lib.mjs"));
const inv = (id, o) => ({ id, number: id.toUpperCase(), client: "Becker Homes", contact: "Tom Becker", amount: 1000, currency: "USD", issued: "2026-11-01", due: "2026-12-01", ...o });
const ledger = (o) => { const r = M.build({ business: { name: "Volt", currency: "USD" }, invoices: [], bills: [], receipts: [], ...o }, now); assert.deepEqual(r.problems, []); return r.l; };
const press = (l, route, b) => { const r = act(l, route, b, "you", now); assert.equal(r.error, undefined); return r.l; };
const one = (l, id) => l.invoices.find((x) => x.id === id);

test("a part payment lowers what is owed, and the reminder asks only for the rest", () => {
  let l = press(ledger({ invoices: [inv("a", { amount: 12400 })] }), "part", { id: "a", amount: "5,000", on: "2026-12-20" });
  assert.equal(one(l, "a").owed, 7400); assert.equal(l.profit.thisMonth.in, 5000); assert.match(one(l, "a").reminder.text, /\$7,400 of \$12,400 still to pay/);
  l = press(l, "paid", { id: "a", on: now }); assert.equal(l.profit.thisMonth.in, 12400);
  l = press(l, "undo", { id: "a" }); assert.equal(one(l, "a").owed, 7400);
});
test("one invoice abroad never changes the business's currency or its sums", () => {
  const l = ledger({ invoices: [inv("a"), inv("e", { currency: "EUR", amount: 21000 })] });
  assert.equal(l.profit.currency, "USD"); assert.equal(l.totals[0].currency, "USD"); assert.equal(l.elsewhere[0].owed, 21000);
});
test("sales tax, a refund and a payment with no day stay out of the profit", () => {
  const l = ledger({ invoices: [inv("a", { amount: 1082.5, tax: 82.5, paid: { on: "2026-12-05", by: "hand" }, refunds: [{ on: now, amount: 100, by: "hand" }] }), inv("b", { paid: { by: "agent" } })] });
  assert.equal(l.years[0].in, 982.5); assert.equal(l.years[0].left, Math.round((982.5 - l.years[0].tax) * 100) / 100); assert.equal(l.undated.sums[0].amount, 1000);
});
test("undo after a mis-press brings a dispute back", () => {
  const l = ledger({ invoices: [inv("a", { dispute: { why: "No light", by: "agent", on: "2026-12-10" } })] });
  assert.equal(one(press(press(l, "paid", { id: "a", on: now }), "undo", { id: "a" }), "a").state, "disputed");
});
test("several late invoices of one customer make one reminder", () => {
  const l = ledger({ invoices: [inv("a", { due: "2026-11-10" }), inv("b")] });
  assert.equal(one(l, "a").reminder.total, 2000); assert.equal(one(l, "b").with, "a"); assert.equal(one(press(l, "sent", { id: "a" }), "b").reminders.length, 1);
});
test("money back from a supplier lowers the costs, and a smaller number inside a bigger one proves nothing", () => {
  const file = D.put("r.txt", "Total 150.00\nReturn -108.25"), l = ledger({});
  const add = (x) => S.upsertSpend(l, "receipts", [{ vendor: "Home Depot", date: "2026-12-10", path: file, currency: "USD", ...x }], D.root, now).problems.length;
  assert.equal(add({ amount: 50, quote: "Total 150.00" }), 1); assert.equal(add({ amount: 150, quote: "Total 150.00" }), 0); assert.equal(add({ amount: "-108.25", quote: "Return -108.25" }), 0);
  assert.equal(M.build(l, now).l.profit.thisMonth.out, 41.75);
});
test("an export adds only invoices, takes parts from the balance and asks about unclear dates", () => {
  const d = desk(); d.run("business", "--currency", "USD");
  const r = d.run("import", d.put("e.csv", "Type,Num,Customer,Due Date,Total,Balance,Status\nInvoice,AC/1,A,12/20/2026,1000,600,Partially paid\nInvoice,AC-1,B,12/20/2026,50,50,\nEstimate,3,C,12/20/2026,9800,9800,\n"));
  assert.ok(r.ok, r.text); assert.match(r.text, /left out: row 4/); assert.deepEqual(d.list().invoices.map((x) => x.owed).sort((a, b) => a - b), [50, 600]);
  const g = desk(); g.run("business", "--currency", "GBP");
  assert.match(g.run("import", g.put("e.csv", "Invoice,Customer,Due Date,Total\n9,A,04/12/2026,5\n")).text, /day first or month first/);
});
test("eight writes at the same moment are all kept", async () => {
  const d = desk();
  await Promise.all(Array.from({ length: 8 }, (_, i) => new Promise((done) => spawn(process.execPath, [path.join(d.dir, "money.mjs"), "add", "@" + d.put(`j${i}.json`, JSON.stringify([{ number: "P-" + i, client: "P" + i, amount: i + 1, currency: "USD", due: "2026-12-20" }]))], { env: d.env, cwd: d.root, stdio: "ignore" }).on("exit", done))));
  assert.equal(d.list().invoices.length, 8);
});
test("only the owner and editors change anything, and no name means no", async () => {
  const d = desk(), kid = fork(path.join(d.dir, "server/main.mjs"), { env: { ...d.env, CABINET_APP_TOKEN: "t" } }), port = await new Promise((r) => kid.on("message", (m) => m.type === "ready" && r(m.port)));
  const go = async (user) => (await fetch(`http://127.0.0.1:${port}/start`, { method: "POST", headers: { "x-cabinet-app-token": "t", ...(user ? { "x-cabinet-user": encodeURIComponent(JSON.stringify(user)) } : {}) } })).status;
  try { assert.equal(await go(), 403); assert.equal(await go({ name: "V", role: "viewer" }), 403); assert.equal(await go({ name: "E", role: "editor" }), 200); } finally { kid.kill(); }
});
test("a deposit comes off after the sales tax and is income once", () => {
  const job = { client: "New Co", lines: [{ description: "Panel", amount: 2000 }], tax: "8.25%", deposit: 500 };
  const pay = (l) => { const id = l.drafts[0].id; assert.equal(l.drafts[0].owed, 1665); const y = press(press(l, "invoice-sent", { id }), "paid", { id, on: now }).years[0]; assert.deepEqual([y.in, y.tax, y.left], [2165, 165, 2000]); };
  pay(press(ledger({}), "draft-invoice", { ...job, depositOn: "2026-12-03" }));
  pay(press(ledger({ invoices: [inv("d", { client: "New Co", amount: 500, paid: { on: "2026-12-03", by: "hand" } })] }), "draft-invoice", { ...job, depositBilled: true }));
  assert.match(act(ledger({}), "draft-invoice", { client: "X", lines: [{ description: "Panel", amount: 2000 }, { description: "Less deposit", amount: -500 }] }, "you", now).error, /Deposit they paid/);
});
test("the same number for another customer never writes over the first", () => {
  const d = desk(); d.run("business", "--currency", "USD");
  d.run("import", d.put("a.csv", "Invoice,Customer,Due Date,Total\n2041,Becker Homes,12/01/2026,12400\n"));
  const file = d.put("b.csv", "Invoice,Customer,Due Date,Total\n2041,Zeta Plumbing,12/20/2026,77\n");
  assert.match(d.run("import", file, "--check").text, /on the list for Becker Homes too/);
  d.run("import", file); d.run("import", file);
  assert.deepEqual(d.list().invoices.map((x) => x.amount).sort((a, b) => a - b), [77, 12400]); assert.equal(d.list().invoices.filter((x) => x.twin).length, 1);
});
test("a credit or refund typed wrong can be removed, and what came in stays", () => {
  let l = press(press(ledger({ invoices: [inv("a")] }), "credit", { id: "a", amount: 200 }), "paid", { id: "a", on: "2026-12-20" });
  l = press(l, "line-off", { id: "a", kind: "credits", i: 0 }); assert.equal(one(l, "a").owed, 200); assert.equal(l.years[0].in, 800);
  l = press(press(ledger({ invoices: [inv("a")] }), "paid", { id: "a", on: "2026-12-20" }), "refund", { id: "a", amount: 100 });
  assert.equal(press(l, "back", { id: "a" }).years.length, 0); assert.equal(press(l, "line-off", { id: "a", kind: "refunds", i: 0 }).years[0].in, 1000);
});
test("an amount is read as written, or refused, never guessed", () => {
  for (const [s, v] of [["1,280.50", 1280.5], ["1.280,50", 1280.5], ["12,50", 12.5], ["1.900", 1900], ["(108.25)", -108.25], ["€ 1 234,56", 1234.56], [".5", 0.5]]) assert.equal(S.amountIn(s), v, s);
  for (const s of ["1e6", "0x10", "", "1,2,3", "12,3456", "--5"]) assert.ok(Number.isNaN(S.amountIn(s)), s);
});
test("a saved row that cannot be read is named, and the rest still counts", () => {
  const d = desk(); fs.mkdirSync(path.join(d.dir, "data"), { recursive: true });
  fs.writeFileSync(path.join(d.dir, "data/latest.json"), JSON.stringify({ business: { currency: "USD" }, invoices: [inv("a"), null, { ...inv("b"), client: "Broken Co", amount: "many" }] }));
  assert.match(d.run("show").text, /left out: .*Broken Co/); assert.ok(d.run("paid", "a", "2026-12-20").ok); assert.equal(d.list().broken.length, 2);
});
test("Undo takes back only its own change, and only while nothing changed since", () => {
  let l = press(ledger({ invoices: [inv("a")] }), "part", { id: "a", amount: 100, on: now, n: "one" });
  assert.equal(one(press(l, "undo", { id: "a", n: "one" }), "a").owed, 1000);
  l = press(l, "part", { id: "a", amount: 250, on: now, n: "two" }); assert.equal(act(l, "undo", { id: "a", n: "one" }, "you", now).code, 409);
});
test("a bill and its receipt, counted once, are one paid cost", () => {
  const x = { vendor: "Depot", amount: 900, currency: "USD", category: "materials", source: "hand" };
  const l = ledger({ bills: [{ ...x, id: "b", due: "2026-12-20" }], receipts: [{ ...x, id: "r", date: "2026-12-29" }] }), r = press(l, "twin", { id: "r", other: "b", same: true });
  assert.equal(r.profit.thisMonth.out, 900); assert.equal(r.billsSum.open, 0);
});

test("the server refuses everything when Cabinet gave it no token", async () => {
  const d = desk(), env = { ...d.env }; delete env.CABINET_APP_TOKEN;
  const kid = fork(path.join(d.dir, "server/main.mjs"), { env }), port = await new Promise((r) => kid.on("message", (m) => m.type === "ready" && r(m.port)));
  const code = async (headers) => (await fetch(`http://127.0.0.1:${port}/ping`, { headers })).status;
  try { assert.equal(await code({}), 403); assert.equal(await code({ "x-cabinet-app-token": "" }), 403); } finally { kid.kill(); }
});
