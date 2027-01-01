// The HR template's helper (hr-team/hr/hr.mjs) and page server, each run the way Cabinet runs them, on a copy.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, fork, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../hr-team/hr");
const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const day = (n) => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000 + n * 864e5).toISOString().slice(0, 10); };
const ago = (hours) => new Date(Date.now() - hours * 36e5).toISOString();
const HANDBOOK = { sections: [{ id: "vacation", title: "Vacation", text: "You get 20 days a year. You keep 15 unused days, and earn 2.5 days a month. Each desk has a €50 budget." }] };

function desk() {
  const top = fs.mkdtempSync(path.join(os.tmpdir(), "hr-")), dir = path.join(top, "hr"); dirs.push(top);
  fs.cpSync(SRC, dir, { recursive: true });
  const env = { ...process.env, CABINET_APP_DIR: dir }, file = path.join(dir, "data/latest.json");
  const arg = (json) => { const f = path.join(dir, `in-${Math.random()}.json`); fs.writeFileSync(f, JSON.stringify(json)); return "@" + f; };
  const run = (cmd, json) => JSON.parse(spawnSync(process.execPath, [path.join(dir, "hr.mjs"), ...cmd, ...(json ? [arg(json)] : [])], { env, encoding: "utf8" }).stdout);
  const later = (cmd, json) => new Promise((done) => execFile(process.execPath, [path.join(dir, "hr.mjs"), ...cmd, arg(json)], { env }, (e, out) => done(JSON.parse(out))));
  return { dir, env, file, run, later, read: () => JSON.parse(fs.readFileSync(file, "utf8")) };
}
const saved = (r) => assert.ok(r.ok, JSON.stringify(r));
const refused = (r, why) => { assert.equal(r.ok, false); assert.match(JSON.stringify(r), why); };
const question = (more) => ({ questions: [{ id: "q-ann", who: "Ann Lee", via: "email", asked: "2026-01-05T09:00:00.000Z", text: "How many days?", ...more }] });
const answer = (words, quote = "You get 20 days a year.") => question({ answer: words, quote: { section: "vacation", words: quote } });

async function server(d) {
  const kid = fork(path.join(d.dir, "server/main.mjs"), { env: { ...d.env, CABINET_APP_TOKEN: "t", CABINET_APP_PATH: "hr" } });
  const port = await new Promise((ready) => kid.on("message", (m) => m.type === "ready" && ready(m.port)));
  const post = async (route, body, role = "owner") => {
    const r = await fetch(`http://127.0.0.1:${port}/${route}`, { method: "POST", headers: { connection: "close", "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Yael", role })) }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  const file = async (name, text, role = "owner", type = "application/octet-stream") => {
    const r = await fetch(`http://127.0.0.1:${port}/file?name=${encodeURIComponent(name)}`, { method: "POST", headers: { connection: "close", "content-type": type, "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Yael", role })) }, body: text });
    return { status: r.status, ...(await r.json()) };
  };
  return { post, file, close: () => kid.kill() };
}

test("a quote is whole words and numbers from the handbook", () => {
  const d = desk(); saved(d.run(["import"], HANDBOOK));
  for (const words of ["5 unused days", "5 days a month", "15 unused day", "You get 30 days a year."]) refused(d.run(["quote", "vacation", words]), /word for word/);
  for (const words of ["15 unused days", "earn 2.5 days a month.", "you get  20 days"]) saved(d.run(["quote", "vacation", words]));
});

test("a draft promises no money in any currency, except in the handbook's own words", () => {
  const d = desk(); saved(d.run(["import"], HANDBOOK));
  for (const money of ["$100", "€100", "100 €", "£1,000", "₪300", "100 EUR", "CHF 200", "50 pounds", "a bonus", "€  100", "100  EUR"]) refused(d.run(["save"], answer(`Hi Ann. You get 20 days a year. You get ${money} too.`)), /promises money/);
  refused(d.run(["save"], question({ choices: [{ title: "Desk budget", text: "Each person gets €  100." }] })), /no amount of money/);
  saved(d.run(["save"], answer("Hi Ann. Each desk has a €50 budget.", "Each desk has a €50 budget.")));
});

