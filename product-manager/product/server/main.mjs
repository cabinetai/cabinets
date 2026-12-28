// The Product Manager page's own server: what a person does by hand on the page.
//   GET  /ping
//   POST /feedback { id, action: "keep" }                     sort a request onto the feature the agent proposed
//   POST /feedback { id, action: "change", feature }          sort it onto another feature
//   POST /feedback { id, action: "new", title }               make a new feature from it and sort it there
//   POST /feedback { id, action: "ignore" } | { id, action: "reopen" }   not feedback, or back to the inbox
//   POST /feedback { ids, action: "keep" | "reopen" }        the same for several at once: every proposal counted, or taken back
//   POST /feature  { id, value, effort }                      a dot moved on the value and effort grid
//   POST /feature  { id, column }                             a roadmap move: now, next, later, or null (off the roadmap)
//   POST /feature  { id, stage }                              idea, pager (the 1-pager), design, building or shipped
//   POST /feedback { id, action: "told", note } | { id, action: "untold" }   the person told this customer it shipped, or took that back
//   POST /desk     { limit }                                  how many features fit, on the roadmap's ranking
//   POST /spec     { feature, set: { problem?, scope?, outScope?, done? } }   the person's own words on a spec
//   POST /spec     { feature, action: "asked" }               the page asked for the OK to create the issues
//   POST /release  { id, item, line }                         the person's words on one line of the release notes
//   POST /release  { id, action: "asked" }                    the page asked for the OK to send the notes
//   POST /example  { desk }                                   the page's built-in example, saved before its first change; only when no desk is on disk
// Nothing here sends anything or creates an issue. Those happen only after the person says yes in the chat.
import http from "node:http";
import { current, save, seed, slug, today, DASH, MONEY, COLUMNS, STAGES, SPEC_FIELDS } from "./lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const APP = process.env.CABINET_APP_PATH || "";
const LIMIT = 256 * 1024; // the first save on the example carries the whole example

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
function who(req) {
  try { const u = JSON.parse(decodeURIComponent(req.headers["x-cabinet-user"] || "")); return { name: String((u && u.name) || "you").slice(0, 60), role: (u && u.role) || "viewer" }; }
  catch { return { name: "you", role: "viewer" }; }
}
function body(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= LIMIT) chunks.push(c); });
    req.on("end", () => { if (size > LIMIT) return reject(new Error("too large")); try { const b = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}; if (!b || typeof b !== "object" || Array.isArray(b)) throw 0; resolve(b); } catch { reject(new Error("not JSON")); } });
    req.on("error", reject);
  });
}
class Refusal extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const no = (status, msg) => { throw new Refusal(status, msg); };
const clean = (v) => String(v == null ? "" : v).replace(/\s+/g, " ").trim();
const block = (v) => String(v == null ? "" : v).replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
const step = (v) => Number.isInteger(v) && v >= 1 && v <= 5;

