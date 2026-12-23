// Replies' routes and commands. Owned by the Replies section (desk/sections/replies.js).
//   POST /draft     { deal, body }                 keep the reply as the person edited it
//   POST /asked     { deal, body }                 keep the reply and note it went to the chat for approval
//   POST /note      { deal, text, meeting? }       call notes, typed or dictated, on the deal's timeline
//   POST /snooze    { deal, until }                off Replies until that day (until null: back on it now)
//   POST /not-lead  { deal }                       not a lead: the deal closes as Lost, reason "other", note "Not a lead"
//   POST /answered  { deal, body }                 the person copied the reply and sent it on WhatsApp themselves
//                                                  (Cabinet cannot send to WhatsApp): a timeline entry, and "answered on WhatsApp"
//   POST /call      { deal, text, answered?, step, on }   a call: what was said and the next step (answered false: no answer)
//   POST /handled   { deal }                       answered another way: nobody waits until the customer writes again
//   POST /unask     { deal }                       take back a reply that waits in the chat; it is a draft again
import { C, setDraft, addNote, setStage, answerWhatsApp, logCall, setHandled, unask, dayOf } from "../lib.mjs";

const SNOOZE_DAYS = 60;
const who = (cur, x) => C.plain(x.contact || (C.customer(cur, x.customer) || {}).company || x.id);

export function snooze(cur, id, until, today) {
  if (!cur) return { error: "There is nothing in Sales yet.", code: 409 };
  const x = (cur.deals || []).find((v) => v.id === id);
  if (!x) return { error: "That deal is not in Sales any more. Reload and try again.", code: 404 };
  if (until == null) { delete x.snoozed; return { next: cur, message: `${who(cur, x)} is back in Replies` }; }
  if (!C.isOpen(x)) return { error: "That deal is closed, so there is nothing to snooze.", code: 409 };
  if (!C.DAY.test(String(until)) || until <= today || until > C.addDays(today, SNOOZE_DAYS)) return { error: "Pick a day after today, up to two months ahead.", code: 400 };
  x.snoozed = until;
  return { next: cur, message: `${who(cur, x)} snoozed until ${until}` };
}

export const routes = {
  "/draft": ({ b, cur, at }) => setDraft(cur, b.deal, b.body, at, false),
  "/asked": ({ b, cur, at }) => setDraft(cur, b.deal, b.body, at, true),
  "/note": ({ b, cur, at, person }) => addNote(cur, b.deal, b.text, at, b.meeting || null, person.name),
  "/call": ({ b, cur, at, person }) => logCall(cur, b.deal, b, at, person.name),
  "/handled": ({ b, cur, at }) => setHandled(cur, b.deal, at),
  "/unask": ({ b, cur }) => unask(cur, b.deal),
  "/answered": ({ b, cur, at, person }) => answerWhatsApp(cur, b.deal, b.body, at, person.name),
  "/snooze": ({ b, cur, now }) => snooze(cur, b.deal, b.until, dayOf(now.getTime())),
  "/not-lead": ({ b, cur, at }) => {
    const x = cur && (cur.deals || []).find((v) => v.id === b.deal);
    if (x && !C.isOpen(x)) return { error: "That deal is already closed.", code: 409 };
    const r = setStage(cur, b.deal, "lost", { reason: "other", note: "Not a lead" }, at);
    if (r.next) r.message = `${who(cur, x)} marked not a lead`;
    return r;
  },
};

export const commands = {
  prepare: {
    help: "prepare [rep-id]   what Today shows that still has nothing prepared: deal | customer | the job | what to save for it",
    run: (a, { cur, now, fail, print }) => {
      if (!cur) fail("Sales is empty");
      const list = C.toPrepare(cur, { now, rep: a[0] || null });
      print(list.length ? list.map((p) => `${p.deal.id} | ${C.plain((C.customer(cur, p.deal.customer) || {}).company)} | ${p.job} | NEEDS ${p.need.join(" and ")}`).join("\n") : "Everything on Today is prepared.");
    },
  },
  waiting: {
    help: "waiting [rep-id]   who waits for a reply, longest first, and whether their reply is drafted",
    run: (a, { cur, now, fail, print }) => {
      if (!cur) fail("Sales is empty");
      const list = C.waiting(cur, { now, rep: a[0] || null });
      print(list.length ? list.map((w) => `${w.deal.id} | ${C.plain(w.deal.contact)} | waited ${Math.round(w.hours)} h | ${w.deal.draft ? (w.deal.hand && w.deal.hand.draft ? "reply written by the person" : "drafted") : "NEEDS A DRAFT"}`).join("\n") : "Nobody waits.");
    },
  },
  quiet: {
    help: "quiet [rep-id]   open deals with no answer for a week or more after our last message",
    run: (a, { cur, now, fail, print }) => {
      if (!cur) fail("Sales is empty");
      const list = C.quiet(cur, { now, rep: a[0] || null });
      print(list.length ? list.map((q) => `${q.deal.id} | ${C.plain(q.deal.contact)} | quiet ${q.days} days`).join("\n") : "No quiet deals.");
    },
  },
};
