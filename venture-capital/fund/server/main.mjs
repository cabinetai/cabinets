// The Venture Capital page's own server: what a person does by hand on the page.
//   GET  /ping
//   POST /move     { id, stage }                         a deal moved on the pipeline; an agent's later write keeps it there
//   POST /decide   { id, v: "offer" | "go" | "again" | "pass" | null }   what the partners decided about a deal; null takes it back
//   POST /status   { id, status }                        how a company stands for money, as a partner sets it
//   POST /news     { id, on }                            a piece of news put in the LP letter, or taken out
//   POST /dates    { due }                               the day the next LP letter is due
//   POST /intro    { id, action: "add" | "pass" | "undo" | "asked" } | { id, reply }
//                  add puts it in the pipeline as New; pass drafts a kind no-thanks; reply is the person's own words;
//                  asked: the page asked for the OK to send the reply (the card is in the chat; nothing is sent here)
//   POST /check    { id, action: "asked" }               asked for the OK to ask the founder for a missing document
//   POST /company  { id, action: "asked" }               asked for the OK to ask a founder for a missing update
//   POST /ask      { board, id, done }                   a founder's ask marked done, or open again
//   POST /letter   { id, text } | { action: "asked" }     a letter paragraph in the person's words, or the OK asked for
//   POST /prospect { id, action: "asked" }               asked for the OK to send a follow-up to a prospective LP
//   POST /file     { upload, part, parts, size, name, data }   a file the person adds, in parts (base64): a mail goes to
//                  mail/, a calendar file to calendar/, the rest to data-room/. Nothing is written over
//   POST /seed     { desk }                              the page's made-up example, as it shows it: written (marked
//                  [DEMO]) only while there is no desk file, so the first change on the example has something to change
// Nothing here sends anything. A mail goes out only after the person says yes in the chat.
import http from "node:http";
import { current, locked, save, today, isDay, STAGES, STAGE_NAMES, DECISIONS, FUNDING, decisionDay, newsInLetter, noThanks, hasDesk, isExample, addFile, fileName, MAX_FILE } from "./lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const APP = process.env.CABINET_APP_PATH || "";
const LIMIT = 32 * 1024, SEED_LIMIT = 256 * 1024, PART_LIMIT = 4 * 1024 * 1024;
const DASH = /[–—]|\s-\s/;

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
function who(req) {
  try { const u = JSON.parse(decodeURIComponent(req.headers["x-cabinet-user"] || "")); return { name: String((u && u.name) || "you").slice(0, 60), role: (u && u.role) || "viewer" }; }
  catch { return { name: "you", role: "viewer" }; }
}
function body(req, limit = LIMIT) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= limit) chunks.push(c); });
    req.on("end", () => { if (size > limit) return reject(new Error("too large")); try { const b = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}; if (!b || typeof b !== "object" || Array.isArray(b)) throw 0; resolve(b); } catch { reject(new Error("not JSON")); } });
    req.on("error", reject);
  });
}
class Refusal extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const no = (status, msg) => { throw new Refusal(status, msg); };
const clean = (v) => String(v == null ? "" : v).replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, " ").trim();
const stamp = () => new Date().toISOString();

