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
  return { go, port, close: () => kid.kill() };
}
const full = (d) => JSON.parse(fs.readFileSync(path.join(d.dir, ".data/full.json"), "utf8"));
// A manager says everyone may see the new documents.
const share = async (d, s) => assert.equal((await s.go("share", { rows: full(d).held.map((h) => ({ id: h.id, who: "everyone" })) })).status, 200);
// The same, as a named viewer.
const fetchAs = async (s, name, route, body) => { const r = await fetch(`http://127.0.0.1:${s.port}/${route}`, { method: "POST", headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name, role: "viewer" })) }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };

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

test("an added file never replaces one that is there, waits where staff cannot open it, and staff cannot add", async () => {
  const d = filled(), s = await server(d), F = path.join(d.root, "files");
  try {
    let r = await s.go("file?name=prices.md", "Another list, newer."); assert.equal(r.status, 200); assert.notEqual(r.body.path, "files/prices.md");
    assert.ok(fs.readFileSync(path.join(F, "prices.md"), "utf8").includes(RULE)); assert.equal(fs.readFileSync(path.join(d.dir, ".data/private", r.body.path), "utf8"), "Another list, newer."); assert.equal(fs.existsSync(path.join(d.root, r.body.path)), false);
    r = await s.go("file?name=" + encodeURIComponent("../../out.md"), "x"); assert.equal(fs.existsSync(path.join(d.root, "../out.md")) || fs.existsSync(path.join(d.root, "out.md")), false); if (r.status === 200) assert.ok(r.body.path.startsWith("files/"));
    assert.ok((await s.go("file?name=run.sh", "x")).status >= 400); assert.equal((await s.go("file?name=a.md", "x", "viewer")).status, 403);
  } finally { s.close(); }
});

test("a managers-only document leaves nothing of itself in the staff copy", async () => {
  const d = filled(), s = await server(d);
  try {
    await share(d, s); assert.ok(d.staff().includes("$39")); assert.equal((await s.go("private", { path: "files/pay.md", on: true })).status, 200);
    assert.equal(d.staff().includes("$39"), false); assert.equal(d.staff().includes('"title":"pay'), false); assert.equal(JSON.stringify((await s.go("full", undefined, "viewer")).body).includes("$39"), false); assert.equal(fs.existsSync(path.join(d.root, "files/pay.md")), false);
    assert.notEqual((await s.go("source?path=files/pay.md", undefined, "viewer")).status, 200);
  } finally { s.close(); }
});

