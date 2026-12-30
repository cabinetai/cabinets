// Health & Fitness's own server: what the person does by hand on the page. Cabinet starts it once the cabinet's owner
// has allowed it, and the page reaches it at /api/app-server/run/<cabinet>/health/~/<route>.
//   GET  /ping
//   POST /start                                   leave the sample: an empty week of your own
//   POST /export   { upload, part, parts, name, size, data, tz }   an export file in parts (base64); the last part reads it
//   POST /settings { units?: "mi" | "km", times?: { breakfast, lunch, train, dinner, bed } }
//   POST /plan-new { goal, race?, level, days, care? }   /plan-fit { cancel? }   /plan-life { why: "busy" | "week" | "ill" }   /plan-undo   /plan-end   /plan-asked { cancel? }
//   POST /session { id, act: "done" | "skip" | "undo" | "felt" | "soften" | "move", felt?, day? }
//   POST /goal-add { text }   /goal-tick { id, on }   /goal-remove { id }   /check { key, value }
//   POST /workout-add { kind, day, time?, dur?, dist?, unit, sets?, session? }   /workout-remove { id }   (only ones logged here)
//   POST /habit-add { name }   /habit-remove { id }   /habit-tick { id, day, on }
//   POST /checkup-add { what, when?, with? }   /checkup-edit { id, when?, what?, with? }   /checkup-done { id, undo? }
//   POST /checkup-remove { id }   /checkup-asked { id, cancel? }   a visit handed to the chat to go on the calendar
//   POST /question-add { text }   /question-done { id, undo? }   /question-remove { id }
//   Food (food.mjs): POST /food-add { day, meal, key? | name, kcal, p?, c?, f?, fb?, unit?, amount? }   /food-edit { id, amount?, meal?, day?, name?, kcal? }
//   POST /food-remove { id }   /food-copy { from, to, meal, into? }   /food-words { day, meal, text }   /food-words-remove { id }
//   POST /food-goal { kcal, p?, c?, f?, estimate? }   /food-quiet { on }   /food-prefs { diet, avoid, allergies, minutes, servings, meals, sites }
//   POST /food-words { day, meal, text?, photo?, url?, code?, replace? }   words, a photo, a link or a barcode; one at least
//   POST /food-photo { upload, part, parts, size, data }   a photo in parts (base64 JPEG, shrunk on the page); returns its name
//   POST /food-lookup { code }   a barcode on Open Food Facts, when the page cannot reach it: only the number goes out
//   POST /plan-log { id, day?, meal? }   /plan-like { id, on }   /plan-ask   /shop-tick { id, have }   /shop-add { item }   /shop-remove { id }
// Nothing here sends anything but /food-lookup's barcode number. A calendar event is made only from the chat, after an OK there.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import * as L from "./lib.mjs";
import * as Food from "./food.mjs";
const { FOOD_ROUTES } = Food;

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const APP = process.env.CABINET_APP_PATH || "";
const LIMIT = 64 * 1024, PART_LIMIT = 4 * 1024 * 1024, MAX_FILE = 2 * 1024 * 1024 * 1024;
const ROUTES = ["start", "settings", "workout-add", "workout-remove", "habit-add", "habit-remove", "habit-tick", "checkup-add", "checkup-edit", "checkup-done", "checkup-remove", "checkup-asked", "question-add", "question-done", "question-remove"].concat(FOOD_ROUTES, L.TRAIN);

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
function who(req) {
  try { const u = JSON.parse(decodeURIComponent(req.headers["x-cabinet-user"] || "")); return { name: String((u && u.name) || "you"), role: (u && u.role) || "viewer" }; }
  catch { return { name: "you", role: "viewer" }; }
}
function body(req, limit) {
  return new Promise((resolve, reject) => {
    // Past the cap the rest is read and dropped, so the answer still reaches the page.
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= limit) chunks.push(c); });
    req.on("end", () => { if (size > limit) return reject(new Error("too large")); try { const b = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}; if (!b || typeof b !== "object" || Array.isArray(b)) throw 0; resolve(b); } catch { reject(new Error("not JSON")); } });
    req.on("error", reject);
  });
}
const changed = (message) => { if (typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message }); };