test("nothing about why, no scores, and no decision from an agent", () => {
  const d = desk(), r = { id: "r-ann", who: "Ann Lee", via: "slack", asked: ago(1), first: day(9), last: day(10) };
  refused(d.run(["save"], { requests: [{ ...r, reason: "surgery" }] }), /No reason/);
  refused(d.run(["save"], { requests: [{ ...r, status: "asked", decision: "approve" }] }), /team decides/);
  refused(d.run(["save"], question({ score: 4 })), /scores or ranks/);
  refused(d.run(["roster"], { roster: [{ name: "Ann Lee", salary: 1 }] }), /nothing else/);
  refused(d.run(["away"], { away: [{ id: "a-ann", name: "Ann Lee", kind: "sick", from: day(0), to: day(1) }] }), /never a reason/);
});

test("a message read twice is one question, and a question and a request never share an id", () => {
  const d = desk(); saved(d.run(["save"], question({})));
  saved(d.run(["save"], { questions: [{ ...question({}).questions[0], id: "q-again" }] }));
  assert.equal(d.read().questions.length, 1);
  refused(d.run(["save"], { requests: [{ id: "q-ann", who: "Bo Ray", via: "slack", asked: ago(1), first: day(9), last: day(9) }] }), /used once/);
});

test("saves at the same moment all land, also when a stopped process left its lock", async () => {
  const d = desk(), gone = spawnSync(process.execPath, ["-e", "0"]).pid; saved(d.run(["save"], question({})));
  for (const round of ["one", "two", "three"]) {
    fs.writeFileSync(d.file + ".lock", `${gone}-stopped`); const then = new Date(Date.now() - 60000); fs.utimesSync(d.file + ".lock", then, then);
    const all = await Promise.all(Array.from({ length: 12 }, (_, i) => d.later(["save"], { papers: [{ id: `${round}-${i}`, name: `P ${i}`, kind: "training", what: round, due: day(20) }] })));
    all.forEach(saved);
    assert.equal(d.read().papers.filter((p) => p.what === round).length, 12);
  }
  assert.deepEqual(fs.readdirSync(path.dirname(d.file)).filter((f) => /lock|tmp/.test(f)), []);
});

test("a slow save keeps its lock: nobody takes it over while its process runs", async () => {
  const d = desk(), lock = d.file + ".lock"; saved(d.run(["import"], HANDBOOK));
  fs.writeFileSync(lock, `${process.pid}-slow`); fs.utimesSync(lock, new Date(Date.now() - 60000), new Date(Date.now() - 60000));
  const waiting = d.later(["save"], question());
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(fs.readFileSync(lock, "utf8"), `${process.pid}-slow`); assert.deepEqual(d.read().questions, []);
  fs.rmSync(lock); saved(await waiting); assert.equal(d.read().questions.length, 1);
});

test("a damaged desk is never written over", () => {
  const d = desk(); fs.mkdirSync(path.dirname(d.file), { recursive: true }); fs.writeFileSync(d.file, '{"comp');
  refused(d.run(["save"], question({})), /could not be read/);
  assert.equal(fs.readFileSync(d.file, "utf8"), '{"comp');
});

