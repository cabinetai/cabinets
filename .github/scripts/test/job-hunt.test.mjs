// The Job Hunt engine on a person's own data: what the Job Coach writes, what the page writes, and what is refused.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "../../../job-hunt/hunt");
function hunt() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "hunt-")), dir = path.join(root, "hunt");
  fs.cpSync(SRC, dir, { recursive: true, filter: (f) => !f.includes("/data") }); fs.mkdirSync(path.join(dir, "data"), { recursive: true });
  const run = (code) => execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: root, encoding: "utf8" });
  return {
    root, data: () => JSON.parse(fs.readFileSync(path.join(dir, "data/latest.json"), "utf8")),
    cli(cmd, body) { const f = path.join(root, "in.json"); if (body) fs.writeFileSync(f, JSON.stringify(body)); try { return JSON.parse(execFileSync(process.execPath, [path.join(dir, "hunt.mjs"), ...cmd, ...(body ? ["@" + f] : [])], { cwd: root, encoding: "utf8" })); } catch (e) { return JSON.parse(e.stdout); } },
    page(route, body) { return JSON.parse(run(`import * as L from ${JSON.stringify(path.join(dir, "server/lib.mjs"))};let r;try{r=${JSON.stringify(route)}==="example"?L.keepExample(${JSON.stringify(body)}.example):L.apply(${JSON.stringify(route)},${JSON.stringify(body)},"Noa");r={ok:true,note:r.note}}catch(e){r={ok:false,status:e.status,error:e.message}}console.log(JSON.stringify(r))`)); },
  };
}
const CV = { from: "Noa CV.pdf", lines: [{ section: "Experience", text: "Ran payroll for 80 people every month." }, { section: "Experience", text: "Closed the books in four days." }, { section: "Skills", text: "Priority, Excel." }] };
const POST = { id: "acme", company: "Acme", title: "Bookkeeper", city: "Haifa", stage: "saved", link: "https://acme.example/jobs/1", saved: "2026-12-01T08:00:00Z", post: { text: "Bookkeeper\nPayroll experience\nPriority\nEnglish\n₪14,000 – ₪16,000 a month", must: [{ id: "m1", text: "Payroll experience" }, { id: "m2", text: "Priority" }, { id: "m3", text: "English" }] } };
const pay = { text: "₪14,000 – ₪16,000 a month", min: 14000, max: 16000, cur: "ils", per: "month" };

