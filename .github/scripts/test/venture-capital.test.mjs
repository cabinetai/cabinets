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

test("a value is the whole number in its quote, with its unit, and a runway may be written in words", () => {
  const f = fund(), save = (cash, quote, months, said) => f.run(["companies"], { companies: [{ id: "rye", name: "Rye", update: { month: "2026-11", received: inDays(-5), file: "mail/nov.eml", via: "gmail", cash: { value: cash, quote }, runway: { months, quote: said } } }] });
  f.put("mail/nov.eml", "We have $700K in the bank. That gives us 5.5 months of runway. We have five months of cash. Net burn \u2014 $12K.");
  const five = "We have five months of cash.", bank = "We have $700K in the bank.";
  refused(save("$700", bank, 5, five), /not in its quote/); refused(save("$700K", bank, 5, "That gives us 5.5 months of runway."), /does not say 5/);
  saved(save("$700K", bank, 5, five)); saved(save("$12K", "Net burn \u2014 $12K.", 5.5, "That gives us 5.5 months of runway."));
});

test("a company's own figures stay out of the letter, and a fund's own number that is the same amount does not count", () => {
  const f = fund(); f.put("mail/nov.eml", MAIL); saved(f.run(["companies"], company("$700K", "We have $700K in the bank.")));
  const letter = (text, more) => f.run(["letter"], { quarter: "Q4 2026", drafted: inDays(0), paras: [{ id: "news", text, ...more }] });
  for (const t of ["Rye has $700K in the bank.", "Rye has five months of cash left.", "Rye needs a bridge.", "Rye burns $55K each month."]) { refused(letter(t), /Fund-level figures only/); refused(letter(t, { hand: true }), /Fund-level figures only/); }
  saved(letter("Our fees fell by $700K."));
});

test("an OK to send the letter holds only for the words the person saw", async () => {
  const f = fund(), draft = (text) => ({ quarter: "Q4 2026", drafted: inDays(0), paras: [{ id: "open", text }] }); saved(f.run(["letter"], draft("A good quarter."))); const s = await server(f);
  try {
    assert.equal((await s.post("letter", { action: "asked" })).status, 200); saved(f.run(["letter"], draft("A good quarter."))); assert.ok(f.read().letter.askedOn);
    saved(f.run(["letter"], draft("A great quarter."))); refused(f.run(["letter", "sent"]), /as it reads now/);
    assert.equal((await s.post("letter", { action: "asked" })).status, 200); saved(f.run(["letter", "sent"]));
  } finally { s.close(); }
});

test("a deal at IC is offered a term sheet, and an intro with no round gets none", async () => {
  const f = fund(); saved(f.run(["deals"], { deals: [deal("oat", { stage: "ic" })] })); saved(f.run(["intros"], { intros: [{ id: "intro-nib", company: "Nib", from: "Ann Lee", day: inDays(-1), subject: "Nib", via: "gmail" }] })); const s = await server(f);
  try {
    assert.equal((await s.post("decide", { id: "oat", v: "offer" })).status, 200); assert.equal(f.read().deals[0].stage, "term-sheet");
    assert.equal((await s.post("intro", { id: "intro-nib", action: "add" })).status, 200); assert.equal(f.read().deals[1].round, undefined);
  } finally { s.close(); }
});

test("a board brief keeps the update it quotes, and a source stays valid after its app is taken off", () => {
  const f = fund(); f.put("mail/nov.eml", MAIL + " We need an intro to Millbrook."); f.put("mail/dec.eml", "MRR is $60K."); f.put("fund/.data/shared.json", '{"addedApps":["slack"]}');
  saved(f.run(["companies"], company("$700K", "We have $700K in the bank."))); saved(f.run(["deals"], { deals: [deal("oat", { via: "slack" })] }));
  saved(f.run(["boards"], { boards: [{ id: "rye-board", company: "rye", asks: [{ id: "intro", text: "We need an intro to Millbrook." }], changed: [] }] }));
  f.put("fund/.data/shared.json", '{"addedApps":[]}');
  saved(f.run(["companies"], { companies: [{ id: "rye", name: "Rye", update: { month: "2026-12", received: inDays(0), file: "mail/dec.eml", via: "gmail", revenue: { value: "$60K", quote: "MRR is $60K." } } }] }));
  assert.equal(f.read().boards[0].asks[0].file, "mail/nov.eml"); refused(f.run(["deals"], { deals: [deal("nib", { via: "slack" })] }), /via is one of/);
});

test("a changed document never stands beside the words of the one before", () => {
  const f = fund(), root = path.dirname(f.dir), src = path.join(root, "in/deck.pdf"), old = "One line only the first deck has in it"; f.put("in/deck.pdf", "one"); f.put("in/one.txt", old);
  saved(f.run(["keep", "oat", src, "--text", path.join(root, "in/one.txt")])); saved(f.run(["quote", "data-room/oat/deck.pdf", old]));
  f.put("in/deck.pdf", "two"); refused(f.run(["keep", "oat", src, "--text", path.join(root, "in/none.txt")]), /Nothing was changed/); assert.equal(fs.readFileSync(path.join(root, "data-room/oat/deck.pdf"), "utf8"), "one");
  saved(f.run(["keep", "oat", src])); refused(f.run(["quote", "data-room/oat/deck.pdf", old]), /no text beside it/);
});

