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
  const h = hunt(); h.cli(["import-cv"], CV); h.cli(["save"], { jobs: [{ ...POST, applyTo: "jobs@acme.example" }] }); h.cli(["tailor"], ACME);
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
