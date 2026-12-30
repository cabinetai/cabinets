// The Venture Capital template's helper (venture-capital/fund/fund.mjs) and page server, each run the way Cabinet runs them, on a copy.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, fork, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../venture-capital/fund");
const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const inDays = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const deal = (id, more) => ({ id, company: "Farm " + id, what: "Grain", round: "Seed", stage: "partner", introBy: "Came in directly", broughtBy: "Lee", added: inDays(-9), decide: "First look", via: "gmail", ...more });
const MAIL = "MRR is $55K. We have $700K in the bank. That gives us 5 months of runway.";
const company = (cash, quote) => ({ companies: [{ id: "rye", name: "Rye", what: "Bread", update: { month: "2026-11", received: inDays(-5), file: "mail/nov.eml", via: "gmail", cash: { value: cash, quote }, runway: { months: 5, quote: "That gives us 5 months of runway." } } }] });

function fund() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vc-")), dir = path.join(root, "fund"); dirs.push(root);
  fs.cpSync(SRC, dir, { recursive: true });
  const env = { ...process.env, CABINET_APP_DIR: dir, CABINET_WORKSPACE_DIR: root }, file = path.join(dir, "data/latest.json");
  const put = (f, words) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), words); };
  const arg = (json) => { const f = path.join(root, `in-${Math.random()}.json`); fs.writeFileSync(f, JSON.stringify(json)); return "@" + f; };
  const cli = (cmd, json) => [path.join(dir, "fund.mjs"), ...cmd, ...(json ? [arg(json)] : [])];
  const run = (cmd, json) => { const r = spawnSync(process.execPath, cli(cmd, json), { env, encoding: "utf8" }); return JSON.parse(r.stdout || JSON.stringify({ ok: false, error: r.stderr })); };
  const later = (cmd, json) => new Promise((done) => execFile(process.execPath, cli(cmd, json), { env }, (e, out) => done(JSON.parse(out))));
  return { dir, env, file, put, run, later, read: () => JSON.parse(fs.readFileSync(file, "utf8")) };
}
const saved = (r) => { assert.ok(r.ok, JSON.stringify(r)); return r; };
const refused = (r, why) => { assert.equal(r.ok, false); assert.match(JSON.stringify(r), why); };

async function server(f) {
  const kid = fork(path.join(f.dir, "server/main.mjs"), { env: { ...f.env, CABINET_APP_TOKEN: "t", CABINET_APP_PATH: "fund" } });
  const port = await new Promise((ready) => kid.on("message", (m) => m.type === "ready" && ready(m.port)));
  const post = async (route, body, role = "owner") => {
    const r = await fetch(`http://127.0.0.1:${port}/${route}`, { method: "POST", headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Lee", role })) }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  return { post, close: () => kid.kill() };
}

test("a number is quoted word for word from the founder's own mail", () => {
  const f = fund(); f.put("mail/nov.eml", MAIL);
  refused(f.run(["companies"], company("$800K", "We have $800K in the bank.")), /word for word/);
  refused(f.run(["companies"], company("$800K", "We have $700K in the bank.")), /not in its quote/);
  saved(f.run(["companies"], company("$700K", "We have $700K in the bank.")));
});

test("a record can come from an app the person added on the page, and from no other", () => {
  const f = fund(), slack = { deals: [deal("oat", { via: "slack" })] };
  refused(f.run(["deals"], slack), /via is one of/);
  f.put("fund/.data/shared.json", '{"addedApps":["slack"]}'); saved(f.run(["deals"], slack)); assert.equal(f.read().deals[0].via, "slack");
});

test("the LP letter carries no company's runway", () => {
  const f = fund(); f.put("mail/nov.eml", MAIL); saved(f.run(["companies"], company("$700K", "We have $700K in the bank.")));
  refused(f.run(["letter"], { quarter: "Q4 2026", drafted: inDays(0), paras: [{ id: "news", text: "Rye has 5 months of runway." }] }), /runway/);
});

test("a partner's decision stays, whatever the agent saves later, and a viewer changes nothing", async () => {
  const f = fund(); saved(f.run(["deals"], { deals: [deal("oat")] })); const s = await server(f);
  try {
    assert.equal((await s.post("decide", { id: "oat", v: "pass" }, "viewer")).status, 403);
    assert.equal(f.read().deals[0].stage, "partner");
    assert.equal((await s.post("decide", { id: "oat", v: "pass" })).status, 200);
    saved(f.run(["deals"], { deals: [deal("oat")] })); assert.equal(f.read().deals[0].stage, "passed");
  } finally { s.close(); }
});

test("saves at the same moment all land, the agents' and the partners', also after a process that stopped", async () => {
  const f = fund(), ids = [0, 1, 2, 3], s = await server(f), gone = spawnSync(process.execPath, ["-e", "0"]).pid;
  saved(f.run(["deals"], { deals: ids.map((i) => deal("p" + i)) }));
  try {
    fs.writeFileSync(f.file + ".lock", `${gone}-stopped`); const then = new Date(Date.now() - 60000); fs.utimesSync(f.file + ".lock", then, then);
    const agents = Array.from({ length: 8 }, (_, i) => f.later(["deals"], { deals: [deal("a" + i)] }));
    const page = ids.map((i) => s.post("move", { id: "p" + i, stage: "diligence" }));
    (await Promise.all(agents)).forEach(saved); (await Promise.all(page)).forEach((r) => assert.equal(r.status, 200, JSON.stringify(r)));
    const deals = f.read().deals;
    assert.equal(deals.length, 12); assert.equal(deals.filter((d) => d.stage === "diligence").length, 4);
  } finally { s.close(); }
  assert.deepEqual(fs.readdirSync(path.dirname(f.file)).filter((x) => /lock|tmp/.test(x)), []);
});

test("a damaged desk is never written over, by an agent or from the page", async () => {
  const f = fund(); f.put("fund/data/latest.json", '{"dea'); const s = await server(f);
  try {
    refused(f.run(["deals"], { deals: [deal("oat")] }), /cannot be read/);
    assert.equal((await s.post("move", { id: "oat", stage: "diligence" })).status, 409);
    assert.equal((await s.post("seed", { desk: {} })).status, 409);
  } finally { s.close(); }
  assert.equal(fs.readFileSync(f.file, "utf8"), '{"dea');
});
