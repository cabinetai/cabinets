// The Company Brain template's helper (company-brain/brain/brain.mjs) and page server, each run the way Cabinet runs them, on a copy.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fork, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../company-brain/brain");
const dirs = [], RULE = "Quotes are valid for 30 days.", PRIVATE = "A crew lead earns $39 an hour on overtime.";
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

function desk() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "brain-")), dir = path.join(root, "brain"); dirs.push(root);
  fs.cpSync(SRC, dir, { recursive: true }); fs.mkdirSync(path.join(root, "files"));
  fs.writeFileSync(path.join(root, "files/prices.md"), "# Price list\nUpdated January 5, 2026\n\n" + RULE); fs.writeFileSync(path.join(root, "files/pay.md"), PRIVATE);
  const env = { ...process.env, CABINET_APP_DIR: dir, CABINET_WORKSPACE_DIR: root };
  const run = (...args) => { const r = spawnSync(process.execPath, [path.join(dir, "brain.mjs"), ...args], { env, cwd: root, encoding: "utf8" }); return { ok: r.status === 0, text: r.stdout + r.stderr }; };
  const put = (json) => { const f = path.join(root, "in.json"); fs.writeFileSync(f, JSON.stringify(json)); return run("put", "@" + f); };
  return { root, dir, env, run, put, staff: () => fs.readFileSync(path.join(dir, "data/latest.json"), "utf8") };
}
const saved = (r) => { assert.ok(r.ok, r.text); return r; };
const quote = { id: "a-quote", q: "How long is a quote valid?", a: "30 days.", topic: "Prices", sources: [{ path: "files/prices.md", quote: RULE }] };
function filled() {
  const d = desk(); saved(d.run("own")); saved(d.put({ company: "Harbor Roofing", answers: [quote, { id: "a-pay", q: "What does a crew lead earn on overtime?", a: "$39 an hour.", topic: "Pay", sources: [{ path: "files/pay.md", quote: PRIVATE }] }] })); return d;
}
async function server(d) {
  const kid = fork(path.join(d.dir, "server/main.mjs"), { env: { ...d.env, CABINET_APP_TOKEN: "t", CABINET_APP_PATH: "brain" } }), port = await new Promise((ready) => kid.on("message", (m) => m.type === "ready" && ready(m.port)));
  const go = async (route, body, role = "owner") => { const r = await fetch(`http://127.0.0.1:${port}/${route}`, { method: body === undefined ? "GET" : "POST", headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Dana", role })) }, body: body === undefined || typeof body === "string" ? body : JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; };
  return { go, close: () => kid.kill() };
}

test("an answer whose quote is not in its file is refused", () => {
  const d = desk(); saved(d.run("own"));
  assert.equal(d.put({ company: "Harbor Roofing", answers: [{ ...quote, sources: [{ path: "files/prices.md", quote: "Quotes are valid for 90 days." }] }] }).ok, false);
});

test("every quote in the example is in the example's documents", () => {
  const docs = JSON.parse(fs.readFileSync(path.join(SRC, "data/EXAMPLE-docs.json"), "utf8")), ex = JSON.parse(fs.readFileSync(path.join(SRC, "data/EXAMPLE-latest.json"), "utf8")), flat = (s) => s.replace(/[*_`>#|\s]+/g, " ");
  let n = 0; for (const a of ex.answers) for (const s of a.sources || []) { n++; assert.ok(flat(docs[s.path] || "").includes(flat(s.quote).trim()), a.id + ": " + s.quote); }
  assert.ok(n > 10);
});

test("the page is one file, so people who are not the owner can open it on Cabinet Cloud", () => {
  const html = fs.readFileSync(path.join(SRC, "index.html"), "utf8");
  assert.equal(/<(script|link|img)[^>]+(src|href)="(?!data:|\$\{)/.test(html.split('<script type="application/json"')[0]), false); assert.equal(/fonts\.googleapis|<link/.test(html), false);
});

test("a document is dated by what it says, and a person can mark it still right and take that back", async () => {
  const d = filled(), s = await server(d);
  try {
    const doc = (r) => r.body.latest.docs.find((x) => x.path === "files/prices.md");
    let r = await s.go("full"); assert.match(String(doc(r).date), /^2026-01-05/); assert.equal(doc(r).used, 1);
    r = await s.go("doc-right", { path: "files/prices.md" }); assert.equal(r.status, 200); assert.equal(doc(r).right.by, "Dana");
    r = await s.go("undo", { id: r.body.latest.edits.at(-1).id }); assert.equal(doc(r).right, undefined);
    assert.equal((await s.go("doc-right", { path: "files/prices.md" }, "viewer")).status, 403);
  } finally { s.close(); }
});

test("an added file never replaces one that is there, stays in files/, and staff cannot add", async () => {
  const d = filled(), s = await server(d), F = path.join(d.root, "files");
  try {
    let r = await s.go("file?name=prices.md", "Another list, newer."); assert.equal(r.status, 200); assert.notEqual(r.body.path, "files/prices.md");
    assert.ok(fs.readFileSync(path.join(F, "prices.md"), "utf8").includes(RULE)); assert.equal(fs.readFileSync(path.join(d.root, r.body.path), "utf8"), "Another list, newer.");
    r = await s.go("file?name=" + encodeURIComponent("../../out.md"), "x"); assert.equal(fs.existsSync(path.join(d.root, "../out.md")) || fs.existsSync(path.join(d.root, "out.md")), false); if (r.status === 200) assert.ok(r.body.path.startsWith("files/"));
    assert.ok((await s.go("file?name=run.sh", "x")).status >= 400); assert.equal((await s.go("file?name=a.md", "x", "viewer")).status, 403);
  } finally { s.close(); }
});

test("a managers-only document leaves nothing of itself in the staff copy", async () => {
  const d = filled(), s = await server(d);
  try {
    assert.ok(d.staff().includes("$39")); assert.equal((await s.go("private", { path: "files/pay.md", on: true })).status, 200);
    assert.equal(d.staff().includes("$39"), false); assert.equal(d.staff().includes('"title":"pay'), false); assert.equal((await s.go("full", undefined, "viewer")).status, 403);
    assert.notEqual((await s.go("source?path=files/pay.md", undefined, "viewer")).status, 200);
  } finally { s.close(); }
});
