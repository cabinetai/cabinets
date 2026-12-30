// Draws the fund's pages from fund/data/latest.json: Today, the partner meeting, Deals, Portfolio and LPs. What a person
// does here is saved by the page's own server (fund/server/main.mjs). A mail, a letter or a question goes to the chat,
// where an agent sends it only after an OK.
(function () {
  "use strict";
  let cab = window.cabinet && window.cabinet.files ? window.cabinet : null, APP = "fund", HERE = null, ROLE = "owner";
  const ASSOC = "associate", ANALYST = "portfolio-analyst", $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)], el = (id) => document.getElementById(id);
  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // Example records keep their [DEMO] tag on disk; on screen the Example label says it.
  const plain = (x) => String(x || "").replace(/\s*\[DEMO\]\s*/g, " ").replace(/ (?=\.\w+$)/, "").trim(), e = (x) => esc(plain(x));
  const ic = (n) => `<svg class="icon" aria-hidden="true"><use href="#i-${n}" /></svg>`;

  /* ── Days are YYYY-MM-DD strings, months YYYY-MM; the sums are done at noon UTC so no clock change moves a day ── */
  const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const at = (d) => new Date(d + "T12:00:00Z"), add = (d, n) => new Date(at(d).getTime() + n * 864e5).toISOString().slice(0, 10), gap = (a, b) => Math.round((at(b) - at(a)) / 864e5);
  const fmt = (o) => { const f = new Intl.DateTimeFormat("en-US", Object.assign({ timeZone: "UTC" }, o)); return (d) => f.format(at(d)); };
  const mDay = fmt({ month: "short", day: "numeric" }), long = fmt({ month: "long", day: "numeric" }), year = fmt({ month: "short", day: "numeric", year: "numeric" }), full = fmt({ weekday: "long", month: "long", day: "numeric" }), wday = fmt({ weekday: "long" }), wk = fmt({ weekday: "short" });
  const monL = (m) => fmt({ month: "long" })(m + "-15"), monS = (m) => fmt({ month: "short" })(m + "-15"), hm = (t) => { if (!t) return ""; const h = +t.slice(0, 2); return (h % 12 || 12) + ":" + t.slice(3) + (h < 12 ? " AM" : " PM"); };
  const NW = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"], nw = (n) => NW[n] || n, pl = (n, a, b) => n + " " + (n === 1 ? a : b || a + "s");
  const ago = (n) => n <= 0 ? "today" : n === 1 ? "yesterday" : n + " days ago", cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : "", first = (n) => plain(n).split(/[ ,]/)[0], person = (n) => plain(String(n || "").split(",")[0]);
  /** The number in "$1.4M", "€61,000" or "920K", for drawing only. What is written is always the founder's own figure. */
  const num = (v) => { const m = /(-?\d+(?:[.,]\d+)*)\s*((?:k|m|bn?|thousand|million|billion)(?![a-z]))?/i.exec(String(v || "")); if (!m) return null; const n = parseFloat(m[1].replace(/,/g, "")), u = (m[2] || "").toLowerCase(); return isNaN(n) ? null : n * (u[0] === "k" || u[0] === "t" ? 1e3 : u[0] === "m" ? 1e6 : u[0] === "b" ? 1e9 : 1); };
  const cur = (v) => (/^\s*([^\d\s.,-]+)/.exec(String(v || "").replace(/^about /i, "")) || [])[1] || "";

  /* ── The desk ── */
  const LISTS = ["meetings", "deals", "intros", "checks", "companies", "boards", "prospects", "lps", "news"], ONES = ["memo", "metrics", "letter", "letterPlan"];
  const S = { business: "", page: "today", sel: "", st: "all", f: "all", view: "list", many: 25, all: false, focus: "", sheet: null };
  const apply = (l) => { S.business = l.business || ""; for (const k of LISTS) S[k] = Array.isArray(l[k]) ? l[k] : []; for (const k of ONES) S[k] = l[k] && typeof l[k] === "object" ? l[k] : null; };
  apply({});
  let SHOWN = null;
  const useSample = () => { SHOWN = window.vcSample(today()); S.sample = true; apply(JSON.parse(JSON.stringify(SHOWN))); };

  const STAGES = [["new", "New"], ["first-call", "First call"], ["partner", "Partner meeting"], ["diligence", "Diligence"], ["ic", "IC"], ["term-sheet", "Term sheet"], ["invested", "Invested"]], SN = (k) => (STAGES.find((s) => s[0] === k) || ["", "Passed"])[1], SI = (d) => STAGES.findIndex((s) => s[0] === d.stage);
  // What can be decided on the day: at the partner meeting, and for a deal at IC, where the memo is read.
  const DEC = { partner: [["go", "Go to diligence"], ["again", "Meet again"], ["pass", "Pass"]], ic: [["offer", "Offer a term sheet"], ["go", "More diligence"], ["pass", "Pass"]] }, DID = { offer: "Offering a term sheet", go: "Going to diligence", again: "Meeting again", pass: "Passed" }, FUND = { funded: ["ok", "Well funded"], looking: ["lk", "Looking for funding"], bridge: ["br", "Need bridge"], out: ["out", "Out of cash"] };
  const SECT = { what: "What they do", deal: "The deal", "why-now": "Why now", believe: "What we would need to believe", risks: "Risks" }, DIRECT = /^came in directly/i;
  const deal = (id) => S.deals.find((d) => d.id === id), co = (id) => S.companies.find((c) => c.id === id), closed = (d) => d.stage === "passed" || d.stage === "invested", open = () => S.deals.filter((d) => !closed(d));
  const meet = () => S.meetings.find((m) => m.kind === "partner" && m.day >= today()), forDay = () => (meet() || {}).day || today();
  /** The deals of the next partner meeting, the ones decided for it included. A deal at IC comes first. */
  const onIt = (d) => d.stage === "partner" || d.stage === "ic", atIC = (d) => (decided(d) ? d.decision.was : d.stage) === "ic", choices = (d) => DEC[atIC(d) ? "ic" : "partner"];
  const agenda = () => S.deals.filter((d) => onIt(d) || (d.decision && d.decision.for === forDay())).sort((a, b) => atIC(b) - atIC(a)), decided = (d) => d.decision && d.decision.for === forDay() ? d.decision.v : "", left = () => agenda().filter((d) => !decided(d));
  const last = (d) => d.touches && d.touches[0] ? gap(d.touches[0].day, today()) : null, quiet = (d) => !closed(d) && last(d) >= 14, quietDeals = () => open().filter((d) => quiet(d) && !decided(d)).sort((a, b) => last(b) - last(a));
  const since = () => { let d = add(forDay(), -7); while (d >= today()) d = add(d, -7); return d; }, changes = (d) => (d.changes || []).filter((c) => c.day >= since());
  const months = (c) => c.update && c.update.runway ? c.update.runway.months : null, low = (c) => months(c) != null && months(c) < 6, byRun = (a, b) => (months(a) == null ? 1e6 : months(a)) - (months(b) == null ? 1e6 : months(b)) || a.name.localeCompare(b.name), lows = () => S.companies.filter(low).sort(byRun);
  const newest = () => S.companies.reduce((m, c) => c.update && c.update.month > m ? c.update.month : m, ""), behind = (c) => !c.update || c.update.month < newest(), stat = (c) => c.funding ? c.funding.status : "";
  const boards = () => S.meetings.filter((m) => m.kind === "board" && m.day >= today()), brief = (id) => S.boards.find((b) => b.company === id), news = () => S.news.filter((n) => !n.used && co(n.company)), intros = () => S.intros.filter((i) => i.status === "new"), docs = (id) => S.checks.filter((c) => c.deal === id);

  /* ── Words being typed are kept in this browser until they are saved, so a reload never loses them ── */
  const TKEY = "venture-capital.typed"; let TXT = {};
  const place = () => (HERE && HERE.cabinetPath) || "";
  const keep = (k, v) => { if (v == null) delete TXT[k]; else TXT[k] = v; try { if (Object.keys(TXT).length) localStorage.setItem(TKEY, JSON.stringify({ at: place(), txt: TXT })); else localStorage.removeItem(TKEY); } catch (x) { } };
  const typed = (k, saved) => k in TXT ? TXT[k] : saved || "";
  let tt, undoFn = null;