test("a post is saved with its pay and what the CV shows, and pay must be in the post", () => {
  const h = hunt(); assert.equal(h.cli(["import-cv"], CV).ok, true);
  assert.equal(h.cli(["save"], { jobs: [{ ...POST, pay: { ...pay, text: "₪20,000 a month" } }] }).ok, false);
  assert.equal(h.cli(["save"], { jobs: [{ ...POST, pay: { ...pay, min: 17000 } }] }).ok, false);
  const r = h.cli(["save"], { jobs: [{ ...POST, pay, shows: [{ must: "m1", from: ["c1"] }, { must: "m2", from: ["c3", "c99"] }] }] }); assert.equal(r.ok, true, JSON.stringify(r));
  const j = h.data().jobs[0]; assert.equal(j.pay.cur, "ILS"); assert.deepEqual(j.shows, [{ must: "m1", from: ["c1"] }, { must: "m2", from: ["c3"] }]);
});
test("a newer CV renumbers its lines, and each comparison follows its line by its words", () => {
  const h = hunt(); h.cli(["import-cv"], CV); h.cli(["save"], { jobs: [{ ...POST, shows: [{ must: "m1", from: ["c1"] }, { must: "m2", from: ["c3"] }] }] });
  const r = h.cli(["import-cv"], { ...CV, lines: [{ section: "Summary", text: "Bookkeeper, nine years." }, CV.lines[1], CV.lines[0]] });
  assert.deepEqual(r.compare.jobs, ["acme"]); assert.deepEqual(h.data().jobs[0].shows, [{ must: "m1", from: ["c3"] }]);
});
test("compare fills in what nobody compared, and refuses a line that is not there", () => {
  const h = hunt(); h.cli(["import-cv"], CV); h.cli(["save"], { jobs: [POST] });
  assert.deepEqual(h.cli(["show"]).waiting.compare.jobs, ["acme"]);
  assert.equal(h.cli(["compare"], { jobs: [{ id: "acme", shows: [{ must: "m1", from: ["c9"] }] }] }).ok, false);
  assert.equal(h.cli(["compare"], { jobs: [{ id: "acme", shows: [{ must: "m1", from: ["c1"] }] }] }).ok, true);
  assert.deepEqual(h.cli(["show"]).waiting.compare.jobs, []);
});
test("openings need what they ask for, are found once, and carry it over when saved", () => {
  const h = hunt(); h.cli(["import-cv"], CV); assert.equal(h.page("search-prefs", { prefs: { roles: "Bookkeeper", perWeek: 5 } }).ok, true);
  const m = { id: "m-beta", company: "Beta", title: "Bookkeeper", city: "Remote", link: "https://beta.example/j?utm_source=x", source: "web", why: "Asks for payroll, which your CV shows.", pay };
  assert.equal(h.cli(["matches"], { matches: [m] }).ok, false);
  m.asks = [{ text: "Payroll", from: ["c1"] }, { text: "German", from: [] }]; assert.equal(h.cli(["matches"], { matches: [m] }).added, 1);
  for (const link of ["https://www.beta.example/", "https://beta.example/jobs/search?q=bookkeeper", "https://beta.example/search/"]) assert.equal(h.cli(["matches"], { matches: [{ ...m, id: "m-beta3", link }] }).ok, false, link);
  assert.equal(h.cli(["matches"], { matches: [{ ...m, id: "m-beta2", link: "https://www.beta.example/j/" }] }).added, 0);
  assert.equal(h.page("match-save", { id: "m-beta", job: "listing-1" }).ok, true);
  const j = h.data().jobs[0]; assert.equal(j.pay.min, 14000); assert.equal(j.asks.length, 2); assert.equal(j.pending, true);
});
test("skip and save can be undone", () => {
  const h = hunt(); h.cli(["import-cv"], CV); h.page("search-prefs", { prefs: { roles: "Bookkeeper" } });
  h.cli(["matches"], { matches: [{ id: "m-b", company: "B", title: "T", link: "https://b.example/1", source: "web", why: "x", asks: [{ text: "Payroll", from: ["c1"] }] }] });
  const m = h.data().search.matches[0]; h.page("match-skip", { id: "m-b" }); assert.equal(h.page("match-back", { match: m }).ok, true); assert.equal(h.data().search.matches.length, 1); assert.deepEqual(h.data().search.skipped, []);
  h.page("match-save", { id: "m-b", job: "listing-2" }); assert.equal(h.page("match-back", { match: m, job: "listing-2" }).ok, true); assert.equal(h.data().jobs.length, 0);
});
test("a job typed in by hand, an interview and notes are theirs", () => {
  const h = hunt(); assert.equal(h.page("listing", { id: "job-one", company: "Gamma", title: "Clerk", stage: "applied", applied: "2026-12-02" }).ok, true);
  assert.equal(h.page("listing", { id: "job-two" }).status, 400); assert.equal(h.page("listing", { id: "job-two", url: "notalink" }).status, 400);
  assert.equal(h.page("interview", { id: "iv-one", job: "job-one", at: new Date(Date.now() + 864e5).toISOString(), kind: "phone", with: "", where: "" }).ok, true);
  assert.equal(h.page("memo", { job: "job-one", text: "Ask about hours" }).ok, true);
  const r = h.cli(["save"], { jobs: [{ id: "job-one", stage: "closed", memo: "changed" }] }); assert.ok(r.kept.length);
  const j = h.data().jobs[0]; assert.equal(j.stage, "interview"); assert.equal(j.memo, "Ask about hours"); assert.equal(h.page("remove", { job: "job-one" }).status, 409);
});
test("the example in the page is sound, and own clears it", () => {
  const h = hunt(), html = fs.readFileSync(path.join(SRC, "index.html"), "utf8"), s = JSON.parse(html.match(/id="sample-data">\n([\s\S]*?)\n<\/script>/)[1]);
  const r = h.page("example", { example: s }); assert.equal(r.ok, true, r.error); assert.equal(h.cli(["show"]).example, true);
  assert.equal(h.page("own", {}).ok, true); const d = h.data(); assert.equal(d.jobs.length + d.mail.length + d.interviews.length + d.cv.lines.length + d.search.matches.length, 0);
});
const ACME = { job: "acme", lines: [{ id: "l1", section: "Experience", text: "Ran monthly payroll for 80 people.", from: ["c1"] }], letter: [{ id: "p1", text: "I closed the books in four days.", from: ["c2"] }], matches: [{ must: "m1", from: ["c1"] }] };
test("a tailored line follows its source into a newer CV, and one whose source was reworded is written again", () => {
  const h = hunt(); h.cli(["import-cv"], CV); h.cli(["save"], { jobs: [POST] }); const t = h.cli(["tailor"], ACME); assert.equal(t.ok, true, JSON.stringify(t));
  const moved = h.cli(["import-cv"], { ...CV, lines: [CV.lines[1], CV.lines[0], CV.lines[2]] }); assert.deepEqual(moved.redo, []);
  assert.deepEqual(h.data().jobs[0].cv.lines[0].from, ["c2"]); assert.deepEqual(h.data().jobs[0].cv.matches, [{ must: "m1", from: ["c2"] }]);
  const r = h.cli(["import-cv"], { ...CV, lines: [CV.lines[1], { section: "Experience", text: "Helped run payroll for 80 people every month." }] }); assert.deepEqual(r.redo, ["acme"]); assert.deepEqual(h.data().jobs[0].cv.matches, []);
});
test("a spelled out number is read whole", () => {
  const h = hunt(); h.cli(["import-cv"], { lines: [{ section: "Experience", text: "Handled twenty requests and five returns a day." }, { section: "Experience", text: "Trained 25 people." }] });
  assert.equal(h.cli(["trace", "Handled twenty-five requests a day.", "--from", "c1"]).ok, false); assert.equal(h.cli(["trace", "Trained twenty-five people.", "--from", "c2"]).ok, true);
});
test("an application waiting for an OK keeps its post and address, and a chat OK can be recorded", () => {
  const h = hunt(); h.cli(["import-cv"], CV); h.cli(["save"], { jobs: [{ ...POST, post: { ...POST.post, text: POST.post.text + "\nSend your CV to jobs@acme.example" }, applyTo: "jobs@acme.example" }] }); h.cli(["tailor"], ACME);
  assert.equal(h.page("asked", { kind: "application", id: "acme" }).ok, true);
  const r = h.cli(["save"], { jobs: [{ id: "acme", applyTo: "other@acme.example", post: { text: "Another post", must: [] } }] }); assert.equal(r.kept.length, 1);
  const j = h.data().jobs[0]; assert.equal(j.applyTo, "jobs@acme.example"); assert.equal(j.post.must.length, 3);
  assert.equal(h.cli(["applied", "acme"]).ok, true); assert.equal(h.cli(["applied", "acme"]).ok, false);
  assert.equal(h.cli(["save"], { mail: [{ id: "mail-1", job: "acme", kind: "reply", who: "Dana", subject: "Hi", at: "2026-12-02T09:00:00", text: "When can you talk?" }] }).ok, false);
  assert.equal(h.cli(["save"], { mail: [{ id: "mail-1", job: "acme", kind: "reply", who: "Dana", subject: "Hi", at: "2026-12-02T09:00:00+02:00", text: "When can you talk?" }] }).ok, true);
  assert.equal(h.cli(["replied", "mail-1"]).ok, true); assert.equal(h.cli(["replied", "mail-1"]).ok, false);
});
test("a job the agent closes stays two months from that day, not from the day it was saved", () => {
  const h = hunt(); h.cli(["save"], { jobs: [{ ...POST, saved: new Date(Date.now() - 70 * 864e5).toISOString() }] });
  assert.equal(h.cli(["save"], { jobs: [{ id: "acme", stage: "closed" }] }).ok, true); assert.equal(h.data().jobs.length, 1); assert.ok(h.data().jobs[0].stageOn);
});
test("a save built on an older copy is refused, never written over the newer one", () => {
  const h = hunt(); h.cli(["import-cv"], CV);
  const code = `import * as L from ${JSON.stringify(path.join(h.root, "hunt/server/lib.mjs"))};const old=L.current();await new Promise((r)=>setTimeout(r,5));L.commit(L.build(L.current()).l);try{L.commit(L.build(old).l);console.log("lost")}catch(e){console.log(e.changed)}`;
  assert.equal(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: h.root, encoding: "utf8" }).trim(), "true");
});

