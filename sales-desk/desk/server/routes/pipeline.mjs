// Deals' routes and commands (the page is desk/sections/pipeline.js; Today's first run uses /import).
//   POST /own        {}                                  start your own (empty) Sales if there is none
//   POST /example    {}                                  before the first change on the example: the example becomes Sales, only when there is no file
//   POST /leave-example {}                               a file that still holds the example keeps only the person's own records
//   POST /stage      { deal, stage, reason?, note? }     move a deal; Lost needs a reason
//   POST /next       { deal, step, on }                  the next step and its day (step and on null: clear it)
//   POST /check      { deal, op: add|toggle|remove, text?, step?, done? }   the steps to close
//   POST /sell-next  { customer, text }                  "what to sell next" for a customer ("" clears it)
//   POST /targets    { month, team?, reps?: { id: n } }  this month's targets: the owner or a manager only
//   POST /import     { file }                            add the rows of a CSV inside the cabinet as leads
//   POST /deal       { company, contact?, email?, title?, value?, owner? }   a new deal by hand, in New
import { C, build, commit, current, empty, merge, importFile, setStage, setNext, editChecklist, setSellNext, setTargets, canSetTargets, addDeal, dayOf, isExample, ownedOf, keepExample, exampleNow } from "../lib.mjs";
import fs from "node:fs";
import path from "node:path";

export const routes = {
  "/own": ({ cur }) => (cur ? { reply: { data: cur } } : { next: empty(), message: "Started your own Sales" }),
  "/example": ({ cur, now }) => {
    if (cur) return isExample(cur) ? { reply: { data: cur } } : { error: "Your own Sales is here now. Reload the page to see it.", code: 409 };
    const d = exampleNow(now); return d ? { next: d, message: "Example saved" } : { error: "The example is missing from this cabinet.", code: 500 };
  },
  // The page calls this once it is the person's own (after the first update) while the file still holds the example:
  // the example goes (a copy is kept in data/.work/example-kept.json), so nothing a person adds lands among made-up deals.
  "/leave-example": ({ cur }) => {
    const own = ownedOf(cur); if (!own) return { reply: { data: cur } };
    keepExample(cur); return { next: own, message: "Started your own Sales" };
  },
  "/stage": ({ b, cur, at }) => setStage(cur, b.deal, b.stage, b.stage === "lost" ? { reason: b.reason, note: b.note } : null, at),
  "/next": ({ b, cur, at }) => setNext(cur, b.deal, b.step, b.on, at),
  "/check": ({ b, cur, at }) => editChecklist(cur, b.deal, b.op, b, at),
  "/sell-next": ({ b, cur, at }) => setSellNext(cur, b.customer, typeof b.text === "string" ? b.text : "", at),
  "/targets": ({ b, cur, person }) => {
    if (cur && !canSetTargets(cur, person)) return { error: "Only the sales manager or the cabinet's owner sets targets.", code: 403 };
    return setTargets(cur, b.month, b.team, b.reps);
  },
  "/import": ({ b, now }) => importFile(b.file, now),
  "/deal": ({ b, cur, at }) => addDeal(cur, b, at),
};

function show(d, now) {
  const today = dayOf(now.getTime()), out = [`Today is ${today}. ${C.plain(d.business) || "Sales"}: ${d.deals.length} deals, ${d.customers.length} customers.`];
  const line = (r) => {
    const o = { now, rep: r ? r.id : null }, n = C.numbers(d, o);
    return `${r ? C.plain(r.name) + (r.role === "manager" ? " (manager)" : "") : "Team"}: ${C.waiting(d, o).length} waiting, ${C.followups(d, o).length} follow-ups due, ${C.closing(d, o).length} closing this week, ${C.noNext(d, o).length} with no next step. Won ${C.money(n.won.amount, d.currency)}${n.target != null ? " of " + C.money(n.target, d.currency) : " (no target set)"}, open ${C.money(n.open.amount, d.currency)} in ${n.open.n} deals.`;
  };
  out.push(`Price list: ${(d.prices || []).length ? (d.prices || []).length + " items (node desk/desk.mjs prices lists them)" : "empty"}. Quotes: ${(d.quotes || []).length ? ["draft", "sent", "accepted"].map((s) => d.quotes.filter((q) => q.status === s).length + " " + s).join(", ") : "none"}.`);
  // Records with no file: read through a connection, or older ones that never said. The agent adds the file for any it
  // finds in incoming/, so the page never names a connection for words that came from a dropped file.
  const bare = [...(d.timeline || []).filter((e) => (e.via === "gmail" || e.via === "whatsapp") && !e.file).map((e) => "timeline " + e.id), ...(d.meetings || []).filter((m) => !m.file).map((m) => "meeting " + m.id)];
  if (bare.length) out.push(`No file named on ${bare.length} records (${bare.slice(0, 12).join(", ")}${bare.length > 12 ? ", ..." : ""}). Before you decide that nothing changed: each of these you find in a file in incoming/ needs its file in a patch (the timeline entry, the deal's last, the meeting); that alone is a change to save.`);
  out.push(line(null));
  for (const r of d.team) out.push("  " + line(r));
  out.push("", "Open deals (id | customer | stage | value | owner | next step | last message):");
  for (const x of d.deals.filter(C.isOpen)) {
    const marks = [x.hand && x.hand.stage && "stage set by hand", x.hand && x.hand.next && "next step set by hand", x.hand && x.hand.draft && "reply written by the person: keep it", x.asked && "reply waits in the chat for approval"].filter(Boolean);
    out.push(`  ${x.id} | ${C.plain((C.customer(d, x.customer) || {}).company)} | ${x.stage} | ${x.value != null ? C.money(x.value, d.currency) : "no value"} | ${x.owner || "unassigned"} | ${x.next ? x.next.step + " on " + x.next.on : "NO NEXT STEP"} | ${x.last ? x.last.by + " " + x.last.on + " via " + x.last.via : "none"}${marks.length ? " | " + marks.join(", ") : ""}`);
  }
  return out.join("\n");
}