/** Read out by a screen reader. The page is inert under an open sheet, so the sheet has a region of its own. */
  const tell = (t) => { const n = el(D.open ? "live-d" : "live"); n.textContent = ""; setTimeout(() => { n.textContent = t; }, 60); };
  const hush = () => { clearTimeout(tt); el("toast").hidden = true; undoFn = null; };
  /** A message. One with Undo, or about a problem (stay), waits until it is closed or the next press replaces it. */
  function say(text, undo, stay, more) { const t = el("toast"), hold = undo || stay; (D.open ? D : document.body).append(t); undoFn = undo || null; t.innerHTML = `<span>${esc(text)}</span>${more || ""}${undo ? '<button type="button" data-act="undo">Undo</button>' : ""}${hold ? `<button type="button" class="tx" data-act="hush" aria-label="Close this message">${ic("x")}</button>` : ""}`; t.hidden = false; tell(text); clearTimeout(tt); if (!hold) tt = setTimeout(hush, 5500); }

  /* ── Saving, and asking in the chat ── */
  const viewer = () => ROLE === "viewer", demo = () => B.example();
  const path = (p) => p.split("/").filter(Boolean).map(encodeURIComponent).join("/"), serverUrl = (route) => "/api/app-server/run/" + path(place() + "/" + APP) + "/~/" + route;
  function call(route, body) {
    // keepalive: a save already sent still lands when the page reloads or closes under it. It has a size limit, so not for the example.
    return fetch(serverUrl(route), { method: "POST", credentials: "same-origin", keepalive: route !== "seed", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j: j || {} }), () => ({ ok: false, j: {} })))
      .then((x) => {
        if (x.ok) return x.j;
        if (x.j.code === "app-not-allowed" && window.parent !== window) window.parent.postMessage({ cabinet: "app-not-allowed" }, location.origin);
        say(x.j.code === "app-not-allowed" ? "Press Allow at the top of this page first, then try again." : x.j.error || "That did not save. Try again.", null, true); return null;
      }, () => { say("That did not save. Try again.", null, true); return null; });
  }
  // On the built-in example, the first save stores the example as shown, then makes the change.
  const send = (route, body) => S.sample && SHOWN ? call("seed", { desk: SHOWN }).then((j) => { if (!j) return j; SHOWN = null; S.sample = false; S.exampleData = true; return call(route, body); }) : call(route, body);
  let queue = Promise.resolve();
  /** Saves one change, in the order pressed, and shows it. Resolves with the server's answer once it is on disk, else null. */
  function post(route, body) {
    if (!cab) { say("Open this in Cabinet to try it."); return Promise.resolve(null); }
    if (viewer()) { say("Only the owner and editors can change this."); return Promise.resolve(null); }
    const p = queue.then(() => send(route, body)).then((j) => { if (!j || !j.latest) return null; apply(j.latest); return j; });
    queue = p.then(() => { }, () => { }); return p;
  }
  /** Saves a change, says so, and offers Undo, which saves the change that puts it back. */
  const act = (route, body, words, back, more) => post(route, body).then((j) => { render(); if (j && words) say(words, back && (() => act(route, Object.assign({ id: body.id }, back), "Put back.")), false, more); return j; });
  const EXAMPLE = "This is the example, so nothing was sent. Press Update now to bring in your own fund.";
  function ask(agent, text, done) {
    const why = !cab ? "Open this in Cabinet to ask your agents." : demo() ? EXAMPLE : viewer() ? "Only the owner and editors can ask." : "";
    if (why) { say(why); return Promise.resolve(false); }
    return cab.ask(text, { agent }).then((r) => { const sent = !!(r && r.conversationId); say(sent ? done || "In the chat for your OK. Nothing is sent until you give it." : "It is in the chat box. Press Send there."); return sent; }, (x) => { say((x && x.message) || "The chat did not open. Try again.", null, true); return false; });
  }

  /* ── Pieces ── */
  const w = (h) => viewer() ? "" : h, attrs = (a, id, more) => `data-act="${a}"${id ? ` data-id="${esc(id)}"` : ""}${more ? " " + more : ""}`;
  const btn = (label, a, id, cls, more) => `<button type="button" class="b ${cls || ""}" ${attrs(a, id, more)}>${label}</button>`;
  const none = (t) => `<p class="none">${t}</p>`, hd = (t, r) => `<div class="hd"><h2>${t}</h2>${r || ""}</div>`;
  const TONE = ["#08090b", "#ffffff", "#233240", "#d3e0ec", "#4b5b6a", "#9db2c7"];
  /** A company's logo: its own picture, the example's drawn mark, or its first letter. */
  function logo(x, z) {
    const id = x.id, name = plain(x.company || x.name), m = demo() ? window.vcMark(id) : null;
    if (x.logo && !demo()) return `<img class="lg" src="/api/assets/${path(place() + "/" + x.logo)}" alt="" width="${z}" height="${z}" style="background:#fff">`;
    const k = m ? m.tone : [...id].reduce((a, c) => a * 31 + c.charCodeAt(0) >>> 0, 7) % 6, ink = k % 2 ? "#0b0d12" : "#fff";
    return `<svg class="lg" width="${z}" height="${z}" viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6.8" fill="${TONE[k]}"/>${m ? `<g fill="${ink}" transform="translate(12 12)scale(.86)translate(-12 -12)">${m.art}</g>` : `<text x="12" y="16.2" text-anchor="middle" font-size="12" font-weight="600" font-family="Inter Variable,Inter,sans-serif" fill="${ink}">${esc([...name][0] || "")}</text>`}</svg>`;
  }
  let gid = 0;
  const curve = (v, W, H, p, lo) => { const hi = Math.max(...v) * 1.04 || 1, r = hi - lo || 1, P = v.map((x, k) => [k / (v.length - 1) * W, H - p - (x - lo) / r * (H - 2 * p)]); let d = `M${P[0]}`; for (let k = 1; k < P.length; k++) { const a = P[k - 1], b = P[k], m = (a[0] + b[0]) / 2; d += `C${m} ${a[1]} ${m} ${b[1]} ${b}`; } return { d, P }; };
  /** A line over time; points are [label, value as written]. Point at a month to read it. */
  function area(pts, lo, name) {
    const v = pts.map((p) => num(p[1])), g = "g" + gid++, { d, P } = curve(v, 1000, 300, 14, lo || 0), n = v.length, y = P[n - 1][1] / 3;
    return `<div class="chart" tabindex="0" role="slider" aria-orientation="horizontal" aria-valuemin="1" aria-valuemax="${n}" aria-valuenow="${n}" aria-valuetext="${esc(pts[n - 1][0] + ", " + pts[n - 1][1])}" data-l="${pts.map((p) => esc(p[0])).join("|")}" data-v="${pts.map((p) => esc(p[1])).join("|")}" data-y="${P.map((p) => (p[1] / 3).toFixed(2)).join("|")}" aria-label="${name || "Cash in bank"}, use the arrow keys to read each one"><div class="plot"><svg viewBox="0 0 1000 300" preserveAspectRatio="none"><defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--ac)" stop-opacity=".34"/><stop offset="1" stop-color="var(--ac)" stop-opacity="0"/></linearGradient></defs><path d="${d}L1000 300L0 300Z" fill="url(#${g})"/><path d="${d}" fill="none" stroke="var(--ac)" stroke-width="3" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg><i class="rule"></i><i class="dot" style="left:100%;top:${y}%"></i><span class="end" style="left:100%;top:${y}%">${esc(pts[n - 1][1])}</span></div><div class="xs">${pts.map((p, k) => `<span class="${k === n - 1 ? "on" : ""}">${esc(p[0])}</span>`).join("")}</div></div>`;
  }
  /** One figure over the months the founder wrote it in, in one currency; empty with fewer than two. */
  function series(c, k) { const u = c.update; if (!u || !u[k]) return []; const now = u[k].value; return (c.history || []).filter((h) => h[k] && cur(h[k].value) === cur(now) && num(h[k].value) != null).map((h) => [monS(h.month), h[k].value]).concat([[monS(u.month), now]]).slice(-8); }
  const spark = (c) => { const v = series(c, "revenue").map((p) => num(p[1])); if (v.length < 2) return ""; return `<svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d="${curve(v, 100, 30, 3, Math.min(...v) * .8).d}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`; };
  /** Eight weeks of mail and meetings on one line. */
  const line = (d) => { const n = last(d); return n == null ? '<span class="none">No mail or meeting found</span>' : `<span class="tline" role="img" aria-label="Mail and meetings in the last 8 weeks, last contact ${ago(n)}">${quiet(d) ? `<u style="left:${Math.max(0, (56 - n) / 56 * 100)}%"></u>` : ""}${d.touches.map((t) => [t, gap(t.day, today())]).filter((x) => x[1] <= 55).map(([t, k]) => `<i class="${t.kind === "meeting" ? "c" : ""}" style="left:${(56 - k) / 56 * 100}%" title="${t.kind === "meeting" ? "Meeting" : "Mail"}, ${mDay(t.day)}"></i>`).join("")}</span>`; };
  const pill = (c) => { const f = FUND[stat(c)]; return `<span class="pill ${f ? f[0] : ""}">${f ? f[1] : "Not stated"}</span>`; };
  const doneAsk = '<small>In the chat for your OK</small>';

  /** What a box is for, and what fills it while its source is not connected. */
  const fill = (key, words) => { const f = B.fillLine(key, words); return f === words ? words : words + " " + f; };

  /* ── Today ── */
  function cashW() {
    const l = lows(), c = l.find((x) => x.id === S.focus) || l[0] || S.companies.filter((x) => months(x) != null).sort(byRun)[0];
    if (!c) return `<section class="g cash"><div class="empt"><h2>Cash in your companies</h2><p>${S.companies.length ? "No founder has written how many months of cash they have yet." : fill("mail", "Your founders' monthly updates show here, the company with the least cash first.")}</p></div></section>`;
    const pts = series(c, "cash"), u = c.update;
    return `<section class="g cash"><div class="ch"><div class="nm">${logo(c, 48)}<div><h2>${e(c.name)}</h2><p>${e(c.what || "")}</p></div></div>${l.length > 1 ? `<div class="seg" role="group" aria-label="Company">${l.slice(0, 3).map((x) => `<button type="button" ${attrs("focus", x.id)} aria-pressed="${x === c}" title="${e(x.name)}">${esc(first(x.name))}</button>`).join("")}</div>` : ""}</div><div class="cb"><p class="hu"><b>${months(c)}</b><span>months of cash at the end of ${monL(u.month)}</span></p>${pts.length > 1 ? area(pts) : `<blockquote>${e(u.runway.quote)}<footer>${monL(u.month)} update</footer></blockquote>`}</div><div class="cf">${pill(c)}<small>From the founder's ${pts.length > 1 ? "updates" : monL(u.month) + " update"}</small>${btn("Open company", "co", c.id, "s")}</div></section>`;
  }
  function meetW() {
    const m = meet(), l = agenda(), n = left().length, t = m ? `${gap(today(), m.day) > 6 ? mDay(m.day) : m.day === today() ? "Today" : wday(m.day)}${m.time ? ", " + hm(m.time) : ""}` : "Partner meeting";
    return `<section class="g monw"><div><h2>${t}</h2><p>${l.length ? n ? `${nw(n)} ${n === 1 ? "deal" : "deals"} to decide` : "All decided" : m ? "No deals on it yet" : B.fillLine("cal", "No partner meeting on your calendar in the next weeks.")}</p></div><div class="six">${l.slice(0, 6).map((d) => `<button type="button" ${attrs("sel", d.id)} title="${e(d.company)}">${logo(d, 56)}<span>${e(d.company)}</span></button>`).join("")}</div>${l.length > 6 ? `<p class="nomore">and ${l.length - 6} more</p>` : ""}${l.length ? btn(m && m.day === today() ? "Start the meeting" : "Go through them", "go", "", "p", 'data-page="mon"') : ""}</section>`;
  }
  /** A small panel: a label, a large figure and a line. With no figure (big is "") it is a title and what will show there; the large style is for numbers only. */
  const W1 = (a, id, l, big, s, more) => big === "" ? `<button type="button" class="g w emp" ${attrs(a, id, more)}><b>${l}</b><small>${s}</small></button>` : `<button type="button" class="g w" ${attrs(a, id, more)}><span>${l}</span><b${/\d/.test(big) ? "" : ' class="wd"'}>${big}</b><small>${s}</small></button>`;
  const dueW = () => { const p = S.letterPlan || {}; if (!p.due) return ["", viewer() ? "No due date yet." : "Choose the day it is due."]; const n = gap(today(), p.due), nn = news(); return [n < 0 ? `${-n}<i>${n === -1 ? "day" : "days"} late</i>` : n === 0 ? "Today" : `${n}<i>${n === 1 ? "day" : "days"}</i>`, nn.length ? `${nn.filter((x) => x.in).length} of ${nn.length} news items in` : "No news collected yet"]; };
  const tvpi = (rows) => ((rows || []).find((r) => r.key === "tvpi") || {}).value, cashTitle = () => { const n = lows().length; return n ? `${nw(n)} ${n === 1 ? "company is" : "companies are"} running low on cash` : S.companies.some((c) => months(c) != null) ? "Everyone has six months or more" : ""; };
  function todayP() {
    const q = quietDeals(), b = boards()[0], bc = b && co(b.company), n = intros().length, d = dueW(), m = S.metrics, lf = left().length;
    const sub = q[0] ? `${e(q[0].company)}, ${last(q[0])} days` : open().some((x) => x.touches && x.touches.length) ? "Every open deal is moving." : "Deals with no mail or meeting for two weeks show here.";
    return `<header class="ph"><div><p class="hi">${full(today())}</p><h1>${cashTitle() || (lf ? `${nw(lf)} ${lf === 1 ? "deal" : "deals"} to decide` : S.deals.length ? pl(open().length, "open deal") : "Your fund, on one page")}</h1></div>${n ? btn(`New intros<em>${n}</em>`, "intros", "", "gl") : ""}</header>
<div class="bento">${cashW()}${meetW()}${W1("goq", "", "Gone quiet", q.length || "", sub)}${tvpi(m && m.rows) ? W1("fund", "", e(m.fund) + " TVPI", e(tvpi(m.rows)), m.prior && tvpi(m.prior.rows) ? `${esc(m.quarter)}, was ${e(tvpi(m.prior.rows))}` : `${esc(m.quarter)} report`) : W1("go", "", "Companies", S.companies.length || "", S.companies.length ? "No fund report yet" : "The companies your fund invested in show here.", 'data-page="port"')}${W1("go", "", "LP letter", d[0], d[1], 'data-page="lps"')}${b ? W1(bc ? "co" : "go", bc ? bc.id : "", "Next board", mDay(b.day), `${e(bc ? bc.name : b.title)}${b.time ? ", " + hm(b.time) : ""}`, bc ? "" : 'data-page="port"') : W1("go", "", "Next board", "", "Board meetings on your calendar show here.", 'data-page="port"')}</div>`;
  }

  /* ── The partner meeting ── */
  const decide = (d) => { const v = decided(d); return `<div class="dec">${v ? `<strong>${ic("check")}${DID[v]}</strong>${w((v === "pass" ? btn("Write to the founders", "write", d.id, "s") : "") + btn("Change", "undecide", d.id, "s"))}` : w(choices(d).map(([k, t], i) => btn(t, "decide", d.id, i ? "s" : "p", `data-v="${k}"`)).join(""))}</div>`; };
  const sinceT = () => meet() && wday(meet().day) === "Monday" ? "Since last Monday" : "Since " + long(since());
  const facts = (d) => { const c = changes(d), n = last(d); return `<div class="fx"><section><h3>${sinceT()}</h3>${c.length ? `<ol>${c.map((x) => `<li><time>${mDay(x.day)}</time><span>${e(x.text)}</span></li>`).join("")}</ol>` : none("Nothing new.")}</section><section><h3>Last contact${n == null ? "" : ` <em class="${quiet(d) ? "late" : ""}">${ago(n)}</em>`}</h3>${line(d)}${n == null ? "" : '<p class="leg"><i></i>Mail<i class="c"></i>Meeting<span>Last 8 weeks</span></p>'}</section></div>`; };
  const who = (d) => `<p class="whos"><span>Deal partner <b>${e(d.broughtBy)}</b></span><span>${DIRECT.test(d.introBy) ? "<b>Came in directly</b>" : `Intro <b>${e(d.introBy)}</b>`}</span></p>`;
  const raise = (d) => `<div class="rs"><b${plain(d.raising).length > 9 ? ' class="len"' : ""}>${e(d.raising || "")}</b><small>${e(d.round || "Round not stated")}${d.terms ? `<br>${e(d.terms.text)}` : ""}</small></div>`;
  const curD = () => agenda().find((d) => d.id === S.sel) || left()[0] || agenda()[0];
  const card = (d) => `<div class="dt"><div><h2>${e(d.company)}</h2><p>${e(d.what || "")}</p></div>${raise(d)}</div>${who(d)}${facts(d)}${d.quote ? `<blockquote>${e(d.quote.text)}<footer>${esc(d.quote.at || plain(d.quote.file).split("/").pop())}</footer></blockquote>` : ""}${S.memo && S.memo.deal === d.id ? `<p class="rd">${btn("Read the memo", "deal", d.id, "s")}</p>` : ""}<div class="ask"><h3>${atIC(d) ? "Offer a term sheet?" : e(d.decide || "What do we decide?")}</h3>${decide(d)}</div>`;
  const lineup = () => agenda().map((d) => { const v = decided(d), c = changes(d).length; return `<button type="button" ${attrs("pick", d.id)} ${curD() === d ? 'aria-current="true"' : ""}>${logo(d, 64)}<b>${e(d.company)}</b><small>${v ? ic("check") + DID[v] : quiet(d) ? `<em class="late">Quiet ${last(d)} days</em>` : c ? pl(c, "change") : "No changes"}</small></button>`; }).join("");
  function monP() {
    const m = meet(), l = agenda(), n = left().length, sub = m ? `${plain(m.title)}, ${long(m.day)}${m.time ? " at " + hm(m.time) : ""}` : "No partner meeting on your calendar";
    const head = `<header class="ph"><div><p class="hi">${esc(sub)}</p><h1>${n ? `${nw(n)} ${n === 1 ? "deal" : "deals"} to decide` : l.length ? "Everything is decided" : "No deals to decide"}</h1></div></header>`;
    if (!l.length) return head + `<section class="g pd empt"><p>A deal shows here when its stage is Partner meeting or IC.${w(" Open a deal to move it.")}</p>${btn("Open Deals", "go", "", "p", 'data-page="deals"')}</section>`;
    const tally = Object.keys(DID).map((v) => [DID[v], l.filter((d) => decided(d) === v).length]).filter((x) => x[1]);
    return head + `<div class="g lineup" role="group" aria-label="Deals on the agenda">${lineup()}</div>${!n && !S.sel ? `<section class="g allset"><h2>That is the whole agenda</h2><p>${tally.map((x) => `<span><b>${x[1]}</b>${x[0]}</span>`).join("")}</p></section>` : `<section class="g deck" id="deck" aria-label="Swipe for the next deal"><div class="dc">${card(curD())}</div></section>`}`;
  }

  /* ── Deals ── */
  function dealsP() {
    const f = (d) => S.st === "all" ? !closed(d) : S.st === "quiet" ? quietDeals().includes(d) : d.stage === S.st, l = S.deals.filter(f).sort((a, b) => S.st === "quiet" ? last(b) - last(a) : SI(b) - SI(a)), n = quietDeals().length, k = open().length;
    const chips = [["all", "All", k], ["quiet", "Quiet", n]].concat(STAGES.map(([a, b]) => [a, b, S.deals.filter((d) => d.stage === a).length]), [["passed", "Passed", S.deals.filter((d) => d.stage === "passed").length]]).filter((x) => x[2] || x[0] === "all" || x[0] === S.st);
    const head = `<header class="ph"><div><p class="hi">${!k ? "Your pipeline" : n ? `${nw(n)} gone quiet` : "All of them moving"}</p><h1>${k ? pl(k, "open deal") : "No open deals yet"}</h1></div>${k > 1 ? `<div class="seg gl" role="group" aria-label="View">${[["list", "List"], ["who", "Who sent them"]].map(([a, b]) => `<button type="button" ${attrs("view", a)} aria-pressed="${S.view === a}">${b}</button>`).join("")}</div>` : ""}</header>`;
    const body = !S.deals.length ? `<section class="g pd empt"><p>${viewer() ? "Open deals show here." : fill("mail", "Bring in the deals you track today, from a spreadsheet, a CSV export or your mail.")}</p>${w(btn("Set up my pipeline", "setup", "", "p"))}</section>`
      : S.view === "who" && k > 1 ? `<section class="g fw">${flow()}</section>`
      : `<section class="g list"><div class="chips" role="group" aria-label="Filter deals">${chips.map(([a, b, c]) => `<button type="button" ${attrs("st", a)} aria-pressed="${S.st === a}">${b}<em>${c}</em></button>`).join("")}</div><div class="th dr"><span></span><span>Last 8 weeks</span><span>Last contact</span><span>Next step</span></div>${l.slice(0, S.many).map((d) => `<button type="button" class="dr" ${attrs("deal", d.id)}><span class="nm">${logo(d, 42)}<span><b>${e(d.company)}</b><small>${SN(d.stage)}${d.raising ? ", " + e(d.raising) : ""}</small></span></span>${line(d)}<span class="${quiet(d) ? "late" : ""}">${last(d) == null ? "" : cap(ago(last(d)))}</span><span class="nx">${d.next ? e(d.next) : '<span class="none">No next step yet</span>'}<small>${e(d.broughtBy)}</small></span></button>`).join("") || none("No deals here.")}${l.length > 25 ? `<div class="lf"><small>${Math.min(S.many, l.length)} of ${l.length} deals</small>${l.length > S.many ? btn("Show more", "more", "", "s") : ""}</div>` : ""}</section>`;
    return head + body + `<div class="two">${introC()}${roomC()}</div>`;
  }
  const introL = () => { const l = S.intros.filter((i) => i.status === "new" || (i.status === "passed" && !i.repliedOn) || (i.status === "added" && S.justIn === i.id)); return l.map((i) => `<div class="ln">${logo(i, 44)}<span><b>${e(i.company)}</b><small>${e(i.what || "")}</small><small>${DIRECT.test(i.from) ? "Came in directly" : "From " + esc(person(i.from))}, ${mDay(i.day)}</small></span>${i.status === "new" ? w(`<span class="ab">${btn("Meet", "meet", i.id, "s")}${btn(ic("x"), "passi", i.id, "s ic", `aria-label="Pass on ${e(i.company)}"`)}</span>`) : i.status === "added" ? "<small>In your deals</small>" : i.askedOn ? doneAsk : w(btn("Send a no", "reply", i.id, "s"))}</div>`).join("") || none(B.fillLine("mail", "No new intros.")); };
  const introC = () => `<section class="g pd">${hd("New intros")}${introL()}</section>`;
  const roomC = () => { const l = S.deals.filter((d) => d.stage === "diligence"); return `<section class="g pd">${hd("Data rooms")}${l.map((d) => { const c = docs(d.id), h = c.filter((x) => x.file).length, m = c.filter((x) => !x.file); return `<button type="button" class="ln" ${attrs("deal", d.id)}>${logo(d, 44)}<span><b>${e(d.company)}</b><small>${m.length ? e(m[0].doc) + (m.length > 1 ? ` and ${m.length - 1} more missing` : " missing") : c.length ? "Everything is here" : "No documents yet"}</small></span><span class="ring" style="--v:${c.length ? h / c.length * 100 : 0}"><b>${h}<i>/${c.length}</i></b></span></button>`; }).join("") || none("No deal is in diligence.")}</section>`; };
  /** Who sent each deal, and where it is now. */
  function flow() {
    const L = open(), U = 26, G = 15, src = {}; L.forEach((d) => { const k = DIRECT.test(d.introBy) ? "Came in directly" : person(d.introBy); (src[k] = src[k] || []).push(d); });
    let A = Object.entries(src).sort((a, b) => b[1].length - a[1].length); if (A.length > 10) A = A.slice(0, 9).concat([[pl(A.length - 9, "other person", "other people"), [].concat(...A.slice(9).map((x) => x[1]))]]);
    const Z = STAGES.map(([k, n]) => [n, L.filter((d) => d.stage === k)]).filter((x) => x[1].length), N = L.length, HH = N * U + (Math.max(A.length, Z.length) - 1) * G;
    const pos = (R) => { const g = R.length > 1 ? (HH - N * U) / (R.length - 1) : 0; let y = R.length > 1 ? 0 : (HH - N * U) / 2; return R.map((x) => { const r = [x, y, x[1].length * U]; y += r[2] + g; return r; }); };
    const pa = pos(A), pz = pos(Z), ya = {}, yz = {}, pc = (y) => y / HH * 100; pa.forEach(([x, y]) => x[1].slice().sort((a, b) => SI(a) - SI(b)).forEach((d, k) => { ya[d.id] = y + k * U; })); pz.forEach(([x, y]) => x[1].slice().sort((a, b) => ya[a.id] - ya[b.id]).forEach((d, k) => { yz[d.id] = y + k * U; }));
    return `<section class="flow" style="--fh:${Math.min(HH, 900)}px" aria-label="Who sent each deal, and where it is now"><div class="fl">${pa.map(([x, y, h]) => `<div style="top:${pc(y)}%;height:${pc(h)}%"><b title="${esc(x[0])}">${esc(x[0])}</b><small>${pl(x[1].length, "deal")}</small></div>`).join("")}</div><svg viewBox="0 0 1000 ${HH}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="fa"><stop stop-color="var(--f1)" stop-opacity=".5"/><stop offset=".5" stop-color="var(--f1)" stop-opacity=".9"/><stop offset="1" stop-color="var(--f2)"/></linearGradient><linearGradient id="fq"><stop stop-color="var(--f0)" stop-opacity=".55"/><stop offset="1" stop-color="var(--f0)" stop-opacity=".95"/></linearGradient></defs>${L.map((d) => { const a = ya[d.id] + 1, z = yz[d.id] + 1, t = U - 2; return `<path ${attrs("deal", d.id)} fill="url(#${quiet(d) ? "fq" : "fa"})" d="M0 ${a}C480 ${a} 520 ${z} 1000 ${z}L1000 ${z + t}C520 ${z + t} 480 ${a + t} 0 ${a + t}Z"><title>${e(d.company)}</title></path>`; }).join("")}</svg><div class="fr">${pz.map(([x, y, h]) => `<div style="top:${pc(y)}%;height:${pc(h)}%"><span class="fh"><b>${x[1].length}</b>${x[0]}</span><span class="fs">${x[1].slice().sort((a, b) => yz[a.id] - yz[b.id]).slice(0, 6).map((d) => `<button type="button" ${attrs("deal", d.id)} title="${e(d.company)}" aria-label="${e(d.company)}">${logo(d, 30)}</button>`).join("")}</span></div>`).join("")}</div></section>`;
  }

  /* ── Portfolio ── */
  const FS = [["all", "All"], ["low", "Low runway"], ["raise", "Raising"], ["late", "Missing update"]], ff = (c, f) => f === "all" || (f === "low" ? low(c) : f === "raise" ? ["looking", "bridge"].includes(stat(c)) : behind(c));
  function portP() {
    const l = S.companies.filter((c) => ff(c, S.f)).sort(byRun), v = S.all ? l : l.slice(0, 7), M = newest(), old = v.some((c) => c.update && c.update.month < M), b = boards();
    const head = `<header class="ph"><div><p class="hi">${S.companies.length ? pl(S.companies.length, "company", "companies") : "Your portfolio"}</p><h1>${cashTitle() || (S.companies.length ? "No runway numbers yet" : "No companies yet")}</h1></div></header>`;
    const mth = (c, k) => !c.update || c.update.month === M || !c.update[k] ? "" : `<small>${monL(c.update.month)}</small>`;
    const list = !S.companies.length ? `<section class="g pd empt"><p>${fill("mail", "Each company's cash, revenue and runway show here, quoted from its founder's monthly update.")}</p>${w(btn("Set up my portfolio", "setup-port", "", "p"))}</section>`
      : `<section class="g list"><div class="chips" role="group" aria-label="Filter companies">${FS.map(([k, t]) => `<button type="button" ${attrs("f", k)} aria-pressed="${S.f === k}">${t}<em>${S.companies.filter((c) => ff(c, k)).length}</em></button>`).join("")}</div><div class="th pr"><span></span><span>Months of cash</span><span>Cash in bank</span><span>Monthly revenue</span><span>Funding</span></div>${v.map((c) => `<button type="button" class="pr ${low(c) ? "low" : ""}" ${attrs("co", c.id)}><span class="nm">${logo(c, 42)}<span><b>${e(c.name)}</b><small>${e(c.what || "")}</small></span></span>${!c.update ? '<span class="none nu">No monthly update yet</span>' : `<span class="rw">${months(c) == null ? '<span class="none">Not in the update</span>' : `<b>${months(c)}</b><small class="lb">months of cash</small><span class="bar"><i style="width:${Math.min(100, months(c) / 24 * 100)}%"></i></span>${mth(c, "runway")}`}</span><span class="num"><small class="lb">Cash in bank</small>${c.update.cash ? e(c.update.cash.value) + mth(c, "cash") : '<span class="none">Not given</span>'}</span><span class="num rv"><small class="lb">Revenue</small>${c.update.revenue ? `<span>${e(c.update.revenue.value)}</span>` + spark(c) : '<span class="none">Not given</span>'}</span>`}<span>${pill(c)}</span></button>`).join("") || none("No company here.")}<div class="lf"><small>${M ? `From each founder's ${monL(M)} update${old ? ", unless a row says otherwise" : ""}.` : ""}</small>${l.length > 7 ? btn(S.all ? "Show fewer" : `Show all ${l.length}`, "all", "", "s") : ""}</div></section>`;
    return head + list + `<section class="g pd">${hd("Board meetings")}${b.length ? `<div class="bds">${b.slice(0, 8).map((m) => { const c = co(m.company), r = c && brief(c.id), n = r ? r.asks.filter((a) => !a.done).length : 0; return `<button type="button" class="ln" ${attrs(c ? "co" : "go", c ? c.id : "", c ? "" : 'data-page="port"')}><time><b>${+m.day.slice(8)}</b>${mDay(m.day).split(" ")[0]}</time><span><b>${e(c ? c.name : m.title)}</b><small>${wk(m.day)}${m.time ? ", " + hm(m.time) : ""}</small>${r ? `<small>${n ? pl(n, "ask") + " for you" : "Nothing asked of you"}</small>` : ""}</span></button>`; }).join("")}</div>` : none(B.fillLine("cal", "No board meetings on your calendar in the next weeks."))}</section>`;
  }

  /* ── LPs ── */
  const TC = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "#3a4753", "#7f93a6", "#2a343d"], TN = { Endowment: "Endowments", "Family office": "Family offices", Foundation: "Foundations", Individual: "Individuals", Pension: "Pensions", Company: "Companies" };
  const short = (n, c) => esc(c) + (n >= 1e9 ? +(n / 1e9).toFixed(2) + "B" : n >= 1e6 ? +(n / 1e6).toFixed(1) + "M" : n >= 1e3 ? +(n / 1e3).toFixed(0) + "K" : n);
  function lpC() {
    if (!S.lps.length) return `<section class="g pd">${hd("Who invested")}<p class="none">A spreadsheet with your LPs and what each one committed shows here, by type.</p><p style="margin-top:16px">${w(btn(ic("upload") + "Add your LP list", "setup-lps", "", "s"))}</p></section>`;
    const by = {}; S.lps.forEach((x) => { (by[x.type] = by[x.type] || []).push(x); }); const c = cur(S.lps[0].amount), one = S.lps.every((x) => cur(x.amount) === c && num(x.amount) != null), sum = (l) => l.reduce((a, x) => a + num(x.amount), 0), T = Object.entries(by).sort((a, b) => one ? sum(b[1]) - sum(a[1]) : b[1].length - a[1].length);
    return `<section class="g pd">${hd("Who invested", one ? `<p class="tot"><b>${short(sum(S.lps), c)}</b>${S.metrics ? "committed to " + e(S.metrics.fund) : "committed"}</p>` : "")}${one ? `<div class="stack" aria-hidden="true">${T.map((t, k) => `<i style="flex:${sum(t[1])};background:${TC[k]}"></i>`).join("")}</div>` : ""}<ul class="lk5">${T.map((t, k) => `<li><i style="background:${TC[k]}"></i><span><b>${TN[t[0]] || t[0]}</b><small>${t[1].slice(0, 4).map((x) => e(x.name)).join(", ")}${t[1].length > 4 ? ` and ${t[1].length - 4} more` : ""}</small></span><strong>${one ? short(sum(t[1]), c) : t[1].length}</strong></li>`).join("")}</ul>${btn("See each one", "lpl", "", "s")}</section>`;
  }
  const letterText = () => S.letter.paras.map((p) => typed("para:" + p.id, p.text)).join("\n\n");
  function letterC() {
    const l = S.letter, p = S.letterPlan || {};
    if (!l) return `<section class="g let"><div class="empt"><h2>Your next letter</h2><p>${viewer() ? "The letter shows here once it is started." : "Put a piece of news in to start it, or have the Portfolio analyst write a first draft from the fund admin's newest report."}</p>${w(btn("Draft it for me", "draft-letter", "", "p"))}</div></section>`;
    return `<section class="g let"><div class="hd"><h2>${esc(l.quarter)} letter</h2><small>${l.sentOn ? "Sent " + long(l.sentOn) : p.due ? "Due " + long(p.due) : ""}</small></div><div class="ed">${l.paras.map((x, k) => `<textarea rows="1" data-k="para:${esc(x.id)}" aria-label="Letter paragraph ${k + 1} of ${l.paras.length}" ${l.sentOn || viewer() ? "readonly" : ""}>${esc(typed("para:" + x.id, x.text))}</textarea>`).join("")}</div><div class="lf"><small>${l.sentOn ? "The next one starts when you put news in." : l.askedOn ? "In the chat for your OK. Nothing is sent until you give it." : "Edit anything. It saves as you go."}</small>${l.sentOn ? "" : w(btn(l.askedOn ? "Ask again" : "Review and send", "send-letter", "", "p"))}</div></section>`;
  }
  const newsC = () => { const l = news(); return `<section class="g pd">${hd("News since the last letter")}${l.length && !viewer() ? '<p class="fn nt">Check with the founder before you name a customer.</p>' : ""}${l.map((n) => `<div class="ln">${logo(co(n.company), 42)}<span><b>${e(co(n.company).name)}</b><small>${e(n.text)}</small></span>${w(btn(ic(n.in ? "check" : "plus"), "news", n.id, "s ic" + (n.in ? " on" : ""), `aria-pressed="${!!n.in}" aria-label="${e(n.text)}, in the letter"`))}</div>`).join("") || none(fill("mail", "What your companies report shows here, ready for the letter."))}</section>`; };
  const prosC = () => `<section class="g pd">${hd("For the next fund")}${S.prospects.map((p) => `<div class="ln"><span><b>${e(p.name)}</b><small>${e(p.next)}</small></span>${p.askedOn ? doneAsk : `<small>${p.touch ? mDay(p.touch.day) : ""}</small>` + w(btn(ic("send"), "follow", p.id, "s ic", `aria-label="Write to ${e(p.contact)}"`))}</div>`).join("") || none(fill("mail", "People you write to about your next fund show here."))}</section>`;
  function lpsP() {
    const p = S.letterPlan || {}, n = p.due ? gap(today(), p.due) : null;
    return `<header class="ph"><div><p class="hi">${p.last ? "Last letter sent " + long(p.last) : "No letter sent yet"}</p><h1>${n == null ? (viewer() ? "No due date yet" : "When is the next letter due?") : n < 0 ? `The letter is ${pl(-n, "day")} late` : n === 0 ? "The letter is due today" : `The next letter is due in ${pl(n, "day")}`}</h1>${n == null ? w('<form class="duef" id="due-form" style="margin-top:16px"><input type="date" name="due" data-k="due" aria-label="Due date" required><button class="b p">Save</button></form>') : ""}</div><div class="dec">${n == null ? "" : w(btn("Change the date", "due", "", "gl"))}${S.metrics ? btn("Fund numbers", "fund", "", "gl") : ""}</div></header><div class="gl2">${letterC()}${newsC()}</div><div class="two">${lpC()}${prosC()}</div>`;
  }

  /* ── Motion ── */
  const calm = matchMedia("(prefers-reduced-motion:reduce)"), EASE = "linear(0,.0386,.1296,.2413,.3554,.4617,.5556,.6358,.7029,.7585,.8039,.8408,.8706,.8945,.9138,.9294,.9419,.9601,.9726,.9811,.991,1)";
  // A critically damped spring that starts from where the thing is and how fast it moves.
  function spring(x, to, v, set, done) { const k = 15.7, A = x - to, C = v + k * A, t0 = performance.now(); let id; const s = { x, stop() { cancelAnimationFrame(id); } }, end = () => { s.x = to; set(to); if (done) done(); }; if (calm.matches) { end(); return s; } const f = (n) => { const t = (n - t0) / 1000; s.x = to + (A + C * t) * Math.exp(-k * t); if (Math.abs(s.x - to) < .4 && t > .12) return end(); set(s.x); id = requestAnimationFrame(f); }; id = requestAnimationFrame(f); return s; }
  /* A page changes at once. The panels are glass: fading one in shows the bright edge through it until the fade ends,
     so only the white pill in the menu travels. The deal card moves without fading for the same reason. */
  /* The deal card follows the finger, then lands where the flick was heading. */
  let dk, step = null;
  function deck() {
    const x0 = el("deck"); step = null; if (!x0 || x0._on) { step = x0 && x0._on || null; return; } let st, h = [];
    const set = (x) => { x0.style.transform = x ? `translateX(${x}px)` : ""; }, at1 = (dir) => { const l = agenda(); return l[l.indexOf(curD()) + dir]; };
    const go = (dir, x, v) => { const n = at1(dir); dk = spring(x, -dir * innerWidth, v, set, () => { S.sel = n.id; x0.firstElementChild.innerHTML = card(n); put($(".lineup"), lineup()); el("page")._html = null; const L = agenda(); tell(`${plain(n.company)}, ${L.indexOf(n) + 1} of ${L.length}`); const o = $(".lineup [aria-current]"); $(".lineup").scrollLeft = o.offsetLeft - 60; dk = spring(dir * innerWidth * .5, 0, 0, set); }); };
    x0.onpointerdown = (v) => { if (v.button || v.target.closest("button")) return; if (dk) dk.stop(); st = { x: v.clientX, y: v.clientY, o: dk ? dk.x : 0 }; h = []; };
    x0.onpointermove = (v) => {
      if (!st) return; const dx = v.clientX - st.x, dy = v.clientY - st.y;
      if (!st.on) { if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { st = null; return; } if (Math.abs(dx) < 10) return; st.on = 1; st.x = v.clientX; x0.setPointerCapture(v.pointerId); getSelection().removeAllRanges(); return; }
      const W = x0.offsetWidth; let x = st.o + v.clientX - st.x; if (!at1(x < 0 ? 1 : -1)) x = Math.sign(x) * Math.abs(x) * W * .55 / (W + .55 * Math.abs(x)); st.p = x; set(x); h.push([v.timeStamp, v.clientX]); if (h.length > 6) h.shift();
    };
    x0.onpointerup = x0.onpointercancel = () => { if (!st) return; const s = st; st = null; if (!s.on) { if (dk && dk.x) dk = spring(dk.x, 0, 0, set); return; } const a = h[0], b = h[h.length - 1], v = a && b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) * 1000 : 0, x = s.p || 0, to = x + v * .2, dir = to < 0 ? 1 : -1; if (Math.abs(to) > x0.offsetWidth * .3 && at1(dir)) go(dir, x, v); else dk = spring(x, 0, v, set); };
    step = x0._on = (dir) => { if (at1(dir)) go(dir, 0, 0); };
  }
  /* Read any month on a chart. */
  function scrub(c, k) { const v = c.dataset.v.split("|"), y = c.dataset.y.split("|"), x = k / (v.length - 1) * 100; c.dataset.at = k; c.style.setProperty("--x", x); c.querySelectorAll(".dot,.end").forEach((n) => { n.style.left = x + "%"; n.style.top = y[k] + "%"; }); c.querySelector(".end").textContent = v[k]; c.setAttribute("aria-valuenow", k + 1); c.setAttribute("aria-valuetext", c.dataset.l.split("|")[k] + ", " + v[k]); c.classList.toggle("sc", k < v.length - 1); c.querySelectorAll(".xs span").forEach((s, j) => s.classList.toggle("on", j === k)); }
  const ends = (c) => c.dataset.v.split("|").length - 1;
  document.addEventListener("pointermove", (x) => { const p = x.target.closest && x.target.closest(".plot"); if (!p) return; const r = p.getBoundingClientRect(), c = p.parentNode, n = ends(c); scrub(c, Math.max(0, Math.min(n, Math.round((x.clientX - r.left) / r.width * n)))); });
  document.addEventListener("pointerout", (x) => { const p = x.target.closest && x.target.closest(".plot"); if (p && !p.contains(x.relatedTarget)) scrub(p.parentNode, ends(p.parentNode)); });
  document.addEventListener("keydown", (x) => { if (x.altKey || x.ctrlKey || x.metaKey || x.target.closest("input,textarea")) return; const c = x.target.closest(".chart"), d = (c ? { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -99, End: 99 } : { ArrowLeft: -1, ArrowRight: 1 })[x.key]; if (!d) return; if (c) { x.preventDefault(); const n = ends(c); scrub(c, Math.max(0, Math.min(n, +(c.dataset.at == null ? n : c.dataset.at) + d))); } else if (S.page === "mon" && !D.open && !TOOLS.on() && step) step(d); });

  /* ── Sheets grow from what was pressed, and go back the same way ── */
  const D = el("sheet"), body = el("sheet-body"); let from = null, an = null, closing = false, back = null;
  // The sheet is solid within a few frames, so the page's words never show through it; only its size takes the full time.
  function grown() { const r = D.getBoundingClientRect(), f = from || { x: innerWidth / 2, y: innerHeight / 2 }; D.style.transformOrigin = `${f.x - r.left}px ${f.y - r.top}px`; D.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 70, easing: "ease-out" }); return D.animate(calm.matches ? [{ opacity: 1 }, { opacity: 1 }] : [{ transform: "scale(.98)" }, { transform: "none" }], { duration: 350, easing: EASE }); }
  function sheet(kind, id) { S.sheet = { kind, id }; const was = D.open; drawSheet(); if (!S.sheet) return; if (was) { D.scrollTop = 0; if (!body.contains(document.activeElement)) $(".clo").focus(); return; } const a = document.activeElement; back = a && a.dataset.act ? mark(a) : null; if (an) an.cancel(); D.classList.remove("out"); D.showModal(); D.scrollTop = 0; an = grown(); }
  function shut() { if (!D.open || closing) return; closing = true; D.classList.add("out"); if (an) an.cancel(); an = D.animate(calm.matches ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(.99)" }], { duration: 110, easing: "ease-out", fill: "forwards" }); an.onfinish = () => { D.close(); an.cancel(); D.classList.remove("out"); }; }
  D.addEventListener("cancel", (x) => { x.preventDefault(); shut(); }); D.addEventListener("close", () => { S.sheet = null; closing = false; const t = el("toast"), a = document.activeElement; document.body.append(t); if (!t.hidden) tell(t.firstChild.textContent); if (back && (!a || a === document.body)) { const b = same(document, back) || $("#page h1"); if (b) focusOn(b); } back = null; });
  D.addEventListener("click", (x) => { if (x.target === D) shut(); });
  document.addEventListener("pointerdown", (x) => { if (!D.open) from = { x: x.clientX, y: x.clientY }; }, true);
  function drawSheet() { if (!S.sheet) return; const h = SH[S.sheet.kind](S.sheet.id); if (h == null) { S.sheet = null; shut(); return; } D.className = ["deal", "co", "fund", "lpl"].includes(S.sheet.kind) ? "" : "nar"; const T = /<h2>(.*?)<\/h2>/.exec(h); D.setAttribute("aria-label", T ? new DOMParser().parseFromString(T[1], "text/html").body.textContent : "Details"); put(body, `<button type="button" class="b s ic clo" data-act="close" aria-label="Close">${ic("x")}</button>` + h); grow(); }
  const compose = (key, title, sub, text, a, id, label) => `<h2>${title}</h2><p class="fn">${sub}</p><textarea data-k="${esc(key)}" aria-label="Message">${esc(typed(key, text))}</textarea><div class="lf"><small>You see the exact mail in the chat first. Nothing goes out until you OK it there.</small>${btn(ic("send") + (label || "Send for my OK"), a, id, "p")}</div>`;
  const D0 = {
    founders: (d) => { if (d.stage === "passed") return `Hi,\n\nThank you for the time you spent with us on ${plain(d.company)}. We have decided not to invest in this round. We would be glad to hear how it goes.\n\nBest regards`; const m = docs(d.id).filter((x) => !x.file); return d.stage === "diligence" && m.length ? `Hi,\n\nThank you for the documents so far. We are still missing these from the data room:\n\n${m.map((x) => plain(x.doc)).join("\n")}\n\nCould you add them when you have a moment?\n\nBest regards` : `Hi,\n\nI wanted to see how things are going at ${plain(d.company)}. How has the round moved, and is there anything new we should read?\n\nBest regards`; },
    update: (c) => `Hi,\n\nCould you send ${c.update ? `your ${monL(newest())} update` : "your first monthly update"}? Revenue, burn, cash in the bank and months of runway are all we need.\n\nThank you`,
    follow: (p) => `Hi ${first(p.contact)},\n\nI wanted to follow up on our next fund. Is there anything you still need from us?\n\nBest regards`,
  };
  /** What the fund put in, what it is held at and what it owns, as the fund admin's report has it. */
  const held = (p) => !p ? "" : (p.cost ? `<span>Invested <b>${e(p.cost)}</b></span>` : "") + (p.value ? `<span>Held at <b>${e(p.value)}</b> on ${year(p.day)}</span>` : "") + (p.owned ? `<span>We own <b>${e(p.owned)}</b></span>` : "");
  const qk = (s) => { const q = /Q([1-4])/i.exec(s), y = /20\d\d/.exec(s); return q && y ? +y[0] * 4 + +q[1] : null; };
  /** What the person should know before the letter goes out. It is on the page only, never in the mail. */
  function heads() {
    const m = S.metrics, l = S.letter, n = lows().length, late = !m ? "No fund report is here yet, so check the letter's numbers yourself." : qk(l.quarter) && qk(m.quarter) && qk(m.quarter) < qk(l.quarter) ? `The ${esc(l.quarter)} fund report is not in yet. The newest is ${esc(m.quarter)}.` : "";
    return { late, html: (late ? `<p>${late}</p>` : "") + (n ? `<p>Not in this letter: ${pl(n, "company has", "companies have")} under 6 months of cash. Decide what your LPs should hear.</p>` : "") };
  }
  const SH = {
    deal(id) {
      const d = deal(id); if (!d) return null; const c = docs(id), m = S.memo && S.memo.deal === id ? S.memo : null, sent = DIRECT.test(d.introBy) ? [] : S.deals.concat(S.intros).filter((x) => x.id !== id && x.deal !== id && x.status !== "added" && person(x.introBy || x.from) === person(d.introBy));
      return `<div class="dt">${logo(d, 72)}<div><h2>${e(d.company)}</h2><p>${e(d.what || "")}</p></div>${raise(d)}</div>${who(d)}${sent.length ? `<p class="fn">${esc(person(d.introBy))} also sent ${esc(sent.slice(0, 4).map((x) => plain(x.company)).join(", ").replace(/, ([^,]*)$/, " and $1"))}.</p>` : ""}<div class="nxt"><span><small>Next step</small><b>${d.next ? e(d.next) : "Not decided yet"}</b></span>${w(btn("Write to the founders", "write", id, "p"))}</div>${facts(d)}
${c.length ? `<section><h3>Data room <em>${c.filter((x) => x.file).length} of ${c.length}</em></h3><ul class="dl">${c.map((x) => `<li class="${x.file ? "" : "late"}">${ic(x.file ? "check" : "missing")}<span>${e(x.doc)}</span><small>${x.file ? mDay(x.foundOn) : x.askedOn ? "Asked for" : "Missing"}</small></li>`).join("")}</ul></section>` : ""}
${m ? `<section><h3>Investment memo <em>Drafted ${mDay(m.drafted)}</em></h3><div class="memo">${m.sections.map((s) => `<div><h4>${SECT[s.key]}</h4><p>${e(s.text)}</p>${s.quotes.map((q) => `<blockquote>${e(q.text)}<footer>${esc(q.at || plain(q.file).split("/").pop())}</footer></blockquote>`).join("")}</div>`).join("")}</div>${w(`<p style="margin-top:16px">${btn("Ask for a change", "memo-change", id, "s")}</p>`)}</section>` : ""}
<section><h3>Stage</h3><div class="chips" role="group" aria-label="Stage">${STAGES.concat([["passed", "Passed"]]).map(([k, t]) => `<button type="button" ${attrs("move", id, `data-v="${k}"`)} aria-pressed="${d.stage === k}" ${viewer() ? "disabled" : ""}>${t}</button>`).join("")}</div></section>`;
    },
    co(id) {
      const c = co(id); if (!c) return null; const u = c.update, m = boards().find((x) => x.company === id), b = brief(id), pts = series(c, "cash"), f = c.funding;
      return `<div class="dt">${logo(c, 72)}<div><h2>${e(c.name)}</h2><p>${e(c.what || "")}</p></div>${months(c) == null ? "" : `<div class="rs"><b>${months(c)}</b><small>months of cash, end of ${monL(u.month)}</small></div>`}</div>${c.partner || c.position ? `<p class="whos">${c.partner ? `<span>On the board <b>${e(c.partner)}</b></span>` : ""}${held(c.position)}</p>` : ""}
${behind(c) ? `<div class="nxt"><span><b>${u ? `No ${monL(newest())} update yet` : "No monthly update yet"}</b></span>${c.askedOn ? doneAsk : w(btn("Ask for it", "chase", id, "p"))}</div>` : ""}
${u ? `${pts.length > 1 ? area(pts) : ""}<div class="q3">${[["cash", "Cash in bank"], ["revenue", "Monthly revenue"], ["burn", u.burn && /net burn/i.test(u.burn.quote) ? "Net burn" : "Monthly burn"]].filter((x) => u[x[0]]).map(([k, t]) => `<div><small>${t}</small><b${u[k].value.length > 9 ? ' class="len"' : ""}>${e(u[k].value)}</b><q>${e(u[k].quote)}</q></div>`).join("")}</div><p class="fn">Quoted from the founder's ${monL(u.month)} update.${u.runway ? ` They wrote: “${e(u.runway.quote)}”` : ""}</p>` : ""}
<section><h3>Funding</h3><div class="chips" role="group" aria-label="Funding status">${Object.entries(FUND).map(([k, v]) => `<button type="button" ${attrs("status", id, `data-v="${k}"`)} aria-pressed="${stat(c) === k}" ${viewer() ? "disabled" : ""}>${v[1]}</button>`).join("")}</div>${f ? `<p class="fn">${f.hand ? `Set by ${e(f.by)}, ${long(f.on)}.` : `The founder wrote: “${e(f.quote)}”`}</p>` : ""}</section>
${m || b ? `<section><h3>Board meeting <em>${m ? `${wk(m.day)}, ${mDay(m.day)}${m.time ? ", " + hm(m.time) : ""}` : "Not on your calendar"}</em></h3>${b ? `<div class="memo"><div><h4>They ask you for</h4>${b.asks.map((a) => `<button type="button" class="tick" ${attrs("ask", a.id, `data-board="${esc(b.id)}"`)} aria-pressed="${!!a.done}" ${viewer() ? "disabled" : ""}><i>${a.done ? ic("check") : ""}</i><span>${e(a.text)}</span></button>`).join("") || none("Nothing.")}</div><div><h4>What changed</h4>${b.changed.map((a) => `<p>${e(a.text)}</p>`).join("") || none("Nothing they wrote.")}</div></div>` : none("The brief is written from the founder's next update.")}</section>` : ""}`;
    },
    intros: () => `<h2>New intros</h2>${introL()}`,
    fund() { const m = S.metrics; if (!m) return null; const N = { tvpi: ["TVPI", "Value for every dollar paid in"], dpi: ["DPI", "Cash already returned"], irr: ["Net IRR", "Yearly return after fees"] }, h = (m.history || []).filter((x) => num(x.value) != null), p = (k) => ((m.prior && m.prior.rows.find((r) => r.key === k)) || {}).value; return `<h2>${e(m.fund)}</h2><p class="fn">From ${e(m.admin)}'s ${esc(m.quarter)} report</p>${h.length > 2 ? area(h.map((x) => [x.quarter.replace(/ 20(\d\d)$/, " ’$1"), x.value]), Math.min(...h.map((x) => num(x.value))) * .8, "TVPI by quarter") : ""}<div class="q3">${m.rows.map((r) => `<div><small>${N[r.key][0]}</small><b>${e(r.value)}</b><small>${N[r.key][1]}${p(r.key) ? `. Was ${e(p(r.key))}` : ""}</small></div>`).join("")}</div>`; },
    lpl: () => `<h2>Who invested</h2>${S.lps.map((x) => `<div class="ln"><span><b>${e(x.name)}</b><small>${e(x.type)}</small></span><b>${e(x.amount)}</b></div>`).join("")}<p class="fn">Copied from ${esc([...new Set(S.lps.map((x) => plain(x.file).split("/").pop()))].join(" and "))}.</p>`,
    write: (id) => { const d = deal(id); return d && compose("write:" + id, "Write to " + e(d.company), "To the founders", D0.founders(d), "send-founders", id); },
    chase: (id) => { const c = co(id); return c && compose("chase:" + id, "Write to " + e(c.name), "To the founder", D0.update(c), "send-chase", id); },
    reply: (id) => { const i = S.intros.find((x) => x.id === id); return i && compose("reply:" + id, "A kind no", `About ${e(i.company)}, to ${DIRECT.test(i.from) ? "the founders" : esc(person(i.from))}`, i.reply, "send-reply", id); },
    follow: (id) => { const p = S.prospects.find((x) => x.id === id); return p && compose("follow:" + id, "Write to " + e(p.contact), e(p.name), D0.follow(p), "send-follow", id); },
    letter: () => { const k = heads(); return `<h2>${esc(S.letter.quarter)} letter</h2><p class="fn">To your LPs, one mail each</p>${k.html ? `<div class="only"><small>Only you see this</small>${k.html}</div>` : ""}<div class="memo" style="display:block;white-space:pre-line;font:400 17px/1.6 'Lora Variable','Lora',serif;margin-top:14px">${esc(letterText())}</div><div class="lf"><small>You see each mail in the chat first. Nothing goes out until you OK it there.</small>${btn(ic("send") + (k.late ? "Send without it" : "Send for my OK"), "letter-ok", "", "p")}</div>`; },
    "memo-change": (id) => { const d = deal(id); return d && `<h2>Change the memo</h2><p class="fn">${e(d.company)}</p><textarea data-k="memo" aria-label="What to change" placeholder="What should change?">${esc(typed("memo", ""))}</textarea><div class="lf"><small>The Associate redrafts it with quotes from the deck and the call.</small>${btn("Ask", "memo-ok", id, "p")}</div>`; },
    due: () => `<h2>When is the letter due?</h2><form class="duef" id="due-form" style="margin-top:14px"><input type="date" name="due" data-k="due" aria-label="Due date" value="${esc((S.letterPlan || {}).due || "")}" required><button class="b p">Save</button></form>`,
    find: () => `<h2>Find a company</h2><input type="search" name="company" id="fq" data-k="find" placeholder="Name" aria-label="Company name" autocomplete="off"><div id="fr">${found()}</div>`,
    ask: () => `<h2>Ask your agents</h2><textarea data-k="ask" aria-label="Your question" placeholder="What needs me before Monday?">${esc(typed("ask", ""))}</textarea><div class="chips" style="margin-top:12px">${["What changed on our deals this week?", "Which companies have not sent this month's update?", "What is still missing from each data room?"].map((t) => `<button type="button" data-act="idea">${t}</button>`).join("")}</div><div class="lf"><small>The answer comes in the chat.</small>${btn("Ask", "ask-ok", "", "p")}</div>`,
    src: () => `<h2>What this page reads</h2>${[["mail", "mail", "Founder updates, intros and LP mail"], ["cal", "cal", "Partner and board meetings"], ["drive", "folder", "Decks, data rooms and the fund report"]].map(([k, i, t]) => { const g = B.group(k), on = g.ids.filter((x) => B.state(x) === "on")[0], id = on || B.chipId(g) || g.ids[0], c = B.conn(id); return `<div class="ln"><span class="sq">${c && /^data:image\//.test(c.logo || "") ? `<img src="${esc(c.logo)}" alt="">` : ic(i)}</span><span><b>${esc(B.name(id))}</b><small>${t}</small></span>${on ? "<small>Connected</small>" : B.canConnect() ? btn("Connect", "connect", id, "s") : "<small>Not connected</small>"}</div>`; }).join("")}<div class="ln"><span class="sq">${ic("upload")}</span><span><b>Your own files</b><small>Put decks, reports and spreadsheets in data-room</small></span></div>${ADD.picks().map((id) => B.conn(id)).filter((c) => c && !NAMES[c.id]).map((c) => `<div class="ln"><span class="sq">${/^data:image\//.test(c.logo || "") ? `<img src="${esc(c.logo)}" alt="">` : ic("folder")}</span><span><b>${esc(c.name || c.id)}</b><small>News about your deals and companies</small></span><small>${c.state === "connected" && !c.problem ? "Added by you" : "Not connected"}</small></div>`).join("")}<p style="margin-top:16px">${ADD.button()}</p>`,
  };
  const found = () => { const s = typed("find", "").toLowerCase().trim(), m = (x) => plain(x.company || x.name).toLowerCase().includes(s), r = S.deals.filter(m).map((d) => ["deal", d, SN(d.stage)]).concat(S.companies.filter(m).map((c) => ["co", c, "Portfolio"])).slice(0, 7); return r.map(([a, x, k]) => `<button type="button" class="ln" ${attrs(a, x.id)}>${logo(x, 38)}<span><b>${e(x.company || x.name)}</b></span><small>${k}</small></button>`).join("") || none(noCo()); };
  const noCo = () => S.deals.length || S.companies.length ? "No company with that name." : "Your deals and companies show here once you add them.";

  /* ── The strip, example or own, and Update now (family-b.js) ── */
  const TABS = [["today", "Today"], ["mon", "Monday"], ["deals", "Deals"], ["port", "Portfolio"], ["lps", "LPs"]];
  const CONNECT = [{ key: "mail", ids: ["gmail", "outlook"] }, { key: "cal", ids: ["google-calendar", "outlook-calendar"] }, { key: "drive", ids: ["google-drive", "dropbox", "onedrive"] }];
  const NAMES = { gmail: "Gmail", outlook: "Outlook", "google-calendar": "Google Calendar", "outlook-calendar": "Outlook Calendar", "google-drive": "Google Drive", dropbox: "Dropbox", onedrive: "OneDrive" };
  const B = window.FamilyB({
    // Its own words for a hidden strip name a button in each box; here connections have one button, in the menu.
    say: (t) => say(/^Hidden\./.test(t) ? "Hidden. Your connections are still under the plug at the top." : t),
    S, cab: () => cab, app: () => APP, role: () => ROLE, page: () => TOOLS.on() ? "" : S.page, render: () => render(), tabs: TABS, preferNames: true, add: () => ADD,
    ownKey: "venture-capital-own@1", job: "morning-deal-flow", needs: [],
    connect: CONNECT, names: NAMES,
    exampleName: () => plain(S.business), exampleWords: "a made-up fund.", load: () => load(),
    readingWhenEmpty: () => !S.deals.length && !S.intros.length && !S.companies.length,
    reading: { title: "Reading your fund", lead: "Deals, founder updates and meetings, from what you connected. A few minutes. You don't need to do anything." },
  });

  /* ── Add a connection (family-add.js), and Add a tool (family-tools.js): a page the person describes and the Associate
     builds in fund/tools/. A tool is drawn from this page's own glass, type and buttons: --tl-... in index.html, and TOOL_CSS ── */
  const ADD = window.FamilyAdd({
    cab: () => cab, role: () => ROLE, conns: () => S.conns, declared: [].concat(...CONNECT.map((g) => g.ids)), name: (id) => NAMES[id] || "", connect: (id) => B.connect(id), render: () => render(),
    lead: "Your Associate reads what you add here every weekday morning, for news about your deals and companies.",
  });
  // What the --tl-... values do not cover: the lit edge of a panel, the large light figures, a field's tile, and a soft dark
  // backing for text with no panel under it, which the bright edge of the picture can run behind.
  const EDGE = "content:'';position:absolute;inset:0;border-radius:inherit;padding:1.2px;background:linear-gradient(145deg,#ffffff94,#ffffff1f 38%,#ffffff14 62%,#ffffff5c);-webkit-mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);mask:linear-gradient(#000 0 0) content-box exclude,linear-gradient(#000 0 0);pointer-events:none";
  const TOOL_CSS = ".card,.stat,body>.row:has(label){position:relative}.card::before,.stat::before,body>.row:has(label)::before{" + EDGE + "}body>.row:has(label){padding:var(--card-p);border-radius:var(--card-r);background:var(--card);box-shadow:var(--card-sh)}" +
    ".row,.card,.stats,.scroll,table{margin-bottom:18px}.stats{gap:18px}.stat{padding:20px 24px 18px}.stat small{color:var(--text);font-size:15px;font-weight:500}.stat b{font-size:38px;line-height:1.2;font-weight:500;letter-spacing:-.045em}small,.muted,th{font-size:13.5px}h2,h3{letter-spacing:-.015em}body>:is(h2,h3){margin-inline:6px;text-shadow:0 0 5px #040506,0 0 16px #040506}body>p:not(:empty){width:fit-content;margin-inline:6px;background:#040506bf;box-shadow:0 0 12px 8px #040506bf;border-radius:8px}" +
    "label{font-size:13.5px;color:var(--muted)}label :is(input,select,textarea){color:var(--text)}button{transition:scale .15s ease-out,background-color .15s,filter .15s}button:active{transform:none;scale:.96}button:not(.primary):hover{filter:none;background:#ffffff2b}button.primary:hover{filter:brightness(.88)}" +
    ".tag{padding:3px 11px}.tag.bad{background:#fff;color:#0b0d12}.warn,.bad{font-weight:600}:focus-visible{outline:2.5px solid #fff;outline-offset:3px}" +
    "@media(max-width:700px){.stats,.stats+*{gap:12px}.row,.card,.stats,.scroll,table{margin-bottom:12px}.stat{padding:16px 18px}.stat b{font-size:32px}}@media(prefers-reduced-motion:reduce){button:active{scale:none}}@media(prefers-contrast:more){.card,.stat,.scroll{background:#0b0f14}}";
  // Counts each page asked for, so a tool steps aside even for the page it was opened from.
  let asked = 0;
  // A button of a tool or of the strip that goes away when it is pressed hands the focus on, never to the top of the document.
  addEventListener("click", (x) => {
    const b = x.target.closest && x.target.closest('[data-cft="send"],[data-cft="remove"],[data-cft="back"],[data-act="strip-hide"]'); if (!b) return;
    const k = b.dataset.cft, id = b.dataset.id; let n = 0;
    const t = setInterval(() => {
      const a = document.activeElement; if (++n > 60) return clearInterval(t); if (a && a !== document.body && a.offsetParent) return;
      const to = k === "send" ? $('.cftv [data-cft="change"]') : k === "remove" ? $(".cft-t:not([hidden]) button") : k === "back" ? [...$$('dialog[open] [data-cft="show"],#pages [data-cft="show"]')].find((y) => y.dataset.id === id) || $('#pages [data-cft]') : $("#page h1");
      if (to && to.offsetParent) { clearInterval(t); focusOn(to); }
    }, 50);
  }, true);
  const TOOLS = window.FamilyTools({
    cab: () => cab, role: () => ROLE, app: () => APP, agent: ASSOC, who: "Associate", name: "Venture Capital", render: () => render(), leave: () => { shut(); hush(); },
    dataFile: "fund/data/latest.json", exampleFile: "fund/sample.js",
    data: () => ({ example: demo(), data: JSON.parse(JSON.stringify(Object.assign({ business: S.business }, ...LISTS.concat(ONES).map((k) => ({ [k]: S[k] })))).replace(/\s*\[DEMO\]\s*/g, " ")) }),
    accent: ["--pb", "--pi"], css: TOOL_CSS,
    page: { main: "#page", hide: "#page > *", box: [], btn: "b gl", nav: '.nav [data-act="go"]', at: () => S.page + asked + document.documentElement.classList.contains("first-read"),
      head: (name, buttons) => `<header class="ph"><div><p class="hi">Your own tool</p><h1>${name}</h1></div><div class="dec">${buttons}</div></header>` },
    ideas: [
      ["Ownership calculator", "An ownership calculator. I type our check, the size of the round and the value before it, and it shows what we own after this round, and after the next one if we do not invest again."],
      ["First call checklist", "A first call checklist. I pick one of our deals, tick off the questions we always ask, and keep my notes for each company."],
      ["Reserves planner", "A reserves planner. I type what the fund has left to invest and how much to set aside for each of our companies, and it shows what is still free."]],
  });
  /** Each tool has its place in the menu. When they no longer fit beside Update now the menu closes up, and then one "Tools" button holds them all.
   *  While the made-up fund plays as a film they stay out of it. */
  function paintTools() {
    const bar = el("pages"), nav = $(".nav"), ok = cab && !(demo() && cab.film), tabs = ok ? TOOLS.tabs("") : "", key = [tabs, innerWidth, el("runbox").offsetWidth, el("brand").textContent, el("con").hidden].join("|");
    if (key === bar._key && !!tabs === !!bar.querySelector("[data-cft]")) return;
    const a = document.activeElement, k = a && bar.contains(a) && a.dataset.k, set = (h) => { bar.querySelectorAll("[data-cft]").forEach((x) => x.remove()); bar.insertAdjacentHTML("beforeend", h); };
    const tight = () => innerWidth > 700 && (nav.scrollWidth > nav.clientWidth || el("brand").clientWidth < Math.min(el("brand").scrollWidth, 150));
    bar._key = key; nav.classList.remove("close", "snug"); set(tabs);
    if (tabs && tight()) nav.classList.add("close");
    if (tabs && tight()) { set(TOOLS.add("").replace("<button", `<button data-k="tools"${TOOLS.on() ? ' aria-current="page"' : ""}`)); if (tight()) nav.classList.add("snug"); }
    if (k) { const b = [...bar.querySelectorAll("[data-k]")].find((x) => x.dataset.k === k) || bar.querySelector("[data-cft]"); if (b) b.focus({ preventScroll: true }); }
  }

  /* ── Loading. A read that fails, or a file that is not a desk (half written, damaged), never turns the fund's page into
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
    }).then((v) => { if (v === undefined) return null; if (!v || !Array.isArray(v.deals) || LISTS.some((k) => v[k] !== undefined && !rows(v[k]))) throw new Error("not a desk"); return v; });
    const again = (x) => { if (++tries < 3) return new Promise((r) => setTimeout(r, 1200)).then(() => once().catch(again)); throw x; };
    return once().catch(again);
  }
  function load() {
    const v = ++version;
    return Promise.all([readDesk(), B.readJson("data/last-try.json"), B.readJson("data/reading.json")]).then(([l, lastTry, reading]) => {
      if (v !== version) return;
      readFailed = false; S.lastTry = lastTry && typeof lastTry === "object" ? lastTry : null;
      const ran = reading && reading.done && reading.startedAt ? new Date(reading.startedAt).toISOString() : "";
      if (!cab) useSample();
      else if (!l) { if (S.ownView) { S.sample = S.exampleData = false; S.updated = ran || null; apply({}); } else useSample(); }
      else {
        S.sample = false; S.exampleData = /\[DEMO\]/.test(l.business || ""); SHOWN = null;
        if (!S.exampleData) B.goOwn();
        S.updated = S.exampleData ? null : ran || null;
        apply(S.ownView && S.exampleData ? {} : l); hadDesk = true;
      }
      S.loaded = true; render();
    }, () => { if (v !== version) return; readFailed = true; S.loaded = true; S.sample = false; render(); });
  }

  /* ── Drawing. What is being typed or focused stays where it is ── */
  const mark = (a) => [a.dataset.act, a.dataset.id || a.dataset.page || "", a.dataset.v || ""], same = (n, m) => [...n.querySelectorAll("[data-act]")].find((x) => mark(x).join() === m.join());
  const focusOn = (n) => { if (!n) return; if (!n.matches("button,input,textarea")) n.tabIndex = -1; n.focus({ preventScroll: true }); };
  function put(n, html) {
    if (n._html === html) return; const a = document.activeElement, inside = a && n.contains(a), k = inside && a.dataset.k, did = inside && !k && mark(a); let s = null;
    if (k) try { s = [a.selectionStart, a.selectionEnd]; } catch (x) { }
    n.innerHTML = html; n._html = html;
    const b = k ? [...n.querySelectorAll("[data-k]")].find((x) => x.dataset.k === k) : did && did[0] ? same(n, did) : null;
    if (b) { b.focus({ preventScroll: true }); if (s && s[0] != null) try { b.setSelectionRange(s[0], s[1]); } catch (x) { } }
    // What had the focus is gone (a decided deal, a sent mail): the nearest heading takes it, never the top of the document.
    else if (inside) focusOn(n.querySelector("h1") || n.querySelector(".clo"));
  }
  // Browsers without field-sizing get each letter paragraph's height set by hand.
  const grow = () => { if (!CSS.supports("field-sizing", "content")) $$(".ed textarea").forEach((t) => { t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; }); };
  function ind() { const b = $("#pages [aria-current]"), n = el("ind"); if (!b || !n) return; n.style.width = b.offsetWidth + "px"; n.style.height = b.offsetHeight + "px"; n.style.transform = `translate(${b.offsetLeft}px,${b.offsetTop}px)`; }
  /* ── The example film: Cabinet plays the made-up fund (window.cabinet.film). Only its clicks and words are here. Each click
     only changes what shows: the second company low on cash, the partner meeting, the LP letter. ── */
  const START = { page: "today", sel: "", st: "all", f: "all", view: "list", many: 25, all: false, focus: "", justIn: "" };
  const FILM = {
    frame: "#app", start: "film", lang: "en", onReplay: () => fresh(),
    shots: [{}, // the first shot's rest is not waited for, so an empty one goes first and the page can be read
      { rest: 1300, find: '.cash .seg [aria-pressed="false"]' }, { rest: 1500, find: '.monw [data-page="mon"]' }, { rest: 1500, find: '#pages [data-page="lps"]' }],
  };
  let filmOn = false;
  const filming = () => { const f = cab && cab.film; return f ? f.state() : {}; }, playing = () => !!filming().playing;
  /** While the film shows, the page scrolls inside its window. */
  const topTo = (y) => { if (filming().showing) el("app").parentNode.scrollTop = y; else scrollTo(0, y); };
  /** The example as it first was, whatever was pressed in it. */
  function fresh() { shut(); hush(); Object.assign(S, START); useSample(); render(); topTo(0); }
  function filmWords() {
    const j = B.mainJob(), run = !S.running && j && j.lastRun, was = !run ? "" : run.ok === false ? "The last update stopped before it finished. " : run.at ? "The last update found nothing of yours yet. " : "";
    return { title: "This is how your fund looks in Cabinet", made: "A made-up fund", endTitle: "Now, your own fund", button: "Set up my fund",
      line: viewer() ? "The owner of this cabinet can set it up." : was + "Connect your mail, calendar or drive, or add your own files. Cabinet fills this page from them." };
  }
  /** The film shows while the example is the page. The person's own data, an update or a problem takes it away. */
  function paintFilm() {
    const f = cab && cab.film; if (!f) return;
    if (!demo() || readFailed || S.running || S.readErr || S.runErr || !el("reading").hidden) { if (filmOn) { filmOn = false; f.stop(); ind(); } return; }
    const first = !filmOn; filmOn = true;
    // Opened on another page, or on an example someone changed before: it still starts as it first was.
    if (first && (S.page !== "today" || S.exampleData)) return fresh();
    f.play(Object.assign({}, FILM, { words: filmWords(), press: viewer() ? undefined : () => { B.goOwn(); Object.assign(S, START); return B.load().then(() => { topTo(0); focusOn($("#page h1")); }); } }));
    if (first) ind();
  }
  const PG = { today: todayP, mon: monP, deals: dealsP, port: portP, lps: lpsP }; let seen = "";
  function render() {
    if (!S.loaded) return;
    const m = meet(); TABS[1][1] = m && gap(today(), m.day) < 7 ? wday(m.day) : "Meeting";
    TOOLS.sync(); B.paint(); el("brand").textContent = (!document.documentElement.classList.contains("first-read") && plain(S.business)) || "Venture Capital"; el("brand").title = el("brand").textContent;
    $$(".nav [data-w]").forEach((x) => { x.hidden = viewer(); });
    const on = ["mail", "cal", "drive"].map((k) => B.group(k).ids.filter((x) => B.state(x) === "on")[0]).filter(Boolean).map((id) => B.conn(id)).filter((c) => /^data:image\//.test(c.logo || ""));
    // One button for connections: their logos, or a plug while there are none. With the strip open and nothing connected, the strip says it.
    el("con").hidden = !on.length && !el("strip").hidden; el("con").classList.toggle("bare", !on.length); put(el("con"), ic("plug") + on.map((c) => `<span><img src="${esc(c.logo)}" alt=""></span>`).join(""));
    paintTools();
    el("read-problem").hidden = !readFailed; el("read-problem-text").textContent = readFailed ? "Your fund could not be loaded." + (hadDesk ? " This is the last copy." : "") : "";
    el("foot").textContent = demo() ? "This is a made-up fund. Nothing is ever sent without your OK." : "Nothing is sent without your OK.";
    if (readFailed && !hadDesk) { put(el("page"), ""); paintFilm(); return; }
    put(el("page"), PG[S.page]()); drawSheet(); grow(); deck(); ind();
    const tool = TOOLS.on(), here = tool ? "tool:" + tool.id : S.page;
    if (seen !== here) { if (!seen) requestAnimationFrame(() => requestAnimationFrame(() => el("ind").classList.add("on"))); seen = here; document.title = (tool ? [0, tool.name] : TABS.find((t) => t[0] === S.page) || TABS[0])[1] + " · Venture Capital"; }
    paintFilm();
  }
  new MutationObserver(ind).observe(el("pages"), { childList: true }); addEventListener("resize", () => { if (S.loaded) paintTools(); ind(); grow(); }); if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { ind(); grow(); });

  /* ── Places: each page is a step in the browser's history, kept for this tab because Cabinet reloads without the address ── */
  const PLACE = "venture-capital.place";
  function visit(page, change) {
    asked++;
    // The film's own press only shows the page: no step in the browser's history, and nobody's focus is taken.
    if (playing()) { S.sel = ""; S.page = PG[page] ? page : "today"; Object.assign(S, change || {}); render(); topTo(0); return; }
    try { history.replaceState({ y: scrollY }, ""); } catch (x) { } S.sel = ""; S.many = 25; S.page = PG[page] ? page : "today"; Object.assign(S, change || {}); shut(); try { history.pushState({ y: 0 }, "", location.pathname + location.search + "#" + S.page); sessionStorage.setItem(PLACE, S.page); } catch (x) { } render(); topTo(0); focusOn($("#page h1")); }
  const fromHash = (h) => { const p = String(h || "").replace(/^#/, ""); S.page = PG[p] ? p : "today"; };
  addEventListener("popstate", (x) => { asked++; fromHash(location.hash); try { sessionStorage.setItem(PLACE, S.page); } catch (y) { } shut(); render(); topTo((x.state && x.state.y) || 0); focusOn($("#page h1")); });
  let begin = location.hash; if (!begin) try { begin = sessionStorage.getItem(PLACE) || ""; } catch (x) { } fromHash(begin);

  /* ── What each press does ── */
  const IN = (id) => S.intros.find((x) => x.id === id), exact = (t) => `The mail, word for word:\n\n${t}\n\nShow it to me first as one SEND_EMAIL card. Send it once, only after I press Send on the card`;
  /** Sends what was typed to the chat; done runs once it is there. */
  const mail = (key, was, agent, head, done) => { const t = typed(key, was).trim(); if (!t) return say("Write a few words first."); ask(agent, `${head}\n\n${exact(t)}.`).then((ok) => { if (!ok) return; keep(key, null); shut(); if (done) done(); }); };
  const DO = {
    undo() { const f = undoFn; hush(); if (f) f(); }, hush: () => hush(), "retry-data": () => load(), close: () => shut(),
    go: (b) => visit(b.dataset.page), goq: () => visit("deals", { st: quietDeals().length ? "quiet" : "all", view: "list" }), sel: (b, id) => visit("mon", { sel: id }), pick: (b, id) => { S.sel = id; render(); },
    focus: (b, id) => { S.focus = id; render(); }, view: (b, id) => { S.view = id; render(); }, st: (b, id) => { S.st = id; S.many = 25; render(); }, more: () => { const n = S.many; S.many += 25; render(); const l = $$(".dr[data-act]"); focusOn(l[n]); tell(`${l.length} deals shown`); }, f: (b, id) => { S.f = id; render(); }, all: () => { S.all = !S.all; render(); },
    deal: (b, id) => sheet("deal", id), co: (b, id) => sheet("co", id), intros: () => sheet("intros"), fund: () => sheet("fund"), lpl: () => sheet("lpl"), write: (b, id) => { hush(); sheet("write", id); }, chase: (b, id) => sheet("chase", id), reply: (b, id) => sheet("reply", id), follow: (b, id) => sheet("follow", id), "memo-change": (b, id) => sheet("memo-change", id), due: () => sheet("due"), src: () => sheet("src"), ask: (b, id) => { if (!id) return sheet("ask"); const on = b.getAttribute("aria-pressed") === "true"; act("ask", { board: b.dataset.board, id, done: !on }, on ? "Open again." : "Marked done."); },
    find: () => { keep("find", null); sheet("find"); el("fq").focus(); },
    decide: (b, id, v) => { S.sel = ""; const d = deal(id), n = plain(d.company); act("decide", { id, v }, v === "pass" ? `Passed on ${n}.` : `${n}: ${choices(d).find((x) => x[0] === v)[1].toLowerCase()}.`, { v: null }, v === "pass" ? `<button type="button" ${attrs("write", id)}>Write to them</button>` : ""); }, undecide: (b, id) => { S.sel = id; act("decide", { id, v: null }); },
    move: (b, id, v) => { const d = deal(id), was = d.stage; if (was !== v) act("move", { id, stage: v }, v === "passed" ? `Passed on ${plain(d.company)}.` : `${plain(d.company)} moved to ${SN(v)}.`, { stage: was }); },
    status: (b, id, v) => act("status", { id, status: v }, `${plain(co(id).name)}: ${FUND[v][1].toLowerCase()}.`, stat(co(id)) ? { status: stat(co(id)) } : null),
    meet: (b, id) => { S.justIn = id; act("intro", { id, action: "add" }, `${plain(IN(id).company)} is in your deals, at First call.`, { action: "undo" }); },
    passi: (b, id) => act("intro", { id, action: "pass" }, `Passed on ${plain(IN(id).company)}. A kind no is ready to send.`, { action: "undo" }),
    news: (b, id) => { const n = S.news.find((x) => x.id === id); keep("para:news-" + id, null); act("news", { id, on: !n.in }); },
    setup: () => ask(ASSOC, "Help me set up my pipeline here. Ask me where my deals live now (a spreadsheet, a CSV export or my mail), bring them in with deals, and find the weekly partner meeting on my calendar.", "Asked. The Associate answers in the chat."),
    "setup-port": () => ask(ANALYST, "Help me set up the portfolio here. Ask me which companies we hold and who sits on each board, find their monthly updates in my mail, and save them with companies.", "Asked. The Portfolio analyst answers in the chat."),
    "setup-lps": () => ask(ANALYST, "Bring in our LPs. Ask me which spreadsheet has each LP and what they committed, keep it in data-room/fund-admin/, and save each one with lps, its amount and row copied word for word.", "Asked. The Portfolio analyst answers in the chat."),
    "draft-letter": () => ask(ANALYST, "Draft the next LP letter from the fund admin's newest report and the news on the page. Save it with letter for my review. Send nothing.", "Asked. The draft shows here once it is saved."),
    "send-founders": (b, id) => { const d = deal(id), m = docs(id).filter((x) => !x.file && !x.askedOn); mail("write:" + id, D0.founders(d), ASSOC, `Write to the founders of ${plain(d.company)} (deal id ${id}). Find their address in my mail with them, and ask me when it is not there.`, d.stage === "diligence" ? () => m.reduce((p, c) => p.then(() => post("check", { id: c.id, action: "asked" })), Promise.resolve()).then(() => render()) : null); },
    "send-chase": (b, id) => { const c = co(id); mail("chase:" + id, D0.update(c), ANALYST, `Ask the founder of ${plain(c.name)} (company id ${id}) for their update. Find the address in my mail with them, and ask me when it is not there.`, () => act("company", { id, action: "asked" })); },
    "send-reply": (b, id) => { const i = IN(id), k = "reply:" + id, t = typed(k, i.reply).trim(); (t && t !== i.reply && !demo() && cab ? post("intro", { id, reply: t }) : Promise.resolve(true)).then((ok) => ok && mail(k, i.reply, ASSOC, `Send this no thanks about ${plain(i.company)} to ${DIRECT.test(i.from) ? "the founders" : plain(i.from)} (intro id ${id}), as an answer to "${plain(i.subject)}". Find the address in that mail. Once it is sent, run node fund/fund.mjs intro replied ${id}.`, () => act("intro", { id, action: "asked" }))); },
    "send-follow": (b, id) => { const p = S.prospects.find((x) => x.id === id); mail("follow:" + id, D0.follow(p), ANALYST, `Write to ${plain(p.contact)} at ${plain(p.name)} (prospect id ${id}). Find their address in my mail with them, and ask me when it is not there.`, () => act("prospect", { id, action: "asked" })); },
    "send-letter": () => saveParas().then((ok) => ok && sheet("letter")),
    "letter-ok": () => ask(ANALYST, `Send our ${S.letter.quarter} letter to our LPs. Use the LP addresses in my mail or notes.md, and ask me for any you do not have. Make one SEND_EMAIL card for each LP, with only that LP's address in "to". Never put two LPs in one mail and never use cc: no LP may see who the others are.\n\nThe mail, word for word:\n\n${letterText()}\n\nShow me the cards first. Send each one once, only after I press Send on it. Once they are all sent, run node fund/fund.mjs letter sent.`).then((ok) => { if (ok) { shut(); act("letter", { action: "asked" }); } }),
    "memo-ok": (b, id) => { const t = typed("memo", "").trim(); if (!t) return say("Say what should change first."); ask(ASSOC, `Change the investment memo for ${plain(deal(id).company)}: ${t} Quote the deck and the founder call transcript word for word, check each quote with fund.mjs quote, and save it with memo. Send nothing.`, "Asked. The memo changes here once it is redrafted.").then((ok) => { if (ok) { keep("memo", null); shut(); } }); },
    idea: (b) => { keep("ask", b.textContent); const t = body.querySelector('[data-k="ask"]'); t.value = b.textContent; t.focus(); },
    "ask-ok": () => { const t = typed("ask", "").trim(); if (!t) return say("Write your question first."); const a = ["port", "lps"].includes(S.page) || /portfolio|update|runway|letter|\bLPs?\b/i.test(t) ? ANALYST : ASSOC; ask(a, t, "Asked. The answer comes in the chat.").then((ok) => { if (ok) { keep("ask", null); shut(); } }); },
  };
  document.addEventListener("click", (x) => { const b = x.target.closest && x.target.closest("[data-act]"); if (b && !b.closest("#toast") && !el("toast").hidden) hush(); if (b && DO[b.dataset.act]) DO[b.dataset.act](b, b.dataset.id, b.dataset.v); });
  el("skip").addEventListener("click", (x) => { x.preventDefault(); focusOn($("#page h1") || el("page")); });
  document.addEventListener("submit", (x) => { x.preventDefault(); if (x.target.id === "due-form") { const due = x.target.querySelector("input").value; if (!due) return; act("dates", { due }, `The letter is due ${long(due)}.`).then((j) => { if (j) { keep("due", null); shut(); } }); } });
  /* The letter saves a moment after the last key, one paragraph at a time. */
  let pt = 0, ft = 0; const SENT = {};
  function saveParas() {
    clearTimeout(pt); if (!S.letter || !cab || viewer()) return Promise.resolve(!!S.letter);
    // Against what was sent last, not only what is on disk: words put back while a save is on its way are saved again.
    const todo = S.letter.paras.filter((p) => { const k = "para:" + p.id; return k in TXT && TXT[k].trim() !== (k in SENT ? SENT[k] : p.text); });
    return todo.reduce((p, x) => p.then((ok) => { const k = "para:" + x.id, t = TXT[k]; if (t == null) return ok; if (!t.trim()) { say("A paragraph needs a few words."); return false; } SENT[k] = t.trim(); return post("letter", { id: x.id, text: t }).then((j) => { if (SENT[k] === t.trim()) delete SENT[k]; if (j && TXT[k] === t) keep(k, null); return ok && !!j; }); }), Promise.resolve(true)).then((ok) => { if (!document.activeElement || !/^para:/.test(document.activeElement.dataset.k || "")) render(); return ok; });
  }
  document.addEventListener("input", (x) => { const k = x.target.dataset && x.target.dataset.k; if (!k) return; keep(k, x.target.value); if (k === "find") { put(el("fr"), found()); clearTimeout(ft); ft = setTimeout(() => { const n = el("fr") ? el("fr").querySelectorAll("button").length : 0; tell(n ? pl(n, "company", "companies") : noCo()); }, 500); } if (/^para:/.test(k)) { grow(); clearTimeout(pt); pt = setTimeout(saveParas, 900); } });
  document.addEventListener("focusout", (x) => { if (/^para:/.test((x.target.dataset && x.target.dataset.k) || "")) setTimeout(saveParas, 0); });

  B.start({
    bridge: (c) => { cab = c; },
    here: (h) => { HERE = h; if (h.appPath) APP = h.appPath; if (h.role) ROLE = h.role; document.documentElement.classList.toggle("day", h.theme === "light"); try { const v = JSON.parse(localStorage.getItem(TKEY) || "null"); if (v && v.at === place() && v.txt) TXT = v.txt; } catch (x) { } },
  });
})();
