// Tickets and customers: the reply and everything the owner sets on a conversation.
//   POST /approve   { id, text }      records the approved reply: a send card (Gmail) or copied text (WhatsApp)
//   POST /asked     { id, which }     the page asked the Customer Manager for the SEND_EMAIL card ("card" or "rcard")
//   POST /takeback  { id }            the approved reply waits again
//   POST /sent      { id }            a WhatsApp reply the owner sent (a Gmail one is the Customer Manager's to mark)
//   POST /draft     { id, text, src, ins }   the owner's words in the draft; /revert { id } puts the written one back
//   POST /decide    { id, decision }  the owner's decision on an escalation; /undecide { id }
//   POST /askans    { id }            ask for a saved answer on what nothing covers (the Friday knowledge run drafts it)
//   POST /field     { id, k: st|who|pri, v }   status, assignee, priority; /close { id } closes it (the e key)
//   POST /snooze    { id, days }      0 wakes it; /tag { id, tag, op: add|remove }; /note { id, text }
//   POST /vip       { id }            a customer's VIP mark; /cnote { id, text } a customer's notes
import { C, approve, markAsked, takeBack, markSent, setDraft, revert, decide, undecide, askAnswer, setField, snooze, tag, note, vip, custNotes, cardOf, markRatingSent, isExample, one, MONEY } from "../lib.mjs";

export const routes = {
  "/approve": ({ b, cur, now }) => approve(cur, b.id, b.text, now),
  "/asked": ({ b, cur, now }) => markAsked(cur, b.id, b.which, now),
  "/takeback": ({ b, cur }) => takeBack(cur, b.id),
  "/sent": ({ b, cur, now }) => markSent(cur, b.id, now, { byPage: true }),
  "/draft": ({ b, cur, now }) => setDraft(cur, b.id, b, now),
  "/revert": ({ b, cur }) => revert(cur, b.id),
  "/decide": ({ b, cur, now }) => decide(cur, b.id, b.decision, now),
  "/undecide": ({ b, cur }) => undecide(cur, b.id),
  "/askans": ({ b, cur }) => askAnswer(cur, b.id),
  "/field": ({ b, cur, now }) => setField(cur, b.id, b.k, b.v, now),
  "/close": ({ b, cur, now }) => setField(cur, b.id, "st", "closed", now),
  "/snooze": ({ b, cur, now }) => snooze(cur, b.id, b.days, now),
  "/tag": ({ b, cur, now }) => tag(cur, b.id, b.tag, b.op, now),
  "/note": ({ b, cur, now }) => note(cur, b.id, b.text, now),
  "/vip": ({ b, cur, now }) => vip(cur, b.id, now),
  "/cnote": ({ b, cur, now }) => custNotes(cur, b.id, b.text, now),
};

