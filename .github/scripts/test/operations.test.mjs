// The Operations template's helper (operations/ops/ops.mjs) and page server, each run the way Cabinet runs them, on a copy.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, fork, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../operations/ops");
const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const CLAUSE = "Either party may end this agreement by written notice given at least sixty (60) days before the renewal date.";
const RULES = [{ id: "buy", kind: "purchase", from: 0, approver: "You" }, { id: "buy-big", kind: "purchase", from: 1000, approver: "Grace Kim" }, { id: "soft", kind: "software", from: 0, approver: "Tom Reed" }];
const REQUEST = { id: "chairs", who: "Ann Lee", via: "slack", asked: "2026-01-05T09:00:00Z", kind: "purchase", text: "Two chairs", cost: 400 };
const VENDOR = { id: "clean-co", name: "Clean Co", supplies: "Cleaning", contact: "hello@example.com" };
const CONTRACT = { id: "cleaning", name: "Cleaning", what: "contract", renews: "2099-05-31", notice: "3 months", owner: "Ann Lee", file: "contracts/cleaning.md", vendor: "clean-co", clause: { words: CLAUSE } };
const LIST = { id: "month-end", title: "Month-end", kind: "month-end", due: "2099-01-31", items: [{ id: "petty", text: "Count petty cash" }, { id: "bills", text: "Send the bills on" }] };
const INCIDENT = { id: "leak", title: "Leak in the kitchen", day: "2026-01-04", followups: [{ id: "plumber", text: "Book a plumber", owner: "Ann Lee" }] };
const BILL = { id: "inv-1", vendor: "clean-co", what: "Invoice 1", amount: 320.5, due: "2099-01-10" };

function desk(first) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "operations-")), dir = path.join(root, "ops"); dirs.push(root);
  fs.cpSync(SRC, dir, { recursive: true, filter: (f) => path.basename(f) !== "data" });
  fs.mkdirSync(path.join(root, "contracts")); fs.writeFileSync(path.join(root, "contracts/cleaning.md"), `Agreement\n\n${CLAUSE}\n`);
  const env = { ...process.env, CABINET_APP_DIR: dir }, file = path.join(dir, "data/latest.json");
  const arg = (json) => { const f = path.join(root, `in-${Math.random()}.json`); fs.writeFileSync(f, JSON.stringify(json)); return "@" + f; };
  const run = (cmd, json) => { const r = spawnSync(process.execPath, [path.join(dir, "ops.mjs"), ...cmd, ...(json ? [arg(json)] : [])], { env, encoding: "utf8" }); return JSON.parse(r.stdout || JSON.stringify({ ok: false, error: r.stderr })); };
  const later = (cmd, json) => new Promise((done) => execFile(process.execPath, [path.join(dir, "ops.mjs"), ...cmd, arg(json)], { env }, (e, out) => done(JSON.parse(out))));
  const d = { root, dir, env, file, run, later, read: () => JSON.parse(fs.readFileSync(file, "utf8")) };
  if (first) saved(run(["save"], first));
  return d;
}
const saved = (r) => { assert.ok(r.ok, JSON.stringify(r)); return r; };
const refused = (r, why) => { assert.equal(r.ok, false); assert.match(JSON.stringify(r), why); };
const all = () => desk({ company: "Pine Group", rules: RULES, requests: [REQUEST], vendors: [VENDOR], contracts: [CONTRACT], checklists: [LIST], incidents: [INCIDENT], bills: [BILL] });

async function server(d) {
  const kid = fork(path.join(d.dir, "server/main.mjs"), { env: { ...d.env, CABINET_APP_TOKEN: "t", CABINET_APP_PATH: "ops" } });
  const port = await new Promise((ready) => kid.on("message", (m) => m.type === "ready" && ready(m.port)));
  const post = async (route, body, role = "owner") => {
    const r = await fetch(`http://127.0.0.1:${port}/${route}`, { method: "POST", headers: { "content-type": "application/json", "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Lee", role })) }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  return { post, close: () => kid.kill() };
}

test("the rule table names the approver by kind and cost", () => {
  const d = all();
  assert.equal(d.run(["route", "purchase", "999"]).approver, "You");
  assert.equal(d.run(["route", "purchase", "1000"]).approver, "Grace Kim");
  refused(d.run(["route", "facilities"]), /No rule says/);
  refused(d.run(["save"], { rules: [{ id: "vip", kind: "any", from: 0, approver: "You", who: "Ann Lee" }] }), /never by who asked/);
});

