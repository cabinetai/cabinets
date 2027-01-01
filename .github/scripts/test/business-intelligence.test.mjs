// The Business Intelligence template's helper (business-intelligence/numbers/numbers.mjs) and page server, each run the way
// Cabinet runs them, on a copy.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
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
function workbook(tabs, change = (x) => x, { deflate = false, old = false } = {}) {
  const x = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;"), names = Object.keys(tabs), files = {
    "xl/workbook.xml": `<workbook>${old ? '<workbookPr date1904="1"/>' : ""}<sheets>${names.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="r${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/styles.xml": '<styleSheet><cellXfs><xf numFmtId="14"/></cellXfs></styleSheet>', // the first cell style is a date
    "xl/_rels/workbook.xml.rels": `<Relationships>${names.map((_, i) => `<Relationship Id="r${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>` };
  names.forEach((n, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = change(`<worksheet><sheetData>${tabs[n].map((r, j) => `<row r="${j + 1}">${r.map((c) => `<c t="inlineStr"><is><t>${x(c)}</t></is></c>`).join("")}</row>`).join("")}</sheetData></worksheet>`); });
  const local = [], central = []; let at = 0;
  for (const [n, t] of Object.entries(files)) {
    const name = Buffer.from(n), body = deflate ? zlib.deflateRawSync(t) : Buffer.from(t), l = Buffer.alloc(30), c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt32LE(body.length, 18); l.writeUInt32LE(body.length, 22); l.writeUInt16LE(name.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(deflate ? 8 : 0, 10); c.writeUInt32LE(body.length, 20); c.writeUInt32LE(body.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(at, 42);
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
  // The frame of a tool the owner added (family-tools.js) takes its fonts from Google Fonts. The page itself does not. An app's logo is shown only when it is data:image, checked right before.
  const html = fs.readFileSync(path.join(SRC, "index.html"), "utf8").replace(/<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com[^>]*>|https:\/\/fonts\.(googleapis|gstatic)\.com/g, "");
  assert.equal((html.match(/<script[^>]+src=|<img[^>]+src="(?!data:|'|\$\{esc\(c\.logo\)\})|<link[^>]+href=|https?:\/\/(?!www\.w3\.org)/) || [null])[0], null);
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
  const till = (d, n) => `2026-03-${d},10:00,Shop,${n},Mugs,10.00,Card`, days = [...Array(16)].map((_, i) => String(i + 1).padStart(2, "0"));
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

test("a picked sheet that is gone is said, and another sheet is never counted in its place", async () => {
  const head = TILL_HEAD.split(","), row = (id, v) => ["2026-03-10", "10:00", "", id, "Mugs", v, "Card"], d = shop({}), s = await server(d);
  const add = (book, map) => s(`file?name=t.xlsx${map ? "&map=" + encodeURIComponent(JSON.stringify(map)) : ""}`, book, true);
  assert.equal((await add(workbook({ A: [head, row("1", "25.00")], B: [head, row("1", "75.00")], C: [head, row("1", "9.00")] }), { sheets: ["A", "B"] })).status, 200);
  assert.equal(thisWeek(d).revenue, 100);
  fs.writeFileSync(d.export("t.xlsx"), workbook({ B: [head, row("1", "75.00")], Other: [head, row("1", "900.00")] })); saved(d.run(["build"]));
  assert.equal(thisWeek(d).revenue, 75); assert.match(d.read().problems.join(), /picked sheet A is not in it any more/);
  fs.writeFileSync(d.export("t.xlsx"), workbook({ Other: [head, row("1", "900.00")], More: [head, row("1", "1.00")] })); saved(d.run(["build"]));
  assert.equal(d.read().asOf, null); assert.match(d.read().problems.join(), /Nothing in it is counted/); assert.equal(d.read().sources[0].sheets, "gone");
  assert.equal((await s("map", { file: "t.xlsx#A", map: { sheets: ["Other"] } })).status, 200); assert.equal(thisWeek(d).revenue, 900);
  fs.writeFileSync(d.export("t.xlsx"), workbook({ Only: [head, row("1", "5.00")] })); saved(d.run(["build"])); assert.equal(d.read().asOf, null);
  assert.equal((await s("map", { file: "t.xlsx#Other", map: {} })).status, 200); assert.equal(thisWeek(d).revenue, 5, "a workbook with one sheet left counts once the owner says so");
});

test("how dates are written is kept for every sheet, whatever the order of its columns", async () => {
  const a = TILL_HEAD.split(","), b = ["Time", "Date", "Location", "Transaction ID", "Category", "Net Sales", "Payment"], d = shop({}), s = await server(d);
  const book = workbook({ A: [a, ["05/12/2025", "10:00", "", "1", "Mugs", "10.00", "Card"]], B: [b, ["10:00", "05/12/2025", "", "2", "Mugs", "10.00", "Card"]] });
  assert.equal((await s(`file?name=t.xlsx&map=${encodeURIComponent(JSON.stringify({ sheets: ["A", "B"], dates: "dmy" }))}`, book, true)).status, 200);
  assert.deepEqual(d.read().sources.map((x) => [x.from, x.dates]), [["2025-12-05", ""], ["2025-12-05", ""]]);
});

test("a workbook that counts its days from 1904 keeps its dates, and one that unpacks too large is refused", async () => {
  const d = shop({}), s = await server(d), head = TILL_HEAD.split(","), { workbookText } = await import(path.join(d.dir, "server/lib.mjs"));
  const dated = (old) => workbookText(workbook({ A: [head, ["DAY", "10:00"]] }, (x) => x.replace('<c t="inlineStr"><is><t>DAY</t></is></c>', "<c><v>44000</v></c>"), { old })).split("\n")[1].slice(0, 10);
  assert.deepEqual([dated(false), dated(true)], ["2020-06-18", "2024-06-19"]);
  const bomb = workbook({ A: [head] }, (x) => x + " ".repeat(121e6), { deflate: true }); assert.ok(bomb.length < 1e6);
  const r = await s(`peek?name=b.xlsx`, bomb, true); assert.equal(r.status, 400); assert.match(JSON.stringify(r), /too big to read/);
});

test("a line in another currency is never the twin of one in the shop's own", async () => {
  const map = { kind: "store", date: "Day", amount: "Money", each: "sale" }, d = shop({}), s = await server(d);
  const add = (n, t) => s(`file?name=${n}&map=${encodeURIComponent(JSON.stringify(map))}`, t, true);
  assert.equal((await add("a.csv", csv("Day,Money", "2026-03-09,$10.00", "2026-03-09,$10.00"))).status, 200);
  assert.equal((await add("b.csv", csv("Day,Money", "2026-03-09,$10.00", "2026-03-09,EUR 10.00"))).status, 200);
  assert.match(JSON.stringify(d.read()), /"currency":1/);
});

test("ads: a channel's own report sets its window, and sales with no ad report are not held against another's cost", () => {
  const days = ["03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "15"], pay = csv(PAY_HEAD, ...days.flatMap((x, i) => [`ch_g${i},2026-03-${x} 09:00:00,20.00,0,usd,Paid,Order #G-${i},g${i}@example.com,,google,Mugs`, `ch_m${i},2026-03-${x} 09:00:00,30.00,0,usd,Paid,Order #M-${i},m${i}@example.com,,meta,Mugs`]));
  const google = csv("Day,Campaign,Clicks,Cost", ...days.map((x) => `2026-03-${x},Brand,1,10.00`)), meta = (l) => csv("Reporting starts,Reporting ends,Campaign name,Link clicks,Amount spent (USD)", ...l.map((x) => `2026-03-${x},2026-03-${x},Fall,1,10.00`));
  assert.equal(thisWeek(shop({ "s.csv": pay, "g.csv": google })).return, 2, "Meta has no report, so its sales are left out");
  const d = shop({ "s.csv": pay, "g.csv": google, "m.csv": meta(days.slice(0, 8)) }), seg = (id) => d.run(["why", "spend", "week", "channel", id]).cur;
  assert.equal(seg("google"), 70); assert.equal(seg("meta"), 20);
});

/* What a session that tried to break the template found (Dec 30, 2026) */
const EACH = (kind, name) => ({ kind, date: "Day", amount: "Money", ...(name ? { name } : {}), ...(kind === "store" ? { each: "sale" } : {}) });
const adding = async (d) => { const s = await server(d); return (n, t, map) => s(`file?name=${encodeURIComponent(n)}${map ? "&map=" + encodeURIComponent(JSON.stringify(map)) : ""}`, t, true); };
const paid1 = (id, day, v, more = {}) => `${id},2026-03-${day} 09:00:00,${v},0,usd,Paid,${more.about ?? "Order #" + (id || "x")},${more.email ?? id + "@example.com"},,google,${more.what || "Mugs"}`;

test("an amount is read the way its file writes it", async () => {
  const d = shop({}), add = await adding(d), day = (n) => `2026-03-0${n}`;
  assert.equal((await add("eu.csv", ["Day;Money", `${day(4)};1.250`, `${day(5)};980,50`, `${day(6)};1.250.000`].join("\n"), EACH("store"))).status, 200);
  assert.equal(thisWeek(d).revenue, 1252230.5);
  const e = shop({}), put = await adding(e);
  assert.equal((await put("us.csv", csv("Day,Money", `${day(4)},Rs. 1250.00`, `${day(5)},kr. 500`, `${day(6)},"1,250.00"`, `${day(6)},\u221242.00`, `${day(6)},8.00-`), EACH("store"))).status, 200);
  assert.deepEqual([thisWeek(e).revenue, thisWeek(e).refunds], [3000, 50]);
});

test("a file name or a dead shortcut never stops the others from being read", async () => {
  const d = shop({ "stripe.csv": STRIPE }), add = await adding(d);
  assert.equal((await add("till.xlsx#1.csv", csv(TILL_HEAD, "2026-03-10,10:00,Shop,1,Mugs,5.00,Card"))).status, 200); assert.ok(fs.existsSync(d.export("till.xlsx 1.csv")));
  fs.writeFileSync(d.export("a.xlsx#b.csv"), "x"); fs.symlinkSync("/nowhere/at/all.csv", d.export("dead.csv"));
  const r = saved(d.run(["build"])); assert.match(JSON.stringify(r.problems), /cannot have .xlsx# in it/); assert.match(JSON.stringify(r.problems), /dead\.csv/);
  assert.equal((await add("n".repeat(200) + ".csv", csv(TILL_HEAD, "2026-03-10,10:00,Shop,2,Mugs,5.00,Card"))).status, 200);
});

test("the same two lines on one receipt are two items, and the export pasted in twice is not", () => {
  const cup = "2026-03-10,10:00,Shop,1,Coffee,5.00,Card", cake = "2026-03-10,10:05,Shop,2,Cake,7.00,Card";
  assert.equal(thisWeek(shop({ "t.csv": csv(TILL_HEAD, cup, cup, cake) })).revenue, 17);
  assert.equal(thisWeek(shop({ "t.csv": csv(TILL_HEAD, cup, cup, cake, cup, cup, cake) })).revenue, 17);
  const entry = "03/10/2026,Sales Receipt,,Stripe,Online sales,50.00", d = shop({ "s.csv": csv(PAY_HEAD, paid1("ch_1", "10", "100.00")), "b.csv": csv("Date,Transaction Type,Num,Name,Account,Amount", entry, entry) });
  assert.equal(d.run(["show"]).books.off, 0);
});

test("payments: no id twice is counted once, a product number is no order, and a line below zero is a refund", async () => {
  const d = shop({}), add = await adding(d), t = csv("Day,Money", "2026-03-08,10.00", "2026-03-09,20.00", "2026-03-10,30.00");
  assert.equal((await add("a.csv", t, EACH("stripe"))).status, 200); assert.equal((await add("b.csv", t, EACH("stripe"))).status, 200); assert.equal(thisWeek(d).revenue, 60);
  const box = ["1", "2", "3"].map((n) => paid1("ch_" + n, "10", "20.00", { about: "Gift box #3", email: "" }));
  assert.equal(thisWeek(shop({ "s.csv": csv(PAY_HEAD, ...box) })).orders, 3);
  const deposit = ["1", "2"].map((n) => paid1("ch_" + n, "10", "20.00", { about: "Order #3", email: "a@example.com" })); assert.equal(thisWeek(shop({ "s.csv": csv(PAY_HEAD, ...deposit) })).orders, 1);
  const w = thisWeek(shop({ "s.csv": csv(PAY_HEAD, paid1("ch_1", "10", "100.00"), paid1("ch_2", "10", "-40.00")) })); assert.deepEqual([w.revenue, w.orders, w.refunds], [100, 1, 40]);
});

test("books are held only against the days the payments file covers", () => {
  const books = csv("Date,Transaction Type,Num,Name,Account,Amount", ...["08", "09", "10"].map((x, i) => `03/${x}/2026,Sales Receipt,${i},Stripe,Online sales,50.00`)), till = csv(TILL_HEAD, ...["08", "09", "10"].map((x, i) => `2026-03-${x},10:00,Shop,${i},Mugs,5.00,Card`));
  assert.equal(shop({ "t.csv": till, "b.csv": books }).run(["show"]).books, null);
  assert.equal(shop({ "t.csv": till, "b.csv": books, "s.csv": csv(PAY_HEAD, paid1("ch_1", "08", "50.00")) }).run(["show"]).books.off, 0);
});

test("ad cost in another currency is left out, and a word from a file is never looked up as code", () => {
  const d = shop({ "s.csv": csv(PAY_HEAD, paid1("ch_1", "10", "50.00").replace("google", "constructor")), "g.csv": csv("Day,Campaign,Clicks,Currency code,Cost", "2026-03-10,Brand,1,EUR,10.00", "2026-03-10,Fall,1,USD,4.00") });
  assert.equal(thisWeek(d).spend, 4); assert.deepEqual(d.run(["show"]).numbers.revenue.moved.channel.map((x) => x.split(":")[0]), ["other"]);
});

test("reports with a title line, old line endings, a Windows accent, an open quote and two pictures for names are read whole", () => {
  assert.equal(thisWeek(shop({ "g.csv": ["Campaign report", "Mar 1 to 10", "Day;Campaign;Clicks;Cost", "2026-03-10;Brand;1;12,50"].join("\n"), "s.csv": csv(PAY_HEAD, paid1("ch_1", "10", "5.00")) })).spend, 12.5);
  assert.equal(thisWeek(shop({ "t.csv": csv(TILL_HEAD, "2026-03-10,10:00,Shop,1,Mugs,5.00,Card").replace(/\n/g, "\r") })).revenue, 5);
  const names = (d) => d.run(["show"]).numbers.revenue.moved.product.map((x) => x.split(":")[0]).sort();
  const d = shop({}); fs.writeFileSync(d.export("t.csv"), Buffer.from(csv(TILL_HEAD, "2026-03-10,10:00,Shop,1,Caf\u00e9,5.00,Card"), "latin1")); assert.deepEqual(names(d), ["caf\u00e9"]);
  const open = csv(TILL_HEAD, '2026-03-10,10:00,Shop,1,"Mugs,5.00,Card', "2026-03-10,10:01,Shop,2,Mugs,6.00,Card", '2026-03-10,10:02,Shop,3,"Mugs",7.00,Card'); assert.equal(thisWeek(shop({ "t.csv": open })).revenue, 13);
  assert.equal(names(shop({ "t.csv": csv(TILL_HEAD, "2026-03-10,10:00,Shop,1,\u{1F381},5.00,Card", "2026-03-10,10:00,Shop,2,\u2615,6.00,Card") })).length, 2);
});

test("the row Excel shows is the line cited, with blank rows above it", async () => {
  const d = shop({}), { workbookText } = await import(path.join(d.dir, "server/lib.mjs"));
  const text = workbookText(workbook({ A: [["Date"], ["x"]] }, (x) => x.replace(/r="1"/, 'r="3"').replace(/r="2"/, 'r="4"').replace("<sheetData>", '<sheetData><row r="1" ht="15"/><row r="2"/>')));
  assert.deepEqual(text.split("\n"), ["", "", "Date", "x"]);
});

test("the owner answers for a Drive file, and nonsense is not saved", async () => {
  const d = shop({ "stripe.csv": STRIPE }), s = await server(d); fs.mkdirSync(d.export("drive")); fs.writeFileSync(d.export("drive/fair.csv"), FAIR); saved(d.run(["build"]));
  assert.equal((await s("map", { file: "drive/fair.csv", map: FAIR_MAP })).status, 200); assert.equal(d.read().sources.find((x) => x.file === "drive/fair.csv").counted, 2);
  for (const [r, b] of [["goal", { metric: "constructor", target: 5 }], ["goal", { metric: "revenue", target: 0.001 }], ["name", { name: { a: 1 } }]]) assert.equal((await s(r, b)).status, 400, r);
  assert.equal((await s("decide", { add: "Hire help", id: "mine", st: "done", did: "Hired one", doneOn: "2026-03-10" })).status, 200);
  const x = d.read().decisions[0]; assert.deepEqual([x.st, x.did, x.doneOn], ["done", "Hired one", "2026-03-10"]);
});

test("the owner can say the email went out, and only one that waits in the chat", async () => {
  const days = ["02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "15"], d = shop({ "s.csv": csv(PAY_HEAD, ...days.map((x, i) => paid1("ch_" + i, x, "20.00"))) }), post = await server(d), week = "2026-03-09", at = () => d.read().digests[0].status;
  saved(d.run(["save"], { digest: { week, changes: [{ metric: "orders", note: "" }] } }));
  assert.equal((await post("digest", { week, action: "sent" })).status, 409); assert.equal((await post("digest", { week, action: "asked" })).status, 200);
  assert.equal((await post("digest", { week, action: "sent" })).status, 200); assert.equal(at(), "sent"); assert.equal((await post("digest", { week, action: "reopen" })).status, 409);
});
test("the email names only files with lines in its two weeks", () => {
  const days = ["02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "15"], d = shop({ "s.csv": csv(PAY_HEAD, ...days.map((x, i) => paid1("ch_" + i, x, "20.00"))), "t.csv": csv(TILL_HEAD, "2026-01-05,10:00,Shop,1,Mugs,5.00,Card") });
  saved(d.run(["save"], { digest: { week: "2026-03-09", changes: [{ metric: "orders", note: "" }] } })); const t = d.run(["digest"]).text; assert.match(t, /the payments export you added/); assert.doesNotMatch(t, /till/);
});

test("no frame in the page may leave for another address", () => { assert.match(fs.readFileSync(path.join(SRC, "index.html"), "utf8"), /<meta http-equiv="Content-Security-Policy" content="frame-src 'none'" \/>/); });

const fresh = async () => { const d = shop({}), post = await server(d); return { d, post: (route, text) => post(route, text, true) }; };
test("a till export with a price for one piece counts the pieces, and a minus piece is a return", async () => {
  const till = 'date,time,ticket_number,article,Quantity,unit_price\n2026-03-10,08:38,150040.0,BAGUETTE,1.0,"0,90 €"\n2026-03-10,08:38,150040.0,CROISSANT,3.0,"1,20 €"\n2026-03-10,09:14,150041.0,BAGUETTE,-2.0,"0,90 €"\n';
  const s = await fresh(), d = s.d, q = (m) => s.post("peek?name=till.csv" + (m ? "&map=" + encodeURIComponent(JSON.stringify(m)) : ""), till);
  const g = (await q()).map; assert.deepEqual([g.date, g.amount, g.qty, g.id, g.name], ["date", "unit_price", "Quantity", "ticket_number", "article"]);
  const r = (await q({ ...g, kind: "store" })); assert.deepEqual([r.sum, r.counted, r.sign], [2.7, 3, "€"]);
  assert.equal((await s.post("file?name=till.csv&map=" + encodeURIComponent(JSON.stringify({ ...g, kind: "store" })), till)).status, 200);
  const n = d.run(["show"]).numbers; assert.deepEqual([n.revenue.week.cur, n.refunds.week.cur, n.orders.week.cur], [4.5, 1.8, 1]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(d.dir, "data/orders-1.json"), "utf8")).orders[0][1], 518);
});

test("one line for each item of an online order adds up to one order, and the owner is asked when it is not clear", async () => {
  const items = "Order,Date,Item,Price,Quantity,Status,Email\n#1001,2026-03-10,Mug,10.00,2,paid,a@example.com\n#1001,2026-03-10,Lamp,35.50,1,,\n#1002,2026-03-10,Mug,10.00,1,paid,b@example.com\n";
  const s = await fresh(), look = async (t, m) => (await s.post("peek?name=o.csv" + (m ? "&map=" + encodeURIComponent(JSON.stringify(m)) : ""), t)), g = (await look(items)).map;
  assert.deepEqual([g.qty, g.id], ["Quantity", "Order"]);
  const m = { ...g, kind: "stripe" }; assert.deepEqual([(await look(items, m)).sum, (await look(items, m)).counted], [65.5, 3]);
  const one = { ...m, qty: "" }, asked = await look(items, one); assert.match(asked.problem, /Say what one line is/); assert.equal(asked.several, true);
  assert.equal((await look(items, { ...one, each: "item" })).sum, 55.5); assert.equal((await look(items, { ...one, each: "order" })).sum, 20);
  assert.equal((await s.post("file?name=o.csv&map=" + encodeURIComponent(JSON.stringify(m)), items)).status, 200);
  const n = s.d.run(["show"]).numbers; assert.deepEqual([n.revenue.week.cur, n.orders.week.cur, n.new.week.cur], [65.5, 2, 2]);
});

test("Shopify's export of orders is read as it comes: the total stands on an order's first line", async () => {
  const t = "Name,Email,Financial Status,Paid at,Currency,Subtotal,Shipping,Taxes,Total,Created at,Lineitem quantity,Lineitem name,Lineitem price,Id\n#1001,a@example.com,paid,2026-03-10 09:00:00 -0500,CAD,40.00,5.00,2.00,47.00,2026-03-10 09:00:00 -0500,2,Mug,10.00,55\n#1001,a@example.com,,,,,,,,2026-03-10 09:00:00 -0500,1,Lamp,20.00,\n#1002,b@example.com,partially_refunded,2026-03-11 09:00:00 -0500,CAD,10.00,0.00,0.00,10.00,2026-03-11 09:00:00 -0500,1,Mug,10.00,56\n#1003,c@example.com,voided,,CAD,9.00,0.00,0.00,9.00,2026-03-11 10:00:00 -0500,1,Mug,9.00,57\n";
  const s = await fresh(), g = (await s.post("peek?name=orders.csv", t)).map; assert.deepEqual([g.amount, g.id, g.qty], ["Total", "Name", ""]);
  const r = (await s.post("peek?name=orders.csv&map=" + encodeURIComponent(JSON.stringify({ ...g, kind: "stripe" })), t)); assert.deepEqual([r.sum, r.counted, r.sign, r.left], [57, 2, "CA$", "1 counted once already, 1 failed or unpaid payment"]);
});

test("the owner names the currency when no line does, and a day the file says took 0 is a day", async () => {
  const t = "date,orders,revenue\n2026-03-01,1,100.00\n2026-03-08,2,70.00\n2026-03-09,0,0.00\n2026-03-10,0,0.00\n", s = await fresh(), at = (m) => "?name=day.csv&map=" + encodeURIComponent(JSON.stringify(m));
  const g = (await s.post("peek?name=day.csv", t)).map; assert.equal(g.id, "", "a count of orders is no order number");
  const m = { ...g, kind: "store", each: "total" }, r = (await s.post("peek" + at(m), t)); assert.deepEqual([r.cur, r.sign, r.counted, r.left], ["usd", "$", 4, ""]); assert.ok(r.curs.includes("pln"));
  assert.equal((await s.post("file" + at({ ...m, cur: "pln" }), t)).status, 200); const l = s.d.read(); assert.deepEqual([l.currency, l.asOf], ["pln", "2026-03-10"]);
  assert.equal((await s.post("peek?name=x.csv&map=" + encodeURIComponent(JSON.stringify({ ...m, cur: "eur" })), "date,orders,revenue\n2026-03-01,1,£100.00\n")).cur, "", "a line that names its own currency is not asked about");
});

test("a pile with photos, emails and orders of several products is read and said plainly", async () => {
  const head = "Name,Email,Financial Status,Paid at,Currency,Total,Created at,Lineitem quantity,Lineitem name,Refunded Amount", at = "2026-03-10 09:00:00 +0100";
  const orders = [head, `#2202,a@example.com,refunded,${at},EUR,47.00,${at},1,Mug,47.00`, `#2202,a@example.com,,,,,${at},1,Lamp,`, `#2203,b@example.com,paid,${at},EUR,10.00,${at},1,Mug,0.00`].join("\n") + "\n";
  const ads = "Campaign report\nDay,Campaign,Currency code,Cost,Clicks\n2026-03-10,Brand,EUR,5.00,3\nTotal: Campaigns, --,EUR,5.00,3\n";
  const d = shop({ "ads.csv": ads, "IMG_1.jpg": "x", "IMG_2.jpg": "x", "Fwd order.eml": "Record revenue of 25,000", "old.numbers": "x" }), post = await server(d), s = { d, post: (r, t) => post(r, t, true) };
  const g = (await s.post("peek?name=orders.csv", orders)).map; assert.equal((await s.post("file?name=orders.csv&map=" + encodeURIComponent(JSON.stringify({ ...g, kind: "stripe" })), orders)).status, 200);
  const show = d.run(["show"]), n = show.numbers, why = d.run(["build"]).problems.join("\n");
  assert.deepEqual([n.revenue.week.cur, n.orders.week.cur, n.return.week.cur], [57, 2, null]); assert.match(n.return.week.says, /which ad its buyer came from/);
  assert.match(why, /1 refund has no day/); assert.match(why, /Fwd order\.eml, IMG_1\.jpg, IMG_2\.jpg: photos, documents or emails/); assert.match(why, /old\.numbers: not a CSV file/); assert.doesNotMatch(why, /no amount/);
  assert.ok(JSON.parse(fs.readFileSync(path.join(d.dir, "data/orders-1.json"), "utf8")).lists.products.some((x) => x[1] === "Several products"));
  const note = (text) => d.run(["save"], { notes: [{ id: "note-1", metric: "revenue", period: "week", split: "store", seg: "online", text, rows: [{ file: "orders.csv", n: 2 }] }] });
  saved(note("Order #2202 is marked refunded with no day.")); refused(note("The files hold 3 orders for the day."), /count/);
});

test("each product of an order has that order, and a second payment is still no second order", async () => {
  const t = "Order,Date,Item,Price,Quantity,Status,Email\n#1001,2026-03-10,Mug,10.00,2,paid,a@example.com\n#1001,2026-03-10,Lamp,35.50,1,,\n#1002,2026-03-10,Mug,10.00,1,paid,b@example.com\n#1002,2026-03-11,Mug,5.00,1,paid,b@example.com\n";
  const s = await fresh(), g = (await s.post("peek?name=o.csv", t)).map; assert.equal((await s.post("file?name=o.csv&map=" + encodeURIComponent(JSON.stringify({ ...g, kind: "stripe" })), t)).status, 200);
  assert.equal(s.d.run(["show"]).numbers.orders.week.cur, 2);
  const p = JSON.parse(fs.readFileSync(path.join(s.d.dir, "data/orders-1.json"), "utf8")), kinds = p.orders.map((o) => [p.lists.products[o[3]][1], o[13] == null ? 1 : o[13]]);
  assert.deepEqual(kinds, [["Mug", 1], ["Lamp", 1], ["Mug", 1], ["Mug", 0]]);
});

test("a pending payment does not hide the paid one, and a refund's own date is read", async () => {
  const d = shop({}), add = await adding(d), m = { kind: "stripe", date: "Day", amount: "Money", status: "Status" };
  assert.equal((await add("a.csv", csv("Day,Money,Status", "2026-03-10,100.00,paid"), m)).status, 200); assert.equal((await add("b.csv", csv("Day,Money,Status", "2026-03-10,100.00,pending"), m)).status, 200);
  assert.equal(thisWeek(d).revenue, 100);
  const r = shop({}), addR = await adding(r); assert.equal((await addR("r.csv", csv("Day,Money,Status,Amount Refunded,Refunded date (UTC)", "2026-03-09,100.00,paid,20.00,2026-03-10 09:00:00"), m)).status, 200);
  assert.equal(thisWeek(r).refunds, 20); assert.doesNotMatch(r.run(["build"]).problems.join(), /has no day/);
});

test("one more of the same item, rung up after another receipt, counts; semicolons in quotes part no columns", () => {
  const cup = "2026-03-10,10:00,Shop,1,Coffee,5.00,Card", cake = "2026-03-10,10:05,Shop,2,Cake,7.00,Card";
  assert.equal(thisWeek(shop({ "t.csv": csv(TILL_HEAD, cup, cake, cup) })).revenue, 17);
  assert.equal(thisWeek(shop({ "t.csv": csv(TILL_HEAD, cup, cake, cup, cake) })).revenue, 12);
  assert.equal(thisWeek(shop({ "t.csv": csv(TILL_HEAD, '2026-03-10,10:00,Shop,1,"Tea;Coffee;Cakes;Bread;Mugs;Lamps;Bags;Gifts;Cards",10.00,Card') })).revenue, 10);
});

test("a till that took 0 every day has days, and the first covered day is where the page starts", async () => {
  const day = (n, v) => `2026-03-${String(n).padStart(2, "0")},${v}`, m = { kind: "store", date: "Day", amount: "Money", each: "total" }, pack = (d) => JSON.parse(fs.readFileSync(path.join(d.dir, "data/orders-1.json"), "utf8"));
  const z = shop({}), addZ = await adding(z); assert.equal((await addZ("z.csv", csv("Day,Money", day(8, "0.00"), day(9, "0.00"), day(10, "0.00")), m)).status, 200);
  assert.equal(z.read().asOf, "2026-03-10"); assert.equal(thisWeek(z).revenue, 0); assert.equal(pack(z).orders.length, 0);
  const s = shop({}), addS = await adding(s); assert.equal((await addS("s.csv", csv("Day,Money", ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => day(n, "0.00")), day(10, "100.00")), m)).status, 200);
  assert.equal(pack(s).first, 74);
});

test("store sales keep their status: pending and voided orders are no sales, and a refund with no day is said", async () => {
  const head = "Name,Email,Financial Status,Paid at,Currency,Total,Created at,Lineitem quantity,Lineitem name,Refunded Amount", at = "2026-03-10 09:00:00 +0100", row = (no, st, v, back = "0.00") => `#${no},a@example.com,${st},${at},EUR,${v},${at},1,Cake,${back}`;
  const t = [head, row(1, "paid", "20.00"), `#1,a@example.com,,,,,${at},2,Tea,`, row(2, "pending", "65.40"), `#2,a@example.com,,,,,${at},1,Tea,`, row(3, "voided", "88.90"), row(4, "refunded", "47.00", "47.00")].join("\n") + "\n";
  const s = await fresh(), g = (await s.post("peek?name=o.csv", t)).map; assert.equal(g.status, "Financial Status");
  const r = await s.post("peek?name=o.csv&map=" + encodeURIComponent(JSON.stringify({ ...g, kind: "store" })), t); assert.deepEqual([r.sum, r.counted, r.undated, r.left], [67, 2, 1, "1 counted once already, 3 failed or unpaid payments"]);
  assert.equal((await s.post("file?name=o.csv&map=" + encodeURIComponent(JSON.stringify({ ...g, kind: "store" })), t)).status, 200);
  const n = s.d.run(["show"]).numbers; assert.deepEqual([n.revenue.week.cur, n.orders.week.cur, n.refunds.week.cur], [67, 2, 0]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(s.d.dir, "data/orders-1.json"), "utf8")).undated, [1, 47]);
  const till = await fresh(), closed = "Day,Money,Status,Refunded Amount,Refunded at\n2026-03-09,10.00,closed,4.00,2026-03-10\n"; assert.equal((await till.post("file?name=c.csv&map=" + encodeURIComponent(JSON.stringify({ kind: "store", date: "Day", amount: "Money", status: "Status", each: "sale" })), closed)).status, 200);
  const c = till.d.run(["show"]).numbers; assert.deepEqual([c.revenue.week.cur, c.refunds.week.cur], [10, 4], "a till's own word for a sale is a sale");
});

test("a file that is none of these is left out, said, and can be changed back", async () => {
  const bank = "Date;Label;Amount\n2026-03-10;Card;12.00\n", d = shop({ "s.csv": csv(PAY_HEAD, paid1("ch_1", "10", "20.00")), "bank.csv": bank }), post = await server(d), of = () => d.read().sources.find((x) => x.file === "bank.csv");
  d.run(["build"]); assert.match(d.run(["build"]).problems.join(), /bank\.csv: not a/);
  const seen = await post("peek", { file: "bank.csv", map: { kind: "none" } }); assert.deepEqual([seen.out, seen.kind, seen.problem], [true, null, ""]);
  assert.equal((await post("map", { file: "bank.csv", map: { kind: "none" } })).status, 200); assert.deepEqual([of().out, of().kind], [true, null]);
  assert.doesNotMatch(d.run(["build"]).problems.join(), /bank\.csv/); assert.equal(thisWeek(d).revenue, 20);
  const back = await post("peek", { file: "bank.csv" }); assert.deepEqual([back.map.kind, back.map.date, back.map.amount], ["none", "Date", "Amount"]);
  assert.equal((await post("map", { file: "bank.csv", map: { ...back.map, kind: "store", each: "sale" } })).status, 200); assert.equal(thisWeek(d).revenue, 32);
  assert.notEqual((await post("file?name=x.csv&map=" + encodeURIComponent(JSON.stringify({ kind: "none" })), bank, true)).status, 200);
});
