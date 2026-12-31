// The Product Manager page's own server: what a person does by hand on the page.
//   GET  /ping
//   POST /feedback { id, action: "keep" }                     sort a request onto the feature the agent proposed
//   POST /feedback { id, action: "change", feature }          sort it onto another feature
//   POST /feedback { id, action: "new", title }               make a new feature from it and sort it there
//   POST /feedback { id, action: "ignore" | "bug" | "reopen" }   not a request, something broken, or back to the inbox
//   POST /feedback { ids, action: "keep" | "reopen" }        the same for several at once: every proposal counted, or taken back
//   POST /feature  { action: "add", title }                   a feature of the person's own
//   POST /feature  { id, value, effort }                      a dot moved on the value and effort grid
//   POST /feature  { id, column }                             a roadmap move: now, next, later, or null (off the roadmap)
//   POST /feature  { id, stage }                              idea, pager (the 1-pager), design, building or shipped
//   POST /feedback { id, action: "told", note } | { id, action: "untold" }   the person told this customer it shipped, or took that back
//   POST /feature  { id, title, short, theme, target }        its name, the name on its petal, its theme, a rough target ("Q1")
//   POST /feature  { id, shippedOn }                          the day it shipped
//   POST /feature  { id, action: "merge", into } | { id, action: "remove" }   two names for one thing, or not a feature at all
//   POST /theme    { id, title } | { id, action: "merge", into }
//   POST /desk     { limit }                                  how many features fit, on the roadmap's ranking
//   POST /desk     { read: { slack, gmail } }                 what the analyst reads there: channels, a label or a search
//   POST /undo     { token }                                  takes back the change that gave this token, unless something else changed since
//   POST /spec     { feature, set: { problem?, scope?, outScope?, done? } }   the person's own words on a spec
//   POST /spec     { feature, action: "asked" }               the page asked for the OK to create the issues
//   POST /release  { id, item, line }                         the person's words on one line of the release notes
//   POST /release  { id, action: "asked" | "sent" | "unsent" }   the page asked for the final text; the person sent the notes
//   POST /example  { desk }                                   the page's built-in example, saved before its first change; only when no desk is on disk
// Nothing here sends anything or creates an issue. Those happen only after the person says yes in the chat.
import http from "node:http";
import { current, save, seed, slug, today, isDay, locked, loosen, note as record, mergeFeature, removeFeature, mergeTheme, COLUMNS, STAGES, SPEC_FIELDS } from "./lib.mjs";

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
const STAGE_WORDS = { idea: "Idea", pager: "1-pager", design: "Design", building: "Building", shipped: "Shipped" }, up = (w) => w.charAt(0).toUpperCase() + w.slice(1);

