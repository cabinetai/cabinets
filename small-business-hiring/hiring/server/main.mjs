// The Hiring page's own server. Cabinet starts it once the cabinet's owner has allowed it, and the page reaches it at
// /api/app-server/run/<cabinet>/<app>/~/<route>. It writes what a person does by hand, through the same helper the
// Hiring Assistant uses (lib.mjs). Every route answers { ok, data } with the new records, or { error }.
//
//   POST /example {}                      before the first change on the example: the example becomes the saved records
//   POST /reset-example {}                the example as it was shipped
//   POST /leave-example {}                the person's own desk: the saved example goes
//   POST /job      { role?, title, pay, hours, place, about, by, need, colour, mustHaves: [{ id?, text }], me }
//                                         a new job, or changes to one; writes "<Title> job ad.md"
//   POST /post     { role, id?, site, url, until, remove? }   where the ad is posted. The person posts it; this keeps the link
//   POST /close    { role }               closes the job and writes a reply to everyone without a final answer
//   POST /reopen   { role }
//   POST /mark     { candidate, must, mark }           set a mark by hand; mark null puts back what was read
//   POST /answer   { candidate, kind, body?, ... }     interview { at, video, booking } (links), maybe { until },
//                                         no { must, tell } or no { why, tell } (chose, withdrew, absent),
//                                         ask { musts }, offer { pay, start }, remind. Writes the email, sends nothing
//   POST /undo     { candidate }          the state before the last answer, and its email goes if that has not gone out
//   POST /cancel   { candidate }          the interview is off; writes the email that says so when they were told of it
//   POST /mail     { candidate, mail, body }    the person's own words for the waiting email
//   POST /approve  { candidates, how }    "card": approved, the page then asks for its card in the chat; "hand": the
//                                         person copied it and sends it themselves
//   POST /asked    { candidates }         the card was asked for in the chat
//   POST /takeback { candidate }          the approved email waits for approval again
//   POST /sent     { candidate }          the person says it went out
//   POST /notes    { candidate, notes: { <must>: text } }     after an interview
//   POST /reply    { candidate, yes }     what they said to the offer
//   POST /task     { candidate, task, done }
//   POST /remove   { candidate }          deletes someone: their page, emails, words and CV file
//   POST /person   { role, name, email, now, phone }   an applicant added by hand
//   POST /cv?candidate=<id>&name=<file name>   the CV file itself as the body: kept, read, and shown with its links
//   POST /hours    { from, to, mins }     the person's interview hours, Monday to Friday
//   GET  /ledger                          the records, for a page that could not read a large file
//   GET  /ping
//
// Every body can carry zone, the time zone of the person's computer: Cabinet itself can run in another one.
// It never sends an email, never posts the ad and never adds a calendar event.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { keepCv, MAX_FILE } from "./cv.mjs";
import { C, No, locked, newCv, trace, build, commit, current, exampleNow, leaveExample, day, clock, root, shown, adFile, meOf, waiting, slotProblem, hoursOf, offJob, MARKS, MAX_MUSTS } from "./lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "", APP = process.env.CABINET_APP_PATH || "", WS = process.env.CABINET_WORKSPACE || "";
const LIMIT = 128 * 1024, DAY = /^\d{4}-\d\d-\d\d$/;

