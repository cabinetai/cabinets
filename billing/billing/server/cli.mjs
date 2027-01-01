// The Billing Assistant's commands for invoices for a job, finished jobs and photos of job notes. Every other command
// goes to the money helper (money-lib.mjs).
//
//   node billing/money.mjs invoice-draft @<file.json>  { client, lines: [{ description, amount }], contact?, email? }
//   node billing/money.mjs invoice <id>                the email to send for a draft: to, subject, words
//   node billing/money.mjs invoice-asked <id> [--cancel]   the draft waits in the chat for the owner's OK (or no longer)
//   node billing/money.mjs invoice-sent <id> [date]    it went out after the owner approved it
//   node billing/money.mjs discard <id>                the owner said to throw the draft away
//   node billing/money.mjs jobs [@<file.json>]         finished jobs with no invoice: list them, or add what was found
//   node billing/money.mjs files                       the files in incoming/ that nothing was recorded from yet
//   node billing/money.mjs file-done "<path>" "<what it is>" [--missing]   sets a file aside (or @<file.json>:
//                                                       [{ path, why, missing }]). missing: money in it could not be counted
//   node billing/money.mjs calendar                    the last 30 days in the calendar files in incoming/
//   node billing/money.mjs photos                      photos of job notes the owner added that nobody has read yet
import fs from "node:fs";
import path from "node:path";
import { lock, current, build, save, refresh, today, money, root, cli as moneyCli } from "./money-lib.mjs";
import { draftJob, discardDraft, setDraftAsked, invoiceSent, invoiceText } from "./invoice-lib.mjs";
import { upsertJobs, jobsText } from "./jobs-lib.mjs";
import { unread, setAside, waiting, calendar } from "./files-lib.mjs";

const PHOTOS = "incoming/photos";
const isPhoto = (name) => /\.(jpe?g|png|webp)$/i.test(name);

export function cli(argv) {
  const [cmd, ...args] = argv, now = today();
  const fail = (msg) => { console.error("money: " + msg); process.exit(1); };
  const file = () => { try { return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), String(args[0] || "").replace(/^@/, "")), "utf8")); } catch { fail(`cannot read ${args[0] || "the file"} as JSON`); } };
  const write = (l) => { const r = save(l, now); if (r.problems) fail("not written:\n- " + r.problems.join("\n- ")); return r.latest; };
  const run = (change) => { const l = current(), r = change(l); if (r.error) fail(r.error); write(l); console.log(r.note); };
  // Held from the first read to the last write.
  const free = lock(); process.on("exit", free);
  if (cmd === "invoice-draft") { const g = file(); return run((l) => draftJob(l, g, "agent", now)); }
  if (cmd === "invoice") {
    const l = build(current(), now).l, d = l.drafts.find((x) => x.id === args[0]);
    if (!d) fail("no such draft: " + args[0]);
    const m = invoiceText(d, l.business, now);
    if (!d.email) console.log("warning: no email address for this client. Ask the owner for it.");
    if (!(l.business || {}).pay) console.log("warning: the owner has not said how clients pay them. Ask once before sending.");
    return console.log(`to: ${d.email || "?"}\nsubject: ${m.subject}\n---\n${m.text}`);
  }
  if (cmd === "invoice-asked") { const cancel = args.includes("--cancel"); return run((l) => setDraftAsked(l, args.filter((a) => a !== "--cancel")[0], "agent", cancel, now)); }
  if (cmd === "invoice-sent") return run((l) => invoiceSent(l, args[0], args[1] || now, now));
  if (cmd === "discard") return run((l) => discardDraft(l, args[0]));
  if (cmd === "jobs") {
    const l = current();
    if (!args[0]) return console.log(jobsText(build(l, now).l, money));
    const g = file(), r = upsertJobs(l, Array.isArray(g) ? g : g.jobs, root, now);
    // What is right is kept: one job that needs another look never holds back the others.
    const latest = write(l);
    for (const n of r.notes) console.log("note: " + n);
    console.log(jobsText(latest, money));
    if (r.problems.length) fail("not added:\n- " + r.problems.join("\n- "));
    return;
  }
  if (cmd === "photos") {
    let names = []; try { names = fs.readdirSync(path.join(root, PHOTOS)); } catch { /* no photo added yet */ }
    const left = names.filter((n) => isPhoto(n) && !names.includes(n.replace(/\.[^.]+$/, ".txt"))).sort();
    return console.log(left.length ? left.map((n) => `${PHOTOS}/${n}`).join("\n") : "No photo is waiting to be read.");
  }
  if (cmd === "files") {
    const left = unread(root, current()), wait = waiting(root);
    if (wait.length) console.log(`Waiting for the owner's answer on the page, leave them: ${wait.join(", ")}.`);
    return console.log(left.length ? `Not dealt with: ${left.length}.\n${left.map((f) => "- " + f).join("\n")}` : "Every file in incoming is dealt with.");
  }
  if (cmd === "file-done") {
    const g = String(args[0] || "").startsWith("@") ? file() : [{ path: args[0], why: args.slice(1).filter((a) => a !== "--missing").join(" "), missing: args.includes("--missing") }];
    const r = setAside(root, Array.isArray(g) ? g : [], now), left = unread(root, current()).length;
    refresh(now);
    for (const n of r.notes) console.log("set aside: " + n);
    console.log(left ? `Not dealt with: ${left}.` : "Every file in incoming is dealt with.");
    if (r.problems.length) fail("not set aside:\n- " + r.problems.join("\n- "));
    return;
  }
  if (cmd === "calendar") {
    const from = new Date(Date.parse(now) - 30 * 86400000).toISOString().slice(0, 10), list = calendar(root).filter((e) => e.repeats || (e.to >= from && e.from <= now));
    return console.log(list.length ? list.map((e) => `- ${e.from}${e.to > e.from ? " to " + e.to : ""} | ${e.title}${e.cancelled ? " | CANCELLED" : ""}${e.repeats ? " | repeats" : ""}`).join("\n") : "No calendar file in incoming has an entry in the last 30 days.");
  }
  moneyCli(argv);
  if (cmd === "show" || cmd === "profit") { const left = unread(root, current()).length; if (left) console.log(`Files in incoming not dealt with yet: ${left}. Run files to see them.`); }
}