const ROUTES = {
  /** A new feature by name, for the routes below. Gives its id. */
  add(l, title, person) {
    if (l.features.some((x) => x.title.toLowerCase() === title.toLowerCase())) no(409, "A feature with that name is already on the list. Pick it instead.");
    const stem = (slug(title).length > 1 ? slug(title) : "feature").slice(0, 46), taken = (x) => l.features.some((f) => f.id === x) || (l.gone || []).some((g) => g.id === x); let id = stem; for (let n = 2; taken(id); n++) id = stem + "-" + n;
    l.features.push({ id, title, topic: title.charAt(0).toLowerCase() + title.slice(1, 40), value: null, effort: null, column: null, hand: { name: true }, handBy: person.name, by: person.name });
    record(l, person.name, `Added ${title}`, id); return id;
  },
  feedback(l, b, person) {
    if (Array.isArray(b.ids)) {
      if (b.action !== "keep" && b.action !== "reopen") no(400, "Sort these one at a time.");
      const ids = new Set(b.ids), fits = l.feedback.filter((x) => ids.has(x.id) && (b.action === "keep" ? x.status === "new" && x.feature : x.status !== "new"));
      for (const x of fits) ROUTES.feedback(l, { id: x.id, action: b.action }, person);
      return fits.length ? `${person.name} ${b.action === "keep" ? "sorted" : "put back"} ${fits.length} requests` : null;
    }
    const f = l.feedback.find((x) => x.id === b.id) || no(404, "That request is not here any more. Reload and try again.");
    const decide = (feature) => { Object.assign(f, { status: "linked", feature, decidedBy: person.name, decidedOn: today() }); delete f.newFeature; delete f.bug; loosen(l); };
    if (b.action === "told" || b.action === "untold") {
      const fe = l.features.find((x) => x.id === f.feature);
      if (f.status !== "linked" || !fe || fe.stage !== "shipped") no(409, "That feature has not shipped yet.");
      const note = String(b.note || "").trim(); if (note.length > 2000) no(400, "Keep the note under 2000 characters.");
      // A person who asked twice is told once. Someone else at the same company is told on their own.
      const same = (v) => clean(v).toLowerCase(), day = fe.shippedOn || today();
      for (const x of l.feedback) if (x === f || (x.status === "linked" && x.feature === f.feature && x.account === f.account && same(x.person) === same(f.person) && String(x.received).slice(0, 10) <= day)) { if (b.action === "told") { x.toldOn = today(); x.toldBy = person.name; } else { delete x.toldOn; delete x.toldBy; } }
      if (note) f.note = note;
      return b.action === "told" ? `${person.name} told a customer a feature shipped` : `${person.name} put a customer back on the list to tell`;
    }
    if (b.action === "reopen") { if (f.status === "new") return null; f.status = "new"; for (const k of ["decidedBy", "decidedOn", "note", "toldOn", "toldBy"]) delete f[k]; loosen(l); return `${person.name} put a request back in the inbox`; }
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
      if (!title) no(400, "Give the new feature a name."); if (title.length > 70) no(400, "Keep the name under 70 characters.");
      const id = ROUTES.add(l, title, person); decide(id); return `${person.name} made a new feature from a request`;
    }
    if (b.action === "bug") { Object.assign(f, { status: "ignored", bug: true, feature: null, decidedBy: person.name, decidedOn: today() }); delete f.newFeature; loosen(l); return `${person.name} put a message with the bugs`; }
    if (b.action === "ignore") { delete f.bug; Object.assign(f, { status: "ignored", decidedBy: person.name, decidedOn: today() }); loosen(l); return `${person.name} marked a message as not feedback`; }
    no(400, "A request is kept, changed, made a new feature, marked not feedback or put back.");
  },
  feature(l, b, person) {
    if (b.action === "add") {
      const title = clean(b.title); if (!title) no(400, "Give the feature a name."); if (title.length > 70) no(400, "Keep the name under 70 characters.");
      ROUTES.add(l, title, person); return `${person.name} added a feature`;
    }
    const f = l.features.find((x) => x.id === b.id) || no(404, "That feature is not here any more. Reload and try again.");
    if (b.action === "merge") {
      const to = l.features.find((x) => x.id === b.into); if (!to || to === f) no(400, "Pick another feature to merge it into.");
      mergeFeature(l, f.id, to.id); record(l, person.name, `Merged ${f.title} into ${to.title}`, to.id); return `${person.name} merged two features`;
    }
    if (b.action === "remove") { removeFeature(l, f.id); record(l, person.name, `Removed ${f.title}`); return `${person.name} removed a feature`; }
    if ("title" in b || "short" in b || "theme" in b || "target" in b) {
      const title = "title" in b ? clean(b.title) : f.title, short = "short" in b ? clean(b.short) : f.short || "", theme = "theme" in b ? b.theme || "" : f.theme || "", target = "target" in b ? clean(b.target) : f.target || "";
      if (!title) no(400, "Give the feature a name."); if (title.length > 70) no(400, "Keep the name under 70 characters."); if (short.length > 18) no(400, "Keep the name on the petal under 18 characters."); if (target.length > 20) no(400, "Keep the target under 20 characters.");
      if (theme && !l.themes.some((t) => t.id === theme)) no(400, "Pick a theme from the list.");
      if (l.features.some((x) => x !== f && x.title.toLowerCase() === title.toLowerCase())) no(409, "Another feature has that name. Merge the two instead.");
      const hand = Object.assign({}, f.hand), was = JSON.stringify([f.title, f.short || "", f.theme || "", f.target || ""]); if (JSON.stringify([title, short, theme, target]) === was) return null;
      if (title !== f.title || short !== (f.short || "")) hand.name = true; if (theme !== (f.theme || "")) hand.theme = true;
      if (title !== f.title) record(l, person.name, `Renamed ${f.title} to ${title}`, f.id);
      Object.assign(f, { title, short, theme, target, handBy: person.name }, Object.keys(hand).length ? { hand } : {}); for (const k of ["short", "theme", "target"]) if (!f[k]) delete f[k];
      return `${person.name} changed a feature's name or theme`;
    }
    if ("shippedOn" in b) { if (f.stage !== "shipped") no(409, "That feature has not shipped yet."); if (!isDay(b.shippedOn) || b.shippedOn > today()) no(400, "Give the day it shipped, today or before."); if (b.shippedOn === f.shippedOn) return null; f.shippedOn = b.shippedOn; return `${person.name} changed the day a feature shipped`; }
    if ("column" in b) {
      if (b.column !== null && !COLUMNS.includes(b.column)) no(400, "A feature goes in Now, Next or Later.");
      if (f.column === b.column) return null;
      f.column = b.column; f.hand = Object.assign({}, f.hand, { column: true }); f.handBy = person.name; record(l, person.name, b.column ? `Moved ${f.title} to ${up(b.column)}` : `Took ${f.title} off the roadmap`, f.id);
      return `${person.name} moved a feature on the roadmap`;
    }
    if ("stage" in b) {
      if (!STAGES.includes(b.stage)) no(400, "A feature is an idea, a 1-pager, in design, being built or shipped.");
      if (f.stage === b.stage) return null;
      f.stage = b.stage; if (b.stage === "shipped") f.shippedOn = today(); else delete f.shippedOn;
      f.hand = Object.assign({}, f.hand, { stage: true }); f.handBy = person.name; record(l, person.name, `${f.title} is now ${STAGE_WORDS[b.stage]}`, f.id);
      return `${person.name} changed a feature's status`;
    }
    if (!("value" in b) && !("effort" in b)) no(400, "Say what to change on this feature.");
    b = { value: "value" in b ? b.value : f.value, effort: "effort" in b ? b.effort : f.effort };
    if ([b.value, b.effort].some((v) => v != null && !step(v))) no(400, "Impact and effort are each a whole number from 1 to 5.");
    // Pressing the same dot again is a yes to the analyst's guess, so it is saved too.
    if (f.value === b.value && f.effort === b.effort && f.hand && f.hand.grid) return null;
    Object.assign(f, { value: b.value, effort: b.effort }); f.hand = Object.assign({}, f.hand, { grid: true }); f.handBy = person.name;
    return `${person.name} moved a feature on the grid`;
  },
  theme(l, b, person) {
    const t = l.themes.find((x) => x.id === b.id) || no(404, "That theme is not here any more. Reload and try again.");
    if (b.action === "merge") { const to = l.themes.find((x) => x.id === b.into); if (!to || to === t) no(400, "Pick another theme to merge it into."); mergeTheme(l, t.id, to.id); record(l, person.name, `Merged the theme ${t.title} into ${to.title}`); return `${person.name} merged two themes`; }
    const title = clean(b.title); if (!title) no(400, "Give the theme a name."); if (title.length > 60) no(400, "Keep the name under 60 characters."); if (title === t.title) return null;
    t.title = title; t.hand = true; return `${person.name} renamed a theme`;
  },
  desk(l, b, person) {
    if (b.read && typeof b.read === "object") {
      const read = Object.assign({}, l.read); for (const k of ["slack", "gmail"]) if (k in b.read) { const v = clean(b.read[k]); if (v.length > 200) no(400, "Keep it under 200 characters."); if (v) read[k] = v; else delete read[k]; }
      if (JSON.stringify(read) === JSON.stringify(l.read || {})) return null; l.read = read; return `${person.name} chose what the analyst reads`;
    }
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
      if (flat.length > (k === "scope" ? 1200 : k === "outScope" ? 800 : k === "done" ? 2400 : 600)) no(400, "That is too long for one part of a one-page spec.");
      if (k === "done" && v.length > 12) no(400, "Keep it to 12 done lines.");
      if (JSON.stringify(v) === JSON.stringify(s[k] == null ? (k === "done" ? [] : "") : s[k])) continue;
      s[k] = v; s.hand = Object.assign({}, s.hand, { [k]: true }); changed++;
    }
    if (!changed) return null;
    s.handBy = person.name; delete s.askedOn;
    return `${person.name} changed a spec`;
  },
  release(l, b, person) {
    const r = l.releases.find((x) => x.id === b.id) || no(404, "Those release notes are not here any more. Reload and try again.");
    if (b.action === "unsent") { if (!r.sentOn) return null; delete r.sentOn; return `${person.name} marked the release notes as not sent`; }
    if (r.sentOn) no(409, "These notes already went out.");
    if (b.action === "sent") { r.sentOn = today(); return `${person.name} sent the release notes`; }
    if (b.action === "asked") { r.askedOn = new Date().toISOString(); return `${person.name} asked for the OK to send the release notes`; }
    const it = r.items.find((x) => x.id === b.item) || no(404, "That line is not in these notes any more. Reload and try again.");
    const v = clean(b.line);
    if (!v) no(400, "A line needs words."); if (v.length > 240) no(400, "Keep a line under 240 characters.");
    if (v === it.line) return null;
    Object.assign(it, { line: v, hand: true, handBy: person.name }); delete r.askedOn;
    return `${person.name} changed a line of the release notes`;
  },
};