test("the notice date is worked out, and a clause must be word for word in the contract", () => {
  const d = all(), c = d.read().contracts[0];
  assert.equal(c.deadline, "2099-02-28"); assert.equal(c.clauseState, "ok");
  refused(d.run(["save"], { contracts: [{ ...CONTRACT, deadline: "2099-01-01" }] }), /worked out/);
  refused(d.run(["save"], { contracts: [{ ...CONTRACT, clause: { words: CLAUSE.replace("sixty (60)", "thirty (30)") } }] }), /word for word/);
  refused(d.run(["save"], { contracts: [{ ...CONTRACT, file: "../outside.md" }] }), /not in this cabinet/);
});

test("what the team did on the page stays, whatever the agent saves later", async () => {
  const d = all(), s = await server(d);
  try {
    for (const [route, body] of [["request", { id: "chairs", action: "yes" }], ["tick", { checklist: "month-end", item: "petty" }], ["followup", { incident: "leak", id: "plumber", note: "Booked" }], ["bill", { id: "inv-1" }], ["contract", { id: "cleaning", choice: "keep" }], ["contract", { id: "cleaning", notice: "2099-02-01" }], ["rule", { id: "soft", approver: "Lee Park" }]]) assert.equal((await s.post(route, body)).status, 200, route);
  } finally { s.close(); }
  saved(d.run(["save"], { rules: RULES, requests: [{ ...REQUEST, text: "Nine chairs", status: "new" }], contracts: [CONTRACT], checklists: [LIST], incidents: [INCIDENT], bills: [BILL] }));
  const z = d.read();
  assert.equal(z.requests[0].status, "approved"); assert.equal(z.requests[0].text, "Two chairs");
  assert.equal(z.checklists[0].items[0].by, "Lee"); assert.equal(z.incidents[0].followups[0].note, "Booked"); assert.ok(z.bills[0].paid);
  assert.equal(z.contracts[0].note.choice, "keep"); assert.equal(z.contracts[0].deadline, "2099-02-01"); assert.equal(z.rules.find((r) => r.id === "soft").approver, "Lee Park");
  // A new term starts clean.
  saved(d.run(["save"], { contracts: [{ ...CONTRACT, renews: "2100-05-31" }] }));
  assert.equal(d.read().contracts[0].note, undefined); assert.equal(d.read().contracts[0].deadline, "2100-02-28");
});

test("the agent cannot answer for the team, tick a step or mark a bill paid", () => {
  const d = desk({ rules: RULES, vendors: [VENDOR], requests: [{ ...REQUEST, status: "approved", approver: "You" }], checklists: [{ ...LIST, items: [{ id: "petty", text: "Count", done: true }] }], bills: [{ ...BILL, paid: { by: "bot" } }] }), z = d.read();
  assert.equal(z.requests[0].status, "new"); assert.equal(z.requests[0].approver, undefined); assert.equal(z.checklists[0].items[0].done, undefined); assert.equal(z.bills[0].paid, undefined);
  refused(d.run(["decided", "chairs", "approved"]), /Only a request the team sent on/);
});

test("an approver's answer is kept with their words, and undo stops once something changed", async () => {
  const d = all(), s = await server(d);
  try {
    saved(d.run(["save"], { requests: [{ ...REQUEST, id: "desks", cost: 2000 }] }));
    const sent = await s.post("request", { id: "desks", action: "yes" });
    assert.equal(d.read().requests.find((q) => q.id === "desks").approver, "Grace Kim");
    refused(d.run(["decided", "desks", "approved", "Tom Reed", "Fine"]), /is with Grace Kim/);
    saved(d.run(["decided", "desks", "declined", "Grace Kim", "Not this quarter"]));
    assert.equal((await s.post("undo", { was: sent.undo })).status, 409);
    const q = d.read().requests.find((x) => x.id === "desks"); assert.equal(q.status, "declined"); assert.equal(q.reply, "Not this quarter");
    const ok = await s.post("bill", { id: "inv-1" }); assert.equal((await s.post("undo", { was: ok.undo })).status, 200); assert.equal(d.read().bills[0].paid, undefined);
  } finally { s.close(); }
});