export const commands = {
  show: {
    help: "Sales now: per rep and for the team, who waits, follow-ups, closing deals, and every open deal",
    run: (a, { cur, now, print }) => {
      if (cur && isExample(cur)) print("NOTE: this is the made-up example (" + C.plain(cur.business) + "), not the person's own records. Never report it as theirs. Before a read, run node desk/desk.mjs prepare-owned.\n");
      print(cur ? show(cur, now) : "Sales is empty: no deals yet. Read the mail, then save what you find.");
    },
  },
  "read-done": {
    help: "read-done   after a read that found nothing new: notes when Sales was read, so the page shows it was updated",
    run: (a, { cur, now, print, save }) => { if (!cur) { print("Sales is empty. Nothing to note."); return; } save({ next: { ...cur, readAt: now.toISOString() }, message: "Read noted, nothing else changed." }); },
  },
  "prepare-owned": {
    help: "prepare-owned   before a read: takes the made-up example out of Sales (a copy is kept), leaving only the person's own records",
    run: (a, { cur, print, save }) => {
      const own = ownedOf(cur);
      if (!own) { print(cur ? "Sales holds only the person's own records. Nothing to do." : "Sales is empty. Nothing to do."); return; }
      keepExample(cur);
      const d = save({ next: own, message: "The example is out of Sales; a copy is in desk/data/.work/example-kept.json." });
      print(`${d.deals.length} deals and ${d.customers.length} customers of the person's own are kept.`);
    },
  },
  save: {
    help: "save <file>   lay a JSON patch over Sales: { team, customers, deals, timeline, meetings } (only what you name changes)",
    run: (a, { now, fail, print }) => {
      const file = String(a[0] || "").replace(/^@/, "");
      if (!file) fail("name the JSON file, for example: node desk/desk.mjs save desk/data/.work/patch.json");
      let patch; try { patch = JSON.parse(fs.readFileSync(path.resolve(file), "utf8")); } catch (e) { fail("could not read " + file + " as JSON: " + e.message); }
      if (!patch || typeof patch !== "object" || Array.isArray(patch)) fail("the file must hold one object: { \"deals\": [...], \"timeline\": [...] }");
      const { next, kept } = merge(current(), patch, now);
      next.readAt = now.toISOString();
      const { d, problems } = build(next, now);
      if (problems.length) fail("nothing was saved. Fix these and run it again:\n  - " + problems.join("\n  - "));
      commit(d, now);
      print(`Saved. ${d.deals.length} deals, ${C.waiting(d, { now }).length} people waiting across the team.`);
      if (kept.length) print("Kept what a person changed by hand:\n  - " + kept.join("\n  - "));
      const need = C.waiting(d, { now }).filter((w) => !w.deal.draft).map((w) => w.deal.id);
      if (need.length) print("Still need a drafted reply: " + need.join(", "));
      const more = C.toPrepare(d, { now }).length; if (more) print(`${more} deals on Today still have something to prepare: run node desk/desk.mjs prepare`);
    },
  },
  import: { help: "import <csv>   add the rows of a CSV in this cabinet as leads", run: (a, { now, save }) => save(importFile(a.join(" "), now)) },
  numbers: {
    help: "numbers [rep-id]   the numbers box and the month bar, for one rep or the team",
    run: (a, { cur, now, fail, print }) => { if (!cur) fail("Sales is empty"); if (a[0] && !C.rep(cur, a[0])) fail("no team member with that id"); print(JSON.stringify(C.numbers(cur, { now, rep: a[0] || null }), null, 2)); },
  },
  targets: {
    help: "targets [YYYY-MM team=<n> <rep-id>=<n> ...]   show the targets, or set a month's when the manager tells you",
    run: (a, { cur, fail, print, save }) => {
      if (!cur) fail("Sales is empty");
      if (!a.length) { print(JSON.stringify(cur.targets || {}, null, 2)); return; }
      const reps = {}; let team = null;
      for (const kv of a.slice(1)) { const [k, v] = kv.split("="); if (k === "team") team = v; else reps[k] = v; }
      save(setTargets(cur, a[0], team, reps));
    },
  },
};