const ROUTES = {
  move(l, b, person) {
    const d = l.deals.find((x) => x.id === b.id) || no(404, "That deal is not here any more. Reload and try again.");
    if (!STAGES.includes(b.stage)) no(400, "Pick one of the pipeline's stages.");
    if (d.stage === b.stage) return null;
    Object.assign(d, { stage: b.stage, moved: today(), hand: { stage: true }, handBy: person.name }); delete d.decision;
    if (b.stage === "partner" && !d.decide) d.decide = "First look";
    return `${person.name} moved ${d.company} to ${STAGE_NAMES[b.stage]}`;
  },
  decide(l, b, person) {
    const d = l.deals.find((x) => x.id === b.id) || no(404, "That deal is not here any more. Reload and try again.");
    if (b.v === null) {
      if (!d.decision) return null;
      Object.assign(d, { stage: d.decision.was, moved: today() }); delete d.decision;
      return `${person.name} took back the decision on ${d.company}`;
    }
    if (!Object.prototype.hasOwnProperty.call(DECISIONS, b.v)) no(400, "Offer a term sheet, go to diligence, meet again or pass.");
    if (!["partner", "ic"].includes(d.stage) && !d.decision) no(409, `${d.company} is not on the partner meeting any more.`);
    const was = d.decision ? d.decision.was : d.stage;
    Object.assign(d, { stage: DECISIONS[b.v], decision: { v: b.v, for: decisionDay(l), was, by: person.name }, moved: today(), hand: { stage: true }, handBy: person.name });
    return `${person.name} decided on ${d.company}`;
  },
  status(l, b, person) {
    const c = l.companies.find((x) => x.id === b.id) || no(404, "That company is not here any more. Reload and try again.");
    if (!Object.prototype.hasOwnProperty.call(FUNDING, b.status)) no(400, "Pick one of the four.");
    c.funding = { status: b.status, hand: true, by: person.name, on: today() };
    return `${person.name} set ${c.name} to ${FUNDING[b.status]}`;
  },
  news(l, b, person) {
    const n = l.news.find((x) => x.id === b.id) || no(404, "That news is not here any more. Reload and try again.");
    if (typeof b.on !== "boolean") no(400, "News is put in the letter, or taken out.");
    if (b.on) n.in = true; else delete n.in;
    newsInLetter(l, n, b.on);
    return `${person.name} ${b.on ? "put news in" : "took news out of"} the LP letter`;
  },
  dates(l, b, person) {
    if (!isDay(b.due)) no(400, "Choose the day the letter is due.");
    l.letterPlan = Object.assign({}, l.letterPlan, { due: b.due, hand: true, by: person.name });
    return `${person.name} set the day the LP letter is due`;
  },
  intro(l, b, person) {
    const i = l.intros.find((x) => x.id === b.id) || no(404, "That intro is not here any more. Reload and try again.");
    if (b.reply !== undefined) {
      if (i.status !== "passed") no(409, "Pass on it first. The reply is the no thanks.");
      const t = clean(b.reply); if (!t) no(400, "A reply needs words."); if (t.length > 900) no(400, "Keep the reply under 900 characters.");
      if (DASH.test(t)) no(400, "Use two sentences instead of a dash.");
      if (t === i.reply) return null;
      i.reply = t; i.hand = { reply: true }; i.handBy = person.name; delete i.askedOn;
      return `${person.name} changed the reply about ${i.company}`;
    }
    if (b.action === "add") {
      if (i.status === "added") return null;
      if (i.status !== "new") no(409, `${i.company} was passed on. Undo the pass first.`);
      const id = "deal-" + i.id.replace(/^intro-/, "");
      if (l.deals.some((d) => d.id === id)) no(409, `${i.company} is already in the pipeline.`);
      l.deals.push({ id, company: i.company, what: i.what, ...(i.round ? { round: i.round } : {}), stage: "first-call", next: "Set up the first call", ...(i.logo ? { logo: i.logo } : {}), ...(i.raising ? { raising: i.raising } : {}), introBy: i.from, broughtBy: person.name, added: today(), from: "From New intros" + (i.day ? ", " + i.day : ""), ...(i.via ? { via: i.via } : {}) });
      Object.assign(i, { status: "added", deal: id, handBy: person.name });
      return `${person.name} added ${i.company} to the pipeline`;
    }
    if (b.action === "pass") {
      if (i.status === "passed") return null;
      if (i.status !== "new") no(409, `${i.company} is already in the pipeline.`);
      Object.assign(i, { status: "passed", reply: noThanks(i), handBy: person.name }); delete i.askedOn;
      return `${person.name} passed on ${i.company}`;
    }
    if (b.action === "undo") {
      if (i.status === "new") return null;
      if (i.status === "added") {
        const d = l.deals.find((x) => x.id === i.deal);
        if (d && (d.stage !== "first-call" || d.touches || d.decision)) no(409, `${i.company} has moved on since. Change it in Deals instead.`);
        l.deals = l.deals.filter((x) => x.id !== i.deal); l.checks = l.checks.filter((x) => x.deal !== i.deal);
        i.status = "new"; delete i.deal; delete i.handBy;
        return `${person.name} took ${i.company} out of the pipeline again`;
      }
      if (i.status !== "passed") no(409, `${i.company} is in the pipeline. Move it there instead.`);
      if (i.askedOn) no(409, "You already asked for the OK to send the reply. Say no to it in the chat instead.");
      i.status = "new"; delete i.reply; delete i.hand; delete i.handBy;
      return `${person.name} took back the pass on ${i.company}`;
    }
    if (b.action === "asked") {
      if (i.status !== "passed") no(409, "Only a pass has a reply to send.");
      i.askedOn = stamp(); return `${person.name} asked for the OK to send the reply about ${i.company}`;
    }
    no(400, "An intro is added, passed, taken back, or its reply changed.");
  },
  check(l, b, person) {
    const c = l.checks.find((x) => x.id === b.id) || no(404, "That document is not on the checklist any more. Reload and try again.");
    if (b.action !== "asked") no(400, "A missing document is asked for.");
    if (c.file) no(409, "That document is already in the data room.");
    c.askedOn = stamp(); return `${person.name} asked for the OK to ask the founder for a document`;
  },
  company(l, b, person) {
    const c = l.companies.find((x) => x.id === b.id) || no(404, "That company is not here any more. Reload and try again.");
    if (b.action !== "asked") no(400, "A missing update is asked for.");
    c.askedOn = stamp(); return `${person.name} asked for the OK to ask ${c.name} for its update`;
  },
  ask(l, b, person) {
    const br = l.boards.find((x) => x.id === b.board) || no(404, "That board brief is not here any more. Reload and try again.");
    const a = br.asks.find((x) => x.id === b.id) || no(404, "That ask is not in the brief any more. Reload and try again.");
    if (typeof b.done !== "boolean") no(400, "An ask is marked done, or open again.");
    if (!!a.done === b.done) return null;
    if (b.done) Object.assign(a, { done: true, doneBy: person.name, doneOn: today() }); else { delete a.done; delete a.doneBy; delete a.doneOn; }
    return `${person.name} marked a founder's ask ${b.done ? "done" : "open"}`;
  },
  letter(l, b, person) {
    const t = l.letter || no(404, "There is no letter yet.");
    if (t.sentOn) no(409, "The letter was already sent.");
    if (b.action === "asked") { t.askedOn = stamp(); return `${person.name} asked for the OK to send the ${t.quarter} letter`; }
    const p = t.paras.find((x) => x.id === b.id) || no(404, "That paragraph is not in the letter any more. Reload and try again.");
    const v = clean(b.text); if (!v) no(400, "A paragraph needs words."); if (v.length > 1200) no(400, "Keep a paragraph under 1200 characters.");
    if (DASH.test(v)) no(400, "Use two sentences instead of a dash.");
    if (v === p.text) return null;
    Object.assign(p, { text: v, hand: true, handBy: person.name }); delete t.askedOn;
    return `${person.name} changed a paragraph of the LP letter`;
  },
  prospect(l, b, person) {
    const p = l.prospects.find((x) => x.id === b.id) || no(404, "That prospect is not here any more. Reload and try again.");
    if (b.action !== "asked") no(400, "A follow-up is asked for.");
    p.askedOn = stamp(); return `${person.name} asked for the OK to send a follow-up to ${p.name}`;
  },
};

