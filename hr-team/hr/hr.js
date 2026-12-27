// Draws the HR pages from hr/data/latest.json. What a person does here is saved by the page's own server
// (hr/server/main.mjs); a reply is asked for in the chat, where the HR Partner sends it only after an OK.
(function () {
  "use strict";
  let cab = window.cabinet && window.cabinet.files ? window.cabinet : null, APP = "hr", HERE = null, ROLE = "owner";
  const AGENT = "hr-partner", $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // Demo files keep their [DEMO] tag on disk; on screen the Example label says it.
  const plain = (x) => String(x || "").replace(/\s*\[DEMO\]\s*/g, " ").trim();
  const ic = (n, c) => `<svg class="ic ${c || ""}" aria-hidden="true"><use href="#i-${n}" /></svg>`;
  const some = (n, one, many) => `${n} ${n === 1 ? one : many}`, cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
  const list = (a) => a.length < 2 ? a[0] || "" : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];
  // The words of a name that carry letters: an emoji or a "III" at the end gives no initial and no first name.
  const words = (name) => { const l = plain(name).split(/\s+/).filter((w) => /\p{L}/u.test(w)), k = l.filter((w, i) => !i || !/^(?:jr|sr|ii|iii|iv)\.?$/i.test(w)); return k.length ? k : [plain(name)]; };
  const letter = (w) => { const m = /\p{L}\p{M}*/u.exec(w); return m ? m[0] : [...w][0] || ""; };
  const first = (name) => words(name)[0], nk = (name) => plain(name).toLowerCase();
  const VIA = { slack: "Slack", teams: "Microsoft Teams", email: "email" };

  /* ── Days are YYYY-MM-DD strings; the sums are done at noon UTC so no clock change moves a day ── */
  const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const at = (d) => new Date(d + "T12:00:00Z"), addDays = (d, n) => new Date(at(d).getTime() + n * 864e5).toISOString().slice(0, 10);
  const weekday = (d) => (at(d).getUTCDay() + 6) % 7, monday = (d) => addDays(d, -weekday(d)), between = (a, b) => Math.round((at(b) - at(a)) / 864e5);
  /** Today, or on a weekend the Monday after: the day the calendar opens on. */
  const workday = () => { const d = today(); return weekday(d) > 4 ? addDays(monday(d), 7) : d; };
  const fmt = (o) => { const f = new Intl.DateTimeFormat("en-US", Object.assign({ timeZone: "UTC" }, o)); return (d) => f.format(at(d)); };
  const mDay = fmt({ month: "short", day: "numeric" }), mDayY = fmt({ month: "short", day: "numeric", year: "numeric" }), month = fmt({ month: "long" }), longDay = fmt({ weekday: "long" });
  const short = (d) => (Math.abs(between(today(), d)) > 200 ? mDayY : mDay)(d);
  const clock = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" });
  const localDay = (iso) => { const t = new Date(iso); return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  /** "today", "tomorrow", "Thursday" within the week ahead, else the date. */
  const near = (d) => { const n = between(today(), d); return n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : n > 1 && n < 7 ? longDay(d) : short(d); };
  const came = (iso) => { const d = localDay(iso), n = between(d, today()); return (n === 0 ? "today" : n === 1 ? "yesterday" : n < 7 ? longDay(d) : short(d)) + " " + clock.format(new Date(iso)); };
  const cameShort = (iso) => { const d = localDay(iso), n = between(d, today()); return n === 0 ? clock.format(new Date(iso)) : n === 1 ? "Yesterday" : n < 7 ? longDay(d).slice(0, 3) : short(d); };
  /** "Jan 21", "Jan 21 and 22", "Jan 25 to 29", "Jan 29 to Feb 3". */
  const range = (a, b) => a === b ? short(a) : `${short(a)}${addDays(a, 1) === b ? " and " : " to "}${a.slice(0, 7) === b.slice(0, 7) ? Number(b.slice(8)) : short(b)}`;
  const workdays = (a, b) => { let n = 0; for (let d = a; d <= b && n < 400; d = addDays(d, 1)) if (weekday(d) < 5) n++; return n; };

  const LISTS = ["handbook", "questions", "requests", "roster", "people", "away", "papers", "changes"];
  const S = { company: "", page: "calendar", sel: "", who: "", hire: "", sec: "", team: "All", q: "", edit: false, dec: "", renew: "", start: "", cal: "", allRows: false, allDays: false, busy: false };
  LISTS.forEach((k) => { S[k] = []; });
  const apply = (l) => { S.company = l.company || ""; LISTS.forEach((k) => { S[k] = Array.isArray(l[k]) ? l[k] : []; }); };
  // The example as shown, until it is on disk: the first change stores it there first, so the change has a desk to land on.
  let SHOWN = null;
  function useSample() { const l = window.hrSample({ day: workday(), week: monday(workday()), addDays, weekday }); SHOWN = l; S.sample = true; apply(JSON.parse(JSON.stringify(l))); }

  /* ── Words being typed are kept in this browser until they are saved, so a reload never loses them ── */
  const TKEY = "hr.typed"; let TXT = {};
  const place = () => (HERE && HERE.cabinetPath) || "";
  const keep = (k, v) => { if (v == null) delete TXT[k]; else TXT[k] = v; try { if (Object.keys(TXT).length) localStorage.setItem(TKEY, JSON.stringify({ at: place(), txt: TXT })); else localStorage.removeItem(TKEY); } catch (e) { } };
  const typed = (k, saved) => k in TXT ? TXT[k] : saved;

  let tt, undoFn = null;
  const hush = () => { clearTimeout(tt); $("toast").classList.remove("on"); undoFn = null; };
  /** A short message at the bottom. One that offers Undo, or says something went wrong (stay), waits to be closed; the
      rest leave by themselves. #said reads it out: it is always on the page, so a screen reader hears every change. */
  function say(text, undo, stay) {
    const el = $("toast"), hold = undo || stay; clearTimeout(tt); undoFn = undo || null; $("said").textContent = text;
    el.innerHTML = `<span>${esc(text)}</span>${undo ? '<button type="button" data-act="undo">Undo</button>' : ""}${hold ? `<button type="button" class="x" data-act="hush" aria-label="Close this message">${ic("x")}</button>` : ""}`;
    el.classList.add("on"); if (!hold) tt = setTimeout(hush, 6000);
  }
  /** A field that needs words before anything can be sent: marked, focused, and said. */
  function missing(k, text) { const f = document.querySelector(k[0] === "#" ? k : `[data-k="${CSS.escape(k)}"]`); if (f) { f.setAttribute("aria-invalid", "true"); f.setAttribute("aria-describedby", "said"); f.focus(); } say(text, null, true); }

  /* ── Saving, and asking in the chat ── */
  const canWrite = () => !!cab && ROLE !== "viewer", viewer = () => ROLE === "viewer";
  const serverUrl = (route) => "/api/app-server/run/" + (place() + "/" + APP).split("/").map(encodeURIComponent).join("/") + "/~/" + route;
  function send(route, body) {
    if (S.sample && SHOWN && route !== "example") return send("example", { example: SHOWN }).then((j) => { if (!j) return j; SHOWN = null; return send(route, body); });
    return fetch(serverUrl(route), { method: "POST", credentials: "same-origin", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j: j || {} }), () => ({ ok: false, j: {} })))
      .then((x) => { if (x.ok) return x.j; if (x.j.code === "own-desk") loadDesk(); say(x.j.code === "app-not-allowed" ? "Press Allow at the top of this page first, then try again." : x.j.error || "That did not save. Try again.", null, true); return null; },
        () => { say("That did not save. Try again.", null, true); return null; });
  }
  /** Saves one change and shows it. Resolves true once it is on disk. */
  function post(route, body) {
    if (!cab) { say("Open this in Cabinet to try it."); return Promise.resolve(false); }
    if (!canWrite() || S.busy) return Promise.resolve(false);
    S.busy = true;
    // Nothing is typed into a field while it is being saved: those words would be in no save, and cleared after it.
    const fields = [...document.querySelectorAll("#page .field")]; fields.forEach((f) => { f.disabled = true; });
    return send(route, demo() ? Object.assign({ example: true }, body) : body).then((j) => { S.busy = false; fields.forEach((f) => { f.disabled = false; }); if (!j || !j.latest) return false; apply(j.latest); return true; });
  }
  const demo = () => B.example();
  const noAsk = () => demo() ? "This is the example. Press Update now to fill it with your own." : !cab ? "Open this in Cabinet to ask the HR Partner." : viewer() ? "Only the owner and editors can ask the HR Partner." : "";
  /** Resolves "sent", "box" (written in the chat box, for the person to send), or false when the chat did not open. */
  function ask(text, done) {
    const why = noAsk(); if (why) { say(why); return Promise.resolve(false); }
    return cab.ask(text, { agent: AGENT }).then((r) => { const sent = !!(r && r.conversationId); if (!sent) say("It is in the chat box. Press Send there."); else if (done) say(done); return sent ? "sent" : "box"; }, (e) => { say((e && e.message) || "The chat did not open. Try again.", null, true); return false; });
  }

  /* ── The handbook and its quotes ── */
  const section = (id) => S.handbook.find((s) => s.id === id) || null;
  const qnorm = (s) => String(s || "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
  /** The same check as the helper: "ok", "gone" (the handbook no longer has these words) or "none". */
  // The same check as holds in server/lib.mjs: a quote never starts or ends inside a word or a number.
  const whole = (where, i, words) => !(/^[\p{L}\p{N}]/u.test(words) && /(?:[\p{L}\p{N}]|\p{N}[.,])$/u.test(where.slice(0, i))) && !(/[\p{L}\p{N}]$/u.test(words) && /^(?:[\p{L}\p{N}]|[.,]\p{N}|['\u2019]\p{L})/u.test(where.slice(i + words.length)));
  const holds = (where, words) => { for (let i = where.indexOf(words); i >= 0; i = where.indexOf(words, i + 1)) if (whole(where, i, words)) return true; return false; };
  const quoteState = (q) => { if (!q.quote) return "none"; const s = section(q.quote.section), w = qnorm(q.quote.words); return s && w.split(" ").length >= 3 && holds(qnorm(s.text), w) ? "ok" : "gone"; };
  /** Text with each of these quotes marked, matched the way the check matches: spacing and curly marks aside. */
  function marked(text, quotes) {
    const hits = [];
    quotes.forEach((w) => { const re = qnorm(w).split(" ").map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/'/g, "['\u2018\u2019]").replace(/"/g, '["\u201c\u201d]')).join("\\s+"); if (w) for (const m of text.matchAll(new RegExp(`(?=(${re}))`, "gi"))) if (whole(text, m.index, m[1])) { hits.push([m.index, m.index + m[1].length]); break; } });
    hits.sort((a, b) => a[0] - b[0]); let out = "", i = 0;
    hits.forEach(([a, b]) => { if (a < i) return; out += esc(text.slice(i, a)) + "<mark>" + esc(text.slice(a, b)) + "</mark>"; i = b; });
    return out + esc(text.slice(i));
  }

  /* ── People: everyone the desk knows, the HR export first ── */
  let DIR = new Map(), TEAMS = [];
  function directory() {
    DIR = new Map();
    const add = (name, o) => { const k = nk(name); if (!k) return; const e = DIR.get(k) || { name: plain(name) }; for (const f in o) if (o[f] != null && o[f] !== "" && e[f] == null) e[f] = o[f]; DIR.set(k, e); };
    S.roster.forEach((p) => add(p.name, { role: p.role, team: p.team, manager: p.manager, email: p.email, started: p.started, left: p.left }));
    S.people.forEach((p) => add(p.name, p.kind === "start" ? { role: p.role, team: p.team, started: p.day, hire: p } : { role: p.role, team: p.team, leaves: p.day, hire: p }));
    S.questions.concat(S.requests).forEach((q) => add(q.who, { team: q.team })); S.away.concat(S.papers).forEach((a) => add(a.name, { team: a.team }));
    const n = {}; DIR.forEach((p) => { if (p.team) n[p.team] = (n[p.team] || 0) + 1; });
    TEAMS = Object.keys(n).sort((a, b) => n[b] - n[a] || a.localeCompare(b));
  }
  const person = (name) => DIR.get(nk(name)) || { name: plain(name) };
  const color = (name) => { const i = TEAMS.indexOf(person(name).team); return "t" + (i >= 0 && i < 4 ? i + 1 : 0); };
  const av = (name, c) => `<span class="av ${color(name)} ${c || ""}" title="${esc(plain(name))}" aria-hidden="true">${esc(words(name).filter((w, i, a) => i === 0 || i === a.length - 1).map(letter).join("").toUpperCase())}</span>`;

  /** The first name, or the whole one when two people here share it. Replies always start with the first name. */
  const call = (n) => { const f = first(n); let k = 0; DIR.forEach((p) => { if (first(p.name) === f) k++; }); return k > 1 ? person(n).name : f; };
  /** How it came: "by email", "on Slack", or "in your time off list" when nobody wrote a message. */
  const how = (v) => v === "email" ? "by email" : v === "list" ? "in your time off list" : "on " + VIA[v];

  /* ── Time off ── */
  const approved = () => S.requests.filter((r) => r.decision === "approve");
  /** Already in the time off list the HR Partner read: it needs no bar of its own and no reminder. */
  const listed = (r) => S.away.some((a) => nk(a.name) === nk(r.who) && a.from <= r.first && a.to >= r.last);
  const offs = () => S.away.map((a) => ({ name: a.name, from: a.from, to: a.to })).concat(approved().filter((r) => !listed(r)).map((r) => ({ name: r.who, from: r.first, to: r.last })));
  const outOn = (d) => [...new Set(offs().filter((o) => o.from <= d && o.to >= d).map((o) => nk(o.name)))];
  const mates = (r) => { const t = person(r.who).team; return t ? [...DIR.values()].filter((p) => p.team === t && nk(p.name) !== nk(r.who) && !(p.started > r.last) && !(p.leaves && p.leaves < r.first)) : []; };
  function others(r) {
    const t = person(r.who).team; if (!t) return "";
    const m = mates(r).map((p) => nk(p.name)), o = offs().filter((x) => m.includes(nk(x.name)) && x.from <= r.last && x.to >= r.first);
    if (!o.length) return `Nobody else in ${t} is away then.`;
    return list(o.slice(0, 3).map((x) => { const a = x.from < r.first ? r.first : x.from, b = x.to > r.last ? r.last : x.to; return `${call(x.name)} (${range(a, b)})`; }).concat(o.length > 3 ? [`${o.length - 3} more`] : [])) + ` ${o.length === 1 ? "is" : "are"} away too.`;
  }
  /** Who is in on each day of the first week asked for. A big team shows as numbers, with only the people away drawn. */
  function cover(r) {
    const m = mates(r); if (!m.length || !S.roster.length) return "";
    const w = monday(weekday(r.first) > 4 ? addDays(r.first, 7 - weekday(r.first)) : r.first), all = [{ name: r.who }, ...m], big = all.length > 9;
    return `<div class="cover">${[0, 1, 2, 3, 4].map((i) => { const d = addDays(w, i), on = d >= r.first && d <= r.last, gone = outOn(d), out = all.filter((p) => gone.includes(nk(p.name)) || (on && nk(p.name) === nk(r.who))), inn = all.filter((p) => !out.includes(p));
      return `<div class="cd ${on ? "ask" : ""}"><span class="cl">${longDay(d).slice(0, 3)} <b>${Number(d.slice(8))}</b></span><span class="faces">${(big ? [] : inn).map((p) => av(p.name)).join("")}${out.slice(0, 6).map((p) => av(p.name, "out")).join("")}</span><span class="cn"><b>${inn.length}</b> in</span></div>`; }).join("")}</div>`;
  }
  function facts(r) { const p = person(r.who), n = workdays(r.first, r.last), left = p.left != null ? Math.round((p.left - n) * 100) / 100 : 0; return `<dl class="facts"><div><dt>Working days asked for</dt><dd>${n}</dd></div>${p.left != null ? `<div><dt>Vacation days left now</dt><dd>${p.left}</dd></div><div><dt>Left after these ${n === 1 ? "1 day" : n + " days"}</dt><dd${left < 0 ? ' class="short"' : ""}>${left}</dd></div>` : ""}</dl>`; }

  /* ── Everything that needs an answer, as one list: questions, time off, papers. state: todo, chat (waiting for an OK
     there), done (today) or later (a paper due in the next 90 days) ── */
  const SOON = 14;
  function items() {
    const out = [], n = today(), doneToday = (o) => o.doneOn && localDay(o.doneOn) === n;
    S.questions.forEach((q) => { const st = q.status === "asked" ? "chat" : q.status === "new" || q.status === "drafted" ? "todo" : doneToday(q) ? "done" : ""; if (st) out.push({ key: "q-" + q.id, k: q.gap && !q.answer ? "gap" : "q", who: q.who, t: q.asked, state: st, o: q }); });
    S.requests.forEach((r) => { const st = r.status === "asked" ? "chat" : r.status === "new" ? "todo" : doneToday(r) ? "done" : ""; if (st) out.push({ key: "r-" + r.id, k: "off", who: r.who, t: r.asked, state: st, o: r }); });
    S.papers.forEach((p) => { const open = !p.checked && p.due <= addDays(n, 90) && !(p.renewedOn && p.renewedOn > addDays(n, -30)), st = open ? (p.due <= addDays(n, SOON) ? "todo" : "later") : p.renewedOn === n ? "done" : ""; if (st) out.push({ key: "p-" + p.id, k: "paper", who: p.name, t: "9999" + p.due, state: st, o: p }); });
    return out.sort((a, b) => String(a.t).localeCompare(String(b.t)));
  }
  const find = (key) => items().find((i) => i.key === key) || null;
  const KIND = { off: ["cal", "Time off"], q: ["chat", "Question"], gap: ["book", "No policy yet"], paper: ["id", "Paperwork"] };
  const kind = (k) => `<span class="kind k-${k}">${ic(KIND[k][0])}${KIND[k][1]}</span>`;
  const title = (i) => i.k === "off" ? `${call(i.who)} wants ${range(i.o.first, i.o.last)} off` : i.k === "paper" ? `${call(i.who)}: ${i.o.what}` : `${call(i.who)} asked a question`;
  const line = (i) => i.k === "off" ? `Can I take ${range(i.o.first, i.o.last)} off?` : i.k === "paper" ? `${i.o.what}, ${i.state === "done" ? "done" : (i.o.due < today() ? "was due " : "due ") + near(i.o.due)}` : i.o.text;
  const stamp = (i) => i.k === "paper" ? (i.o.from ? `From ${plain(i.o.from).replace(/^Your\b/, "your")}` : "") : i.o.via === "list" ? "In your time off list" : `${cap(VIA[i.o.via] || "")}, ${came(i.o.asked)}`;

  /* The words that go out: what is typed here, else the draft */
  const okText = (r) => `Hi ${first(r.who)}, your time off for ${range(r.first, r.last)} is approved.`;
  const noText = (r) => `Hi ${first(r.who)}, I can't approve ${range(r.first, r.last)}. Can we find other dates that work for you and the team?`;
  const area = (k, saved, label, max) => `<textarea class="field" dir="auto" data-k="${esc(k)}" rows="1" maxlength="${max || 1200}" aria-label="${esc(label)}">${esc(typed(k, saved))}</textarea>`;
  const btn = (act, key, words, icon, cls, off) => `<button type="button" class="btn ${cls || ""}" data-act="${act}" data-id="${esc(key)}"${off ? " disabled" : ""}>${icon ? ic(icon) : ""}${esc(words)}</button>`;

  function context(i, card) {
    const o = i.o;
    if (i.k === "off") return `<div class="att"><header><b>${esc(others(o)) || esc(range(o.first, o.last))}</b>${card ? "" : `<button type="button" class="lk" data-act="on-cal" data-id="${esc(i.key)}">${ic("cal")}See the calendar</button>`}</header>${cover(o)}${facts(o)}</div>`;
    if (i.k === "gap") {
      const c = o.choices || [], pick = TXT[i.key + ":pick"] || 0, own = c.length && pick >= c.length;
      return `<div class="att"><h2>The handbook has no answer yet</h2><p class="mut">What you write becomes a policy in the handbook, and ${esc(first(i.who))} gets it as the reply.</p>${c.length ? `<div class="pick" role="group" aria-label="A starting point">${c.map((x, n) => `<button type="button" data-act="pick" data-id="${esc(i.key)}" data-n="${n}" aria-pressed="${n === pick}">${esc(x.label)}</button>`).join("")}<button type="button" data-act="pick" data-id="${esc(i.key)}" data-n="${c.length}" aria-pressed="${!!own}">Write my own</button></div>` : ""}</div>`;
    }
    if (i.k === "paper") {
      const help = o.kind === "i9" ? "You look at the original documents yourself, within three business days of the first day." : o.kind === "visa" ? "Once it is renewed, set the new date it runs until." : "Mark it once it is finished.";
      const late = o.due < today();
      return `<div class="att">${card ? "" : `<h2>${esc(o.what)}</h2>`}<p class="${late ? "flag" : "mut"}">${late ? ic("clock") + "Was due " + esc(near(o.due)) + "." : "Due " + esc(near(o.due)) + (Math.abs(between(today(), o.due)) < 7 ? ", " + short(o.due) : "") + "."}</p><p>${help}</p></div>`;
    }
    if (!o.answer) return `<div class="att"><h2>No draft yet</h2><p class="mut">The HR Partner drafts it from the handbook, or you write it yourself.</p></div>`;
    const s = o.quote && section(o.quote.section);
    if (quoteState(o) === "gone") return `<div class="att"><p class="flag">${ic("book")}<span>The words this answer quotes are no longer in the handbook${s ? `. "${esc(s.title)}" changed` : ""}. Ask for a new draft before you send it.</span></p></div>`;
    return s ? `<button type="button" class="quo" data-act="section" data-id="${esc(s.id)}"><b>${ic("book")}${esc(s.title)}</b><p dir="auto">${esc(o.quote.words)}</p></button>` : "";
  }
  function foot(i) {
    const o = i.o, key = i.key, f = first(i.who);
    if (viewer()) return `<footer class="foot">${i.k === "q" && o.answer ? `<p>${esc(o.answer)}</p>` : ""}<p class="note">Only the owner and editors answer here.</p></footer>`;
    if (i.k === "off") return S.dec === key
      ? `<footer class="foot"><p class="note">You are declining these dates</p>${area(key + ":no", noText(o), "Reply to " + f, 1200)}<div class="acts">${btn("decline", key, "Send and decline", "send", "pri", S.busy)}${btn("dec-back", key, "Back")}</div></footer>`
      : `<footer class="foot">${area(key + ":ok", okText(o), "Reply to " + f, 1200)}<div class="acts">${btn("approve", key, "Approve and tell " + f, "check", "pri", S.busy)}${btn("dec", key, "Decline")}</div></footer>`;
    if (i.k === "paper") return S.renew === key
      ? `<footer class="foot"><label class="fl">Runs until<input class="field" type="date" id="until" min="${addDays(today(), 1)}" /></label><div class="acts">${btn("renew", key, "Save the new date", "check", "pri", S.busy)}${btn("renew-back", key, "Back")}</div></footer>`
      : `<footer class="foot"><div class="acts">${o.kind === "visa" ? btn("renew-open", key, "Mark as renewed", "check", "pri") : btn("checked", key, o.kind === "i9" ? "Mark as checked" : "Mark as finished", "check", "pri", S.busy)}${btn("remind", key, "Draft a reminder")}</div></footer>`;
    if (i.k === "gap") { const c = (o.choices || [])[TXT[key + ":pick"] || 0] || {};
      return `<footer class="foot"><label class="fl">Name of the policy<input class="field" data-k="${esc(key)}:title" maxlength="80" value="${esc(typed(key + ":title", c.title || ""))}" placeholder="For example, Home office equipment" /></label>${`<label class="fl">The policy, in plain words${area(key + ":text", c.text || "", "The policy", 1000)}</label>`}<div class="acts">${btn("policy", key, "Add and tell " + f, "check", "pri", S.busy)}${btn("elsewhere", key, "Answered elsewhere")}</div></footer>`; }
    if (!o.answer && !((key + ":a") in TXT)) return `<footer class="foot"><div class="acts">${btn("draft", key, "Ask for a draft", "send", "pri")}${btn("write", key, "Write it myself")}${btn("elsewhere", key, "Answered elsewhere")}</div></footer>`;
    const gone = quoteState(o) === "gone";
    return `<footer class="foot">${area(key + ":a", o.answer || "", "Reply to " + f, 1200)}<div class="acts">${gone ? btn("redraft", key, "Ask for a new draft", "send", "pri") : btn("answer", key, "Send answer", "send", "pri", S.busy)}${btn("elsewhere", key, "Answered elsewhere")}</div></footer>`;
  }
  /** What was answered, and where that reply is now. The page says sent only once the HR Partner has marked it so. */
  function answered(i) {
    const o = i.o, sent = o.doneHow, f = first(i.who);
    if (i.k === "paper") return `<div class="att"><h2>${esc(o.what)}</h2><p class="mut">${o.checked ? "Marked done today." : `Runs until ${short(o.due)}.`} Nothing was sent to ${esc(f)}.</p></div>`;
    const text = i.k === "off" ? o.reply : sent === "elsewhere" && !o.askedOn ? "" : o.answer;
    const say = i.state === "chat" ? ["clock", "In the chat. It goes out when you press Send there, and shows as sent here after the next update."] : sent === "example" ? ["check", "This is the example, so nothing was sent."] : sent === "elsewhere" ? ["check", "You answered this yourself."] : ["check", `Sent ${sent === "email" ? "by email" : "on " + VIA[sent || o.via]}, ${came(o.doneOn)}`];
    return (i.k === "off" ? `<span class="kind k-off" style="align-self:flex-end">${ic(o.decision === "approve" ? "check" : "x")}${o.decision === "approve" ? "Approved" : "Declined"}</span>` : "") + (text ? `<div class="out1" dir="auto">${esc(text)}</div>` : "") + `<span class="sent">${ic(say[0])}${esc(say[1])}</span>`;
  }
  function answeredFoot(i) {
    const o = i.o; if (viewer()) return "";
    const back = i.k === "paper" || i.state === "chat" || o.doneHow === "elsewhere" || o.doneHow === "example";
    return i.state === "chat" ? `<footer class="foot"><div class="acts">${btn("take-back", i.key, "Take it back", "undo")}${btn("sent", i.key, "Mark as sent", "check", "pri")}</div></footer>` : back ? `<footer class="foot"><div class="acts">${btn("take-back", i.key, "Take it back", "undo")}</div></footer>` : "";
  }

  /* ── After an approval the days still go into the team's HR system. The line goes when someone marks it, or when the
     time off list the HR Partner reads has the days ── */
  const toRecord = () => approved().filter((r) => !r.recordedOn && !listed(r));
  const recs = () => { const l = toRecord(); return l.length && !viewer() ? `<div class="recs">${l.map((r) => `<button type="button" data-act="recorded" data-id="${esc(r.id)}">${av(r.who)}<span>Record ${esc(range(r.first, r.last))} for ${esc(call(r.who))} in your HR system</span><i>${ic("check")}Mark as recorded</i></button>`).join("")}</div>` : ""; };

  /* ── Pages ── */
  function todayPage() {
    const all = items(), by = (s) => all.filter((i) => i.state === s), todo = by("todo");
    const cur = find(S.sel) || todo[0] || by("chat")[0] || null;
    const row = (i, was) => `<button type="button" class="li ${was ? "was" : ""}" data-act="open" data-id="${esc(i.key)}" aria-pressed="${!!cur && i.key === cur.key}">${av(i.who)}<div><b>${esc(call(i.who))}<i>${i.state === "done" ? ic("check", "ok") : i.state === "chat" ? ic("clock") : i.k === "paper" ? esc(cap(short(i.o.due))) : esc(cameShort(i.o.asked))}</i></b><small>${esc(line(i))}</small></div></button>`;
    const group = (s, name) => { const l = by(s); return l.length ? `<div class="grp">${name}</div>${l.map((i) => row(i, 1)).join("")}` : ""; };
    let body;
    if (!cur || (!todo.length && !S.sel)) body = empty();
    else { const p = person(cur.who), open = cur.state === "todo" || cur.state === "later";
      body = `<header class="th">${av(cur.who)}<div><h2><button type="button" data-act="who" data-id="${esc(nk(cur.who))}">${esc(p.name)}</button></h2><p>${esc([p.role || "", p.role ? "" : p.team].filter(Boolean).join(""))}</p></div>${kind(cur.k)}</header>
      <div class="msgs" tabindex="0" role="region" aria-label="What ${esc(first(cur.who))} asked"><span class="stamp">${esc(stamp(cur))}</span>${cur.k === "paper" ? "" : `<div class="in">${av(cur.who)}<p dir="auto">${esc(line(cur))}</p></div>`}${open ? context(cur) : answered(cur)}</div>${open ? foot(cur) : answeredFoot(cur)}`; }
    return `${recs()}<section class="card talk"><div class="list"><h1>${todo.length ? `${todo.length} to answer` : "All answered"}</h1>${todo.map((i) => row(i)).join("")}${group("chat", "In the chat for your OK")}${group("later", "Coming up")}${group("done", "Answered today")}</div><div class="thread">${body}</div></section>`;
  }
  /** Nothing waits. A new desk says what is missing and the one thing that fills it. */
  function empty() {
    if (!S.handbook.length) return `<div class="blank"><h2>Start with your handbook</h2><p>Questions people send HR show here, each with an answer that quotes your handbook. Bring it in first.</p>${canWrite() ? btn("import", "", "Bring in our handbook", "book", "pri") : ""}</div>`;
    return `<div class="blank"><span class="faces lg">${items().filter((i) => i.state === "done").slice(0, 8).map((i) => av(i.who)).join("")}</span><h2>Everyone has an answer</h2><p>New questions and time off requests are read at 8:30 every weekday.</p></div>`;
  }

  /* ── The days ahead in sentences: who is away or back, who starts, last days and work anniversaries. Never a reason,
     and no birthdays: the desk does not keep them ── */
  function daysAhead() {
    const a = workday(), b = addDays(a, weekday(a) === 4 ? 3 : 1), end = addDays(a, 7), col = [[], [], []];
    const of = (n) => call(n) + (/s$/i.test(call(n)) ? "'" : "'s");
    const put = (d, who, text) => { const i = d === a ? 0 : d === b ? 1 : d > a && d <= end ? 2 : -1; if (i >= 0) col[i].push({ d, who, text }); };
    const on = (d) => d === a || d === b ? "" : (d === end ? " next " : " on ") + longDay(d), day = (d) => d === end ? "next " + longDay(d) : d >= a && d < end ? longDay(d) : short(d), work = (d) => weekday(d) > 4 ? addDays(monday(d), 7) : d;
    const all = offs().filter((o, i, l) => l.findIndex((x) => nk(x.name) === nk(o.name) && x.from === o.from && x.to === o.to) === i), now = all.filter((o) => o.from <= a && o.to >= a), gone = outOn(a);
    if (gone.length > 3) col[0].push({ d: a, faces: gone, text: `${list([...gone.slice(0, 2).map((k) => call(person(k).name)), `${gone.length - 2} more`])} are away` });
    else now.forEach((o) => put(a, o.name, `${call(o.name)} is away ${o.to === a ? "today" : "until " + day(o.to)}`));
    all.forEach((o) => {
      const from = work(o.from), back = work(addDays(o.to, 1));
      if (o.from > a && from <= o.to) put(from, o.name, `${call(o.name)} is away${from === o.to ? on(from) || " for the day" : from === b ? " until " + day(o.to) : ` from ${day(from)} to ${day(o.to)}`}`);
      else if (o.from <= a && o.to >= addDays(a, -3) && !outOn(back).includes(nk(o.name))) put(back, o.name, `${call(o.name)} is back${on(back)}`);
    });
    S.people.forEach((p) => p.kind === "start" ? put(work(p.day), p.name, `${call(p.name)} starts${p.team ? " in " + p.team : ""}${on(work(p.day))}`) : put(p.day, p.name, `${of(p.name)} last day${on(p.day) ? " is" + on(p.day).replace(" on", "") : ""}`));
    DIR.forEach((p) => { if (p.started) for (let d = a; d <= end && !(p.leaves && p.leaves < d); d = addDays(d, 1)) { const y = d.slice(0, 4) - p.started.slice(0, 4); if (y > 0 && d.slice(5) === p.started.slice(5)) put(d, p.name, `${call(p.name)} reaches ${some(y, "year", "years")} here${on(d)}`); } });
    col[2].sort((x, y) => x.d.localeCompare(y.d));
    const names = [a === today() ? "Today" : longDay(a), b === addDays(today(), 1) ? "Tomorrow" : longDay(b), "Next 7 days"], when = [mDay(a), mDay(b), "until " + mDay(end)];
    const row = (e) => e.faces ? `<div class="ev"><span class="faces">${e.faces.slice(0, 3).map((k) => av(person(k).name)).join("")}</span><span>${esc(e.text)}</span></div>` : `<button type="button" class="ev" data-act="who" data-id="${esc(nk(e.who))}">${av(e.who)}<span>${esc(e.text)}</span></button>`;
    return `<section class="card ahead" aria-label="The days ahead">${col.map((l, i) => { const show = S.allDays ? l : l.slice(0, 4); return `<div><h2>${names[i]} <small>${when[i]}</small></h2>${show.map(row).join("") || `<p class="mut">${i ? "Nothing planned." : "Everyone is in."}</p>`}${l.length > 4 ? `<button type="button" class="lk" data-act="all-days">${S.allDays ? "Show fewer" : `${l.length - 4} more`}</button>` : ""}</div>`; }).join("")}</section>`;
  }

  function calendarPage() {
    const now = workday(), start = S.start || monday(now), D = []; for (let w = 0; w < 3; w++) for (let i = 0; i < 5; i++) D.push(addDays(start, w * 7 + i));
    const end = D[14], span = (a, b) => { const l = D.map((d, i) => d >= a && d <= b ? i : -1).filter((i) => i >= 0); return l.length ? [l[0], l[l.length - 1]] : null; };
    const waits = items().filter((i) => i.k === "off" && i.state === "todo"), rows = new Map();
    const put = (name, o) => { const s = span(o.from, o.to); if (!s) return; const k = nk(name); if (!rows.has(k)) rows.set(k, { name, bars: [], wait: false }); rows.get(k).bars.push(Object.assign(o, { s })); if (o.key) rows.get(k).wait = true; };
    waits.forEach((i) => put(i.who, { from: i.o.first, to: i.o.last, key: i.key }));
    offs().sort((a, b) => a.from.localeCompare(b.from)).forEach((o) => put(o.name, o));
    const all = [...rows.values()].sort((a, b) => b.wait - a.wait), show = S.allRows ? all : all.slice(0, 12);
    const label = (b) => { const n = b.s[1] - b.s[0] + 1; return b.key ? (n > 2 ? `Wants ${some(workdays(b.from, b.to), "day", "days")}` : n > 1 ? "2 days" : "") : (b.to > end || b.from < start) && n > 2 ? `Away until ${short(b.to)}` : n > 2 ? range(b.from, b.to) : n > 1 ? "2 days" : ""; };
    const bar = (b, name) => { const words = `${person(name).name}, ${b.key ? "asked for" : "away"} ${range(b.from, b.to)}`, at = `style="grid-column:${b.s[0] + 2}/${b.s[1] + 3}" title="${esc(words)}"`, c = `bar ${b.s[1] - b.s[0] < 2 ? "sm" : ""} ${b.s[0] === b.s[1] ? "one" : ""}`;
      return b.key ? `<button type="button" class="${c} wait" data-act="cal-pick" data-id="${esc(b.key)}" aria-label="${esc(words)}" ${at}><em>${label(b)}</em></button>` : `<span class="${c} ${color(name)}" ${at}><em aria-hidden="true">${label(b)}</em><span class="sr">${esc(words)}</span></span>`; };
    const n = D.map((d) => outOn(d).length), high = Math.max(4, ...n), todo = items().filter((i) => i.state === "todo");
    const sel = waits.find((i) => i.key === S.cal) || waits[0];
    const askers = [...new Set(todo.map((i) => nk(i.who)))];
    return `<div class="band"><h1>Who's in,<br>and who's away</h1>${todo.length ? `<button type="button" class="now-away" data-act="go" data-page="today"><span class="faces">${askers.slice(0, 5).map((k) => av(person(k).name)).join("")}</span><span>${todo.length} waiting for your answer</span>${ic("right")}</button>` : ""}</div>
    ${DIR.size ? daysAhead() : ""}
    <section class="card cal"><header class="ch"><h2>${month(D[0])} ${Number(D[0].slice(8))} to ${month(D[0]) === month(end) ? "" : month(end) + " "}${Number(end.slice(8))}</h2><span class="step"><button type="button" data-act="weeks" data-n="-1" aria-label="A week earlier">${ic("left")}</button><button type="button" data-act="weeks" data-n="1" aria-label="A week later">${ic("right")}</button></span>${S.start && S.start !== monday(now) ? '<button type="button" class="lk" data-act="weeks" data-n="0">Back to this week</button>' : ""}<span class="legend"><i class="lw"></i>Waiting for you<i class="ly"></i>Approved</span></header>
    <div class="grid"><div class="cr hd"><span class="cw"></span>${D.map((d, i) => `<span class="dh ${d === now ? "now" : ""}" style="grid-column:${i + 2}"><small>${"MTWTF"[i % 5]}</small><b>${Number(d.slice(8))}</b></span>`).join("")}</div>
    <div class="lines" aria-hidden="true"${all.length ? "" : " hidden"}>${D.map((d, i) => `<i class="${d === now ? "now" : ""} ${i % 5 === 0 ? "mon" : ""}" style="grid-column:${i + 2}"></i>`).join("")}</div>
    ${show.map((r) => `<div class="cr"><button type="button" class="cw" data-act="who" data-id="${esc(nk(r.name))}" aria-label="${esc([person(r.name).name, person(r.name).team].filter(Boolean).join(", "))}" title="${esc(person(r.name).name)}">${av(r.name)}<span><b>${esc(person(r.name).name)}</b><small>${esc(person(r.name).team || "")}</small></span></button>${r.bars.map((b) => bar(b, r.name)).join("")}</div>`).join("") || `<p class="mut" style="padding:18px 2px">${emptyAway()}</p>`}
    ${all.length ? `<div class="cr sum"><span class="cw">People away</span>${n.map((x, i) => `<span class="sd" style="grid-column:${i + 2}"><i style="height:${Math.round(x / high * 30)}px"></i><b>${x}</b></span>`).join("")}</div>` : ""}</div>
    ${all.length > 12 ? `<button type="button" class="lk more" data-act="all-rows">${S.allRows ? "Show fewer" : `Show all ${all.length} people`}</button>` : ""}</section>
    ${toRecord().length ? `<div style="margin-top:16px">${recs()}</div>` : ""}
    ${sel ? `<section class="card pop" id="pop">${monthArt(sel.o)}<div><h2>${esc(title(sel))}</h2><p class="mut">${esc(`Asked ${how(sel.o.via)}${sel.o.via === "list" ? "" : " " + came(sel.o.asked)}. ${others(sel.o)}`)}</p>${cover(sel.o)}${facts(sel.o)}${viewer() ? "" : `<div class="acts">${btn("approve", sel.key, "Approve and tell " + first(sel.who), "check", "pri", S.busy)}${btn("dec", sel.key, "Decline")}<button type="button" class="btn" data-act="open" data-id="${esc(sel.key)}">See the reply</button></div>`}</div></section>` : ""}`;
  }
  const emptyAway = () => S.away.length || demo() ? "Nobody is away in these three weeks." : "Nobody is away in these three weeks, as far as the desk knows. It fills from your time off list or HR export: drop the file in incoming/, or connect the drive it is in.";
  /** The month of a request, with its days filled in. */
  function monthArt(r) {
    const m1 = r.first.slice(0, 8) + "01", pad = weekday(m1), days = new Date(Date.UTC(+r.first.slice(0, 4), +r.first.slice(5, 7), 0)).getUTCDate(), last = m1.slice(0, 8) + String(days).padStart(2, "0"), to = r.last < last ? r.last : last;
    let c = "<i></i>".repeat(pad); for (let i = 1; i <= days; i++) { const d = m1.slice(0, 8) + String(i).padStart(2, "0"); c += `<i class="${d >= r.first && d <= to ? "on" : ""} ${d === r.first ? "a" : ""} ${d === to ? "z" : ""} ${weekday(d) > 4 ? "we" : ""} ${d === today() ? "td" : ""}">${i}</i>`; }
    return `<div class="art" role="img" aria-label="${esc(range(r.first, r.last))} on the calendar"><strong>${month(r.first)}</strong><div class="mon7">${[..."MTWTFSS"].map((x) => `<u>${x}</u>`).join("")}${c}</div></div>`;
  }

  const personPage = (k) => {
    const p = DIR.get(k); if (!p) return `<button type="button" class="back" data-act="go" data-page="people">${ic("left")}Everyone</button><section class="card blank"><h2>This person is not on the desk any more</h2></section>`;
    const o = offs().filter((x) => nk(x.name) === k && x.to >= today()).sort((a, b) => a.from.localeCompare(b.from)), papers = S.papers.filter((x) => nk(x.name) === k && !x.checked), mine = items().filter((i) => nk(i.who) === k && (i.state === "todo" || i.state === "chat"));
    const team = [...DIR.values()].filter((x) => x.manager && nk(x.manager) === k).sort((a, b) => a.name.localeCompare(b.name)), whoLink = (n) => DIR.has(nk(n)) ? `<button type="button" class="nm" data-act="who" data-id="${esc(nk(n))}">${esc(plain(n))}</button>` : esc(plain(n));
    const row = (a, b) => b || b === 0 ? `<div><dt>${a}</dt><dd>${b}</dd></div>` : "";
    return `<button type="button" class="back" data-act="go" data-page="people">${ic("left")}Everyone</button><section class="card prof"><div class="mono ${color(p.name)}" aria-hidden="true">${av(p.name).replace(/<[^>]+>/g, "")}</div><div><h1>${esc(p.name)}</h1><p class="lead">${esc(p.role || "")}</p><dl class="rows">${row("Team", esc(p.team || ""))}${row("Manager", p.manager ? whoLink(p.manager) : "")}${row("Direct reports", team.map((x, i) => `<span class="nw">${whoLink(x.name)}${i < team.length - 1 ? "," : ""}</span>`).join(" "))}${row("Email", p.email ? `<span class="mailto">${esc(p.email)}</span>` : "")}${p.started ? row(p.started > today() ? "Starts" : "Started", mDayY(p.started)) : ""}${p.leaves ? row("Last day", mDayY(p.leaves)) : ""}${row("Away", o.map((x) => x.from <= today() ? "Until " + short(x.to) : range(x.from, x.to)).join("<br>"))}${p.left != null ? row("Vacation days left", p.left) : ""}${papers.map((x) => row(esc(x.what), (x.due < today() ? "Was due " : x.kind === "visa" ? "Until " : "Due ") + short(x.due))).join("")}</dl>${viewer() ? "" : `<div class="acts" style="margin-top:20px">${btn("write-to", k, "Write to " + first(p.name), "pen")}</div>`}</div></section>
    ${mine.map((i) => `<section class="card pad"><h2>${esc(i.k === "q" || i.k === "gap" ? i.o.text : title(i))}</h2>${i.state === "todo" ? context(i, 1) + foot(i) : `<div class="msgs" style="background:none;padding:0">${answered(i)}</div>` + answeredFoot(i)}</section>`).join("")}${p.hire ? steps(p.hire) : ""}`;
  };
  function peoplePage() {
    if (S.who) return personPage(S.who);
    const q = nk(S.q), wait = new Map(items().filter((i) => i.state === "todo").map((i) => [nk(i.who), i])), out = outOn(today());
    const team = (p) => p.team || "No team yet", ts = [...TEAMS, ...([...DIR.values()].some((p) => !p.team) ? ["No team yet"] : [])], pick = ts.includes(S.team) ? S.team : "All";
    const l = [...DIR.values()].filter((p) => (pick === "All" || team(p) === pick) && nk(p.name).includes(q)).sort((a, b) => a.name.localeCompare(b.name)), few = pick === "All" && !q ? 8 : 1e4;
    if (!DIR.size) return `<div class="ph"><h1>People</h1></div><section class="card blank"><h2>Nobody here yet</h2><p>People come from your HR export: a file with names, roles, teams and managers. Drop it in incoming/, or connect the drive it is in, then press Update now.</p></section>`;
    return `<div class="ph"><h1>People</h1><p>${some(DIR.size, "person", "people")}</p></div><div class="tools"><label class="find">${ic("search")}<input id="find" type="search" placeholder="Find a person" aria-label="Find a person" value="${esc(S.q)}"></label>${ts.length > 1 ? `<div class="seg" role="group" aria-label="Team">${["All", ...ts].map((t) => `<button type="button" data-act="team" data-id="${esc(t)}" aria-pressed="${pick === t}">${esc(t)}</button>`).join("")}</div>` : ""}</div>
    <div class="teams">${ts.map((t) => { const m = l.filter((p) => team(p) === t); return m.length ? `<section class="card tm"><h2>${esc(t)}</h2>${m.slice(0, few).map((p) => { const k = nk(p.name), w = wait.get(k); return `<button type="button" class="pr" data-act="who" data-id="${esc(k)}">${av(p.name)}<span><b>${esc(p.name)}</b><small>${esc(p.role || "")}</small></span>${w ? `<em>${KIND[w.k][1]}</em>` : out.includes(k) ? '<em class="aw">Away</em>' : p.started > today() ? `<em class="aw">Starts ${short(p.started)}</em>` : ""}</button>`; }).join("")}${m.length > few ? `<button type="button" class="lk" data-act="team" data-id="${esc(t)}">All ${m.length} in ${esc(t)}</button>` : ""}</section>` : ""; }).join("") || '<p class="mut">No one by that name.</p>'}</div>`;
  }

  /* ── Onboarding: each step belongs to the part of the first 90 days its due day falls in ── */
  const PH = ["Before day one", "Week 1", "First 30 days", "Up to 90 days"];
  const phase = (p, s) => { if (!s.due) return 0; const n = between(p.day, s.due); return p.kind === "leave" ? (n > 0 ? 1 : 0) : n < 0 ? 0 : n < 7 ? 1 : n <= 30 ? 2 : 3; };
  const next = (p) => p.items.filter((s) => !s.done).sort((a, b) => String(a.due || "9").localeCompare(String(b.due || "9")))[0];
  const owes = (s) => s ? `${s.text}${s.due ? (s.due < today() ? ", was due " : ", ") + near(s.due) : ""}` : "Every step is done";
  const dayWords = (p) => { const n = between(p.day, today()); return p.kind === "leave" ? `Last day ${n > 0 ? "was " : ""}${near(p.day)}` : n < 0 ? `Starts ${near(p.day)}${n > -7 ? ", " + short(p.day) : ""}` : n === 0 ? "Starts today" : `Day ${n + 1}`; };
  const starters = () => S.people.filter((p) => p.kind === "start" && between(p.day, today()) <= 95).sort((a, b) => b.day.localeCompare(a.day)), leavers = () => S.people.filter((p) => p.kind === "leave" && between(p.day, today()) <= 14);
  function steps(p) {
    const done = p.items.filter((s) => s.done).length, names = p.kind === "leave" ? ["Before the last day", "After"] : PH;
    return `<section class="card steps" id="steps"><header class="who">${av(p.name)}<div><h2>${esc(plain(p.name))}</h2><p>${esc([p.role, dayWords(p)].filter(Boolean).join(". "))}</p>${p.items.length ? `<div class="meter"><span>${p.items.map((s) => `<i class="${s.done ? "on" : ""}"></i>`).join("")}</span><b>${done} of ${p.items.length} done</b></div>` : ""}</div></header>
    ${p.items.length ? `<div class="cols">${names.map((n, i) => { const l = p.items.filter((s) => phase(p, s) === i); const late = l.filter((s) => !s.done && s.due && s.due < today()).length; return l.length ? `<div class="p${i}"><h3>${n}<small>${l.filter((s) => s.done).length} of ${l.length}${late ? `, <b>${late} late</b>` : ""}</small></h3>${l.map((s) => { const late = !s.done && s.due && s.due < today(), small = s.done ? [s.by ? cap(plain(s.by)) : "", s.on ? short(s.on) : ""] : [s.owner ? cap(plain(s.owner)) : "", s.due ? (late ? "was due " : "by ") + short(s.due) : ""];
      const inner = `<i>${ic("check")}</i><span>${esc(s.text)}<small class="${late ? "late" : ""}">${esc(small.filter(Boolean).join(", "))}</small></span>`; return viewer() ? `<div class="st${s.done ? " done" : ""}"><span class="sr">${s.done ? "Done:" : "Not done:"}</span>${inner}</div>` : `<button type="button" class="st" role="checkbox" aria-checked="${!!s.done}" data-act="tick" data-id="${esc(s.id)}" data-person="${esc(p.id)}">${inner}</button>`; }).join("")}</div>` : ""; }).join("")}</div>` : '<p class="mut">No checklist yet. Tell the HR Partner your steps and it adds them here.</p>'}</section>`;
  }
  /** How far along the four parts, in percent of the track. */
  const along = (p) => { const n = between(p.day, today()); return n < 0 ? Math.max(4, 25 + n * 25 / 28) : n < 7 ? 26 + n * 24 / 7 : n <= 30 ? 50 + (n - 7) * 25 / 23 : Math.min(97, 75 + (n - 30) * 22 / 60); };
  function onboardingPage() {
    const s = starters(), l = leavers(), cur = S.people.find((p) => p.id === S.hire && (s.includes(p) || l.includes(p))) || s.filter((p) => p.day >= today()).pop() || s[0] || l[0];
    const words = [s.length ? `${some(s.length, "person is", "people are")} joining` : "", l.length ? `${some(l.length, "is", "are")} leaving` : ""].filter(Boolean).join(", ");
    return `<div class="ph"><h1>Onboarding</h1><p>${words}</p></div>${!cur ? `<section class="card blank"><h2>Nobody is starting or leaving</h2><p>New hires and last days come from your HR export every Monday, each with your own checklist, up to their first 90 days.</p></section>` : ""}
    ${s.length ? `<section class="tracks card"><div class="tr hd">${PH.map((p) => `<span>${p}</span>`).join("")}</div>${s.map((p) => { const x = along(p); return `<button type="button" class="tr ${x > 55 ? "flip" : ""}" data-act="hire" data-id="${esc(p.id)}" aria-pressed="${p === cur}"><span class="rail"><i></i><i></i><i></i><i></i></span><span class="mk" style="left:${x.toFixed(1)}%;--room:${(x > 55 ? x : 100 - x).toFixed(1)}%">${av(p.name)}<span><b>${esc(plain(p.name))}</b><small>${esc(owes(next(p)))}</small></span></span></button>`; }).join("")}</section>` : ""}${cur && cur.kind === "start" ? steps(cur) : ""}
    ${l.map((p) => p === cur ? steps(p) : `<button type="button" class="card leave" data-act="hire" data-id="${esc(p.id)}">${av(p.name)}<span><b>${esc(plain(p.name))} is leaving</b><small>${esc(dayWords(p))}. ${esc(owes(next(p)))}</small></span>${ic("right")}</button>`).join("")}`;
  }

  /** The changelog: what was added or changed in the handbook, by whom, with the words that went out and came in. */
  function changesPage() {
    const kinds = { added: "added", changed: "changed", imported: "brought in" };
    return `<header><h2>What changed</h2></header>${S.changes.length ? `<ol class="log">${S.changes.map((c) => { const s = section(c.section);
      return `<li><time datetime="${esc(c.on)}">${esc(cap(near(c.on)))}</time><div><p><b>${esc(plain(c.by))}</b> ${kinds[c.kind]} ${s ? `<button type="button" class="nm" data-act="section" data-id="${esc(s.id)}">${esc(c.page)}</button>` : esc(c.page)}${c.renamed ? `, called ${esc(c.renamed)} before` : ""}</p>${c.note ? `<p class="mut">${esc(c.note)}</p>` : ""}${c.was ? `<p class="was"><i>Before</i>${esc(c.was)}</p>` : ""}${c.now ? `<p class="now"><i>Now</i>${esc(c.now)}</p>` : ""}${c.from ? `<p class="src">${esc(plain(c.from).replace(/^Your\b/, "From your"))}</p>` : ""}</div></li>`; }).join("")}</ol>` : '<p class="mut">Nothing yet. Each edit, new page and import shows here with who made it and the words that changed.</p>'}`;
  }
  const LOG = "_changes";
  function handbookPage() {
    const log = S.sec === LOG, s = section(S.sec) || S.handbook[0], w = canWrite() || (!cab && !viewer());
    const head = `<div class="ph"><h1>Handbook</h1><p>Every answer quotes a page from here</p>${w && S.handbook.length ? btn("add-section", "", "Add a page", "plus") : ""}</div>`;
    if (!s) return `${head}<section class="card blank"><h2>No handbook yet</h2><p>The HR Partner brings it in from the file you name, one page per heading. Your file is never changed.</p>${canWrite() ? btn("import", "", "Bring in our handbook", "book", "pri") : ""}</section>`;
    const quoting = (id) => S.questions.filter((q) => q.quote && q.quote.section === id && q.status !== "elsewhere").sort((a, b) => b.asked.localeCompare(a.asked)), live = quoting(s.id).slice(0, 6), gone = live.filter((q) => (q.status === "drafted" || q.status === "asked") && quoteState(q) === "gone"), chat = gone.filter((q) => q.status === "asked");
    const st = { "new": "Waiting for you", drafted: "Waiting for you", asked: "In the chat for your OK", answered: "Answered" };
    const page = log ? changesPage() : S.edit ? `<form id="sec-form"><label class="fl">Name of the page<input class="field" data-k="s-${esc(s.id)}:title" maxlength="80" value="${esc(typed(`s-${s.id}:title`, s.title))}" required /></label><label class="fl">The policy, in plain words${area(`s-${s.id}:text`, s.text, "The policy", 6000)}</label><div class="two"><label class="fl">Who it is for<input class="field" data-k="s-${esc(s.id)}:for" maxlength="30" list="audiences" value="${esc(typed(`s-${s.id}:for`, s.for || "Everyone"))}" /></label><label class="fl">Why it changed, for the changelog<input class="field" data-k="s-${esc(s.id)}:note" maxlength="160" value="${esc(typed(`s-${s.id}:note`, ""))}" placeholder="Optional" /></label></div><datalist id="audiences"><option value="Everyone"><option value="Managers"><option value="New hires"></datalist><div class="acts"><button type="submit" class="btn pri"${S.busy ? " disabled" : ""}>${ic("check")}Save</button>${btn("sec-cancel", s.id, "Cancel")}</div><p class="src">Saved in this cabinet. The file it came from is not changed.</p></form>`
      : `<header><div><h2>${esc(s.title)}</h2><span class="aud">${ic("users")}For ${esc((s.for || "everyone").replace(/^[A-Z](?=[a-z])/, (x) => x.toLowerCase()))}</span></div>${w ? btn("sec-edit", s.id, "Edit", "pen") : ""}</header>${s.text.split(/\n+/).filter(Boolean).map((x) => `<p>${marked(x, live.filter((q) => quoteState(q) === "ok").map((q) => q.quote.words))}</p>`).join("") || '<p class="mut">Nothing written yet.</p>'}<p class="src">${esc([s.hand ? `Edited here by ${plain(s.hand.by)}, ${short(s.hand.on)}` : "", s.from ? plain(s.from).replace(/^Your\b/, "From your") : ""].filter(Boolean).join(". "))}</p>
        ${gone.length ? `<p class="flag" style="margin-top:18px">${ic("book")}<span>${esc(list(gone.map((q) => first(q.who))))}: the words ${gone.length === 1 ? "this answer quotes" : "these answers quote"} are no longer on this page.${chat.length ? ` ${esc(list(chat.map((q) => first(q.who))))}: in the chat already. Take ${chat.length === 1 ? "it" : "them"} back in Today to get a new draft.` : ""}</span></p>${w && chat.length < gone.length ? `<div class="acts" style="margin-top:12px">${btn("redraft-section", s.id, "Ask for new drafts", "send")}</div>` : ""}` : ""}
        ${live.length ? `<div class="asked">${live.map((q) => `<button type="button" data-act="${q.status === "answered" && localDay(q.doneOn) !== today() ? "who" : "open"}" data-id="${esc(q.status === "answered" && localDay(q.doneOn) !== today() ? nk(q.who) : "q-" + q.id)}">${av(q.who)}<span><b>${esc(q.text)}</b><small>${esc(plain(q.who))}. ${st[q.status]}</small></span>${ic("right")}</button>`).join("")}</div>` : ""}`;
    return `${head}<div class="hb"><nav aria-label="Handbook pages">${S.handbook.map((x) => `<button type="button" data-act="section" data-id="${esc(x.id)}" aria-pressed="${!log && x === s}"><span>${esc(x.title)}${x.for ? `<small>${esc(x.for)}</small>` : ""}</span><span class="faces">${quoting(x.id).filter((q) => q.status !== "answered").slice(0, 3).map((q) => av(q.who)).join("")}</span></button>`).join("")}<button type="button" class="logb" data-act="section" data-id="${LOG}" aria-pressed="${log}"><span>What changed${S.changes[0] ? `<small>Last ${esc(near(S.changes[0].on))}</small>` : ""}</span>${ic("clock")}</button></nav><article class="card sheet">${page}</article></div>`;
  }

  /* ── Drawing: written only when it changed, with the focus, the typing place and the scroll kept ── */
  /** The first update stopped to ask the team something: every page says so, until there is a desk. */
  const askedFirst = () => S.asked && !DIR.size && !S.handbook.length && !S.questions.length ? `<section class="card blank" style="margin-top:14px">${av("HR").replace("av t0", "av t1")}<h2>The HR Partner needs your answer first</h2><p>It asked you a few short questions in the chat, like where people send HR questions and which file is your handbook. Answer there, and this page fills with your own team.</p></section>` : "";
  const PAGE_NAME = { calendar: "Calendar", today: "Today", people: "People", onboarding: "Onboarding", handbook: "Handbook" };
  const PAGES = { calendar: calendarPage, today: todayPage, people: peoplePage, onboarding: onboardingPage, handbook: handbookPage };
  const grow = () => document.querySelectorAll("#page textarea").forEach((t) => { t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; });
  let readFailed = false, hadDesk = false, last = "", lastPlace = "";
  function render() {
    directory();
    const waiting = items().filter((i) => i.state === "todo").length;
    TABS[1][1] = tab("chat", "Today", waiting); B.paint();
    $("read-problem").hidden = !readFailed; $("page").hidden = readFailed && !hadDesk;
    if (readFailed) { $("read-problem-text").textContent = "Cabinet could not read your HR desk." + (hadDesk ? " This is the last one loaded in this tab. Nothing is lost." : " Your file is left as it is."); if (!hadDesk) { $("strip").hidden = true; return; } }
    document.body.dataset.p = askedFirst() ? "" : S.page; document.title = `${PAGE_NAME[S.page]}, HR`;
    if (S.loaded) {
      const fail = demo() && B.canRun() ? B.failure() : null;
      const h = (fail ? `<div class="runline bad"><b>${esc(fail.head)}</b> ${esc(fail.why)} The example stays until an update works. ${B.failButtons(false)}</div>` : "") + (S.missed && S.missed.length && !S.exampleData ? `<div class="runline miss"><b>Not read in the last update.</b> ${S.missed.map(esc).join(" ")}</div>` : "") + (askedFirst() || PAGES[S.page]());
      if (h !== last) {
        const a = document.activeElement, inside = a && $("page").contains(a), sel = inside && (a.id ? "#" + a.id : [...a.attributes].filter((x) => /^data-(act|id|k|n|person|page)$/.test(x.name)).map((x) => `[${x.name}="${CSS.escape(x.value)}"]`).join(""));
        let caret = null; try { caret = inside && "selectionStart" in a ? [a.selectionStart, a.selectionEnd] : null; } catch (e) { }
        const place = where(), scroll = place === lastPlace ? [...document.querySelectorAll(".msgs,.list,.seg,.hb nav")].map((x) => [x.scrollTop, x.scrollLeft]) : null, lst = document.querySelector(".list"), listAt = lst && [lst.scrollTop, lst.scrollLeft];
        $("page").className = "pg-" + S.page; $("page").innerHTML = h; last = h; lastPlace = place; grow();
        if (scroll) document.querySelectorAll(".msgs,.list,.seg,.hb nav").forEach((x, i) => { if (scroll[i]) { x.scrollTop = scroll[i][0]; x.scrollLeft = scroll[i][1]; } });
        else if (listAt && document.querySelector(".list")) { const x = document.querySelector(".list"); x.scrollTop = listAt[0]; x.scrollLeft = listAt[1]; }
        if (!scroll) { const nav = document.querySelector(".hb nav"), on = nav && nav.querySelector('[aria-pressed="true"]'); if (on) nav.scrollLeft = on.offsetLeft - nav.offsetLeft - 16; }
        if (sel) { const f = $("page").querySelector(sel); if (f) { f.focus({ preventScroll: true }); if (caret && caret[0] != null) try { f.setSelectionRange(caret[0], caret[1]); } catch (e) { } }
          // What had the focus is gone (answered, or another page): the focus goes to the heading of what shows now.
          else { const t = $("page").querySelector(".th h2, .back + .card h1, .sheet h2, h1"); if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); } } }
      }
    }
    // Notices push the page down, so the blue band grows by their height and the white words stay on it.
    const told = [...$("page").querySelectorAll(":scope > .runline")].reduce((n, x) => n + x.offsetHeight + 16, 0);
    document.body.style.setProperty("--extra", Math.max(0, $("page").offsetTop - document.querySelector(".top").offsetHeight) + told + "px");
    // The chat fills the window under whatever stands above it, so the reply and its buttons stay in view.
    const talk = document.querySelector(".talk"); if (talk) document.body.style.setProperty("--talk", talk.offsetTop + "px");
  }

  /* ── The strip, example or own, and Update now (family-b.js) ── */
  const tab = (icon, name, n) => `${ic(icon)}<span>${name}</span>${n ? `<sup>${n}<span class="sr"> waiting</span></sup>` : ""}`;
  const TABS = [["calendar", tab("cal", "Calendar")], ["today", tab("chat", "Today")], ["people", tab("users", "People")], ["onboarding", tab("flag", "Onboarding")], ["handbook", tab("book", "Handbook")]];
  const B = window.FamilyB({
    S, cab: () => cab, app: () => APP, role: () => ROLE, page: () => S.page, render: () => render(), say, tabs: TABS, preferNames: true,
    ownKey: "hr-team-own@1", job: "read-new-questions", needs: [],
    connect: [{ key: "chat", ids: ["slack", "microsoft-teams"] }, { key: "mail", ids: ["gmail", "outlook"] }, { key: "files", ids: ["google-drive", "sharepoint"] }],
    names: { slack: "Slack", "microsoft-teams": "Microsoft Teams", gmail: "Gmail", outlook: "Outlook", "google-drive": "Google Drive", sharepoint: "SharePoint" },
    exampleName: () => plain(S.company), exampleWords: "a made-up company.",
    isExample: (l) => /\[DEMO\]/.test(l.company || ""), hasData: (l) => !!(l && typeof l === "object"), updatedOf: (l) => l.updated,
    sample: useSample, show: (l) => apply(l || {}), load: () => loadDesk(), loaded: () => render(),
    readingWhenEmpty: () => !S.questions.length && !S.requests.length && !S.roster.length,
    reading: { title: "Reading your HR questions", lead: "New questions and time off requests from what you connected, each answer drafted from your handbook. About a minute. You don't need to do anything." },
  });

  /* ── Loading. A read that fails, or a file that is not a desk (half written, damaged), never turns the team's page
     into the example or an empty desk: the last one loaded stays, with Try again. A file past Cabinet's 2 MiB text
     limit is read through the app's own file route ── */
  let version = 0;
  function readDesk() {
    if (!cab) return Promise.resolve(null);
    let tries = 0; const rows = (r) => Array.isArray(r) && r.every((x) => x && typeof x === "object" && !Array.isArray(x));
    const once = () => cab.files.read(APP + "/data/latest.json").then(JSON.parse, (e) => {
      if (e && (e.code === "not-found" || e.code === "no-file") && !hadDesk) return undefined;
      if (!e || e.code !== "too-big") throw e;
      return fetch("data/latest.json", { credentials: "same-origin", cache: "no-store" }).then((r) => { if (!r.ok) throw new Error("no desk"); return r.json(); });
    }).then((v) => { if (v === undefined) return null; if (!v || typeof v !== "object" || !(Array.isArray(v.questions) || Array.isArray(v.handbook)) || LISTS.some((k) => v[k] !== undefined && !rows(v[k]))) throw new Error("not a desk"); return v; });
    const again = (e) => { if (++tries < 3) return new Promise((r) => setTimeout(r, 1500)).then(() => once().catch(again)); throw e; };
    return once().catch(again);
  }
  function loadDesk() {
    const v = ++version;
    return Promise.all([readDesk(), B.readJson("data/last-try.json"), B.readJson("data/reading.json")]).then(([l, lastTry, reading]) => {
      if (v !== version) return;
      readFailed = false; S.lastTry = lastTry && typeof lastTry === "object" ? lastTry : null;
      S.asked = !!(cab && !l && reading && reading.done);
      S.missed = cab && l && reading && reading.done && Array.isArray(reading.lines) ? reading.lines.filter((x) => /^Not read: /.test(x)).map((x) => x.slice(10)) : [];
      if (!cab) useSample();
      else if (!l) { if (S.ownView) { S.sample = false; S.exampleData = false; S.updated = null; apply({}); } else useSample(); }
      else {
        S.sample = false; S.exampleData = /\[DEMO\]/.test(l.company || ""); SHOWN = null;
        if (!S.exampleData) B.goOwn();
        // An update that found nothing new saves no desk, but it did run: its time counts too.
        const ran = reading && reading.done && reading.startedAt ? new Date(reading.startedAt).toISOString() : "";
        S.updated = S.exampleData ? null : (ran > (l.updated || "") ? ran : l.updated) || null;
        apply(S.ownView && S.exampleData ? {} : l); hadDesk = true;
      }
      S.loaded = true; render();
    }, () => { if (v !== version) return; readFailed = true; S.loaded = true; S.sample = false; render(); });
  }

  /* ── Places: each one is a step in the browser's history, and is kept for this tab because Cabinet reloads the page
     without its address ── */
  const PLACE = "hr.place";
  const where = () => { const x = { calendar: "", today: S.sel, people: S.who, onboarding: S.hire, handbook: S.sec }[S.page]; return S.page + (x ? "/" + encodeURIComponent(x) : ""); };
  function fromHash(h) { const [p, x] = String(h || "").replace(/^#/, "").split("/"); S.page = PAGES[p] ? p : "calendar"; let v = ""; try { v = decodeURIComponent(x || ""); } catch (e) { } S.sel = p === "today" ? v : ""; S.who = p === "people" ? v : ""; S.hire = p === "onboarding" ? v : ""; S.sec = p === "handbook" ? v : ""; S.edit = false; S.dec = ""; S.renew = ""; }
  function visit(change, stay) {
    hush();
    try { history.replaceState({ y: scrollY }, ""); } catch (e) { }
    Object.assign(S, { edit: false, dec: "", renew: "" }, change); const r = where();
    try { history.pushState({ y: 0 }, "", location.pathname + location.search + "#" + r); sessionStorage.setItem(PLACE, r); } catch (e) { }
    render(); if (!stay) scrollTo(0, 0);
  }
  window.addEventListener("popstate", (e) => { fromHash(location.hash); try { sessionStorage.setItem(PLACE, where()); } catch (x) { } render(); scrollTo(0, (e.state && e.state.y) || 0); });
  let begin = location.hash; if (!begin) try { begin = sessionStorage.getItem(PLACE) || ""; } catch (e) { }
  fromHash(begin);

  /* ── What each press does ── */
  /** The one waiting after this one, so answering goes straight on. */
  const after = (key) => { const l = items().filter((i) => i.state === "todo" || i.key === key), n = l.findIndex((i) => i.key === key), t = l.slice(n + 1).concat(l.slice(0, Math.max(0, n)))[0]; return t ? t.key : ""; };
  // The approval card shows the whole message and where it goes, so it is the one OK: a question before it only adds a step.
  const sendAsk = (what, o, words, id) => `${what}, but only after I OK it. The message, word for word:\n\n${words}\n\nPut these exact words in a card for me now, with no question first: my press on Send is the OK.${o.via === "list" ? "" : ` It goes back where it came from, ${o.via === "email" ? "to the address the email was sent from" : "in the same thread or chat"}.`} If it can't go through a card, show me the words as plain text, never as a quote, wait for my OK, ${o.via === "email" ? "send" : "post or send"} it once, then run node hr/hr.mjs answered ${id}${o.via === "list" ? " --how <slack, teams or email>" : ""}.`;
  const IN_CHAT = "In the chat for your OK. Nothing is sent until you give it.";
  /** Saves that it goes to the chat, then asks there (never on the example), so a card never waits for something the desk
      does not know about. When the chat does not open, it is put back as it was, words and all. */
  function deliver(i, question, route, body, exampleWords) {
    const next = after(i.key);
    return post(route, body).then((ok) => {
      if (!ok) { render(); return; }
      S.dec = ""; if (S.page === "today") S.sel = next; render();
      return (demo() ? Promise.resolve("sent") : ask(question)).then((went) => {
        if (!went) return post(route, { id: i.o.id, action: "reopen" }).then(() => { if (S.page === "today") S.sel = i.key; render(); });
        [":a", ":ok", ":no"].forEach((x) => keep(i.key + x, null)); render();
        if (went === "sent") say(demo() ? exampleWords : IN_CHAT, () => takeBack(i.key));
      });
    });
  }
  function takeBack(key) {
    const i = find(key); if (!i) return;
    const was = i.state === "chat", undo = i.k === "paper" ? ["renew", { id: i.o.id, undo: true }] : [i.k === "off" ? "request" : "question", { id: i.o.id, action: "reopen" }];
    post(undo[0], undo[1]).then((ok) => { if (!ok) return; if (S.page === "today") S.sel = key; render(); say(was ? "Taken back. Decline the card in the chat if it is still there." : "Taken back."); });
  }
  /** Lets the HR Partner write these answers again: the words a person put there quote what the handbook no longer says. */
  const fresh = (l) => l.reduce((p, q) => p.then((ok) => ok && (demo() || !(q.hand && q.hand.answer) ? true : post("question", { id: q.id, action: "redraft" }))), Promise.resolve(true)).then((ok) => { if (ok) l.forEach((q) => keep("q-" + q.id + ":a", null)); render(); return ok; });
  const answer = (i) => {
    const o = i.o, text = typed(i.key + ":a", o.answer || "").trim(); if (!text) return missing(i.key + ":a", "An answer needs words.");
    if (!cab) return post("answer", {});
    const saved = text === o.answer ? Promise.resolve(true) : post("answer", { id: o.id, text });
    return saved.then((ok) => ok && deliver(i, sendAsk(`Send this answer to ${plain(o.who)} ${o.via === "email" ? "by email" : "on " + VIA[o.via]}`, o, text, o.id).replace("The message,", `Question id ${o.id}. Their question: "${o.text}" The message,`), "question", { id: o.id, action: "asked" }, `${first(o.who)} would get this answer. In the example nothing is sent.`));
  };
  const decide = (i, action) => {
    const o = i.o, yes = action === "approve", reply = typed(i.key + (yes ? ":ok" : ":no"), yes ? okText(o) : noText(o)).trim(); if (!reply) return missing(i.key + (yes ? ":ok" : ":no"), "A reply needs words.");
    return deliver(i, sendAsk(`Tell ${plain(o.who)} ${o.via === "list" ? `${person(o.who).email ? `by email (${person(o.who).email}) ` : ""}or in the chat you have connected` : how(o.via)} that I ${yes ? "approved" : "can't approve"} their time off, ${range(o.first, o.last)} (request id ${o.id})`, o, reply, o.id), "request", { id: o.id, action, reply }, yes ? `${first(o.who)} is off ${range(o.first, o.last)}. In the example nothing is sent.` : `Declined. In the example nothing is sent.`);
  };
  const names = (l) => l.map((q) => `${plain(q.who)} (${q.id})`).join(", ");
  const DO = {
    undo() { const f = undoFn; hush(); if (f) f(); },
    hush,
    "retry-data": () => loadDesk(),
    go: (b) => visit({ page: b.dataset.page, sel: "", who: "", sec: "", hire: "" }),
    open: (b, id) => visit({ page: "today", sel: id }, S.page === "today"),
    who: (b, id) => visit({ page: "people", who: id }),
    hire: (b, id) => { visit({ page: "onboarding", hire: id }, true); },
    section: (b, id) => visit({ page: "handbook", sec: id }),
    team: (b, id) => { S.team = id; S.q = ""; render(); },
    weeks: (b) => { const n = Number(b.dataset.n); S.start = n ? addDays(S.start || monday(workday()), n * 7) : ""; render(); },
    "all-days": () => { S.allDays = !S.allDays; render(); },
    "all-rows": () => { S.allRows = !S.allRows; render(); },
    "cal-pick": (b, id) => { S.cal = id; render(); const p = $("pop"); if (p) p.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); },
    "on-cal": (b, id) => { const i = find(id), m = monday(i.o.first), n = monday(workday()); visit({ page: "calendar", cal: id, start: m >= n && m < addDays(n, 21) ? "" : m }); },
    answer: (b, id, i) => answer(i), approve: (b, id, i) => decide(i, "approve"), decline: (b, id, i) => decide(i, "decline"),
    dec: (b, id) => { if (S.page !== "people") visit({ page: "today", sel: id }, S.page === "today"); S.dec = id; render(); const t = document.querySelector(".foot textarea"); if (t) t.focus({ preventScroll: true }); },
    "dec-back": () => { S.dec = ""; render(); },
    pick: (b, id) => { keep(id + ":title", null); keep(id + ":text", null); keep(id + ":pick", Number(b.dataset.n)); render(); },
    policy: (b, id, i) => {
      const c = (i.o.choices || [])[TXT[id + ":pick"] || 0] || {}, title = typed(id + ":title", c.title || "").trim(), text = typed(id + ":text", c.text || "").trim();
      if (!title) return missing(id + ":title", "Give the policy a name first."); if (!text) return missing(id + ":text", "Write the policy first.");
      return post("policy", { id: i.o.id, title, text }).then((ok) => { if (!ok) return; [":title", ":text", ":pick"].forEach((x) => keep(id + x, null)); return answer(find(id)); });
    },
    write: (b, id) => { keep(id + ":a", ""); render(); const t = document.querySelector(".foot textarea"); if (t) t.focus(); },
    draft: (b, id, i) => ask(`Draft an answer from the handbook to ${plain(i.who)}'s question (id ${i.o.id}): "${i.o.text}". Quote the handbook word for word and save it as a draft.`, "Asked. The draft shows here once it is saved."),
    redraft: (b, id, i) => fresh([i.o]).then((ok) => ok && ask(`Draft the answer to ${plain(i.who)}'s question (id ${i.o.id}) again from the handbook as it is now: "${i.o.text}". Its quote is no longer in the handbook. Save it as a draft.`, "Asked. The new draft shows here once it is saved.")),
    "redraft-section": (b, id) => { const l = S.questions.filter((q) => q.status === "drafted" && q.quote && q.quote.section === id && quoteState(q) === "gone"); fresh(l).then((ok) => ok && ask(`The handbook page "${section(id).title}" changed. Draft these answers again from it as it is now: ${names(l)}. Save them as drafts.`, "Asked. The new drafts show in Today once they are saved.")); },
    elsewhere: (b, id, i) => { const next = after(id); post("question", { id: i.o.id, action: "elsewhere" }).then((ok) => { if (!ok) return; keep(id + ":a", null); if (S.page === "today") S.sel = next; render(); say(`${first(i.who)}'s question is marked answered.`, () => takeBack(id)); }); },
    sent: (b, id, i) => post(i.k === "off" ? "request" : "question", { id: i.o.id, action: "sent" }).then((ok) => { if (ok) { render(); say("Marked as sent. If its card still waits in the chat, choose Not now there."); } }),
    "take-back": (b, id) => takeBack(id),
    recorded: (b, id) => post("request", { id, action: "recorded" }).then((ok) => { if (ok) { render(); say("Marked as recorded.", () => post("request", { id, action: "unrecorded" }).then(render)); } }),
    checked: (b, id, i) => { const next = after(id); post("renew", { id: i.o.id }).then((ok) => { if (!ok) return; if (S.page === "today") S.sel = next; render(); say(`${first(i.who)}: ${i.o.what} marked done.`, () => takeBack(id)); }); },
    "renew-open": (b, id) => { S.renew = id; render(); const d = $("until"); if (d) d.focus(); },
    "renew-back": () => { S.renew = ""; render(); },
    renew: (b, id, i) => { const until = $("until").value, next = after(id); if (!until) return missing("#until", "Choose the new date first."); post("renew", { id: i.o.id, until }).then((ok) => { if (!ok) return; S.renew = ""; if (S.page === "today") S.sel = next; render(); say(`${first(i.who)}: ${i.o.what} runs until ${short(until)}.`, () => takeBack(id)); }); },
    remind: (b, id, i) => ask(`Draft a short, kind reminder to ${plain(i.who)} that their ${i.o.what} is due ${mDayY(i.o.due)} (paper id ${i.o.id}). Say what HR needs from them and by when. Show it to me here first. Nothing is sent without my OK.`, "Asked. The draft comes in the chat for your OK."),
    tick: (b, id) => post("tick", { person: b.dataset.person, item: id, done: b.getAttribute("aria-checked") !== "true" }).then((ok) => { if (ok) render(); }),
    "write-to": (b, k) => { const p = person(k); ask(`I want to write to ${p.name}${p.email ? ` (${p.email})` : ""}. Ask me what it is about, then draft a short, kind message and show it to me here. Nothing is sent without my OK.`, "Asked. Say what it is about in the chat."); },
    import: () => ask("Bring in our handbook, one section per heading. Ask me which file if notes.md does not say.", "Asked. The pages show here once they are in."),
    "sec-edit": () => { S.edit = true; render(); const t = document.querySelector("#sec-form textarea"); if (t) t.focus({ preventScroll: true }); },
    "sec-cancel": (b, id) => { keep(`s-${id}:title`, null); keep(`s-${id}:text`, null); keep(`s-${id}:for`, null); keep(`s-${id}:note`, null); S.edit = false; render(); },
    "add-section": () => { const id = "section-" + Date.now().toString(36); post("section", { id, add: true, title: "New page", text: "" }).then((ok) => { if (!ok) return; visit({ page: "handbook", sec: id }); S.edit = true; render(); const t = document.querySelector("#sec-form input"); if (t) { t.focus(); t.select(); } }); },
  };
  const NEEDS = ["answer", "approve", "decline", "policy", "draft", "redraft", "elsewhere", "sent", "checked", "renew", "remind", "on-cal"];
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-act]"), act = b && b.dataset.act; if (!act || !DO[act]) return;
    const i = NEEDS.includes(act) ? find(b.dataset.id) : null; if (NEEDS.includes(act) && !i) return render();
    DO[act](b, b.dataset.id, i);
  });
  document.addEventListener("submit", (e) => {
    if (e.target.id !== "sec-form") return; e.preventDefault();
    const s = section(S.sec) || S.handbook[0], t = `s-${s.id}:title`, x = `s-${s.id}:text`, f = `s-${s.id}:for`, n = `s-${s.id}:note`;
    post("section", { id: s.id, title: typed(t, s.title).trim(), text: typed(x, s.text), for: typed(f, s.for || "").trim(), note: typed(n, "").trim() }).then((ok) => { if (!ok) return; [t, x, f, n].forEach((k) => keep(k, null)); S.edit = false; render(); say("Saved. Your file is not changed."); });
  });
  document.addEventListener("input", (e) => {
    const t = e.target;
    if (t.hasAttribute("aria-invalid")) { t.removeAttribute("aria-invalid"); t.removeAttribute("aria-describedby"); }
    if (t.dataset.k) { keep(t.dataset.k, t.value); if (t.tagName === "TEXTAREA") { t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; } last = ""; }
    if (t.id === "find") { S.q = t.value; render(); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && (S.dec || S.renew)) { S.dec = ""; S.renew = ""; render(); } });
  addEventListener("resize", () => { grow(); render(); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(grow);

  B.start({
    bridge: (c) => { cab = c; },
    here: (h) => { HERE = h; if (h.appPath) APP = h.appPath; if (h.role) ROLE = h.role; try { const v = JSON.parse(localStorage.getItem(TKEY) || "null"); if (v && v.at === place() && v.txt) TXT = v.txt; } catch (e) { } },
  });
})();
