/*
  Sales: the sums and lists every part of Sales agrees on. One copy, used by three readers:
  - the page (desk/index.html loads it as a plain script: window.SalesCore),
  - the page's server and the agents' helper (desk/server/lib.mjs imports it: globalThis.SalesCore).
  Nothing here touches files or the network, so a number on screen and the same number the
  Sales Assistant prints can never differ.

  Days are "YYYY-MM-DD" in the reader's own time zone. Messages, meetings and notes carry a full
  ISO time with its offset.
*/
(function (root, make) {
  var api = make();
  root.SalesCore = api;
  if (typeof module === "object" && module && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  var STAGES = ["new", "talking", "quoted", "won", "lost"];
  var OPEN = ["new", "talking", "quoted"];
  var STAGE_LABEL = { new: "New", talking: "Talking", quoted: "Quote sent", won: "Won", lost: "Lost" };
  var LOST = ["price", "competitor", "no-decision", "timing", "other"];
  var LOST_LABEL = { price: "Price", competitor: "Competitor", "no-decision": "No decision", timing: "Timing", other: "Other" };
  var VIA = ["gmail", "whatsapp", "call", "meeting", "note"];
  var VIA_LABEL = { gmail: "Gmail", whatsapp: "WhatsApp", call: "Call notes", meeting: "Meeting", note: "Note" };
  var QUOTE_STATUS = ["draft", "sent", "accepted"];
  var PLAY_LISTS = ["objections", "questions", "snippets"];
  var PLAY_LABEL = { objections: "Objection answers", questions: "First-call questions", snippets: "Reply snippets" };
  var DAY = /^\d{4}-\d\d-\d\d$/;
  var HOLD_HOURS = 18; // a reply sent to the chat for approval keeps the lead off "waiting" this long
  var QUIET_DAYS = 7;  // no answer this many days after our last message: a quiet deal
  var STUCK_DAYS = 14; // this many days in one stage: a deal that does not move
  var QUOTE_DAYS = 14; // a quote is good this many days, unless a person extends it
  var CALL = /\b(call|phone|ring)\b/i; // a next step that is a phone call

  function pad(n) { return String(n).padStart(2, "0"); }
  /** The day of a time, in this reader's time zone. A plain day is returned as it is. */
  function dayOf(v) {
    if (DAY.test(String(v || ""))) return String(v);
    var t = typeof v === "number" ? v : Date.parse(v || ""); if (isNaN(t)) return null;
    var d = new Date(t); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  function utc(day) { return Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)); }
  function daysBetween(a, b) { return Math.round((utc(b) - utc(a)) / 86400000); }
  function addDays(day, n) { return new Date(utc(day) + n * 86400000).toISOString().slice(0, 10); }
  function weekday(day) { return (new Date(utc(day)).getUTCDay() + 6) % 7; } // Monday is 0
  function monday(day) { return addDays(day, -weekday(day)); }
  function monthOf(day) { return String(day).slice(0, 7); }
  function monthEnd(month) { var y = +month.slice(0, 4), m = +month.slice(5, 7); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); }
  /** An instant to compare with; a plain day counts as its noon. */
  function when(v) { return DAY.test(String(v || "")) ? Date.parse(v + "T12:00:00") : Date.parse(v || ""); }
  function nowOf(o) { return o && o.now ? new Date(o.now) : new Date(); }
  function round2(n) { return Math.round(n * 100) / 100; }
  function money(n, cur) {
    if (typeof n !== "number" || !isFinite(n)) return "";
    var whole = n === Math.round(n);
    return (cur || "$") + round2(n).toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
  }
  function sum(list, f) { return round2(list.reduce(function (s, x) { var v = f ? f(x) : x; return s + (typeof v === "number" && isFinite(v) ? v : 0); }, 0)); }
  function median(list) {
    if (!list.length) return null;
    var s = list.slice().sort(function (a, b) { return a - b; }), m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }
  var plain = function (s) { return String(s == null ? "" : s).replace(/\s*\[DEMO\]\s*/g, " ").replace(/\s+/g, " ").trim(); };
  function first(name) { return plain(name).split(" ")[0] || ""; }

  /* ── Who is who ─────────────────────────────────────────────────────── */
  function rep(d, id) { return ((d && d.team) || []).filter(function (r) { return r.id === id; })[0] || null; }
  function managers(d) { return ((d && d.team) || []).filter(function (r) { return r.role === "manager"; }); }
  /** The team member a Cabinet person is: by email, then full name, then first name. Null when none fits. */
  function meOf(d, person) {
    var team = (d && d.team) || [], p = person || {}, email = String(p.email || "").toLowerCase(), name = plain(p.name).toLowerCase();
    var by = function (f) { return team.filter(f)[0] || null; };
    return (email && by(function (r) { return String(r.email || "").toLowerCase() === email; })) ||
      (name && by(function (r) { return plain(r.name).toLowerCase() === name; })) ||
      (name && by(function (r) { return first(r.name).toLowerCase() === name.split(" ")[0]; })) || null;
  }
  function customer(d, id) { return ((d && d.customers) || []).filter(function (c) { return c.id === id; })[0] || null; }
  function deal(d, id) { return ((d && d.deals) || []).filter(function (x) { return x.id === id; })[0] || null; }
  function dealsOf(d, customerId) { return ((d && d.deals) || []).filter(function (x) { return x.customer === customerId; }); }
  function timelineOf(d, dealId) { return ((d && d.timeline) || []).filter(function (e) { return e.deal === dealId; }).sort(function (a, b) { return when(b.on) - when(a.on); }); }
  function quotesOf(d, dealId) { return ((d && d.quotes) || []).filter(function (q) { return q.deal === dealId; }).sort(function (a, b) { return String(b.on).localeCompare(String(a.on)); }); }
  /** The person a deal is with: their entry on the customer's list of people, or just the name. */
  function contactOf(d, x) {
    var c = customer(d, x && x.customer), name = x && x.contact;
    return ((c && c.people) || []).filter(function (p) { return p.name === name; })[0] || (name ? { name: name } : null);
  }
  function isOpen(x) { return OPEN.indexOf(x.stage) >= 0; }

  /** Deals in view: one rep's (o.rep is a team id) or the whole team's (o.rep null). */
  function inView(d, o) { var r = o && o.rep; return ((d && d.deals) || []).filter(function (x) { return !r || x.owner === r; }); }

  /* ── Today ──────────────────────────────────────────────────────────── */
  /** Who waits for an answer: their message is the newest, the deal is open, and no reply waits in the chat. Longest first. */
  function waiting(d, o) {
    var now = nowOf(o).getTime();
    return inView(d, o).filter(function (x) {
      if (!isOpen(x) || !x.last || x.last.by !== "them") return false;
      if (x.snoozed && x.snoozed > dayOf(now)) return false; // snoozed in Replies until that day
      if (x.handled && Date.parse(x.handled.at) >= when(x.last.on)) return false; // the person answered another way
      if (x.asked && now - Date.parse(x.asked.at) < HOLD_HOURS * 3600000 && Date.parse(x.asked.at) >= when(x.last.on)) return false;
      return when(x.last.on) <= now;
    }).map(function (x) { return { deal: x, since: x.last.on, hours: Math.max(0, (now - when(x.last.on)) / 3600000) }; })
      .sort(function (a, b) { return when(a.since) - when(b.since); });
  }
  /** Next steps dated today or earlier on open deals. Most overdue first. */
  function followups(d, o) {
    var today = dayOf(nowOf(o).getTime());
    return inView(d, o).filter(function (x) { return isOpen(x) && x.next && x.next.on && x.next.on <= today; })
      .map(function (x) { return { deal: x, due: x.next.on, late: daysBetween(x.next.on, today) }; })
      .sort(function (a, b) { return a.due.localeCompare(b.due) || (b.deal.value || 0) - (a.deal.value || 0); });
  }
  /** Open deals expected to close this week (Monday to Sunday), soonest first. */
  function closing(d, o) {
    var today = dayOf(nowOf(o).getTime()), a = monday(today), b = addDays(a, 6);
    return inView(d, o).filter(function (x) { return isOpen(x) && x.close && x.close >= a && x.close <= b; })
      .sort(function (p, q) { return p.close.localeCompare(q.close) || (q.value || 0) - (p.value || 0); });
  }
  /** Today's meetings from the calendar, in order. A meeting belongs to its rep, or to the owner of its deal. */
  function meetingsToday(d, o) {
    var now = nowOf(o), today = dayOf(now.getTime()), r = o && o.rep;
    return ((d && d.meetings) || []).filter(function (m) {
      if (dayOf(m.on) !== today) return false;
      var x = m.deal ? deal(d, m.deal) : null, who = m.rep || (x && x.owner);
      return !r || who === r;
    }).map(function (m) {
      var notes = ((d && d.timeline) || []).filter(function (e) { return e.meeting === m.id; })[0] || null;
      var end = when(m.end || m.on) || when(m.on);
      return { meeting: m, notes: notes, over: end <= now.getTime() };
    }).sort(function (a, b) { return when(a.meeting.on) - when(b.meeting.on); });
  }
  /** Open deals with no next step: the Board flags them. */
  function noNext(d, o) { return inView(d, o).filter(function (x) { return isOpen(x) && !(x.next && x.next.step); }); }
  /** Open deals where we wrote last and they have not answered in a week or more. Longest quiet first. */
  function quiet(d, o) {
    var today = dayOf(nowOf(o).getTime());
    return inView(d, o).filter(function (x) { return isOpen(x) && x.last && x.last.by === "you" && daysBetween(dayOf(x.last.on), today) >= QUIET_DAYS; })
      .map(function (x) { return { deal: x, days: daysBetween(dayOf(x.last.on), today) }; })
      .sort(function (a, b) { return b.days - a.days; });
  }

  /** What the page's Today shows for each open deal, one job per deal, and what is still missing for it: "draft" (a reply,
      a nudge or a quote chase), "prep.talk" (points for a call) or "prep.why" (why a deal does not move). */
  function toPrepare(d, o) {
    var now = nowOf(o).getTime(), today = dayOf(now), tomorrow = addDays(today, 1), owes = {}, out = [];
    waiting(d, o).forEach(function (w) { owes[w.deal.id] = true; });
    inView(d, o).forEach(function (x) {
      if (!isOpen(x) || x.asked || (x.snoozed && x.snoozed > today)) return;
      var talk = x.prep && x.prep.talk && x.prep.talk.length, why = x.prep && x.prep.why, need = [], job = "";
      var since = (x.hand && x.hand.stage) || (((d.more || {}).deals || {})[x.id] || {}).stageAt || x.created;
      var still = (x.last && x.last.by === "you" && daysBetween(dayOf(x.last.on), today) >= QUIET_DAYS) || (x.stage !== "new" && since && daysBetween(dayOf(since), today) >= STUCK_DAYS);
      // moving again: a next step is planned and we wrote, or the person set it, in the last three days
      var moved = x.next && ((x.last && x.last.by === "you" && daysBetween(dayOf(x.last.on), today) <= 3) || (x.hand && x.hand.next && daysBetween(dayOf(x.hand.next), today) <= 3));
      var q = quotesOf(d, x.id).filter(function (v) { return v.status === "sent"; })[0], ends = q && quoteEnds(q);
      if (owes[x.id]) { job = "reply"; if (!x.draft) need.push("draft"); }
      else if (x.next && x.next.on <= tomorrow) { if (CALL.test(x.next.step)) { job = "call: " + x.next.step; if (!talk) need.push("prep.talk"); } else { job = "next step: " + x.next.step; if (!x.draft) need.push("draft, when the step is something to write"); } }
      else if (!x.next || (still && !moved)) { job = x.next ? "nudge, the deal has not moved" : "nudge, no next step"; if (!why) need.push("prep.why"); if (!x.draft) need.push("draft"); }
      else if (ends && daysBetween(today, ends) <= 3) { job = "chase quote " + q.number + ", good until " + ends; if (!x.draft) need.push("draft"); }
      if (need.length) out.push({ deal: x, job: job, need: need });
    });
    return out;
  }
  /** The last day a sent quote is good: the day a person extended it to, or two weeks after it went out. */
  function quoteEnds(q) { return q.until || (q.sent ? addDays(q.sent, QUOTE_DAYS) : null); }

  /* ── Numbers ────────────────────────────────────────────────────────── */
  function target(d, month, r) {
    var t = d && d.targets && d.targets[month];
    if (!t) return null;
    if (!r) return typeof t.team === "number" ? t.team : null;
    return t.reps && typeof t.reps[r] === "number" ? t.reps[r] : null;
  }
  /** Everything the numbers box, the hero's month bar and the Board's forecast line show. */
  function numbers(d, o) {
    var now = nowOf(o), today = dayOf(now.getTime()), month = monthOf(today), r = o && o.rep, all = inView(d, o);
    var closedIn = function (stage) { return all.filter(function (x) { return x.stage === stage && x.closed && monthOf(x.closed) === month; }); };
    var won = closedIn("won"), lost = closedIn("lost"), open = all.filter(isOpen);
    var monthClose = open.filter(function (x) { return x.close && monthOf(x.close) === month && x.close >= today; });
    var since = now.getTime() - 30 * 86400000;
    var hours = all.filter(function (x) { return x.first && x.first.replied && when(x.first.on) >= since; })
      .map(function (x) { return (when(x.first.replied) - when(x.first.on)) / 3600000; }).filter(function (h) { return h >= 0; });
    var mid = median(hours);
    var reasons = LOST.map(function (k) { return { reason: k, n: lost.filter(function (x) { return x.lost && x.lost.reason === k; }).length }; });
    var t = target(d, month, r), wonAmount = sum(won, function (x) { return x.value; }), soon = sum(monthClose, function (x) { return x.value; });
    return {
      month: month, today: today, daysLeft: daysBetween(today, monthEnd(month)),
      won: { amount: wonAmount, n: won.length },
      target: t,
      open: { amount: sum(open, function (x) { return x.value; }), n: open.length },
      reply: { hours: mid == null ? null : Math.round(mid * 10) / 10, n: hours.length },
      lost: { n: lost.length, reasons: reasons },
      closingMonth: { amount: soon, n: monthClose.length },
      forecast: round2(wonAmount + soon)
    };
  }

  /* ── The Board ──────────────────────────────────────────────────────── */
  /** Deals by stage. Open stages hold every open deal; Won and Lost hold this month's. Each column biggest first. */
  function board(d, o) {
    var month = monthOf(dayOf(nowOf(o).getTime())), out = {};
    STAGES.forEach(function (s) { out[s] = []; });
    inView(d, o).forEach(function (x) {
      if (isOpen(x) || (x.closed && monthOf(x.closed) === month)) out[x.stage].push(x);
    });
    STAGES.forEach(function (s) { out[s].sort(function (a, b) { return (b.value || 0) - (a.value || 0) || String(a.id).localeCompare(String(b.id)); }); });
    return out;
  }
  function nextStage(stage) { var i = STAGES.indexOf(stage); return i >= 0 && i < 3 ? STAGES[i + 1] : null; }

  /* ── The Sample: the example is moved so its newest day is today ────── */
  function shift(d, days) {
    if (!days) return d;
    var c = JSON.parse(JSON.stringify(d));
    var ms = days * 86400000;
    var moveT = function (v) { if (!v) return v; if (DAY.test(v)) return addDays(v, days); var t = Date.parse(v); if (isNaN(t)) return v; var off = String(v).match(/([+-]\d\d:\d\d|Z)$/); return isoAt(t + ms, off ? off[1] : null); };
    (c.deals || []).forEach(function (x) {
      ["created", "close", "closed"].forEach(function (k) { if (x[k]) x[k] = moveT(x[k]); });
      if (x.next && x.next.on) x.next.on = moveT(x.next.on);
      if (x.last && x.last.on) x.last.on = moveT(x.last.on);
      if (x.first) { x.first.on = moveT(x.first.on); if (x.first.replied) x.first.replied = moveT(x.first.replied); }
      ["asked", "draft", "prep", "handled"].forEach(function (k) { if (x[k] && x[k].at) x[k].at = moveT(x[k].at); });
      if (x.snoozed) x.snoozed = moveT(x.snoozed);
    });
    (c.customers || []).forEach(function (k) { (k.bought || []).forEach(function (b) { b.on = moveT(b.on); }); });
    (c.timeline || []).forEach(function (e) { e.on = moveT(e.on); });
    (c.meetings || []).forEach(function (m) { m.on = moveT(m.on); if (m.end) m.end = moveT(m.end); });
    (c.quotes || []).forEach(function (q) { ["on", "sent", "accepted", "until"].forEach(function (k) { if (q[k]) q[k] = moveT(q[k]); }); });
    if (c.targets) { var t = {}; Object.keys(c.targets).forEach(function (m) { t[monthOf(addDays(m + "-15", days))] = c.targets[m]; }); c.targets = t; }
    if (c.more) {
      Object.keys(c.more.deals || {}).forEach(function (k) { var v = c.more.deals[k]; if (v.stageAt) v.stageAt = moveT(v.stageAt); });
      Object.keys(c.more.meetings || {}).forEach(function (k) { var r = c.more.meetings[k].recap; ((r && r.actions) || []).forEach(function (a) { if (a.on) a.on = moveT(a.on); }); });
      (c.more.updates || []).forEach(function (u) { if (u.field === "close") u.to = moveT(u.to); if (u.at) u.at = moveT(u.at); });
      (c.more.enrolled || []).forEach(function (e) { e.start = moveT(e.start); if (e.stopped) e.stopped = moveT(e.stopped); });
    }
    if (c.at) c.at = moveT(c.at);
    return c;
  }
  /** A time written with a given offset ("+02:00", "Z"), or in the reader's own zone. */
  function isoAt(t, off) {
    var mins = off === "Z" ? 0 : off ? (off[0] === "-" ? -1 : 1) * (+off.slice(1, 3) * 60 + +off.slice(4, 6)) : -new Date(t).getTimezoneOffset();
    var s = new Date(t + mins * 60000).toISOString().slice(0, 19), sign = mins < 0 ? "-" : "+", a = Math.abs(mins);
    return s + (off === "Z" ? "Z" : sign + pad(Math.floor(a / 60)) + ":" + pad(a % 60));
  }

  return {
    STAGES: STAGES, OPEN: OPEN, STAGE_LABEL: STAGE_LABEL, LOST: LOST, LOST_LABEL: LOST_LABEL, VIA: VIA, VIA_LABEL: VIA_LABEL,
    QUOTE_STATUS: QUOTE_STATUS, PLAY_LISTS: PLAY_LISTS, PLAY_LABEL: PLAY_LABEL, DAY: DAY, HOLD_HOURS: HOLD_HOURS, QUIET_DAYS: QUIET_DAYS,
    dayOf: dayOf, addDays: addDays, daysBetween: daysBetween, weekday: weekday, monday: monday, monthOf: monthOf, monthEnd: monthEnd, when: when, isoAt: isoAt,
    money: money, sum: sum, round2: round2, median: median, plain: plain, first: first,
    rep: rep, managers: managers, meOf: meOf, customer: customer, deal: deal, dealsOf: dealsOf, timelineOf: timelineOf, quotesOf: quotesOf, contactOf: contactOf, isOpen: isOpen, inView: inView,
    waiting: waiting, followups: followups, closing: closing, meetingsToday: meetingsToday, noNext: noNext, quiet: quiet, toPrepare: toPrepare, quoteEnds: quoteEnds, CALL: CALL, QUOTE_DAYS: QUOTE_DAYS,
    target: target, numbers: numbers, board: board, nextStage: nextStage, shift: shift
  };
});