// An export arrives in parts, in order, and is put together in the exports folder before it is read.
const uploads = new Map();
async function upload(b, person) {
  const id = String(b.upload || ""), part = b.part, parts = b.parts, size = b.size, name = String(b.name || "").slice(0, 120);
  if (!/^[a-z0-9]{8,32}$/.test(id)) return [400, { error: "The upload needs its id." }];
  if (!Number.isInteger(part) || !Number.isInteger(parts) || parts < 1 || part < 0 || part >= parts) return [400, { error: "The upload's parts are out of order. Add the file again." }];
  if (!Number.isInteger(size) || size <= 0) return [400, { error: "That file is empty." }];
  if (size > MAX_FILE) return [413, { error: "That file is over 2 GB. Export a shorter range from the Health app and add that." }];
  if (typeof b.data !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(b.data)) return [400, { error: "The upload was not readable. Add the file again." }];
  let u = uploads.get(id);
  if (part === 0) {
    // An export left half sent (the page was closed) is cleared an hour after its last part.
    for (const [k, v] of uploads) if (Date.now() - v.at > 60 * 60000) { uploads.delete(k); try { fs.unlinkSync(v.file); } catch { } }
    if (u) { try { fs.unlinkSync(u.file); } catch { } }
    fs.mkdirSync(L.EXPORTS, { recursive: true });
    u = { file: path.join(L.EXPORTS, `.incoming-${id}`), next: 0, got: 0, size, parts, name, at: Date.now() };
    fs.writeFileSync(u.file, ""); uploads.set(id, u);
  }
  if (!u || u.next !== part || u.parts !== parts || u.size !== size) return [409, { error: "The upload's parts are out of order. Add the file again." }];
  const buf = Buffer.from(b.data, "base64");
  if (u.got + buf.length > size) { uploads.delete(id); try { fs.unlinkSync(u.file); } catch { } return [400, { error: "The file was bigger than it said. Add it again." }]; }
  fs.appendFileSync(u.file, buf); u.got += buf.length; u.next++; u.at = Date.now();
  if (part < parts - 1) return [200, { ok: true, part }];
  uploads.delete(id);
  try {
    if (u.got !== size) return [400, { error: "Part of the file did not arrive. Add it again." }];
    const r = await L.addExport(u.file, u.name || "export", { tz: b.tz, by: person.name, move: true });
    if (r.note !== "already") changed(`${person.name} added an export`);
    return [200, { ok: true, latest: r.latest, note: r.note, kind: r.kind, added: r.added, from: r.first, to: r.last }];
  } catch (e) {
    if (e.refusal || e.status) return [e.status || 422, { error: e.message }];
    throw e;
  } finally { try { fs.unlinkSync(u.file); } catch { } }
}

async function handle(req, res) {
  if (!TOKEN || req.headers["x-cabinet-app-token"] !== TOKEN) return json(res, 403, { error: "Not from this cabinet." });
  const route = new URL(req.url || "/", "http://health").pathname.slice(1);
  if (req.method === "GET" && route === "ping") return json(res, 200, { ok: true });
  if (req.method !== "POST" || !(ROUTES.includes(route) || ["export", "food-photo", "food-lookup"].includes(route))) return json(res, 404, { error: "Not found." });
  const person = who(req);
  if (person.role !== "owner" && person.role !== "editor") return json(res, 403, { error: "Only the cabinet's owner and editors can change this." });
  let b;
  try { b = await body(req, route === "export" || route === "food-photo" ? PART_LIMIT : LIMIT); } catch (e) { return json(res, 400, { error: "The request was " + e.message + "." }); }
  L.zone(String(b.tz || ""));
  if (route === "export") { const [code, out] = await upload(b, person); return json(res, code, out); }
  if (route === "food-photo") { const [code, out] = Food.photoPart(b); return json(res, code, out); }
  if (route === "food-lookup") { const [code, out] = await Food.lookup(String(b.code || "")); return json(res, code, out); }
  try {
    if (route === "start" && L.hasList() && !L.isExample(L.current())) return json(res, 200, { ok: true, latest: L.build(L.current()).l });
    if (route !== "start" && route !== "plan-new") L.keepExample();
    const r = L.apply(route, b, person.name);
    if (r.message) changed(r.message);
    return json(res, 200, { ok: true, latest: r.latest, note: r.note, id: r.id });
  } catch (e) { if (e.status) return json(res, e.status, { error: e.message }); throw e; }
}

const server = http.createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) json(res, 500, { error: "That did not save. Try again in a moment." }); }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("message", () => { /* the host's replies; this server asks nothing */ });
const stop = () => server.close(() => process.exit(0));
process.on("SIGTERM", stop); process.on("SIGINT", stop);
