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
  return { post, close: () => kid.kill() };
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

test("the page carries everything itself, as Cabinet Cloud needs", () => {
  const html = fs.readFileSync(path.join(SRC, "index.html"), "utf8");
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href="(?!https:)/);
});