const no = (message, code) => { throw new No(message, code); };
const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
function who(req) {
  try { const u = JSON.parse(decodeURIComponent(req.headers["x-cabinet-user"] || "")); return { name: String((u && u.name) || "").trim().slice(0, 60) || "the owner", role: (u && u.role) || "owner" }; }
  catch { return { name: "the owner", role: "owner" }; }
}
function body(req, raw) {
  return new Promise((resolve, reject) => {
    // Past the cap the rest is read and dropped, so the answer still reaches the page.
    let size = 0; const chunks = [], LIMIT_NOW = raw || LIMIT;
    req.on("data", (c) => { size += c.length; if (size <= LIMIT_NOW) chunks.push(c); });
    req.on("end", () => { if (size > LIMIT_NOW) return reject(new No(raw ? "That file is larger than 15 MB." : "That is too long to save.")); if (raw) return resolve(Buffer.concat(chunks)); try { const v = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}; if (!v || typeof v !== "object" || Array.isArray(v)) throw 0; resolve(v); } catch { reject(new No("The request was not readable.")); } });
    req.on("error", reject);
  });
}
const line = (v, max = 160) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const words = (v, max = 6000) => String(v == null ? "" : v).replace(/\r\n/g, "\n").trim().slice(0, max);
const slug = (s, or) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "") || or;
const free = (base, taken) => { let id = base; for (let n = 2; taken(id); n++) id = `${base}-${n}`; return id; };
const list = (v) => (Array.isArray(v) ? v : []);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// One line into decisions.md, the record of who decided what and why.
function log(text, today) {
  const file = path.join(root, "decisions.md");
  const page = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "# Decisions\n\nEvery choice made on the Hiring page: who, when and why. Written by the page, never by hand.\n\n";
  fs.writeFileSync(file, page.replace(/\s*$/, "\n") + `- ${today}: ${text}\n`);
}
const roleOf = (l, id) => l.roles.find((r) => r.id === id) || no("That job is not here any more. Reload and try again.", 404);
const personOf = (l, id) => l.candidates.find((c) => c.id === id) || no("That applicant is not here any more. Reload and try again.", 404);

