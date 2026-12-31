// The Product Manager template's helper (product-manager/product/product.mjs) and page server, each run the way Cabinet runs them, on a copy.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fork, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../product-manager/product");
const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));

function desk() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pm-")), dir = path.join(root, "product"); dirs.push(root);
  fs.cpSync(SRC, dir, { recursive: true }); fs.mkdirSync(path.join(root, "feedback"));
  fs.writeFileSync(path.join(root, "feedback/mail.txt"), "Please let me export the week. I also want it in Excel.");
  const env = { ...process.env, CABINET_APP_DIR: dir, CABINET_WORKSPACE_DIR: root };
  const cli = (...args) => { const r = spawnSync(process.execPath, [path.join(dir, "product.mjs"), ...args], { env, encoding: "utf8" }); return JSON.parse(r.stdout || JSON.stringify({ ok: false, error: r.stderr })); };
  const run = (cmd, json) => { const f = path.join(root, "in.json"); fs.writeFileSync(f, JSON.stringify(json)); const r = spawnSync(process.execPath, [path.join(dir, "product.mjs"), cmd, "@" + f], { env, encoding: "utf8" }); return JSON.parse(r.stdout || JSON.stringify({ ok: false, error: r.stderr })); };
  return { root, dir, env, run, cli, read: () => JSON.parse(fs.readFileSync(path.join(dir, "data/latest.json"), "utf8")) };
}
const saved = (r) => { assert.ok(r.ok, JSON.stringify(r)); return r; };
const FEATURE = { id: "export", title: "Export the week", short: "Export", topic: "exports", theme: "out", value: 4, effort: 2, column: "now", issues: [{ id: "A-1", title: "Download button", state: "doing", who: "Ines" }] };
const ask = (id, account, quote) => ({ id, account, person: "Mei, owner", source: "gmail", via: "file", file: "feedback/mail.txt", quote, received: new Date(Date.now() - 864e5).toISOString(), feature: "export" });
function filled() {
  const d = desk(); saved(d.run("accounts", { accounts: [{ id: "larkspur", name: "Larkspur" }, { id: "mesa", name: "Mesa" }] }));
  saved(d.run("themes", { themes: [{ id: "out", title: "Getting the schedule out" }] })); saved(d.run("features", { features: [FEATURE] }));
  saved(d.run("feedback", { feedback: [ask("one", "larkspur", "Please let me export the week."), ask("two", "larkspur", "I also want it in Excel."), ask("three", "mesa", "Please let me export the week.")] })); return d;
}
async function server(d) {
  const kid = fork(path.join(d.dir, "server/main.mjs"), { env: { ...d.env, CABINET_APP_TOKEN: "t", CABINET_APP_PATH: "product" } });
  const port = await new Promise((ready) => kid.on("message", (m) => m.type === "ready" && ready(m.port)));
  const post = async (route, body, role = "owner") => (await fetch(`http://127.0.0.1:${port}/${route}`, { method: "POST", headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Maya", role })) }, body: JSON.stringify(body) })).status;
  const send = async (route, body) => (await fetch(`http://127.0.0.1:${port}/${route}`, { method: "POST", headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Maya", role: "owner" })) }, body: JSON.stringify(body) })).json();
  return { send, post, close: () => kid.kill() };
}

test("a quote is word for word, a theme is on the list and an issue has a known state", () => {
  const d = filled();
  assert.equal(d.run("feedback", { feedback: [ask("four", "mesa", "We need exports now.")] }).ok, false);
  assert.equal(d.run("features", { features: [{ ...FEATURE, theme: "nowhere" }] }).ok, false);
  assert.equal(d.run("features", { features: [{ ...FEATURE, issues: [{ id: "A-1", title: "Download button", state: "maybe" }] }] }).ok, false);
});

test("a person's status stays, and the issues still follow the tracker", async () => {
  const d = filled(), s = await server(d);
  try {
    assert.equal(await s.post("feature", { id: "export", stage: "design" }, "viewer"), 403);
    assert.equal(await s.post("feature", { id: "export", stage: "design" }), 200);
    saved(d.run("features", { features: [{ ...FEATURE, stage: "building", issues: [{ id: "A-1", title: "Download button", state: "done" }] }] }));
    const f = d.read().features[0]; assert.equal(f.stage, "design"); assert.equal(f.issues[0].state, "done");
  } finally { s.close(); }
});

test("a customer who asked twice is told once, and only after the feature shipped", async () => {
  const d = filled(), s = await server(d), told = () => d.read().feedback.filter((r) => r.toldOn).map((r) => r.id).sort();
  try {
    assert.equal(await s.post("feedback", { ids: ["one", "two", "three"], action: "keep" }), 200);
    assert.equal(await s.post("feedback", { id: "one", action: "told", note: "It is here." }), 409);
    assert.equal(await s.post("feature", { id: "export", stage: "shipped" }), 200);
    assert.equal(await s.post("feedback", { id: "one", action: "told", note: "It is here." }), 200); assert.deepEqual(told(), ["one", "two"]);
    assert.equal(await s.post("feedback", { id: "one", action: "untold" }), 200); assert.deepEqual(told(), []);
  } finally { s.close(); }
});

test("a request quoted on a 1-pager can still be moved, and its quote leaves with it", async () => {
  const d = filled(); saved(d.run("spec", { feature: "export", problem: "They retype it.", scope: "A button.", done: ["It opens in Excel."], quotes: [{ feedback: "one", text: "Please let me export the week." }] }));
  const s = await server(d);
  try {
    assert.equal(await s.post("feedback", { id: "one", action: "keep" }), 200); assert.equal(await s.post("feedback", { id: "one", action: "reopen" }), 200);
    assert.equal(await s.post("feedback", { id: "one", action: "ignore" }), 200); assert.deepEqual(d.read().specs[0].quotes, []);
  } finally { s.close(); }
});

test("two features become one, the change can be taken back, and a later run does not bring the first one back", async () => {
  const d = filled(); saved(d.run("features", { features: [{ id: "csv", title: "CSV files", value: 2, effort: 2 }] })); const s = await server(d);
  try {
    const r = await s.send("feature", { id: "export", action: "merge", into: "csv" }); assert.ok(r.ok); assert.deepEqual(r.latest.features.map((f) => f.id), ["csv"]); assert.ok(r.latest.feedback.every((f) => f.feature === "csv"));
    assert.ok((await s.send("undo", { token: r.undo })).ok); assert.equal(d.read().features.length, 2);
    assert.equal(await s.post("feature", { id: "export", action: "merge", into: "csv" }), 200);
    saved(d.run("features", { features: [FEATURE] })); assert.equal(d.read().features.length, 1);
    assert.equal(await s.post("feature", { id: "csv", title: "Export as a file" }), 200); saved(d.run("features", { features: [{ id: "csv", title: "CSV files" }] })); assert.equal(d.read().features[0].title, "Export as a file");
  } finally { s.close(); }
});

test("a customer's own words are kept as written, and one refused request does not hold back the rest", () => {
  const d = filled(); fs.writeFileSync(path.join(d.root, "feedback/dash.txt"), "Hi team \u2014 we need SSO before we can renew.");
  const r = d.run("feedback", { feedback: [{ ...ask("dash", "mesa", "Hi team \u2014 we need SSO before we can renew."), file: "feedback/dash.txt", source: "hubspot", sourceName: "HubSpot", received: "2026-01-05" }, ask("bad", "mesa", "Nobody wrote this one.")] });
  assert.ok(r.ok); assert.equal(r.refused.length, 1); assert.ok(d.read().feedback.some((f) => f.id === "dash"));
  saved(d.run("feedback", { feedback: [{ ...ask("again", "mesa", "Please let me export the week.") }] })); assert.ok(!d.read().feedback.some((f) => f.id === "again"));
});

test("a feedback file that is gone does not stop the work", async () => {
  const d = filled(); fs.rmSync(path.join(d.root, "feedback/mail.txt")); const s = await server(d);
  try { assert.equal(await s.post("feedback", { id: "one", action: "keep" }), 200); } finally { s.close(); }
});

test("the page and the agents saving at once lose nothing", async () => {
  const d = filled(), s = await server(d);
  try {
    const { execFile } = await import("node:child_process"), jobs = [];
    for (let i = 0; i < 6; i++) { const f = path.join(d.root, `t${i}.json`); fs.writeFileSync(f, JSON.stringify({ themes: [{ id: "t" + i, title: "Theme " + i }] })); jobs.push(new Promise((ok) => execFile(process.execPath, [path.join(d.dir, "product.mjs"), "themes", "@" + f], { env: d.env }, ok))); }
    for (let i = 0; i < 6; i++) jobs.push(s.post("feature", { action: "add", title: "\u05d9\u05d9\u05e6\u05d5\u05d0 " + i }));
    await Promise.all(jobs); assert.equal(d.read().themes.length, 7); assert.equal(d.read().features.length, 7);
  } finally { s.close(); }
});

test("a desk that cannot be opened is never replaced by an empty one", { skip: process.getuid && process.getuid() === 0 }, () => {
  const d = filled(), f = path.join(d.dir, "data/latest.json"); fs.chmodSync(f, 0); assert.equal(d.run("themes", { themes: [{ id: "x1", title: "X" }] }).ok, false); fs.chmodSync(f, 0o644); assert.equal(d.read().features.length, 1);
});

test("the page has the example film and the box for the person's own tools", () => {
  const html = fs.readFileSync(path.join(SRC, "index.html"), "utf8"); assert.match(html, /film\.play\(/); assert.match(html, /FamilyTools\(/); assert.match(html, /FamilyAdd\(/);
  assert.ok(fs.existsSync(path.join(SRC, "tools/README.md")));
});

test("the page carries everything itself, as Cabinet Cloud needs", () => {
  const html = fs.readFileSync(path.join(SRC, "index.html"), "utf8");
  assert.doesNotMatch(html, /<script[^>]+src=|<link[^>]+href="(?!https:)/);
});
