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