// The last few changes, so any one of them can be taken back while nothing else has changed since.
const PAST = new Map();
function remember(before, after) { const token = Math.random().toString(36).slice(2, 12); PAST.set(token, { before, updated: after.updated }); while (PAST.size > 12) PAST.delete(PAST.keys().next().value); return token; }
const told = (message) => { if (typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message }); };
const unread = "Your desk could not be read just now, so nothing was changed. Try again in a moment.";

/** One change, read and saved in one turn. Gives the status and what to answer. */
function change(route, b, person) {
  if (route === "example") { const r = seed(b.desk); return r.ok ? [200, r] : [400, { error: "The example could not be saved: " + r.problems.slice(0, 3).join("; ") }]; }
  let l; try { l = current(); } catch { return [503, { error: unread }]; }
  if (route === "undo") {
    const p = PAST.get(b.token); if (!p) no(409, "It is too late to undo that."); if (p.updated !== l.updated) no(409, "Something else changed since, so that was left as it is.");
    PAST.delete(b.token); const r = save(p.before); if (!r.ok) return [409, { error: "That could not be undone. Reload and try again." }]; told(`${person.name} took back a change`); return [200, { ok: true, latest: r.l }];
  }
  const before = JSON.parse(JSON.stringify(l)), message = ROUTES[route](l, b, person);
  if (!message) return [200, { ok: true, latest: l, note: "unchanged" }];
  const r = save(l);
  if (!r.ok) return [409, { error: "That could not be saved: " + r.problems.slice(0, 3).join("; ") }];
  told(message); return [200, { ok: true, latest: r.l, undo: remember(before, r.l) }];
}

