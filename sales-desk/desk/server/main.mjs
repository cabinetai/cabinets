// Sales: the page's own server. Cabinet starts it once the cabinet's owner has allowed it, and the page reaches it
// at /api/app-server/run/<cabinet>/desk/~/<route>. It writes what a person does by hand, through the same helper
// the agents use (lib.mjs). It never sends anything to anyone: a reply or a quote reaches a customer only as an
// approval card in the chat.
//
// Each section keeps its routes in its own file (routes/<section>.mjs), so the four sections can grow apart:
//   GET  /ping
//   GET  /ledger                      data/sales.json as it is, for a file past Cabinet's 2 MiB small-file reader
//   routes/pipeline.mjs  /own /example /leave-example /stage /next /check /sell-next /targets /import /deal
//   routes/replies.mjs   /draft /asked /unask /note /call /handled /snooze /not-lead /answered (a WhatsApp reply the person copied and sent)
//   routes/quotes.mjs    /quote /quote-edit /quote-extend /quote-status /quote-remove /price /price-remove /billing /quote-billed
//   routes/playbook.mjs  /play
//   routes/desk.mjs      /forecast /deal-edit /person /contact /followup /update /recap /brief /enroll /sequence
// Agent commands live in the same files: prepare, waiting, quiet (Replies); prices, price, quote, quote-sent, quote-accepted,
// bill <quote-id> (Quotes); play, play used <list> <id> (Playbook). `node desk/desk.mjs help` lists them all.
// A route gets { b, person, now, at, cur } and returns { next, message, extra } to save, or { error, code } to refuse.
import http from "node:http";
import fs from "node:fs";
import { build, commit, current, damaged, empty, DAMAGED, FILE } from "./lib.mjs";
import * as pipeline from "./routes/pipeline.mjs";
import * as replies from "./routes/replies.mjs";
import * as quotes from "./routes/quotes.mjs";
import * as playbook from "./routes/playbook.mjs";
import * as desk from "./routes/desk.mjs";

const ROUTES = Object.assign({}, pipeline.routes, replies.routes, quotes.routes, playbook.routes, desk.routes);
// These decide for themselves what no saved file means. Every other save on a new desk starts from an empty one, so the
// first thing a person adds by hand also creates the file.
const STARTS = new Set(["/own", "/example", "/leave-example"]);
const TOKEN = process.env.CABINET_APP_TOKEN || "";
const APP = process.env.CABINET_APP_PATH || "";
const LIMIT = 64 * 1024;

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
const refuse = (res, code, error) => json(res, code, { error });
function person(req) {
  try { const u = JSON.parse(decodeURIComponent(req.headers["x-cabinet-user"] || "")); return { name: (u && u.name) || "", email: (u && u.email) || "", role: (u && u.role) || "" }; }
  catch { return { name: "", email: "", role: "" }; }
}
function body(req) {
  return new Promise((resolve, reject) => {
    // Past the cap the rest is read and dropped, so the answer still reaches the page.
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= LIMIT) chunks.push(c); });
    req.on("end", () => { if (size > LIMIT) return reject(new Error("too large")); try { const v = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}; if (!v || typeof v !== "object" || Array.isArray(v)) throw 0; resolve(v); } catch { reject(new Error("not JSON")); } });
    req.on("error", reject);
  });
}

async function handle(req, res) {
  if (!TOKEN || req.headers["x-cabinet-app-token"] !== TOKEN) return refuse(res, 403, "Not from this cabinet.");
  const route = new URL(req.url || "/", "http://sales").pathname;
  if (req.method === "GET" && route === "/ping") return json(res, 200, { ok: true });
  // The saved file as it is, for when it is past what Cabinet's small-file reader takes (2 MiB).
  if (req.method === "GET" && route === "/ledger") {
    if (!fs.existsSync(FILE)) return refuse(res, 404, "There is no Sales file yet.");
    const d = current(); if (!d) return refuse(res, 422, "The saved Sales file cannot be read.");
    return json(res, 200, d);
  }
  if (req.method !== "POST" || !ROUTES[route]) return refuse(res, 404, "Not found.");
  const p = person(req);
  if (p.role !== "owner" && p.role !== "editor") return refuse(res, 403, "Only the cabinet's owner and editors can change Sales.");
  let b;
  try { b = await body(req); } catch (e) { return refuse(res, 400, "The request was " + e.message + "."); }
  const now = new Date();
  // A file that cannot be read is never treated as empty: a save over it would lose what it held.
  if (damaged()) return refuse(res, 409, DAMAGED);
  const out = await ROUTES[route]({ b, person: p, now, at: now.toISOString(), cur: current() || (STARTS.has(route) ? null : empty()) });
  if (out.error) return refuse(res, out.code || 400, out.error);
  if (out.reply) return json(res, 200, { ok: true, ...out.reply });
  const { d, problems } = build(out.next, now);
  if (problems.length) return refuse(res, 400, "That could not be saved: " + problems.join("; "));
  commit(d, now);
  if (typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/sales.json`], message: out.message });
  return json(res, 200, { ok: true, data: d, ...(out.extra || {}) });
}

const server = http.createServer((req, res) => { handle(req, res).catch((e) => { try { refuse(res, 500, "Sales' server hit a problem: " + (e && e.message)); } catch { } }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("SIGTERM", () => server.close(() => process.exit(0)));
