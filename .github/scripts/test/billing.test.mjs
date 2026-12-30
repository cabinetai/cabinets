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
