// The Business Intelligence template's helper (business-intelligence/numbers/numbers.mjs) and page server, each run the way
// Cabinet runs them, on a copy.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fork, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../business-intelligence/numbers");
const dirs = [], kids = [];
after(() => { kids.forEach((k) => k.kill()); dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })); });

const STRIPE = [
  "id,Created date (UTC),Amount,Amount Refunded,Currency,Status,Description,Customer Email,Refunded date (UTC),utm_source (metadata),product_type (metadata)",
  "ch_1,2026-03-02 10:15:00,100.00,0.00,usd,Paid,Order #A-1,a@example.com,,google,Mugs",
  "ch_2,2026-03-09 09:00:00,40.00,40.00,usd,Refunded,Order #A-2,a@example.com,2026-03-10,meta,Mugs",
  'ch_3,2026-03-10 18:30:00,"1,060.50",0.00,usd,Paid,Order #A-3,b@example.com,,,Lamps',
  "ch_4,2026-03-11 11:00:00,500.00,0.00,usd,Failed,Order #A-4,c@example.com,,,Lamps",
  "ch_3,2026-03-10 18:30:00,1060.50,0.00,usd,Paid,Order #A-3,b@example.com,,,Lamps",
].join("\n");
const BOOKS = "Date,Transaction Type,Num,Name,Account,Amount\n03/02/2026,Sales Receipt,1,Stripe,Online sales,100.00\n03/09/2026,Sales Receipt,2,Stripe,Online sales,0.00\n03/10/2026,Sales Receipt,3,Stripe,Online sales,1060.50\n";
const FAIR = "Day;Thing;Money in\n2026-03-10;Fair;120,50\n2026-03-11;Fair;80,00\n", FAIR_MAP = { kind: "store", date: "Day", amount: "Money in", name: "Thing", each: "sale" };
const DECISION = { id: "meta", q: "Restart the Meta campaign?", text: "The rows stop on the ninth.", metric: "revenue", split: "channel", seg: "meta", rows: [{ file: "stripe.csv", n: 3 }] };

