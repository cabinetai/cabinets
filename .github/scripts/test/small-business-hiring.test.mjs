// The Hiring template's helper (hiring/desk.mjs) and page server, run the way Cabinet runs them, on a copy.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fork, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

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
  const read = () => JSON.parse(fs.readFileSync(path.join(app, "data/latest.json"), "utf8"));
  // What the assistant does: edit gives it a copy, latest hands the copy back.
  const save = (change) => {
    assert.ok(run("edit").ok); const f = path.join(app, "data/.work/latest.json"), l = JSON.parse(fs.readFileSync(f, "utf8"));
    change(l); fs.writeFileSync(f, JSON.stringify(l)); return run("latest", "@latest.json");
  };
  return { root, post, run, read, save };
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