test("the page plays Cabinet's example film, and works where the film is missing", () => {
  const page = fs.readFileSync(path.join(SRC, "index.html"), "utf8");
  // The New cabinet window looks for exactly this to find a template's film.
  assert.match(page, /\.film\b/);
  assert.match(page, /start: "film"/);
  assert.match(page, /if \(!film\) return;/);
});

/* ── What a session trying to break it found ── */
const ago = (n) => new Date(Date.now() - n * 864e5).toISOString(), dayAgo = (n) => ago(n).slice(0, 10);
const JOBS = [{ section: "Contact", text: "noa@example.com" }, { section: "Experience", text: "Bookkeeper, Alpha Ltd. March 2021 to now." }, { section: "Experience", text: "Ran payroll for 80 people." }, { section: "Experience", text: "Clerk, Beta Ltd. June 2018 to February 2021." }, { section: "Experience", text: "Planned a yearly meeting for 120 people." }];
test("a number means what it counts, in any script, and a title is a title in small letters too", () => {
  const h = hunt(); h.cli(["import-cv"], CV); const ok = (t) => h.cli(["trace", t, "--from", "c1"]).ok;
  for (const t of ["Cut costs by 80%.", "Saved $80m a year.", "Grew sales to 80 billion.", "Ran payroll for \u0669\u0660\u0660 people.", "Ran payroll as a senior manager."]) assert.equal(ok(t), false, t);
  assert.equal(ok("Ran monthly payroll for eighty people."), true);
});
test("pay numbers and the address to apply to are the post's own", () => {
  const h = hunt(); h.cli(["import-cv"], CV);
  assert.equal(h.cli(["save"], { jobs: [{ ...POST, pay: { ...pay, min: 900000, max: 900000 } }] }).ok, false);
  assert.equal(h.cli(["save"], { jobs: [{ ...POST, pay: { ...pay, per: "hour" } }] }).ok, false);
  assert.equal(h.cli(["save"], { jobs: [{ ...POST, applyTo: "someone@else.example" }] }).ok, false);
  for (const [text, min, max] of [["$66-74k a year", 66000, 74000], ["60.000 \u20ac a year", 60000, 60000], ["CHF 90'000 a year", 90000, 90000]]) assert.equal(h.cli(["save"], { jobs: [{ ...POST, id: "acme", link: undefined, post: { text, must: [] }, pay: { text, min, max, cur: "USD", per: "year" } }] }).ok, true, text);
});
test("what they did stays under the job they did it in", () => {
  const h = hunt(); h.cli(["import-cv"], { lines: JOBS }); h.cli(["save"], { jobs: [POST] });
  const L = (id, from, section = "Experience") => ({ id, section, from: [from], text: JOBS[from.slice(1) - 1].text });
  const bad = h.cli(["tailor"], { job: "acme", lines: [L("a", "c2"), L("b", "c5"), L("c", "c3"), L("d", "c4")] }); assert.equal(bad.ok, false); assert.match(bad.problems[0], /Beta Ltd/);
  assert.equal(h.cli(["tailor"], { job: "acme", lines: [L("k", "c1", "Contact"), L("a", "c2"), L("c", "c3"), L("d", "c4"), L("b", "c5")] }).ok, true);
  const e = h.cli(["export", "acme"]); assert.equal(e.ok, true); assert.match(e.attach.path, /^applications\/acme\/.*\.docx$/); assert.equal(e.note, undefined);
  const f = fs.readFileSync(path.join(h.root, e.attach.path)); assert.equal(f.subarray(0, 2).toString(), "PK"); assert.ok(f.includes("Planned a yearly meeting")); assert.ok(f.includes('w:val="Heading2"'));
});
test("after an interview: a thank-you, then one follow-up, then it is theirs to close", () => {
  const h = hunt(), f = path.join(h.root, "hunt/data/latest.json"), kind = () => (h.cli(["show"]).followUps[0] || {}).kind;
  const put = (days, more = {}) => fs.writeFileSync(f, JSON.stringify({ person: { name: "Noa" }, cv: { lines: [] }, jobs: [{ id: "acme", company: "Acme", title: "T", stage: "interview", saved: ago(40), applied: dayAgo(40), ...more }], interviews: [{ id: "iv-1", job: "acme", at: ago(days), kind: "video" }] }));
  put(1); assert.equal(kind(), "thanks"); assert.equal(h.page("asked", { kind: "follow", id: "acme" }).ok, true); assert.equal(h.cli(["thanked", "acme"]).ok, true); assert.equal(kind(), undefined);
  put(9); assert.equal(kind(), "quiet"); assert.equal(h.cli(["followed", "acme"]).ok, true); assert.equal(kind(), undefined);
  put(30, { followedOn: dayAgo(15) }); assert.equal(kind(), "silent");
});
test("news moves a job on that they moved by hand, and only forward; Undo puts everything back", () => {
  const h = hunt(); h.page("listing", { id: "job-one", company: "Gamma", title: "Clerk" }); h.page("stage", { job: "job-one", stage: "applied" });
  h.cli(["save"], { jobs: [{ id: "job-one", stage: "interview" }] }); assert.equal(h.data().jobs[0].stage, "applied");
  const mail = [{ id: "mail-1", job: "job-one", kind: "invite", who: "Dana", subject: "Hi", at: new Date().toISOString(), text: "Can we meet?" }];
  h.cli(["save"], { jobs: [{ id: "job-one", stage: "interview" }], mail }); assert.equal(h.data().jobs[0].stage, "interview");
  h.page("listing", { id: "job-two", company: "Delta" }); h.page("stage", { job: "job-two", stage: "applied" }); h.page("stage", { job: "job-two", stage: "saved", back: {} });
  const j = h.data().jobs[1]; assert.deepEqual([j.stage, j.stageBy, j.applied], ["saved", undefined, undefined]);
});
test("what they typed in is not written over by the coach, and nobody's words by another person", () => {
  const h = hunt(); h.page("listing", { id: "job-one", company: "Gamma", title: "Clerk", stage: "applied", applied: "2026-12-02" }); h.page("interview", { id: "iv-one", job: "job-one", at: new Date(Date.now() + 864e5).toISOString(), kind: "phone", with: "Rhea" });
  h.cli(["save"], { jobs: [{ id: "job-one", company: "Other", city: "Haifa" }], interviews: [{ id: "iv-one", with: "X", from: "Your Google Calendar" }] });
  const d = h.data(); assert.deepEqual([d.jobs[0].company, d.jobs[0].city, d.interviews[0].with, d.interviews[0].from], ["Gamma", "Haifa", "Rhea", "Added by you"]);
  h.page("memo", { job: "job-one", text: "Dana wrote this", was: [""] }); assert.equal(h.page("memo", { job: "job-one", text: "Mine", was: [""] }).status, 409); assert.equal(h.data().jobs[0].memo, "Dana wrote this");
  h.page("interview", { remove: "iv-one" }); h.cli(["save"], { interviews: [{ id: "iv-one", job: "job-one", at: new Date(Date.now() + 864e5).toISOString(), kind: "phone" }] }); assert.equal(h.data().interviews.length, 0);
  assert.equal(h.page("interview", { back: "iv-one" }).ok, true); assert.equal(h.data().interviews[0].with, "Rhea");
});
test("a closed job stays known, a newer CV still waits, and a long CV line is never cut", () => {
  const h = hunt(), f = path.join(h.root, "hunt/data/latest.json"); h.cli(["import-cv"], CV); h.page("search-prefs", { prefs: { roles: "Clerk" } });
  const d = h.data(); d.jobs = [{ ...POST, stage: "closed", stageOn: dayAgo(80), memo: "They pay 70k" }]; d.cv.waiting = "cv/new.pdf"; fs.writeFileSync(f, JSON.stringify(d));
  assert.equal(h.cli(["import-cv"], { ...CV, file: "cv/old.pdf" }).ok, true); assert.equal(h.data().cv.waiting, "cv/new.pdf"); assert.equal(h.data().jobs[0].memo, "They pay 70k"); assert.equal(h.data().jobs[0].post, undefined);
  assert.equal(h.cli(["matches"], { matches: [{ id: "m-a", company: "Acme", title: "T", link: POST.link, source: "web", asks: [{ text: "x", from: [] }] }] }).added, 0);
  assert.equal(h.cli(["import-cv"], { file: "cv/new.pdf", lines: CV.lines }).ok, true); assert.equal(h.data().cv.waiting, undefined);
  assert.equal(h.cli(["import-cv"], { lines: [{ section: "x", text: "Word ".repeat(100) }] }).ok, false);
});
test("the coach writes nothing into the example, and their own things never land in it", () => {
  const h = hunt(), s = JSON.parse(fs.readFileSync(path.join(SRC, "index.html"), "utf8").match(/id="sample-data">\n([\s\S]*?)\n<\/script>/)[1]); h.page("example", { example: s });
  assert.equal(h.cli(["matches"], { matches: [] }).ok, false); assert.equal(h.cli(["import-cv"], CV).ok, false);
  assert.equal(h.page("listing", { id: "job-one", company: "Gamma" }).ok, true); assert.deepEqual(h.data().jobs.map((j) => j.company), ["Gamma"]);
});
test("bad dates and odd shapes are refused in words, never a crash", () => {
  const h = hunt(); h.cli(["import-cv"], CV); h.cli(["save"], { jobs: [POST] });
  for (const b of [{ jobs: [{ id: "acme", closes: "2026-13-10" }] }, { jobs: {} }, { mail: [null] }, { interviews: [{ id: "iv-x", job: "acme", at: "2027-02-30T10:00:00Z", kind: "video" }] }]) { const r = h.cli(["save"], b); assert.equal(r.ok, false); assert.ok(r.problems.length); }
});
test("a run that ends does not close another one or delete its files", () => {
  const h = hunt(), p = (...a) => execFileSync(process.execPath, [path.join(h.root, "hunt/progress.mjs"), ...a], { cwd: h.root, encoding: "utf8" }), read = () => JSON.parse(fs.readFileSync(path.join(h.root, "hunt/data/reading.json"), "utf8"));
  p("start", "find"); fs.writeFileSync(path.join(h.root, "hunt/data/.work/matches.json"), "{}"); p("start", "mail"); p("push", "One"); p("done", "mail");
  assert.equal(read().done, false); assert.ok(fs.existsSync(path.join(h.root, "hunt/data/.work/matches.json"))); p("push", "Two"); p("done", "find"); assert.equal(read().done, true); assert.equal(read().lines.length, 2);
});

