// The Construction page's own server: what a person does by hand on the page.
//   GET  /ping
//   POST /example { board }            the example the page shows, saved as the board before its first change
//   POST /log   { id, set: { crew?, weather?, work?, delays? } }   a PM's fix to a daily log; an agent's later draft never replaces it
//   POST /log   { action: "write", site, day, set: { crew, weather, work, delays? } }   a log a person writes; { id, action: "remove" } takes it back
//   POST /punch { id, action: "close", note } | { id, action: "reopen" }
//   POST /punch { action: "add", site, sheet, title, where, trade, sub?, due?, photo? }   a punch item the person adds
//   POST /rfi   { id, question }        the person's own words on a draft question to the architect
//   POST /rfi   { id, action: "asked" } the page asked for the OK to send it (the card is in the chat; nothing is sent here)
//   POST /rfi   { id, action: "followup" }   the page asked for a follow-up on a question already sent (same: a card in the chat)
//   POST /rfi   { id, action: "takeback" }   Take back: the page forgets it asked (askedOn on a draft, followAskedOn on a sent one)
//   POST /rfi   { action: "create", site, sheet, rev?, title?, question, quote }   a new draft question, quote word for word
//   POST /sheet { id, action: "revision", fileName, what? }   a new revision named after a file the person chose
//   POST /inspection { id, action: "result", result: "pass" | "fail", note? } | { id, action: "clear" }
//   POST /inspection { id, action: "rebook", day, time }      the re-inspection of a failed one
//   POST /site  { id, action: "log-asked", day } | { id, action: "log-takeback" }   the page asked the Site Reporter for a missing daily log, or took it back
//   POST /card  { id, action: "renewed", expires } | { id, action: "asked" } | { id, action: "takeback" }
//               | { id, action: "unrenew", was: { expires, renewedOn?, renewedBy?, askedOn? } }   Undo, right after your own renewal today
// Nothing here sends anything. A question reaches the architect only after the person says yes in the chat.
import http from "node:http";
import { current, save, example, isDay, today, LOG_FIELDS, damaged, TRADES, DRAWING_NAME, nextNumber, nextRev, revOf, quoteProblem, inspectionResult, inspectionRebook } from "./lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const APP = process.env.CABINET_APP_PATH || "";
const LIMIT = 32 * 1024, EXAMPLE_LIMIT = 256 * 1024;
const DASH = /[–—]|\s-\s/;

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
function who(req) {
  try { const u = JSON.parse(decodeURIComponent(req.headers["x-cabinet-user"] || "")); return { name: String((u && u.name) || "you").slice(0, 60), role: (u && u.role) || "viewer" }; }
  catch { return { name: "you", role: "viewer" }; }
}
function body(req, max = LIMIT) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= max) chunks.push(c); });
    req.on("end", () => { if (size > max) return reject(new Error("too large")); try { const b = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}; if (!b || typeof b !== "object" || Array.isArray(b)) throw 0; resolve(b); } catch { reject(new Error("not JSON")); } });
    req.on("error", reject);
  });
}
class Refusal extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const no = (status, msg) => { throw new Refusal(status, msg); };
const clean = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim();

// One field of a daily log as a person typed it. "38 - 52 F" and a dash between words are put the way the board keeps them.
function logField(k, raw) {
  if (k === "crew") { const n = String(raw == null ? "" : raw).trim() === "" ? NaN : Number(raw); return Number.isInteger(n) && n >= 0 && n <= 2000 ? n : no(400, "Say how many people were on site, a whole number."); }
  const v = clean(raw).replace(/(\d)\s*[–—-]\s*(?=\d)/g, "$1-").replace(/\s*[–—]\s*|\s-\s/g, ", ");
  if (k !== "delays" && !v) no(400, "Write the " + (k === "work" ? "work done" : k) + ".");
  if (v.length > (k === "work" ? 280 : k === "delays" ? 200 : 60)) no(400, "That is too long for one line of the log.");
  return v;
}