test("the team's own answer keeps its own quote until they ask for a new draft", async () => {
  const d = desk(); saved(d.run(["import"], HANDBOOK)); saved(d.run(["save"], answer("Hi Ann. You get 20 days a year.")));
  const s = await server(d);
  try {
    assert.equal((await s.post("answer", { id: "q-ann", text: "Hi Ann, it is 20 days." })).status, 200);
    saved(d.run(["import"], { sections: [{ ...HANDBOOK.sections[0], text: "You get 12 days a year." }] }));
    const fresh = answer("Hi Ann. You get 12 days a year.", "You get 12 days a year.");
    saved(d.run(["save"], fresh));
    assert.equal(d.read().questions[0].quote.words, "You get 20 days a year.");
    assert.equal((await s.post("question", { id: "q-ann", action: "asked" })).status, 409);
    assert.equal((await s.post("question", { id: "q-ann", action: "redraft" })).status, 200);
    saved(d.run(["save"], fresh));
    assert.equal(d.read().questions[0].answer, "Hi Ann. You get 12 days a year.");
    // The handbook no longer answers it: the draft goes and the choices for a policy show. The team's own words stay.
    const gap = question({ gap: true, choices: [{ label: "Same", title: "Days off", text: "Ask your manager." }] });
    assert.equal((await s.post("answer", { id: "q-ann", text: "Hi Ann, ask me." })).status, 200);
    saved(d.run(["save"], gap));
    assert.equal(d.read().questions[0].answer, "Hi Ann, ask me.");
    saved(d.run(["import"], { sections: [{ ...HANDBOOK.sections[0], text: "Ask People Operations." }] }));
    assert.equal((await s.post("question", { id: "q-ann", action: "redraft" })).status, 200);
    saved(d.run(["save"], gap));
    const q = d.read().questions[0];
    assert.deepEqual([q.answer, q.quote, q.gap, q.status, q.choices.length], [undefined, undefined, true, "new", 1]);
  } finally { s.close(); }
});

test("what the team does on the page: the old date comes back, the update time stays, viewers change nothing", async () => {
  const d = desk(); saved(d.run(["save"], { papers: [{ id: "v-ann", name: "Ann Lee", kind: "visa", what: "Work visa", due: day(5) }] }));
  const updated = d.read().updated, s = await server(d);
  try {
    assert.equal((await s.post("renew", { id: "v-ann", until: day(400) }, "viewer")).status, 403);
    assert.equal((await s.post("renew", { id: "v-ann", until: day(400) })).status, 200);
    assert.equal(d.read().papers[0].due, day(400));
    assert.equal((await s.post("renew", { id: "v-ann", undo: true })).status, 200);
    assert.equal(d.read().papers[0].due, day(5));
    assert.equal(d.read().updated, updated);
    const late = await s.post("section", { id: "page-new", add: true, title: "New page", example: true });
    assert.deepEqual([late.status, late.code, d.read().handbook.length], [409, "own-desk", 0]);
  } finally { s.close(); }
});

test("two questions in one mail are both kept, also when the mail is read again under other ids", () => {
  const d = desk(), at = ago(3), q = (id, text) => ({ id, who: "Ann Lee", via: "email", asked: at, text });
  saved(d.run(["save"], { questions: [q("q-one", "How many days do I get?"), q("q-two", "Who do I ask about a new laptop?")] }));
  saved(d.run(["save"], { questions: [q("q-three", "How many vacation days do I get?"), q("q-four", "Who do I ask about a new laptop?")] }));
  assert.deepEqual(d.read().questions.map((x) => x.id).sort(), ["q-one", "q-two"]);
});

test("a private message keeps nothing of what it says, and leave is never approved or declined", async () => {
  const d = desk(), q = { id: "q-private", who: "Ann Lee", via: "email", asked: ago(2), private: true };
  refused(d.run(["save"], { questions: [{ ...q, from: "Your Gmail: about my manager" }] }), /Nothing about what it says/);
  saved(d.run(["save"], { questions: [{ ...q, text: "My manager said this to me." }], requests: [{ id: "r-leave", who: "Ann Lee", via: "email", asked: ago(2), first: day(9), last: day(20), private: true }] }));
  assert.doesNotMatch(fs.readFileSync(d.file, "utf8"), /My manager/);
  const s = await server(d);
  try {
    assert.equal((await s.post("answer", { id: "q-private", text: "Hi Ann." })).status, 409);
    assert.equal((await s.post("request", { id: "r-leave", action: "decline", reply: "No." })).status, 409);
    assert.equal((await s.post("request", { id: "r-leave", action: "handled" })).status, 200);
    assert.equal(d.read().requests[0].decision, undefined);
  } finally { s.close(); }
});