/* A file comes in parts, in order, and is written only once it is whole. */
const uploads = new Map();
function filePart(b) {
  const id = String(b.upload || ""), { part, parts, size } = b, again = "The file did not arrive whole. Add it again.";
  if (!/^[a-z0-9]{8,40}$/.test(id) || ![part, parts, size].every(Number.isInteger) || parts < 1 || parts > 40 || part < 0 || part >= parts) no(400, again);
  if (size < 1) no(400, "That file is empty.");
  if (size > MAX_FILE) no(413, "Keep a file under 50 MB.");
  for (const [k, u] of uploads) if (Date.now() - u.at > 600000) uploads.delete(k);
  if (part === 0) { fileName(b.name); if (uploads.size >= 4) no(429, "Other files are still being added. Try again in a moment."); uploads.set(id, { bufs: [], got: 0, next: 0, size, parts, name: b.name }); }
  const u = uploads.get(id); if (!u || u.next !== part || u.parts !== parts || u.size !== size) { uploads.delete(id); no(409, again); }
  const buf = Buffer.from(String(b.data || ""), "base64"); u.bufs.push(buf); u.got += buf.length; u.next++; u.at = Date.now();
  if (u.got > size) { uploads.delete(id); no(409, again); }
  if (u.next < parts) return { ok: true, part };
  uploads.delete(id); if (u.got !== size) no(409, again);
  return Object.assign({ ok: true }, addFile(u.name, Buffer.concat(u.bufs)));
}

