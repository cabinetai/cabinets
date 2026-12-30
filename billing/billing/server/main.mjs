// Money Drawer's own server. Cabinet starts it from a read-only copy of billing/server/ once the cabinet's owner has
// allowed it, and the page reaches it at /api/app-server/run/<cabinet>/billing/~/<route>. It saves what the person does
// by hand on the page. Each change is in actions.mjs, which the page runs too, so both always agree.
// It never sends anything and never pays anything.
//
//   POST /<action>        one change from actions.mjs, with its fields as JSON; answers with the list as it now stands
//   POST /start           an empty list of your own, when there is none yet
//   POST /photo           a photo of a job note (the picture itself): kept in incoming/photos/ for the assistant to read
//   POST /export          { year }  the year's costs as a CSV in Exports/ for the accountant
//   POST /year-end        { year }  the year in one CSV in Exports/ for the accountant (the PDF is the page's)
//   POST /accountant      { year }  all of it: the year, every cost, every payment in and who still owed
//   GET  /ledger          the saved ledger when it is too big for Cabinet's small-file reader
//   GET  /ping
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import * as M from "./money-lib.mjs";
import { expensesCsv, paymentsCsv, owedCsv } from "./spend-lib.mjs";
import { ACTIONS, act } from "./actions.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const WS = process.env.CABINET_WORKSPACE || "";
const LIMIT = 64 * 1024, PHOTO_LIMIT = 12 * 1024 * 1024;

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
const refuse = (res, code, error) => json(res, code, { error });
// Cabinet says who is asking. Without that, nobody may change anything.
function who(req) {
  try { const u = JSON.parse(decodeURIComponent(req.headers["x-cabinet-user"] || "")); return { name: (u && u.name) || "you", role: (u && u.role) || "viewer" }; }
  catch { return { name: "you", role: "viewer" }; }
}
function body(req, limit) {
  return new Promise((resolve, reject) => {
    // Past the cap the rest is read and dropped, so the answer still reaches the page.
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= limit) chunks.push(c); });
    req.on("end", () => size > limit ? reject(new Error("too large")) : resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}
function changed(paths, message) {
  if (typeof process.send === "function") process.send({ type: "changed", paths: paths.map((p) => (WS ? WS + "/" : "") + p), message });
}
/** Today where the person is: the page says its day, and this computer may be a time zone away, so a day off is fine. */
const dayFor = (given) => { const t = M.today(); return /^\d{4}-\d\d-\d\d$/.test(String(given || "")) && Math.abs(M.daysBetween(t, given)) <= 1 ? given : t; };
const latest = (now, more) => Object.assign({ ok: true, latest: M.build(M.current(), now).l }, more);

const KINDS = [[/^\xff\xd8\xff/, "jpg"], [/^\x89PNG/, "png"], [/^RIFF[\s\S]{4}WEBP/, "webp"]];
function savePhoto(res, buf) {
  const head = buf.subarray(0, 12).toString("latin1"), kind = KINDS.find(([re]) => re.test(head));
  if (!kind) return refuse(res, 400, "That is not a photo this can read. Use a JPG or a PNG.");
  const dir = path.join(M.root, "incoming", "photos"); fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");
  let n = 1, name; do name = `note-${stamp}${n > 1 ? "-" + n : ""}.${kind[1]}`; while (n++ && fs.existsSync(path.join(dir, name)));
  fs.writeFileSync(path.join(dir, name), buf, { flag: "wx" });
  const rel = "incoming/photos/" + name;
  changed([rel], "Photo of a job note added in Money Drawer");
  return json(res, 200, { ok: true, photo: rel });
}

async function handle(req, res) {
  if (!TOKEN || req.headers["x-cabinet-app-token"] !== TOKEN) return refuse(res, 403, "Not from this cabinet.");
  const url = new URL(req.url || "/", "http://billing"), name = url.pathname.slice(1);
  if (req.method === "GET" && name === "ping") return json(res, 200, { ok: true });
  if (req.method === "GET" && name === "ledger") return M.hasList() ? json(res, 200, M.current()) : refuse(res, 404, "There is no saved list yet.");
  if (req.method !== "POST" || !(ACTIONS.includes(name) || ["start", "photo", "export", "year-end", "accountant"].includes(name))) return refuse(res, 404, "Not found");
  const person = who(req);
  if (person.role !== "owner" && person.role !== "editor") return refuse(res, 403, "Only the cabinet's owner and editors can change Money Drawer.");
  let raw; try { raw = await body(req, name === "photo" ? PHOTO_LIMIT : LIMIT); } catch { return refuse(res, 413, name === "photo" ? "That photo is larger than 12 MB." : "That is too much text for one change."); }
  if (name === "photo") return savePhoto(res, raw);
  let b; try { b = raw.length ? JSON.parse(raw.toString("utf8")) : {}; } catch { b = null; }
  if (!b || typeof b !== "object" || Array.isArray(b)) return refuse(res, 400, "That change could not be read. Reload and try again.");
  const now = dayFor(b.day), free = M.lock();
  try { return save(res, name, b, person, now); } finally { free(); }
}
function save(res, name, b, person, now) {
  if (name === "start") {
    if (!M.hasList()) { M.commit(M.build({ business: {}, invoices: [] }, now).l); changed([M.relFile()], "Started your own Money Drawer"); }
    return json(res, 200, latest(now));
  }
  if (name === "export" || name === "year-end") {
    const year = String(b.year || "");
    if (!/^\d{4}$/.test(year) || year > now.slice(0, 4)) return refuse(res, 400, "Which year? Four digits, this year or before.");
    const l = M.build(M.current(), now).l;
    const out = name === "export" ? expensesCsv(l, year, M.root, (v) => String(v || "")) : M.saveYear(l, (l.years || []).find((x) => x.year === year), year, now);
    if (out.error) return refuse(res, 409, out.error);
    changed([out.file], "Saved for the accountant");
    return json(res, 200, { ok: true, export: out });
  }
  if (name === "accountant") {
    const year = String(b.year || "");
    if (!/^\d{4}$/.test(year) || year > now.slice(0, 4)) return refuse(res, 400, "Which year? Four digits, this year or before.");
    const l = M.build(M.current(), now).l, files = [M.saveYear(l, (l.years || []).find((x) => x.year === year), year, now), expensesCsv(l, year, M.root, (v) => String(v || "")), paymentsCsv(l, year, M.root), owedCsv(l, year, M.root, now)].filter((x) => x.file).map((x) => x.file);
    if (!files.length) return refuse(res, 409, `There is nothing in ${year} to save.`);
    changed(files, "Saved for the accountant");
    return json(res, 200, { ok: true, files });
  }
  const r = act(M.current(), name, b, person.name, now);
  if (r.error) return refuse(res, r.code, r.error);
  M.commit(r.l);
  changed([M.relFile()], r.message);
  return json(res, 200, latest(now, { note: r.note, draft: r.draft }));
}

const server = http.createServer((req, res) => { handle(req, res).catch((e) => { try { refuse(res, 500, "Money Drawer could not do that: " + (e && e.message ? e.message : String(e))); } catch { /* the answer has gone already */ } }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("message", () => { /* the host's replies; this server asks nothing */ });
const stop = () => server.close(() => process.exit(0));
process.on("SIGTERM", stop); process.on("SIGINT", stop);