/** An approved email can be in the chat already, or on its way: nothing takes its place until it is taken back or sent. */
const held = (c) => { const m = waiting(c); return m && m.approved ? m : null; };
const freeMail = (c) => { const m = held(c); if (m) no(`You already approved an email to ${c.name} (${C.KIND[m.kind].toLowerCase()}). Take it back or mark it as sent first.`, 409); };
/** Where someone stood before this answer, so that taking it back puts them there again. */
const STATE = ["choice", "interview", "met", "past", "offer", "closed"];
const remember = (c) => { c.before = [...list(c.before), JSON.parse(JSON.stringify(Object.fromEntries(STATE.map((k) => [k, c[k]]))))].slice(-6); };
const restore = (c) => { const s = c.before.pop(); if (!c.before.length) delete c.before; for (const k of STATE) if (s[k] === undefined) delete c[k]; else c[k] = s[k]; };
/** A new waiting email in place of any other that has not gone out. */
function write(l, c, kind, f, text) {
  const r = roleOf(l, c.role), today = clock(l).slice(0, 10), made = C.mailText(kind, c, r, f, meOf(l), today);
  // The id is never used twice, so words typed for one email cannot end up in the next.
  c.mails = [...list(c.mails).filter((m) => m.sent), { id: `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, kind, ...(kind === "interview" && C.round(c) ? { round: C.round(c) } : {}), subject: made.subject, body: words(text) || made.body, at: today }];
}
const dropWaiting = (c) => { c.mails = list(c.mails).filter((m) => m.sent); };

/* Each route changes l and returns the line for decisions.md (or nothing), or { say, ...extra for the page }. */
const ROUTES = {
  job(l, b, me) {
    const title = line(b.title, 60), old = b.role ? roleOf(l, b.role) : null;
    if (!title) no("Give the job a title.");
    if (old && b.seen && b.seen !== C.print(old)) no("This job was changed in another window while you had it open here. Copy what you wrote, close this, and open it again.", 409);
    if (l.roles.some((r) => r !== old && r.status !== "closed" && r.title.toLowerCase() === title.toLowerCase())) no(`There is already an open job called ${title}.`, 409);
    const given = list(b.mustHaves).map((m) => ({ id: m && m.id, text: line(m && m.text, 90) })).filter((m) => m.text);
    if (!given.length) no("Add at least one must-have: what the job needs on day one.");
    if (given.length > MAX_MUSTS) no("Five must-haves at most. Keep what the job needs on day one.");
    if (b.by && !DAY.test(b.by)) no("Give the day the job must be filled by.");
    const r = old || { id: free(slug(title, "job"), (id) => l.roles.some((x) => x.id === id)), status: "open", opened: clock(l).slice(0, 10), posts: [], guide: {}, mustHaves: [] };
    // The same words keep their marks. New or changed words are read fresh.
    const used = new Set(), next = [];
    for (const g of given) {
      const keep = r.mustHaves.find((m) => m.text === g.text && !used.has(m.id));
      const id = keep ? keep.id : free(slug(g.text, "must"), (x) => used.has(x) || r.mustHaves.some((m) => m.id === x));
      used.add(id); next.push({ id, text: g.text });
    }
    const gone = r.mustHaves.filter((m) => !used.has(m.id));
    for (const c of l.candidates.filter((x) => x.role === r.id)) for (const m of gone) {
      if ((c.notes || {})[m.id]) no(`Your interview notes on ${c.name} are about "${m.text}". Keep it as it is, or clear those notes first.`, 409);
      delete (c.checks || {})[m.id];
    }
    if (!same(next, r.mustHaves)) { r.mustHaves = next; r.mustsBy = me; }
    if (!old) l.roles.push(r);
    const was = old && adFile(old);
    Object.assign(r, { title, by: b.by || undefined, need: Math.round(+b.need) || r.need || 1, colour: C.COLOURS.includes(b.colour) ? b.colour : r.colour, ad: { about: words(b.about, 600), pay: line(b.pay), hours: line(b.hours), place: line(b.place) } });
    if (b.me && typeof b.me === "object") {
      const mail = line(b.me.mail, 120);
      if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) no("That email address is not complete.");
      Object.assign(l, { name: line(b.me.name, 60), business: line(b.me.business, 80), mail, meBy: me });
    }
    return { say: `${r.title}: ${old ? "job changed" : "new job"} by ${me}. Must-haves: ${next.map((m) => `"${m.text}"`).join(", ")}.`, role: r.id, was };
  },
  post(l, b, me) {
    const r = roleOf(l, b.role), at = r.posts.findIndex((p) => p.id === b.id), old = r.posts[at];
    if (b.id && !old) no("That posting is not here any more. Reload and try again.", 404);
    if (b.remove) { r.posts.splice(at, 1); return `${r.title}: the ad on ${C.SITES[old.site]} was marked taken down by ${me}.`; }
    const site = old ? old.site : b.site;
    let url = line(b.url, 500);
    if (!C.SITES[site]) no("Pick the site the ad is on.");
    if (url && !/^[a-z][a-z0-9+.-]*:/i.test(url)) url = "https://" + url;
    try { const u = new URL(url); if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) throw 0; } catch { no("Paste the link to your ad, starting with https://"); }
    if (b.until && !DAY.test(b.until)) no("Give the day the ad ends.");
    const p = { id: old ? old.id : free("p1", (id) => r.posts.some((x) => x.id === id)), site, url, on: old ? old.on : clock(l).slice(0, 10), until: b.until || undefined };
    if (old) r.posts[at] = p; else r.posts.push(p);
    return `${r.title}: ${old ? "posting updated" : "posted"} on ${C.SITES[site]} by ${me}, ${url}${p.until ? `, until ${p.until}` : ""}.`;
  },
  close(l, b, me) {
    const r = roleOf(l, b.role), now = clock(l), all = l.candidates.filter((x) => x.role === r.id && ["new", "maybe", "interview", "met"].includes(C.stepOf(x))); let n = 0;
    const out = all.filter(held); if (out.length) no(`You approved an email to ${out.map((c) => c.name).join(", ")} that has not gone out. Take it back or mark it as sent first.`, 409);
    r.status = "closed"; r.closed = now.slice(0, 10);
    for (const c of all) { const f = C.known(c, now); remember(c); c.closed = r.closed; write(l, c, "closed", f); n++; }
    return `${r.title}: closed by ${me}. ${n} ${n === 1 ? "reply" : "replies"} written.`;
  },
  reopen(l, b, me) {
    const r = roleOf(l, b.role);
    r.status = "open"; delete r.closed;
    // Someone whose reply has not gone out is back where they were.
    for (const c of l.candidates.filter((x) => x.role === r.id && x.closed)) { const m = waiting(c); if (m && m.kind === "closed" && !m.approved) { dropWaiting(c); if (list(c.before).length) restore(c); delete c.closed; } }
    return `${r.title}: opened again by ${me}.`;
  },
  mark(l, b, me) {
    const c = personOf(l, b.candidate), r = roleOf(l, c.role), m = r.mustHaves.find((x) => x.id === b.must) || no("That must-have is not on this job any more. Reload and try again.", 404);
    if (b.mark != null && !MARKS.includes(b.mark)) no("A mark is yes, no or not clear.");
    c.checks = c.checks || {};
    const e = c.checks[m.id] || (c.checks[m.id] = { mark: "unclear", quote: null }), was = shown(e);
    if (b.mark == null || b.mark === e.mark) delete e.hand; else e.hand = { mark: b.mark, by: me, on: clock(l).slice(0, 10) };
    return shown(e) === was ? null : `${c.name}, ${r.title}: "${m.text}" changed from ${was} to ${shown(e)} by ${me}.`;
  },
  answer(l, b, me) {
    const c = personOf(l, b.candidate), r = roleOf(l, c.role), now = clock(l), today = now.slice(0, 10), step = C.stepOf(c), f = C.known(c, now);
    const from = { interview: ["new", "maybe", "interview", "met"], maybe: ["new", "met"], no: ["new", "maybe", "met", "interview"], ask: ["new"], offer: c.met ? ["met", "maybe"] : ["met"], remind: ["offer"] }[b.kind] || no("That is not an answer this page knows.");
    if (!from.includes(step)) no(`${c.name} was already answered. Reload to see where they stand.`, 409);
    freeMail(c);
    if (!["ask", "remind"].includes(b.kind)) remember(c);
    const choose = (what, more) => { c.choice = { what, by: me, on: today, ...more }; };
    let why = "";
    if (b.kind === "interview") {
      const link = (v, what) => { v = line(v, 500); if (v && !/^https?:\/\//i.test(v)) v = "https://" + v; try { if (v && !new URL(v).hostname.includes(".")) throw 0; } catch { no(`Paste the link to your ${what}, starting with https://`); } return v.replace(/^http:/i, "https:"); };
      const booking = link(b.booking, "booking page"), at = booking ? null : b.at || null, video = at ? link(b.video, "video call") : "";
      if (booking) l.booking = booking; if (video) l.video = video;
      if (at) { const bad = slotProblem(l, c.id, at, now); if (bad) no(bad + ".", 409); }
      // Meeting someone again: the earlier interview is kept, and its notes stay.
      if (c.met) { c.past = [...list(c.past), { at: (c.interview || {}).at, met: c.met }]; delete c.met; delete c.interview; choose("interview"); }
      Object.assign(f, { at, video, booking, mins: hoursOf(l).mins, ...C.invite(c, at) });
      choose("interview");
      c.interview = { at: at || undefined, mins: f.mins, video: video || undefined, by: me, on: today };
      why = at ? ` for ${at}` : ", asked for times that suit them";
    }
    if (b.kind === "maybe") {
      if (!DAY.test(b.until || "") || b.until < today) no("Pick the day you will decide by.");
      f.until = b.until; choose("hold", { until: b.until }); why = `, an answer by ${b.until}`;
    }
    if (b.kind === "no") {
      const m = r.mustHaves.find((x) => x.id === b.must), own = Object.hasOwn(C.WHY, b.why || "") ? C.WHY[b.why][0] : "";
      if (!m && !own) no("Pick the reason. It is kept in your records.");
      const met = (x) => shown((c.checks || {})[x.id]) === "yes";
      if (m && step === "new" && met(m)) no(`"${m.text}" is marked yes for ${c.name}. Pick one that is not, or another reason.`, 409);
      Object.assign(f, m ? { must: m.id } : { why: b.why }, { tell: !!b.tell });
      choose("no", m ? { must: m.id, reason: m.text } : { why: b.why, reason: own }); why = m ? `. What was missing: "${m.text}"` : `. ${own}`;
    }
    if (b.kind === "ask") {
      f.musts = list(b.musts).filter((id) => r.mustHaves.some((m) => m.id === id));
      if (!f.musts.length) no("Pick what you want to ask about.");
    }
    if (b.kind === "offer") {
      Object.assign(f, { pay: line(b.pay, 80), start: b.start });
      if (!f.pay) no("Say what the job pays.");
      if (!DAY.test(f.start || "") || f.start < today) no("Pick the first day.");
      c.offer = { pay: f.pay, start: f.start, on: today, by: me };
      why = `: ${f.pay}, first day ${f.start}`;
    }
    // Someone who took themselves out has their answer already.
    if (b.kind === "no" && b.why === "withdrew" && !b.mail) dropWaiting(c); else write(l, c, b.kind, f, b.body);
    const label = { interview: "Interview", maybe: "Maybe later", no: "No", ask: "A question", offer: "Offer", remind: "Offer reminder" }[b.kind];
    return `${c.name}, ${r.title}: ${label}, chosen by ${me}${why}.`;
  },
  undo(l, b, me) {
    const c = personOf(l, b.candidate), r = roleOf(l, c.role), m = waiting(c);
    freeMail(c); dropWaiting(c);
    if (m && ["ask", "remind", "cancel"].includes(m.kind)) return null; // an email with no answer behind it
    const step = C.stepOf(c);
    if (step === "new") return null;
    if (list(c.before).length) restore(c); // people answered before this was kept go one step back instead
    else if (c.offer) { if (c.offer.answer) { delete c.offer.answer; delete c.offer.answered; } else delete c.offer; }
    else if (c.closed) delete c.closed;
    else if (c.choice.what !== "interview" && c.met) c.choice = { what: "interview", by: me, on: clock(l).slice(0, 10) };
    else { delete c.choice; delete c.interview; delete c.met; }
    return `${c.name}, ${r.title}: the last answer was taken back by ${me}.`;
  },
  cancel(l, b, me) {
    const c = personOf(l, b.candidate), r = roleOf(l, c.role), at = C.known(c, clock(l)).cancel, last = list(c.past).pop();
    if (C.stepOf(c) !== "interview") no(`${c.name} has no interview to cancel.`, 409);
    freeMail(c); dropWaiting(c); delete c.before;
    // After a second interview is cancelled, the first one still happened.
    if (last) { c.past = c.past.slice(0, -1); if (!c.past.length) delete c.past; c.met = last.met; if (last.at) c.interview = { at: last.at, by: me }; else delete c.interview; } else { delete c.choice; delete c.interview; }
    if (at) write(l, c, "cancel", { at });
    return `${c.name}, ${r.title}: the interview was cancelled by ${me}.`;
  },
  mail(l, b) {
    const c = personOf(l, b.candidate), m = waiting(c) || no("That email is not waiting any more.", 409);
    if (b.mail && b.mail !== m.id) no("That email was replaced by a newer one. Open it again.", 409);
    if (m.approved) no("You already approved this email. Take it back to change it.", 409);
    m.body = words(b.body) || no("Write the email first.");
  },
  approve(l, b, me) {
    const today = clock(l).slice(0, 10), cs = list(b.candidates).map((id) => personOf(l, id)), names = [];
    for (const c of cs) {
      const m = waiting(c); if (!m || m.approved) continue;
      if (b.mails && b.mails[c.id] && b.mails[c.id] !== m.id) no(`The email to ${c.name} was replaced by a newer one. Read it first.`, 409);
      if (m.kind === "interview" && c.interview && c.interview.at && c.interview.at <= clock(l)) no(`The interview time in the email to ${c.name} has passed. Change the time first.`, 409);
      m.approved = today; names.push(`${c.name} (${C.KIND[m.kind]})`);
      if (b.how === "hand") m.how = "hand";
      // In the example nothing goes out: it only shows how it looks afterwards.
      if (l.sample) m.sent = today;
    }
    if (!names.length) no("There is no email waiting for your approval.", 409);
    return `Email approved by ${me}${b.how === "hand" ? ", copied to send by hand" : ""}: ${names.join(", ")}.`;
  },
  asked(l, b) { for (const id of list(b.candidates)) { const m = waiting(personOf(l, id)); if (m && m.approved) m.asked = true; } },
  takeback(l, b, me) {
    const c = personOf(l, b.candidate), m = waiting(c);
    if (!m || !m.approved) no("That email is not waiting to go out.", 409);
    delete m.approved; delete m.asked; delete m.how;
    return `${c.name}: the approved email was taken back by ${me}.`;
  },
  sent(l, b, me) {
    const c = personOf(l, b.candidate), m = waiting(c);
    if (!m || !m.approved) no("That email is not waiting to go out.", 409);
    m.sent = clock(l).slice(0, 10);
    return `${c.name}: ${C.KIND[m.kind]} marked sent by ${me}.`;
  },
  notes(l, b, me) {
    const c = personOf(l, b.candidate), r = roleOf(l, c.role);
    if (!["interview", "met"].includes(C.stepOf(c))) no("Notes are for people you are interviewing.", 409);
    const given = b.notes && typeof b.notes === "object" ? b.notes : {}; c.notes = c.notes || {};
    for (const m of r.mustHaves) if (given[m.id] !== undefined) { const said = words(given[m.id], 600); if (said) c.notes[m.id] = { said, by: me, on: clock(l).slice(0, 10) }; else delete c.notes[m.id]; }
    if (!c.met) { if (!Object.keys(c.notes).length && !b.met) no("Write at least one note first, or press We met, no notes."); remember(c); c.met = clock(l).slice(0, 10); }
    // An invite that was never approved makes no sense after the meeting.
    if (!held(c)) dropWaiting(c);
    return `${c.name}, ${r.title}: interview notes written by ${me}.`;
  },
  reply(l, b, me) {
    const c = personOf(l, b.candidate), r = roleOf(l, c.role);
    if (C.stepOf(c) !== "offer") no(`${c.name} has no open offer.`, 409);
    if (!held(c)) dropWaiting(c);
    remember(c);
    c.offer.answer = b.yes ? "yes" : "no"; c.offer.answered = clock(l).slice(0, 10);
    return `${c.name}, ${r.title}: said ${c.offer.answer} to the offer, recorded by ${me}.`;
  },
  task(l, b) {
    const c = personOf(l, b.candidate), i = +b.task;
    if (!C.TASKS[i] || C.stepOf(c) !== "hired") no("That step is not on the list.");
    c.tasks = c.tasks || {}; if (b.done) c.tasks[i] = clock(l).slice(0, 10); else delete c.tasks[i];
  },
  person(l, b, me) {
    const r = roleOf(l, b.role), name = line(b.name, 80), email = line(b.email, 120).toLowerCase();
    if (!name) no("Add their name.");
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) no("That email address is not complete.");
    if (email && l.candidates.some((c) => c.role === r.id && (c.email || "").toLowerCase() === email)) no("Someone with that email address already applied for this job.", 409);
    const bad = offJob(b.now, r.title, [name, l.business, l.name]);
    if (bad) no(`"${bad}" is about a person's life. Write only the work they do now.`);
    const id = free(slug(name, "applicant"), (x) => l.candidates.some((c) => c.id === x));
    l.candidates.push({ id, role: r.id, name, email, phone: line(b.phone, 40), now: line(b.now, 110), applied: clock(l) + ":00", from: "hand", checks: {} });
    return { say: `${name}, ${r.title}: added by ${me}.`, candidate: id };
  },
  remove(l, b, me) {
    const c = personOf(l, b.candidate), r = roleOf(l, c.role);
    l.candidates = l.candidates.filter((x) => x !== c); l.deleted = [...list(l.deleted), trace(c)];
    return { say: `${r.title}: an applicant was deleted by ${me}.`, gone: c };
  },
  hours(l, b, me) {
    l.hours = { from: line(b.from), to: line(b.to), mins: +b.mins, by: me };
    return null;
  },
};