const ROUTES = {
  log(l, b, person) {
    if (b.action === "write") {
      const site = l.sites.find((x) => x.id === b.site) || no(400, "Choose the job site.");
      if (!isDay(b.day) || b.day > today()) no(400, "A daily log is for today or a day before.");
      const id = site.id + "-" + b.day, given = b.set && typeof b.set === "object" ? b.set : {}, set = {}, hand = {};
      if (l.logs.some((x) => x.id === id)) no(409, "This day has a log now. Open it to change it.");
      for (const k of LOG_FIELDS) { set[k] = logField(k, given[k]); hand[k] = true; }
      l.logs.push(Object.assign({ id, site: site.id, day: b.day }, set, { by: person.name, from: "Page: written by hand", hand, handBy: person.name }));
      if (site.logAsked === b.day) delete site.logAsked;
      return { message: `${person.name} wrote a daily log`, id };
    }
    if (b.action === "remove") {
      const i = l.logs.findIndex((x) => x.id === b.id); if (i < 0) return null;
      if (!/^Page\b/.test(l.logs[i].from || "")) no(409, "Only a log written on this page can be taken back.");
      l.logs.splice(i, 1); return `${person.name} took back a daily log`;
    }
    const e = l.logs.find((x) => x.id === b.id) || no(404, "That daily log is not here any more. Reload and try again.");
    const set = b.set && typeof b.set === "object" ? b.set : no(400, "Say what to change.");
    const keys = Object.keys(set); if (!keys.length || keys.some((k) => !LOG_FIELDS.includes(k))) no(400, "A daily log has crew, weather, work and delays.");
    let changed = 0;
    for (const k of keys) {
      const v = logField(k, set[k]);
      if (String(v) === String(e[k] == null ? "" : e[k])) continue;
      e[k] = v; e.hand = Object.assign({}, e.hand, { [k]: true }); changed++;
    }
    if (!changed) return null;
    e.handBy = person.name;
    return `${person.name} changed a daily log`;
  },
  punch(l, b, person) {
    if (b.action === "add") {
      const site = l.sites.find((x) => x.id === b.site) || no(400, "Choose the job site.");
      const sheet = l.sheets.find((x) => x.id === b.sheet && x.site === site.id) || no(400, "Choose a sheet of that job site.");
      const title = clean(b.title), where = clean(b.where), sub = clean(b.sub);
      if (!title) no(400, "Say what is wrong, in a few words."); if (!where) no(400, "Say where it is: the room, level or grid.");
      if (title.length > 80 || where.length > 80 || sub.length > 60) no(400, "Keep each line short: 80 characters at most.");
      if ([title, where, sub].some((v) => DASH.test(v))) no(400, "Use two sentences instead of a dash.");
      if (!TRADES.includes(b.trade)) no(400, "Choose the trade.");
      if (b.due != null && b.due !== "" && !isDay(b.due)) no(400, "Choose the day it is due.");
      const id = ("punch-" + site.id + "-" + Date.now().toString(36)).slice(0, 60);
      const p = { id, site: site.id, sheet: sheet.id, rev: revOf(sheet).rev, title, where, trade: b.trade, opened: today(), by: person.name, status: "open" };
      if (sub) p.sub = sub; if (b.due) p.due = b.due; if (b.photo) p.photo = String(b.photo).slice(0, 200);
      l.punch.push(p);
      return { message: `${person.name} added a punch item`, id };
    }
    const p = l.punch.find((x) => x.id === b.id) || no(404, "That punch item is not here any more. Reload and try again.");
    if (b.action === "close") {
      if (p.status === "closed") return null;
      const note = clean(b.note); if (!note) no(400, "Say how it was fixed, in a few words."); if (note.length > 200) no(400, "Keep the note under 200 characters.");
      if (DASH.test(note)) no(400, "Use two sentences instead of a dash.");
      Object.assign(p, { status: "closed", closedOn: today(), closedBy: person.name, closedNote: note });
      return `${person.name} closed a punch item`;
    }
    if (b.action === "reopen") { if (p.status === "open") return null; p.status = "open"; delete p.closedOn; delete p.closedBy; delete p.closedNote; return `${person.name} reopened a punch item`; }
    no(400, "A punch item is closed or reopened.");
  },
  rfi(l, b, person) {
    if (b.action === "create") {
      const site = l.sites.find((x) => x.id === b.site) || no(400, "Choose the job site.");
      const sheet = l.sheets.find((x) => x.id === b.sheet && x.site === site.id) || no(400, "Choose a sheet of that job site.");
      const rev = revOf(sheet, clean(b.rev)) || no(400, `Sheet ${sheet.number} has no such revision.`);
      const q = clean(b.question), title = clean(b.title), quote = clean(b.quote);
      if (!q) no(400, "A question needs words."); if (q.length > 600) no(400, "Keep the question under 600 characters.");
      if (title.length > 80) no(400, "Keep the title under 80 characters.");
      if (DASH.test(q) || DASH.test(title)) no(400, "Use two sentences instead of a dash.");
      if (!quote) no(400, "Choose what the drawing says: one of the sheet's notes.");
      const bad = quoteProblem(l, sheet.id, rev.rev, quote); if (bad) no(400, "That quote can't be used: " + bad + ".");
      const id = ("rfi-" + site.id + "-" + Date.now().toString(36)).slice(0, 60);
      l.rfis.push(Object.assign({ id, number: nextNumber(l, site.id), site: site.id, sheet: sheet.id, rev: rev.rev, question: q, quote, status: "draft", drafted: today(), by: person.name }, title ? { title } : {}));
      return { message: `${person.name} drafted a question to the architect`, id };
    }
    const r = l.rfis.find((x) => x.id === b.id) || no(404, "That question is not here any more. Reload and try again.");
    if (b.action === "takeback") {
      if (r.status === "draft" && r.askedOn) { delete r.askedOn; return `${person.name} took back ${r.number} from the chat`; }
      if (r.status === "sent" && r.followAskedOn) { delete r.followAskedOn; return `${person.name} took back the follow-up on ${r.number}`; }
      return null;
    }
    if (b.action === "followup") {
      if (r.status !== "sent") no(409, `${r.number} is not waiting on an answer.`);
      r.followAskedOn = new Date().toISOString(); return `${person.name} asked for a follow-up on ${r.number}`;
    }
    if (r.status !== "draft") no(409, `${r.number} was already sent. Ask a new question instead.`);
    if (b.action === "asked") { r.askedOn = new Date().toISOString(); return `${person.name} asked for the OK to send ${r.number}`; }
    const q = clean(b.question); if (!q) no(400, "A question needs words."); if (q.length > 600) no(400, "Keep the question under 600 characters.");
    if (DASH.test(q)) no(400, "Use two sentences instead of a dash.");
    if (q === r.question) return null;
    r.question = q; r.hand = { question: true }; r.handBy = person.name; delete r.askedOn;
    return `${person.name} changed the question of ${r.number}`;
  },
  sheet(l, b, person) {
    const s = l.sheets.find((x) => x.id === b.id) || no(404, "That sheet is not here any more. Reload and try again.");
    if (b.action !== "revision") no(400, "A sheet gets a new revision.");
    const name = clean(b.fileName).split(/[\\/]/).pop(), what = clean(b.what);
    if (!name) no(400, "Choose the drawing file first.");
    if (!DRAWING_NAME.test(name)) no(400, "A drawing is a PDF or a picture (png, jpg, webp or svg).");
    if (name.length > 120) no(400, "That file name is too long.");
    if (what.length > 200) no(400, "Keep what changed under 200 characters."); if (DASH.test(what)) no(400, "Use two sentences instead of a dash.");
    const cur = revOf(s), rev = nextRev(cur.rev) || no(409, `Rev ${cur.rev} has no next letter. Ask the Project Coordinator to add this revision.`);
    if (s.revs.some((r) => r.rev === rev)) no(409, `${s.number} already has rev ${rev}.`);
    // The file itself is not in the cabinet yet: the page keeps showing the earlier drawing and names the file.
    s.revs.push(Object.assign({ rev, date: today(), file: cur.file, notes: cur.notes, upload: name }, what ? { what } : {}));
    return `${person.name} added rev ${rev} of ${s.number}`;
  },
  inspection(l, b, person) {
    const i = l.inspections.find((x) => x.id === b.id) || no(404, "That inspection is not here any more. Reload and try again.");
    if (b.action === "result") {
      const note = clean(b.note); if (note.length > 200) no(400, "Keep the note under 200 characters."); if (DASH.test(note)) no(400, "Use two sentences instead of a dash.");
      if (i.result === b.result && (i.resultNote || "") === note) return null;
      const bad = inspectionResult(l, i.id, b.result, note, person.name); if (bad) no(400, bad.charAt(0).toUpperCase() + bad.slice(1) + ".");
      return `${person.name} recorded an inspection as ${b.result === "pass" ? "passed" : "failed"}`;
    }
    if (b.action === "clear") {
      if (!i.result) return null;
      if (i.reinspect && l.inspections.some((x) => x.id === i.reinspect)) no(409, "Its re-inspection is booked. Leave the result as it is.");
      delete i.result; delete i.resultNote; delete i.resultBy; delete i.reinspect;
      return `${person.name} cleared an inspection result`;
    }
    if (b.action === "rebook") {
      const r = inspectionRebook(l, i.id, b.day, b.time, "Page: booked by " + person.name, true); if (r.problem) no(400, r.problem.charAt(0).toUpperCase() + r.problem.slice(1) + ".");
      return { message: `${person.name} booked a re-inspection`, id: r.id };
    }
    no(400, "An inspection gets a result or a re-inspection.");
  },
  site(l, b, person) {
    const s = l.sites.find((x) => x.id === b.id) || no(404, "That job site is not here any more. Reload and try again.");
    if (b.action === "log-takeback") { if (!s.logAsked) return null; delete s.logAsked; return `${person.name} took back the ask for a missing daily log`; }
    if (b.action !== "log-asked" || !isDay(b.day)) no(400, "Say which day's log was asked for.");
    if (s.logAsked === b.day) return null;
    s.logAsked = b.day; return `${person.name} asked for a missing daily log`;
  },
  card(l, b, person) {
    const c = l.cards.find((x) => x.id === b.id) || no(404, "That safety card is not here any more. Reload and try again.");
    if (b.action === "asked") { c.askedOn = new Date().toISOString(); return `${person.name} asked for a reminder about a safety card`; }
    if (b.action === "takeback") { if (!c.askedOn) return null; delete c.askedOn; return `${person.name} took back a safety card reminder`; }
    if (b.action === "unrenew") {
      // Undo puts back what the card said before, and only for a renewal this person made today.
      if (c.renewedOn !== today() || c.renewedBy !== person.name) no(409, "Only your own renewal from today can be undone.");
      const was = b.was && typeof b.was === "object" ? b.was : no(400, "Say what the card said before.");
      if (!isDay(was.expires)) no(400, "Say what the card said before.");
      c.expires = was.expires;
      if (isDay(was.renewedOn)) { c.renewedOn = was.renewedOn; c.renewedBy = clean(was.renewedBy || "you").slice(0, 60); } else { delete c.renewedOn; delete c.renewedBy; }
      if (was.askedOn) c.askedOn = String(was.askedOn).slice(0, 30); else delete c.askedOn;
      return `${person.name} undid a safety card renewal`;
    }
    if (b.action !== "renewed") no(400, "A card is marked renewed, with its new end date.");
    if (!isDay(b.expires)) no(400, "Choose the new end date.");
    if (b.expires <= today()) no(400, "The new end date is after today.");
    Object.assign(c, { expires: b.expires, renewedOn: today(), renewedBy: person.name }); delete c.askedOn;
    return `${person.name} marked a safety card renewed`;
  },
};