const ROUTES = {
  feedback(l, b, person) {
    if (Array.isArray(b.ids)) {
      if (b.action !== "keep" && b.action !== "reopen") no(400, "Sort these one at a time.");
      const ids = new Set(b.ids), fits = l.feedback.filter((x) => ids.has(x.id) && (b.action === "keep" ? x.status === "new" && x.feature : x.status !== "new"));
      for (const x of fits) ROUTES.feedback(l, { id: x.id, action: b.action }, person);
      return fits.length ? `${person.name} ${b.action === "keep" ? "sorted" : "put back"} ${fits.length} requests` : null;
    }
    const f = l.feedback.find((x) => x.id === b.id) || no(404, "That request is not here any more. Reload and try again.");
    const decide = (feature) => { Object.assign(f, { status: "linked", feature, decidedBy: person.name, decidedOn: today() }); delete f.newFeature; delete f.bug; };
    if (b.action === "told" || b.action === "untold") {
      const fe = l.features.find((x) => x.id === f.feature);
      if (f.status !== "linked" || !fe || fe.stage !== "shipped") no(409, "That feature has not shipped yet.");
      const note = String(b.note || "").trim(); if (note.length > 2000) no(400, "Keep the note under 2000 characters.");
      // A customer who asked twice is told once.
      for (const x of l.feedback) if (x.status === "linked" && x.feature === f.feature && x.account === f.account) { if (b.action === "told") { x.toldOn = today(); x.toldBy = person.name; } else { delete x.toldOn; delete x.toldBy; } }
      if (note) f.note = note;
      return b.action === "told" ? `${person.name} told a customer a feature shipped` : `${person.name} put a customer back on the list to tell`;
    }
    if (b.action === "reopen") { if (f.status === "new") return null; f.status = "new"; for (const k of ["decidedBy", "decidedOn", "note", "toldOn", "toldBy"]) delete f[k]; return `${person.name} put a request back in the inbox`; }
    if (f.status !== "new") no(409, "That request is already sorted. Put it back in the inbox first.");
    if (b.action === "keep") {
      if (!f.feature) no(400, f.newFeature ? "This one has no feature yet. Make it a new feature, or pick one." : "Nothing is proposed for this one. Pick a feature.");
      decide(f.feature); return `${person.name} sorted a request`;
    }
    if (b.action === "change") {
      if (!l.features.some((x) => x.id === b.feature)) no(400, "Pick a feature from the list.");
      decide(b.feature); return `${person.name} sorted a request`;
    }
    if (b.action === "new") {
      const title = clean(b.title);
      if (!title) no(400, "Give the new feature a name."); if (title.length > 70) no(400, "Keep the name under 70 characters."); if (DASH.test(title)) no(400, "Use two sentences instead of a dash.");
      let id = slug(title) || "feature"; if (id.length < 2) id = "feature-" + id;
      if (l.features.some((x) => x.title.toLowerCase() === title.toLowerCase())) no(409, "A feature with that name is already on the list. Pick it instead.");
      for (let n = 2; l.features.some((x) => x.id === id); n++) id = slug(title).slice(0, 46) + "-" + n;
      l.features.push({ id, title, topic: title.charAt(0).toLowerCase() + title.slice(1, 40), value: 3, effort: 3, column: null, by: person.name });
      decide(id); return `${person.name} made a new feature from a request`;
    }
    if (b.action === "ignore") { Object.assign(f, { status: "ignored", decidedBy: person.name, decidedOn: today() }); return `${person.name} marked a message as not feedback`; }
    no(400, "A request is kept, changed, made a new feature, marked not feedback or put back.");
  },
  feature(l, b, person) {
    const f = l.features.find((x) => x.id === b.id) || no(404, "That feature is not here any more. Reload and try again.");
    if ("column" in b) {
      if (b.column !== null && !COLUMNS.includes(b.column)) no(400, "A feature goes in Now, Next or Later.");
      if (f.column === b.column) return null;
      f.column = b.column; f.hand = Object.assign({}, f.hand, { column: true }); f.handBy = person.name;
      return `${person.name} moved a feature on the roadmap`;
    }
    if ("stage" in b) {
      if (!STAGES.includes(b.stage)) no(400, "A feature is an idea, a 1-pager, in design, being built or shipped.");
      if (f.stage === b.stage) return null;
      f.stage = b.stage; if (b.stage === "shipped") f.shippedOn = today(); else delete f.shippedOn;
      f.hand = Object.assign({}, f.hand, { stage: true }); f.handBy = person.name;
      return `${person.name} changed a feature's status`;
    }
    b = { value: "value" in b ? b.value : f.value, effort: "effort" in b ? b.effort : f.effort };
    if (!step(b.value) || !step(b.effort)) no(400, "Value and effort are each a whole number from 1 to 5.");
    if (f.value === b.value && f.effort === b.effort) return null;
    Object.assign(f, { value: b.value, effort: b.effort }); f.hand = Object.assign({}, f.hand, { grid: true }); f.handBy = person.name;
    return `${person.name} moved a feature on the grid`;
  },
  desk(l, b, person) {
    if (!Number.isInteger(b.limit) || b.limit < 0 || b.limit > 50) no(400, "Room is a whole number of features.");
    if (l.limit === b.limit) return null;
    l.limit = b.limit; return `${person.name} moved the line on the ranking`;
  },
  spec(l, b, person) {
    const s = l.specs.find((x) => x.feature === b.feature) || no(404, "That spec is not here any more. Reload and try again.");
    if (b.action === "asked") { if (s.issues) no(409, "The issues for this spec are already created."); s.askedOn = new Date().toISOString(); return `${person.name} asked for the OK to create a spec's issues`; }
    const set = b.set && typeof b.set === "object" ? b.set : no(400, "Say what to change.");
    const keys = Object.keys(set); if (!keys.length || keys.some((k) => !SPEC_FIELDS.includes(k))) no(400, "A spec has a problem, a scope, what is out of scope and when it is done.");
    let changed = 0;
    for (const k of keys) {
      let v = block(set[k]);
      if (k === "done") v = v.split("\n").map(clean).filter(Boolean);
      const empty = k === "done" ? !v.length : !v;
      if (empty && k !== "outScope") no(400, k === "done" ? "Say when it is done, one line or more." : "Write the " + k + ", or leave it as it was.");
      const flat = k === "done" ? v.join("\n") : v;
      if (DASH.test(flat)) no(400, "Use two sentences instead of a dash.");
      if (flat.length > (k === "scope" ? 1200 : k === "outScope" ? 800 : k === "done" ? 2400 : 600)) no(400, "That is too long for one part of a one-page spec.");
      if (k === "done" && v.length > 12) no(400, "Keep it to 12 done lines.");
      if (JSON.stringify(v) === JSON.stringify(s[k] == null ? (k === "done" ? [] : "") : s[k])) continue;
      s[k] = v; s.hand = Object.assign({}, s.hand, { [k]: true }); changed++;
    }
    if (!changed) return null;
    s.handBy = person.name;
    return `${person.name} changed a spec`;
  },
  release(l, b, person) {
    const r = l.releases.find((x) => x.id === b.id) || no(404, "Those release notes are not here any more. Reload and try again.");
    if (r.sentOn) no(409, "These notes already went out.");
    if (b.action === "asked") { r.askedOn = new Date().toISOString(); return `${person.name} asked for the OK to send the release notes`; }
    const it = r.items.find((x) => x.id === b.item) || no(404, "That line is not in these notes any more. Reload and try again.");
    const v = clean(b.line);
    if (!v) no(400, "A line needs words."); if (v.length > 240) no(400, "Keep a line under 240 characters.");
    if (DASH.test(v)) no(400, "Use two sentences instead of a dash.");
    if (MONEY.test(v)) no(400, "Release notes promise no money. Take out the refund, credit, discount or price.");
    if (v === it.line) return null;
    Object.assign(it, { line: v, hand: true, handBy: person.name }); delete r.askedOn;
    return `${person.name} changed a line of the release notes`;
  },
};