test("a viewer changes nothing, and the example never lands on the team's own desk", async () => {
  const d = all(), was = fs.readFileSync(d.file, "utf8"), s = await server(d);
  try {
    assert.equal((await s.post("bill", { id: "inv-1" }, "viewer")).status, 403);
    const r = await s.post("bill", { id: "inv-1", example: true }); assert.equal(r.status, 409); assert.equal(r.code, "own-desk");
    assert.equal(fs.readFileSync(d.file, "utf8"), was);
  } finally { s.close(); }
});

test("a damaged desk is never replaced", async () => {
  const d = all(); fs.writeFileSync(d.file, '{"requests":[{');
  const s = await server(d);
  try { refused(d.run(["save"], { requests: [REQUEST] }), /could not be read/); assert.equal((await s.post("bill", { id: "inv-1" })).status, 409); } finally { s.close(); }
  assert.equal(fs.readFileSync(d.file, "utf8"), '{"requests":[{');
});

test("saves at the same moment all land", async () => {
  const d = all(), ids = Array.from({ length: 12 }, (_, i) => `ask-${i}00`);
  (await Promise.all(ids.map((id) => d.later(["save"], { requests: [{ ...REQUEST, id }] })))).forEach(saved);
  assert.deepEqual(ids.filter((id) => !d.read().requests.some((q) => q.id === id)), []);
});

test("own drops every example item and keeps a rule the team typed", () => {
  const d = desk({ company: "Oak [DEMO]", rules: RULES, requests: [REQUEST], vendors: [VENDOR] }), z = d.read();
  z.rules[2].hand = { by: "Lee", on: "2026-01-05" }; fs.writeFileSync(d.file, JSON.stringify(z));
  assert.deepEqual(saved(d.run(["own", "Pine Group"])).kept, ["soft"]);
  assert.equal(d.read().requests.length + d.read().vendors.length, 0); assert.equal(d.read().company, "Pine Group");
});

const DAY = (n) => new Date(Date.now() + n * 864e5).toISOString();
const edit = (d, change) => { const z = d.read(); change(z); fs.writeFileSync(d.file, JSON.stringify(z)); };

test("a notice stays open until the team says it went out", async () => {
  const d = all(), s = await server(d), note = () => d.read().contracts[0].note;
  try {
    const seen = { renews: CONTRACT.renews };
    assert.equal((await s.post("contract", { id: "cleaning", choice: "cancel", pending: true, out: "We do not renew.", seen })).status, 200);
    assert.equal(note().pending, true); assert.equal(note().out, "We do not renew.");
    saved(d.run(["save"], { contracts: [CONTRACT] })); assert.equal(note().pending, true);
    assert.equal((await s.post("contract", { id: "cleaning", sent: true, seen })).status, 200);
    assert.equal(note().pending, undefined); assert.equal(note().choice, "cancel");
    await s.post("contract", { id: "cleaning", choice: "cancel", pending: true, seen });
    assert.equal((await s.post("contract", { id: "cleaning", clear: true, seen })).status, 200); assert.equal(note(), undefined);
  } finally { s.close(); }
});

test("a message is remembered until it reached the chat, and undo forgets it", async () => {
  const d = all(), s = await server(d), tell = { id: "t-1", label: "Two chairs", text: "Send this message" };
  try {
    const r = await s.post("request", { id: "chairs", action: "no", out: "No", tell });
    assert.equal(d.read().unsent[0].text, "Send this message"); saved(d.run(["save"], { bills: [BILL] })); assert.equal(d.read().unsent.length, 1);
    assert.equal((await s.post("undo", { was: r.undo, tell: "t-1" })).status, 200); assert.equal(d.read().unsent.length, 0); assert.equal(d.read().requests[0].status, "new");
    await s.post("request", { id: "chairs", action: "no", out: "No", tell }); await s.post("sent", { id: "t-1" }); assert.equal(d.read().unsent.length, 0);
  } finally { s.close(); }
});