async function handle(req, res) {
  if (!TOKEN || req.headers["x-cabinet-app-token"] !== TOKEN) return json(res, 403, { error: "Not from this cabinet." });
  const route = new URL(req.url || "/", "http://fund").pathname.slice(1);
  if (req.method === "GET" && route === "ping") return json(res, 200, { ok: true });
  if (req.method !== "POST" || (route !== "seed" && route !== "file" && !Object.prototype.hasOwnProperty.call(ROUTES, route))) return json(res, 404, { error: "Not found." });
  const person = who(req);
  if (person.role !== "owner" && person.role !== "editor") return json(res, 403, { error: "Only the cabinet's owner and editors can change this." });
  let b; try { b = await body(req, route === "seed" ? SEED_LIMIT : route === "file" ? PART_LIMIT : LIMIT); } catch (e) { return json(res, 400, { error: "The request was " + e.message + "." }); }
  if (route === "file") {
    let r; try { r = filePart(b); } catch (e) { if (e.status) return json(res, e.status, { error: e.message }); throw e; }
    if (r.file && !r.same && typeof process.send === "function") process.send({ type: "changed", paths: [r.file], message: `${person.name} added ${r.file}` });
    return json(res, 200, r);
  }
  try { return locked(() => write(res, route, b, person)); } catch (e) { if (e.status) return json(res, e.status, { error: e.message }); throw e; }
}

/** One change by hand, from reading the desk to saving it, while the lock is held. */
function write(res, route, b, person) {
  if (route === "seed") {
    if (hasDesk()) return json(res, 200, { ok: true, latest: current(), note: "unchanged" });
    const d = b.desk && typeof b.desk === "object" ? b.desk : {};
    const r = save(Object.assign({}, d, { business: String(d.business || "").replace(/\s*\[DEMO\]/g, "") + " [DEMO]", sample: true }), true);
    if (!r.ok) return json(res, 409, { error: "The example could not be saved: " + r.problems.slice(0, 3).join("; ") });
    return json(res, 200, { ok: true, latest: r.l });
  }
  const l = current();
  const message = ROUTES[route](l, b, person);
  if (!message) return json(res, 200, { ok: true, latest: l, note: "unchanged" });
  const r = save(l, isExample(l));
  if (!r.ok) return json(res, 409, { error: "That could not be saved: " + r.problems.slice(0, 3).join("; ") });
  if (typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message });
  return json(res, 200, { ok: true, latest: r.l });
}

const server = http.createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) json(res, 500, { error: "Something went wrong. Try again." }); }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("SIGTERM", () => server.close(() => process.exit(0)));
