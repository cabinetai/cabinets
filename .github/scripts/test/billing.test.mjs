// Money Drawer's helper (billing/billing/money.mjs) and page server, each run the way Cabinet runs them, on a copy.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fork, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../billing/billing");
const dirs = [], kids = [];
after(() => { kids.forEach((k) => k.kill()); dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })); });
const p2 = (n) => String(n).padStart(2, "0");
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };

function shop() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "billing-")), dir = path.join(root, "billing"); dirs.push(root);
  fs.cpSync(SRC, dir, { recursive: true, filter: (f) => path.basename(f) !== "data" });
  fs.mkdirSync(path.join(root, "incoming/mail"), { recursive: true });
  fs.writeFileSync(path.join(root, "incoming/mail/tom.md"), "I accept your quote. $1,850.00 for the subpanel and $175.00 for the permit.");
  const run = (...args) => { const r = spawnSync("node", ["billing/money.mjs", ...args], { cwd: root, encoding: "utf8" }); return { ok: r.status === 0, text: r.stdout + r.stderr }; };
  const give = (cmd, value) => { fs.writeFileSync(path.join(root, "in.json"), JSON.stringify(value)); return run(cmd, "@in.json"); };
  return { root, dir, run, give, list: () => JSON.parse(fs.readFileSync(path.join(dir, "data/latest.json"), "utf8")) };
}
async function serve(s, role = "owner") {
  const kid = fork(path.join(s.dir, "server/main.mjs"), { stdio: ["ignore", "ignore", "inherit", "ipc"], env: { ...process.env, CABINET_APP_DIR: s.dir, CABINET_APP_TOKEN: "t" } }); kids.push(kid);
  const port = await new Promise((r) => kid.on("message", (m) => m.type === "ready" && r(m.port)));
  return async (route, body, as = role) => {
    const r = await fetch(`http://127.0.0.1:${port}/${route}`, { method: "POST", headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Dana", role: as })) }, body: Buffer.isBuffer(body) ? body : JSON.stringify(body) });
    return { code: r.status, ...(await r.json()) };
  };
}
const JOB = { client: "Tom Becker", on: day(-5), what: "Garage subpanel", calendar: { title: "Becker garage" }, lines: [{ description: "Subpanel", amount: 1850 }, { description: "Permit", amount: 175 }], price: { path: "incoming/mail/tom.md", quote: "$1,850.00 for the subpanel and $175.00 for the permit" } };

test("a finished job needs proof it was done, and a price needs the line that states it", () => {
  const s = shop();
  assert.match(s.give("jobs", [{ ...JOB, price: undefined }]).text, /a price needs the line/);
  assert.match(s.give("jobs", [{ ...JOB, lines: [{ description: "Subpanel", amount: 850 }] }]).text, /does not show 850/);
  assert.match(s.give("jobs", [{ ...JOB, calendar: undefined }]).text, /say where it shows/);
  assert.equal(s.give("jobs", [{ ...JOB, on: day(2) }]).ok, false);
  assert.ok(s.give("jobs", [JOB]).ok);
  assert.equal(s.list().jobs[0].amount, 2025);
});

test("a job is refused when an invoice sent after it may be for it", () => {
  const s = shop();
  assert.ok(s.give("add", [{ number: "INV-2", client: "Tom Becker", amount: 100, currency: "USD", issued: day(-2), due: day(20), source: "gmail", ref: "m" }]).ok);
  assert.match(s.give("jobs", [JOB]).text, /INV-2/);
  assert.ok(s.give("jobs", [{ ...JOB, checked: "INV-2 is for the roof" }]).ok);
});

test("invoicing one job leaves the same client's other job on the list, and what the owner answered stays", async () => {
  const s = shop(), post = await serve(s);
  s.give("jobs", [JOB, { client: "Tom Becker", on: day(-2), what: "Attic fan", calendar: { title: "Becker attic" } }]);
  const [first, second] = s.list().jobs;
  const made = await post("job-invoice", { id: first.id });
  assert.equal(made.code, 200);
  assert.deepEqual(s.list().jobs.map((j) => j.state).sort(), ["drafted", "open"]);
  assert.equal((await post("job-invoice", { id: first.id })).code, 409);
  assert.equal((await post("job-answer", { id: second.id, how: "not" })).code, 200);
  assert.match(s.give("jobs", [{ ...JOB, id: second.id }]).text, /kept/);
  assert.ok(s.run("invoice-sent", made.draft).ok);
  assert.equal(s.list().invoices[0].state, "notdue");
});

test("two different jobs, bills or receipts never overwrite each other, and reading one again adds nothing", () => {
  const s = shop(), job = (client, title) => ({ client, on: day(-3), what: title, calendar: { title } });
  // Names with no Latin letters used to give both jobs the same id, so the second replaced the first.
  const jobs = [job("王秀英", "Lights"), job("李小龙", "Fan"), job("Halden Cafe", "Oven circuit"), job("Halden Cafe", "Sign light")];
  assert.ok(s.give("jobs", jobs).ok);
  assert.deepEqual(s.list().jobs.map((j) => j.what).sort(), ["Fan", "Lights", "Oven circuit", "Sign light"]);
  assert.ok(s.give("jobs", [...jobs, { ...jobs[2], what: "Oven circuit, kitchen" }]).ok);
  assert.equal(s.list().jobs.length, 4);
  fs.writeFileSync(path.join(s.root, "incoming/mail/a.md"), "Paid 12.40 for diesel. Paid 12.10 for coffee. Total due 90.00.");
  fs.writeFileSync(path.join(s.root, "incoming/mail/b.md"), "Total due 45.00.");
  const got = (vendor, amount, quote) => ({ vendor, amount, currency: "USD", date: day(-1), category: "other", source: "file", path: "incoming/mail/a.md", quote });
  const receipts = [got("王记", 12.4, "Paid 12.40 for diesel."), got("李记", 12.1, "Paid 12.10 for coffee."), got("Shell", 12.4, "Paid 12.40 for diesel."), got("Shell", 12.1, "Paid 12.10 for coffee.")];
  for (let i = 0; i < 2; i++) assert.ok(s.give("receipts", receipts).ok);
  assert.equal(s.list().receipts.length, 4);
  const bill = (amount, file) => ({ vendor: "Graybar", amount, currency: "USD", due: day(9), category: "materials", source: "file", path: `incoming/mail/${file}.md`, quote: `Total due ${amount.toFixed(2)}.` });
  for (let i = 0; i < 2; i++) assert.ok(s.give("bills", [bill(90, "a"), bill(45, "b")]).ok);
  assert.deepEqual(s.list().bills.map((b) => b.amount).sort(), [45, 90]);
});

test("the page's server keeps changes made at the same moment and refuses what it should", async () => {
  const s = shop(), post = await serve(s);
  await Promise.all([1, 2, 3, 4, 5].map((n) => post("draft-invoice", { client: "C" + n, lines: [{ description: "Work", amount: n }] })));
  assert.equal(new Set(s.list().drafts.map((d) => d.number)).size, 5);
  assert.equal((await post("paid", { id: "nope" })).code, 404);
  assert.equal((await post("constructor", {})).code, 404);
  assert.equal((await post("draft-invoice", { client: "A", lines: [{ description: "x", amount: "-5" }] })).code, 400);
  assert.equal((await post("tax-rate", { rate: 20 }, "viewer")).code, 403);
  assert.equal((await post("photo", Buffer.from("<svg>"))).code, 400);
  const photo = await post("photo", Buffer.from([255, 216, 255, 224]));
  assert.match(s.run("photos").text, new RegExp(photo.photo));
});

test("a QuickBooks report with its title lines above the headings is read, payments and totals left out", () => {
  const s = shop();
  fs.writeFileSync(path.join(s.root, "incoming/qb.csv"), `Brightwater Plumbing LLC\nTransaction List by Customer\n"October 1 - December 31, 2026"\n\nDate,Transaction Type,Num,Name,Memo/Description,Due Date,Amount,Open Balance\n10/14/2026,Invoice,1041,Harbor Dental,Rough-in,11/13/2026,"3,480.00","3,480.00"\n11/02/2026,Invoice,1043,Cedar HOA,Riser,12/02/2026,"7,250.00","2,250.00"\n11/20/2026,Payment,ck 2207,Cedar HOA,deposit,,"-5,000.00",0.00\nTOTAL,,,,,,"5,730.00","5,730.00"\n`);
  assert.match(s.run("import", "incoming/qb.csv").text, /does not say its currency/);
  assert.deepEqual(s.list().files.map((f) => f.state), ["new", "currency"], "the page can say that it waits");
  assert.ok(s.run("business", "--currency", "USD").ok);
  assert.deepEqual(s.list().invoices.map((x) => [x.number, x.owed]).sort(), [["1041", 3480], ["1043", 2250]], "it is read as soon as the currency is known");
  assert.equal(s.list().invoices.find((x) => x.number === "1043").payments[0].on, "2026-11-20", "on the day of its payment row");
  assert.deepEqual(s.list().files.map((f) => f.path), ["incoming/mail/tom.md"]);
});

test("an export with no currency takes the one the other papers are in, never one of two", () => {
  const csv = "Invoice Number,Customer,Due Date,Total\n7,Anna,2026-12-20,100.00\n", s = shop(), t = shop(), inv = (number, currency) => ({ number, client: "C" + number, amount: 50, currency, due: "2026-12-10" });
  for (const x of [s, t]) { fs.writeFileSync(path.join(x.root, "incoming/a.csv"), csv); assert.equal(x.run("import", "incoming/a.csv").ok, false); }
  assert.ok(s.give("add", [inv("1", "EUR")]).ok);
  assert.equal(s.list().invoices.find((x) => x.number === "7").currency, "EUR");
  assert.ok(t.give("add", [inv("1", "EUR"), inv("2", "USD")]).ok);
  assert.equal(t.list().invoices.length, 2); assert.equal(t.list().files.find((f) => f.path.endsWith("a.csv")).state, "currency");
});

test("a file added on the page lands in incoming, and what is not counted is named until the owner answers", async () => {
  const s = shop(), call = await serve(s), csv = Buffer.from("Invoice Number,Customer,Due Date,Total\n7,Anna,04/12/2026,100.00\n8,Ben,05/11/2026,\n");
  fs.rmSync(path.join(s.root, "incoming/mail/tom.md"));
  assert.equal((await call("file?name=a.csv", csv, "viewer")).code, 403);
  assert.equal((await call("file?name=" + encodeURIComponent("../../billing/data/a.csv"), csv)).file, "incoming/a.csv");
  assert.equal((await call("file?name=a.csv", csv)).same, true);
  assert.equal((await call("file?name=a.csv", Buffer.from("x,y\n1,2"))).file, "incoming/a (2).csv");
  assert.equal((await call("file?name=b.pdf", Buffer.from("no pdf"))).code, 415);
  assert.equal((await call("file-skip", { path: "incoming/a (2).csv" })).latest.files.length, 1);
  assert.equal(s.run("import", "incoming/a.csv").ok, false);
  const asked = await call("read-file", { path: "incoming/a.csv", currency: "EUR" });
  assert.equal(asked.latest.files[0].state, "dates");
  const read = await call("read-file", { path: "incoming/a.csv", dates: "dmy" });
  assert.deepEqual(read.latest.invoices.map((x) => [x.number, x.due, x.currency]), [["7", "2026-12-04", "EUR"]]);
  assert.match(read.latest.files[0].why, /8.*no amount/);
  assert.equal((await call("file-skip", { path: "../billing/money.mjs" })).code, 404);
});

test("a file in incoming is recorded or set aside with a reason before the morning check is done", () => {
  const s = shop(), done = (...a) => spawnSync("node", ["billing/progress.mjs", "done", ...a], { cwd: s.root, encoding: "utf8" });
  spawnSync("node", ["billing/progress.mjs", "start"], { cwd: s.root });
  fs.writeFileSync(path.join(s.root, "incoming/fuel.jpg"), "x"); fs.writeFileSync(path.join(s.root, "incoming/fuel.txt"), "Harbor Fuel\nTOTAL $71.36");
  fs.writeFileSync(path.join(s.root, "incoming/bank.csv"), "a,b\n1,2\n");
  assert.equal(done().status, 1);
  assert.ok(s.give("receipts", [{ vendor: "Harbor Fuel", amount: 71.36, currency: "USD", date: day(-3), category: "fuel", path: "incoming/fuel.txt", quote: "TOTAL $71.36" }]).ok);
  assert.doesNotMatch(s.run("files").text, /fuel/);
  assert.equal(s.run("file-done", "incoming/bank.csv").ok, false);
  assert.ok(s.run("file-done", "incoming/bank.csv", "bank export, nothing new").ok);
  assert.ok(s.run("file-done", "incoming/mail/tom.md", "a quote").ok);
  assert.equal(done().status, 0);
  fs.appendFileSync(path.join(s.root, "incoming/bank.csv"), "3,4\n");
  assert.match(s.run("files").text, /bank\.csv/);
});

test("two bills for the same amount on the same day with their own numbers are two", () => {
  const s = shop(), bill = (number) => ({ vendor: "HomeCorp", number, amount: 2075, currency: "USD", due: day(5), category: "rent", path: "incoming/two.md", quote: "Total $2,075.00" });
  fs.writeFileSync(path.join(s.root, "incoming/two.md"), "Invoice 7704\nTotal $2,075.00\nInvoice 7705\nTotal $2,075.00");
  assert.ok(s.give("bills", [bill("7704"), bill("7705")]).ok); assert.ok(s.give("bills", [bill("7704"), bill("7705")]).ok);
  assert.equal(s.list().bills.length, 2); assert.ok(s.list().bills.every((b) => !b.twin));
  const t = shop(); fs.copyFileSync(path.join(s.root, "incoming/two.md"), path.join(t.root, "incoming/two.md"));
  assert.match(t.give("bills", [bill(), bill()]).text, /kept one/);
});

test("a job is on the day its calendar entry says, and a cancelled one is no job", () => {
  const s = shop(), stamp = (n) => day(n).replace(/-/g, ""), entry = (title, n, more = "") => `BEGIN:VEVENT\r\nDTSTART;TZID=America/New_York:${stamp(n)}T110000\r\nDTEND;TZID=America/New_York:${stamp(n)}T123000\r\nSUMMARY:${title}\r\n${more}END:VEVENT\r\n`;
  fs.writeFileSync(path.join(s.root, "incoming/cal.ics"), "BEGIN:VCALENDAR\r\n" + entry("Abbott\\, drain", -4) + entry("Sandoval", -8, "STATUS:CANCELLED\r\n") + "END:VCALENDAR\r\n");
  const job = (client, title, n) => ({ client, what: "Drain", on: day(n), calendar: { title } });
  assert.match(s.give("jobs", [job("Abbott", "Abbott, drain", -2)]).text, new RegExp(`on ${day(-4)}, not on`));
  assert.match(s.give("jobs", [job("Sandoval", "Sandoval", -8)]).text, /cancelled/);
  assert.ok(s.give("jobs", [job("Abbott", "Abbott, drain", -4)]).ok);
});