/* ── Someone who starts in the middle of a search ── */
const soonAt = (n) => new Date(Date.now() + n * 864e5).toISOString();
const INVITE = () => ({ id: "brightwater", company: "Brightwater Ltd", title: "Senior Bookkeeper", mail: [{ id: "mail-bw", kind: "invite", who: "Priya Nair", subject: "Interview for Senior Bookkeeper", at: ago(1), text: "Can you come on the 7th?", answerBy: soonAt(4).slice(0, 10) }], interviews: [{ id: "iv-bw", at: soonAt(6), kind: "in person", from: "Your Gmail" }] });
test("an interview invite for a job that is not on the list waits for them, and is added only when they say so", () => {
  const h = hunt(); assert.equal(h.cli(["save"], { found: [INVITE()] }).ok, true);
  let d = h.data(); assert.deepEqual([d.jobs.length, d.mail.length, d.interviews.length, d.found.length], [0, 0, 0, 1]);
  assert.equal(h.cli(["show"]).found[0].id, "brightwater");
  // The next morning it comes back under another id: still one.
  h.cli(["save"], { found: [{ ...INVITE(), id: "other-id", mail: [{ ...d.found[0].mail[0], id: "mail-two" }] }] }); assert.equal(h.data().found.length, 1);
  const f = h.data().found[0]; assert.equal(h.page("found-add", { id: "brightwater", job: "job-bw" }).ok, true);
  d = h.data(); assert.deepEqual([d.found.length, d.jobs[0].stage, d.jobs[0].applied, d.mail[0].job, d.mail[0].answerBy, d.interviews[0].job], [0, "interview", dayAgo(1), "job-bw", INVITE().mail[0].answerBy, "job-bw"]);
  const again = h.cli(["save"], { found: [INVITE()] }); assert.equal(again.ok, false); assert.match(again.problems[0], /on the list already, as job-bw/);
  assert.equal(h.page("found-back", { found: f, job: "job-bw" }).ok, true); d = h.data(); assert.deepEqual([d.jobs.length, d.mail.length, d.interviews.length, d.found.length], [0, 0, 0, 1]);
  assert.equal(h.cli(["add-found", "brightwater"]).ok, true); assert.equal(h.data().jobs[0].id, "brightwater");
});
test("one that is not theirs stays away, and Undo brings it back", () => {
  const h = hunt(); h.cli(["save"], { found: [INVITE()] }); const f = h.data().found[0];
  assert.equal(h.page("found-skip", { id: f.id }).ok, true); const r = h.cli(["save"], { found: [{ ...INVITE(), id: "new-id" }] }); assert.equal(r.ok, true); assert.match(r.kept[0], /not theirs/); assert.equal(h.data().found.length, 0);
  assert.equal(h.page("found-back", { found: f }).ok, true); assert.equal(h.data().found.length, 1);
  for (const bad of [{ ...INVITE(), id: "no-mail", company: "X", mail: [], interviews: [] }, { ...INVITE(), id: "no-co", company: "", title: "Y", mail: [{ ...INVITE().mail[0], id: "mail-z", at: ago(3) }], interviews: [] }]) assert.equal(h.cli(["save"], { found: [bad] }).ok, false);
});
