// The Legal template's helper (legal/firm/firm.mjs) and page server, each run the way Cabinet runs them, on a copy.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, fork, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../legal/firm");
const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const SUMMONS = "You are required to serve an answer to the complaint within twenty-eight days after service of this summons upon you, exclusive of the day of service.";
const SERVED = (day) => `The summons and complaint were served on Ash Orchards on ${day}.`;
const MATTER = { id: "ash", name: "Reed Holdings v. Ash Orchards", client: "Wren Ash", lawyer: "Lee Stone", people: [{ role: "client", name: "Wren Ash" }, { role: "opposing party", name: "Reed Holdings, LLC" }] };

function desk() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "legal-")), dir = path.join(root, "firm"); dirs.push(root);
  fs.cpSync(SRC, dir, { recursive: true });
  const env = { ...process.env, CABINET_APP_DIR: dir }, file = path.join(dir, "data/latest.json");
  const put = (f, words) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), words); return f; };
  const arg = (json) => { const f = path.join(root, `in-${Math.random()}.json`); fs.writeFileSync(f, JSON.stringify(json)); return "@" + f; };
  const run = (cmd, json) => { const r = spawnSync(process.execPath, [path.join(dir, "firm.mjs"), ...cmd, ...(json ? [arg(json)] : [])], { env, encoding: "utf8" }); return JSON.parse(r.stdout || JSON.stringify({ ok: false, error: r.stderr })); };
  const later = (cmd, json) => new Promise((done) => execFile(process.execPath, [path.join(dir, "firm.mjs"), ...cmd, arg(json)], { env }, (e, out) => done(JSON.parse(out))));
  return { root, dir, env, file, put, run, later, read: () => JSON.parse(fs.readFileSync(file, "utf8")) };
}
const saved = (r) => { assert.ok(r.ok, JSON.stringify(r)); return r; };
const refused = (r, why) => { assert.equal(r.ok, false); assert.match(JSON.stringify(r), why); };

/** A firm with one matter and one proposed deadline, counted from service. */
function withAnswer() {
  const d = desk(); d.put("matters/ash/summons.txt", SUMMONS); d.put("matters/ash/service.txt", SERVED("December 5, 2026"));
  const deadline = { id: "ash-answer", matter: "ash", what: "Answer to the complaint", kind: "response", source: { file: "matters/ash/summons.txt", quote: SUMMONS }, served: { day: "2026-12-05", quote: SERVED("December 5, 2026"), file: "matters/ash/service.txt" } };
  saved(d.run(["save"], { firm: "Stone Law", matters: [MATTER], deadlines: [deadline] }));
  return Object.assign(d, { deadline });
}