test("a yearly training that was finished comes back with its next date", async () => {
  const d = desk(), p = (due) => ({ papers: [{ id: "d-ann", name: "Ann Lee", kind: "training", what: "Privacy training", due }] });
  saved(d.run(["save"], p(day(5)))); const s = await server(d);
  try {
    assert.equal((await s.post("renew", { id: "d-ann" })).status, 200);
    saved(d.run(["save"], p(day(5)))); assert.equal(d.read().papers[0].checked, true);
    saved(d.run(["save"], p(day(370)))); assert.deepEqual([d.read().papers[0].checked, d.read().papers[0].due], [undefined, day(370)]);
  } finally { s.close(); }
});

test("the handbook never loses words: not in an import, not when two people edit, not when the file changes", async () => {
  const d = desk(), page = (text, id = "vacation") => ({ id, title: "Vacation", text, from: "Your Drive: Handbook" });
  refused(d.run(["import"], { sections: [page("x".repeat(6001))] }), /holds 6000/);
  refused(d.run(["import"], { sections: [page("One."), page("Two.")] }), /there twice/);
  refused(d.run(["import"], { sections: [page("")] }), /no text/);
  saved(d.run(["import"], { sections: [page("You get 20 days.")] })); const s = await server(d), was = { title: "Vacation", text: "You get 20 days.", for: "" };
  try {
    assert.equal((await s.post("section", { id: "vacation", text: "You get 21 days.", was })).status, 200);
    const late = await s.post("section", { id: "vacation", text: "You get 22 days.", was }); assert.deepEqual([late.status, late.code], [409, "changed"]);
    saved(d.run(["import"], { sections: [page("You get 20 days.")] })); assert.equal(d.read().handbook[0].differs, undefined);
    saved(d.run(["import"], { sections: [page("You get 25 days.")] })); assert.deepEqual([d.read().handbook[0].text, d.read().handbook[0].differs], ["You get 21 days.", true]);
    assert.equal((await s.post("section", { id: "vacation", file: "take" })).status, 200);
    assert.deepEqual([d.read().handbook[0].text, d.read().handbook[0].differs, d.read().handbook[0].hand], ["You get 25 days.", undefined, undefined]);
    assert.equal((await s.post("section", { id: "vacation", remove: true })).status, 200); assert.equal(d.read().handbook.length, 0);
  } finally { s.close(); }
});

test("an answer or an approval that changed meanwhile is not sent, and cancelled days are gone", async () => {
  const d = desk(); saved(d.run(["import"], HANDBOOK)); saved(d.run(["save"], answer("Hi Ann. You get 20 days a year.")));
  saved(d.run(["save"], { requests: [{ id: "r-ann", who: "Ann Lee", via: "slack", asked: ago(1), first: day(9), last: day(10) }] })); const s = await server(d);
  try {
    assert.equal((await s.post("question", { id: "q-ann", action: "asked", text: "Hi Ann. Something else." })).code, "changed");
    assert.equal((await s.post("request", { id: "r-ann", action: "approve", reply: "Yes.", first: day(8), last: day(10) })).code, "changed");
    assert.equal((await s.post("request", { id: "r-ann", action: "approve", reply: "Yes.", first: day(9), last: day(10) })).status, 200);
    assert.equal((await s.post("request", { id: "r-ann", action: "sent" })).status, 200);
    assert.equal((await s.post("request", { id: "r-ann", action: "cancel" })).status, 200);
    assert.equal(d.run(["show"]).decided[0].decision, "cancelled");
  } finally { s.close(); }
});