async function handle(req, res) {
  if (!TOKEN || req.headers["x-cabinet-app-token"] !== TOKEN) return json(res, 403, { error: "Not from this cabinet." });
  const route = new URL(req.url || "/", "http://site").pathname.slice(1);
  if (req.method === "GET" && route === "ping") return json(res, 200, { ok: true });
  if (req.method !== "POST" || (route !== "example" && !Object.prototype.hasOwnProperty.call(ROUTES, route))) return json(res, 404, { error: "Not found." });
  const person = who(req);
  if (person.role !== "owner" && person.role !== "editor") return json(res, 403, { error: "Only the cabinet's owner and editors can change this." });
  let b; try { b = await body(req, route === "example" ? EXAMPLE_LIMIT : LIMIT); } catch (e) { return json(res, 400, { error: "The request was " + e.message + "." }); }
  if (damaged()) return json(res, 409, { error: "The site board's file can't be read right now, so nothing was saved. Try again in a moment. If it stays, ask the Project Coordinator to put it back." });
  if (route === "example") { const r = example(b.board); return r.ok ? json(res, 200, { ok: true, latest: r.l }) : json(res, 409, { error: "The example could not be saved: " + r.problems.slice(0, 3).join("; ") }); }
  const l = current();
  let message, made;
  try { message = ROUTES[route](l, b, person); } catch (e) { if (e instanceof Refusal) return json(res, e.status, { error: e.message }); throw e; }
  if (!message) return json(res, 200, { ok: true, latest: l, note: "unchanged" });
  // A route that makes a record answers with its id, so the page can open it.
  if (typeof message === "object") { made = message.id; message = message.message; }
  const r = save(l);
  if (!r.ok) return json(res, 409, { error: "That could not be saved: " + r.problems.slice(0, 3).join("; ") });
  if (typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message });
  return json(res, 200, Object.assign({ ok: true, latest: r.l }, made ? { id: made } : {}));
}

const server = http.createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) json(res, 500, { error: "Something went wrong. Try again." }); }); });
// Cabinet starts this with no port and reads the one it got from the "ready" message. PORT is for running it by hand.
server.listen(Number(process.env.PORT) || 0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("SIGTERM", () => server.close(() => process.exit(0)));
