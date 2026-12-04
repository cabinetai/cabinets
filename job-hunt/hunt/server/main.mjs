// Job Hunt's own server: what she does by hand on the page.
//   GET  /ping
//   POST /stage   { job, stage }                    a job moved by hand: saved, applied, interview, offer or closed
//   POST /line    { job, set: { "cv:<id>": text, "letter:<id>": text } }   her own words on lines of a tailored CV or letter
//   POST /prep    { id, text }                      her prep notes for an interview
//   POST /listing { id, url }                       a job link she pasted; the Job Coach saves the post
//   POST /asked   { kind, id, back? }               application, reply or follow: in the chat for her OK, or taken back
//   POST /search-prefs { prefs }                    what jobs to look for: roles, places, remote, salary, level, skip, perWeek
//   POST /match-save { id, job }                    a match the Job Coach found, saved as a job; it reads the post next
//   POST /match-skip { id }                         a match skipped; it never comes back
// Nothing here sends anything. An application, a reply or a follow-up goes out only from the chat, after her OK there.
import http from "node:http";
import { apply } from "./lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const APP = process.env.CABINET_APP_PATH || "";
const LIMIT = 64 * 1024;
const ROUTES = ["/stage", "/line", "/prep", "/listing", "/asked", "/search-prefs", "/match-save", "/match-skip"];

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
function who(req) {
  try { const u = JSON.parse(decodeURIComponent(req.headers["x-cabinet-user"] || "")); return { name: String((u && u.name) || "you").slice(0, 60), role: (u && u.role) || "viewer" }; }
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
  const route = new URL(req.url || "/", "http://hunt").pathname;
  if (req.method === "GET" && route === "/ping") return json(res, 200, { ok: true });
  if (req.method !== "POST" || !ROUTES.includes(route)) return json(res, 404, { error: "Not found." });
  const person = who(req);
  if (person.role !== "owner" && person.role !== "editor") return json(res, 403, { error: "Only the cabinet's owner and editors can change this." });
  let b;
  try { b = await body(req); } catch (e) { return json(res, 400, { error: "The request was " + e.message + "." }); }
  try {
    const r = apply(route.slice(1), b, person.name);
    if (r.message && typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message: r.message });
    return json(res, 200, { ok: true, latest: r.latest, note: r.note });
  } catch (e) { if (e.status) return json(res, e.status, { error: e.message }); throw e; }
}

const server = http.createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) json(res, 500, { error: "Something went wrong. Try again." }); }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("SIGTERM", () => server.close(() => process.exit(0)));
