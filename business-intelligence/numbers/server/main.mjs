// Business Intelligence's own server: what the owner does by hand on the page.
//   GET  /ping
//   POST /example { latest }                          the example the page shows, saved as the numbers before its first change
//   POST /build   {}                                  read the exports again and work out every number
//   POST /goal    { metric, target } | { metric, remove: true }   a goal for this month, set by hand; an agent never changes it
//   POST /check   { id, action: "explained" | "reopen", note? }    the payments and books mismatch, marked explained or reopened
//   POST /digest  { id, action: "asked" | "reopen" | "decision", text? }   the weekly digest: asked for by email, taken back, decision edited
// Nothing here sends anything. The digest reaches the owner's inbox only from the chat, after an OK there.
import http from "node:http";
import { apply } from "./lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const APP = process.env.CABINET_APP_PATH || "";
const LIMIT = 64 * 1024, EXAMPLE_LIMIT = 1024 * 1024; // the example carries every number the page shows
const ROUTES = ["/example", "/build", "/goal", "/check", "/digest"];

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
function who(req) {
  try { const u = JSON.parse(decodeURIComponent(req.headers["x-cabinet-user"] || "")); return { name: String((u && u.name) || "you"), role: (u && u.role) || "viewer" }; }
  catch { return { name: "you", role: "viewer" }; }
}
function body(req, max = LIMIT) {
  return new Promise((resolve, reject) => {
    // Past the cap the rest is read and dropped, so the answer still reaches the page.
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= max) chunks.push(c); });
    req.on("end", () => { if (size > max) return reject(new Error("too large")); try { const b = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}; if (!b || typeof b !== "object" || Array.isArray(b)) throw 0; resolve(b); } catch { reject(new Error("not JSON")); } });
    req.on("error", reject);
  });
}

async function handle(req, res) {
  if (!TOKEN || req.headers["x-cabinet-app-token"] !== TOKEN) return json(res, 403, { error: "Not from this cabinet." });
  const route = new URL(req.url || "/", "http://numbers").pathname;
  if (req.method === "GET" && route === "/ping") return json(res, 200, { ok: true });
  if (req.method !== "POST" || !ROUTES.includes(route)) return json(res, 404, { error: "Not found." });
  const person = who(req);
  if (person.role !== "owner" && person.role !== "editor") return json(res, 403, { error: "Only the cabinet's owner and editors can change this." });
  let b;
  try { b = await body(req, route === "/example" ? EXAMPLE_LIMIT : LIMIT); } catch (e) { return json(res, 400, { error: "The request was " + e.message + "." }); }
  try {
    const r = apply(route.slice(1), b, person.name);
    if (r.message && typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message: r.message });
    return json(res, 200, { ok: true, latest: r.latest, note: r.note });
  } catch (e) { if (e.status) return json(res, e.status, { error: e.message }); throw e; }
}

const server = http.createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) json(res, 500, { error: "Something went wrong. Try again." }); }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("SIGTERM", () => server.close(() => process.exit(0)));
