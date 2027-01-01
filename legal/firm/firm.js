// Draws the Legal pages from firm/data/latest.json. What a lawyer does here is saved by the page's own server
// (firm/server/main.mjs). A calendar event or a reply is asked for in the chat, where the Legal Assistant adds or sends
// it only after an OK. Pages: Today, Matters (and one matter), Calendar, Inquiries, Money.
(function () {
  "use strict";
  let cab = window.cabinet && window.cabinet.files ? window.cabinet : null, APP = "firm", HERE = null, ROLE = "owner";
  const AGENT = "legal-assistant", $ = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // Example records keep their [DEMO] tag on disk; on screen the Example label says it.
  const plain = (x) => String(x || "").replace(/\s*\[DEMO\]\s*/g, " ").replace(/ (?=\.\w+$)/, "").trim(), e = (x) => esc(plain(x));
  const ic = (n) => `<svg class="icon" aria-hidden="true"><use href="#i-${n}" /></svg>`;

  /* ── Days are YYYY-MM-DD strings; the sums are done at noon UTC so no clock change moves a day ── */
  const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const at = (d) => new Date(d + "T12:00:00Z"), add = (d, n) => new Date(at(d).getTime() + n * 864e5).toISOString().slice(0, 10), gap = (a, b) => Math.round((at(b) - at(a)) / 864e5);
  const wday = (d) => (at(d).getUTCDay() + 6) % 7, monday = (d) => add(d, -wday(d));
  const localDay = (iso) => { const t = new Date(iso); return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const fmt = (o) => { const f = new Intl.DateTimeFormat("en-US", Object.assign({ timeZone: "UTC" }, o)); return (d) => f.format(at(d)); };
  const mDay = fmt({ month: "short", day: "numeric" }), mDayY = fmt({ month: "short", day: "numeric", year: "numeric" }), wk = fmt({ weekday: "short" }), weekName = fmt({ weekday: "long" }), full = fmt({ weekday: "long", month: "long", day: "numeric" }), fullY = fmt({ weekday: "long", month: "long", day: "numeric", year: "numeric" }), longDate = fmt({ month: "long", day: "numeric" }), mon = fmt({ month: "short" });
  const sh = (d) => (Math.abs(gap(today(), d)) > 200 ? mDayY : mDay)(d);
  const hm = (t) => { const h = +t.slice(0, 2), m = t.slice(3); return (h % 12 || 12) + ":" + m + (h < 12 ? " AM" : " PM"); };
  const ymd = (y, m, d) => new Date(Date.UTC(y, m, d, 12)).toISOString().slice(0, 10);
  /** The days federal courts are closed; the same list the helper counts with (firm/server/lib.mjs). */
  const holidays = (y) => {
    const out = {}, nth = (m, w, n) => { if (n > 0) { const f = new Date(Date.UTC(y, m, 1, 12)).getUTCDay(); return ymd(y, m, 1 + ((w - f + 7) % 7) + (n - 1) * 7); } const l = new Date(Date.UTC(y, m + 1, 0, 12)); return ymd(y, m, l.getUTCDate() - ((l.getUTCDay() - w + 7) % 7)); };
    for (const [m, d, name] of [[0, 1, "New Year's Day"], [5, 19, "Juneteenth"], [6, 4, "Independence Day"], [10, 11, "Veterans Day"], [11, 25, "Christmas Day"]]) { const x = ymd(y, m, d), w = wday(x); out[w === 5 ? add(x, -1) : w === 6 ? add(x, 1) : x] = name; }
    return Object.assign(out, { [nth(0, 1, 3)]: "Martin Luther King Jr. Day", [nth(1, 1, 3)]: "Washington's Birthday", [nth(4, 1, -1)]: "Memorial Day", [nth(8, 1, 1)]: "Labor Day", [nth(9, 1, 2)]: "Columbus Day", [nth(10, 4, 4)]: "Thanksgiving Day" });
  };
  const holiday = (d) => { const y = +d.slice(0, 4); return holidays(y)[d] || holidays(y + 1)[d] || ""; };

  const NW = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
  const pl = (n, one, many) => `${n} ${n === 1 ? one : many || one + "s"}`, nw = (n, one, many) => `${NW[n] || n} ${n === 1 ? one : many || one + "s"}`;
  const low = (s) => s && /^[A-Z][a-z' ]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s, cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : "", first = (n) => plain(n).split(" ")[0];
  const usd = (n) => (n < 0 ? "-$" : "$") + Math.abs(n || 0).toLocaleString("en-US", { maximumFractionDigits: 0 }), some = (a) => a.length < 2 ? a[0] || "" : a.length > 4 ? `${a.slice(0, 3).join(", ")} and ${a.length - 3} more` : a.slice(0, -1).join(", ") + " and " + a[a.length - 1];
  const r2 = (n) => Math.round((n || 0) * 100) / 100;
  /** The sum to the cent when it has cents: a client's own balance and an invoice are never rounded. */
  const cents = (n) => Number.isInteger(r2(n)) ? usd(n) : (n < 0 ? "-$" : "$") + Math.abs(r2(n)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  /* ── The desk ── */
  const LISTS = ["matters", "deadlines", "documents", "tasks", "inquiries", "messages", "time"];
  const S = { firm: "", reviews: [], unread: [], page: "today", mid: "", tab: "overview", sel: "", iid: "", law: "", via: "", name: "", found: null, sheet: null, dating: "", around: {}, lines: [] };
  LISTS.forEach((k) => { S[k] = []; });
  const apply = (l) => { S.firm = l.firm || ""; for (const k of LISTS.concat("reviews", "unread")) S[k] = Array.isArray(l[k]) ? l[k].filter((x) => x && typeof x === "object") : []; tidy(); };
  const isDay = (d) => typeof d === "string" && /^\d{4}-\d\d-\d\d$/.test(d) && !isNaN(at(d)) && at(d).toISOString().slice(0, 10) === d, isAt = (t) => typeof t === "string" && !isNaN(Date.parse(t));
  /** A field that is not what it should be is left out, so one odd record never empties the page. */
  function tidy() {
    const arr = (x, k) => { if (!Array.isArray(x[k])) x[k] = []; }, day = (x, ...k) => k.forEach((y) => { if (x[y] != null && !isDay(x[y])) delete x[y]; }), num = (x, ...k) => k.forEach((y) => { if (x[y] != null && typeof x[y] !== "number") delete x[y]; });
    for (const m of S.matters) { arr(m, "people"); m.people = m.people.filter((p) => p && p.name); if (m.team) arr(m, "team"); day(m, "opened", "closed"); if (m.fee) { num(m.fee, "rate", "trust", "low", "unpaid", "paid"); day(m.fee, "dueOn"); } }
    for (const d of S.deadlines) { day(d, "day"); if (d.time && !/^\d\d:\d\d$/.test(d.time)) delete d.time; if (d.source && !d.source.quote) delete d.source; if (d.served && !isDay(d.served.day)) delete d.served; if (d.newer && !(isDay(d.newer.day) && d.newer.source)) delete d.newer; }
    S.documents = S.documents.filter((d) => isDay(d.day)); S.messages = S.messages.filter((x) => isAt(x.at)); S.time = S.time.filter((t) => typeof t.hours === "number");
    for (const x of S.messages) if (!VIA[x.via]) x.via = "email"; for (const t of S.tasks) day(t, "due", "on"); for (const t of S.time) if (!isDay(t.day)) t.day = today();
    for (const q of S.inquiries) { if (q.conflict && !Array.isArray(q.conflict.hits)) delete q.conflict; else if (q.conflict && !q.conflict.searched) q.conflict.searched = { matters: 0, emails: 0, documents: 0 }; if (!isAt(q.got)) q.got = new Date().toISOString(); }
    S.reviews = S.reviews.filter((x) => isDay(x.on));
  }
  let SHOWN = null, PAPERS = {}, SAMPLE = null;
  const courtDay = (d) => { while (wday(d) > 4 || holiday(d)) d = add(d, 1); return d; }, workdayBefore = (d) => { while (wday(d) > 4 || holiday(d)) d = add(d, -1); return d; };
  const sample = () => SAMPLE || (SAMPLE = window.legalSample({ today: today(), addDays: add, courtDay, workdayBefore, longDate, shortDate: mDay, weekday: wk }));
  function useSample() { const x = sample(); SHOWN = x.desk; PAPERS = x.papers; S.sample = true; S.lines = x.reading.lines; apply(JSON.parse(JSON.stringify(x.desk))); }

  const matterOf = (id) => once("matter", S.matters, () => new Map(S.matters.map((m) => [m.id, m]))).get(id) || { id: "", name: "", client: "", people: [], lawyer: "" }, open = () => S.matters.filter((m) => m.status !== "closed");
  /** The matter's short name: its own, or the first word that names someone. */
  const short1 = (m) => { if (m.short) return plain(m.short); const n = plain(m.name).replace(/^(in re|estate of|in the matter of|matter of)\s+/i, "").split(/ v\.? /)[0]; return n.split(/[ ,]+/)[0] || n; };
  let twins = { of: null, n: {} };
  /** Two matters that would read the same also show their case number, or their full name. */
  const mshort = (m) => {
    m = typeof m === "string" ? matterOf(m) : m; if (twins.of !== S.matters) { twins = { of: S.matters, n: {} }; for (const x of S.matters) { const k = short1(x); twins.n[k] = (twins.n[k] || 0) + 1; } }
    const s = short1(m); return twins.n[s] > 1 ? (m.caseNo ? `${s}, ${plain(m.caseNo)}` : plain(m.name)) : s;
  };
  const byDay = (a, b) => String(a.day).localeCompare(String(b.day)) || String(a.time || "").localeCompare(String(b.time || "")) || a.id.localeCompare(b.id);
  const okd = (d) => d.status === "confirmed", isCourt = (d) => d.kind === "hearing" || d.kind === "mediation";
  /** Past its day with nobody saying it was filed or done. A hearing that was confirmed is simply over. */
  const missed = (d) => d.status !== "dismissed" && !d.done && d.day < today() && !(isCourt(d) && okd(d)), paperish = (d) => d.kind === "filing" || d.kind === "response", undone = (d) => paperish(d) ? "Not filed" : "Not done";
  /** Every date still to come, and any that passed without an OK or without being filed. */
  let kept = {};
  /** A list worked out once for each copy of the desk and each day, not for every row that asks. */
  const once = (k, from, make) => { const c = kept[k], t = today(); if (c && c.from === from && c.t === t) return c.v; const v = make(t); kept[k] = { from, t, v }; return v; };
  const live = () => once("live", S.deadlines, (t) => S.deadlines.filter((d) => d.status !== "dismissed" && !d.done && d.day && (d.day >= t || missed(d) || d.newer)).sort(byDay)).slice();
  const need = () => live().filter((d) => !okd(d)), lateD = () => live().filter(missed);
  /** What a lawyer looks at first: what is late or due today, then a newer paper that disagrees, then what waits for an OK. */
  const urgent = () => live().filter((d) => d.newer || !okd(d) || (!isCourt(d) && d.day <= today())).map((d) => [d.day <= today() ? 0 : d.newer ? 1 : 2, d]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  const next = (m) => once("next", S.deadlines, () => { const o = {}; for (const d of live()) o[d.matter] = o[d.matter] || d; return o; })[m], within = (n) => live().filter((d) => gap(today(), d.day) <= n);
  const left = (d) => { const n = gap(today(), d); return n < 0 ? pl(-n, "day") + " late" : n === 0 ? "Today" : n === 1 ? "Tomorrow" : n + " days"; };
  const ago = (d) => { const n = gap(d, today()); return n <= 0 ? "Today" : n === 1 ? "Yesterday" : n + " days ago"; };
  const todo = () => once("todo", S.tasks, () => S.tasks.filter((t) => !t.done).sort((a, b) => String(a.due || "9").localeCompare(String(b.due || "9")))).slice(), lateT = () => todo().filter((t) => t.due && t.due < today());
  const inq = () => S.inquiries.filter((q) => ["new", "drafted", "asked"].includes(q.status)), hits = (q) => q.conflict && q.conflict.hits.length && !q.conflict.cleared ? q.conflict.hits : null;
  const msgs = () => S.messages.filter((m) => m.status === "open").sort((a, b) => a.at.localeCompare(b.at)), paps = () => S.documents.filter((d) => d.review && !d.reviewed).sort((a, b) => !!b.draft - !!a.draft);
  const TY = { filing: ["file", "Filing"], response: ["file", "Filing"], hearing: ["court", "Hearing"], mediation: ["shake", "Mediation"], discovery: ["search", "Discovery"], limitation: ["clock", "Limitation date"], other: ["file", "Other date"] }, ty = (d) => TY[d.kind] || TY.other;
  const VIA = { email: ["mail", "Email"], call: ["phone", "Call"], text: ["chat", "Text"], court: ["court", "Court"] }, ROLES = { client: "Client", "opposing party": "Other side", "our counsel": "Our side", "opposing counsel": "Their lawyer", judge: "Judge", other: "" };
  const clientOf = (m) => (m.people || []).find((p) => p.role === "client") || { name: m.client }, fee = (m) => m.fee || {};
  const okTime = (m) => S.time.filter((t) => t.matter === m && t.status === "approved"), 
    /** A person's own rate, by full name, or by first name when only one person has it; else the matter's rate; else null, never 0. */
    rateOf = (m, t) => { const r = fee(m).rates || {}, who = plain(t.who || "").toLowerCase(), all = Object.keys(r), k = who && (all.find((x) => plain(x).toLowerCase() === who) || ((l) => l.length === 1 && l[0])(all.filter((x) => { const n = plain(x).toLowerCase(); return n.split(" ")[0] === who || n === who.split(" ")[0]; }))); return k ? r[k] : fee(m).rate == null ? null : fee(m).rate; },
    noRate = (m) => [...new Set(okTime(m.id).filter((t) => rateOf(m, t) == null).map((t) => plain(t.who || "someone")))], mixed = (m) => okTime(m.id).some((t) => rateOf(m, t) !== (fee(m).rate == null ? null : fee(m).rate));
  const hours = (m) => r2(okTime(m).reduce((a, t) => a + t.hours, 0)), bill = (m) => fee(m).kind === "outcome" ? 0 : r2(okTime(m.id).reduce((a, t) => a + t.hours * (rateOf(m, t) || 0), 0)),
    /** The matters money is about: the open ones, and a closed one whose client still owes or still has money in trust. */
    funds = () => S.matters.filter((m) => m.status !== "closed" || fee(m).trust || fee(m).unpaid > 0), sum = (f) => funds().reduce((a, m) => a + (f(m) || 0), 0);
  const isLow = (m) => fee(m).kind !== "outcome" && fee(m).trust != null && fee(m).trust < (fee(m).low == null ? 1000 : fee(m).low), overdue = (m) => fee(m).unpaid > 0 && fee(m).dueOn && fee(m).dueOn < today() ? gap(fee(m).dueOn, today()) : 0;
  const lawyers = () => [...new Set(open().map((m) => plain(m.lawyer)).filter(Boolean))], mine = (l) => l.filter((x) => !S.law || plain(matterOf(x.matter || x.id).lawyer) === S.law);

  /* ── Words being typed are kept in this browser until they are saved, so a reload never loses them ── */
  const TKEY = "legal.typed"; let TXT = {};
  const place = () => (HERE && HERE.cabinetPath) || "";
  const keep = (k, v) => { if (v == null) delete TXT[k]; else TXT[k] = v; try { let o = null; try { o = JSON.parse(localStorage.getItem(TKEY) || "null"); } catch (y) { } const all = o && o.at === place() && o.txt || {}; if (v == null) delete all[k]; else all[k] = v; if (Object.keys(all).length) localStorage.setItem(TKEY, JSON.stringify({ at: place(), txt: all })); else localStorage.removeItem(TKEY); } catch (x) { } };
  const typed = (k, saved) => k in TXT ? TXT[k] : saved || "";

  let tt, undoFn = null;
  /** One line at the bottom. With Undo, or when something went wrong, it stays until it is closed or the page changes. */
  const offer = () => { undoFn = null; clearTimeout(tt); $("toast").classList.remove("on"); };
  function say(text, undo, bad) {
    const t = $("toast"), box = $("sheet").open ? $("sheet") : document.body, said = $(box === document.body ? "said" : "said-sheet"); if (t.parentNode !== box) box.append(t);
    said.textContent = ""; setTimeout(() => { said.textContent = text; }, 60);
    undoFn = undo || null; t.innerHTML = `<span>${esc(text)}</span>${undo ? `<button type="button" data-act="undo">${ic("undo")}Undo</button>` : ""}${undo || bad ? `<button type="button" class="tx" data-act="hush" aria-label="Close this message">${ic("x")}</button>` : ""}`;
    t.classList.add("on"); clearTimeout(tt); if (!undo && !bad) tt = setTimeout(offer, 6000);
  }

  /* ── Saving, and asking in the chat ── */
  const viewer = () => ROLE === "viewer", demo = () => B.example();
  const serverUrl = (route) => "/api/app-server/run/" + (place() + "/" + APP).split("/").filter(Boolean).map(encodeURIComponent).join("/") + "/~/" + route;
  function call(route, body, told) {
    // keepalive: a save already sent still lands when the page reloads or closes under it. It has a size limit, so not for the example.
    return fetch(serverUrl(route), { method: "POST", credentials: "same-origin", keepalive: route !== "example" && route !== "paper", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j: j || {} }), () => ({ ok: false, j: {} })))
      .then((x) => {
        if (x.ok) return x.j;
        if (x.j.code === "app-not-allowed" && window.parent !== window) window.parent.postMessage({ cabinet: "app-not-allowed" }, location.origin);
        const why = x.j.code === "app-not-allowed" ? "Press Allow at the top of this page first, then try again." : x.j.error || "That did not save. Try again."; if (told) told(why); else say(why, null, true); return null;
      }, () => { if (told) { told("It did not reach Cabinet. Try again."); return null; } say("That did not save. Try again.", null, true); return null; });
  }
  // On the built-in example, the first save stores the example as shown, then makes the change.
  const send = (route, body) => S.sample && SHOWN ? call("example", { desk: SHOWN }).then((j) => { if (!j) return j; SHOWN = null; S.sample = false; S.exampleData = true; return call(route, body); }) : call(route, S.ownView ? Object.assign({ own: true }, body) : body);
  // One write at a time, in the order pressed.
  let queue = Promise.resolve();
  /** Saves one change and shows it. Resolves with the server's answer once it is on disk, else null. */
  function post(route, body) {
    if (!cab) { say("Open this in Cabinet to try it."); return Promise.resolve(null); }
    if (viewer()) { say("Only the owner and editors can change this."); return Promise.resolve(null); }
    const p = queue.then(() => send(route, body)).then((j) => { if (!j || !j.latest) return null; apply(j.latest); return j; });
    queue = p.then(() => { }, () => { }); return p;
  }
  /** Saves a change, says so, and offers Undo, which saves the change that puts it back. */
  const act = (route, body, words, back) => post(route, body).then((j) => {
    if (!j) { render(); return j; }
    render(); if (words) say(typeof words === "function" ? words(j) : words, back && (() => act(route, Object.assign({ id: body.id }, back), "Put back.")));
    return j;
  });
  const EXAMPLE_ASK = "This is the example. Press Update now to fill it with your own.";
  const BOXED = "It is in the chat box. Press Send there.";
  /** Gives true once it is sent, "boxed" when Cabinet put it in the chat box for the person to send, false when it did not get there. */
  function ask(text, done) {
    const why = !cab ? "Open this in Cabinet to ask the Legal Assistant." : demo() ? EXAMPLE_ASK : viewer() ? "Only the owner and editors can ask the Legal Assistant." : "";
    if (why) { say(why); return Promise.resolve(false); }
    return cab.ask(text, { agent: AGENT }).then((r) => { if (r && r.conversationId) { if (done) say(done); return true; } say(BOXED); return "boxed"; }, (x) => { say((x && x.message) || "The chat did not open. Try again.", null, true); return false; });
  }
  const IN_CHAT = "In the chat for your OK. Nothing is sent until you give it.";
  /** Saves that something goes to the chat, which also checks its words, and only then asks for it there. When the chat did
      not take it, it is put back. The example only marks it. */
  const deliver = (text, route, body, shown, back, words, fail) => demo() || !cab ? act(route, body, shown + " In the example nothing is sent.", back)
    : post(route, body).then((j) => { if (!j) { render(); return j; } render(); const c = j.note && j.note.held && j.note.clash; if (c) { say(`Not sent. The conflict check now finds ${plain(c.name)}. Look at it first.`, null, true); return null; } return ask(text).then((ok) => ok ? (say(ok === "boxed" ? BOXED : words || IN_CHAT, () => act(route, Object.assign({ id: body.id }, back), "Put back.")), j) : post(route, Object.assign({ id: body.id }, fail || back)).then((b) => { render(); if (!b) say("It did not reach the chat. Press Take it back, then try again.", null, true); return null; })); });

  /* ── Pieces ── */
  const w = (h) => viewer() ? "" : h, attrs = (a, id, more) => `data-act="${a}"${id == null || id === "" ? "" : ` data-id="${esc(id)}"`}${more ? " " + more : ""}`;
  const btn = (label, a, id, cls, icon, more) => `<button type="${a ? "button" : "submit"}" class="btn ${cls || ""}" ${a ? attrs(a, id, more) : more || ""}>${icon ? ic(icon) : ""}${label}</button>`;
  const lk = (label, a, id, more) => `<button type="button" class="lnk" ${attrs(a, id, more)}>${label}</button>`;
  const yes = (t) => `<p class="yes">${ic("check")}${t}</p>`;
  const field = (k, label, type, value, more) => `<label class="fld">${label}<input data-k="${k}" type="${type}" value="${esc(typed(k, value))}" ${more || ""} required></label>`;
  const area = (k, value, label, rows) => `<textarea data-k="${esc(k)}" aria-label="${esc(label)}" rows="${rows}">${esc(typed(k, value))}</textarea>`;

  /* ── One date: the ring of days, the words that set it, and what can be done with it ── */
  const srcName = (s) => plain(s.label) + (s.page ? ", page " + s.page : "");
  function ring(d) {
    const n = gap(today(), d.day), N = d.rule && d.served && !d.hand ? gap(d.served.day, d.day) : 0, gone = N ? Math.max(0, gap(d.served.day, today())) : 0, R = 84, C = 2 * Math.PI * R;
    const bars = N && N <= 60 ? Array.from({ length: N }, (_, i) => { const a = (i + .5) / N * 2 * Math.PI - Math.PI / 2, x = 100 + R * Math.cos(a), y = 100 + R * Math.sin(a), b = C / N * .62; return `<rect class="${i < gone ? "" : "on"}" x="${x - b / 2}" y="${y - 9}" width="${b}" height="18" transform="rotate(${a * 180 / Math.PI + 90} ${x} ${y})"/>`; }).join("") : `<circle cx="100" cy="100" r="${R}"/>`;
    return `<div class="ring" role="img" aria-label="${left(d.day)}${N ? `. ${N} days counted from ${sh(d.served.day)}, ${gone} passed` : ""}"><svg viewBox="0 0 200 200" aria-hidden="true">${bars}</svg><p><b>${Math.abs(n)}</b><span>${n < 0 ? (n === -1 ? "day late" : "days late") : n === 1 ? "day left" : "days left"}</span></p></div>`;
  }
  const stateOf = (d) => !okd(d) ? "" : d.done ? `${paperish(d) ? "Filed" : "Done"}. Marked by ${e(d.done.by)}, ${low(ago(d.done.on))}` : d.calendar === "added" ? "Confirmed, on your calendar" : d.calendar === "asked" ? "In the chat for your OK" : d.calendar === "old" ? "Your calendar has the old date" : "Confirmed";
  const calId = () => B.chipId(B.group("cal")), calOn = () => demo() || !cab || calAdds();
  /** A calendar can be connected only to be read; then a date is confirmed here and nothing is promised for the calendar. */
  const calAdds = () => B.group("cal").ids.some((id) => B.state(id) === "on" && (S.conns.find((c) => c.id === id) || {}).canChange !== false);
  /** Confirm, add to the calendar, or where it stands. A calendar that is not connected is offered, never assumed. */
  /** `more` is the other button of the row, so a date that can be marked filed keeps its two buttons side by side. */
  function confirmBit(d, more = "") {
    if (!okd(d)) return w(btn(calOn() ? "Confirm and add to calendar" : "Confirm", "confirm", d.id, "pri", "check", d.gone ? "disabled" : "")) + more;
    if (d.done) return yes(stateOf(d)) + w(btn(paperish(d) ? "Not filed yet" : "Not done yet", "undone", d.id, "q")) + more;
    const s = stateOf(d); let h = d.calendar === "old" ? `<p class="s">${s}.</p>` : yes(s);
    if (d.calendar === "asked") h += w(btn("Take it back", "unask", d.id, "q"));
    else if (d.calendar !== "added" && !demo()) h += calOn() ? w(btn(d.calendar === "old" ? "Add the new date" : "Add to calendar", "calendar", d.id, "q", "cal")) : B.canConnect() && calId() && !B.on("cal") ? w(lk(`Connect ${esc(B.name(calId()))} to add it`, "connect", calId())) : "";
    if (!isCourt(d)) return w(btn(paperish(d) ? "Mark filed" : "Mark done", "done", d.id, d.newer ? "q" : "pri", "check")) + more + `<div class="st8">${h}</div>`;
    return h + more;
  }
  /** A paper that came later gives another date. Both are shown, and a lawyer says which one holds. */
  const newer = (d) => d.newer ? `<div class="cf bad nw">${ic("alert")}<div><b>A newer paper gives ${sh(d.newer.day)}</b><small>"${esc(d.newer.source.quote)}"</small><small>${esc(plain(d.newer.source.label || d.newer.from || String(d.newer.source.file || "").split("/").pop()))}</small>${w(`<div class="two">${btn(`Use ${sh(d.newer.day)}`, "newer", d.id, "sm pri")}${btn(`Keep ${sh(d.day)}`, "keep-date", d.id, "sm q")}</div>`)}</div></div>` : "";
  const gone = (d) => d.gone ? `<p class="s">This sentence is no longer in its file. Ask for it to be found again before you confirm it.</p>` : "";
  function hero(d) {
    const m = matterOf(d.matter);
    return `<section class="gz hero" aria-label="${e(d.what)}"><div class="ht"><div><p class="when">${left(d.day)}</p><p class="date">${mDay(d.day)}</p><h2>${e(d.what)}</h2><p class="s">${lk(e(m.name), "matter", m.id)}</p></div>${ring(d)}</div>${d.source ? `<div class="qt"><blockquote>${esc(d.source.quote)}</blockquote><p>${lk(esc(srcName(d.source)), "date", d.id)}</p>${gone(d)}</div>` : ""}${newer(d)}<div class="ha">${confirmBit(d, btn("Change", "date", d.id, "q"))}</div></section>`;
  }
  const row = (d) => `<button type="button" class="dr" ${attrs("sel", d.id)} aria-pressed="${heroD() === d}"><span class="dc2"><small>${wk(d.day)}</small><b>${+d.day.slice(8)}</b></span><span><b>${e(d.what)}</b><small>${esc(mshort(d.matter))}, ${low(ty(d)[1])}</small></span><em class="${missed(d) || d.newer ? "od" : ""}">${d.newer ? "New date" : okd(d) && missed(d) ? undone(d) : okd(d) ? `<i class="okk" role="img" aria-label="Confirmed">${ic("check")}</i>` : "Confirm"}</em></button>`;
  const heroD = () => live().find((d) => d.id === S.sel) || urgent()[0] || live()[0];
  const task = (t, inside) => `<button type="button" class="tsk ${t.due && t.due < today() && !t.done ? "late" : ""}" ${attrs("task", t.id)} aria-pressed="${!!t.done}"><span class="box">${ic("check")}</span><span><b>${e(t.text)}</b><small>${esc([inside ? "" : mshort(t.matter), t.who ? first(t.who) : t.done && t.by ? first(t.by) : ""].filter(Boolean).join(", "))}</small></span><em>${!t.due ? "" : t.due <= today() && !t.done ? left(t.due) : sh(t.due)}</em></button>`;

  /* ── The Monday docket review: the same five checks as `node firm/firm.mjs review` ── */
  const unfiled = () => { const has = new Set(live().filter((d) => ["filing", "response", "limitation"].includes(d.kind)).map((d) => d.matter)); return open().filter((m) => !m.caseNo && !has.has(m.id)); };
  /** Only what went to or came from the client: a court notice or the other side's email is not contact. The helper has the same rule. */
  const withClient = (m, x) => { const n = plain(x.who).toLowerCase(); return x.via !== "court" && [m.client, ...(m.people || []).filter((p) => p.role === "client").flatMap((p) => [p.name, p.org])].some((k) => k && (n.includes(plain(k).toLowerCase()) || (n.length > 2 && plain(k).toLowerCase().includes(n)))); };
  const lastHeard = (m) => { const at = once("heard", S.messages, () => { const o = {}; for (const x of S.messages) { if (!withClient(matterOf(x.matter), x)) continue; const at = x.status === "answered" && x.doneOn > x.at ? x.doneOn : x.at; if (!(o[x.matter] > at)) o[x.matter] = at; } return o; })[m.id]; return [at ? localDay(at) : "", m.opened || ""].sort().pop(); };
  const quiet = () => open().filter((m) => { const d = lastHeard(m); return d && gap(d, today()) > 10; });
  const reviewed = () => (S.reviews || []).find((r) => r.on >= monday(today()));
  function checks() {
    const ld = lateD(), u = unfiled(), c = within(7).filter(isCourt), nc = live().find(isCourt), q = quiet();
    const dr = within(14).filter((d) => ["filing", "response"].includes(d.kind) && S.documents.some((x) => x.matter === d.matter && x.draft && x.review && !x.reviewed));
    return [
      ["Late dates", ld.length ? esc(some(ld.map((d) => `${mshort(d.matter)}, ${low(plain(d.what))}, ${sh(d.day)}`))) : "Nothing is late", ld.length, ld.length ? "date" : "", ld[0] && ld[0].id],
      ["Filing dates", u.length ? `${esc(some(u.map(mshort)))} ${u.length > 1 ? "have" : "has"} none recorded` : "Every matter has one", u.length, u.length ? "matter" : "", u[0] && u[0].id],
      ["Court in 7 days", c.length ? esc(some(c.map((d) => `${mshort(d.matter)}, ${sh(d.day)}`))) : nc ? `None. Next is ${esc(mshort(nc.matter))}, ${sh(nc.day)}` : "None", c.length, nc ? "date" : "", nc && nc.id],
      ["Drafts due soon", dr.length ? dr.map((d) => `${esc(mshort(d.matter))}, ${low(e(d.what))}, due ${sh(d.day)}`).join(". ") : "None in the next 14 days", dr.length, dr.length ? "papers" : "", dr[0] && dr[0].matter],
      ["Quiet matters", q.length ? `${esc(some(q.map(mshort)))}, no contact for over 10 days` : "Every client heard from you in the last 10 days", q.length, q.length ? "messages" : "", q[0] && q[0].id],
    ];
  }

  /* ── Pages ── */
  /** A sum that takes a smaller size rather than leave its box. */
  const amount = (s) => `<b style="--n:${s.length}">${s}</b>`;
  const tile = (name, n, line, sheet, bad) => `<button type="button" class="gz tl4" ${attrs(sheet === "money" ? "go" : "sheet", sheet, sheet === "money" ? 'data-page="money"' : "")}><span>${name}</span><b>${n}</b><small class="${bad ? "od" : ""}">${line}</small></button>`;
  function headline() {
    const f = urgent()[0], n = need().length; if (!f) return "Every date is confirmed";
    if (f.newer) return `${esc(mshort(f.matter))} may have a new date`;
    const g = gap(today(), f.day), who = esc(mshort(f.matter)), was = f.day < today();
    return was ? `${who} was due ${g === -1 ? "yesterday" : "on " + longDate(f.day) + (g < -200 ? ", " + f.day.slice(0, 4) : "")}` : g === 0 ? `${who} is due today` : g === 1 ? `${who} is due tomorrow` : g < 7 ? `${who} is due ${weekName(f.day)}` : `${nw(n, "date")} to confirm`;
  }
  const court = () => { const c = live().filter((d) => d.day === today() && isCourt(d)); return c.length ? `In court today: ${c.map((d) => `${esc(mshort(d.matter))}${d.time ? " at " + hm(d.time) : ""}`).join(", ")}.` : "No court today."; };
  const readLine = () => demo() ? "Mail and filings read at 7:32 AM." : S.updated ? `Last update ${B.whenWords(S.updated)}.` : "Nothing has been read yet.";
  const footer = () => `<p class="ft">${lk(`${readLine()}${S.unread.length ? ` ${nw(S.unread.length, "paper")} could not be read.` : ""}`, "sheet", "read")}</p>`;
  const chips = () => B.canConnect() ? B.toConnect().map((g) => { const id = B.chipId(g); return btn("Connect " + esc(B.name(id)), "connect", id, "q"); }).join("") : "";
  /** The firm's own desk before anything is on it: what fills it, and the ways to start. */
  const start = () => `<div class="hd"><h1>No matters yet</h1></div><section class="gz nt"><h2>Bring in your matters</h2><p>Each deadline in your court mail and filings shows here with the sentence that sets it. Connect where they are, or add the papers from your computer.</p><div class="ha">${w(btn("Add papers", "new", "papers", "pri", "file") + btn("Set up my matters", "setup", "", "q") + btn("Add a matter", "new", "matter", "q", "plus") + chips() + addConn("btn q"))}</div></section>${footer()}`;
  /** The five days a week row shows; a weekend date sits on its Friday. */
  const onDay = (x) => mine(live()).filter((d) => d.day === x || (wday(x) === 4 && (d.day === add(x, 1) || d.day === add(x, 2))));
  const calSpan = () => { const a = wday(today()) > 4 ? add(monday(today()), 7) : monday(today()); return [a, add(a, 34)]; };
  const later = () => mine(live()).filter((d) => d.day > calSpan()[1]), before = (d) => d.day < today() || missed(d), passed = () => mine(live()).filter((d) => d.day < calSpan()[0] && before(d)), wknd = () => mine(live()).filter((d) => d.day < calSpan()[0] && !before(d));
  const PG = {
    today() {
      if (!open().length) return start();
      const d = heroD(), soon = within(14), k = checks().filter((c) => c[2]).length, td = todo().filter((t) => t.due && t.due <= today()).length, lt = lateT().length, ms = msgs().length, iq = inq().length, tl = S.time.filter((t) => t.status === "proposed").length;
      return `<div class="hd"><div><h1>${headline()}</h1><p class="bd">${court()} ${nw(soon.length, "date")} in the next 14 days.</p></div><button type="button" class="gz mon" ${attrs("sheet", "review")}>Monday review${reviewed() ? ic("check") : k ? `<i>${k}</i>` : ""}</button></div>
<div class="wg">${d ? hero(d) : `<section class="gz hero nt"><h2>No dates ahead</h2><p>Each deadline found in your court mail and filings shows here with the sentence that sets it.</p><div class="ha">${w(btn("Add a date", "new", "date", "q", "plus") + btn("Add papers", "new", "papers", "q", "file") + chips())}</div></section>`}
<section class="gz dkt"><h2>Next 14 days</h2><div class="drs">${soon.slice(0, 4).map(row).join("") || '<p class="s nr">Nothing due.</p>'}</div>${lk((soon.length > 4 ? `All ${soon.length} dates` : "All dates") + ic("right"), "go", "", 'data-page="calendar"')}</section>
${tile("To do today", td, lt ? `${NW[lt] || lt} late` : lateD().length ? "No late tasks" : "Nothing late", "todo", lt)}${tile("To answer", ms + iq, `${pl(ms, "message")}, ${iq} new`, "answer")}${tile("To review", paps().length, "Papers and drafts", "papers")}${tile("Ready to bill", usd(sum(bill)), tl ? `${pl(tl, "time entry", "time entries")} to approve` : S.time.length ? "All time approved" : "No time logged yet", "money")}</div>${footer()}`;
    },
    matters() {
      return `<div class="hd"><h1>${open().length ? pl(open().length, "open matter") : "No matters yet"}</h1><div class="row">${laws()}<label class="srch">${ic("search")}<input id="find" data-k="find" placeholder="Name or case number" aria-label="Find a matter" value="${esc(typed("find"))}"></label></div></div>${S.matters.length ? `<div class="pn mt" id="ml">${mlist()}</div>` : `<section class="gz nt"><p>Add a matter yourself, or add its papers and the Legal Assistant opens it for you.</p><div class="ha">${w(btn("Add papers", "new", "papers", "pri", "file") + btn("Add a matter", "new", "matter", "q", "plus"))}</div></section>`}`;
    },
    matter() {
      const m = S.matters.find((x) => x.id === S.mid); if (!m) return `<div class="hd"><h1>This matter is not here any more</h1>${lk(ic("left") + "Matters", "go", "", 'data-page="matters"')}</div>`;
      const ds = live().filter((d) => d.matter === m.id), cd = ds.find(isCourt), fd = ds.find((d) => !isCourt(d)), n1 = S.messages.filter((x) => x.matter === m.id && x.status === "open").length, n2 = paps().filter((x) => x.matter === m.id).length;
      return `<div class="mh gz">${lk(ic("left") + "Matters", "go", "", 'data-page="matters"')}<h1>${e(m.name)}</h1><p class="s">${esc([m.caseNo || "Not filed yet", m.court, m.stage].map(plain).filter(Boolean).join(", "))}</p><p class="nst">${m.next ? `Next: ${e(m.next)} ` : "No next step yet. "}${w(lk("Change", "sheet", "next"))}</p><div class="fx"><span><small>Filing due</small><b>${fd ? `${e(fd.short || fd.what)}, ${sh(fd.day)}` : m.caseNo ? "None ahead" : "Not recorded"}</b></span><span><small>Court date</small><b>${cd ? `${e(cd.short || cd.what)}, ${sh(cd.day)}` : "None set"}</b></span></div>${m.status === "closed" ? `<p class="s">Closed${m.closed ? " " + sh(m.closed) : ""}. ${w(lk("Reopen", "matter-open", m.id))}</p>` : w(`<p class="s shm">${lk("Close this matter", "matter-close", m.id)}</p>`)}</div>
<div class="tabs" role="group" aria-label="Parts of this matter">${[["overview", "Overview"], ["messages", "Messages", n1], ["papers", "Papers", n2], ["money", "Money"]].map((t) => `<button type="button" ${attrs("tab", t[0])} aria-pressed="${S.tab === t[0]}">${t[1]}${t[2] ? `<i>${t[2]}</i>` : ""}</button>`).join("")}</div>${(TAB[S.tab] || TAB.overview)(m)}`;
    },
    calendar() {
      const a = calSpan()[0], after = later(), late = passed();
      const ev = (d, day) => `<button type="button" class="ev ${okd(d) ? "" : "ask"}" ${attrs("date", d.id)}><b>${e(d.short || d.what)}</b><small>${esc(mshort(d.matter))}${d.day !== day ? ", " + wk(d.day) : ""}${d.time ? ", " + hm(d.time) : ""}</small>${d.newer ? "<small class=\"od\">New date</small>" : missed(d) && okd(d) ? `<small class="od">${undone(d)}</small>` : ""}<span class="vh">${full(d.day)}${okd(d) ? ", confirmed" : ", needs your OK"}</span></button>`;
      const cell = (i, j) => { const x = add(a, i * 7 + j), h = holiday(x), on = onDay(x), few = on.length > 4 ? 3 : 4; return `<div class="dy ${h ? "hol" : ""} ${x === today() ? "td" : ""}"><span class="dn">${+x.slice(8) === 1 || !(i + j) ? mDay(x) : `<i>${mon(x)} </i>${+x.slice(8)}`}</span>${h ? `<small class="hn">${h}, federal courts closed</small>` : ""}${on.slice(0, few).map((d) => ev(d, x)).join("")}${on.length > few ? lk(`${on.length - few} more<span class="vh"> on ${full(x)}</span>`, "sheet", "day", `data-day="${x}"`) : ""}</div>`; };
      const links = (l, k) => l.slice(0, 6).map((d) => lk(`${e(d.what)} in ${esc(mshort(d.matter))}, ${sh(d.day)}`, "date", d.id)).join(", ") + (l.length > 6 ? ` and ${lk(`${l.length - 6} more`, "sheet", "day", `data-day="${k}"`)}` : "");
      return `<div class="hd"><h1>The next five weeks</h1>${laws()}</div><p class="ky"><span><i class="a"></i>Needs your OK</span><span><i></i>Confirmed</span></p>${late.length ? `<p class="later od">Late or waiting for you: ${links(late, "passed")}</p>` : ""}${wknd().length ? `<p class="later">This weekend: ${links(wknd(), "weekend")}</p>` : ""}<div class="more gz"><div class="wkr wn">${["Mon", "Tue", "Wed", "Thu", "Fri"].map((x) => `<span>${x}</span>`).join("")}</div>${[0, 1, 2, 3, 4].map((i) => `<div class="wkr">${[0, 1, 2, 3, 4].map((j) => cell(i, j)).join("")}</div>`).join("")}</div>${after.length ? `<p class="later">Later: ${links(after, "later")}</p>` : ""}`;
    },
    inquiries() {
      const all = inq().concat(S.inquiries.filter((q) => !inq().includes(q)).reverse()), q = all.find((x) => x.id === S.iid) || all[0], f = S.found;
      const head = `<div class="hd"><h1>${inq().length ? nw(inq().length, "new inquiry", "new inquiries") : all.length ? "Everyone has an answer" : "No inquiries yet"}</h1><form class="srch" id="check-name">${ic("search")}<input data-k="name" placeholder="Check a name for conflicts" aria-label="Check a name for conflicts" value="${esc(typed("name"))}"><button class="lnk">Check</button></form></div>${f ? `<div class="res pn" role="status">${ic(f.hits.length ? "alert" : "check")}<div><b>${f.hits.length ? `${pl(f.hits.length + (f.more || 0), "place")} with ${esc(f.name)}` : `No match for ${esc(f.name)}`}</b><small>Searched ${searched(f.searched)}.${unread(f.searched)}</small>${f.hits.slice(0, 5).map((h) => `<p>${nameHit(h)}: ${e(h.passage)}</p>`).join("")}</div></div>` : ""}`;
      if (!q) return head + `<section class="gz nt"><p>People who write to the firm for the first time show here, each with a conflict check and a reply for you to review.</p><div class="ha">${w(btn("Add an inquiry", "new", "inquiry", "q", "plus") + btn("Add papers", "new", "papers", "q", "file") + (B.on("mail") || demo() ? "" : chips()))}</div></section>`;
      return head + `<div class="iq"><div class="pn ls">${all.map((x) => `<button type="button" class="pr" ${attrs("inquiry", x.id)} aria-pressed="${x === q}"><span><b>${e(x.who)}</b><small>${e(x.topic || x.text)}</small></span><em>${!["new", "drafted", "asked"].includes(x.status) ? "Answered" : x.status === "asked" ? "In the chat" : hits(x) ? "Check a name" : ago(localDay(x.got))}</em></button>`).join("")}</div>${inquiry(q)}</div>`;
    },
    money() {
      const tl = S.time.filter((t) => t.status === "proposed"), lowM = funds().filter(isLow), od = funds().filter(overdue), any = funds().some((m) => m.fee), neg = lowM.filter((m) => fee(m).trust < 0), wide = Math.max(...funds().flatMap((m) => [fee(m).trust, bill(m), fee(m).unpaid].map((n) => usd(n).length)), 0);
      if (!any && !S.time.length) return `<div class="hd"><h1>No billing yet</h1></div><section class="gz nt"><p>Tell the Legal Assistant where your billing list is. It copies what each client holds in trust, owes and has paid. Time you log here is added up for each matter.</p><div class="ha">${w(btn("Add our billing list", "setup-money", "", "pri") + btn("Log time", "new", "time", "q", "clock"))}</div></section>`;
      const box = (name, n, line, bad) => `<div><span>${name}</span>${amount(usd(n))}<small class="${bad ? "od" : ""}">${line}</small></div>`;
      return `<div class="hd"><h1>${usd(sum(bill))} ready to bill</h1>${w(btn("Log time", "new", "time", "pri", "clock"))}</div><section class="mny">${box("In trust", sum((m) => fee(m).trust), neg.length ? `${esc(some(neg.map(mshort)))} is below zero` : lowM.length ? `${esc(some(lowM.map(mshort)))} ${lowM.length > 1 ? "are" : "is"} low` : "Held for clients", neg.length)}${box("Unpaid", sum((m) => fee(m).unpaid), od.length ? od.length > 2 ? `${esc(some(od.map(mshort)))} are late` : od.map((m) => `${esc(mshort(m))} is ${pl(overdue(m), "day")} late`).join(", ") : "Nothing late", od.length)}${box("Paid this year", sum((m) => fee(m).paid), "&nbsp;")}</section>
<div class="cols"><section class="pn"><h2>By matter</h2><div class="mt2 ${wide > 8 ? "big" : ""}" style="--n:${wide}"><p><span></span><span>In trust</span><span>To bill</span><span>Unpaid</span></p>${funds().map((m) => `<button type="button" ${attrs("matter-money", m.id)}><b>${esc(mshort(m))}${m.status === "closed" ? ", closed" : ""}</b>${fee(m).kind === "outcome" ? `<span class="wd">Paid from the outcome, ${pl(hours(m.id), "hour")}</span>` : `<span class="${fee(m).trust < 0 ? "od" : isLow(m) ? "lo" : ""}">${fee(m).trust == null ? "" : usd(fee(m).trust)}</span><span>${usd(bill(m))}</span><span class="${overdue(m) ? "od" : ""}">${fee(m).unpaid == null ? "" : usd(fee(m).unpaid)}</span>`}</button>`).join("")}</div></section><section class="pn"><h2>${tl.length ? nw(tl.length, "time entry", "time entries") + " to approve" : S.time.length ? "All time is approved" : "No time logged yet"}</h2><div class="ls">${tl.map((t) => `<div class="pr st"><span><b>${e(t.text)}</b><small>${esc([mshort(t.matter), t.who ? first(t.who) : "", pl(t.hours, "hour"), sh(t.day)].filter(Boolean).join(", "))}</small></span><span class="two">${w(btn("Approve", "time-ok", t.id, "sm", "check") + btn("Leave out", "time-skip", t.id, "sm q"))}</span></div>`).join("")}</div></section></div>`;
    },
  };
  const unread = (x) => x.skipped ? ` ${cap(pl(x.skipped, "file"))} could not be searched.` : "", nameHit = (h) => h.matter ? lk(esc(mshort(h.matter)), "matter", h.matter) : h.inquiry ? lk(e(h.label), "inquiry", h.inquiry) : e(h.label);
  const searched = (x) => x.emails || x.documents ? `${pl(x.matters, "matter")} and ${pl(x.emails + x.documents, "filed paper")}` : pl(x.matters, "matter");
  const lawName = (l) => lawyers().filter((x) => first(x) === first(l)).length > 1 ? l : first(l);
  const laws = () => lawyers().length < 2 ? "" : lawyers().length > 5 ? `<label class="srch pickl"><select data-k="law" aria-label="Lawyer"><option value="">Every lawyer</option>${lawyers().map((l) => `<option ${S.law === l ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>` : `<div class="fl" role="group" aria-label="Lawyer">${[""].concat(lawyers()).map((l) => `<button type="button" ${attrs("law", "", `data-law="${esc(l)}"`)} aria-pressed="${S.law === l}">${l ? esc(lawName(l)) : "Everyone"}</button>`).join("")}</div>`;
  /** What a matter needs: someone here to act (0), nothing special (1), or someone else (2). */
  const group = (m, un, lt) => { const d = next(m.id); return un.has(m) || lt.has(m.id) || fee(m).trust < 0 || (d && (d.newer || missed(d))) || (d && !okd(d) && gap(today(), d.day) <= 14) ? 0 : m.waiting ? 2 : 1; };
  const shutList = (f) => { const l = S.matters.filter((m) => m.status === "closed" && plain([m.name, m.client, m.caseNo].join(" ")).toLowerCase().includes(f)); return !l.length ? "" : f || S.allShut ? `<div class="gr"><h2>Closed</h2>${l.map((m) => `<button type="button" class="mr" ${attrs("matter", m.id)}><span><b>${e(m.name)}</b><small>${m.closed ? "Closed " + sh(m.closed) : "Closed"}</small></span></button>`).join("")}</div>` : `<p class="nr">${lk(`Show ${pl(l.length, "closed matter")}`, "all-shut")}</p>`; };
  function mlist() {
    const f = typed("find").toLowerCase().trim(), key = (m) => { const d = next(m.id); return d ? d.day : "9"; };
    const l = mine(open()).filter((m) => plain([m.name, m.client, m.caseNo].concat(m.people.map((p) => p.name + " " + (p.org || ""))).join(" ")).toLowerCase().includes(f)).sort((a, b) => key(a).localeCompare(key(b)));
    const parts = [[], [], []]; const un = new Set(unfiled()), lt = new Set(lateT().map((t) => t.matter)); l.forEach((m) => parts[group(m, un, lt)].push(m)); let room = S.allMat ? l.length : 60;
    return (["Needs action now", "Moving along", "Waiting on others"].map((name, g) => { const k = parts[g].slice(0, room); room -= k.length; return k.length ? `<div class="gr"><h2>${name}</h2>${k.map((m) => { const d = next(m.id); return `<button type="button" class="mr" ${attrs("matter", m.id)}><span><b>${e(m.name)}</b><small>${m.caseNo ? e(m.caseNo) : "Not filed yet"}</small></span><span class="col3">${e(m.next || "No next step yet")}</span><span class="col4">${d ? `<b class="${d.day < today() ? "od" : ""}">${sh(d.day)}</b><small>${e(d.short || d.what)}</small>` : "<small>No date yet</small>"}</span></button>`; }).join("")}</div>` : ""; }).join("") + (!S.allMat && l.length > 60 ? `<p class="nr">${lk(`Show all ${l.length}`, "all-mat")}</p>` : "") || `<p class="s nr">No matter matches. Try a shorter name.</p>`) + shutList(f);
  }

  /* ── One matter ── */
  const file = (f, words) => demo() || !HERE ? "" : `<a class="lnk" target="_blank" rel="noopener" href="/api/assets/${(place() + "/" + f).split("/").filter(Boolean).map(encodeURIComponent).join("/")}">${words}${ic("out")}</a>`;
  const TAB = {
    overview(m) {
      const hist = S.documents.filter((d) => d.matter === m.id).map((d) => ({ d: d.day, w: d.title, s: d.draft ? "Our draft" : [cap(d.kind || ""), d.from ? "from " + plain(d.from).replace(/^from /i, "") : ""].filter(Boolean).join(" ") })).concat(S.tasks.filter((t) => t.matter === m.id && t.done).map((t) => ({ d: t.on, w: t.text, s: "Done by " + first(t.by) })), S.deadlines.filter((d) => d.matter === m.id && d.status !== "dismissed").map((d) => ({ d: d.day, w: d.what, s: `${ty(d)[1]}. ${d.done ? (paperish(d) ? "Filed" : "Done") : missed(d) && okd(d) ? undone(d) : okd(d) ? "Confirmed" : "Needs your OK"}${d.newer ? `. A newer paper gives ${sh(d.newer.day)}` : ""}`, id: d.id, ok: okd(d) }))).filter((h) => h.d).sort((a, b) => a.d.localeCompare(b.d));
      const past = hist.filter((h) => h.d <= today()), from = Math.max(0, past.length - 8), l = hist.slice(S.allHist ? 0 : from), ts = S.tasks.filter((t) => t.matter === m.id && !t.done).sort((a, b) => String(a.due || "9").localeCompare(String(b.due || "9")));
      return `<div class="cols"><section class="pn"><h2>The case so far</h2>${!S.allHist && from ? `<p>${lk(`Show ${pl(from, "earlier entry", "earlier entries")}`, "all-hist")}</p>` : ""}<ol class="tl">${l.map((h, i) => `${h.d > today() && (!i || l[i - 1].d <= today()) ? '<li class="nowl"><span>Today</span></li>' : ""}<li class="${h.d > today() ? "fu" : ""} ${h.id && !h.ok ? "ask" : ""}"><span>${sh(h.d)}</span><div>${h.id ? lk(e(h.w), "date", h.id) : `<b>${e(h.w)}</b>`}<small>${e(h.s)}</small></div></li>`).join("") || '<li><span></span><small>Papers and dates show here as they come in.</small></li>'}</ol></section>
<div class="g"><section class="pn"><h2>To do</h2><div class="ls">${ts.map((t) => task(t, 1)).join("") || '<p class="s nr">Nothing to do.</p>'}</div>${w(`<form class="addt" id="add-task"><input data-k="task" maxlength="160" aria-label="A new task" placeholder="Add a task" value="${esc(typed("task"))}"><button class="ib" aria-label="Add this task">${ic("plus")}</button></form>`)}</section><section class="pn"><h2>People</h2><div class="ls">${(m.team && m.team.length ? m.team.map((p) => ({ n: p.name, s: cap(p.role) })) : [{ n: m.lawyer, s: "Responsible lawyer" }]).concat(m.people.filter((p) => p.role !== "our counsel").map((p) => ({ n: p.name, s: [ROLES[p.role], p.org].filter(Boolean).join(", "), m: p.email }))).map((p) => `<div class="pr st pp"><b>${e(p.n)}</b><small>${e(p.s)}${p.m ? `<br>${e(p.m)}` : ""}</small></div>`).join("")}</div></section></div></div>`;
    },
    messages(m) {
      const all = S.messages.filter((x) => x.matter === m.id), l = all.filter((x) => !S.via || x.via === S.via), c = clientOf(m), u = m.update, k = "update:" + m.id, text = typed(k, u && u.text);
      return `<div class="cols"><section class="pn"><div class="sp"><h2>Every email, call and text</h2>${w(btn("Log a call", "new", "call", "sm q", "phone"))}</div>${all.length ? `<div class="fl kd" role="group" aria-label="Kind">${["", "email", "call", "text", "court"].filter((v) => !v || all.some((x) => x.via === v)).map((v) => `<button type="button" ${attrs("via", v)} aria-pressed="${S.via === v}">${v ? (v === "court" ? "Court" : VIA[v][1] + "s") : "All"}</button>`).join("")}</div>` : ""}<div class="ls">${l.slice(0, S.allMsg ? l.length : 20).map((x) => `<div class="pr st"><span class="av" role="img" aria-label="${VIA[x.via][1]}">${ic(VIA[x.via][0])}</span><span><b>${e(x.text)}</b><small>${e(x.who)}, ${sh(localDay(x.at))}</small></span>${reply(x)}</div>`).join("") || `<p class="s nr">${all.length ? "Nothing of this kind yet." : "Emails, calls and texts about this matter show here."}</p>`}</div>${!S.allMsg && l.length > 20 ? `<p class="up">${lk(`Show ${l.length - 20} older`, "all-msg")}</p>` : ""}</section>
<section class="pn"><h2>Update ${e(c.name)}</h2>${u && u.status === "asked" ? `${yes(demo() ? "Approved. In the example nothing is sent." : "In the chat for your OK")}<div class="two up">${w(btn("Take it back", "update-back", m.id, "q"))}</div>` : `${u && u.status === "sent" ? `<p class="s up0">Last sent ${sh(localDay(u.on))}.</p>` : ""}${area(k, u && u.status !== "sent" ? u.text : "", "Update to " + plain(c.name), Math.min(12, text.split("\n").length + 4))}<div class="two">${w(btn("Approve and send", "update-send", m.id, "pri", "send") + btn("Draft it for me", "update-draft", m.id, "q"))}</div>`}</section></div>`;
    },
    papers(m) {
      const l = S.documents.filter((d) => d.matter === m.id).sort((a, b) => b.day.localeCompare(a.day)), n = l.filter((d) => d.review && !d.reviewed).length;
      return `<section class="pn"><h2>${n ? nw(n, "paper") + " to review" : l.length ? "Every paper is reviewed" : "No papers yet"}</h2>${w(`<p>${btn("Add papers", "new", "papers", "sm q", "file")}</p>`)}<div class="ls">${l.map((d) => `<div class="pr st dc"><span><b>${e(d.title)}</b><small>${e([d.draft ? "Our draft" : d.from ? "From " + d.from.replace(/^from /i, "") : d.kind, sh(d.day), d.gone ? "no longer in the folder" : ""].filter(Boolean).join(", "))}</small></span><span class="two">${d.gone ? "" : file(d.file, "Open")}${d.review && !d.reviewed ? w(btn("Reviewed", "reviewed", d.id, "sm q", "check")) : `<em>${d.reviewed ? "Reviewed" : "On file"}</em>`}</span></div>`).join("") || `<p class="s nr">Add a paper here, or connect where they are kept.</p>`}</div></section>`;
    },
    money(m) {
      const f = fee(m), h = hours(m.id), c = clientOf(m), log = w(btn("Log time", "new", "time", "pri", "clock"));
      if (f.kind === "outcome") return `<section class="pn"><h2>Paid from the outcome</h2><p class="s">${e(c.name)} pays a share if the case succeeds, so there are no invoices. ${cap(pl(h, "hour"))} recorded so far.</p><div class="two up">${log}</div></section>`;
      const box = (n, v, s, bad) => `<div><span>${n}</span>${v == null ? "<b>Not set</b>" : amount(cents(v))}<small class="${bad ? "od" : ""}">${s}</small></div>`, od = overdue(m);
      return `<section class="mny">${box("In trust", f.trust, f.trust < 0 ? "Below zero, check the books" : isLow(m) ? "Ask for a top-up" : "Held for the client", f.trust < 0)}${box("To bill", f.rate || f.rates ? bill(m) : null, `${pl(h, "hour")}${noRate(m).length ? `. No rate for ${esc(some(noRate(m)))}` : mixed(m) ? " at each person's rate" : f.rate ? " at " + cents(f.rate) : ""}`, noRate(m).length)}${box("Unpaid", f.unpaid, od ? pl(od, "day") + " late" : f.unpaid ? (f.dueOn ? "Due " + sh(f.dueOn) : "Not late") : "Nothing owed", od)}${box("Paid", f.paid, "This year")}</section><div class="two up">${log}${m.invoice ? yes("The invoice is in the chat for your OK") + w(btn("Take it back", "invoice-back", m.id, "q")) : h && (f.rate || f.rates) && !noRate(m).length ? w(btn("Draft the invoice", "invoice", m.id, "q")) : ""}</div>${f.trust == null && !demo() ? `<p class="s up">${w(lk("Add our billing list", "setup-money"))}</p>` : ""}`;
    },
  };
  const reply = (x) => x.status === "open" ? `<span class="two">${w(btn("Reply", "reply", x.id, "sm") + btn("Answered", "answered", x.id, "sm q"))}</span>` : x.status === "asked" && !demo() ? `<span class="two"><em>In the chat</em>${w(btn("Take it back", "reply-back", x.id, "sm q"))}</span>` : `<em>${x.status ? "Answered" : ""}</em>`;
  function inquiry(q) {
    const h = hits(q), c = q.conflict, k = "reply:" + q.id, done = !["new", "drafted", "asked"].includes(q.status), text = typed(k, q.draft);
    const what = (x) => { if (x.inquiry) return x.as === "wrote" ? `${e(x.name)} also wrote to the firm` : `${e(x.name)}, who also wrote to the firm, names them`; const m = matterOf(x.matter); return x.as ? `${e(x.name)} is ${{ client: "the client", "opposing party": "the other side", "opposing counsel": "the other side's lawyer" }[x.as] || "named"} in ${e(m.name)}` : `${e(x.name)} is named in ${e(m.name)}`; };
    return `<section class="pn rq"><h2>${e(q.who)}</h2><p class="msg">${e(q.text)}</p>${q.email ? `<p class="s">${e(q.email)}</p>` : ""}${c ? `<div class="cf ${h ? "bad" : "good"}">${ic(h ? "alert" : "check")}<div>${h ? h.slice(0, 5).map((x) => `<b>${what(x)}</b>`).join("") + (h.length > 5 ? `<b>And ${h.length - 5} more</b>` : "") : `<b>${c.hits.length ? `Cleared by ${e(c.cleared.by)}, ${low(ago(c.cleared.on))}` : "No match found"}</b>`}<small>Searched ${searched(c.searched)}.${unread(c.searched)} Checked ${low(ago(c.on))}.</small>${h ? `<div class="two">${w(btn("No conflict, clear it", "clear", q.id, "sm"))}${h[0].inquiry ? (Q1(h[0].inquiry) ? btn("Open " + e(h[0].name), "inquiry", h[0].inquiry, "sm q") : "") : btn("Open " + esc(mshort(h[0].matter)), "matter", h[0].matter, "sm q")}</div>` : ""}</div></div>` : ""}
${done ? `${yes(q.status === "elsewhere" ? "Marked answered" : "Answered")}<div class="two">${w(btn("Open a matter for " + esc(first(q.who)), "from-inquiry", q.id, "pri", "plus"))}</div>` : q.status === "asked" ? `${yes(demo() ? "Approved. In the example nothing is sent." : "In the chat for your OK")}<div class="two">${w(btn("Take it back", "inquiry-back", q.id, "q"))}</div>` : h ? '<p class="s">Clear the name first, then you can reply.</p>' : `${area(k, q.draft, "Reply to " + plain(q.who), Math.max(7, Math.min(14, text.split("\n").length + 2)))}<div class="two">${w(btn("Approve and send", "inquiry-send", q.id, "pri", "send") + btn(q.draft ? "Decline politely" : "Draft it for me", q.draft ? "decline" : "inquiry-draft", q.id, "q") + btn("Answered elsewhere", "elsewhere", q.id, "q"))}</div>`}</section>`;
  }

  /* ── Sheets ── */
  function why(d) {
    if (d.added) return `Added by ${e(d.added.by)}.`;
    if (d.hand) return `Changed by ${e(d.hand.by)}, ${sh(d.hand.on)}. The paper gives ${full(d.hand.was)}.`;
    if (d.rule && d.served) return `${e(d.how)} Check it against your court's rules.`;
    const shut1 = holiday(d.day) || (wday(d.day) > 4 ? "a weekend" : "");
    return `This date is written in the ${low(e(d.source.label))}.${shut1 ? ` It falls on ${shut1}, when courts are usually closed.` : ""} Check it against your court's rules.`;
  }
  /** The same lawyer in two courts on one day. */
  const sameDay = (d) => { if (!isCourt(d)) return ""; const l = live().filter((x) => x !== d && x.day === d.day && isCourt(x) && plain(matterOf(x.matter).lawyer) === plain(matterOf(d.matter).lawyer)); return l.length ? `<p class="how"><b>${e(first(matterOf(d.matter).lawyer))} also has ${esc(some(l.map((x) => `${mshort(x.matter)}, ${low(plain(x.what))}${x.time ? " at " + hm(x.time) : ""}`)))} that day.</b></p>` : ""; };
  function count(d) {
    if (!(d.rule && d.served) || d.hand) return ""; const N = gap(d.served.day, d.day), g = Math.max(0, Math.min(N, gap(d.served.day, today()))); if (N > 90) return "";
    return `<div class="cnt" role="img" aria-label="${N} days from ${sh(d.served.day)} to ${sh(d.day)}, ${g} passed"><div class="tk">${Array.from({ length: N }, (_, i) => `<i class="${i < g ? "p" : ""}"></i>`).join("")}</div><div class="ends"><span>Served<b>${sh(d.served.day)}</b></span><span>${N} days<b>${N - g} left</b></span><span>Due<b>${sh(d.day)}</b></span></div></div>`;
  }
  function paper(d) {
    if (!d.source) return ""; const m = matterOf(d.matter), a = (demo() ? PAPERS[d.id] : S.around[d.id]) || { before: [], after: [] }, cp = a.cap || (a.mail ? null : { court: m.court, name: m.name, no: m.caseNo });
    const p = (l) => l.map((x) => `<p>${e(x)}</p>`).join("");
    return `<article class="paper" aria-label="${e(d.source.label)}">${a.mail ? `<div class="cap mail"><p><b>${e(a.mail.from)}</b></p>${a.mail.to ? `<p>To ${e(a.mail.to)}</p>` : ""}</div>` : `<div class="cap">${cp.court ? `<p>${e(cp.court)}</p>` : ""}<div><span>${e(cp.name).replace(/ v\.? /, "<br>v.<br>")}</span>${cp.no ? `<span>Case ${e(cp.no)}</span>` : ""}</div></div>`}<h3>${e(d.source.label)}</h3>${p(a.before)}<p><mark>${esc(d.source.quote)}</mark></p>${p(a.after)}<footer><span>${d.source.page ? "Page " + d.source.page : ""}</span>${d.gone ? "<span>No longer in its folder</span>" : file(d.source.file, "Open the original")}</footer></article>`;
  }
  const staff = () => [...new Set(open().flatMap((m) => [m.lawyer, ...(m.team || []).map((t) => t.name)]).map(plain).filter(Boolean))];
  const NEWS = [["papers", "Papers"], ["time", "Time"], ["call", "Call"], ["date", "Date"], ["matter", "Matter"], ["inquiry", "Inquiry"]];
  const SH = {
    date(id) {
      const d = S.deadlines.find((x) => x.id === id); if (!d) return "<h2>This date is not here any more</h2>"; const m = matterOf(d.matter);
      const doing = d.status === "dismissed" ? w(btn("Bring it back", "restore", d.id, "pri", "undo")) : S.dating === d.id ? `<form class="g" id="day-form" data-id="${esc(d.id)}">${field("day", "New date", "date", d.day)}<div class="two">${btn("Save this date", "", "", "pri")}${btn("Cancel", "dating", "", "q")}</div></form>` : `<div class="act">${confirmBit(d)}<div class="two">${w(btn("Change date", "dating", d.id, "q") + (d.done || d.calendar === "asked" ? "" : btn(okd(d) ? "Called off" : "Not a deadline", "dismiss", d.id, "q")))}</div></div>`;
      return `<div class="side"><p class="when">${d.status === "dismissed" ? (d.confirmedBy ? "Called off" : "Not a deadline") : left(d.day)}</p><p class="date">${mDay(d.day)}</p><h2>${e(d.what)}</h2><p class="s">${lk(e(m.name), "matter", m.id)}</p><p class="fnd"><span class="ty">${ic(ty(d)[0])}${ty(d)[1]}</span><span>${d.added ? "" : e([d.from, d.found ? sh(localDay(d.found)) : ""].filter(Boolean).join(", "))}</span></p>${count(d)}<p class="how">${why(d)}</p>${sameDay(d)}${gone(d)}${newer(d)}${doing}</div>${paper(d)}`;
    },
    day(k) {
      const l = k === "later" ? later() : k === "passed" ? passed() : k === "weekend" ? wknd() : onDay(k);
      return `<h2>${k === "later" ? "Later" : k === "passed" ? "Late or waiting for you" : k === "weekend" ? "This weekend" : full(k)}</h2><div class="ls">${l.map((d) => `<button type="button" class="pr" ${attrs("date", d.id)}><span><b>${e(d.what)}</b><small>${esc(mshort(d.matter))}${d.day === k ? "" : ", " + sh(d.day)}${d.time ? ", " + hm(d.time) : ""}</small></span><em class="${missed(d) ? "od" : ""}">${!okd(d) ? "Confirm" : missed(d) ? undone(d) : "Confirmed"}</em></button>`).join("")}</div>`;
    },
    todo() {
      const t = todo(), g = [["Now", t.filter((x) => x.due && x.due <= today())], ["Next", t.filter((x) => !x.due || x.due > today())], ["Done", S.tasks.filter((x) => x.done && x.on >= add(today(), -7))]];
      return `<h2>To do</h2>${g.filter((x) => x[1].length).map((x) => `<div><h3>${x[0]}</h3><div class="ls">${x[1].map((y) => task(y)).join("")}</div></div>`).join("") || '<p class="s">Nothing to do. Add a task from its matter.</p>'}`;
    },
    answer() {
      const a = msgs();
      return `<h2>To answer</h2>${a.length ? `<div><h3>Messages</h3><div class="ls">${a.map((x) => `<div class="pr st"><button type="button" ${attrs("messages", x.matter)}><b>${e(x.text)}</b><small>${e(x.who)}, ${esc(mshort(x.matter))}</small></button>${reply(x)}</div>`).join("")}</div></div>` : ""}${inq().length ? `<div><h3>New inquiries</h3><div class="ls">${inq().map((q) => `<button type="button" class="pr" ${attrs("inquiry", q.id)}><span><b>${e(q.who)}</b><small>${e(q.topic || q.text)}</small></span>${ic("next")}</button>`).join("")}</div></div>` : ""}${a.length || inq().length ? "" : '<p class="s">Everyone has an answer.</p>'}`;
    },
    papers() {
      const a = paps();
      return `<h2>To review</h2>${[["Our drafts", a.filter((x) => x.draft)], ["New papers", a.filter((x) => !x.draft)]].filter((g) => g[1].length).map((g) => `<div><h3>${g[0]}</h3><div class="ls">${g[1].map((x) => `<div class="pr st"><button type="button" ${attrs("papers", x.matter)}><b>${e(x.title)}</b><small>${esc(mshort(x.matter))}, ${sh(x.day)}</small></button>${w(btn("Reviewed", "reviewed", x.id, "sm q"))}</div>`).join("")}</div></div>`).join("") || '<p class="s">Every paper is reviewed.</p>'}`;
    },
    review() {
      const r = reviewed();
      return `<h2>Monday review</h2><div class="ls">${checks().map((c) => `<button type="button" class="pr" ${c[3] ? attrs(c[3], c[4]) : "disabled"}><span class="fl2 ${c[2] ? "w" : ""}">${ic(c[2] ? "alert" : "check")}</span><span><b>${c[0]}</b><small>${c[1]}</small></span>${c[3] ? ic("next") : ""}</button>`).join("")}</div>${r ? yes(`Reviewed by ${e(r.by)}, ${low(ago(r.on))}`) : w(btn("Mark reviewed", "review", "", "pri", "check"))}`;
    },
    read() {
      const on = ["mail", "files", "cal"].map(B.group).filter(B.groupOn).map((g) => B.name(g.ids.find((id) => B.state(id) === "on"))).concat(added());
      return `<h2>What was read</h2><p class="s">${readLine()}</p><ul class="rl">${S.lines.map((l) => `<li>${ic("check")}<span>${e(l)}</span></li>`).join("")}${S.unread.map((u) => `<li class="bad">${ic("alert")}<span><b>${e(u.label)}</b><small>${e(u.why)}</small>${u.file ? file(u.file, "Open it") : ""}</span></li>`).join("")}</ul>${on.length && !demo() ? `<p class="s">Connected: ${esc(some(on))}.</p>` : ""}${chips() || addConn() ? `<div class="two">${chips()}${addConn("btn q")}</div>` : ""}<p class="s">Nothing is sent or added to a calendar without your OK.</p>${B.canRun() ? btn(S.running ? "Updating" : "Update now", "run", "", "pri", "refresh", S.running ? "disabled" : "") : ""}`;
    },
    next() { const m = matterOf(S.mid); return `<h2>Next step</h2><form class="g" id="next-form">${area("next:" + m.id, plain(m.next), "Next step", 3)}${btn("Save", "", "", "pri", "check")}</form>`; },
    new(k) {
      k = k || "time"; const ms = S.matters.filter((m) => m.status !== "closed" || (S.page === "matter" && m.id === S.mid)), sel = typed("n-matter", S.page === "matter" ? S.mid : ""), pick = `<label class="fld">Matter<select data-k="n-matter">${ms.map((m) => `<option value="${esc(m.id)}" ${m.id === sel ? "selected" : ""}>${esc(mshort(m))}</option>`).join("")}</select></label>`;
      const law = `<label class="fld">Lawyer<input data-k="n-lawyer" list="lawyers" value="${esc(typed("n-lawyer", lawyers().length === 1 ? lawyers()[0] : ""))}" required><datalist id="lawyers">${lawyers().map((l) => `<option value="${esc(l)}">`).join("")}</datalist></label>`;
      const f = { time: pick + field("n-a", "What you did", "text", "", 'maxlength="160"') + `<div class="pair">${field("n-hours", "Hours", "number", "0.5", 'min="0.1" max="24" step="any"')}${field("n-on", "Day", "date", today(), `max="${today()}"`)}</div>` + `<label class="fld">Who did it<input data-k="n-who" list="people" maxlength="60" placeholder="You" value="${esc(typed("n-who"))}"><datalist id="people">${staff().map((l) => `<option value="${esc(l)}">`).join("")}</datalist></label>`, call: pick + field("n-a", "Who it was with", "text", "", 'maxlength="80"') + field("n-b", "What it was about", "text", "", 'maxlength="160"'), date: pick + field("n-a", "What is due", "text", "", 'maxlength="120"') + field("n-day", "Date", "date", "") + `<label class="fld">Type<select data-k="n-kind">${["filing", "hearing", "mediation", "discovery", "limitation", "other"].map((t) => `<option value="${t}" ${typed("n-kind") === t ? "selected" : ""}>${TY[t][1]}</option>`).join("")}</select></label>`, matter: field("n-a", "Client", "text", "", 'maxlength="60"') + field("n-b", "Other side, if there is one", "text", "", 'maxlength="60"').replace(" required", "") + law, inquiry: field("n-a", "Name", "text", "", 'maxlength="80"') + field("n-b", "What they need", "text", "", 'maxlength="300"') + field("n-email", "Email, if you have it", "email", "", 'maxlength="120"').replace(" required", "") }[k];
      const none = !ms.length && k !== "matter" && k !== "inquiry";
      if (k === "papers") return addHead(k) + papersIn(ms) + more();
      return `${addHead(k)}${none ? '<p class="s">Add a matter first.</p>' : `<form class="g" id="new-form" data-kind="${k}">${f}${demo() ? '<p class="s">This is the example. What you add here goes away when your own page starts.</p>' : ""}${btn("Save", "", "", "pri", "check")}${demo() && cab ? btn("Start my own page instead", "own", "", "q") : ""}</form>`}${more()}`;
    },
    ask() { return `<h2>Ask the Legal Assistant</h2><form id="ask-form" class="g">${area("ask", "", "Your question", 4).replace("<textarea", '<textarea placeholder="Ask about a matter, a date or a name" maxlength="2000"')}${btn("Ask", "", "", "pri", "send")}</form><div class="g ideas">${ideas().map((x) => btn(esc(x), "idea", x, "q")).join("")}</div>`; },
  };
  const addHead = (k) => `<h2>Add something</h2><div class="fl" role="group" aria-label="What to add">${NEWS.map((x) => `<button type="button" ${attrs("new", x[0])} aria-pressed="${k === x[0]}">${x[1]}</button>`).join("")}</div>`;
  /** Papers from the lawyer's own computer: where they go, and what happened to each. */
  const whereTo = () => { const k = typed("p-to", S.page === "matter" ? S.mid : S.page === "inquiries" ? "inquiries" : ""); return k === "inquiries" || S.matters.some((m) => m.id === k) ? k : ""; };
  function papersIn(ms) {
    if (demo()) return `<p class="s">This is the example. Start your own page, then add your papers there.</p>${cab ? btn("Start my own page", "own", "", "pri") : ""}`;
    const to = whereTo(), l = S.sent || [], ok = l.filter((x) => x.ok).length, opt = (v, t) => `<option value="${esc(v)}" ${v === to ? "selected" : ""}>${t}</option>`;
    return `<div class="g"><label class="fld">Where they belong<select data-k="p-to" ${S.sending ? "disabled" : ""}>${opt("", "The Legal Assistant sorts them")}${ms.map((m) => opt(m.id, esc(mshort(m)))).join("")}${opt("inquiries", "New inquiries")}</select></label><input type="file" id="paper-in" multiple hidden accept=".pdf,.eml,.txt,.md,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg">${btn(S.sending ? "Adding" : ok ? "Choose more files" : "Choose files", "paper-pick", "", ok ? "q" : "pri", "file", S.sending ? "disabled" : "")}<p class="s">Court notices, filings, emails and your matter list, up to 25 MB each. A deadline can be read from a PDF, a saved email (.eml) or a text file. They are kept in this cabinet's ${to === "inquiries" ? "inquiries" : to ? `matters/${esc(to)}` : "matters"} folder.</p></div>${l.length ? `<div class="ls" role="status">${l.map((x) => `<div class="pr st"><span><b>${esc(x.name)}</b><small class="${x.bad ? "od" : ""}">${esc(x.bad || (x.ok ? x.same ? "Already here" : "Added" : "Adding"))}</small></span></div>`).join("")}</div>` : ""}${ok && !S.sending ? (B.canRun() ? `<p class="s">${S.running ? "An update is running. Press Update now again when it ends, so these are read too." : "The Legal Assistant reads them at the next update."}</p>${btn(S.running ? "Updating" : "Update now", "run", "", "pri", "refresh", S.running ? "disabled" : "")}` : `<p class="s">The Legal Assistant reads them at the next update.</p>`) : ""}`;
  }
  const PART = 2 * 1024 * 1024, b64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => { const s = String(r.result); ok(s.slice(s.indexOf(",") + 1)); }; r.onerror = no; r.readAsDataURL(blob); });
  async function addPapers(files) {
    if (viewer() || demo() || !cab || S.sending || !files.length) return;
    const to = whereTo(), l = files.map((f) => ({ name: f.name, f })); S.sending = true; S.sent = l.concat(S.sent || []); const show = () => { if (S.sheet && S.sheet[1] === "papers") drawSheet(); }; show();
    for (const x of l) {
      const f = x.f, parts = Math.ceil(f.size / PART), id = (Math.random().toString(36).slice(2) + "00000000").slice(0, 10) + Date.now().toString(36); let j = null; delete x.f;
      if (!f.size) x.bad = "This file is empty"; else if (f.size > 25 * 1024 * 1024) x.bad = "Over 25 MB, so it was not added";
      else try { for (let i = 0; i < parts; i++) { j = await call("paper", { upload: id, part: i, parts, size: f.size, name: f.name, where: to, data: await b64(f.slice(i * PART, (i + 1) * PART)) }, (why) => { x.bad = why; }); if (!j) break; } } catch (e) { j = null; }
      if (j) { x.ok = true; x.same = j.same; } else if (!x.bad) x.bad = "It could not be read. Try again";
      show();
    }
    S.sending = false; show(); const n = l.filter((x) => x.ok).length; if (n) say(`${pl(n, "paper")} added.`);
  }
  document.addEventListener("change", (x) => { if (x.target.id === "paper-in") { const l = [...x.target.files]; x.target.value = ""; addPapers(l); } else if (x.target.dataset.k === "p-to") { keep("p-to", x.target.value); drawSheet(); } });
  /** Under the things a lawyer adds: a page of their own, and another app to read. */
  const more = () => {
    const line = (at, icon, name, words) => `<button type="button" class="pr" ${at} aria-haspopup="dialog"><span class="av">${ic(icon)}</span><span><b>${name}</b><small>${words}</small></span>${ic("next")}</button>`;
    const l = (mayTool() ? line('data-cft="open"', "grid", "Add a tool", "Describe a page you need, and it is built for you") : "") + (addConn() ? line('data-cxn="open"', "plug", "Add a connection", "Another app for the Legal Assistant to read") : "");
    return l && `<div><h3>For this page</h3><div class="ls">${l}</div></div>`;
  };
  const ideas = () => { const d = need()[0] || live()[0], c = live().find(isCourt); return ["What is due on each matter in the next 30 days?", d ? `Draft the ${low(plain(d.what))} in ${mshort(d.matter)}` : "Look for deadlines in every matter's files", c ? `Gather the papers for the ${low(plain(c.what))} in ${mshort(c.matter)}` : "Which matters have been quiet for 10 days?"]; };

  /* ── The sheet: one spring with no bounce drives it, so it can be caught, thrown or turned round at any moment. p: 0 open, 1 away.
     It slides in from its edge and leaves faster and less far than it came; with reduced motion it only fades ── */
  const calm = matchMedia("(prefers-reduced-motion:reduce)"), phone = matchMedia("(max-width:719px)"), D = $("sheet");
  const sp = { p: 1, v: 0, to: 1, raf: 0 }; let closing = false, far = 40, pressed = null, back = null, toHead = false;
  function paintSheet() {
    const p = sp.p, s = D.style;
    if (calm.matches) { s.opacity = 1 - Math.min(1, p); s.transform = "none"; }
    else if (phone.matches) { s.opacity = 1; s.transform = `translateY(${p * 100}%)`; }
    else { s.opacity = Math.min(1, Math.max(0, 1 - p)); s.transform = p ? `translateX(${p * far}px)` : "none"; }
    s.setProperty("--dim", Math.max(0, 1 - p));
  }
  function spring(to, v) {
    sp.to = to; if (v != null) sp.v = v; cancelAnimationFrame(sp.raf); const om = 2 * Math.PI / (to === 0 ? .36 : phone.matches && !calm.matches ? .24 : .14); let t = performance.now();
    const end = () => { sp.p = to; sp.v = 0; paintSheet(); if (to === 1 && D.open) { closing = false; D.close(); } };
    if (document.hidden) return end();
    const f = (n) => { const dt = Math.min(.032, (n - t) / 1e3) / 4; t = n; for (let i = 0; i < 4; i++) { sp.v += (-om * om * (sp.p - to) - 2 * om * sp.v) * dt; sp.p += sp.v * dt; } if (Math.abs(sp.p - to) < .002 && Math.abs(sp.v) < .02) return end(); paintSheet(); sp.raf = requestAnimationFrame(f); };
    sp.raf = requestAnimationFrame(f);
  }
  const shut = (v) => { if (!D.open) return; closing = true; if (sp.p < .02) far = 12; S.sheet = null; S.dating = ""; spring(1, v); };
  function sheet(k, id) {
    S.sheet = [k, id]; closing = false; if (!D.open) $("sheet-body")._html = null; drawSheet();
    if (!D.open) { sp.p = 1; sp.v = 0; far = 40; back = pressed; toHead = false; paintSheet(); D.showModal(); D.scrollTop = 0; }
    if (sp.to !== 0 || sp.p !== 0) spring(0);
    if (k === "date" && !demo() && cab && !S.around[id]) { S.around[id] = { before: [], after: [] }; call("source", { id }).then((j) => { if (j) { S.around[id] = j; drawSheet(); } }); }
  }
  const drawSheet = () => { if (!S.sheet) return; requestAnimationFrame(fades); put($("sheet-body"), `<button type="button" class="ib cx" data-act="close" aria-label="Close">${ic("x")}</button>${SH[S.sheet[0]](S.sheet[1])}`); const h = $("sheet-body").querySelector("h2"); if (h) h.id = "sheet-name"; };
  /** The control on the page that does the same thing, after the page was drawn again. */
  const again = (k) => k && [...document.querySelectorAll(".main [data-act]")].find((x) => x.dataset.act === k[0] && keyOf(x) === k[1]), keyOf = (x) => x.dataset.day || x.dataset.id || x.dataset.page || x.dataset.law || "";
  {
    let g = null;
    D.addEventListener("pointerdown", (x) => { if (!phone.matches || !x.target.closest(".grab")) return; D.setPointerCapture(x.pointerId); cancelAnimationFrame(sp.raf); g = { y: x.clientY, p: sp.p, h: D.offsetHeight, l: [[x.timeStamp, x.clientY]] }; });
    D.addEventListener("pointermove", (x) => { if (!g) return; let y = x.clientY - g.y + g.p * g.h; if (y < 0) y = -(-y * g.h * .55) / (g.h + .55 * -y); sp.p = y / g.h; g.l.push([x.timeStamp, x.clientY]); if (g.l.length > 5) g.l.shift(); paintSheet(); });
    const up = () => { if (!g) return; const a = g.l[0], b = g.l[g.l.length - 1], v = b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) * 1e3 : 0, h = g.h, land = sp.p * h + v / 1e3 * 99; g = null; if (land > h * .4) shut(v / h); else spring(0, v / h); };
    D.addEventListener("pointerup", up); D.addEventListener("pointercancel", up);
    D.addEventListener("click", (x) => { const r = D.getBoundingClientRect(); if (x.target === D && (x.clientX < r.left || x.clientX > r.right || x.clientY < r.top || x.clientY > r.bottom)) shut(); });
    D.addEventListener("cancel", (x) => { x.preventDefault(); shut(); }); D.addEventListener("close", () => { S.sheet = null; closing = false; document.body.append($("toast")); if (toHead) heading(); else if (!document.activeElement || document.activeElement === document.body) { const b = again(back); if (b) b.focus({ preventScroll: true }); else heading(); } toHead = false; });
  }

  /* ── The strip, example or own, and Update now (family-b.js) ── */
  const TABS = [["today", "Today"], ["matters", "Matters"], ["calendar", "Calendar"], ["inquiries", "Inquiries"], ["money", "Money"]];
  const CONNECT = [{ key: "mail", ids: ["gmail", "outlook"] }, { key: "cal", ids: ["google-calendar", "outlook-calendar"] }, { key: "files", ids: ["google-drive", "dropbox", "sharepoint"] }];
  const NAMES = { gmail: "Gmail", outlook: "Outlook", "google-calendar": "Google Calendar", "outlook-calendar": "Outlook Calendar", "google-drive": "Google Drive", dropbox: "Dropbox", sharepoint: "SharePoint" };
  const B = window.FamilyB({
    S, cab: () => cab, app: () => APP, role: () => ROLE, page: () => TOOLS.on() ? "" : S.page === "matter" ? "matters" : S.page, render: () => render(), say, tabs: TABS, preferNames: true,
    ownKey: "legal-own@1", job: "read-new-filings", needs: [],
    connect: CONNECT, names: NAMES,
    add: () => ({ paint: ADD.paint, button: (kind) => kind === "mini" || !addable() ? "" : ADD.button(kind) }), // once the strip is closed, it is under Add in the bar
    exampleName: () => plain(S.firm), exampleWords: "a made-up law firm.", load: () => load(),
    readingWhenEmpty: () => !S.matters.length && !S.inquiries.length,
    reading: { title: "Reading your court mail and filings", lead: "Deadlines, matters and new inquiries from what you connected. A few minutes. You don't need to do anything." },
  });

  /* ── Add a connection (family-add.js), and Add a tool (family-tools.js): a page the lawyers describe and the Legal Assistant
     builds in firm/tools/. A tool lies on one sheet of this page's glass and is drawn from its type, figures, fields and
     buttons: --tl-... in index.html, and TOOL_CSS for what those do not cover ── */
  const ADD = window.FamilyAdd({
    cab: () => HERE ? cab : null, role: () => ROLE, conns: () => S.conns, declared: CONNECT.flatMap((g) => g.ids), name: (id) => NAMES[id] || "", connect: (id) => B.connect(id), render: () => render(),
    lead: "The Legal Assistant reads what you add here every weekday morning, for news about your matters. It only reads.",
  });
  const TICK = (c) => `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23${c}' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 6 9 17l-5-5'/%3E%3C/svg%3E")`;
  const TOOL_CSS = "body{padding:28px 30px}body>:last-child{margin-bottom:0}h2,h3{margin:30px 0 12px;line-height:1.2}small,.muted{font-size:13.5px}.row{gap:14px}.row>label{flex-basis:230px}label{color:var(--muted);font-weight:400;font-size:14px}label :is(input,select,textarea){margin-top:6px}input:not([type=checkbox],[type=radio],[type=range]),select,textarea{padding-inline:16px}select{padding-inline-end:36px;text-overflow:ellipsis}input,select{font-size:16px}" +
    ".stats{gap:16px;margin:4px 0 22px}.stat{padding:0;background:none;box-shadow:none}.stat small{font-size:14px}.stat b{font:500 38px/1.15 Lora,Georgia,serif;letter-spacing:-.025em}" +
    "th{font-size:13.5px}th,td{overflow-wrap:break-word}.scroll,body>table{margin-inline:-12px;width:auto}body>table{width:calc(100% + 24px)}" +
    "button{transition:transform .15s ease-out,background-color .15s,filter .15s}button:not(.primary):hover,html[data-dark] button:not(.primary):hover{filter:none;background:light-dark(#fff,#ffffff30)}button.primary:hover{filter:brightness(1.1)}button:active{transform:none}button:not(:disabled):active{transform:scale(.96)}:focus-visible{outline-color:var(--text);outline-offset:3px}" +
    `input[type=checkbox]{appearance:none;width:24px;height:24px;margin:0 13px 0 0;border:1.5px solid var(--muted);border-radius:8px;background:center/15px no-repeat;vertical-align:-6px;cursor:pointer}input[type=checkbox]:checked{border-color:var(--text);background-color:var(--text);background-image:${TICK("fff")}}html[data-dark] input[type=checkbox]:checked{background-image:${TICK("0a1528")}}ul,ol{margin:0 0 16px;padding:0;list-style:none}li{padding:10px 0}li label{margin:0;color:var(--text);font-size:15px;font-weight:500}` +
    ".tag{padding:4px 11px}.warn,.bad{font-weight:600}@media(max-width:600px){body{padding:22px}.stat b{font-size:32px}h2,h3{margin-top:24px}th,td{padding-inline:7px}th:first-child,td:first-child{padding-inline-start:12px}th:last-child,td:last-child{padding-inline-end:12px}}@media(prefers-reduced-motion:reduce){button{transition:background-color .15s}button:not(:disabled):active{transform:none}}@media(forced-colors:active){input[type=checkbox]{appearance:auto}}";
  let asked = 0; // counts each page asked for, so an open tool steps aside even for the page it was opened from
  const TOOLS = window.FamilyTools({
    cab: () => HERE ? cab : null, role: () => ROLE, app: () => APP, agent: AGENT, who: "Legal Assistant", name: "Legal", render: () => render(), leave: () => offer(),
    dataFile: "firm/data/latest.json", exampleFile: "firm/sample.js",
    data: () => ({ example: demo(), data: JSON.parse(JSON.stringify(Object.assign({ firm: S.firm, updated: S.updated || "" }, ...LISTS.concat("reviews", "unread").map((k) => ({ [k]: S[k] })))).replace(/ ?\[DEMO\] ?/g, " ")) }),
    accent: ["--acc", "--on"], css: TOOL_CSS,
    page: { main: "#page", hide: "#page > *", box: ["wrap"], btn: "btn q", nav: "#pages [data-act=go]", at: () => [where(), asked, document.documentElement.classList.contains("first-read")].join(), head: (name, buttons) => `<div class="hd"><h1>${name}</h1><div class="row">${buttons}</div></div>` },
    ideas: [
      ["Settlement calculator", "A settlement calculator. I type the offer, our fee as a percent, the case costs and any liens, and it shows what the client would take home. I can put two offers side by side."],
      ["Hearing checklist", "A checklist for each hearing. I pick one of our court dates, tick off what we bring and prepare, and add lines of my own. It keeps a list for each date."],
      ["Matter budget", "A budget for a matter. I pick a matter and type how many hours we planned for each stage, and it shows the hours logged so far and what is left."]],
  });
  /** While the made-up firm plays as a film, the page stays as the film shows it. */
  const addable = () => !!cab && !(cab.film && demo()), mayTool = () => addable() && TOOLS.tabs("").includes('data-cft="open"');
  const addConn = (cls) => addable() && ADD.button("mini") ? `<button type="button" class="${cls || ""}" data-cxn="open" aria-haspopup="dialog">${ic("plug")}Add a connection</button>` : "";
  const added = () => ADD.picks().map((id) => (S.conns || []).find((c) => c.id === id)).filter((c) => c && c.state === "connected" && !c.problem).map((c) => c.name || c.id);
  // The sheet closes at once under a window of these two, so the keyboard returns to the button the sheet came from.
  addEventListener("click", (x) => { if (D.open && x.target.closest && x.target.closest("#sheet [data-cft],#sheet [data-cxn]")) { cancelAnimationFrame(sp.raf); S.sheet = null; closing = false; D.close(); } }, true);

  /* ── The top row stays one row beside Cabinet's own panels: each step folds a little more, and the first one that fits stays.
     Each tool has its tab in it; when they no longer fit, one Tools button holds them. A phone has its own row for the tabs ── */
  const BAR = document.querySelector(".bar"), FITS = ["", "ic", "ic snug", "ic snug fold", "ic snug fold bare"];
  function fitBar() {
    const nav = $("pages"), logo = $("firm"), all = addable() ? TOOLS.tabs("") && TOOLS.list().map((x) => `<button type="button" class="tool" data-cft="show" data-id="${esc(x.id)}" title="${esc(x.name)}"${(TOOLS.on() || {}).id === x.id ? ' aria-current="page"' : ""}><span>${esc(x.name)}</span></button>`).join("") : "";
    const key = [all, nav.firstChild && nav.innerText.length, BAR.clientWidth, $("runbox").offsetHeight, logo.textContent].join("|"); if (key === BAR._key && !!all === !!nav.querySelector("[data-cft]")) return;
    const a = document.activeElement, was = a && nav.contains(a) && a.dataset.cft && a.dataset.id, set = (h) => { nav.querySelectorAll("[data-cft]").forEach((x) => x.remove()); nav.insertAdjacentHTML("beforeend", h); };
    for (const f of FITS) {
      BAR.classList.remove("ic", "snug", "fold", "bare"); if (f) BAR.classList.add(...f.split(" ")); set(f.includes("fold") && all ? TOOLS.add("").replace("<button", `<button${TOOLS.on() ? ' aria-current="page"' : ""}`) : all);
      if (phone.matches || (nav.scrollWidth <= nav.clientWidth + 1 && BAR.scrollWidth <= BAR.clientWidth && logo.clientWidth >= Math.min(logo.scrollWidth, 150))) break;
    }
    BAR._key = [all, nav.innerText.length, BAR.clientWidth, $("runbox").offsetHeight, logo.textContent].join("|");
    if (was) { const b = [...nav.querySelectorAll("[data-cft]")].find((x) => x.dataset.id === was) || nav.querySelector("[data-cft]"); if (b) b.focus({ preventScroll: true }); }
  }
  /** A row that scrolls sideways fades at the edge where there is more of it. */
  const ROWS = "#pages,.fl,.tabs,.st-chips";
  function fade(el) { const n = el.scrollWidth - el.clientWidth, x = Math.abs(el.scrollLeft); el.dataset.more = n < 3 ? "" : (x > 2 ? "s" : "") + (x < n - 2 ? "e" : ""); }
  const fades = () => document.querySelectorAll(ROWS).forEach(fade);
  document.addEventListener("scroll", (x) => { if (x.target.matches && x.target.matches(ROWS)) fade(x.target); }, true);
  { const again = () => { if (S.loaded) { BAR._key = ""; fitBar(); fades(); } }; new ResizeObserver(again).observe(BAR); if (document.fonts && document.fonts.ready) document.fonts.ready.then(again); }

  /* ── Loading. A read that fails, or a file that is not a desk (half written, damaged), never turns the firm's page into
     the example or an empty desk: the last one loaded stays, with Try again ── */
  let version = 0, readFailed = false, hadDesk = false;
  function readDesk() {
    if (!cab) return Promise.resolve(null);
    const rows = (r) => Array.isArray(r) && r.every((x) => x && typeof x === "object" && !Array.isArray(x)); let tries = 0;
    const once = () => cab.files.read(APP + "/data/latest.json").then(JSON.parse, (x) => {
      if (x && (x.code === "not-found" || x.code === "no-file") && !hadDesk) return undefined;
      if (!x || x.code !== "too-big") throw x;
      // Past Cabinet's text limit the file is read through the app's own file route.
      return fetch("data/latest.json", { credentials: "same-origin", cache: "no-store" }).then((r) => { if (!r.ok) throw new Error("no desk"); return r.json(); });
    }).then((v) => { if (v === undefined) return null; if (!v || !(Array.isArray(v.matters) || Array.isArray(v.deadlines)) || LISTS.some((k) => v[k] !== undefined && !rows(v[k]))) throw new Error("not a desk"); return v; });
    const again = (x) => { if (++tries < 3) return new Promise((r) => setTimeout(r, 1200)).then(() => once().catch(again)); throw x; };
    return once().catch(again);
  }
  function load() {
    const v = ++version;
    return Promise.all([readDesk(), B.readJson("data/last-try.json"), B.readJson("data/reading.json")]).then(([l, lastTry, reading]) => {
      if (v !== version) return;
      readFailed = false; S.lastTry = lastTry && typeof lastTry === "object" ? lastTry : null; S.around = {};
      const ran = reading && reading.done && reading.startedAt ? new Date(reading.startedAt).toISOString() : "";
      if (!cab) useSample();
      else if (!l) { if (S.ownView) { S.sample = S.exampleData = false; S.updated = ran || null; apply({}); } else useSample(); }
      else {
        S.sample = false; S.exampleData = /\[DEMO\]/.test(l.firm || ""); SHOWN = null;
        if (!S.exampleData) B.goOwn(); else PAPERS = sample().papers;
        S.updated = S.exampleData ? null : ran || null;
        apply(S.ownView && S.exampleData ? {} : l); hadDesk = true;
      }
      if (!S.sample) S.lines = demo() ? sample().reading.lines : reading && Array.isArray(reading.lines) ? reading.lines : [];
      S.loaded = true; render();
    }, () => { if (v !== version) return; readFailed = true; S.loaded = true; S.sample = false; render(); });
  }

  /* ── Drawing. What is being typed or focused stays where it is ── */
  function put(el, html) {
    if (el._html === html) return; const a = document.activeElement, inside = a && el.contains(a), k = inside && a.dataset.k, did = inside && !k && [a.dataset.act, a.dataset.id || a.dataset.page || a.dataset.law || ""]; let s = null;
    if (k) try { s = [a.selectionStart, a.selectionEnd]; } catch (x) { }
    el.innerHTML = html; el._html = html;
    const b = k ? [...el.querySelectorAll("[data-k]")].find((x) => x.dataset.k === k) : did && did[0] ? [...el.querySelectorAll("[data-act]")].find((x) => x.dataset.act === did[0] && (x.dataset.id || x.dataset.page || x.dataset.law || "") === did[1]) : null;
    if (b) { b.focus({ preventScroll: true }); if (s && s[0] != null) try { b.setSelectionRange(s[0], s[1]); } catch (x) { } }
  }
  let seen = "";
  /* ── The example film (the last script in index.html). It plays the built-in example, however long ago one was saved, and its
     presses leave no step in the history. Once it has gone, for an update or the firm's own data, it does not come back ── */
  let playing = false, filmOver = false;
  const filmUp = () => !!(cab && cab.film && cab.film.state().showing), atStart = () => { Object.assign(S, { page: "today", mid: "", tab: "overview", sel: "", iid: "", law: "", via: "", found: null, allHist: false, allMsg: false, allMat: false }); offer(); shut(); try { history.replaceState({ y: 0 }, "", "#today"); sessionStorage.setItem(PLACE, "today"); } catch (x) { } };
  const FILM = {
    press: (el) => { playing = true; try { el.click(); } finally { playing = false; } },
    again: () => { atStart(); TXT = {}; keep("find", null); useSample(); render(); },
    start: () => { atStart(); B.goOwn(); return load().then(heading); },
  };
  /** Before the page is drawn: puts it at the film's start, or back at its own when the film ends. Gives whether it plays. */
  function filmOn() {
    if (!cab || !cab.film || !window.legalFilm || filmOver) return false;
    const on = demo() && !S.running && !readFailed, up = filmUp();
    if (on && !up) { atStart(); useSample(); } if (!on && up) { filmOver = true; cab.film.stop(); atStart(); }
    return on;
  }
  function render() {
    if (!S.loaded) return;
    const film = filmOn(); if (S.law && !lawyers().includes(S.law)) S.law = ""; drawnOn = today();
    const n = inq().length; TABS[3][1] = `Inquiries${n ? `<i>${n}</i>` : ""}`;
    TOOLS.sync(); B.paint();
    $("firm").title = $("firm").textContent = (!document.documentElement.classList.contains("first-read") && plain(S.firm)) || "Legal"; $("ex").hidden = !demo() || !$("strip").hidden;
    document.querySelectorAll("header [data-w]").forEach((x) => { x.hidden = viewer(); });
    $("read-problem").hidden = !readFailed; $("read-problem-text").textContent = readFailed ? "Your matters could not be loaded." + (hadDesk ? " This is the last copy." : "") : "";
    if (readFailed && !hadDesk) { put($("page"), ""); return; }
    fitBar();
    put($("page"), PG[S.page]()); drawSheet(); fades();
    const tool = TOOLS.on(), now = [tool ? tool.id : "", S.page, S.mid, S.tab, S.page === "today" && heroD() ? heroD().id : ""].join(), on = $("pages").querySelector("[aria-current]");
    // A new page shows at once. Fading #page would switch off the blur of the glass inside it until the fade ends.
    document.title = [tool ? tool.name : { today: "Today", matters: "Matters", matter: plain(matterOf(S.mid).name) || "Matter", calendar: "Calendar", inquiries: "Inquiries", money: "Money" }[S.page], $("firm").textContent].join(", ");
    if (seen !== now && on) on.scrollIntoView({ block: "nearest", inline: "center" });
    seen = now;
    if (film) window.legalFilm(cab, viewer() ? { press: FILM.press, again: FILM.again } : FILM);
  }
  // Left open overnight, the days left are counted again.
  let drawnOn = ""; const newDay = () => { if (S.loaded && drawnOn && drawnOn !== today()) render(); };
  setInterval(newDay, 60000); addEventListener("focus", newDay); document.addEventListener("visibilitychange", newDay);
  /** After a page change the keyboard and a screen reader start at the new page's heading. */
  const heading = () => { const h = $("page").querySelector("h1"); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } };

  /* ── Places: each one is a step in the browser's history, and is kept for this tab because Cabinet reloads the page
     without its address ── */
  const PLACE = "legal.place", where = () => S.page + (S.page === "matter" ? "/" + S.mid + "/" + S.tab : S.page === "inquiries" && S.iid ? "/" + S.iid : S.page === "today" && S.sel ? "/" + S.sel : "");
  function fromHash(h) { const p = String(h || "").replace(/^#/, "").split("/").map((x) => { try { return decodeURIComponent(x); } catch (y) { return ""; } }); S.page = PG[p[0]] ? p[0] : "today"; S.mid = p[0] === "matter" ? p[1] || "" : S.mid; S.tab = p[0] === "matter" && TAB[p[2]] ? p[2] : "overview"; S.iid = p[0] === "inquiries" ? p[1] || "" : ""; S.sel = p[0] === "today" ? p[1] || "" : ""; }
  /** The page's own scroll is the window's, or the film's window while it shows. */
  const roll = () => document.querySelector(".cabinet-film-inner") || document.scrollingElement;
  function visit(change, stay) {
    asked++;
    if (!playing) try { history.replaceState({ y: roll().scrollTop }, ""); } catch (x) { }
    if (change.page) { S.sel = ""; S.allHist = S.allMsg = S.allMat = S.allShut = false; offer(); } Object.assign(S, change); shut(); const r = where();
    if (!playing) try { history.pushState({ y: 0 }, "", location.pathname + location.search + "#" + r); sessionStorage.setItem(PLACE, r); } catch (x) { }
    render(); if (stay) return; roll().scrollTop = 0; if (playing) return; if (D.open) toHead = true; else heading();
  }
  addEventListener("popstate", (x) => { asked++; fromHash(location.hash); try { sessionStorage.setItem(PLACE, where()); } catch (y) { } shut(); render(); roll().scrollTop = (x.state && x.state.y) || 0; if (D.open) toHead = true; else heading(); });
  let begin = location.hash; if (!begin) try { begin = sessionStorage.getItem(PLACE) || ""; } catch (x) { } fromHash(begin);

  /* ── What each press does ── */
  const D1 = (id) => S.deadlines.find((d) => d.id === id), M1 = (id) => S.messages.find((x) => x.id === id), Q1 = (id) => S.inquiries.find((x) => x.id === id), newId = (k) => k + "-" + Date.now().toString(36);
  const CARD = "Put it on its approval card here now, so I read it there and press Send. Nothing goes out before that. Once it is in the sent mail";
  const words = (t) => `word for word:\n\n${t}\n\n${CARD}`;
  function calendar(d) {
    const m = matterOf(d.matter), back = { action: okd(d) ? "unask" : "unconfirm" };
    return deliver(`Add this deadline to my calendar, but only after I OK the card here. Deadline id ${d.id}. Matter: ${plain(m.name)}${m.caseNo ? ` (case ${m.caseNo})` : ""}. What: ${d.what}. Date: ${fullY(d.day)}${d.time ? " at " + hm(d.time) : ""}.${d.source ? `\n\nThe sentence, word for word, from ${srcName(d.source)}:\n"${d.source.quote}"\n\nPut the sentence in the event's notes.` : ""}${d.calendar === "old" ? " An event with the old date is already there: move that one instead of adding a second." : ""} Put it on its calendar card here now, for my OK. Once it is on the calendar, run node firm/firm.mjs calendar ${d.id}.`,
      "deadline", { id: d.id, action: "confirm", calendar: true }, `${mDay(d.day)} is confirmed.`, back, `${mDay(d.day)} is confirmed. The calendar card is in the chat for your OK.`, { action: "unask" });
  }
  /** Saves what was typed, when it differs, then goes on. */
  const saved = (k, was, route, body) => { const t = typed(k, was).trim(); if (!t) { say("Write a few words first."); return Promise.resolve(""); } if (t === was || !cab) return Promise.resolve(t); return post(route, body(t)).then((j) => { if (!j) return ""; if (typed(k, was).trim() === t) keep(k, null); return t; }); };
  /** On a phone what was opened sits above or below the list: it comes into view, under the top row. */
  const toPart = (part) => { const el = phone.matches && document.querySelector(part); if (el) el.scrollIntoView({ block: "start", behavior: calm.matches ? "auto" : "smooth" }); };
  const DO = {
    undo() { const f = undoFn; offer(); if (f) f(); },
    "retry-data": () => load(), close: () => shut(), run: () => shut(), connect: () => { },
    go: (b) => visit({ page: b.dataset.page || "today" }), matter: (b, id) => visit({ page: "matter", mid: id, tab: "overview" }), messages: (b, id) => visit({ page: "matter", mid: id, tab: "messages", via: "" }), papers: (b, id) => visit({ page: "matter", mid: id, tab: "papers" }), "matter-money": (b, id) => visit({ page: "matter", mid: id, tab: "money" }),
    tab: (b, id) => { S.tab = id; try { history.replaceState({ y: roll().scrollTop }, "", "#" + where()); sessionStorage.setItem(PLACE, where()); } catch (x) { } render(); },
    inquiry: (b, id) => { const here = S.page === "inquiries" && !D.open; visit({ page: "inquiries", iid: id }, S.page === "inquiries"); if (here) toPart(".rq"); },
    sel: (b, id) => { S.sel = id; if (!playing) try { sessionStorage.setItem(PLACE, where()); } catch (x) { } render(); toPart(".hero"); },
    law: (b) => { S.law = b.dataset.law || ""; render(); }, via: (b, id) => { S.via = id || ""; render(); }, "all-hist": () => { S.allHist = true; render(); },
    sheet: (b, id) => sheet(id, b.dataset.day), "all-mat": () => { S.allMat = true; put($("ml"), mlist()); }, "all-msg": () => { S.allMsg = true; render(); }, skip: () => heading(), hush: () => offer(), date: (b, id) => { S.dating = ""; sheet("date", id); }, "paper-pick": () => $("paper-in").click(), new: (b, id) => { if (!D.contains(b)) { keep("n-matter", null); keep("p-to", null); if (!S.sending) S.sent = null; } sheet("new", id || "time"); },
    dating: (b, id) => { S.dating = id || ""; keep("day", null); drawSheet(); const i = D.querySelector('[data-k="day"]'); if (i) i.focus(); },
    confirm: (b, id) => { const d = D1(id); if (!d) return; if (!demo() && cab && calAdds()) return calendar(d); return act("deadline", { id, action: "confirm" }, `${mDay(d.day)} is confirmed.${demo() ? " In the example nothing goes to a calendar." : ""}`, { action: "unconfirm" }).then((j) => { if (j) { S.sel = ""; shut(); render(); } }); },
    done: (b, id) => { const d = D1(id); return act("deadline", { id, action: "done" }, `${plain(d.what)} is marked ${paperish(d) ? "filed" : "done"}.`, { action: "undone" }).then((j) => { if (j) { S.sel = ""; shut(); render(); } }); },
    undone: (b, id) => act("deadline", { id, action: "undone" }, "Back on the list."),
    newer: (b, id) => { const x = D1(id).newer; if (x) return act("deadline", { id, action: "newer" }, `${mDay(x.day)} is confirmed.`).then((j) => { if (j) { S.around = {}; drawSheet(); } }); }, "keep-date": (b, id) => act("deadline", { id, action: "keep" }, `${mDay(D1(id).day)} stays.`),
    "matter-close": (b, id) => act("matter", { id, action: "close" }, "Matter closed. It is kept under Closed in Matters.", { action: "open" }), "matter-open": (b, id) => act("matter", { id, action: "open" }, "Matter reopened.", { action: "close" }), "all-shut": () => { S.allShut = true; put($("ml"), mlist()); },
    calendar: (b, id) => calendar(D1(id)), unask: (b, id) => act("deadline", { id, action: "unask" }, "Taken back. Decline the card in the chat if it is still there."),
    dismiss: (b, id) => { const d = D1(id); return act("deadline", { id, action: "dismiss" }, `${plain(d.what)} is ${okd(d) ? "called off" : "no longer a deadline"}.${d.calendar === "added" || d.calendar === "old" ? " Take it off your calendar too." : ""}`, { action: "restore" }).then((j) => { if (j) { S.sel = ""; shut(); render(); } }); }, restore: (b, id) => act("deadline", { id, action: "restore" }, "Back on the list."),
    task: (b, id) => { const t = S.tasks.find((x) => x.id === id); return act("task", { id, done: !t.done }, t.done ? "Back on the list." : "Done.", { done: !!t.done }); },
    reviewed: (b, id) => act("document", { id, action: "reviewed" }, "Marked as reviewed.", { action: "unreviewed" }),
    review: () => act("review", { action: "done" }, "Review saved with today's date.", { action: "undo" }),
    "time-ok": (b, id) => { const t = S.time.find((x) => x.id === id); return act("time", { id, action: "approve" }, `${cap(pl(t.hours, "hour"))} added to ${mshort(t.matter)}.`, { action: "reopen" }); }, "time-skip": (b, id) => act("time", { id, action: "skip" }, "Left out of the bill.", { action: "reopen" }),
    reply: (b, id) => { const x = M1(id), m = matterOf(x.matter), p = (m.people || []).find((y) => plain(y.name) === plain(x.who)) || {}; return deliver(`Draft an answer to ${plain(x.who)}${p.email ? ` (${p.email})` : ""} about "${x.text}" in ${plain(m.name)}. Message id ${id}, ${VIA[x.via][1].toLowerCase()}, ${sh(localDay(x.at))}.${x.file ? ` The message is in ${x.file}.` : ""} Say only what the matter's records show, and leave a question of law to the lawyer. ${CARD}, run node firm/firm.mjs replied ${id}.`, "message", { id, action: "asked" }, "Marked as answered.", { action: "reopen" }); },
    "reply-back": (b, id) => act("message", { id, action: "reopen" }, "Taken back. Decline the card in the chat if it is still there."),
    answered: (b, id) => act("message", { id, action: "answered" }, "Marked as answered.", { action: "reopen" }),
    "update-send": (b, id) => { const m = matterOf(id), c = clientOf(m), was = m.update && m.update.status !== "sent" ? m.update.text : ""; return saved("update:" + id, was, "matter", (update) => ({ id, update })).then((t) => t && deliver(`Send this update to ${plain(c.name)}${c.email ? ` <${c.email}>` : ""} by email about ${plain(m.name)} (matter id ${id}), but only after I OK it here. The update, ${words(t)}, run node firm/firm.mjs updated ${id}.`, "matter", { id, action: "update-asked" }, "Approved.", { action: "update-reopen" })); },
    "update-back": (b, id) => act("matter", { id, action: "update-reopen" }, demo() ? "Taken back." : "Taken back. Decline the card in the chat if it is still there."),
    "update-draft": (b, id) => ask(`Draft a short, plain update for ${plain(clientOf(matterOf(id)).name)} on ${plain(matterOf(id).name)} (matter id ${id}): what happened since the last one, what comes next and any date they need to know. Save it as the matter's "update" through the helper, for my review. Send nothing.`, "Asked. The draft shows here once it is saved."),
    invoice: (b, id) => { const m = matterOf(id); if (demo()) return say(EXAMPLE_ASK); return deliver(`Draft an invoice for ${plain(m.client)} on ${plain(m.name)} (matter id ${id}) from the approved time in node firm/firm.mjs show: ${pl(hours(id), "hour")}${mixed(m) ? `, each at the rate of the person who did it (${okTime(id).map((t) => `${plain(t.who || "the firm")}, ${pl(t.hours, "hour")} at ${cents(rateOf(m, t))}`).join("; ")})` : ` at ${cents(fee(m).rate)}`}, ${cents(bill(m))} in all. Save it in matters/${id}/ and show it to me here. Take nothing from trust and send nothing. After my OK, run node firm/firm.mjs invoiced ${id}, so its time is never billed twice.`, "matter", { id, action: "invoice-asked" }, "Asked.", { action: "invoice-reopen" }, "The invoice is in the chat for your OK."); },
    "invoice-back": (b, id) => act("matter", { id, action: "invoice-reopen" }, "Taken back."),
    "inquiry-send": (b, id) => { const q = Q1(id); return saved("reply:" + id, q.draft || "", "inquiry", (draft) => ({ id, draft })).then((t) => { if (!t) return; if (!q.email && !demo()) return say("There is no email address for them. Answer them yourself, then press Answered elsewhere."); return deliver(`Send this reply to ${plain(q.who)} <${q.email}> by email, but only after I OK it here. Inquiry id ${id}. They asked: "${q.text}" The reply, ${words(t)}, run node firm/firm.mjs answered ${id}.`, "inquiry", { id, action: "asked" }, "Approved.", { action: "reopen" }); }); },
    "inquiry-back": (b, id) => act("inquiry", { id, action: "reopen" }, demo() ? "Taken back." : "Taken back. Decline the card in the chat if it is still there."),
    "inquiry-draft": (b, id) => { const q = Q1(id); return ask(`Draft a first reply to ${plain(q.who)}'s inquiry (id ${id}): "${q.text}". Thank them, ask only for the names of everyone involved and any date that is close, say the firm does not act for them yet and to send no papers or details before we have checked for conflicts, and offer a call. No promise of an outcome or a fee. Save it as a draft for my review.`, "Asked. The draft shows here once it is saved."); },
    decline: (b, id) => { const q = Q1(id); return ask(`We can't take on ${plain(q.who)}'s inquiry (id ${id}): "${q.text}". Draft a short, kind reply that says so, gives no view on their case, and tells them to speak to another lawyer soon because time limits may apply. Save it as the draft for my review. Send nothing.`, "Asked. The new draft shows here once it is saved."); },
    elsewhere: (b, id) => act("inquiry", { id, action: "elsewhere" }, `${first(Q1(id).who)} is marked answered.`, { action: "reopen" }).then((j) => { if (j) keep("reply:" + id, null); }),
    clear: (b, id) => act("inquiry", { id, action: "clear" }, "Cleared and saved with today's date.", { action: "unclear" }),
    "from-inquiry": (b, id) => { const q = Q1(id); keep("n-a", plain(q.who)); keep("n-b", null); S.from = [plain(q.who), q.email || ""]; sheet("new", "matter"); },
    own: () => { B.goOwn(); keep("n-a", null); shut(); load(); },
    setup: () => { if (demo()) return say(EXAMPLE_ASK); ask("Help me set up my matters. Ask me where my matter list, court mail and filings are, write it in notes.md, then read them and save my open matters and their deadlines through the helper, each deadline with its sentence word for word.", "Asked. The Legal Assistant answers in the chat."); },
    "setup-money": () => ask("Add our billing list. Ask me which file it is, then copy each matter's hourly rate or outcome fee, trust balance, unpaid amount with the day it was due, and paid this year into the matters' fee through the helper. Copy each person's own rate too when the list has them. Copy the numbers as they are and never work one out.", "Asked. The Legal Assistant answers in the chat."),
    idea: (b, id) => { keep("ask", id); drawSheet(); const t = D.querySelector('[data-k="ask"]'); if (t) { t.value = id; t.focus(); } },
  };
  document.addEventListener("click", (x) => { const b = x.target.closest && x.target.closest("[data-act]"); if (!b || !DO[b.dataset.act]) return; if (!D.contains(b)) pressed = [b.dataset.act, keyOf(b)]; // The second click of a double click never lands on the button that took the first one's place, and a press waits for the one before it.
    const k = [b.dataset.act, keyOf(b)].join(" "); if (x.detail > 1 || busy.has(k)) return; const r = DO[b.dataset.act](b, b.dataset.id); if (r && r.then) hold(k, r); });
  const busy = new Set(), hold = (k, p) => { busy.add(k); const off = () => busy.delete(k); p.then(off, off); };
  function check(name) {
    // The built-in example has no files behind it: its check looks through the matters on the page.
    if (!S.sample && cab && !(S.exampleData && S.ownView)) return call("conflict", { name });
    const n = name.toLowerCase(), out = []; if (n.replace(/[^\p{L}\p{N}]/gu, "").length < (/[^\u0000-\u024f]/.test(n) ? 2 : 3)) { say("Type at least three letters of a name."); return Promise.resolve(null); }
    for (const m of S.matters) for (const p of m.people) if (`${p.name} ${p.org || ""}`.toLowerCase().includes(n)) out.push({ matter: m.id, label: m.name, passage: `${ROLES[p.role] || "Named"}: ${p.name}${p.org ? ", " + p.org : ""}` });
    return Promise.resolve({ name, hits: out, searched: { matters: S.matters.length, emails: 0, documents: 0 } });
  }
  document.addEventListener("submit", (x) => { x.preventDefault(); if (busy.has(x.target.id)) return; const r = submit(x.target); if (r && r.then) hold(x.target.id, r); });
  function submit(f) {
    const v = (k) => { const i = f.querySelector(`[data-k="${k}"]`); return i ? i.value.trim() : ""; }, had = Object.assign({}, TXT), clean = (...k) => k.forEach((y) => { if (TXT[y] === had[y]) keep(y, null); }); // Words typed while the save was on its way stay.
    if (f.id === "check-name") return check(v("name")).then((r) => { if (r) { S.found = r; render(); } });
    if (f.id === "add-task") { const text = v("task"); if (!text) return say("Write the task first."); const id = newId("task"), m = S.mid; return post("task", { add: true, id, matter: m, text }).then((j) => { if (!j) return; clean("task"); $("page")._html = ""; render(); say("Task added.", () => act("task", { id, action: "remove" }, "Removed.")); }); }
    if (f.id === "day-form") { const id = f.dataset.id, was = D1(id), day = v("day"); if (!day) return say("Choose the date it is due."); return act("deadline", { id, action: "day", day }, "Date changed. It stays yours.", was.hand || was.added ? { action: "day", day: was.day } : { action: "undate" }).then((j) => { if (j) { S.dating = ""; clean("day"); drawSheet(); } }); }
    if (f.id === "next-form") { const k = "next:" + S.mid, m = matterOf(S.mid); return act("matter", { id: S.mid, next: v(k) }, "Next step saved.", { next: plain(m.next), undo: !m.nextHand }).then((j) => { if (j) { clean(k); shut(); render(); } }); }
    if (f.id === "ask-form") { const t = v("ask"); if (!t) return say("Write your question first."); return ask(t, "Asked. The Legal Assistant answers in the chat.").then((ok) => { if (ok) { clean("ask"); shut(); } }); }
    if (f.id === "new-form") {
      const k = f.dataset.kind, id = newId(k), a = v("n-a"), b = v("n-b"), matter = v("n-matter");
      const [route, body, done] = { time: ["time", { matter, text: a, hours: +v("n-hours"), day: v("n-on"), who: v("n-who") }, `${cap(pl(+v("n-hours"), "hour"))} added to ${mshort(matter)}.`], call: ["message", { matter, via: "call", who: a, text: b }, `Call saved in ${mshort(matter)}.`], date: ["deadline", { matter, what: a, day: v("n-day"), kind: v("n-kind") }, `Added to ${mshort(matter)}.`], matter: ["matter", { client: a, other: b, lawyer: v("n-lawyer"), email: S.from && S.from[0] === a ? S.from[1] : "" }, "Matter opened."], inquiry: ["inquiry", { who: a, text: b, email: v("n-email") }, "Saved. No match found."] }[k];
      return post(route, Object.assign({ add: true, id }, body)).then((j) => {
        if (!j) return; clean("n-a", "n-b", "n-day", "n-hours", "n-on", "n-who", "n-email", "n-matter", "n-kind"); S.from = null; const c = j.note && j.note.clash;
        if (k === "matter") visit({ page: "matter", mid: id, tab: "overview" }); else if (k === "inquiry") visit({ page: "inquiries", iid: id }); else { shut(); render(); }
        say(c ? c.inquiry ? `Saved. ${plain(c.name)} also wrote to the firm.` : `Saved. ${plain(c.name)} is already in ${plain(matterOf(c.matter).name)}.` : done, () => act(route, { id, action: "remove" }, "Removed.").then((z) => { if (z && k === "matter") visit({ page: "matters" }); }));
      });
    }
  }
  document.addEventListener("input", (x) => { const t = x.target, k = t.dataset.k; if (!k) return; if (k === "law") { S.law = t.value; return render(); } keep(k, t.value); if (k === "find") put($("ml"), mlist()); });

  B.start({
    bridge: (c) => { cab = c; },
    here: (h) => { HERE = h; if (h.appPath) APP = h.appPath; if (h.role) ROLE = h.role; try { const v = JSON.parse(localStorage.getItem(TKEY) || "null"); if (v && v.at === place() && v.txt) TXT = v.txt; } catch (x) { } },
  });
})();
