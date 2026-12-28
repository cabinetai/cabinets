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
const FAIR = "Day;Thing;Money in\n2026-03-10;Fair;120,50\n2026-03-11;Fair;80,00\n", FAIR_MAP = { kind: "store", date: "Day", amount: "Money in", name: "Thing" };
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
const saved = (r) => { assert.ok(r.ok, JSON.stringify(r)); return r; };
const refused = (r, why) => { assert.equal(r.ok, false); assert.match(JSON.stringify(r), why); };
async function server(d, role = "owner") {
  const kid = fork(path.join(d.dir, "server/main.mjs"), { env: { ...d.env, CABINET_APP_TOKEN: "t", CABINET_APP_PATH: "numbers" } }); kids.push(kid);
  const port = await new Promise((ready) => kid.on("message", (m) => m.type === "ready" && ready(m.port)));
  return async (route, body, raw) => { const r = await fetch(`http://127.0.0.1:${port}/${route}`, { method: body === undefined ? "GET" : "POST", headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Yael", role })) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) }); return { status: r.status, ...(await r.json()) }; };
}

test("counts each payment once, leaves failed ones out and dates a refund on its own day", () => {
  const s = saved(shop().run(["show"])), n = s.numbers;
  assert.deepEqual(n.revenue.week.slice(0, 2), [1100.5, 100]); // Mar 4 to 10 against the week before
  assert.equal(n.refunds.week[0], 40);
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

test("a damaged file is never written over", async () => {
  const d = shop(), post = await server(d); fs.writeFileSync(d.file, "{broken");
  assert.equal((await post("goal", { metric: "revenue", target: 5 })).status, 409); assert.equal(d.run(["build"]).ok, false);
  assert.equal(fs.readFileSync(d.file, "utf8"), "{broken");
});

test("the page is one file: it loads nothing beside it", () => {
  const html = fs.readFileSync(path.join(SRC, "index.html"), "utf8");
  assert.equal((html.match(/<script[^>]+src=|<img[^>]+src="[^"'d]|<link[^>]+href=|https?:\/\/(?!www\.w3\.org)/) || [null])[0], null);
});