const mins = (m) => { m = Math.max(0, Math.round(m)); return m < 60 ? `${m} m` : m < 1440 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} m` : ""}` : `${Math.round(m / 1440)} d`; };
function ticketText(d, m, t) {
  const c = m.customers.find((x) => x.id === t.c) || { name: "Not in notes", orders: [] }, s = C.sla(m, t), out = [];
  out.push(`${t.id} | ${c.name}${c.vip ? " (VIP)" : ""} | ${t.ch === "wa" ? "WhatsApp" : "Gmail"} | ${t.subj}`);
  out.push(`status ${C.reopened(t) ? "reopened" : C.status(t)} | priority ${t.pri}${t.why ? ` (${t.why})` : ""} | assigned ${t.who || "nobody"} | tags ${t.tags.join(", ") || "none"}${t.snooze > 0 ? ` | snoozed for ${t.snooze} days` : ""}`);
  if (s) out.push(`waiting ${mins(s.wait)}, ${s.tone === "red" ? `${mins(-s.left)} past` : `${mins(s.left)} left of`} the ${mins(s.target)} first reply target (support hours)`);
  out.push(`customer: ${c.email || "email not in notes"}, ${c.phone || "phone not in notes"}${c.notes ? `. The owner's notes: ${c.notes}` : ""}`);
  for (const o of (c.orders || []).slice(0, 3)) out.push(`order ${o.no}: ${o.items}, $${o.amount ?? "not in notes"}, ${o.state}${o.track ? `, tracking ${o.track}` : ""}${o.flag ? `, ${o.flag}` : ""}`);
  out.push("messages:");
  const raw = d.tickets.find((y) => y.id === t.id);
  raw.msgs.forEach((x) => out.push(`  ${x[0] === "them" ? c.name : x[0] === "us" ? "us" : "private note"}, ${x[1]}${x[3] && x[3].ch ? ` (${x[3].ch === "wa" ? "WhatsApp" : "Gmail"})` : ""}: ${x[2].replace(/\n+/g, " / ")}`));
  if (t.esc) out.push(`ESCALATED (${t.esc.kind}${t.esc.amount ? `, $${t.esc.amount}` : ""}): ${t.esc.reason}${t.esc.decision ? ` | the owner decided: ${t.esc.decision}` : " | waits for the owner's decision"}`);
  if (t.nod) out.push(`not drafted: ${t.nod}`);
  if (t.draft) out.push(`draft (${t.draft.src}${t.hand && t.hand.draft ? ", changed by the owner: keep it" : ""}): ${String(t.draft.text).replace(/\n+/g, " / ")}`);
  if (t.card) out.push(`APPROVED, send card ${t.card.asked ? "asked for in the chat" : "not asked for yet"}: run node desk/desk.mjs card ${t.id}`);
  if (t.copied) out.push("APPROVED, copied for WhatsApp: the owner sends it");
  return out.join("\n");
}

export const commands = {
  ticket: {
    help: "ticket <id>   one ticket in full: the customer, their orders, every message, the draft or the escalation",
    run: (a, { cur, now, print, fail }) => {
      if (!cur) fail("Customer support is empty.");
      const m = C.toModel(cur, now.getTime()), t = m.tickets.find((x) => x.id === a[0]); if (!t) fail(`there is no ticket ${a[0]}`);
      print(ticketText(cur, m, t));
    },
  },
  card: {
    help: "card <id>   the SEND_EMAIL card for a reply the owner approved on the page (card rating-<id> for an approved rating question). Put it in your reply exactly as printed",
    run: (a, { cur, print, fail }) => {
      if (!cur) fail("Customer support is empty."); if (isExample(cur)) fail("that is the made-up example. Propose nothing.");
      const r = cardOf(cur, String(a[0] || "")); if (r.error) fail(r.error);
      print(r.block);
    },
  },
  sent: {
    help: "sent <id> [YYYY-MM-DDTHH:MM]   an approved email you found in Gmail's Sent mail, with the time it went (sent rating-<id> for a rating question)",
    run: (a, { cur, now, save, fail }) => {
      const id = String(a[0] || ""); if (!id) fail("name the ticket: sent <id>");
      if (a[1] && !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(a[1])) fail("the time is YYYY-MM-DDTHH:MM, as the Sent mail shows it");
      if (/^rating-/.test(id)) { save(markRatingSent(cur, id.slice(7))); return; }
      const t = cur && (cur.tickets || []).find((x) => x.id === id); if (t && !t.card) fail(`${id} has no approved send card. Never mark a reply sent that the owner did not approve.`);
      save(markSent(cur, id, now, { at: a[1] }));
    },
  },
  merge: {
    help: "merge <from> <into>   a duplicate: moves the messages of ticket <from> into <into> (same customer) and removes <from>",
    run: (a, { cur, fail, save }) => {
      if (!cur) fail("Customer support is empty.");
      const next = C.clone(cur), f = next.tickets.find((x) => x.id === a[0]), t = next.tickets.find((x) => x.id === a[1]);
      if (!f || !t) fail("name two tickets: merge <from> <into>"); if (f.c !== t.c) fail("they are different customers' tickets: never merge those");
      if (f.card || f.copied || (f.hand && Object.keys(f.hand).length)) fail(`${f.id} has the owner's changes on it: leave it`);
      for (const x of f.msgs) if (!t.msgs.some((y) => y[0] === x[0] && y[1] === x[1] && y[2] === x[2])) t.msgs.push(x.length > 3 ? x : [...x, { ch: f.ch }]);
      t.msgs.sort((x, y) => String(x[1]).localeCompare(String(y[1])));
      t.tags = [...new Set([...t.tags, ...f.tags])];
      t.dup = one(`${f.ch === t.ch ? "Another message" : `A ${f.ch === "wa" ? "WhatsApp" : "Gmail"} message`} asked the same thing, so it was merged into this ticket.`, 300);
      next.tickets = next.tickets.filter((x) => x.id !== f.id);
      save({ next, message: `${f.id} merged into ${t.id}.` });
    },
  },
  "check-draft": {
    help: "check-draft '<text>'   says whether a draft would be refused for money or a promise",
    run: (a, { print }) => print(MONEY.test(a.join(" ")) ? "Refused: it offers money or a promise. Escalate it with the reason instead." : "Fine."),
  },
};