test("leave with no end, public holidays, a Japanese quote, and a new cabinet that still shows the example", () => {
  const d = desk(); assert.equal(d.run(["show"]).example, true); saved(d.run(["own", "Northwind"])); assert.deepEqual([d.run(["show"]).example, d.run(["show"]).company], [false, "Northwind"]);
  saved(d.run(["away"], { away: [{ id: "a-ann", name: "Ann Lee", kind: "on leave", from: day(-3) }] })); assert.equal(d.read().away[0].to, "9999-12-31");
  saved(d.run(["holidays"], { holidays: [{ day: day(3), name: "Founders' Day" }] })); assert.equal(d.read().holidays.length, 1);
  saved(d.run(["import"], { sections: [{ id: "kyuka", title: "休暇", text: "従業員は毎年二十日の有給休暇を取得できます。" }] })); saved(d.run(["quote", "kyuka", "二十日の有給休暇"]));
  refused(d.run(["save"], { questions: {} }), /is a list/); refused(d.run(["save"], { people: [{ id: "p-ann", name: "Ann Lee", kind: "start", day: day(1), items: [null] }] }), /list of steps/);
});

test("a file added on the page is kept in incoming/, and nothing there is written over", async () => {
  const d = desk(), s = await server(d), dir = path.join(d.dir, "../incoming"), has = () => fs.readdirSync(dir).sort();
  try {
    assert.equal((await s.file("Team handbook.md", "# Vacation")).name, "Team handbook.md");
    assert.equal((await s.file("copy.md", "# Vacation")).same, "Team handbook.md");
    assert.equal((await s.file("Team handbook.md", "# Vacation 2027")).name, "Team handbook-2.md");
    assert.equal((await s.file("../../hr/data/latest.json", "{}")).name, "latest.json");
    for (const [name, text] of [["run.sh", "x"], [".csv", "x"], ["empty.csv", ""], ["login.pdf", "<!doctype html><p>Sign in"]]) assert.equal((await s.file(name, text)).status, 400, name);
    assert.equal((await s.file("roster.csv", "name", "viewer")).status, 403);
    assert.equal((await s.file("roster.csv", "name", "owner", "text/plain")).status, 415);
    assert.equal((await s.file("big.csv", Buffer.alloc(25 * 1024 * 1024 + 1, 97))).status, 413);
    assert.deepEqual(has(), ["Team handbook-2.md", "Team handbook.md", "latest.json"]);
    assert.equal(fs.readFileSync(path.join(dir, "Team handbook.md"), "utf8"), "# Vacation");
    assert.equal(fs.existsSync(d.file), false);
  } finally { s.close(); }
});

test("a desk with a row that misses its days is damaged, and left alone", () => {
  const d = desk(); fs.mkdirSync(path.dirname(d.file), { recursive: true }); const bad = JSON.stringify({ requests: [{ id: "r-ann", who: "Ann Lee", asked: ago(1) }] }); fs.writeFileSync(d.file, bad);
  refused(d.run(["save"], question({})), /could not be read/); assert.equal(fs.readFileSync(d.file, "utf8"), bad);
});

test("nothing from outside loads in a tool's frame", () => assert.match(fs.readFileSync(path.join(SRC, "index.html"), "utf8"), /Content-Security-Policy" content="frame-src 'none'"/));

test("no button asks with the word notes: Cabinet would hold the ask until Notion is connected", () => {
  const asks = fs.readFileSync(path.join(SRC, "index.html"), "utf8").split("\n").filter((l) => /\bask\([`"]/.test(l));
  assert.ok(asks.length > 5); assert.deepEqual(asks.filter((l) => /\bnotes?\b/i.test(l)), []);
});

test("the page loads no file beside it: on Cabinet Cloud only the owner could", () => {
  const page = fs.readFileSync(path.join(SRC, "index.html"), "utf8");
  assert.deepEqual([...page.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="(?!https:|data:|#)[^"]*"/g)].map((m) => m[0]), []);
});