async function handle(req, res) {
  if (!TOKEN || req.headers["x-cabinet-app-token"] !== TOKEN) return json(res, 403, { error: "Not from this cabinet." });
  const route = new URL(req.url || "/", "http://product").pathname.slice(1);
  if (req.method === "GET" && route === "ping") return json(res, 200, { ok: true });
  if (req.method !== "POST" || !(route === "example" || route === "undo" || Object.prototype.hasOwnProperty.call(ROUTES, route) && route !== "add")) return json(res, 404, { error: "Not found." });
  const person = who(req);
  if (person.role !== "owner" && person.role !== "editor") return json(res, 403, { error: "Only the cabinet's owner and editors can change this." });
  let b; try { b = await body(req); } catch (e) { return json(res, 400, { error: "The request was " + e.message + "." }); }
  let code = 200, answer;
  try { [code, answer] = locked(() => change(route, b, person)); } catch (e) { if (e instanceof Refusal) return json(res, e.status, { error: e.message }); if (/busy/.test(e.message)) return json(res, 503, { error: "Your agent is saving just now. Try again in a moment." }); throw e; }
  return json(res, code, answer);
}

const server = http.createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) json(res, 500, { error: "Something went wrong. Try again." }); }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("SIGTERM", () => server.close(() => process.exit(0)));