test("a desk with one damaged list is not saved over", () => {
  const f = fund(), text = '{"deals":[],"companies":{"bad":"damaged"}}'; f.put("fund/data/latest.json", text);
  refused(f.run(["business", "Birch Lane"]), /damaged at companies/); assert.equal(fs.readFileSync(f.file, "utf8"), text);
});

test("an intro with no mail has no day, and the deck's own name is not taken for a mail", () => {
  const f = fund(); f.put("data-room/nib/scan.pdf", "deck");
  const intro = (more) => f.run(["intros"], { intros: [{ id: "nib", company: "Nib", from: "Came in directly", subject: "scan.pdf", deck: "data-room/nib/scan.pdf", via: "file", ...more }] });
  saved(intro()); assert.equal(f.read().intros[0].day, undefined);
  saved(intro({ day: inDays(0) })); assert.equal(f.read().intros[0].day, undefined);
});

test("bare numbers carry the unit their file states, and a correction in a second mail does not cost the other figures", () => {
  const f = fund(), month = "2026-11", received = inDays(-5), file = "mail/nov.eml", via = "gmail";
  f.put(file, "In $000s. MRR 212. Net burn 90. Cash in bank 1,920."); f.put("mail/fix.eml", "Cash in bank is $1.72M, not $1.92M, so 19 months of runway.");
  const said = "Cash in bank is $1.72M, not $1.92M, so 19 months of runway.", fix = "mail/fix.eml";
  const save = (unit, cashFile) => f.run(["companies"], { companies: [{ id: "rye", name: "Rye", update: { month, received, file, via, unit, revenue: { value: "212", quote: "MRR 212." }, cash: { value: "$1.72M", quote: said, file: cashFile }, runway: { months: 19, quote: said, file: cashFile } } }] });
  const unit = { currency: "USD", scale: "thousands", quote: "In $000s." };
  refused(save({ ...unit, quote: "In EUR 000s." }, fix), /word for word/); refused(save(unit, file), /word for word/);
  saved(save(unit, fix)); const u = f.read().companies[0].update;
  assert.equal(u.revenue.value, "212"); assert.equal(u.unit.currency, "USD"); assert.equal(u.cash.file, fix);
});

test("a file added on the page lands in its folder, writes over nothing, and stays inside the cabinet", async () => {
  const f = fund(), root = path.dirname(f.dir), s = await server(f);
  const add = (name, text, role) => { const b = Buffer.from(text); return s.post("file", { upload: "u" + Math.random().toString(36).slice(2, 12).padEnd(10, "0"), name, part: 0, parts: 1, size: b.length, data: b.toString("base64") }, role); };
  try {
    assert.equal((await add("deck.pdf", "one", "viewer")).status, 403);
    for (const [name, to] of [["deck.pdf", "data-room/deck.pdf"], ["Nov.eml", "mail/Nov.eml"], ["cal.ics", "calendar/cal.ics"]]) { assert.equal((await add(name, "one")).status, 200); assert.equal(fs.readFileSync(path.join(root, to), "utf8"), "one"); }
    const second = await add("deck.pdf", "two"); assert.equal(second.status, 200); assert.notEqual(second.file, "data-room/deck.pdf"); assert.equal(fs.readFileSync(path.join(root, "data-room/deck.pdf"), "utf8"), "one");
    assert.equal((await add("deck.pdf", "one")).same, true);
    await add("../../out.pdf", "x"); assert.equal(fs.existsSync(path.join(root, "../out.pdf")), false); assert.equal(fs.existsSync(path.join(root, "out.pdf")), false);
  } finally { s.close(); }
});

test("the page loads no file beside it: on Cabinet Cloud only the owner could", () => {
  const page = fs.readFileSync(path.join(SRC, "index.html"), "utf8");
  assert.deepEqual([...page.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="(?!https:|data:|#)[^"]*"/g)].map((m) => m[0]), []);
});

test("a corrected update keeps both figures, their own files and its unit when it moves into history", () => {
  const f = fund(), file = "mail/nov.eml", fix = "mail/fix.eml", said = "Cash in bank is $1.72M, not $1.92M.", unit = { currency: "USD", scale: "thousands", quote: "In $000s." };
  f.put(file, "In $000s. MRR 212. Cash in bank 1,920."); f.put(fix, said); f.put("mail/dec.eml", "MRR is $230K."); f.put("mail/jan.eml", "MRR is $240K.");
  const save = (update) => saved(f.run(["companies"], { companies: [{ id: "rye", name: "Rye", update: { received: inDays(-5), via: "gmail", ...update } }] }));
  const kept = { month: "2026-11", file, unit, revenue: { value: "212", quote: "MRR 212." }, cash: { value: "$1.72M", quote: said, file: fix } };
  save(kept);
  // Twice: the month is read back from the desk and checked again at every save after the one that moved it.
  for (const [month, name, value] of [["2026-12", "dec", "$230K"], ["2027-01", "jan", "$240K"]]) {
    save({ month, file: `mail/${name}.eml`, revenue: { value, quote: `MRR is ${value}.` } });
    assert.deepEqual(f.read().companies[0].history.find((h) => h.month === "2026-11"), kept);
  }
  const older = (cash) => f.run(["companies"], { companies: [{ id: "oat", name: "Oat", update: { month: "2026-12", received: inDays(-5), file: "mail/dec.eml", via: "gmail", revenue: { value: "$230K", quote: "MRR is $230K." } }, history: [{ month: "2026-11", file, cash }] }] });
  refused(older({ value: "$1.72M", quote: said }), /word for word/); saved(older({ value: "$1.72M", quote: said, file: fix }));
});
