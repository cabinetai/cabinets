// The desk as a whole: starting your own, the example, Undo, and the Customer Manager's view of everything.
//   POST /own            {}    start your own (empty) desk when there is none
//   POST /example        {}    before the first change on the example: the example becomes the saved file, only when there is no file
//   POST /leave-example  {}    a file that still holds the example keeps only the person's own records
//   POST /reset-example  {}    the example back to how it started (only while the file holds the example)
//   POST /undo           { at } the page's last change taken back, while nothing was saved after it
import fs from "node:fs";
import path from "node:path";
import { C, build, commit, current, merge, isExample, ownedOf, keepExample, exampleNow, undo, holdsRecords, NOTHING_YET } from "../lib.mjs";

export const routes = {
  "/own": ({ cur }) => (cur ? { reply: { data: cur } } : { next: C.empty(), message: "Started your own Customer support", undoable: false }),
  "/example": ({ cur, now }) => {
    if (cur) return isExample(cur) ? { reply: { data: cur } } : { error: "Your own Customer support is here now. Reload the page to see it.", code: 409 };
    const d = exampleNow(now); return d ? { next: d, message: "Example saved", undoable: false } : { error: "The example is missing from this cabinet.", code: 500 };
  },
  "/leave-example": ({ cur }) => {
    const own = ownedOf(cur); if (!own) return { reply: { data: cur } };
    keepExample(cur); return { next: own, message: "Started your own Customer support", undoable: false };
  },
  "/reset-example": ({ cur, now }) => {
    if (cur && !isExample(cur)) return { error: "This is your own Customer support, not the example.", code: 409 };
    const d = exampleNow(now); return d ? { next: d, message: "The example is back to how it started", undoable: false } : { error: "The example is missing from this cabinet.", code: 500 };
  },
  "/undo": ({ b, cur }) => undo(cur, b.at),
};

