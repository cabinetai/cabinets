// HR's own server: what the team does by hand on the page.
//   GET  /ping
//   POST /answer   { id, text }             the team's own words for an answer; an agent's later draft never replaces them
//   POST /question { id, action }           asked (with the text shown, sent for approval in the chat), sent, elsewhere, redraft, or reopen
//   POST /tick     { person, item, done }   a step on someone's start or leaving checklist
//   POST /renew    { id, until?, undo?, started? }    a paper renewed, with its new date (undo: true puts the old one back); ID papers or a training checked, with none
//   POST /request  { id, action, reply? }   time off: approve or decline (with the reply and the days shown), handled (private leave), cancel, uncancel, sent, reopen, recorded, unrecorded
//   POST /policy   { id, title, text }      the handbook had no answer: the team's words become a section and the answer
//   POST /section  { id, title?, text?, for?, was?, add?, remove?, file? }  a handbook section edited in place (was: what the page showed), new, deleted, or compared with its file
//   POST /example  { example }              the page's example, stored before the first change to it (never over a desk)
// `example: true` beside any of these says the page showed the example: refused once the team's own desk is there.
// Nothing here sends anything. A reply reaches a person only from the chat, after an OK there.
import http from "node:http";
import { apply, keepExample } from "./lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const APP = process.env.CABINET_APP_PATH || "";
const LIMIT = 64 * 1024;
const ROUTES = ["/answer", "/question", "/tick", "/renew", "/request", "/policy", "/section", "/example"];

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
  const route = new URL(req.url || "/", "http://hr").pathname;
  if (req.method === "GET" && route === "/ping") return json(res, 200, { ok: true });
  if (req.method !== "POST" || !ROUTES.includes(route)) return json(res, 404, { error: "Not found." });
  const person = who(req);
  if (person.role !== "owner" && person.role !== "editor") return json(res, 403, { error: "Only the cabinet's owner and editors can change this." });
  let b;
  try { b = await body(req); } catch (e) { return json(res, 400, { error: "The request was " + e.message + "." }); }
  try {
    const r = route === "/example" ? keepExample(b.example) : apply(route.slice(1), b, person.name);
    if (r.message && typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message: r.message });
    return json(res, 200, { ok: true, latest: r.latest, note: r.note });
  } catch (e) { if (e.status) return json(res, e.status, { error: e.message, code: e.code }); throw e; }
}

const server = http.createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) json(res, 500, { error: "Something went wrong. Try again." }); }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("SIGTERM", () => server.close(() => process.exit(0)));
