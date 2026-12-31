// Customer support: the agents' commands. Each part adds its own in routes/<part>.mjs (export const commands).
// Run from the cabinet root: node desk/desk.mjs help
import { build, commit, current, damaged, DAMAGED } from "./lib.mjs";
import * as desk from "./routes/desk.mjs";
import * as tickets from "./routes/tickets.mjs";
import * as knowledge from "./routes/knowledge.mjs";
import * as rules from "./routes/rules.mjs";

const COMMANDS = Object.assign({}, desk.commands, tickets.commands, knowledge.commands, rules.commands);
const SHAPES = `What the desk holds (desk/data/support.json; never edit it directly). Days are YYYY-MM-DD, times
YYYY-MM-DDTHH:MM on the business's clock (a time with an offset is read into it). Missing data is left out; the page
says "Not in notes". Every ticket says where it came from: ch (email or wa) and via (gmail, whatsapp) or file (the
name of the file in incoming/ it was read from).
  business, about (one line), signoff (how replies are signed), team: [{ id, name, role }], me: the owner's team id
  customers: [{ id, name, email, phone, since: day, orders: [{ no, items, amount, d: day, state, shipped: day, track, flag }],
               via: shopify | gmail | whatsapp, or file }]   the owner's notes and VIP are theirs
  tickets:   [{ id: g-<gmail thread id> | w-<chat>-<day> | T-<n>, c: <customer id>, ch: email|wa, subj (a few words),
               st: open|pending|hold|closed, stAt: time, pri: urgent|normal|low, why (the reason for the priority),
               tags: [..], who: <team id> or null, sum (one or two sentences), lang (when not English),
               msgs: [[them|us, time, text, { ch, en (English of a foreign message) }]]   new messages join the thread,
               draft: { text, src: a:<saved answer> | k:<article> | o:<order no> | f:<file> | n:<why a nudge>, via: a:|k:,
                        notes (for the owner), round: "HH:MM", nudge: true, en },
               esc: { kind: refund|cancel|legal|angry|other, reason (one sentence), amount }   no draft with it,
               nod: why it was not drafted (nothing covers it),
               dup (what was merged), rating: { score: good|okay|bad, at, text } }]
  articles:  [{ id, title, type: FAQ|How-to|Known issue, body: [paragraphs], from: [ticket ids], by }]   yours are drafts
  answers:   [{ id, title, topic, text with {first_name} {order_number} {tracking} {day} {signoff} }]   yours are drafts
  topics:    [{ name, n (asked in the last 14 days), cov: a:<id> | k:<id> | null }]   the whole list each time
  weeks:     [{ d: the Monday, n, email, wa, first (median first reply, support minutes), res (median hours to solve),
               breach, good (% rated great), rated, soFar (optional: how many had come in by this weekday and hour,
               counted on weekday soFarWd, 0 is Sunday; the Report compares this week with it on that weekday) }]
  rules (only hits), targets and hours are the owner's. "round": true notes the reply round.`;

export function cli(argv) {
  const [cmd = "show", ...rest] = argv, now = new Date();
  const fail = (m) => { console.error("support: " + m); process.exit(1); };
  const print = (m) => console.log(m);
  if (cmd === "help" || cmd === "--help") { print("Customer support helper. Run from the cabinet root: node desk/desk.mjs <command>\n" + Object.entries(COMMANDS).map(([k, v]) => "  " + (v.help.startsWith(k) ? v.help : k + "   " + v.help)).join("\n") + "\n\n" + SHAPES); return; }
  const c = COMMANDS[cmd];
  if (!c) fail("unknown command: " + cmd + ". Run node desk/desk.mjs help");
  // A file that cannot be read is never treated as empty: a save over it would lose what it held.
  if (damaged()) fail(DAMAGED + " Tell the person in one sentence, and do not try to rebuild or replace it.");
  // save: a change's result ({ next, message } or { error }) is checked and written; returns what was written.
  const save = (out) => {
    if (out.error) fail(out.error);
    const { d, problems } = build(out.next, now);
    if (problems.length) fail("nothing was saved: " + problems.join("; "));
    commit(d, now); print("Saved. " + (out.message || "")); return d;
  };
  c.run(rest, { cur: current(), now, at: now.toISOString(), fail, print, save });
}
