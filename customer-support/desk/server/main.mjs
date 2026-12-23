// Customer support: the page's own server. Cabinet starts it once the cabinet's owner has allowed it, and the page
// reaches it at /api/app-server/run/<cabinet>/desk/~/<route>. It writes what a person does by hand, through the same
// helper the Customer Manager uses (lib.mjs). It never sends: an approved email reply is recorded here as a send card,
// and the page then asks the Customer Manager in the chat to show it as a SEND_EMAIL card, which goes out only when the
// owner approves it there. A WhatsApp reply is copied on the page and sent by the owner.
//
// Each part keeps its routes in its own file:
//   GET  /ping
//   GET  /ledger                      data/support.json as it is, for a file past Cabinet's 2 MiB small-file reader
//   routes/desk.mjs       /own /example /leave-example /reset-example /undo
//   routes/tickets.mjs    /approve /asked /takeback /sent /draft /revert /decide /undecide /askans /field /close /snooze
//                         /tag /note /vip /cnote
//   routes/knowledge.mjs  /ans-add /ans-edit /ans-publish /art-publish /art-reviewed /art-delete /asktopic /survey
//   routes/rules.mjs      /rule /target /hours
// A route gets { b, person, now, at, cur } and returns { next, message, extra } to save, or { error, code } to refuse.
// Every change but an approval keeps the file as it was before, once, so the page's Undo can put it back
// (POST /undo with the time the change was saved), until anything else is saved.
import http from "node:http";
import fs from "node:fs";
import { build, commit, current, damaged, DAMAGED, FILE } from "./lib.mjs";
import * as desk from "./routes/desk.mjs";
import * as tickets from "./routes/tickets.mjs";
import * as knowledge from "./routes/knowledge.mjs";
import * as rules from "./routes/rules.mjs";

const ROUTES = Object.assign({}, desk.routes, tickets.routes, knowledge.routes, rules.routes);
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
  const route = new URL(req.url || "/", "http://desk").pathname;
  if (req.method === "GET" && route === "/ping") return json(res, 200, { ok: true });
  if (req.method === "GET" && route === "/ledger") {
    if (!fs.existsSync(FILE)) return refuse(res, 404, "There is no Customer support file yet.");
    const d = current(); if (!d) return refuse(res, 422, "The saved Customer support file cannot be read.");
    return json(res, 200, d);
  }
  if (req.method !== "POST" || !ROUTES[route]) return refuse(res, 404, "Not found.");
  const p = person(req);
  if (p.role !== "owner" && p.role !== "editor") return refuse(res, 403, "Only the cabinet's owner and editors can change Customer support.");
  let b;
  try { b = await body(req); } catch (e) { return refuse(res, 400, "The request was " + e.message + "."); }
  const now = new Date();
  // A file that cannot be read is never treated as empty: a save over it would lose what it held.
  if (damaged()) return refuse(res, 409, DAMAGED);
  const cur = current();
  const out = await ROUTES[route]({ b, person: p, now, at: now.toISOString(), cur });
  if (out.error) return refuse(res, out.code || 400, out.error);
  if (out.reply) return json(res, 200, { ok: true, ...out.reply });
  const { d, problems } = build(out.next, now);
  if (problems.length) return refuse(res, 400, "That could not be saved: " + problems.join("; "));
  const keep = out.undoable !== false && cur;
  commit(d, now, keep ? cur : null);
  if (typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/support.json`], message: out.message });
  return json(res, 200, { ok: true, data: d, ...(keep ? { undo: d.at } : {}), ...(out.extra || {}) });
}

const server = http.createServer((req, res) => { handle(req, res).catch((e) => { try { refuse(res, 500, "Customer support's server hit a problem: " + (e && e.message)); } catch { } }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("SIGTERM", () => server.close(() => process.exit(0)));