async function handle(req, res) {
  if (!TOKEN || req.headers["x-cabinet-app-token"] !== TOKEN) return json(res, 403, { error: "Not from this cabinet." });
  const route = new URL(req.url || "/", "http://product").pathname.slice(1);
  if (req.method === "GET" && route === "ping") return json(res, 200, { ok: true });
  if (req.method !== "POST" || !(route === "example" || Object.prototype.hasOwnProperty.call(ROUTES, route))) return json(res, 404, { error: "Not found." });
  const person = who(req);
  if (person.role !== "owner" && person.role !== "editor") return json(res, 403, { error: "Only the cabinet's owner and editors can change this." });
  let b; try { b = await body(req); } catch (e) { return json(res, 400, { error: "The request was " + e.message + "." }); }
  if (route === "example") { const r = seed(b.desk); return r.ok ? json(res, 200, r) : json(res, 400, { error: "The example could not be saved: " + r.problems.slice(0, 3).join("; ") }); }
  let l; try { l = current(); } catch { return json(res, 503, { error: "Your desk could not be read just now, so nothing was changed. Try again in a moment." }); }
  let message;
  try { message = ROUTES[route](l, b, person); } catch (e) { if (e instanceof Refusal) return json(res, e.status, { error: e.message }); throw e; }
  if (!message) return json(res, 200, { ok: true, latest: l, note: "unchanged" });
  const r = save(l);
  if (!r.ok) return json(res, 409, { error: "That could not be saved: " + r.problems.slice(0, 3).join("; ") });
  if (typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message });
  return json(res, 200, { ok: true, latest: r.l });
}

const server = http.createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) json(res, 500, { error: "Something went wrong. Try again." }); }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("SIGTERM", () => server.close(() => process.exit(0)));
