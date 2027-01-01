// The Education template's helper (education/school/school.mjs) and page server, each run the way Cabinet runs them, on a copy.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fork, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../education/school");
const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const says = (n) => new Date(day(n) + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
const ESSAY = `The primary source essay is due ${says(6)} at noon.`, MOVED = `The essay is now due ${says(9)} at noon.`;

function desk() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "edu-")), dir = path.join(root, "school"); dirs.push(root);
  fs.cpSync(SRC, dir, { recursive: true });
  for (const [f, t] of [["syllabi/hist.txt", "Page 1 of 1\n" + ESSAY], ["mail/hist.txt", MOVED]]) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), t); }
  const env = { ...process.env, CABINET_APP_DIR: dir, CABINET_WORKSPACE_DIR: root };
  const run = (cmd, json) => { const f = path.join(root, "in.json"); if (json) fs.writeFileSync(f, JSON.stringify(json)); const r = spawnSync(process.execPath, [path.join(dir, "school.mjs"), cmd, ...(json ? ["@" + f] : [])], { env, encoding: "utf8" }); return JSON.parse(r.stdout || JSON.stringify({ ok: false, error: r.stderr })); };
  return { root, dir, env, run, read: () => JSON.parse(fs.readFileSync(path.join(dir, "data/latest.json"), "utf8")) };
}
const saved = (r) => { assert.ok(r.ok, JSON.stringify(r)); return r; };
const essay = { id: "essay", class: "hist", title: "Primary source essay", kind: "paper", due: day(6), time: "12:00", file: "syllabi/hist.txt", quote: ESSAY, steps: [{ text: "Pick a source" }, { text: "Outline" }] };
const moved = { id: "essay-moved", class: "hist", title: "Primary source essay", kind: "paper", due: day(9), time: "12:00", file: "mail/hist.txt", quote: MOVED, source: "email", from: "Dr. Okafor", moves: "essay" };
function filled() {
  const d = desk(); saved(d.run("classes", { classes: [{ id: "hist", code: "HIST 104", title: "Modern Europe", meets: [{ day: "tue", start: "09:00", end: "10:00" }] }] }));
  saved(d.run("dates", { dates: [essay] })); return d;
}
async function server(d) {
  const kid = fork(path.join(d.dir, "server/main.mjs"), { env: { ...d.env, CABINET_APP_TOKEN: "t", CABINET_APP_PATH: "school" } });
  const port = await new Promise((ready) => kid.on("message", (m) => m.type === "ready" && ready(m.port)));
  const post = async (route, body, role = "owner") => (await fetch(`http://127.0.0.1:${port}/${route}`, { method: "POST", headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Maya", role })) }, body: typeof body === "string" ? body : JSON.stringify(body) })).status;
  const json = async (route, body) => (await fetch(`http://127.0.0.1:${port}/${route}`, { method: "POST", headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Maya", role: "owner" })) }, body: JSON.stringify(body) })).json();
  return { post, json, close: () => kid.kill() };
}

test("a due date is quoted word for word, and nothing here is a grade or finished work", () => {
  const d = filled();
  assert.equal(d.run("dates", { dates: [{ ...essay, id: "two", quote: `The essay is due on ${says(6)} I think.` }] }).ok, false);
  assert.equal(d.run("dates", { dates: [{ ...essay, id: "two", due: day(7) }] }).ok, false);
  assert.equal(d.run("dates", { dates: [{ ...essay, id: "two", grade: "A" }] }).ok, false);
  assert.equal(d.run("dates", { dates: [{ ...essay, id: "two", steps: [{ text: "Here is your finished essay" }] }] }).ok, false);
});

test("a moved date takes the steps and study time along, and Undo puts everything back", async () => {
  const d = filled(), s = await server(d);
  try {
    assert.equal(await s.post("due", { id: "essay", action: "confirm" }), 200);
    assert.equal(await s.post("plan", { action: "add", for: "essay", day: day(2), start: "20:00", minutes: 60 }), 200);
    saved(d.run("dates", { dates: [moved] }));
    assert.equal(await s.post("due", { id: "essay-moved", action: "confirm" }), 200);
    let l = d.read(), at = (id) => l.dates.find((x) => x.id === id);
    assert.equal(at("essay").status, "rejected"); assert.equal(at("essay-moved").steps.length, 2); assert.equal(l.plan[0].for, "essay-moved");
    assert.equal(await s.post("due", { id: "essay-moved", action: "reopen" }), 200);
    l = d.read(); assert.equal(at("essay").status, "confirmed"); assert.equal(l.plan[0].for, "essay");
  } finally { s.close(); }
});

test("what the student did stays theirs when the agent writes again", async () => {
  const d = filled(), s = await server(d);
  try {
    assert.equal(await s.post("due", { id: "essay", action: "done", done: true }, "viewer"), 403);
    assert.equal(await s.post("due", { id: "essay", action: "done", done: true }), 200);
    assert.equal(await s.post("class", { id: "hist", set: { picture: "lake", colour: "rust" } }), 200);
    saved(d.run("dates", { dates: [{ ...essay, done: false }] }));
    saved(d.run("classes", { classes: [{ id: "hist", code: "HIST 104", title: "Modern Europe", picture: "pier", colour: "teal" }] }));
    const l = d.read(); assert.equal(l.dates[0].done, true); assert.equal(l.classes[0].picture, "lake"); assert.equal(l.classes[0].colour, "rust");
  } finally { s.close(); }
});

test("a syllabus added on the page is kept in the cabinet and waits to be read", async () => {
  const d = desk(), s = await server(d);
  try {
    assert.equal(await s.post("file?name=page.html&kind=syllabus", "<html>"), 400);
    assert.equal(await s.post("file?name=Biology%20Syllabus.pdf&kind=syllabus", "%PDF-1.4"), 200);
    assert.deepEqual(d.run("show").toRead, ["syllabi/biology-syllabus.pdf"]);
    assert.ok(fs.existsSync(path.join(d.root, "syllabi/biology-syllabus.pdf")));
  } finally { s.close(); }
});

test("a class takes time only between its first and last day, and a syllabus with no dates can say why", () => {
  const d = filled(), wd = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"], cls = (x) => ({ classes: [{ id: "hist", code: "HIST 104", title: "Modern Europe", meets: [0, 1, 2, 3, 4, 5, 6].map((n) => ({ day: wd[n], start: "09:00", end: "10:00" })), ...x }] });
  const block = (id, n) => ({ plan: [{ id, class: "hist", for: "essay", title: "Outline", what: "Outline the essay", day: day(n), start: "09:00", end: "10:00" }] });
  saved(d.run("classes", cls({ starts: day(3) })));
  saved(d.run("plan", block("before", 2)));
  assert.equal(d.run("plan", block("during", 4)).ok, false);
  assert.equal(d.run("classes", cls({ starts: day(3), ends: day(1) })).ok, false);
  const file = { id: "s-hist", class: "hist", name: "HIST 104", kind: "syllabus", file: "syllabi/hist.txt", text: "syllabi/hist.txt" };
  saved(d.run("files", { files: [{ ...file, result: "No due dates in it yet" }] }));
  assert.equal(d.read().files[0].result, "No due dates in it yet");
  saved(d.run("files", { files: [file] }));
  assert.equal(d.read().files[0].result, undefined);
});

test("the page carries everything itself, as Cabinet Cloud needs", () => {
  const html = fs.readFileSync(path.join(SRC, "index.html"), "utf8");
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href="(?!https:)/);
});

test("a date or note from an app the student added says which app it came from", () => {
  const d = filled();
  assert.equal(d.run("dates", { dates: [{ ...moved, source: "message", from: undefined }] }).ok, false);
  saved(d.run("dates", { dates: [{ ...moved, source: "message", from: "Dr. Okafor in Slack" }] }));
  const note = { id: "n1", class: "hist", title: "Lecture 3", source: "app", file: "mail/hist.txt", taken: day(-1) };
  assert.equal(d.run("notes", { notes: [note] }).ok, false);
  saved(d.run("notes", { notes: [{ ...note, from: "Notion" }] }));
  const l = d.read();
  assert.equal(l.dates.find((x) => x.id === "essay-moved").from, "Dr. Okafor in Slack"); assert.equal(l.notes[0].from, "Notion");
});

test("Undo puts back the date, its check and its study time, and nothing that changed later", async () => {
  const d = filled(), s = await server(d);
  try {
    await s.json("due", { id: "essay", action: "confirm" });
    await s.json("plan", { action: "add", for: "essay", day: day(2), start: "20:00", minutes: 60 });
    const before = d.read(), r = await s.json("due", { id: "essay", action: "reject" });
    assert.equal(d.read().plan.length, 0);
    assert.equal(await s.post("undo", { key: r.undo }), 200);
    assert.deepEqual([d.read().dates, d.read().plan], [before.dates, before.plan]);
    const c = await s.json("due", { id: "essay", action: "change", due: day(8) }); await s.json("due", { id: "essay", action: "done", done: true });
    assert.equal(await s.post("undo", { key: c.undo }), 409); assert.equal(d.read().dates[0].due, day(8));
  } finally { s.close(); }
});

test("a checked time and finished steps stay, a wrong year is refused", async () => {
  const d = filled(), s = await server(d);
  try {
    await s.json("due", { id: "essay", action: "step", step: 0, done: true }); await s.json("due", { id: "essay", action: "confirm" });
    saved(d.run("dates", { dates: [{ ...essay, time: "23:59", steps: [{ text: "Outline" }] }] }));
    const e = d.read().dates[0]; assert.equal(e.time, "12:00"); assert.deepEqual(e.steps, [{ text: "Pick a source", done: true }, { text: "Outline" }]);
    const year = +day(6).slice(0, 4), quote = `The report is due ${says(6)}, ${year} at noon.`; fs.writeFileSync(path.join(d.root, "syllabi/year.txt"), quote);
    saved(d.run("dates", { dates: [{ ...essay, id: "report", file: "syllabi/year.txt", quote }] }));
    assert.equal(d.run("dates", { dates: [{ ...essay, id: "late", due: `${year + 1}${day(6).slice(4)}`, file: "syllabi/year.txt", quote }] }).ok, false);
  } finally { s.close(); }
});

test("Change day on a moved date replaces the old one and keeps what was finished", async () => {
  const d = filled(), s = await server(d);
  try {
    await s.json("due", { id: "essay", action: "step", step: 0, done: true }); await s.json("due", { id: "essay", action: "confirm" });
    await s.json("plan", { action: "add", for: "essay", day: day(2), start: "20:00", minutes: 60 });
    saved(d.run("dates", { dates: [{ ...moved, steps: essay.steps }] }));
    assert.equal(await s.post("due", { id: "essay-moved", action: "change", due: day(10) }), 200);
    const l = d.read(), at = (id) => l.dates.find((x) => x.id === id);
    assert.equal(at("essay").status, "rejected"); assert.equal(l.plan[0].for, "essay-moved"); assert.equal(at("essay-moved").steps[0].done, true);
  } finally { s.close(); }
});

test("busy times and study blocks change together, and a block follows the calendar", () => {
  const d = filled(), at = (start, end) => ({ id: "b1", day: day(2), start, end, what: "Work" }), block = (start, end) => ({ id: "p1", class: "hist", for: "essay", title: "Outline", day: day(2), start, end });
  saved(d.run("busy", { busy: [at("20:00", "21:00")] })); saved(d.run("plan", { plan: [block("19:00", "20:00")] }));
  assert.equal(d.run("busy", { busy: [at("19:00", "20:00")] }).ok, false);
  saved(d.run("week", { busy: [at("19:00", "20:00")], plan: [block("20:00", "21:00")] }));
  const cli = (...a) => JSON.parse(spawnSync(process.execPath, [path.join(d.dir, "school.mjs"), ...a], { env: d.env, encoding: "utf8" }).stdout);
  fs.writeFileSync(path.join(d.root, "m.json"), JSON.stringify({ plan: [{ id: "p1", day: day(3), start: "18:00", end: "19:00" }] }));
  assert.equal(cli("plan", "moved", "@" + path.join(d.root, "m.json")).ok, false);
  saved(cli("plan", "added", "p1")); saved(cli("plan", "moved", "@" + path.join(d.root, "m.json"))); assert.equal(d.read().plan[0].day, day(3));
  saved(cli("plan", "removed", "p1")); assert.equal(d.read().plan[0].calendar, undefined);
});

test("late work takes catch-up time, and the same file twice stays one file", async () => {
  const d = filled(), s = await server(d);
  try {
    assert.equal(await s.post("due", { action: "add", class: "hist", title: "Late reading", kind: "reading", due: day(-1) }), 200);
    assert.equal(await s.post("plan", { action: "add", for: "late-reading", day: day(1), start: "20:00", minutes: 60 }), 200);
    assert.equal(await s.post("file?name=Syllabus.pdf&kind=syllabus", "%PDF-1.4 a"), 200); assert.equal(await s.post("file?name=Syllabus%20copy.pdf&kind=syllabus", "%PDF-1.4 a"), 200);
    const f = d.read().files; assert.equal(f.length, 1);
    saved(d.run("files", { files: [{ id: f[0].id, name: f[0].name, kind: "syllabus", file: f[0].file, result: "This does not look like a syllabus" }] })); assert.deepEqual(d.run("show").toRead, []);
  } finally { s.close(); }
});
