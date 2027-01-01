// Money Drawer's own server. Cabinet starts it from a read-only copy of billing/server/ once the cabinet's owner has
// allowed it, and the page reaches it at /api/app-server/run/<cabinet>/billing/~/<route>. It saves what the person does
// by hand on the page. Each change is in actions.mjs, which the page runs too, so both always agree.
// It never sends anything and never pays anything.
//
//   POST /<action>        one change from actions.mjs, with its fields as JSON; answers with the list as it now stands
//   POST /start           an empty list of your own, when there is none yet
//   POST /photo           a photo of a job note (the picture itself): kept in incoming/photos/ for the assistant to read
//   POST /file?name=..    a file the person added (the file itself): kept in incoming/ for the assistants to read
//   POST /read-file       { path, currency or dates }  the answer an export waited for; it is read at once
//   POST /file-skip       { path }  the person said this file need not be counted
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
import { dropped, setAside } from "./files-lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const WS = process.env.CABINET_WORKSPACE || "";
const LIMIT = 64 * 1024, PHOTO_LIMIT = 12 * 1024 * 1024, FILE_LIMIT = 25 * 1024 * 1024;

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

const TEXTS = ["csv", "tsv", "txt", "eml", "ics", "md"];
/** Keeps a file the person added, under its own name. One that is there already is never written over. */
function saveFile(res, given, buf, now) {
  const clean = path.basename(String(given || "").replace(/\\/g, "/")).normalize("NFC").replace(/[\u0000-\u001f\u007f<>:"|?*]/g, " ").replace(/\s+/g, " ").replace(/^[.~\s]+/, "").trim();
  const dot = clean.lastIndexOf("."), typed = dot > 0 ? clean.slice(dot + 1).toLowerCase() : "", stem = (dot > 0 ? clean.slice(0, dot) : clean).slice(0, 100).trim() || "file";
  if (!buf.length) return refuse(res, 400, "That file is empty.");
  const head = buf.subarray(0, 1024).toString("latin1"), kind = head.includes("%PDF-") ? "pdf" : (KINDS.find(([re]) => re.test(head)) || [])[1];
  if (/^(xlsx?|numbers|ods)$/.test(typed)) return refuse(res, 415, "Save the spreadsheet as a CSV, then add that.");
  // Excel writes a CSV as UTF-16, which nothing here reads.
  if (!kind && /^(\xff\xfe|\xfe\xff)/.test(head)) buf = Buffer.from(new TextDecoder(head.startsWith("\xff\xfe") ? "utf-16le" : "utf-16be").decode(buf), "utf8");
  if (!kind && (!TEXTS.includes(typed) || buf.subarray(0, 8192).includes(0))) return refuse(res, 415, "Use a PDF, a JPG or PNG, a CSV or an email file.");
  const ext = !kind || kind === typed || (kind === "jpg" && typed === "jpeg") ? typed : kind;
  const taken = new Map(dropped(M.root).map((f) => [f.toLowerCase(), f])); taken.set("incoming/index.md", "");
  const dir = path.join(M.root, "incoming"); fs.mkdirSync(dir, { recursive: true });
  for (let n = 1; ; n++) {
    const rel = `incoming/${stem}${n > 1 ? ` (${n})` : ""}.${ext}`, old = taken.get(rel.toLowerCase());
    if (old && fs.readFileSync(path.join(M.root, old)).equals(buf)) return json(res, 200, { ok: true, file: old, same: true });
    if (old != null) continue;
    try { fs.writeFileSync(path.join(M.root, rel), buf, { flag: "wx" }); } catch (e) { if (e.code === "EEXIST") continue; throw e; }
    if (M.hasList()) M.refresh(now); else M.commit(M.build({ business: {}, invoices: [] }, now).l);
    changed([rel, M.relFile()], "File added in Money Drawer");
    return json(res, 200, { ok: true, file: rel });
  }
}

async function handle(req, res) {
  if (!TOKEN || req.headers["x-cabinet-app-token"] !== TOKEN) return refuse(res, 403, "Not from this cabinet.");
  const url = new URL(req.url || "/", "http://billing"), name = url.pathname.slice(1);
  if (req.method === "GET" && name === "ping") return json(res, 200, { ok: true });
  if (req.method === "GET" && name === "ledger") return M.hasList() ? json(res, 200, M.current()) : refuse(res, 404, "There is no saved list yet.");
  if (req.method !== "POST" || !(ACTIONS.includes(name) || ["start", "photo", "file", "read-file", "file-skip", "export", "year-end", "accountant"].includes(name))) return refuse(res, 404, "Not found");
  const person = who(req);
  if (person.role !== "owner" && person.role !== "editor") return refuse(res, 403, "Only the cabinet's owner and editors can change Money Drawer.");
  let raw; try { raw = await body(req, name === "photo" ? PHOTO_LIMIT : name === "file" ? FILE_LIMIT : LIMIT); } catch { return refuse(res, 413, name === "photo" ? "That photo is larger than 12 MB." : name === "file" ? "It is larger than 25 MB." : "That is too much text for one change."); }
  if (name === "photo") return savePhoto(res, raw);
  if (name === "file") { const free = M.lock(); try { return saveFile(res, url.searchParams.get("name"), raw, dayFor(url.searchParams.get("day"))); } finally { free(); } }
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
  if (name === "read-file" || name === "file-skip") {
    const f = (M.build(M.current(), now).l.files || []).find((x) => x.path === b.path), l = M.current();
    if (!f) return refuse(res, 404, "That file is not waiting any more. Reload and try again.");
    if (name === "file-skip") { setAside(M.root, [{ path: f.path, why: "left out by the owner" }], now); M.commit(M.build(l, now).l); changed([M.relFile()], "A file left out in Money Drawer"); return json(res, 200, latest(now)); }
    if (b.currency != null && !/^[A-Z]{3}$/.test(String(b.currency))) return refuse(res, 400, "The currency is three letters, like USD.");
    if (b.dates != null && !["dmy", "mdy"].includes(b.dates)) return refuse(res, 400, "Say which comes first, the day or the month.");
    if (b.currency) { l.business = l.business || {}; l.business.currency = b.currency; }
    const r = M.readExport(l, f.path, now, b.dates);
    if (b.currency) M.readWaiting(l, now);
    const out = M.save(l, now); if (out.problems) return refuse(res, 409, "The list could not be written: " + out.problems.join("; "));
    changed([M.relFile()], "Export read in Money Drawer");
    return json(res, 200, latest(now, { read: r.problems.length ? 0 : r.invoices.length, wait: r.wait || "" , why: r.problems[0] || "" }));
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
  // A currency that was set is what an export may have waited for.
  if (name === "business" && M.readWaiting(r.l, now).length) { const out = M.save(r.l, now); if (out.problems) return refuse(res, 409, "The list could not be written: " + out.problems.join("; ")); }
  else M.commit(r.l);
  changed([M.relFile()], r.message);
  return json(res, 200, latest(now, { note: r.note, draft: r.draft }));
}

const server = http.createServer((req, res) => { handle(req, res).catch((e) => { try { refuse(res, 500, "Money Drawer could not do that: " + (e && e.message ? e.message : String(e))); } catch { /* the answer has gone already */ } }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("message", () => { /* the host's replies; this server asks nothing */ });
const stop = () => server.close(() => process.exit(0));
process.on("SIGTERM", stop); process.on("SIGINT", stop);
