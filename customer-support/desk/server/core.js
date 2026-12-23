/*
  Customer support: the times, the example's shift and the sums every part of the desk agrees on. One copy, three
  readers:
  - the page (desk/index.html loads it as a plain script: window.SupportCore),
  - the page's server and the agents' helper (desk/server/lib.mjs imports it: globalThis.SupportCore),
  - the template's build (it turns the design's example into sample.js).
  Nothing here touches files or the network, so a wait on screen and the same wait the Customer Manager prints from
  `node desk/desk.mjs` can never differ.

  The saved file (desk/data/support.json) keeps real days ("YYYY-MM-DD") and times ("YYYY-MM-DDTHH:MM", the business's
  own clock). The screens work with minutes from midnight today (negative is earlier days) and days from today:
  toModel() turns one into the other.
*/
(function (root, make) {
  var api = make();
  root.SupportCore = api;
  if (typeof module === "object" && module && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  var DAY = /^\d{4}-\d\d-\d\d$/;
  var TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d/;
  var CHANNELS = ["email", "wa"];
  var STATUSES = ["open", "pending", "hold", "closed"];
  var PRIORITIES = ["urgent", "normal", "low"];
  var ESC_KINDS = ["refund", "cancel", "legal", "angry", "other"];
  var SCORES = ["good", "okay", "bad"];
  // The reply round's times (the reply-round job: every two hours from 09:00 to 17:00, Monday to Friday).
  var ROUNDS = ["09:00", "11:00", "13:00", "15:00", "17:00"];
  var ROUND_DAYS = [1, 2, 3, 4, 5];
  // The cabinet's jobs, as the Rules screen lists them: [name, when, what, what waits for you]
  var JOBS = [
    ["Reply round", "Every 2 hours from 09:00 to 17:00, Monday to Friday", "Reads new email and the WhatsApp chats you picked, tags, sets priority, marks replies near their target, drafts or escalates, drafts one nudge for a customer quiet 3 days", "Every reply"],
    ["Rating questions", "Every day at 16:00", "Drafts a one-question survey for tickets closed yesterday", "Every survey"],
    ["Knowledge run", "Friday at 15:00", "Drafts a saved answer or article for topics asked 3 or more times, lists articles past review, writes the week's numbers", "New articles and saved answers"],
  ];
  var ALONE = ["Read new email and the WhatsApp chats you picked", "Tag each ticket and set its priority, with the reason", "Draft replies from your saved answers, articles and files", "Find duplicates and merge them", "Write help article drafts from solved tickets", "Mark tickets near or past their reply target"];
  var ASK = ["Every email: you approve a send card in the chat", "Every WhatsApp reply: copied for you to send", "Refunds, cancellations, discounts and credit", "Publishing an article or a saved answer"];
  var NEVER = ["Promise money, a refund or anything free", "Answer a legal question or a threat", "Send anything on its own", "Use a fact that is not in your notes"];
  var TARGETS = { urgent: { first: 60, resolve: 540 }, normal: { first: 240, resolve: 1620 }, low: { first: 540, resolve: 2700 } };
  // Sunday first, as Date.getDay() counts; [open, close] in minutes from midnight, or null for closed
  var HOURS = [null, [540, 1020], [540, 1020], [540, 1020], [540, 1020], [540, 1020], null];
  var RULES = [
    { id: "r-angry", text: "Angry words, or a third message about one order, make it urgent", on: true, hits: 0 },
    { id: "r-lang", text: "Reply in the language the customer wrote in", on: true, hits: 0 },
  ];

  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function pad(n) { return String(n).padStart(2, "0"); }
  /** The day of a time, in this reader's time zone. A plain day is returned as it is. */
  function dayOf(v) {
    if (DAY.test(String(v || ""))) return String(v);
    var t = typeof v === "number" ? v : v instanceof Date ? v.getTime() : Date.parse(v || ""); if (isNaN(t)) return null;
    var d = new Date(t); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }
  /** "YYYY-MM-DDTHH:MM" on this reader's clock. */
  function stamp(t) { var d = new Date(t); return dayOf(t) + "T" + pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function utc(day) { return Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)); }
  function daysBetween(a, b) { return Math.round((utc(b) - utc(a)) / 86400000); }
  function addDays(day, n) { return new Date(utc(day) + n * 86400000).toISOString().slice(0, 10); }
  /** A saved time as "YYYY-MM-DDTHH:MM" on the business's clock: a time with an offset is read into this clock. */
  function normTime(v) {
    var s = String(v || ""); if (!TIME.test(s)) return null;
    if (/(Z|[+-]\d\d:?\d\d)$/.test(s)) { var t = Date.parse(s); return isNaN(t) ? null : stamp(t); }
    return isNaN(Date.parse(s.slice(0, 16))) ? null : s.slice(0, 16);
  }
  function shiftTime(v, n) { var s = String(v || ""); return TIME.test(s) ? addDays(s.slice(0, 10), n) + s.slice(10) : DAY.test(s) ? addDays(s, n) : v; }
  function isExample(d) { return /\[DEMO\]/.test((d && d.business) || ""); }
  function plain(s) { return String(s || "").replace(/\[DEMO\]\s*/g, "").trim(); }

  /** Every dated field of a saved file: fn(holder, key, kind) with kind "time" or "day". */
  function eachDated(d, fn) {
    ["roundAt", "readAt"].forEach(function (k) { if (d[k] != null) fn(d, k, "time"); });
    (d.tickets || []).forEach(function (t) {
      ["stAt", "copiedAt"].forEach(function (k) { if (t[k] != null) fn(t, k, "time"); });
      if (t.snooze != null) fn(t, "snooze", "day");
      (t.msgs || []).forEach(function (m) { if (m && m[1] != null) fn(m, 1, "time"); });
      ["esc", "rating", "card", "rcard"].forEach(function (k) { if (t[k] && t[k].at != null) fn(t[k], "at", "time"); });
    });
    (d.customers || []).forEach(function (c) {
      if (c.since != null) fn(c, "since", "day");
      (c.orders || []).forEach(function (o) { ["d", "shipped"].forEach(function (k) { if (o[k] != null) fn(o, k, "day"); }); });
    });
    (d.articles || []).forEach(function (a) { if (a.review != null) fn(a, "review", "day"); });
    (d.weeks || []).forEach(function (w) { if (w.d != null) fn(w, "d", "day"); });
  }
  /** The example moved by n days, so its "today" can be the real today. */
  function shift(x, n) { var d = clone(x); if (n) eachDated(d, function (r, k) { r[k] = shiftTime(r[k], n); }); return d; }

  function empty() {
    return { business: "", about: "", signoff: "", team: [], me: "", hours: clone(HOURS), targets: clone(TARGETS), rules: clone(RULES),
      answers: [], articles: [], topics: [], weeks: [], customers: [], tickets: [] };
  }

  /** The saved file as the screens work with it: minutes from midnight today, days from today. */
  function toModel(f, nowMs) {
    f = f || empty();
    var ex = isExample(f), now = new Date(nowMs == null ? Date.now() : nowMs), today = dayOf(now.getTime());
    var t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    var clock = ex && /^\d\d:\d\d$/.test(String(f.now || "")) ? +f.now.slice(0, 2) * 60 + +f.now.slice(3, 5) : now.getHours() * 60 + now.getMinutes();
    var m = clone(f);
    eachDated(m, function (r, k, kind) {
      var v = r[k];
      if (kind === "day") r[k] = DAY.test(String(v)) ? daysBetween(today, v) : null;
      else { var s = normTime(v); r[k] = s ? Math.round((Date.parse(s) - t0) / 60000) : null; }
    });
    m.business = plain(f.business); m.example = ex; m.now = clock; m.wd = now.getDay(); m.today = today;
    m.about = m.about || ""; m.signoff = m.signoff || "";
    m.team = m.team && m.team.length ? m.team : [{ id: "owner", name: "You", role: "Owner" }];
    if (!m.team.some(function (x) { return x.id === m.me; })) m.me = m.team[0].id;
    m.hours = Array.isArray(m.hours) && m.hours.length === 7 ? m.hours : clone(HOURS);
    m.targets = m.targets || clone(TARGETS);
    ["rules", "answers", "articles", "topics", "weeks", "customers", "tickets"].forEach(function (k) { if (!Array.isArray(m[k])) m[k] = []; });
    m.customers.forEach(function (c) { if (!Array.isArray(c.orders)) c.orders = []; if (c.notes == null) c.notes = ""; });
    m.tickets.forEach(function (t) { if (!Array.isArray(t.tags)) t.tags = []; if (!Array.isArray(t.msgs)) t.msgs = []; if (t.who === undefined) t.who = null; });
    m.articles.forEach(function (a) { if (!Array.isArray(a.from)) a.from = []; if (!Array.isArray(a.body)) a.body = []; });
    m.connected = m.connected || {};
    m.connect = [];
    m.rounds = ROUNDS.slice(); m.roundDays = ROUND_DAYS.slice();
    m.jobs = clone(JOBS); m.alone = ALONE.slice(); m.ask = ASK.slice(); m.never = NEVER.slice();
    return m;
  }

  /* ── The sums, on the model (minutes from midnight today). ── */
  function wdOf(D, n) { return (((D.wd + n) % 7) + 7) % 7; }
  /** Minutes inside support hours between two moments. */
  function bmin(D, a, b) {
    var n = 0;
    for (var d = Math.floor(a / 1440); d <= Math.floor(b / 1440); d++) {
      var h = D.hours[wdOf(D, d)]; if (!h) continue;
      var s = Math.max(a, d * 1440 + h[0]), e = Math.min(b, d * 1440 + h[1]);
      if (e > s) n += e - s;
    }
    return n;
  }
  function lastAt(t, from) { var l = (t.msgs || []).filter(function (m) { return m[0] === from; }); return l.length ? l[l.length - 1][1] : null; }
  // a pending or closed ticket opens again when the customer writes after its status was set
  function reopened(t) { var th = lastAt(t, "them"); return t.st !== "open" && t.st !== "hold" && th != null && th > (t.stAt == null ? -Infinity : t.stAt); }
  function status(t) { return reopened(t) ? "open" : t.st; }
  /** When the customer started waiting: their first message after our last reply, or null. */
  function since(t) {
    if (status(t) !== "open") return null;
    var us = lastAt(t, "us"), m = (t.msgs || []).filter(function (x) { return x[0] === "them" && (us == null || x[1] > us); })[0];
    return m ? m[1] : null;
  }
  function sla(D, t) {
    var s = since(t); if (s == null) return null;
    var used = bmin(D, s, D.now), tg = (D.targets[t.pri] || TARGETS.normal).first, r = used / tg;
    return { since: s, used: used, target: tg, r: r, wait: D.now - s, left: tg - used, tone: r >= 1 ? "red" : r >= 0.75 ? "amber" : "green", word: r >= 1 ? "Late" : r >= 0.75 ? "At risk" : "On time" };
  }
  function median(l) { if (!l.length) return null; var s = l.slice().sort(function (a, b) { return a - b; }), k = Math.floor(s.length / 2); return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; }
  /** Monday of this week, in minutes from midnight today. */
  function week0(D) { return -((D.wd + 6) % 7) * 1440; }
  /** This week so far: tickets opened, typical first reply (support minutes), typical time to solve (hours), past
      target, ratings. The Report screen and `node desk/desk.mjs numbers` both print these. */
  function thisWeek(D) {
    var W = week0(D), first = function (t) { return t.msgs[0] ? t.msgs[0][1] : null; };
    var opened = D.tickets.filter(function (t) { return first(t) != null && first(t) >= W; });
    var firsts = opened.map(function (t) { var th = t.msgs.filter(function (m) { return m[0] === "them"; })[0], u = t.msgs.filter(function (m) { return m[0] === "us"; })[0]; return th && u ? { t: t, m: bmin(D, th[1], u[1]) } : null; }).filter(Boolean);
    var closed = D.tickets.filter(function (t) { return status(t) === "closed" && t.stAt != null && t.stAt >= W && t.msgs.some(function (m) { return m[0] === "us"; }); });
    var waiting = D.tickets.filter(function (t) { return since(t) != null; });
    var breach = {};
    firsts.forEach(function (x) { if (x.m > (D.targets[x.t.pri] || TARGETS.normal).first) breach[x.t.id] = 1; });
    waiting.forEach(function (t) { if (sla(D, t).tone === "red") breach[t.id] = 1; });
    var rated = D.tickets.filter(function (t) { return t.rating && t.rating.at != null && t.rating.at >= W; });
    return { n: opened.length, email: opened.filter(function (t) { return t.ch === "email"; }).length, wa: opened.filter(function (t) { return t.ch === "wa"; }).length,
      first: median(firsts.map(function (x) { return x.m; })), res: median(closed.map(function (t) { return bmin(D, t.msgs[0][1], t.stAt) / 60; })),
      breach: Object.keys(breach).length, rated: rated.length, good: rated.length ? Math.round(rated.filter(function (t) { return t.rating.score === "good"; }).length / rated.length * 100) : null, opened: opened };
  }

  return { DAY: DAY, TIME: TIME, CHANNELS: CHANNELS, STATUSES: STATUSES, PRIORITIES: PRIORITIES, ESC_KINDS: ESC_KINDS, SCORES: SCORES, ROUNDS: ROUNDS, ROUND_DAYS: ROUND_DAYS,
    JOBS: JOBS, ALONE: ALONE, ASK: ASK, NEVER: NEVER, TARGETS: TARGETS, HOURS: HOURS, RULES: RULES,
    clone: clone, dayOf: dayOf, stamp: stamp, daysBetween: daysBetween, addDays: addDays, normTime: normTime, shift: shift, eachDated: eachDated,
    isExample: isExample, plain: plain, empty: empty, toModel: toModel,
    wdOf: wdOf, bmin: bmin, lastAt: lastAt, reopened: reopened, status: status, since: since, sla: sla, median: median, week0: week0, thisWeek: thisWeek };
});
