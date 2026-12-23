// Sales: the agents' commands. Each section adds its own in routes/<section>.mjs (export const commands).
// Run from the cabinet root: node desk/desk.mjs help
import { build, commit, current, damaged, DAMAGED } from "./lib.mjs";
import * as pipeline from "./routes/pipeline.mjs";
import * as replies from "./routes/replies.mjs";
import * as quotes from "./routes/quotes.mjs";
import * as playbook from "./routes/playbook.mjs";
import * as desk from "./routes/desk.mjs";

const COMMANDS = Object.assign({}, pipeline.commands, replies.commands, quotes.commands, playbook.commands, desk.commands);
const SHAPES = `What Sales holds (desk/data/sales.json; never edit it directly):
  team:      [{ id, name, role: "rep|manager", email }]
  customers: [{ id, company, city, people: [{ name, role, email, phone }], bought: [{ on: "YYYY-MM-DD", what, amount }], next: "what to sell next" }]
  deals:     [{ id, customer, contact, title, value, stage: "new|talking|quoted|won|lost", owner: "<team id>", created, close: "expected close day",
               next: { step, on }, last: { on: "<ISO time>", by: "them|you", via: "gmail|whatsapp|call|meeting", quote: "their key sentence, 30 words at most", subject, file },
               first: { on, replied }, lost: { reason: "price|competitor|no-decision|timing|other", note }, closed, checklist: [{ id, text, done }], draft: { subject, body },
               prep: { why: "one line: why it does not move", talk: ["up to 5 points for a call, 160 letters each"], next: "a next step to suggest" },
               set by the page, keep as they are: snoozed: "YYYY-MM-DD" (off Replies until then), answered: { at, via: "whatsapp" } (copied and sent by the person),
               handled: { at } (the person answered another way) }]
  timeline:  [{ id, deal, on: "<ISO time>", via, by: "them|you", who, subject, text, meeting, file }]
  meetings:  [{ id, deal, rep, on, end, title, with, where, file }]   (from the calendar)
  via is the channel (gmail = an email). app: "outlook", on a last or a timeline entry, for an email read through Outlook. file: the name of the file in incoming/ a record was read from; leave it out
  only for what you read through a connection. The page says "From a file you added, <file>" or names the service.
  more:      what the page added in 0.3.1 (forecast, proposed updates, meeting recaps, sequences): only through its
             commands (propose, forecast, recap, meeting-brief, sequence, enroll, sequence-step, person, deal-edit, followup).
Quotes, prices, targets and the playbook change only through their commands.`;

export function cli(argv) {
  const [cmd = "show", ...rest] = argv, now = new Date();
  const fail = (m) => { console.error("sales: " + m); process.exit(1); };
  const print = (m) => console.log(m);
  if (cmd === "help" || cmd === "--help") { print("Sales helper. Run from the cabinet root: node desk/desk.mjs <command>\n" + Object.entries(COMMANDS).map(([k, v]) => "  " + (v.help.startsWith(k) ? v.help : k + "   " + v.help)).join("\n") + "\n\n" + SHAPES); return; }
  const c = COMMANDS[cmd];
  if (!c) fail("unknown command: " + cmd + ". Run node desk/desk.mjs help");
  // A file that cannot be read is never treated as empty: a save over it would lose what it held.
  if (damaged()) fail(DAMAGED + " Tell the person in one sentence, and do not try to rebuild or replace it.");
  // save: a hand change's result ({ next, message } or { error }) is checked and written; returns what was written.
  const save = (out) => {
    if (out.error) fail(out.error);
    const { d, problems } = build(out.next, now);
    if (problems.length) fail("nothing was saved: " + problems.join("; "));
    commit(d, now); print("Saved. " + (out.message || "")); return d;
  };
  c.run(rest, { cur: current(), now, at: now.toISOString(), fail, print, save });
}
