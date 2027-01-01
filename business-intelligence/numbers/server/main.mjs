// Business Intelligence's own server: what the owner does by hand on the page.
//   GET  /ping
//   GET  /lines?file=<export>&q=<words>&at=<line>   lines of an export, to read them (Excel workbooks too)
//   POST /peek?name=<file name>&map=<json>          a file as the body: what it would bring. Nothing is kept
//   POST /peek { file, map? }                       the same for a file already in exports/
//   POST /file?name=<file name>&map=<json>          a file as the body, kept as it is in exports/, and counted
//   POST /map    { file, map }                      what a file in an unknown layout is, and which column is which,
//                                                   or map.sheets: the sheets of a workbook that count
//   POST /remove { file }   POST /restore { file }  a file the owner added, put aside in exports/.removed/ or back
//   POST /build  {}                                 read the exports again and work out every number
//   POST /goal   { metric, target } | { metric, remove: true }
//   POST /limits { orders?, ads? }                  the most orders a day, and the most to spend on ads this month
//   POST /name   { name }                           what the shop is called
//   POST /check  { day, reason } | { day }          a day the payments and the books differ, explained or opened again
//   POST /decide { id, st } | { id, due } | { id, draft } | { id, doer | cost | expect | did } | { add, id? } | { id, remove: true }
//   POST /digest { week, changes, decision } | { week, action: "asked" | "sent" | "reopen" }   the Monday email
// Nothing here sends anything. The email reaches the owner's inbox only from the chat, after an OK there.
import http from "node:http";
import { apply, addFile, peek, peekKept, lines, locked, Busy, Damaged, ROUTES } from "./lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const APP = process.env.CABINET_APP_PATH || "";
const LIMIT = 64 * 1024, MAX_FILE = 25 * 1024 * 1024;

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
function who(req) {
  try { const u = JSON.parse(decodeURIComponent(req.headers["x-cabinet-user"] || "")); return { name: String((u && u.name) || "you"), role: (u && u.role) || "viewer" }; }
  catch { return { name: "you", role: "viewer" }; }
}
function bytes(req, max, words) {
  return new Promise((resolve, reject) => {
    // Past the cap the rest is read and dropped, so the answer still reaches the page.
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= max) chunks.push(c); });
    req.on("end", () => (size > max ? reject(Object.assign(new Error(words), { status: 413 })) : resolve(Buffer.concat(chunks)))); req.on("error", reject);
  });
}
const parse = (t) => { try { const b = t.length ? JSON.parse(t.toString("utf8")) : {}; if (!b || typeof b !== "object" || Array.isArray(b)) throw 0; return b; } catch { throw Object.assign(new Error("The request was not JSON."), { status: 400 }); } };

async function handle(req, res) {
  if (!TOKEN || req.headers["x-cabinet-app-token"] !== TOKEN) return json(res, 403, { error: "Not from this cabinet." });
  const url = new URL(req.url || "/", "http://numbers"), route = url.pathname.slice(1), q = url.searchParams, isFile = q.has("name");
  if (req.method === "GET" && route === "ping") return json(res, 200, { ok: true });
  if (req.method === "GET" && route === "lines") return json(res, 200, Object.assign({ ok: true }, lines(q.get("file") || "", q.get("q"), q.get("at"))));
  if (req.method !== "POST" || !(route === "peek" || (route === "file" && isFile) || ROUTES.includes(route))) return json(res, 404, { error: "Not found." });
  const person = who(req);
  if (person.role !== "owner" && person.role !== "editor") return json(res, 403, { error: "Only the cabinet's owner and editors can change this." });
  const changed = (r) => { if (r.message && typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message: r.message }); return json(res, 200, { ok: true, latest: r.latest, note: r.note, file: r.file }); };
  if (isFile && (route === "peek" || route === "file")) {
    const buf = await bytes(req, MAX_FILE, "That file is larger than 25 MB. Export fewer weeks and add that."), map = q.get("map") ? parse(q.get("map")) : null;
    if (route === "peek") return json(res, 200, Object.assign({ ok: true }, peek(q.get("name"), buf, map)));
    return changed(locked(() => addFile(q.get("name"), buf, map, person.name)));
  }
  const b = parse(await bytes(req, LIMIT, "The request was too large."));
  if (route === "peek") return json(res, 200, Object.assign({ ok: true }, peekKept(b.file, b.map)));
  return changed(locked(() => apply(route, b, person.name)));
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    if (res.headersSent) return;
    if (e.status) return json(res, e.status, { error: e.message });
    if (e instanceof Busy) return json(res, 409, { error: e.message });
    if (e instanceof Damaged) return json(res, 409, { error: "Your numbers file cannot be read right now, so nothing was saved. Try again in a moment." });
    json(res, 500, { error: "Something went wrong. Try again." });
  });
});
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("SIGTERM", () => server.close(() => process.exit(0)));