const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const hm = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const mins = (m) => { if (m == null) return "not in notes"; m = Math.max(0, Math.round(m)); return m < 60 ? `${m} m` : m < 1440 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} m` : ""}` : `${Math.round(m / 1440)} d`; };
const ago = (m, now) => { const d = Math.floor(m / 1440); return d === 0 ? `today ${hm(((m % 1440) + 1440) % 1440)}` : d === -1 ? `yesterday ${hm(((m % 1440) + 1440) % 1440)}` : `${-d} days ago`; };
/** The numbers the owner sees on the Report screen, from the same sums. */
export function numbers(d, now) {
  const m = C.toModel(d, now.getTime()), w = C.thisWeek(m), last = m.weeks[m.weeks.length - 1] || null;
  const waiting = m.tickets.filter((t) => C.since(t) != null), s = waiting.map((t) => C.sla(m, t));
  return { thisWeek: { tickets: w.n, gmail: w.email, whatsapp: w.wa, firstReplyMinutes: w.first, solvedInHours: w.res, pastTarget: w.breach, rated: w.rated, ratedGreatPercent: w.good },
    lastWeek: last ? { from: last.d, tickets: last.n, firstReplyMinutes: last.first, solvedInHours: last.res, pastTarget: last.breach, ratedGreatPercent: last.good } : null,
    waitingNow: { all: waiting.length, late: s.filter((x) => x.tone === "red").length, atRisk: s.filter((x) => x.tone === "amber").length },
    targets: m.targets };
}
/** What the Customer Manager reads at the start of every run. */
function show(d, now) {
  const m = C.toModel(d, now.getTime()), out = [], cu = (id) => m.customers.find((c) => c.id === id) || { name: "Not in notes" };
  out.push(`Today is ${WEEKDAY[m.wd]} ${m.today}, ${hm(m.now)}. ${m.business ? `${m.business}${m.about ? `, ${m.about}` : ""}` : "The business is not named yet"}. Sign-off: ${m.signoff || "not set yet"}.`);
  out.push(`Team: ${m.team.map((x) => `${x.id} = ${x.name} (${x.role})`).join("; ")}.`);
  out.push(`Last reply round: ${m.roundAt == null ? "none yet" : ago(m.roundAt)}. Rounds run at ${m.rounds.join(", ")}, Monday to Friday.`);
  const hours = [1, 2, 3, 4, 5, 6, 0].map((i) => `${WEEKDAY[i].slice(0, 3)} ${m.hours[i] ? `${hm(m.hours[i][0])} to ${hm(m.hours[i][1])}` : "closed"}`).join(", ");
  out.push(`Support hours (the reply clock runs only inside them): ${hours}.`);
  out.push(`Reply targets, first reply: urgent ${mins(m.targets.urgent.first)}, normal ${mins(m.targets.normal.first)}, low ${mins(m.targets.low.first)}.`);
  const n = numbers(d, now), w = n.thisWeek;
  out.push("", `Measured on (the Report screen; quote these, never your own sums): this week ${w.tickets} tickets (Gmail ${w.gmail}, WhatsApp ${w.whatsapp}), first reply typically ${mins(w.firstReplyMinutes)}, solved in typically ${w.solvedInHours == null ? "not in notes" : mins(w.solvedInHours * 60)}, ${w.pastTarget} past the reply target, ${w.rated ? `${w.ratedGreatPercent}% of ${w.rated} ratings great` : "no ratings yet"}.`);
  const waiting = m.tickets.filter((t) => C.since(t) != null).sort((a, b) => C.sla(m, b).r - C.sla(m, a).r);
  out.push("", `Waiting for a reply (${waiting.length}), most urgent first:`);
  for (const t of waiting) {
    const s = C.sla(m, t), what = t.card ? "APPROVED, send card waits in the chat" : t.copied ? "APPROVED, copied for WhatsApp" : t.esc ? `ESCALATED${t.esc.decision ? `, the owner decided: ${t.esc.decision}` : ", waits for the owner's decision"}` : t.nod ? "not drafted" : t.draft && t.draft.text ? `drafted from ${t.draft.src}${t.hand && t.hand.draft ? ", changed by the owner: keep it" : ""}` : "NEEDS A DRAFT OR AN ESCALATION";
    out.push(`  ${t.id} | ${cu(t.c).name} | ${t.ch === "wa" ? "WhatsApp" : "Gmail"} | ${t.pri} | ${s.tone === "red" ? `${mins(-s.left)} late` : `${mins(s.left)} left`} | ${what}`);
  }
  const cards = m.tickets.filter((t) => t.card || t.rcard);
  if (cards.length) { out.push("Approved emails not sent yet. In every reply round look for each in Gmail's Sent mail; when it is there run node desk/desk.mjs sent <id> <the time it went>. Show a card only when the owner asks you in the chat:"); for (const t of cards) out.push(`  ${t.card ? t.id : "rating-" + t.id} | ${cu(t.c).name} | ${(t.card || t.rcard).asked ? "the owner asked you for the card" : "approved on the page"}`); }
  const quiet = m.tickets.filter((t) => C.status(t) === "pending" && !(t.snooze > 0) && C.lastAt(t, "us") != null && m.now - C.lastAt(t, "us") >= 3 * 1440);
  out.push("", `Waiting on the customer for 3 days or more (${quiet.length}): ${quiet.map((t) => `${t.id} ${cu(t.c).name}${t.draft && t.draft.nudge ? " (nudge drafted)" : " (draft one nudge)"}`).join("; ") || "none"}.`);
  const woke = m.tickets.filter((t) => t.snooze != null && t.snooze <= 0 && C.status(t) !== "closed");
  if (woke.length) out.push(`Snoozes that ended: ${woke.map((t) => `${t.id} ${cu(t.c).name}`).join("; ")}.`);
  const sv = m.tickets.filter((t) => t.survey === "draft");
  out.push(`Rating questions waiting for the owner's OK: ${sv.length}.`);
  const asked = [...m.topics.filter((x) => x.asked && !x.cov).map((x) => `topic "${x.name}"`), ...m.tickets.filter((t) => t.asked).map((t) => `ticket ${t.id}`)];
  if (asked.length) out.push(`The owner asked for saved answers on: ${asked.join("; ")}. Draft each at the Friday knowledge run.`);
  const past = m.articles.filter((a) => a.status === "published" && a.review != null && a.review < 0);
  out.push(`Knowledge: ${m.answers.filter((a) => a.status !== "draft").length} saved answers, ${m.articles.filter((a) => a.status === "published").length} published articles, ${m.answers.filter((a) => a.status === "draft").length + m.articles.filter((a) => a.status === "draft").length} drafts waiting for the owner, ${past.length} past their review day. node desk/desk.mjs answers prints them.`);
  out.push("", `The owner's rules (follow the ones that are on): ${m.rules.filter((r) => r.on).map((r) => `${r.id}: ${r.text}`).join("; ") || "none"}.`);
  out.push(`Acts alone: ${m.alone.join("; ")}.`, `Asks first: ${m.ask.join("; ")}.`, `Never: ${m.never.join("; ")}.`);
  return out.join("\n");
}