/** A CV the person adds by hand, for example one that came attached to an email. */
async function cv(req) {
  const me = who(req), q = new URL(req.url, "http://hiring").searchParams, id = q.get("candidate") || "";
  if (me.role !== "owner" && me.role !== "editor") no("Only the cabinet's owner and editors can change this.", 403);
  const buf = await body(req, MAX_FILE);
  if (current().sample) no("This is the example. Start with your own to add a CV.", 409);
  personOf(current(), id);
  const r = await keepCv(root, id, buf, line(q.get("name"), 120) || "CV", "added on the Hiring page"); if (r.error) no(r.error);
  // Read again: something else may have been saved while the file was being read.
  const made = locked(() => { const l = current(), c = personOf(l, id); newCv(c, r); const m = build(l); commit(m.l); log(`${c.name}: resume added by ${me.name}.`, clock(m.l).slice(0, 10)); return m; });
  if (typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`, `${WS}/${r.cv.file}`, `${WS}/${r.file}`, `${WS}/decisions.md`], message: "Changed on the Hiring page" });
  return { ok: true, data: made.l };
}

async function handle(req, res) {
  if (!TOKEN || req.headers["x-cabinet-app-token"] !== TOKEN) return json(res, 403, { error: "Not from this cabinet." });
  const name = new URL(req.url || "/", "http://hiring").pathname.slice(1);
  if (req.method === "GET" && name === "ping") return json(res, 200, { ok: true });
  if (req.method === "GET" && name === "ledger") return json(res, 200, current());
  if (req.method === "POST" && name === "cv") return json(res, 200, await cv(req));
  const special = ["example", "reset-example", "leave-example"].includes(name);
  if (req.method !== "POST" || !(special || Object.hasOwn(ROUTES, name))) return json(res, 404, { error: "Not found." });
  const me = who(req);
  if (me.role !== "owner" && me.role !== "editor") return json(res, 403, { error: "Only the cabinet's owner and editors can change this." });
  const b = await body(req);
  return json(res, 200, locked(() => save(name, special, b, me)));
}
/** The records are read, changed and written in one go, while nobody else can. */
function save(name, special, b, me) {
  const changed = (paths) => { if (typeof process.send === "function") process.send({ type: "changed", paths, message: "Changed on the Hiring page" }); };
  const file = `${APP}/data/latest.json`;
  let l = current(), out = null;
  if (typeof b.zone === "string" && !l.sample) try { new Intl.DateTimeFormat("en-US", { timeZone: b.zone }); l.zone = b.zone; } catch { /* not a zone */ }
  if (special) {
    if (name === "leave-example") l = leaveExample();
    else {
      // Never over the person's own records.
      if (!l.sample && (l.roles.length || l.candidates.length)) no("Your own applicants are here now. Reload the page to see them.", 409);
      if (name === "reset-example" || !l.sample) l = build(exampleNow()).l;
      commit(l);
    }
    changed([file]);
    return { ok: true, data: l };
  }
  out = ROUTES[name](l, b, me.name);
  if (typeof out === "string") out = { say: out };
  const { say, was, gone, ...extra } = out || {}, made = build(l);
  if (made.problems.length) no(made.problems[0] + ".", 409);
  commit(made.l);
  const paths = [file];
  // Changes on the example stay in its own data: no line in decisions.md, no ad file.
  if (!l.sample) {
    if (say) { log(say, clock(made.l).slice(0, 10)); paths.push(`${WS}/decisions.md`); }
    if (name === "job") {
      const r = made.l.roles.find((x) => x.id === extra.role), to = adFile(r);
      // A job of the same name that is closed keeps its ad.
      if (was && was !== to && !made.l.roles.some((x) => adFile(x) === was)) fs.rmSync(path.join(root, was), { force: true });
      fs.writeFileSync(path.join(root, to), C.adText(r, meOf(made.l), true)); paths.push(`${WS}/${to}`); extra.file = to;
    }
  }
  if (gone && !l.sample) for (const f of [`candidates/${gone.id}.md`, gone.cv && gone.cv.file, gone.file]) if (typeof f === "string" && /^candidates\/(cv\/)?[a-z0-9-]+\.[a-z]+$/.test(f) && !made.l.candidates.some((x) => x.file === f)) { fs.rmSync(path.join(root, f), { force: true }); paths.push(`${WS}/${f}`); }
  changed(paths);
  return { ok: true, data: made.l, ...extra };
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => json(res, e instanceof No ? e.code : 500, { error: e instanceof No ? e.message : `Hiring could not save that: ${(e && e.message) || e}` }));
});
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("message", () => {});
const stop = () => server.close(() => process.exit(0));
process.on("SIGTERM", stop); process.on("SIGINT", stop);