function shop(files = { "stripe.csv": STRIPE, "books.csv": BOOKS }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "numbers-")), dir = path.join(root, "numbers"); dirs.push(root);
  fs.cpSync(SRC, dir, { recursive: true, filter: (f) => path.basename(f) !== "data" });
  fs.mkdirSync(path.join(root, "exports")); for (const [n, t] of Object.entries(files)) fs.writeFileSync(path.join(root, "exports", n), t);
  const env = { ...process.env, CABINET_APP_DIR: dir }, file = path.join(dir, "data/latest.json");
  const run = (cmd, json) => { const arg = []; if (json) { const f = path.join(root, "in.json"); fs.writeFileSync(f, JSON.stringify(json)); arg.push("@" + f); } const r = spawnSync(process.execPath, [path.join(dir, "numbers.mjs"), ...cmd, ...arg], { env, encoding: "utf8" }); return JSON.parse(r.stdout || JSON.stringify({ ok: false, error: r.stderr })); };
  const d = { root, dir, env, file, run, read: () => JSON.parse(fs.readFileSync(file, "utf8")), export: (n) => path.join(root, "exports", n) };
  if (Object.keys(files).length) saved(run(["build"]));
  return d;
}
/** A small Excel workbook: { "Sheet name": [[cells], ...] }, zipped without compression. */
function workbook(tabs, change = (x) => x) {
  const x = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;"), names = Object.keys(tabs), files = {
    "xl/workbook.xml": `<workbook><sheets>${names.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="r${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships>${names.map((n, i) => `<Relationship Id="r${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>` };
  names.forEach((n, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = change(`<worksheet><sheetData>${tabs[n].map((r, j) => `<row r="${j + 1}">${r.map((c) => `<c t="inlineStr"><is><t>${x(c)}</t></is></c>`).join("")}</row>`).join("")}</sheetData></worksheet>`); });
  const local = [], central = []; let at = 0;
  for (const [n, t] of Object.entries(files)) {
    const name = Buffer.from(n), body = Buffer.from(t), l = Buffer.alloc(30), c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt32LE(body.length, 18); l.writeUInt32LE(body.length, 22); l.writeUInt16LE(name.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(body.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(at, 42);
    local.push(l, name, body); central.push(c, name); at += 30 + name.length + body.length;
  }
  const dir = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...local, dir, end]);
}
const saved = (r) => { assert.ok(r.ok, JSON.stringify(r)); return r; };
const refused = (r, why) => { assert.equal(r.ok, false); assert.match(JSON.stringify(r), why); };
async function server(d, role = "owner") {
  const kid = fork(path.join(d.dir, "server/main.mjs"), { env: { ...d.env, CABINET_APP_TOKEN: "t", CABINET_APP_PATH: "numbers" } }); kids.push(kid);
  const port = await new Promise((ready) => kid.on("message", (m) => m.type === "ready" && ready(m.port)));
  return async (route, body, raw) => { const r = await fetch(`http://127.0.0.1:${port}/${route}`, { method: body === undefined ? "GET" : "POST", headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Yael", role })) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
}

test("counts each payment once, leaves failed ones out and dates a refund on its own day", () => {
  const s = saved(shop().run(["show"])), n = s.numbers;
  assert.deepEqual([n.revenue.week.cur, n.revenue.week.prev], [1100.5, null]); // Mar 4 to 10; the file starts inside the week before, so there is nothing fair to compare with
  assert.equal(n.refunds.week.cur, 40);
  assert.equal(s.asOf, "2026-03-10");
});

test("names the day the books and the payments differ", () => {
  const off = shop().run(["show"]).books.days;
  assert.deepEqual(off.map((x) => [x.day, x.payments, x.books]), [["2026-03-09", 40, 0]]);
});

test("the page reads the orders from parts that carry the same stamp", () => {
  const d = shop(), l = d.read(), p = JSON.parse(fs.readFileSync(path.join(d.dir, "data/orders-1.json"), "utf8"));
  assert.ok(l.stamp); assert.equal(p.stamp, l.stamp); assert.equal(l.parts, 1);
});

test("a note and a decision rest on real lines, in words without amounts", () => {
  const d = shop();
  refused(d.run(["save"], { decisions: [{ ...DECISION, rows: [{ file: "stripe.csv", n: 99 }] }] }), /99/);
  refused(d.run(["save"], { decisions: [{ ...DECISION, q: "Restart the Meta campaign." }] }), /question/);
  refused(d.run(["save"], { decisions: [{ ...DECISION, text: "Sales fell $40." }] }), /amount/i);
  refused(d.run(["save"], { decisions: ["a", "b", "c", "d"].map((x) => ({ ...DECISION, id: "meta-" + x })) }), /three/);
  saved(d.run(["save"], { decisions: [DECISION] }));
  assert.equal(d.read().decisions[0].st, "open");
});

test("what the owner did is never undone by the assistant", async () => {
  const d = shop(); saved(d.run(["save"], { decisions: [DECISION] })); const post = await server(d);
  await post("decide", { id: "meta", st: "no" }); await post("goal", { metric: "revenue", target: 900 }); await post("check", { day: "2026-03-09", reason: "Refunds already taken off" });
  saved(d.run(["save"], { decisions: [{ ...DECISION, q: "Really restart it?" }], goals: [{ metric: "revenue", target: 5 }] })); saved(d.run(["build"]));
  const l = d.read(); assert.equal(l.decisions[0].st, "no"); assert.equal(l.decisions[0].q, DECISION.q); assert.equal(l.goals[0].target, 900); assert.equal(l.checks["2026-03-09"].by, "Yael");
});

test("a file in an unknown layout is counted once the owner says what it is", async () => {
  const d = shop(), post = await server(d), q = (r, m) => `${r}?name=fair.csv${m ? "&map=" + encodeURIComponent(JSON.stringify(m)) : ""}`;
  const p = await post(q("peek", FAIR_MAP), FAIR, true); assert.equal(p.known, false); assert.equal(p.sum, 200.5); assert.equal(p.counted, 2);
  assert.ok(!fs.existsSync(d.export("fair.csv")), "looking keeps nothing");
  assert.equal((await post(q("file", FAIR_MAP), FAIR, true)).status, 200);
  assert.equal(fs.readFileSync(d.export("fair.csv"), "utf8"), FAIR, "kept as it is");
  assert.equal(d.run(["show"]).asOf, "2026-03-11");
  assert.equal((await post("remove", { file: "fair.csv" })).status, 200); assert.ok(!fs.existsSync(d.export("fair.csv")));
  assert.equal((await post("restore", { file: "fair.csv" })).status, 200); assert.ok(fs.existsSync(d.export("fair.csv")));
});

test("an unknown file is never guessed: nothing is counted before the owner says what it is", async () => {
  const d = shop(), post = await server(d), p = await post("peek?name=fair.csv", FAIR, true);
  assert.equal(p.map.kind, ""); assert.equal(p.counted, 0); assert.equal((await post("file?name=fair.csv", FAIR, true)).status, 400);
  assert.ok(!fs.existsSync(d.export("fair.csv")));
});

test("the shop's name the owner typed stays", async () => {
  const d = shop(), post = await server(d);
  assert.equal((await post("name", { name: "  " })).status, 400); assert.equal((await post("name", { name: "Ferry Flats" })).status, 200);
  d.run(["own", "Other name"]); d.run(["save"], { company: "Other name" }); assert.equal(d.read().company, "Ferry Flats");
});

test("an upload cannot leave the exports folder or pass as a web page", async () => {
  const d = shop(), post = await server(d);
  await post(`file?name=${encodeURIComponent("../../out.csv")}`, STRIPE, true); assert.ok(!fs.existsSync(path.join(d.root, "../out.csv")) && !fs.existsSync(path.join(d.root, "out.csv")));
  for (const file of ["../numbers/index.html", "../x.csv", "/etc/hosts", ".removed/x.csv"]) assert.equal((await post("remove", { file })).status, 400);
  assert.equal((await post("file?name=a.csv", "<!doctype html><p>", true)).status, 400);
  assert.equal((await post(`lines?file=${encodeURIComponent("../numbers/numbers.mjs")}`)).status, 404);
});

test("a viewer changes nothing", async () => {
  const d = shop(), post = await server(d, "viewer"), was = fs.readFileSync(d.file, "utf8");
  for (const [r, b] of [["goal", { metric: "revenue", target: 5 }], ["remove", { file: "stripe.csv" }], ["build", {}]]) assert.equal((await post(r, b)).status, 403);
  assert.equal(fs.readFileSync(d.file, "utf8"), was);
});

test("the email is sent only after the owner asked, and their words stay", async () => {
  const d = shop(), post = await server(d), week = "2026-03-02", change = (seg, note) => ({ metric: "revenue", split: "channel", seg, note });
  refused(d.run(["emailed", "digest-" + week]), /No digest/);
  assert.equal((await post("digest", { week, changes: [change("google", "My words")], decision: "" })).status, 200);
  refused(d.run(["emailed", "digest-" + week]), /asked/);
  await post("digest", { week, action: "asked" }); saved(d.run(["asked", "digest-" + week]));
  assert.equal((await post("digest", { week, changes: [change("google", "Too late")], decision: "" })).status, 409);
  assert.match(d.run(["digest", week]).text, /My words/);
  saved(d.run(["emailed", "digest-" + week])); assert.equal(d.read().digests[0].status, "sent");
});

test("asked for in the chat, the email can be marked sent too", async () => {
  const d = shop(), post = await server(d), id = "digest-2026-03-02";
  await post("digest", { week: "2026-03-02", changes: [{ metric: "revenue", split: "channel", seg: "google", note: "" }], decision: "" });
  saved(d.run(["asked", id])); assert.equal(d.read().digests[0].status, "asked"); saved(d.run(["emailed", id])); refused(d.run(["asked", id]), /already emailed/);
});

test("odd exports: impossible dates, line breaks in quotes, a stray quote, a till called Online", () => {
  const [head] = STRIPE.split("\n"), d = shop({ "stripe.csv": [head,
    'ch_1,2026-03-02 10:00:00,10.00,0.00,usd,Paid,"Order #A-1', 'leave at the door",a@example.com,,google,Mugs',
    "ch_2,2026-13-05 10:00:00,20.00,0.00,usd,Paid,Order #A-2,b@example.com,,,Mugs",
    'ch_3,2026-03-03 10:00:00,30.00,0.00,usd,Paid,Order #A-3,c@example.com,,,5" candle',
    "ch_4,2026-03-04 10:00:00,40.00,0.00,usd,Paid,Order #A-4,d@example.com,,,Mugs"].join("\n"),
    "till.csv": "Date,Time,Category,Net Sales,Transaction ID,Location\n2026-03-04,10:00:00,Mugs,7.00,T-1,Online\n" });
  const b = saved(d.run(["build"])); assert.match(b.problems.join(), /line 4 says/);
  const w = saved(d.run(["week", "2026-03-02"])).numbers; assert.equal(w.revenue.cur, 87); assert.equal(w.orders.cur, 4);
  assert.deepEqual(w.revenue.moved.store.map((x) => [x.id, x.cur]), [["online", 80], ["online-till", 7]]);
  assert.match(d.run(["row", "stripe.csv", "2"]).raw, /leave at the door/); refused(d.run(["week", "2026-03-03"]), /Monday/);
});

test("a later export brings the refund, and the sale keeps its own evidence", () => {
  const [head] = STRIPE.split("\n"), row = (back, day, st) => `ch_9,2026-03-09 09:00:00,40.00,${back},usd,${st},Order #A-9,a@example.com,${day},meta,Mugs`;
  const d = shop({ "a.csv": head + "\n" + row("0.00", "", "Paid"), "b.csv": head + "\n" + row("15.00", "2026-03-10", "Partially refunded") });
  const w = saved(d.run(["week", "2026-03-09"])).numbers; assert.equal(w.orders.cur, 1); assert.equal(w.revenue.cur, 40); assert.equal(w.refunds.cur, 15);
  assert.equal(d.run(["why", "refunds", "week", "product", "mugs"]).rows[0].file, "b.csv"); assert.equal(d.run(["why", "revenue", "week", "product", "mugs"]).rows[0].file, "a.csv");
});

test("an explained difference is open again when the difference changes", async () => {
  const d = shop(), post = await server(d), show = () => d.run(["show"]).books.days.find((x) => x.day === "2026-03-09").explained;
  await post("check", { day: "2026-03-09", reason: "Refunds already taken off" }); assert.equal(show(), "Refunds already taken off");
  fs.writeFileSync(d.export("books.csv"), BOOKS.replace("0.00\n03/10", "25.00\n03/10")); saved(d.run(["build"])); assert.equal(show(), null);
});

/* ── What an owner would lose money on: the business review of Dec 29, 2026 ── */
const [HEAD] = STRIPE.split("\n"), TILL = "Date,Time,Location,Transaction ID,Category,Net Sales,Payment\n", ADS = "Day,Campaign,Clicks,Cost\n";
const pay = (o = {}) => { const x = { id: "ch_1", day: "2026-03-10 10:00", amount: "100", back: "0", cur: "usd", st: "Paid", no: "101", mail: "a@a.com", backOn: "", src: "google", ...o }; return `${x.id},${x.day},${x.amount},${x.back},${x.cur},${x.st},Order #${x.no},${x.mail},${x.backOn},${x.src},Kit`; };
const stripe = (...l) => [HEAD, ...l.map(pay)].join("\n"), week = (d) => { const n = saved(d.run(["show"])).numbers; return Object.fromEntries(Object.entries(n).map(([k, v]) => [k, v.week.cur])); };
const problems = (d) => d.run(["show"]).problems.join("\n");

test("a receipt with several items is one order, a store's number is its own, and a return is a refund", () => {
  const n = week(shop({ "t.csv": TILL + "03/13/2026,12:00,A,1,Cup,30,Card\n03/13/2026,12:00,A,1,Plate,50,Card\n03/13/2026,12:00,B,1,Kit,60,Card\n03/13/2026,13:00,A,2,Cup,-10,Card\n" }));
  assert.deepEqual([n.revenue, n.orders, n.average, n.refunds], [140, 2, 70, 10]);
});
test("one currency is counted, another is left out and said", () => {
  const d = shop({ "s.csv": stripe({}, { id: "ch_2", no: "102" }, { id: "ch_3", no: "103", cur: "eur" }) });
  assert.equal(week(d).revenue, 200); assert.match(problems(d), /another currency than USD/);
});
test("a refund seen growing is counted on each of its days, and one with no day is said", () => {
  const d = shop({ "a.csv": stripe({ back: "20", backOn: "2026-03-11" }), "b.csv": stripe({ back: "50", backOn: "2026-03-18" }, { id: "ch_2", no: "102", back: "25" }, { id: "ch_0", no: "100", day: "2026-03-01" }) }), n = saved(d.run(["show"])).numbers.refunds.week;
  assert.deepEqual([n.cur, n.prev], [30, 20]); assert.match(problems(d), /1 refund has no day.*\$25\.00/);
});
test("two payments for one order are one order, and a corrected amount replaces the old one", () => {
  const two = shop({ "s.csv": stripe({}, { id: "ch_2", amount: "40" }) }); assert.deepEqual([week(two).revenue, week(two).orders], [140, 1]);
  const d = shop({ "z.csv": stripe({}) }); fs.utimesSync(d.export("z.csv"), 1, 1); fs.writeFileSync(d.export("a.csv"), stripe({ amount: "80" }));
  assert.equal(week(d).revenue, 80); assert.match(problems(d), /disagree on payment 101.*a\.csv is counted/);
});
test("no amount, a future day and a report for several days are left out and said", () => {
  const d = shop({ "s.csv": stripe({}, { id: "ch_2", no: "2", amount: "n/a" }, { id: "ch_3", no: "3", day: "2099-01-01" }), "m.csv": "Reporting starts,Reporting ends,Campaign name,Amount spent (USD)\n2026-03-01,2026-03-10,All,270\n" }), n = week(d);
  assert.equal(n.orders, 1); assert.equal(n.new, 1); assert.equal(n.spend, null); assert.match(problems(d), /no amount/); assert.match(problems(d), /future/); assert.match(problems(d), /several days/);
});
test("dates that can be read two ways are asked about before the file is added", async () => {
  const d = shop(), post = await server(d), text = stripe({ day: "05/12/2025" }), q = (r, m) => `${r}?name=s.csv${m ? "&map=" + encodeURIComponent(JSON.stringify(m)) : ""}`;
  assert.equal((await post(q("peek"), text, true)).dates, "ask"); assert.equal((await post(q("file"), text, true)).status, 400);
  assert.equal((await post(q("peek", { dates: "dmy" }), text, true)).from, "2025-12-05"); assert.equal((await post(q("file", { dates: "dmy" }), text, true)).status, 200);
  assert.equal(d.read().sources.find((x) => x.file === "s.csv").to, "2025-12-05");
});
test("a day's takings count as revenue and never as an order", async () => {
  const d = shop(), post = await server(d), q = (m) => `file?name=fair.csv&map=${encodeURIComponent(JSON.stringify(m))}`, was = week(d);
  assert.equal((await post(q({ ...FAIR_MAP, each: undefined }), FAIR, true)).status, 400);
  assert.equal((await post(q({ ...FAIR_MAP, each: "total" }), FAIR, true)).status, 200);
  const n = week(d); assert.equal(n.orders, 2); assert.equal(n.average, was.average);
});
test("ads that stop early are compared over the days they cover, and no ad file is not zero", () => {
  const days = Array.from({ length: 14 }, (_, i) => `2026-03-${String(i + 1).padStart(2, "0")}`), pays = days.map((day, i) => ({ id: "ch_" + i, no: "" + (i + 1), day }));
  const d = shop({ "s.csv": stripe(...pays), "g.csv": ADS + days.slice(0, 10).map((x) => `${x},Brand,5,${x < "2026-03-08" ? 20 : 50}`).join("\n") }), n = saved(d.run(["show"])).numbers;
  assert.deepEqual([n.return.week.cur, n.return.week.prev, n.spend.week.cur], [2, 5, 150]); assert.match(n.return.week.says, /stops on 2026-03-10/);
  assert.equal(week(shop({ "s.csv": stripe({}) })).return, null);
});
test("a newer ad day does not move the week past the last sale", () => {
  const d = shop({ "s.csv": stripe({}), "g.csv": ADS + "2026-03-20,Brand,1,5\n" }); assert.equal(d.run(["show"]).asOf, "2026-03-10"); assert.equal(week(d).revenue, 100);
});
test("a missing day in the books is missing, not zero", () => {
  const d = shop({ "s.csv": stripe({}, { id: "ch_2", no: "2", day: "2026-03-09" }, { id: "ch_3", no: "3", day: "2026-03-11" }), "books.csv": BOOKS.split("\n")[0] + "\n03/09/2026,Sales Receipt,1,Stripe,Online,100.00\n03/11/2026,Sales Receipt,2,Stripe,Online,99.99\n" });
  assert.deepEqual(d.run(["show"]).books.days.map((x) => [x.day, x.books, x.why]), [["2026-03-10", null, "missing"], ["2026-03-11", 99.99, "other"]]);
});
test("something else needs words", async () => {
  const d = shop(), post = await server(d); assert.equal((await post("check", { day: "2026-03-09", reason: "Something else" })).status, 400);
  await post("check", { day: "2026-03-09", reason: "Something else", words: "Paid in cash" }); assert.equal(d.read().checks["2026-03-09"].note, "Paid in cash");
});
test("the assistant cannot state a count, a cause, or cite a line about something else", () => {
  const d = shop({ "stripe.csv": STRIPE, "g.csv": ADS + "2026-03-09,Brand 2,1,5\n" }), note = (o) => d.run(["check"], { notes: [{ id: "note-a", metric: "refunds", period: "week", split: "product", seg: "mugs", text: "The Mugs order was refunded on March 10.", rows: [{ file: "stripe.csv", n: 3 }], ...o }] });
  saved(note({})); refused(note({ text: "999 orders were cancelled." }), /count/); refused(note({ text: "Ten orders were refunded." }), /count/); refused(note({ text: "Refunds rose because the streets flooded." }), /cause/);
  refused(note({ rows: [{ file: "g.csv", n: 2 }] }), /not about refunds/); refused(note({ seg: "lamps" }), /not from lamps/);
  saved(note({ metric: "spend", split: "campaign", seg: "google-brand-2", text: "Brand 2 has one ad day.", rows: [{ file: "g.csv", n: 2 }] }));
});
test("the Monday email says the whole week, the question itself, and never asks what was answered", async () => {
  const days = Array.from({ length: 14 }, (_, i) => `2026-03-${String(i + 2).padStart(2, "0")}`), d = shop({ "stripe.csv": stripe(...days.map((day, i) => ({ id: "ch_" + i, no: "" + (i + 1), day }))) }), post = await server(d);
  const digest = (o = {}) => ({ digest: { week: "2026-03-09", changes: [{ metric: "orders", note: "" }], decision: "", ...o } }), q = "Check the Google campaign?";
  saved(d.run(["save"], { decisions: [{ id: "check-google", q, text: "The rows are here.", metric: "revenue", split: "channel", seg: "google", rows: [{ file: "stripe.csv", n: 9 }] }] }));
  refused(d.run(["save"], digest({ week: "2026-03-16" })), /not complete/); refused(d.run(["save"], digest({ decision: "some-old-id" })), /question/);
  saved(d.run(["save"], digest({ decision: "check-google" }))); const text = () => d.run(["digest", "2026-03-09"]).text;
  assert.match(text(), /Revenue in all: \$700, from \$700\. After refunds/); assert.match(text(), /To decide: Check the Google campaign\?/);
  await post("decide", { id: "check-google", st: "no" }); assert.doesNotMatch(text(), /To decide/); refused(d.run(["save"], digest({ decision: q })), /already answered/);
});
test("a day the books miss can be asked about without a line, and only while it differs", () => {
  const ask = { decisions: [{ id: "books-day", q: "Enter March 11 in the books?", text: "Buyers paid online that day and the books have no entry.", metric: "books" }] }, B = "Date,Transaction Type,Num,Name,Account,Amount\n", line = (d) => `3/${d}/2026,Sales Receipt,${d},Stripe,Online sales,100.00\n`, s = stripe(...[10, 11, 12].map((n) => ({ id: "ch_" + n, no: "" + n, day: "2026-03-" + n })));
  saved(shop({ "stripe.csv": s, "books.csv": B + line(10) + line(12) }).run(["check"], ask));
  refused(shop({ "stripe.csv": s, "books.csv": B + line(10) + line(11) + line(12) }).run(["check"], ask), /equal/);
});
test("the email goes to a real address or to nobody", () => {
  const d = shop(), to = (t) => { fs.writeFileSync(path.join(d.root, "notes.md"), t); return d.run(["digest", "2026-03-02"]); };
  saved(d.run(["save"], { digest: { week: "2026-03-02", changes: [{ metric: "orders", note: "" }] } }));
  assert.match(to("The digest goes to you@example.com.").toProblem, /made-up/); assert.equal(to("The digest goes to ada@ferryflats.shop.").to, "ada@ferryflats.shop");
});

test("a damaged file is never written over", async () => {
  const d = shop(), post = await server(d); fs.writeFileSync(d.file, "{broken");
  assert.equal((await post("goal", { metric: "revenue", target: 5 })).status, 409); assert.equal(d.run(["build"]).ok, false);
  assert.equal(fs.readFileSync(d.file, "utf8"), "{broken");
});

test("the page is one file: it loads nothing beside it", () => {
  const html = fs.readFileSync(path.join(SRC, "index.html"), "utf8");
  assert.equal((html.match(/<script[^>]+src=|<img[^>]+src="[^"'d]|<link[^>]+href=|https?:\/\/(?!www\.w3\.org)/) || [null])[0], null);
});

test("the owner picks which sheets of a workbook count, and a sheet can be a store", async () => {
  const head = ["Date", "Time", "Location", "Transaction ID", "Category", "Net Sales", "Payment"], row = (id, v) => ["2026-03-10", "10:00", "", id, "Mugs", v, "Card"];
  const book = workbook({ Clifton: [head, row("1", "25.00")], "Short North": [head, row("1", "75.00")], Notes: [["Item", "Said"], ["Mugs", "Order more"]] }), d = shop({}), s = await server(d);
  const put = (route, map) => s(`${route}?name=till.xlsx${map ? "&map=" + encodeURIComponent(JSON.stringify(map)) : ""}`, book, true);
  const look = await put("peek");
  assert.deepEqual(look.sheets.map((x) => [x.name, x.sum]), [["Clifton", 25], ["Short North", 75], ["Notes", null]]);
  assert.equal(look.counted, 0);
  assert.equal((await put("file")).status, 400, "nothing is counted before a pick");
  assert.match((await put("peek", { sheets: ["Clifton", "Notes"] })).problem, /Notes has other columns/);
  assert.equal((await put("peek", { sheets: ["Clifton", "Short North"] })).sum, 100);
  assert.equal((await put("file", { sheets: ["Clifton", "Short North"] })).status, 200);
  const l = d.read(), P = JSON.parse(fs.readFileSync(path.join(d.dir, "data/orders-1.json")));
  assert.deepEqual(l.sources.map((x) => [x.file, x.name, x.counted]), [["till.xlsx#Clifton", "till, Clifton", 1], ["till.xlsx#Short North", "till, Short North", 1]]);
  assert.deepEqual(P.lists.stores.map((x) => x[1]).sort(), ["Clifton", "Short North"]);
  assert.equal(P.orders.length, 2, "receipt 1 of each store is its own");
  assert.match(d.run(["row", "till.xlsx#Short North", "2"]).raw, /75\.00/);
  assert.equal((await s("remove", { file: "till.xlsx#Clifton" })).status, 200);
  assert.deepEqual(d.read().sources.map((x) => x.file), ["till.xlsx#Short North"]);
  assert.ok(fs.existsSync(d.export("till.xlsx")), "the workbook itself stays");
  assert.equal((await s("restore", { file: "till.xlsx#Clifton" })).status, 200);
  assert.equal(d.read().sources.length, 2);
});

test("a workbook that came another way says its sheets wait for a pick", async () => {
  const head = ["Date", "Time", "Location", "Transaction ID", "Category", "Net Sales", "Payment"], d = shop({ "till.xlsx": workbook({ A: [head, ["2026-03-10", "10:00", "Shop", "1", "Mugs", "25.00", "Card"]], B: [head, ["2026-03-10", "10:00", "Shop", "2", "Mugs", "75.00", "Card"]] }) });
  assert.equal(d.read().sources[0].sheets, "ask"); assert.match(d.read().problems.join(), /only its first sheet, A, is counted/);
  const s = await server(d); assert.equal((await s("map", { file: "till.xlsx", map: { sheets: ["A", "B"] } })).status, 200);
  assert.equal(d.read().sources.length, 2); assert.doesNotMatch(d.read().problems.join(), /first sheet/);
});

test("ad reports that start after the week are no number, not zero", () => {
  const d = shop({ "stripe.csv": STRIPE, "ads.csv": "Day,Campaign,Clicks,Cost\n2026-03-20,Brand,3,5.00\n" }), n = d.run(["show"]).numbers;
  for (const k of ["spend", "return"]) { assert.equal(n[k].week.cur, null); assert.match(n[k].week.says, /never call it zero/); }
});

test("the owner's limits and own words on a decision stay, and the assistant cannot write them", async () => {
  const d = shop(); saved(d.run(["save"], { decisions: [DECISION] })); const s = await server(d);
  assert.equal((await s("limits", { orders: 60 })).status, 200); assert.equal((await s("limits", { ads: 500 })).status, 200);
  assert.deepEqual(d.read().limits, { orders: 60, ads: 500 });
  assert.equal((await s("limits", { ads: -1 })).status, 400);
  await s("limits", { orders: null }); assert.deepEqual(d.read().limits, { ads: 500 });
  await s("decide", { id: "meta", st: "list" });
  for (const [k, v] of [["doer", "Dana"], ["cost", "$200"], ["expect", "Tagged sales back by March 20"]]) assert.equal((await s("decide", { id: "meta", [k]: v })).status, 200);
  await s("decide", { id: "meta", st: "done" }); d.run(["build"]);
  const x = d.read().decisions[0]; assert.deepEqual([x.doer, x.cost, x.expect, x.st], ["Dana", "$200", "Tagged sales back by March 20", "done"]);
  refused(d.run(["save"], { limits: { ads: 9 } }), /owner sets it on the page/);
});

test("a file's own text cannot become page code, or ask for endless empty cells", async () => {
  const bad = STRIPE.replaceAll(",usd,", ',"<img src=x onerror=alert(1)>",'), d = shop({ "stripe.csv": bad });
  assert.doesNotMatch(fs.readFileSync(path.join(d.dir, "data/orders-1.json"), "utf8"), /<img/);
  const e = shop({}), s = await server(e), big = workbook({ A: [["Date", "Net Sales"], ["2026-03-10", "25.00"]] }, (x) => x.replace('<row r="2">', '<row r="900000000">')), r = await s("peek?name=big.xlsx", big, true);
  assert.equal(r.status, 400);
});

/* ── From the review of Dec 29 ── */
const PAY_HEAD = "id,Created date (UTC),Amount,Amount Refunded,Currency,Status,Description,Customer Email,Refunded date (UTC),utm_source (metadata),product_type (metadata)", TILL_HEAD = "Date,Time,Location,Transaction ID,Category,Net Sales,Payment", ADS_HEAD = "Day,Campaign,Device,Clicks,Cost";
const csv = (head, ...l) => [head, ...l].join("\n") + "\n", thisWeek = (d) => { const n = saved(d.run(["show"])).numbers; return Object.fromEntries(Object.entries(n).map(([k, x]) => [k, x.week.cur])); };
const filler = "ch_0,2026-02-20 09:00:00,10.00,0,usd,Paid,Order #Z-0,z@example.com,,,Mugs";
/** Gives a file a time, so which of two came later is not left to the disk. */
const aged = (d, n, day) => fs.utimesSync(d.export(n), new Date(day), new Date(day));

test("an order paid in two parts counts on the day of the first, in whatever order the export lists them", () => {
  const a = "ch_1,2026-03-02 09:00:00,40.00,0,usd,Paid,Order #A-1,a@example.com,,,Mugs", b = "ch_2,2026-03-09 09:00:00,60.00,0,usd,Paid,Order #A-1,a@example.com,,,Mugs";
  for (const l of [[a, b], [b, a]]) assert.equal(thisWeek(shop({ "s.csv": csv(PAY_HEAD, filler, ...l) })).orders, 0);
  assert.equal(thisWeek(shop({ "1.csv": csv(PAY_HEAD, filler, b), "2.csv": csv(PAY_HEAD, a) })).orders, 0, "across two files too");
});

test("the first purchase goes by the time of day", () => {
  const d = shop({ "s.csv": csv(PAY_HEAD, filler, "ch_2,2026-03-09 12:00:00,60.00,0,usd,Paid,Order #A-2,a@example.com,,meta,Mugs", "ch_1,2026-03-09 09:00:00,40.00,0,usd,Paid,Order #A-1,a@example.com,,google,Mugs") });
  assert.equal(d.run(["why", "new", "week", "channel", "google"]).cur, 1);
});

test("the same day totals under two file names count once, and two stalls count both", () => {
  const map = { kind: "store", date: "Day", amount: "Money", each: "total" };
  const put = async (files) => { const d = shop({}), s = await server(d); for (const [n, t] of Object.entries(files)) assert.equal((await s(`file?name=${n}&map=${encodeURIComponent(JSON.stringify(map))}`, t, true)).status, 200); return d; };
  const one = csv("Day,Money", "2026-03-08,50.00", "2026-03-09,70.00", "2026-03-09,70.00");
  return (async () => {
    const twin = await put({ "a.csv": one, "b.csv": one }); assert.equal(thisWeek(twin).revenue, 190); assert.match(JSON.stringify(twin.read().sources), /3 counted once already/);
    assert.equal(thisWeek(await put({ "a.csv": one, "b.csv": csv("Day,Money", "2026-03-08,20.00", "2026-03-09,30.00") })).revenue, 240);
    const longer = await put({ "a.csv": one, "b.csv": csv("Day,Money", "2026-03-08,50.00", "2026-03-09,90.00", "2026-03-10,10.00") });
    assert.equal(thisWeek(longer).revenue, 150, "a longer export of the same sales: the day that differs counts from the newer one"); assert.match(JSON.stringify(longer.read().problems), /disagree on the sales of 2026-03-09/);
  })();
});

test("a corrected return replaces the first one", () => {
  const sale = "2026-03-08,10:00,Shop,1,Mugs,100.00,Card", d = shop({ "a.csv": csv(TILL_HEAD, sale, "2026-03-09,10:00,Shop,2,Mugs,-20.00,Card"), "b.csv": csv(TILL_HEAD, "2026-03-09,10:00,Shop,2,Mugs,-30.00,Card") });
  aged(d, "a.csv", "2026-03-10"); aged(d, "b.csv", "2026-03-11"); assert.equal(thisWeek(d).refunds, 30);
});

test("ad reports for parts of one day add up, and a newer report of the same part replaces it", () => {
  const pay = { "s.csv": csv(PAY_HEAD, filler, "ch_1,2026-03-09 09:00:00,40.00,0,usd,Paid,Order #A-1,a@example.com,,google,Mugs") }, ads = (...l) => csv(ADS_HEAD, ...l);
  assert.equal(thisWeek(shop({ ...pay, "m.csv": ads("2026-03-09,Brand,Mobile,1,20.00"), "d.csv": ads("2026-03-09,Brand,Desktop,1,30.00") })).spend, 50);
  assert.equal(thisWeek(shop({ ...pay, "m.csv": ads("2026-03-09,Brand,Mobile,1,12.00"), "n.csv": ads("2026-03-09,Brand,Mobile,1,20.00", "2026-03-09,Brand,Desktop,1,30.00") })).spend, 50);
  assert.equal(thisWeek(shop({ ...pay, "all.csv": "Day,Campaign,Clicks,Cost\n2026-03-09,Brand,2,50.00\n", "m.csv": ads("2026-03-09,Brand,Mobile,1,20.00", "2026-03-09,Brand,Desktop,1,30.00") })).spend, 50, "a whole and its parts are one day");
});

test("sales per ad dollar stops where the payments file stops, and a week before the files is no zero", () => {
  const till = (d, n) => `2026-03-${d},10:00,Shop,${n},Mugs,10.00,Card`, days = [...Array(16)].map((x, i) => String(i + 1).padStart(2, "0"));
  const d = shop({ "s.csv": csv(PAY_HEAD, "ch_1,2026-03-02 09:00:00,40.00,0,usd,Paid,Order #A-1,a@example.com,,google,Mugs", "ch_2,2026-03-11 09:00:00,40.00,0,usd,Paid,Order #A-2,b@example.com,,google,Mugs"), "t.csv": csv(TILL_HEAD, ...days.map(till)), "g.csv": csv("Day,Campaign,Clicks,Cost", ...days.map((x) => `2026-03-${x},Brand,1,10.00`)) });
  const w = d.run(["week", "2026-03-09"]); assert.match(JSON.stringify(w), /2026-03-11/);
  const none = shop({ "g.csv": "Day,Campaign,Clicks,Cost\n2026-03-09,Brand,1,10.00\n", "t.csv": csv(TILL_HEAD, till("09", 1)) }); assert.equal(thisWeek(none).return, null, "with no payments file there is nothing to divide");
  const late = shop({ "s.csv": csv(PAY_HEAD, "ch_1,2026-03-20 09:00:00,40.00,0,usd,Paid,Order #A-1,a@example.com,,google,Mugs") });
  refused(late.run(["save"], { digest: { week: "2026-03-02", changes: [{ metric: "orders", note: "" }] } }), /start on Mar 20, after the week began/);
});

test("undo gives a decision its day back, and the assistant leaves what the owner wrote", async () => {
  const d = shop(); saved(d.run(["save"], { decisions: [{ ...DECISION, draft: "Agent draft" }] })); const s = await server(d), get = () => d.read().decisions[0];
  await s("decide", { id: "meta", st: "list" }); await s("decide", { id: "meta", due: "2026-03-20" }); await s("decide", { id: "meta", draft: "Owner draft" }); await s("decide", { id: "meta", st: "done" });
  assert.equal(get().due, undefined); await s("decide", { id: "meta", st: "list", due: "2026-03-20" }); assert.equal(get().due, "2026-03-20");
  await s("decide", { id: "meta", st: "open" }); const r = saved(d.run(["save"], { decisions: [{ ...DECISION, draft: "Agent draft" }] }));
  assert.equal(get().draft, "Owner draft"); assert.match(JSON.stringify(r), /owner wrote in it/);
});