export const commands = {
  show: {
    help: "show   the desk now: who waits and for how long against the reply target, drafts, escalations, approved replies, customers quiet 3 days, rating questions, the numbers, the rules",
    run: (a, { cur, now, print }) => {
      if (cur && isExample(cur)) print("NOTE: this is the made-up example (" + C.plain(cur.business) + "), not the person's own records. Never report it as theirs. Before a round, run node desk/desk.mjs prepare-owned.\n");
      print(cur ? show(cur, now) : "Customer support is empty: nothing saved yet. Read what is connected and the files in incoming/, then save what you find.");
    },
  },
  "prepare-owned": {
    help: "prepare-owned   before a round: takes the made-up example out (a copy is kept), leaving only the person's own records",
    run: (a, { cur, print, save }) => {
      // No file yet: nothing to take out. The first save that holds a record of the person's own writes the file.
      if (!cur) { print("Customer support holds nothing yet, so there is no example to take out. Read the sources; the first save with a record of the person's own starts their desk."); return; }
      const own = ownedOf(cur);
      if (!own) { print("Customer support holds only the person's own records. Nothing to do."); return; }
      keepExample(cur); save({ next: own, message: "The example is out; a copy is in desk/data/.work/example-kept.json." });
    },
  },
  save: {
    help: "save <file>   lay a JSON patch over the desk (only what you name changes; lists are matched by id, messages join the thread). Add \"round\": true after a reply round",
    run: (a, { now, fail, print }) => {
      const file = String(a[0] || "").replace(/^@/, "");
      if (!file) fail("name the JSON file, for example: node desk/desk.mjs save desk/data/.work/round.json");
      let patch; try { patch = JSON.parse(fs.readFileSync(path.resolve(file), "utf8")); } catch (e) { fail("could not read " + file + " as JSON: " + e.message); }
      if (!patch || typeof patch !== "object" || Array.isArray(patch)) fail("the file must hold one object: { \"tickets\": [...], \"customers\": [...] }");
      const cur = current(); if (cur && isExample(cur)) fail("the file still holds the made-up example. Run node desk/desk.mjs prepare-owned first.");
      const { next, kept } = merge(cur, patch, now);
      next.readAt = now.toISOString();
      const { d, problems } = build(next, now);
      if (problems.length) fail("nothing was saved. Fix these and run it again:\n  - " + problems.join("\n  - "));
      if (!cur && !holdsRecords(d)) { print(NOTHING_YET); return; }
      commit(d, now);
      const m = C.toModel(d, now.getTime()), w = m.tickets.filter((t) => C.since(t) != null), late = w.filter((t) => C.sla(m, t).tone === "red").length;
      const longest = w.sort((x, y) => C.sla(m, y).wait - C.sla(m, x).wait)[0];
      print(`Saved. ${w.length} waiting for a reply (${late} late), ${w.filter((t) => t.esc && !t.esc.decision).length} escalated to the owner, ${w.filter((t) => t.draft && t.draft.text && !t.esc).length} drafted.${longest ? ` Waited longest: ${(m.customers.find((c) => c.id === longest.c) || { name: longest.c }).name}, ${mins(C.sla(m, longest).wait)}.` : ""}`);
      if (kept.length) print("Kept what the owner did, or left out:\n  - " + kept.join("\n  - "));
    },
  },
  checked: {
    help: "checked   after a round that found nothing new: notes that it ran, so the page shows when the last round was",
    run: (a, { cur, now, fail, print, save }) => {
      if (cur && isExample(cur)) fail("the file still holds the made-up example. Run node desk/desk.mjs prepare-owned first.");
      if (!cur) { print(NOTHING_YET); return; }
      const { next } = merge(cur || C.empty(), { round: true }, now); next.readAt = now.toISOString(); save({ next, message: "The round is noted." });
    },
  },
  numbers: {
    help: "numbers   the Report screen's figures as JSON: this week's tickets, first reply, solved in, past target and ratings, last week's, and who waits now",
    run: (a, { cur, now, print }) => print(JSON.stringify(numbers(cur || C.empty(), now), null, 2)),
  },
};