test("a press on something that changed since is refused, one or many", async () => {
  const d = all(), s = await server(d), seen = { text: "Two chairs", cost: 400 };
  try {
    saved(d.run(["save"], { requests: [{ ...REQUEST, cost: 2000 }, { ...REQUEST, id: "lamp", text: "A lamp", cost: 20 }] }));
    const was = fs.readFileSync(d.file, "utf8");
    for (const [route, body] of [["request", { id: "chairs", action: "yes", seen, to: "You" }], ["request", { id: "chairs", action: "yes", to: "You" }], ["bulk", { items: [{ id: "lamp", to: "You" }, { id: "chairs", seen, to: "You" }] }], ["bulk", { items: [{ id: "lamp", to: "You" }, { id: "gone" }] }], ["contract", { id: "cleaning", choice: "keep", seen: { renews: "2098-05-31" } }], ["bill", { id: "inv-1", seen: { amount: 1 } }]]) {
      const r = await s.post(route, body); assert.equal(r.status, 409, route); assert.equal(r.code, "stale", route);
    }
    assert.equal(fs.readFileSync(d.file, "utf8"), was);
    assert.equal((await s.post("bulk", { items: [{ id: "lamp", to: "You" }, { id: "chairs", seen: { cost: 2000 }, to: "Grace Kim" }] })).status, 200);
  } finally { s.close(); }
});

test("finished work is kept from the day it finished, and an old file never opens it again", async () => {
  const d = all(), s = await server(d);
  try {
    edit(d, (z) => Object.assign(z.requests[0], { status: "ordered", approver: "You", doneOn: DAY(-90), orderedOn: DAY(-80) }));
    const r = await s.post("request", { id: "chairs", action: "here" }); assert.equal(d.read().requests.length, 1);
    assert.equal((await s.post("undo", { was: r.undo })).status, 200); await s.post("request", { id: "chairs", action: "here" });
  } finally { s.close(); }
  edit(d, (z) => { z.requests[0].hereOn = DAY(-70); Object.assign(z.incidents[0].followups[0], { done: true, on: DAY(-70).slice(0, 10) }); z.bills[0].paid = { on: DAY(-70).slice(0, 10), by: "Lee" }; });
  const again = { requests: [REQUEST], incidents: [INCIDENT], bills: [BILL] };
  for (let n = 0; n < 2; n++) saved(d.run(["save"], again));
  const z = d.read(); assert.equal(z.requests.length + z.incidents.length + z.bills.length, 0);
});

test("a later ask with an old id is pointed out, and gets in with its own", async () => {
  const d = all(), s = await server(d);
  try { await s.post("request", { id: "chairs", action: "no" }); await s.post("followup", { incident: "leak", id: "plumber" }); } finally { s.close(); }
  const r = saved(d.run(["save"], { requests: [{ ...REQUEST, asked: "2026-02-05T09:00:00Z" }], incidents: [{ ...INCIDENT, day: "2026-02-04" }] }));
  assert.equal(r.kept.filter((k) => /new id/.test(k)).length, 2); assert.equal(d.read().incidents[0].day, "2026-01-04");
  assert.deepEqual(d.run(["show"]).finished.map((x) => x.id), ["chairs", "leak"]);
  saved(d.run(["save"], { requests: [{ ...REQUEST, id: "chairs-2026-02-05", asked: "2026-02-05" }] })); assert.equal(d.read().requests.length, 2);
});

test("the rule table is the team's once it has a rule", () => {
  const d = all(); saved(d.run(["save"], { rules: [{ id: "fac", kind: "facilities", from: 0, approver: "You" }, { ...RULES[0], approver: "Tom Reed" }] }));
  assert.deepEqual(d.read().rules.map((r) => r.approver), RULES.map((r) => r.approver));
});

test("today's date with no time is not in the future, whatever the time zone", () => {
  for (const TZ of ["Pacific/Auckland", "America/Los_Angeles"]) {
    const d = desk(); d.env.TZ = TZ; const day = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
    saved(d.run(["save"], { requests: [{ ...REQUEST, asked: day }] }));
    refused(d.run(["save"], { requests: [{ ...REQUEST, asked: DAY(3).slice(0, 10) }] }), /later than now/);
  }
});

test("a contract that does not renew has no notice date, and own needs a name", () => {
  const d = all(); saved(d.run(["save"], { contracts: [{ ...CONTRACT, autoRenews: false }] })); assert.equal(d.read().contracts[0].deadline, null);
  const e = desk({ company: "Oak [DEMO]", requests: [REQUEST] }); refused(e.run(["own"]), /name/); assert.equal(e.read().requests.length, 1);
});