async function server(d) {
  const kid = fork(path.join(d.dir, "server/main.mjs"), { env: { ...d.env, CABINET_APP_TOKEN: "t", CABINET_APP_PATH: "firm" } });
  const port = await new Promise((ready) => kid.on("message", (m) => m.type === "ready" && ready(m.port)));
  const post = async (route, body, role = "owner") => {
    const r = await fetch(`http://127.0.0.1:${port}/${route}`, { method: "POST", headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Lee", role })) }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  return { post, close: () => kid.kill() };
}

test("a deadline is counted from service, and moves past a weekend or a court holiday", () => {
  // 28 days after each day of service: a Saturday, a plain Tuesday, Christmas Day (a Friday, then the weekend).
  for (const [served, words, due] of [["2026-12-05", "December 5, 2026", "2027-01-04"], ["2026-12-08", "December 8, 2026", "2027-01-05"], ["2026-11-27", "November 27, 2026", "2026-12-28"]]) {
    const d = desk(), f = d.put("matters/ash/summons.txt", `${SUMMONS}\n\n${SERVED(words)}`);
    assert.equal(saved(d.run(["date", f, SUMMONS, "--served", served, SERVED(words)])).day, due);
  }
});

test("a deadline needs its sentence, word for word, in its file", () => {
  const d = withAnswer(), change = (source) => d.run(["save"], { deadlines: [{ ...d.deadline, id: "ash-other", source: { ...d.deadline.source, ...source } }] });
  refused(change({ quote: SUMMONS.replace("twenty-eight", "thirty") }), /word for word/);
  refused(change({ file: "matters/ash/nothing.txt" }), /nothing\.txt/);
  assert.equal(d.read().deadlines.length, 1);
});

test("the helper runs the conflict check itself, and only a lawyer clears a name", async () => {
  const d = withAnswer(); d.put("inquiries/oak.txt", "Reed Holdings owes me money.");
  saved(d.run(["save"], { inquiries: [{ id: "inq-oak", who: "Sam Oak", got: "2026-12-20T09:00:00.000Z", text: "Reed Holdings owes them money.", names: ["Reed Holdings"], conflict: { hits: [], cleared: { by: "Me" } } }] }));
  const c = d.read().inquiries[0].conflict; assert.equal(c.hits[0].matter, "ash"); assert.equal(c.hits[0].as, "opposing party"); assert.ok(!c.cleared);
  const s = await server(d);
  try { assert.equal((await s.post("inquiry", { id: "inq-oak", action: "clear" })).status, 200); assert.equal(d.read().inquiries[0].conflict.cleared.by, "Lee"); } finally { s.close(); }
});

test("a draft promises no outcome", () => refused(withAnswer().run(["save"], { matters: [{ ...MATTER, update: "Hi Wren. We will win this." }] }), /promises an outcome/));

test("a date the lawyer changed and confirmed stays theirs, and a viewer changes nothing", async () => {
  const d = withAnswer(), s = await server(d), day = inDays(20);
  try {
    assert.notEqual((await s.post("deadline", { id: "ash-answer", action: "confirm" }, "viewer")).status, 200);
    assert.equal((await s.post("deadline", { id: "ash-answer", action: "day", day })).status, 200);
    assert.equal((await s.post("deadline", { id: "ash-answer", action: "confirm" })).status, 200);
    saved(d.run(["save"], { deadlines: [d.deadline] }));
    assert.equal(d.read().deadlines[0].day, day); assert.equal(d.read().deadlines[0].status, "confirmed");
  } finally { s.close(); }
});

test("saves at the same moment all land, the assistant's and the lawyer's, also after a process that stopped", async () => {
  const d = withAnswer(), s = await server(d), gone = spawnSync(process.execPath, ["-e", "0"]).pid;
  try {
    for (const round of ["one", "two"]) {
      fs.writeFileSync(d.file + ".lock", `${gone}-stopped`); const then = new Date(Date.now() - 60000); fs.utimesSync(d.file + ".lock", then, then);
      const agent = Array.from({ length: 8 }, (_, i) => d.later(["save"], { tasks: [{ id: `${round}-a${i}`, matter: "ash", text: `Task ${i}` }] }));
      const page = Array.from({ length: 4 }, (_, i) => s.post("task", { add: true, id: `${round}-p${i}`, matter: "ash", text: `Task ${i}` }));
      (await Promise.all(agent)).forEach(saved); (await Promise.all(page)).forEach((r) => assert.equal(r.status, 200, JSON.stringify(r)));
      assert.equal(d.read().tasks.filter((t) => t.id.startsWith(round)).length, 12);
    }
  } finally { s.close(); }
  assert.deepEqual(fs.readdirSync(path.dirname(d.file)).filter((f) => /lock|tmp/.test(f)), []);
});

test("a damaged desk is never written over", () => {
  const d = desk(); d.put("firm/data/latest.json", '{"matt');
  assert.equal(d.run(["save"], { matters: [MATTER] }).ok, false); assert.equal(fs.readFileSync(d.file, "utf8"), '{"matt');
});

const spoken = (day) => new Date(day + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
/** A firm whose filing is written as a date in an order, confirmed by the lawyer through the page. */
async function withOrder(work, day = inDays(10)) {
  const d = desk(), quote = `The answering brief is due on ${spoken(day)} in this matter.`; d.put("matters/ash/order.txt", quote);
  const deadline = { id: "ash-brief", matter: "ash", what: "Answering brief", kind: "filing", source: { file: "matters/ash/order.txt", quote } };
  saved(d.run(["save"], { firm: "Stone Law", matters: [MATTER], deadlines: [deadline] }));
  const s = await server(d); try { assert.equal((await s.post("deadline", { id: "ash-brief", action: "confirm" })).status, 200); await work(Object.assign(d, { deadline, day }), s); } finally { s.close(); }
}
const paper = (d, file, quote) => ({ ...d.deadline, source: { file: d.put("matters/ash/" + file, quote), quote } });

test("a date that belongs to something else, was taken away or is not on the calendar is never a deadline", () => {
  const d = desk();
  for (const [words, why] of [
    ["Any opposition must be served at least 14 days before the hearing on January 20, 2027.", /counts days/],
    ["A notice of appeal is due within 30 days after entry of the judgment of December 1, 2026.", /counts days/],
    ["The hearing set for January 12, 2027 is vacated by order of the court.", /takes a date away/],
    ["The answer is due on or before April 31, 2027 in this court.", /not on the calendar/],
  ]) refused(d.run(["date", d.put("matters/ash/o.txt", words), words]), why);
  const moved = "The hearing set for January 12, 2027 is continued to February 9, 2027 at 9:30 a.m.";
  assert.equal(saved(d.run(["date", d.put("matters/ash/m.txt", moved), moved])).day, "2027-02-09");
});

test("a newer paper never changes a confirmed date by itself, and the older one never comes back", () => withOrder(async (d, s) => {
  const later = inDays(24), next = paper(d, "amended.txt", `The answering brief is now due on ${spoken(later)} by agreement.`), get = () => d.read().deadlines[0];
  assert.match(saved(d.run(["save"], { deadlines: [next] })).kept[0], /asks the lawyer/);
  assert.equal(get().day, d.day); assert.equal(get().newer.day, later);
  assert.equal((await s.post("deadline", { id: "ash-brief", action: "newer" })).status, 200); assert.equal(get().day, later);
  saved(d.run(["save"], { deadlines: [d.deadline] })); assert.equal(get().day, later); assert.ok(!get().newer);
}));

test("a date called off and set again waits for a new OK", () => withOrder(async (d, s) => {
  assert.equal((await s.post("deadline", { id: "ash-brief", action: "dismiss" })).status, 200);
  const later = inDays(31); saved(d.run(["save"], { deadlines: [paper(d, "reset.txt", `The answering brief is reset and is due on ${spoken(later)}.`)] }));
  const x = d.read().deadlines[0]; assert.equal(x.day, later); assert.equal(x.status, "proposed"); assert.ok(!x.confirmedBy);
}));

test("a confirmed filing stays late until someone marks it filed, and an open one keeps its matter open", () => withOrder(async (d, s) => {
  assert.equal(d.run(["counts"]).late, 1); assert.deepEqual(d.run(["review"]).late, ["ash-brief"]);
  assert.equal((await s.post("matter", { id: "ash", action: "close" })).status, 409);
  assert.equal((await s.post("deadline", { id: "ash-brief", action: "done" })).status, 200); assert.equal(d.run(["counts"]).late, 0);
  assert.equal((await s.post("matter", { id: "ash", action: "close" })).status, 200);
}, inDays(-3)));

test("a proof of service that was moved never stops other saves", () => {
  const d = withAnswer(), was = d.read().deadlines[0].day; fs.rmSync(path.join(d.root, "matters/ash/service.txt"));
  saved(d.run(["save"], { tasks: [{ id: "task-call", matter: "ash", text: "Call the clerk" }] })); assert.equal(d.read().deadlines[0].day, was);
});

test("the conflict check finds a name in any order, any script and inside an encoded email", () => {
  const d = desk(), people = [{ role: "client", name: "Robert J. Smith" }, { role: "opposing party", name: "משה כהן" }, { role: "other", name: "José Álvarez" }];
  saved(d.run(["save"], { firm: "Stone Law", matters: [{ ...MATTER, client: "Robert J. Smith", people }] }));
  d.put("matters/ash/mail.eml", "From: X <x@y.example>\nSubject: Files\nContent-Type: text/plain; charset=utf-8\nContent-Transfer-Encoding: base64\n\n" + Buffer.from("Tobias Krantz is our witness.").toString("base64"));
  for (const name of ["Smith, Robert", "Bob Smith", "משה כהן", "Jose Alvarez", "Tobias Krantz"]) assert.ok(saved(d.run(["conflict", name])).hits.length, name);
  assert.equal(saved(d.run(["conflict", "Dana Pell"])).hits.length, 0);
});

test("an offer reaches the client with its amount, and a promise does not", () => {
  const d = withAnswer(), update = "Hi Wren. Reed Holdings offered $40,000 to settle. The offer is open until Friday.";
  saved(d.run(["save"], { matters: [{ ...MATTER, update }] })); assert.equal(d.read().matters[0].update.text, update);
  refused(d.run(["save"], { matters: [{ ...MATTER, update: "Hi Wren. You should accept the offer." }] }), /what to decide/);
});

test("an invoice bills only the time it was drafted from, and archived time never comes back", async () => {
  const d = withAnswer(), s = await server(d), add = (id, hours, day) => s.post("time", { add: true, id, matter: "ash", hours, text: "Drafting", day });
  try {
    await add("time-one", 1); await s.post("matter", { id: "ash", action: "invoice-asked" }); await add("time-two", 3);
    assert.equal((await s.post("time", { id: "time-one", action: "skip" })).status, 409);
    assert.equal(saved(d.run(["invoiced", "ash"])).hours, 1);
    const l = d.read(); l.time.find((t) => t.id === "time-one").day = inDays(-90); fs.writeFileSync(d.file, JSON.stringify(l));
    await s.post("task", { add: true, id: "task-one", matter: "ash", text: "Call Wren" }); assert.ok(!d.read().time.some((t) => t.id === "time-one"));
    assert.match(saved(d.run(["save"], { time: [{ id: "time-one", matter: "ash", hours: 1, text: "Drafting", day: inDays(-90) }] })).kept[0], /archived/);
    assert.ok(!d.read().time.some((t) => t.id === "time-one"));
  } finally { s.close(); }
});

test("undoing a changed date moves the calendar event too, and a next step a lawyer cleared stays clear", () => withOrder(async (d, s) => {
  const post = async (route, body) => assert.equal((await s.post(route, body)).status, 200), get = () => d.read().deadlines[0];
  await post("deadline", { id: "ash-brief", action: "day", day: inDays(11) });
  const l = d.read(); l.deadlines[0].calendar = "added"; fs.writeFileSync(d.file, JSON.stringify(l));
  await post("deadline", { id: "ash-brief", action: "undate" }); assert.equal(get().day, d.day); assert.equal(get().calendar, "old");
  await post("matter", { id: "ash", next: "" }); saved(d.run(["save"], { matters: [{ ...MATTER, next: "File the brief." }] })); assert.ok(!d.read().matters[0].next);
}));

test("a matter opened after the check stops a reply to the other side", async () => {
  const d = withAnswer(), s = await server(d);
  try {
    saved(d.run(["save"], { inquiries: [{ id: "in-1", who: "Dana Pell", text: "Marlow Freight owes me wages.", names: ["Marlow Freight"], got: new Date().toISOString(), draft: "Thank you for writing. May we call you?" }] }));
    assert.equal(d.read().inquiries[0].conflict.hits.length, 0);
    assert.equal((await s.post("matter", { add: true, id: "marlow", client: "Marlow Freight", lawyer: "Ada Stone" })).status, 200);
    assert.equal(d.read().inquiries[0].conflict.hits[0].matter, "marlow"); assert.equal((await s.post("inquiry", { id: "in-1", action: "asked" })).status, 409);
    const l = d.read(); l.inquiries[0].conflict.hits = []; fs.writeFileSync(d.file, JSON.stringify(l));
    await s.post("inquiry", { id: "in-1", action: "asked" }); assert.notEqual(d.read().inquiries[0].status, "asked"); assert.equal(d.read().inquiries[0].conflict.hits.length, 1);
  } finally { s.close(); }
});

test("a paper added on the page is kept whole in its folder, never over another, and waits until a record names it", async () => {
  const d = withAnswer(), s = await server(d), words = "The reply brief is due on or before January 22, 2029.";
  const add = (name, where, text, more) => s.post("paper", { upload: "abcdefgh12", part: 0, parts: 1, size: Buffer.byteLength(text), name, where, data: Buffer.from(text).toString("base64"), ...more });
  try {
    assert.equal((await add("../../order.txt", "", words)).status, 200); assert.equal(fs.readFileSync(path.join(d.root, "matters/order.txt"), "utf8"), words);
    assert.equal((await add("order.txt", "", "Another order, with other words.")).status, 200); assert.equal(fs.readFileSync(path.join(d.root, "matters/order.txt"), "utf8"), words);
    assert.ok(fs.existsSync(path.join(d.root, "matters/order (2).txt")));
    await add("order.txt", "", words); assert.ok(!fs.existsSync(path.join(d.root, "matters/order (3).txt")));
    assert.equal((await add("set.txt", "ash", words)).status, 200); assert.equal((await add("new.eml", "inquiries", "From: a@b.example\n\nHello")).status, 200);
    for (const bad of [["run.sh", ""], ["x.txt", "../firm"], ["x.txt", "nobody"]]) assert.ok((await add(bad[0], bad[1], words)).status >= 400, bad.join());
    assert.ok((await add("half.txt", "", words, { size: 999 })).status >= 400); assert.ok(!fs.existsSync(path.join(d.root, "matters/half.txt")));
    assert.deepEqual(d.run(["show"]).newPapers.sort(), ["inquiries/new.eml", "matters/ash/set.txt", "matters/order (2).txt", "matters/order.txt"]);
    saved(d.run(["save"], { documents: [{ id: "doc-set", matter: "ash", title: "Scheduling order", kind: "order", day: inDays(0), file: "matters/ash/set.txt" }] }));
    assert.ok(!d.run(["show"]).newPapers.includes("matters/ash/set.txt"));
  } finally { s.close(); }
});