test("people who got an answer that was corrected are told, and only when the owner says so", async () => {
  const d = filled(), s = await server(d), fix = () => JSON.parse(fs.readFileSync(path.join(d.dir, ".data/full.json"), "utf8")).fixes;
  try {
    await share(d, s); saved(d.put({ staff: [["Ben", "whatsapp"], ["Aisha", "slack"]].map(([who, where]) => ({ id: "s-" + who.toLowerCase(), q: "How long is a quote valid?", who, where, asked: "2026-12-01T08:00:00Z", draft: "30 days.", answer: "a-quote", sources: quote.sources })) }));
    await s.go("staff", { ids: ["s-ben"], status: "copied" }); await s.go("staff", { ids: ["s-aisha"], status: "asked" }); saved(d.put({ staff: [{ id: "s-aisha", q: "How long is a quote valid?", who: "Aisha", where: "slack", asked: "2026-12-01T08:00:00Z", draft: "30 days.", answer: "a-quote", sources: quote.sources, status: "sent" }] }));
    const ask = await fetchAs(s, "Sofia", "ask", { q: "How long is a quote valid?" }); assert.equal(ask.body.found, "a-quote");
    let r = await s.go("note", { answer: "a-quote", text: "14 days." }); assert.deepEqual(fix()[0].people.map((p) => p.who).sort(), ["Aisha", "Ben", "Sofia"]); assert.match(fix()[0].draft, /14 days/);
    // An undo tells nobody, and doing it again brings them back.
    r = await s.go("undo", { id: r.body.latest.edits.at(-1).id }); assert.equal(fix().length, 0); await s.go("undo", { id: r.body.latest.edits.at(-1).id }); assert.equal(fix()[0].people.length, 3);
    // Staff see only what changed for the people who asked on the page; Brain sends nothing the owner did not approve.
    assert.equal(d.staff().includes("Sofia"), false);
    const staff = (await fetch(`http://127.0.0.1:${s.port}/full`, { headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Sofia", role: "viewer" })) } }).then((x) => x.json())).latest.fixes[0]; assert.deepEqual(staff.people.map((p) => p.who), ["Sofia"]); assert.equal(staff.draft || staff.old, undefined);
    assert.equal(d.put({ fixes: [{ id: "x-a-quote", who: "Aisha", status: "sent" }] }).ok, false); assert.equal(d.run().text.includes("CORRECTIONS_TO_SEND"), false);
    assert.equal((await s.go("told", { id: "x-a-quote", do: "asked" }, "editor")).status, 403); assert.equal((await s.go("told", { id: "x-a-quote", do: "skip" }, "viewer")).status, 403);
    assert.equal((await s.go("told", { id: "x-a-quote", do: "asked" })).status, 200); assert.match(d.run().text, /CORRECTIONS_TO_SEND x-a-quote to Aisha by slack/); saved(d.put({ fixes: [{ id: "x-a-quote", who: "Aisha", status: "sent" }] }));
    assert.equal((await fetchAs(s, "Tom", "told", { id: "x-a-quote", do: "seen" })).status, 409); assert.equal((await fetchAs(s, "Sofia", "told", { id: "x-a-quote", do: "seen" })).status, 200);
    assert.deepEqual(fix()[0].people.filter((p) => p.status === "waiting").map((p) => p.who), ["Ben"]);
    // Corrected again: everyone still has old words, whoever was told in between.
    await s.go("note", { answer: "a-quote", text: "21 days." }); assert.equal(fix()[0].people.filter((p) => p.status === "waiting").length, 3);
    // Made managers only: the message and the staff copy no longer hold the answer.
    await s.go("private", { id: "a-quote", on: true }); assert.equal(fix()[0].draft.includes("21"), false); assert.equal(d.staff().includes("21 days"), false);
  } finally { s.close(); }
});

test("an answer Brain writes again from a changed document tells people only when a figure they were given is gone", async () => {
  const d = filled(), s = await server(d), fixes = () => JSON.parse(fs.readFileSync(path.join(d.dir, ".data/full.json"), "utf8")).fixes;
  try {
    await share(d, s); await fetchAs(s, "Sofia", "ask", { q: quote.q });
    saved(d.put({ answers: [{ ...quote, a: "They are valid for 30 days." }] })); assert.equal(fixes().length, 0);
    const now = "Quotes are valid for 45 days."; fs.writeFileSync(path.join(d.root, "files/prices.md"), now);
    saved(d.put({ answers: [{ ...quote, a: "45 days.", sources: [{ path: "files/prices.md", quote: now }] }] })); assert.equal(fixes()[0].people[0].who, "Sofia"); assert.equal(fixes()[0].now, "45 days.");
  } finally { s.close(); }
});

test("a new document, and the answers from it, stay away from staff until a manager shares it", async () => {
  const d = desk(); saved(d.run("own")); fs.writeFileSync(path.join(d.root, "files/salaries 2026.csv"), "Name,Salary\nTom Hill,$48000\nAna Cruz,$51000\n");
  saved(d.put({ company: "Harbor Roofing", answers: [quote] })); const s = await server(d);
  try {
    assert.equal(full(d).held.length, 3); assert.deepEqual(full(d).held.filter((h) => h.why).map((h) => h.path), ["files/salaries 2026.csv"]);
    assert.equal(d.staff().includes("30 days"), false); assert.equal((await s.go("source?path=files/prices.md", undefined, "viewer")).status, 403);
    // An editor never learns of the pay list; the owner decides.
    assert.equal(JSON.stringify((await s.go("full", undefined, "editor")).body).includes("salaries"), false); assert.equal((await s.go("share", { rows: [{ id: full(d).held.find((h) => h.why).id, who: "everyone" }] }, "editor")).status, 404);
    assert.equal((await s.go("share", { rows: full(d).held.map((h) => ({ id: h.id, who: h.why ? "owner" : "everyone" })) })).status, 200);
    assert.ok(d.staff().includes("30 days")); assert.equal(d.staff().includes("salaries"), false); assert.equal(fs.existsSync(path.join(d.root, "files/salaries 2026.csv")), false);
    assert.equal((await s.go("source?path=" + encodeURIComponent("files/salaries 2026.csv"), undefined, "editor")).status, 403); assert.equal((await s.go("source?path=" + encodeURIComponent("files/salaries 2026.csv"))).status, 200);
    // Shared again, it is back in its place.
    assert.equal((await s.go("private", { path: "files/salaries 2026.csv", who: "everyone" })).status, 200); assert.ok(fs.existsSync(path.join(d.root, "files/salaries 2026.csv")));
  } finally { s.close(); }
});

test("nobody gets the words another person asked or checked, and someone Cabinet does not name is staff", async () => {
  const d = filled(), s = await server(d);
  try {
    await share(d, s); await s.go("check", { text: "Dear Tom, your bonus is $9000." }); await s.go("ask", { q: "can I let Tom go?" });
    const other = await fetch(`http://127.0.0.1:${s.port}/full`, { headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Lee", role: "editor" })) } }).then((r) => r.text());
    for (const t of [d.staff(), other]) assert.equal(/bonus|let Tom go/.test(t), false);
    const nobody = await fetch(`http://127.0.0.1:${s.port}/full`, { headers: { "x-cabinet-app-token": "t" } }).then((r) => r.json()); assert.equal(nobody.latest.view, "staff");
    const f = (await s.go("check", { text: "Your bonus is $9000.", save: false })).body.findings; assert.equal(f[0].state, "unknown");
  } finally { s.close(); }
});

test("a question with another amount, or a second half, is not answered by the wrong page", async () => {
  const { lookup } = await import("file://" + path.join(SRC, "server/lib.mjs"));
  const items = [{ id: "yes", q: "Can I ok a $650 repair without asking the owner?", text: "Yes for $650." }, { id: "key", q: "How much is a lost key?", text: "$35." }, { id: "late", q: "What is the late rent fee?", text: "$85." }, { id: "days", q: "How many holiday days do I get?", text: "25." }, { id: "carry", q: "Can I carry over holiday days?", text: "Five." }];
  assert.equal(lookup(items, "can i ok a $650 repair without asking the owner").hit.id, "yes"); assert.equal(lookup(items, "can i ok a $950 repair without asking the owner").hit, undefined);
  const two = lookup(items, "late rent fee and do we allow pets?"); assert.deepEqual(two.rows.map((r) => r.hit && r.hit.id), ["late", null]); assert.equal(lookup(items, "holiday").which.length, 2);
});

test("nothing open or published is dropped to make room", () => {
  const d = filled(), l = full(d), many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  l.private = many(130, (i) => ({ id: "p-" + i, path: "files/x" + i + ".md", by: "Dana", at: l.generatedAt })); l.notes = many(650, (i) => ({ id: "n-" + i, q: "Thing " + i, text: "It is " + i, by: "Dana", at: l.generatedAt })); l.gaps = many(300, (i) => ({ id: "g-" + i, kind: "none", q: "Open " + i, status: "open", at: l.generatedAt }));
  fs.writeFileSync(path.join(d.dir, ".data/full.json"), JSON.stringify(l)); saved(d.put({ company: "Harbor Roofing" }));
  const f = full(d); assert.deepEqual([f.private.length, f.notes.length, f.gaps.length], [130, 650, 300]);
});

// ── Findings of the review on pull request 153. ──
const asOf = async (s, role, route) => { const r = await fetch(`http://127.0.0.1:${s.port}/${route}`, { headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Eli", role })) } }); return { status: r.status, text: await r.text() }; };
const minutesAgo = (n) => { const d = new Date(Date.now() - n * 60000), p = (x) => String(x).padStart(2, "0"); return { day: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`, time: `${p(d.getHours())}:${p(d.getMinutes())}` }; };

test("a private file stays private however its path is spelled", async () => {
  const d = filled(), s = await server(d);
  try {
    await share(d, s); assert.equal((await s.go("private", { path: "files/pay.md", who: "owner" })).status, 200);
    for (const role of ["editor", "viewer"]) for (const p of ["files/pay.md", "files/./pay.md", "files\\pay.md", "files/x/../pay.md", "files/PAY.md"]) for (const route of ["source", "original"]) { const r = await asOf(s, role, `${route}?path=${encodeURIComponent(p)}`); assert.ok(r.status >= 400 && !r.text.includes("$39"), `${role} ${route} ${p}`); }
    assert.equal((await asOf(s, "owner", "source?path=files/pay.md")).status, 200);
  } finally { s.close(); }
});

test("an answer that stands on a private team answer is private too", async () => {
  const d = filled(), s = await server(d);
  try {
    await share(d, s); const id = (await s.go("note", { q: "What is the spare key code?", text: "The spare key code is 4471." })).body.id;
    saved(d.put({ answers: [{ id: "a-key", q: "How do I open the store room?", a: "Use the spare key code, 4471.", topic: "Access", sources: [{ note: id }] }] })); assert.ok(d.staff().includes("4471"));
    assert.equal((await s.go("private", { id, on: true })).status, 200); assert.equal(d.staff().includes("4471"), false);
  } finally { s.close(); }
});

test("a chat line with a date that does not exist does not stop a save", async () => {
  const d = filled(); fs.mkdirSync(path.join(d.root, "slack")); fs.writeFileSync(path.join(d.root, "slack/2026-11.md"), "**2026-13-01 08:00 · Ben:** The key for Maple Court is at the desk.\n");
  saved(d.put({ sites: [{ id: "st-maple", name: "Maple Court" }] }));
});

test("a long document is read once for each save", () => {
  const d = filled(); fs.writeFileSync(path.join(d.root, "files/maple.md"), "# Maple Court\n\n" + Array.from({ length: 3000 }, (x, n) => `- The gate code for door ${n} must be asked at the desk, never shared.`).join("\n"));
  const t = Date.now(); saved(d.put({ sites: [{ id: "st-maple", name: "Maple Court" }] })); assert.ok(Date.now() - t < 6000, `${Date.now() - t} ms`);
});

test("a newer rule also reaches the team's own correction, and undo puts it back", async () => {
  const d = filled(), s = await server(d);
  try {
    fs.writeFileSync(path.join(d.root, "files/miles-old.md"), "Mileage is 58 cents a mile."); fs.writeFileSync(path.join(d.root, "files/miles-new.md"), "From November 1 mileage is 67 cents a mile.");
    const old = { path: "files/miles-old.md", quote: "Mileage is 58 cents a mile.", date: "2026-01-01" }, a = (id, q) => ({ id, q, a: "58 cents a mile.", topic: "Money", sources: [old] });
    saved(d.put({ answers: [a("a-mile", "What is the mileage rate?"), a("a-van", "What do I get for my own van?")] }));
    assert.equal((await s.go("note", { answer: "a-mile", text: "58 cents, sent in by Friday." })).status, 200); assert.equal((await s.go("note", { answer: "a-van", text: "The same as for a car." })).status, 200);
    saved(d.put({ changes: [{ id: "c-mile", title: "Mileage: 58 to 67 cents", topic: "Money", q: "What is the mileage rate?", old, new: { path: "files/miles-new.md", quote: "From November 1 mileage is 67 cents a mile.", date: "2026-11-01" } }] }));
    let r = await s.go("change", { id: "c-mile", do: "update" }); assert.equal(r.status, 200, JSON.stringify(r.body.error));
    const text = (x) => full(d).notes.find((n) => n.answer === x).text; assert.equal(text("a-mile"), "67 cents, sent in by Friday."); assert.equal(text("a-van"), "The same as for a car.");
    assert.deepEqual(full(d).flags.filter((f) => f.status === "open").map((f) => f.target), ["a-van"]);
    r = await s.go("change", { id: "c-mile", do: "undo" }); assert.equal(r.status, 200, JSON.stringify(r.body.error)); assert.equal(text("a-mile"), "58 cents, sent in by Friday."); assert.equal(full(d).flags.length, 0);
  } finally { s.close(); }
});

test("a checked range is fixed at the end that is wrong", async () => {
  const d = filled(), s = await server(d), rule = "Work only between 8am and 5pm on weekdays.";
  try {
    fs.writeFileSync(path.join(d.root, "files/hours.md"), rule); saved(d.put({ answers: [{ id: "a-hours", q: "When may we work?", a: "Between 8am and 5pm on weekdays.", topic: "Hours", sources: [{ path: "files/hours.md", quote: rule }] }] }));
    const at = async (text) => (await s.go("check", { text, save: false })).body.findings.map((f) => [f.said, f.state, f.to]);
    assert.deepEqual(await at("Work only between 8am and 6pm on weekdays."), [["8am", "match", undefined], ["6pm", "clash", "5pm"]]);
    assert.deepEqual((await at("Work only between 7am and 6pm on weekdays.")).map((x) => x[2]), [undefined, undefined]);
  } finally { s.close(); }
});

test("two questions one person asks in the same minute are both kept", () => {
  const d = filled(), { day, time } = minutesAgo(90), one = "How do I book time off?", two = "Where is the ladder kept?", rel = `slack/${day.slice(0, 7)}.md`;
  fs.mkdirSync(path.join(d.root, "slack")); fs.writeFileSync(path.join(d.root, rel), [one, two].map((t) => `**${day} ${time} · Ben:** ${t}`).join("\n") + "\n");
  const row = (q) => ({ who: "Ben", where: "slack", asked: `${day}T${time}:00`, topic: "Work", path: rel, quote: q });
  saved(d.put({ asked: [row(one)] })); assert.match(d.run("questions").text, /1 new, 1 already saved/);
  saved(d.put({ asked: [row(two)] })); saved(d.put({ asked: [row(two)] })); assert.deepEqual(full(d).asked.map((x) => x.q).sort(), [one, two].sort()); assert.match(d.run("questions").text, /0 new, 2 already saved/);
  const ask = (id, q) => ({ id, q, who: "Ben", where: "slack", asked: `${day}T${time}:00`, draft: "Quotes are valid for 30 days.", sources: quote.sources });
  saved(d.put({ staff: [ask("s-off", one)] })); saved(d.put({ staff: [ask("s-ladder", two)] })); saved(d.put({ staff: [ask("s-again", "Booking time off?")] })); assert.deepEqual(full(d).staff.map((x) => x.id).sort(), ["s-ladder", "s-off"]);
});

test("two files with the same name each keep their own copy", () => {
  const d = filled(), f = (n, t) => { const p = path.join(d.root, n, "policy.md"); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); return p; };
  const a = f("one", "Office policy, first."), b = f("two", "Site policy, second."), read = (n) => fs.readFileSync(path.join(d.dir, ".data/private/read/google-drive", n), "utf8");
  saved(d.run("keep", "google-drive", a, b)); assert.match(read("policy.md"), /first/); assert.match(read("policy 2.md"), /second/);
  f("two", "Site policy, changed."); assert.match(saved(d.run("keep", "google-drive", b)).text, /UPDATED .*policy 2\.md/); assert.match(read("policy.md"), /first/); assert.match(read("policy 2.md"), /changed/);
  // The first file is gone: a different one with its name still does not take the place of its copy.
  fs.rmSync(a); saved(d.run("keep", "google-drive", f("three", "Van policy, third."))); assert.match(read("policy.md"), /first/); assert.match(read("policy 3.md"), /third/);
  // Downloads are known by their id, whatever folder they land in and in whatever order they come.
  const t = (n, x) => f("tmp/" + n, x), put = (...a) => saved(d.run("keep", "notion", ...a)), note = (n) => fs.readFileSync(path.join(d.dir, ".data/private/read/notion", n), "utf8");
  assert.match(d.run("keep", "notion", t("a", "Rent policy.")).text, /NEEDS_ID/); put("--id", "p1", t("a", "Rent policy.")); put("--id", "p2", t("b", "Pets policy.")); assert.match(note("policy 2.md"), /Pets/);
  put("--id", "p2", t("c", "Pets policy, newer."), "--id", "p1", t("d", "Rent policy, newer.")); assert.match(note("policy.md"), /Rent policy, newer/); assert.match(note("policy 2.md"), /Pets policy, newer/); assert.equal(fs.readdirSync(path.join(d.dir, ".data/private/read/notion")).length, 2);
});

test("a save cut off between its two files is finished, and two writers never undo each other", async () => {
  const d = filled(), s = await server(d), latest = path.join(d.dir, "data/latest.json");
  try {
    await share(d, s); const before = d.staff(); fs.mkdirSync(latest + ".tmp");
    assert.equal((await s.go("private", { path: "files/pay.md", on: true })).status, 500); fs.rmdirSync(latest + ".tmp");
    assert.equal((await s.go("private", { path: "files/pay.md", on: true })).status, 200); assert.equal(d.staff().includes("$39"), false);
    fs.writeFileSync(latest, before); await s.go("ask", { q: "How long is a quote valid?" }); assert.equal(d.staff().includes("$39"), false);
    const lock = path.join(d.dir, ".data/lock"); fs.writeFileSync(lock, `${process.pid} ${os.hostname()} x`); setTimeout(() => fs.unlinkSync(lock), 600);
    const file = path.join(d.root, "p.json"); fs.writeFileSync(file, JSON.stringify({ answers: [{ ...quote, id: "a-two", q: "Do quotes run out?" }] }));
    const kid = fork(path.join(d.dir, "brain.mjs"), ["put", "@" + file], { env: d.env, cwd: d.root, silent: true }), done = new Promise((r) => kid.on("exit", r));
    const page = s.go("note", { q: "Where do we park?", text: "Behind the office." }); assert.equal(await done, 0); assert.equal((await page).status, 200);
    assert.ok(full(d).answers.some((x) => x.id === "a-two")); assert.ok(full(d).notes.some((x) => x.text === "Behind the office.")); assert.equal(fs.existsSync(lock), false);
    fs.writeFileSync(lock, `999999 ${os.hostname()} gone`); saved(d.put({ answers: [quote] }));
  } finally { s.close(); }
});

test("what the owner writes on their own empty page is never saved into the example", async () => {
  const d = desk(), s = await server(d);
  try {
    assert.equal((await s.go("note", { q: "Where do we park?", text: "Behind the office.", own: true })).status, 200); assert.equal(/\[DEMO\]/.test(full(d).company), false);
    assert.match(d.run("own").text, /NOT_EXAMPLE/); assert.deepEqual(full(d).notes.map((n) => n.text), ["Behind the office."]);
  } finally { s.close(); }
  const e = desk(), t = await server(e);
  try { await t.go("note", { q: "Where do we park?", text: "Behind the office." }); } finally { t.close(); }
  const kept = /SET_ASIDE .* (brain\/\.data\/\S+\.json)/.exec(saved(e.run("own")).text); assert.ok(kept); assert.ok(fs.readFileSync(path.join(e.root, kept[1]), "utf8").includes("Behind the office."));
  const onExample = () => { const x = desk(); fs.mkdirSync(path.join(x.dir, ".data"), { recursive: true }); for (const to of [".data/full.json", "data/latest.json"]) fs.copyFileSync(path.join(x.dir, "data/EXAMPLE-latest.json"), path.join(x.dir, to)); return x; }, h = onExample(); fs.writeFileSync(path.join(h.root, "files/shed.md"), "The bike shed is behind unit 4."); saved(h.put({ answers: [{ id: "a-shed", q: "Where is the bike shed?", a: "Behind unit 4.", topic: "Site", sources: [{ path: "files/shed.md", quote: "The bike shed is behind unit 4." }] }] })); assert.match(saved(h.run("own")).text, /SET_ASIDE/); { const o = onExample(), x = JSON.parse(fs.readFileSync(path.join(o.dir, ".data/full.json"), "utf8")); x.answers[0].a = "Our own words."; fs.writeFileSync(path.join(o.dir, ".data/full.json"), JSON.stringify(x)); assert.match(saved(o.run("own")).text, /SET_ASIDE/); }
  { const r = saved(onExample().run("own")).text; assert.match(r, /CLEARED/); assert.doesNotMatch(r, /SET_ASIDE/); }
  // Typed into the example first, then their own empty page: the first one is set aside, a question too.
  const g = desk(), u = await server(g), asides = () => fs.readdirSync(path.join(g.dir, ".data")).filter((n) => /^example-/.test(n)).map((n) => fs.readFileSync(path.join(g.dir, ".data", n), "utf8"));
  try {
    await u.go("ask", { q: "Is there a bike shed?" }); await u.go("note", { q: "Where do we park?", text: "Behind the office.", own: true });
    assert.equal(asides().length, 1); assert.ok(asides()[0].includes("bike shed")); await u.go("note", { q: "Who locks up?", text: "The last one out.", own: true }); assert.equal(asides().length, 1); assert.equal(full(g).notes.length, 2);
  } finally { u.close(); }
});

test("no press on the page has two meanings", () => {
  const js = fs.readFileSync(path.join(SRC, "index.html"), "utf8").split("\nconst A = {")[1].split("\n};")[0], names = [...js.matchAll(/(?:^\s{2}|, )(\w+): \((?:e)?\) =>/gm)].map((m) => m[1]);
  assert.ok(names.length > 30); assert.deepEqual(names.filter((n, k) => names.indexOf(n) !== k), []);
});

test("the team's changes keep nothing of a private document in the staff copy or for an editor", async () => {
  const d = filled(), s = await server(d);
  try {
    fs.writeFileSync(path.join(d.root, "files/pay-new.md"), "A crew lead earns $41 an hour on overtime."); await share(d, s);
    saved(d.put({ gaps: [{ id: "g-pay", kind: "conflict", q: "What is overtime for a crew lead?", topic: "Pay", sides: [{ path: "files/pay.md", quote: PRIVATE }, { path: "files/pay-new.md", quote: "A crew lead earns $41 an hour on overtime." }] }] })); await share(d, s);
    assert.equal((await s.go("note", { gap: "g-pay", text: "Ask the office." })).status, 200); assert.ok(full(d).edits.length);
    for (const p of ["files/pay.md", "files/pay-new.md"]) assert.equal((await s.go("private", { path: p, who: "owner" })).status, 200);
    assert.equal(/\$39|\$41/.test(d.staff()), false); assert.equal(/\$39|\$41/.test((await asOf(s, "editor", "full")).text), false); assert.ok(/\$39/.test((await asOf(s, "owner", "full")).text));
  } finally { s.close(); }
});

const asEditor = async (s, route, body) => { const r = await fetch(`http://127.0.0.1:${s.port}/${route}`, { method: body ? "POST" : "GET", headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Eli", role: "editor" })) }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };

test("a rule that starts later leaves today's answer as it is, takes effect on its day, and undo puts all of it back", async () => {
  const day = (n) => { const x = new Date(Date.now() + n * 864e5), p = (v) => String(v).padStart(2, "0"); return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`; }, d = filled(), s = await server(d), file = path.join(d.dir, ".data/full.json");
  try {
    fs.writeFileSync(path.join(d.root, "files/miles-old.md"), "Mileage is 58 cents a mile."); fs.writeFileSync(path.join(d.root, "files/miles-new.md"), "Mileage is now 67 cents a mile.");
    const old = { path: "files/miles-old.md", quote: "Mileage is 58 cents a mile.", date: "2026-01-01" };
    saved(d.put({ answers: [{ id: "a-mile", q: "What is the mileage rate?", a: "58 cents a mile.", topic: "Money", sources: [old] }] })); await share(d, s); assert.equal((await fetchAs(s, "Eli", "ask", { q: "What is the mileage rate?" })).status, 200);
    saved(d.put({ changes: [{ id: "c-mile", title: "Mileage: 58 to 67 cents", topic: "Money", q: "What is the mileage rate?", from: day(9), old, new: { path: "files/miles-new.md", quote: "Mileage is now 67 cents a mile.", date: "2026-11-01" } }] }));
    const r = await s.go("change", { id: "c-mile", do: "update" }), text = () => full(d).answers.find((a) => a.id === "a-mile").a; assert.equal(r.body.from, day(9)); assert.equal(text(), "58 cents a mile."); assert.equal(full(d).fixes.length, 0);
    const says = async (t) => (await s.go("check", { text: t, save: false })).body.findings[0].state; assert.equal(await says("Mileage is 58 cents a mile."), "match");
    const l = full(d); l.changes[0].from = day(0); for (const e of l.edits) for (const x of [e.before, e.after]) if (x["changes/c-mile"]) x["changes/c-mile"].from = day(0); fs.writeFileSync(file, JSON.stringify(l)); // its day
    assert.equal((await s.go("full")).status, 200); assert.equal(text(), "67 cents a mile."); assert.equal(await says("Mileage is 67 cents a mile."), "match"); assert.deepEqual(full(d).fixes.flatMap((f) => f.people.map((p) => p.who)), ["Eli"]);
    assert.equal((await s.go("change", { id: "c-mile", do: "undo" })).status, 200); assert.equal(text(), "58 cents a mile."); assert.equal(full(d).changes[0].status, "open"); await s.go("full"); assert.equal(text(), "58 cents a mile.");
  } finally { s.close(); }
});

test("a private rule never takes the place of a rule an editor can read in a checked text", async () => {
  const d = filled(), s = await server(d);
  try {
    fs.writeFileSync(path.join(d.root, "files/rate.md"), "Labor for a roof repair is $78 an hour."); fs.writeFileSync(path.join(d.root, "files/secret.md"), "Labor for a roof repair is $900 an hour.");
    const a = (id, q, f, n) => ({ id, q, a: `$${n} an hour.`, topic: "Prices", sources: [{ path: f, quote: `Labor for a roof repair is $${n} an hour.` }] });
    saved(d.put({ answers: [a("a-rate", "What is labor for a roof repair?", "files/rate.md", 78), a("a-big", "What do we bill the airport?", "files/secret.md", 900)] })); await share(d, s); assert.equal((await s.go("private", { path: "files/secret.md", who: "owner" })).status, 200);
    const now = await asEditor(s, "check", { text: "Labor for a roof repair is $900 an hour." }); assert.equal(now.body.findings[0].state, "clash");
    const kept = (await asEditor(s, "full")).body.latest.checks[0].findings[0]; assert.deepEqual([kept.state, kept.to], ["clash", "$78"]);
  } finally { s.close(); }
});

test("a correction reaches a person who asked two things at once", async () => {
  const d = filled(), s = await server(d);
  try {
    fs.writeFileSync(path.join(d.root, "files/fees.md"), "A lost key is $35.\n\nThe late rent fee is $85."); const a = (id, q, x, quote) => ({ id, q, a: x, topic: "Fees", sources: [{ path: "files/fees.md", quote }] });
    saved(d.put({ answers: [a("a-key", "How much is a lost key?", "$35.", "A lost key is $35."), a("a-late", "What is the late rent fee?", "$85.", "The late rent fee is $85.")] })); await share(d, s);
    await fetchAs(s, "Eli", "ask", { q: "How much is a lost key and what is the late rent fee?" }); assert.equal((await s.go("note", { answer: "a-late", text: "It is $95." })).status, 200);
    assert.deepEqual(full(d).fixes.map((f) => [f.answer, f.people[0].who]), [["a-late", "Eli"]]);
  } finally { s.close(); }
});

test("a document stands behind an answer only when it says every figure in it", async () => {
  const d = filled(), s = await server(d);
  try {
    fs.writeFileSync(path.join(d.root, "files/crew.md"), "The crew starts at 7am and the lead earns $39 an hour."); const go = (text) => s.go("note", { q: "When does the crew start and what does the lead earn?", text, from: "files/crew.md" });
    assert.equal((await go("The crew starts at 7am and the lead earns $49 an hour.")).status, 409); assert.equal((await go("The crew starts at 7am and the lead earns $39 an hour.")).status, 200);
  } finally { s.close(); }
});

test("a newer copy is compared with the one it replaced, figures and rows with one name included", () => {
  const d = filled(), f = path.join(d.root, "drive", "prices.md"), g = path.join(d.root, "drive", "parts.csv"), w = (p, t) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); };
  w(f, "Roof survey: $1,200\nGutter clean: $90"); w(g, 'Item,Price\n"Bolt, long",2\nNail,1\nNail,3'); saved(d.run("keep", "google-drive", f, g)); assert.equal(d.run("compare", "read/google-drive/prices.md").ok, false);
  w(f, "Roof survey: $1,350\nGutter clean: $90"); w(g, 'Item,Price\n"Bolt, long",4\nNail,1\nNail,5'); assert.match(saved(d.run("keep", "google-drive", f, g)).text, /compare "read\/google-drive\/prices\.md"/);
  const a = saved(d.run("compare", "read/google-drive/prices.md")).text; assert.match(a, /DIFFERS old "Roof survey: \$1,200" \| new "Roof survey: \$1,350"/); assert.match(a, /^1 lines differ/m);
  const b = saved(d.run("compare", "read/google-drive/parts.csv")).text; assert.match(b, /DIFFERS old "Nail,3" \| new "Nail,5"/); assert.match(b, /DIFFERS old ""Bolt, long",2" \| new/); assert.match(b, /^2 lines differ/m);
});

test("a file the Brain cannot read never becomes one staff can open, and a mark a person set is said to stay", async () => {
  const d = filled(), s = await server(d), up = (name, body) => s.go("file?name=" + name, body);
  try {
    assert.equal((await up("big.txt", "a line of text\n".repeat(150000))).status, 413); assert.equal(fs.existsSync(path.join(d.root, "files/big.txt")), false);
    assert.equal((await up("scan.pdf", "%PDF-1.4 no words in here")).status, 200); saved(d.put({ company: "Harbor Roofing" })); assert.equal(fs.existsSync(path.join(d.root, "files/scan.pdf")), false); assert.ok((await asOf(s, "viewer", "original?path=files/scan.pdf")).status >= 400);
    assert.equal((await s.go("private", { path: "files\\pay.md", who: "managers" })).status, 200); assert.match(saved(d.put({ personal: [{ path: "files/pay.md", why: "about one person" }] })).text, /files\/pay\.md was set by a person/);
    assert.equal((await s.go("private", { path: "files/pay.md", who: "owner" })).status, 200); for (const p of ["files\\pay.md", "files/x/../pay.md"]) assert.ok((await asEditor(s, "private", { path: p, who: "everyone" })).status >= 400, p);
  } finally { s.close(); }
});

test("a rule change moves only the whole figure, and its flag never shows a private document's words", async () => {
  const d = filled(), s = await server(d);
  try {
    fs.writeFileSync(path.join(d.root, "files/back-old.md"), "Returns are taken for 5 days."); fs.writeFileSync(path.join(d.root, "files/back-new.md"), "Returns are taken for 30 days.");
    const old = { path: "files/back-old.md", quote: "Returns are taken for 5 days.", date: "2026-01-01" };
    saved(d.put({ answers: [{ id: "a-back", q: "How long are returns taken?", a: "5 days.", topic: "Money", sources: [old] }] })); await share(d, s);
    assert.equal((await s.go("note", { answer: "a-back", text: "15 days, unless the owner extends it." })).status, 200);
    saved(d.put({ changes: [{ id: "c-back", title: "Returns: 5 to 30 days", topic: "Money", q: "How long are returns taken?", old, new: { path: "files/back-new.md", quote: "Returns are taken for 30 days.", date: "2026-11-01" } }] }));
    assert.equal((await s.go("change", { id: "c-back", do: "update" })).status, 200);
    const l = full(d); assert.equal(l.notes.find((n) => n.answer === "a-back").text, "15 days, unless the owner extends it."); assert.ok(l.flags.some((f) => f.target === "a-back" && f.text.includes("30 days")));
    assert.equal((await s.go("private", { path: "files/back-new.md", who: "owner" })).status, 200);
    for (const text of [d.staff(), (await asOf(s, "editor", "full")).text]) assert.equal(text.includes("Returns are taken for 30 days"), false);
    assert.ok((await asOf(s, "owner", "full")).text.includes("Returns are taken for 30 days"));
  } finally { s.close(); }
});

test("what a private answer said stays private after its rule changes and after it is removed", async () => {
  const d = filled(), s = await server(d);
  try {
    fs.writeFileSync(path.join(d.root, "files/old.md"), "Mileage is paid at 58 cents a mile."); fs.writeFileSync(path.join(d.root, "files/new.md"), "From March 5 mileage is paid at 67 cents a mile.");
    const old = { path: "files/old.md", quote: "Mileage is paid at 58 cents a mile.", date: "2026-01-05" };
    saved(d.put({ answers: [{ id: "a-mile", q: "What is mileage?", a: "58 cents a mile, and CANARY for directors.", topic: "Cars", sources: [old] }], changes: [{ id: "c-mile", title: "Mileage: 58 to 67 cents", topic: "Cars", q: "What is mileage?", old, new: { path: "files/new.md", quote: "From March 5 mileage is paid at 67 cents a mile.", date: "2026-03-05" } }] })); await share(d, s);
    assert.equal((await s.go("private", { id: "a-mile", on: true })).status, 200); assert.equal((await s.go("change", { id: "c-mile", do: "update" })).status, 200);
    const hidden = async (word) => { for (const text of [d.staff(), (await asOf(s, "viewer", "full")).text]) assert.equal(text.includes(word), false, word); };
    await hidden("CANARY"); assert.ok(JSON.stringify(full(d).changes).includes("CANARY"));
    assert.equal((await asEditor(s, "flag", { id: "a-mile", text: "No, FLAGWORDS say otherwise" })).status, 200);
    assert.equal((await s.go("flag-settle", { id: full(d).flags.at(-1).id, do: "remove" })).status, 200); await hidden("FLAGWORDS");
  } finally { s.close(); }
});

test("an editor cannot open the owner's documents by marking their folder or by another spelling", async () => {
  const d = filled(), s = await server(d);
  try {
    fs.writeFileSync(path.join(d.root, "files/payroll.md"), "# Payroll\n\nBob Smith $90,000 SECRETPAY"); saved(d.put({}));
    assert.ok(full(d).held.find((h) => h.path === "files/payroll.md").why); await asEditor(s, "private", { path: "files", who: "managers" });
    for (const p of ["files/payroll.md", "FILES/PAYROLL.MD", "ﬁles/payroll.md"]) for (const route of ["source", "original"]) assert.equal((await asOf(s, "editor", route + "?path=" + encodeURIComponent(p))).text.includes("SECRETPAY"), false, p);
    fs.writeFileSync(path.join(d.root, "files/sales.md"), "SECRETSALES plan"); saved(d.put({})); assert.equal((await s.go("private", { path: "files/sales.md", who: "owner" })).status, 200);
    assert.equal((await asOf(s, "editor", "source?path=" + encodeURIComponent("files/ſales.md"))).text.includes("SECRETSALES"), false);
  } finally { s.close(); }
});

test("a folder someone may not open is not named to them, nor are its documents counted", async () => {
  const d = filled(), s = await server(d);
  try {
    fs.mkdirSync(path.join(d.root, "files/Letters")); fs.writeFileSync(path.join(d.root, "files/Letters/a.md"), "Hello there."); saved(d.put({ sources: [{ name: "Private letters", path: "files/Letters" }, { name: "Files", path: "files" }] })); await share(d, s);
    const n = JSON.parse(d.staff()).sources.find((x) => x.path === "files").count; assert.equal((await s.go("private", { path: "files/Letters", who: "owner" })).status, 200);
    const now = JSON.parse(d.staff()); assert.equal(JSON.stringify(now).includes("Private letters"), false); assert.equal(now.sources.find((x) => x.path === "files").count, n - 1);
  } finally { s.close(); }
});

test("an added Excel or Notepad file is read and waits for a manager, and one marked as the example's is refused", async () => {
  const d = filled(), s = await server(d);
  try {
    const up = async (name, bytes) => { const r = await fetch("http://127.0.0.1:" + s.port + "/file?name=" + name, { method: "POST", headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Dana", role: "owner" })) }, body: bytes }); return r.status; };
    assert.equal(await up("list.csv", Buffer.from("\ufeffItem,Price\nWindow,20\n", "utf16le")), 200); assert.ok(full(d).held.some((h) => h.path === "files/list.csv")); assert.equal(fs.existsSync(path.join(d.root, "files/list.csv")), false);
    assert.equal((await s.go("source?path=files/list.csv")).body.text.trim(), "Item,Price\nWindow,20"); assert.equal(await up("mine.md", Buffer.from("[DEMO] mine")), 400);
  } finally { s.close(); }
});

test("a quote is whole words and whole figures", () => {
  const d = filled(); fs.writeFileSync(path.join(d.root, "files/q.md"), "You get 15 days of leave. The fee is $1,200 a year. Reply in 3-5 days.");
  const ask = (a, q) => d.put({ answers: [{ id: "a-t", q: "How much?", a, topic: "T", sources: [{ path: "files/q.md", quote: q }] }] }).ok;
  assert.equal(ask("See the file.", "5 days of leave."), false); assert.equal(ask("See the file.", "200 a year."), false); assert.equal(ask("See the file.", "5 days."), false); assert.equal(ask("15 days.", "15 days of leave"), true); assert.equal(ask("$1,200.", "$1,200 a year"), true);
});

test("Check a text reads whole numbers: 1,200 is not 200, a range is not its end, 2,5% is not 5%", async () => {
  const d = filled(), s = await server(d);
  try {
    fs.writeFileSync(path.join(d.root, "files/n.md"), "The warranty covers 200 hours of machine use.\nSend the invoice within 5 days of the job.\nLate payment fee is 5% of the invoice.\nThe site deposit is $1,200 for each building.");
    saved(d.put({ answers: [["w", "200 hours.", "The warranty covers 200 hours of machine use."], ["i", "5 days.", "Send the invoice within 5 days of the job."], ["l", "5%.", "Late payment fee is 5% of the invoice."], ["d", "$1,200.", "The site deposit is $1,200 for each building."]].map(([id, a, q]) => ({ id: "a-n" + id, q: "What about " + q, a, topic: "N", sources: [{ path: "files/n.md", quote: q }] })) }));
    const state = async (text) => (await s.go("check", { text })).body.findings.map((f) => f.state).join();
    for (const t of ["The warranty covers 1,200 hours of machine use.", "Send the invoice within 3-5 days of the job.", "Late payment fee is 2,5% of the invoice.", "The site deposit is $1,200 million for each building."]) assert.equal(await state(t), "clash", t);
    for (const t of ["The warranty covers 200 hours of machine use.", "The site deposit is $1.2k for each building."]) assert.equal(await state(t), "match", t);
  } finally { s.close(); }
});

test("ranges keep their dash, and names in any alphabet are each their own", async () => {
  const d = filled(), s = await server(d);
  try {
    const r = await s.go("note", { q: "When are we open?", text: "Open Mon \u2013 Fri, 9\u20135. Allow 3\u20135 days \u2013 more in May." }); assert.equal(r.body.latest.notes.at(-1).text, "Open Mon-Fri, 9-5. Allow 3-5 days, more in May.");
    for (const name of ["מגדל דוד", "קניון עזריאלי"]) assert.equal((await s.go("site", { name, kind: "customer" })).status, 200, name);
    const long = "What is the price of a full deep clean of the building in Maple Court for ", rows = ["מה שעות הפתיחה?", "מה כתובת המשרד?", long + "owners?", long + "tenants?"], n = full(d).answers.length; for (let k = 0; k < 2; k++) saved(d.put({ answers: rows.map((q) => ({ ...quote, id: undefined, q })) })); assert.equal(full(d).answers.length, n + 4);
  } finally { s.close(); }
});

test("a correction written over words that changed meanwhile is told, not saved over them", async () => {
  const d = filled(), s = await server(d);
  try {
    assert.equal((await s.go("note", { answer: "a-quote", text: "20 days.", saw: "30 days." })).status, 200);
    const r = await s.go("note", { answer: "a-quote", text: "25 days.", saw: "30 days." }); assert.equal(r.status, 409); assert.equal(r.body.now, "20 days."); assert.equal(full(d).notes.at(-1).text, "20 days.");
    assert.equal((await s.go("note", { answer: "a-quote", text: "25 days.", saw: r.body.now })).status, 200);
  } finally { s.close(); }
});

test("two added files with the same words are each read, copies made at once are all kept, and a list of the wrong shape is refused", async () => {
  const d = filled(), a = path.join(d.root, "one.md"), b = path.join(d.root, "two.md"); for (const f of [a, b]) fs.writeFileSync(f, "The very same words here.");
  assert.match(d.run("keep", "files", a, b).text, /KEPT read\/files\/one\.md[\s\S]*KEPT read\/files\/two\.md/);
  const kids = [1, 2, 3, 4].map((n) => { const dir = path.join(d.root, "in" + n); fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, "Prices.md"), "Price list number " + n + " of four."); return new Promise((done) => fork(path.join(d.dir, "brain.mjs"), ["keep", "google-drive", "--id", "doc" + n, path.join(dir, "Prices.md")], { env: d.env, cwd: d.root, silent: true }).on("exit", done)); });
  await Promise.all(kids); const kept = JSON.parse(fs.readFileSync(path.join(d.dir, ".data/kept.json"), "utf8")); assert.equal(new Set(Object.values(kept).filter((x) => /^id:doc/.test(x))).size, 4);
  for (const bad of [[], { answers: [null] }, { answers: {} }, { bogus: [1] }]) assert.match(d.put(bad).text, /nothing was written/);
});

// A PDF the way Chrome and Word write one: each letter is a code of the font's own, and a table in the file says which letter it is.
function printedPdf(lines) {
  const code = (c) => c.charCodeAt(0).toString(16).padStart(4, "0"), own = (c) => (c.charCodeAt(0) + 100).toString(16).padStart(4, "0"), set = [...new Set(lines.join(""))];
  const show = "BT /F1 12 Tf 50 700 Td " + lines.map((l) => "<" + [...l].map(own).join("") + "> Tj 0 -20 Td").join(" ") + " ET", map = "/CIDInit /ProcSet findresource begin begincmap 1 begincodespacerange <0000> <ffff> endcodespacerange " + set.length + " beginbfchar " + set.map((c) => "<" + own(c) + "> <" + code(c) + ">").join(" ") + " endbfchar endcmap end";
  const stream = (s) => "<</Length " + s.length + ">>\nstream\n" + s + "\nendstream", objs = ["<</Type/Catalog/Pages 2 0 R>>", "<</Type/Pages/Kids[3 0 R]/Count 1>>", "<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>", stream(show), "<</Type/Font/Subtype/Type0/BaseFont/Own/Encoding/Identity-H/DescendantFonts[6 0 R]/ToUnicode 7 0 R>>", "<</Type/Font/Subtype/CIDFontType2/BaseFont/Own/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/FontDescriptor 8 0 R/DW 600>>", stream(map), "<</Type/FontDescriptor/FontName/Own/Flags 4/FontBBox[0 0 1000 1000]/ItalicAngle 0/Ascent 800/Descent -200/CapHeight 700/StemV 80>>"];
  let t = "%PDF-1.4\n"; const at = objs.map((o, i) => { const n = t.length; t += i + 1 + " 0 obj\n" + o + "\nendobj\n"; return n; }), x = t.length;
  return t + "xref\n0 " + (objs.length + 1) + "\n0000000000 65535 f \n" + at.map((n) => String(n).padStart(10, "0") + " 00000 n \n").join("") + "trailer\n<</Size " + (objs.length + 1) + "/Root 1 0 R>>\nstartxref\n" + x + "\n%%EOF";
}

test("a printed PDF is read word for word, by the helper and when it is added on the page", async () => {
  const d = filled(), lines = ["Our workmanship warranty is 10 years on a full roof.", "The customer calls their insurer first."], pdf = printedPdf(lines), f = path.join(d.root, "files/Warranty.pdf"); fs.writeFileSync(f, pdf);
  const r = saved(d.run("keep", "files", f)); assert.match(r.text, /^KEPT read\/files\/Warranty\.pdf\.md/); assert.doesNotMatch(r.text, /canvas|Warning/);
  saved(d.put({ answers: [{ id: "a-war", q: "How long is the warranty?", a: "10 years.", topic: "Work", sources: [{ path: "read/files/Warranty.pdf.md", quote: lines[0] }] }] }));
  const s = await server(d);
  try { const a = await s.go("file?name=Terms.pdf", pdf); assert.equal(a.body.path, "read/files/Terms.pdf.md"); const t = (await s.go("source?path=" + a.body.path)).body.text; for (const l of lines) assert.ok(t.includes(l), l); } finally { s.close(); }
});
