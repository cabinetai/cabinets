// Legal's own server: what the lawyers do by hand on the page.
//   GET  /ping
//   POST /deadline { id, action: "confirm", calendar? }   a deadline confirmed; with calendar, the page asked for the OK to add it
//   POST /deadline { id, action: "day", day }             the date changed by hand; an agent never puts it back
//   POST /deadline { id, action: "dismiss" | "restore" | "unask" }   not a deadline, back again, or the calendar request taken back
//   POST /deadline { id, action: "unconfirm" | "undate" }  Undo: waiting for an OK again, or the date the paper gives
//   POST /deadline { id, action: "done" | "undone" }       filed or done, or back on the list
//   POST /deadline { id, action: "newer" | "keep" }       a newer paper gives another date: take it, or keep the lawyer's
//   POST /task     { id, text?, done? }                    a task ticked or reworded
//   POST /inquiry  { id, draft } | { id, action: "asked" | "elsewhere" | "reopen" | "clear" | "unclear" }   a reply edited, sent for an OK or closed; a name the check found, cleared
//   POST /matter   { id, next } | { id, update } | { id, action: "update-asked" | "update-reopen" | "invoice-asked" | "invoice-reopen" | "close" | "open" }
//   POST /message  { id, action: "asked" | "answered" | "reopen" }   a client's message
//   POST /document { id, action: "reviewed" | "unreviewed" }
//   POST /time     { id, action: "approve" | "skip" | "reopen" }
//   POST /review   { action: "done" | "undo" }             the Monday docket review
//   POST /<deadline, task, inquiry, matter, message, time> { add: true, id, ... }   added by hand; { id, action: "remove" } takes it back
//   POST /source   { id }                                  the words around a deadline's sentence. Reads only
//   POST /example  { desk }                              the page's built-in example, saved before its first change; only when no desk is on disk
//   POST /conflict { name }                               the conflict check. Reads only, so a viewer may run it too
// Nothing here sends anything or adds an event. That happens only from the chat, after an OK there.
import http from "node:http";
import { apply, around, conflict, seed } from "./lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const APP = process.env.CABINET_APP_PATH || "";
const LIMIT = 32 * 1024, DESK = 256 * 1024; // the example is a whole desk
const ROUTES = ["/deadline", "/task", "/inquiry", "/matter", "/message", "/document", "/time", "/review", "/conflict", "/source", "/example"];

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
function who(req) {
  try { const u = JSON.parse(decodeURIComponent(req.headers["x-cabinet-user"] || "")); return { name: String((u && u.name) || "you").slice(0, 60), role: (u && u.role) || "viewer" }; }
  catch { return { name: "you", role: "viewer" }; }
}
function body(req, LIMIT) {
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
  const route = new URL(req.url || "/", "http://legal").pathname;
  if (req.method === "GET" && route === "/ping") return json(res, 200, { ok: true });
  if (req.method !== "POST" || !ROUTES.includes(route)) return json(res, 404, { error: "Not found." });
  const person = who(req);
  let b;
  try { b = await body(req, route === "/example" ? DESK : LIMIT); } catch (e) { return json(res, 400, { error: "The request was " + e.message + "." }); }
  if (route === "/conflict") { const r = conflict(String(b.name || "")); return r.problem ? json(res, 400, { error: r.problem }) : json(res, 200, Object.assign({ ok: true }, r)); }
  if (route === "/source") return json(res, 200, Object.assign({ ok: true }, around(String(b.id || ""))));
  if (person.role !== "owner" && person.role !== "editor") return json(res, 403, { error: "Only the cabinet's owner and editors can change this." });
  try {
    if (route === "/example") return json(res, 200, Object.assign({ ok: true }, seed(b.desk)));
    const r = apply(route.slice(1), b, person.name);
    if (r.message && typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message: r.message });
    return json(res, 200, { ok: true, latest: r.latest, note: r.note });
  } catch (e) { if (e.status) return json(res, e.status, { error: e.message }); throw e; }
}

const server = http.createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) json(res, 500, { error: "Something went wrong. Try again." }); }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("SIGTERM", () => server.close(() => process.exit(0)));
