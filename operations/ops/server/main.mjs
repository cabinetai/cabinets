// Operations' own server: what the ops team does by hand on the page.
//   GET  /ping
//   POST /request  { id, action, out?, reply? }   yes, changes, no, again, approved, declined, ordered, here or notrequest
//   POST /bulk     { items: [{ id, out }] }       the same yes for every new request in the list
//   POST /add      { text, who, site, kind, cost } a request typed in on the page
//   POST /rule     { id, kind?, from?, approver?, add?, remove? }   the team's rule table for who approves what
//   POST /tick     { checklist, item, done }      a step on a checklist
//   POST /followup { incident, id, asked? , note? }   a follow-up asked about, or closed
//   POST /contract { id, choice, pending?, out? }, { id, sent }, { id, clear } or { id, notice }   the team's decision, its
//                                                 message confirmed or taken back, or the notice date fixed by hand
//   POST /bill     { id }                         marked paid. Nothing is paid here
//   POST /sent     { id }                         a kept message the chat took
//   POST /undo     { was, tell? }                 takes one press back, when nothing else changed it since
//   POST /example  { example }                    the page's example, stored before its first change; never over a desk
// `seen` beside a record's id holds what the page showed of it, and `to` the approver: refused (409 "stale") when it changed.
// `tell: { id, label, text }` keeps the message of that press on the desk until /sent.
// `example: true` beside any of these says the page showed the example: refused once the team's own desk is there.
// Nothing here sends, pays or buys. A message reaches a person only from the chat, after an OK there.
import http from "node:http";
import { apply, keepExample, ROUTES } from "./lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const APP = process.env.CABINET_APP_PATH || "";
const LIMIT = 256 * 1024;

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
function who(req) {
  try { const u = JSON.parse(decodeURIComponent(req.headers["x-cabinet-user"] || "")); return { name: String((u && u.name) || "you"), role: (u && u.role) || "viewer" }; }
  catch { return { name: "you", role: "viewer" }; }
}
function body(req) {
  return new Promise((resolve, reject) => {
    // Past the cap the rest is read and dropped, so the answer still reaches the page.
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= LIMIT) chunks.push(c); });
    req.on("end", () => { if (size > LIMIT) return reject(new Error("too large")); try { const b = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}; if (!b || typeof b !== "object" || Array.isArray(b)) throw 0; resolve(b); } catch { reject(new Error("not JSON")); } });
    req.on("error", reject);
  });
}

async function handle(req, res) {
  if (!TOKEN || req.headers["x-cabinet-app-token"] !== TOKEN) return json(res, 403, { error: "Not from this cabinet." });
  const route = new URL(req.url || "/", "http://ops").pathname;
  if (req.method === "GET" && route === "/ping") return json(res, 200, { ok: true });
  if (req.method !== "POST" || !(route === "/example" || ROUTES.includes(route.slice(1)))) return json(res, 404, { error: "Not found." });
  const person = who(req);
  if (person.role !== "owner" && person.role !== "editor") return json(res, 403, { error: "Only the cabinet's owner and editors can change this." });
  let b;
  try { b = await body(req); } catch (e) { return json(res, 400, { error: "The request was " + e.message + "." }); }
  try {
    const r = route === "/example" ? keepExample(b.example) : apply(route.slice(1), b, person.name);
    if (r.message && typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message: r.message });
    return json(res, 200, { ok: true, latest: r.latest, undo: r.undo });
  } catch (e) { if (e.status) return json(res, e.status, { error: e.message, code: e.code }); throw e; }
}

const server = http.createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) json(res, 500, { error: "Something went wrong. Try again." }); }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("SIGTERM", () => server.close(() => process.exit(0)));
