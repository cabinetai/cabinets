// The Hiring template's helper (hiring/desk.mjs) and page server, run the way Cabinet runs them, on a copy.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fork, spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../small-business-hiring");
const dirs = [], kids = [];
after(() => { kids.forEach((k) => k.kill()); dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })); });

async function desk() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hiring-")), app = path.join(root, "hiring"); dirs.push(root);
  fs.cpSync(SRC, root, { recursive: true });
  const env = { ...process.env, CABINET_APP_DIR: app };
  const kid = fork(path.join(app, "server/main.mjs"), { env: { ...env, CABINET_APP_TOKEN: "t", CABINET_APP_PATH: "hiring" } }); kids.push(kid);
  const port = await new Promise((ready) => kid.on("message", (m) => m.type === "ready" && ready(m.port)));
  const post = async (route, body, role = "owner") => {
    const r = await fetch(`http://127.0.0.1:${port}/${route}`, { method: "POST", headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Dana", role })) }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  const run = (...args) => { const r = spawnSync(process.execPath, [path.join(app, "desk.mjs"), ...args], { cwd: root, env, encoding: "utf8" }); return { ok: r.status === 0, out: r.stdout + r.stderr }; };
  const later = (...args) => new Promise((done) => spawn(process.execPath, [path.join(app, "desk.mjs"), ...args], { cwd: root, env }).on("exit", done));
  const read = () => JSON.parse(fs.readFileSync(path.join(app, "data/latest.json"), "utf8"));
  // What the assistant does: edit gives it a copy, latest hands the copy back.
  const save = (change) => {
    assert.ok(run("edit").ok); const f = path.join(app, "data/.work/latest.json"), l = JSON.parse(fs.readFileSync(f, "utf8"));
    change(l); fs.writeFileSync(f, JSON.stringify(l)); return run("latest", "@latest.json");
  };
  return { root, post, run, later, read, save };
}
const JOB = { title: "Barista", mustHaves: [{ text: "Can work weekends" }] };
const TEXT = "## CV\nI have worked every weekend since 2023. I am 24 years old.";
async function withJob() {
  const d = await desk(), r = await d.post("job", JOB); assert.equal(r.status, 200, r.error);
  const must = r.data.roles[0].mustHaves[0].id;
  fs.writeFileSync(path.join(d.root, "candidates/ann-lee.md"), TEXT);
  const ann = (check, more) => ({ id: "ann-lee", role: r.role, name: "Ann Lee", applied: "2026-01-05T09:00:00", from: "folder", file: "candidates/ann-lee.md", checks: { [must]: check }, ...more });
  return { ...d, must, ann };
}
const refused = (r, why) => { assert.equal(r.ok, false, r.out); assert.match(r.out, why); };

test("the page is one file, and its copies match the files the helper reads", () => {
  // On Cabinet Cloud everyone but the owner gets a sealed page, which cannot load a file beside it.
  const page = fs.readFileSync(path.join(SRC, "hiring/index.html"), "utf8");
  assert.doesNotMatch(page, /<script[^>]*\ssrc=/);
  for (const f of ["server/core.js", "sample.js"]) assert.ok(page.includes(fs.readFileSync(path.join(SRC, "hiring", f), "utf8").trim()), `${f} changed: copy it into index.html again`);
});

test("a mark needs the applicant's own words, and nothing about their life", async () => {
  const d = await withJob(), add = (check, more) => d.save((l) => l.candidates.push(d.ann(check, more)));
  refused(add({ mark: "yes" }), /needs the applicant's own sentence/);
  refused(add({ mark: "yes", quote: "I love weekends" }), /quote is not in/);
  refused(add({ mark: "yes", quote: "I am 24 years old." }), /Quote only the part about the job/);
  refused(add({ mark: "unclear" }, { score: 9 }), /Nobody is scored/);
  const good = add({ mark: "yes", quote: "I have worked every weekend since 2023." });
  assert.ok(good.ok, good.out); assert.equal(d.read().candidates[0].checks[d.must].mark, "yes");
});

test("an email gets no card before the person approves it", async () => {
  const d = await withJob(); assert.ok(d.save((l) => l.candidates.push(d.ann({ mark: "unclear" }, { email: "ann@mail.example" }))).ok);
  const said = await d.post("answer", { candidate: "ann-lee", kind: "no", must: d.must }); assert.equal(said.status, 200, said.error);
  const early = d.run("card", "ann-lee"); assert.equal(early.ok, false); assert.doesNotMatch(early.out, /SEND_EMAIL/);
  const yes = await d.post("approve", { candidates: ["ann-lee"] }); assert.equal(yes.status, 200, yes.error);
  const card = d.run("card", "ann-lee"); assert.ok(card.ok, card.out); assert.match(card.out, /SEND_EMAIL/);
});

test("a viewer changes nothing, and a must-have is about the job", async () => {
  const d = await desk();
  assert.equal((await d.post("job", JOB, "viewer")).status, 403);
  assert.equal((await d.post("job", { ...JOB, mustHaves: [{ text: "Under 30 years old" }] })).status, 409);
  assert.ok(!fs.existsSync(path.join(d.root, "hiring/data/latest.json")));
});

test("a PDF CV is kept as it arrived, with its words and links", async () => {
  const d = await desk(), r = d.run("cv", "priya-nair", "hiring/example/priya-nair.pdf");
  assert.ok(r.ok, r.out); assert.match(r.out, /Priya Nair/); assert.match(r.out, /https:\/\/example\.com\/priya-nair/);
  assert.deepEqual(fs.readFileSync(path.join(d.root, "candidates/cv/priya-nair.pdf")), fs.readFileSync(path.join(SRC, "hiring/example/priya-nair.pdf")));
});

const withAnn = async (more) => { const d = await withJob(), r = d.save((l) => l.candidates.push(d.ann({ mark: "unclear" }, { email: "ann@mail.example", ...more }))); assert.ok(r.ok, r.out); return d; };
const ann = (d) => d.read().candidates.find((c) => c.id === "ann-lee");
const DAY = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

test("the page and the assistant can save at the same moment, and nothing is lost", async () => {
  const d = await withAnn(); fs.writeFileSync(path.join(d.root, "busy.json"), JSON.stringify({ busy: [] }));
  await Promise.all([1, 2, 3, 4, 5, 6].flatMap((n) => [d.post("person", { role: "barista", name: `Person ${n}` }), d.later("calendar", "@busy.json")]));
  assert.equal(d.read().candidates.length, 7); assert.ok(d.read().calendar);
});

test("a CV never takes the place of one from another person with the same name", async () => {
  const d = await desk();
  assert.ok(d.run("cv", "sam-lee", "hiring/example/priya-nair.pdf").ok);
  refused(d.run("cv", "sam-lee", "hiring/example/grace-liu.pdf"), /already has another CV/);
  assert.ok(d.run("cv", "sam-lee", "hiring/example/grace-liu.pdf", "--replace").ok);
});

test("a file is named by its code, so nothing in its name reaches a command", async () => {
  const d = await withJob(), name = 'x"; touch hacked; ".pdf';
  fs.copyFileSync(path.join(SRC, "hiring/example/priya-nair.pdf"), path.join(d.root, "incoming", name));
  const said = d.run().out, code = /([0-9a-f]{8}) \("incoming/.exec(said); assert.ok(code, said);
  assert.match(said, /cv <id> <code>/); assert.ok(d.run("cv", "priya-nair", code[1]).ok);
});

test("a Word file made to keep the reader busy is read at once", async () => {
  const { readCv } = await import(pathToFileURL(path.join(SRC, "hiring/server/cv.mjs")).href);
  const xml = Buffer.from(`<w:document>${'HYPERLINK "a" '.repeat(60000)}${"<w:del ><w:instrText><w:hyperlink >".repeat(60000)}${"<".repeat(200000)}</w:document>`), name = Buffer.from("word/document.xml");
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(name.length, 26);
  const dir = Buffer.alloc(46); dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt32LE(xml.length, 20); dir.writeUInt32LE(xml.length, 24); dir.writeUInt16LE(name.length, 28);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + name.length, 12); end.writeUInt32LE(30 + name.length + xml.length, 16);
  const from = Date.now(), r = await readCv(Buffer.concat([local, name, xml, dir, name, end]), "cv.docx");
  assert.equal(r.kind, "docx", r.error); assert.ok(Date.now() - from < 5000, `${Date.now() - from} ms`);
});

test("an approved email is never replaced, and an answer can be taken back to where it was", async () => {
  const d = await withAnn(), at = `${DAY(3)}T10:00`, who = { candidate: "ann-lee" };
  assert.equal((await d.post("answer", { ...who, kind: "interview", at })).status, 200);
  await d.post("approve", { candidates: ["ann-lee"] });
  assert.equal((await d.post("answer", { ...who, kind: "no", must: d.must })).status, 409);
  await d.post("sent", who);
  assert.equal((await d.post("answer", { ...who, kind: "interview", at: `${DAY(4)}T10:00` })).status, 200);
  await d.post("undo", who); assert.equal(ann(d).interview.at, at);
  const off = await d.post("cancel", who); assert.equal(off.status, 200, off.error);
  assert.equal(ann(d).choice, undefined); assert.match(ann(d).mails.at(-1).body, /cancel our interview/);
});

test("an invite to a time that has passed does not go out", async () => {
  const d = await withAnn(), who = { candidate: "ann-lee" }, f = path.join(d.root, "hiring/data/latest.json");
  await d.post("answer", { ...who, kind: "interview", at: `${DAY(3)}T10:00` });
  const l = d.read(); l.candidates[0].interview.at = `${DAY(-2)}T10:00`; fs.writeFileSync(f, JSON.stringify(l));
  assert.match((await d.post("approve", { candidates: ["ann-lee"] })).error, /has passed/);
  l.candidates[0].mails[0].approved = DAY(-3); fs.writeFileSync(f, JSON.stringify(l));
  refused(d.run("card", "ann-lee"), /has passed/);
});

test("a no keeps its reason in the records and out of the email", async () => {
  const d = await withAnn(), who = { candidate: "ann-lee", kind: "no" };
  assert.equal((await d.post("answer", who)).status, 400);
  await d.post("answer", { ...who, why: "chose" }); assert.equal(ann(d).choice.reason, "I chose someone else"); assert.doesNotMatch(ann(d).mails[0].body, /someone else/);
  await d.post("undo", who); await d.post("answer", { ...who, why: "withdrew" }); assert.equal(ann(d).mails, undefined);
});

test("someone the person deleted is gone, and the next reading does not add them again", async () => {
  const d = await withAnn(), r = await d.post("remove", { candidate: "ann-lee" }); assert.equal(r.status, 200, r.error);
  assert.ok(!fs.existsSync(path.join(d.root, "candidates/ann-lee.md"))); assert.doesNotMatch(JSON.stringify(d.read()), /ann@mail|Ann Lee/);
  fs.writeFileSync(path.join(d.root, "candidates/ann-lee.md"), TEXT);
  assert.ok(d.save((l) => l.candidates.push(d.ann({ mark: "unclear" }, { email: "ann@mail.example" }))).ok); assert.equal(d.read().candidates.length, 0);
});

test("a job changed in another window is not written over, and notes keep their must-have", async () => {
  const d = await withAnn(), job = (more) => ({ role: "barista", title: "Barista", mustHaves: [{ text: "Can work weekends" }], ...more });
  assert.equal((await d.post("job", job({ seen: "old" }))).status, 409);
  await d.post("mark", { candidate: "ann-lee", must: d.must, mark: "yes" });
  const f = path.join(d.root, "hiring/data/latest.json"), l = d.read(); delete l.roles[0].mustsBy; fs.writeFileSync(f, JSON.stringify(l));
  const r = d.save((x) => { x.roles[0].mustHaves = [{ id: "weekends", text: "Weekends" }]; }); assert.match(r.out, /written notes or set marks/); assert.equal(ann(d).checks[d.must].hand.mark, "yes");
});

test("what a must-have may say", async () => {
  const { offJob } = await import(pathToFileURL(path.join(SRC, "hiring/server/lib.mjs")).href);
  for (const t of ["Must be 18 or older", "At least 21 to serve alcohol", "Gives medication safely", "Helps residents in wheelchairs", "Runs groups for young children", "Kids menu experience", "Knows C#", "Can legally work in the US", "Speaks Spanish with customers"]) assert.equal(offJob(t), null, t);
  for (const t of ["Young and energetic", "Native English speaker", "US citizen", "Recent graduate", "No criminal record", "Under 30 years old", "Has no kids", "58, mom of two", "Has diabetes"]) assert.ok(offJob(t), t);
  assert.equal(offJob("Baby Son worked at Baby Bean Cafe", "Barista", ["Baby Son", "Baby Bean Cafe"]), null);
});

test("times follow the person's own time zone, wherever Cabinet runs", async () => {
  const d = await withJob(); await d.post("hours", { from: "09:00", to: "17:00", mins: 45, zone: "Pacific/Kiritimati" });
  assert.ok(d.save((l) => l.candidates.push(d.ann({ mark: "unclear" }, { applied: "2026-01-05T23:30:00Z" }))).ok); assert.equal(ann(d).applied, "2026-01-06T13:30:00");
});
