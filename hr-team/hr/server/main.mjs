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
//   POST /file?name=<file name>            a file the team adds, itself as the body: kept in incoming/ for the HR Partner to read
// `example: true` beside any of these says the page showed the example: refused once the team's own desk is there.
// Nothing here sends anything. A reply reaches a person only from the chat, after an OK there.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { apply, INCOMING, keepExample } from "./lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const APP = process.env.CABINET_APP_PATH || "";
const LIMIT = 64 * 1024, MAX_FILE = 25 * 1024 * 1024;
const TYPES = ["pdf", "docx", "doc", "xlsx", "xls", "csv", "tsv", "txt", "md", "rtf", "eml", "json", "ics"];
const ROUTES = ["/answer", "/question", "/tick", "/renew", "/request", "/policy", "/section", "/example", "/file"];

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
function who(req) {
  try { const u = JSON.parse(decodeURIComponent(req.headers["x-cabinet-user"] || "")); return { name: String((u && u.name) || "you"), role: (u && u.role) || "viewer" }; }
  catch { return { name: "you", role: "viewer" }; }
}
function body(req, raw) {
  const most = raw ? MAX_FILE : LIMIT;
  return new Promise((resolve, reject) => {
    // Past the cap the rest is read and dropped, so the answer still reaches the page.
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= most) chunks.push(c); });
    req.on("end", () => { if (size > most) return reject(new Error("too large")); if (raw) return resolve(Buffer.concat(chunks)); try { const b = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}; if (!b || typeof b !== "object" || Array.isArray(b)) throw 0; resolve(b); } catch { reject(new Error("not JSON")); } });
    req.on("error", reject);
  });
}

const no = (error) => { throw Object.assign(new Error(error), { status: 400 }); };
/** Keeps a file in incoming/ under its own name. Nothing is written over: a second file of that name gets a number, and
    the same file again is not kept twice. Returns { name } or { same }. */
function keepFile(asked, buf) {
  const name = String(asked || "").normalize("NFC").replace(/^.*[\\/]/, "").replace(/[\u0000-\u001f\u007f<>:"|?*]/g, " ").replace(/\s+/g, " ").replace(/^[. ]+/, "").trim();
  const ext = path.extname(name), base = [...path.basename(name, ext)].slice(0, 60).join("").trim();
  if (!base || !TYPES.includes(ext.slice(1).toLowerCase())) no("That kind of file cannot be read here. Use a PDF, a Word or Excel file, a CSV, text or a saved email.");
  if (!buf.length) no("That file is empty.");
  if (/^\s*(<!doctype html|<html)/i.test(buf.subarray(0, 512).toString("latin1"))) no("That is a web page, not the file itself. Download the file first, then add it.");
  fs.mkdirSync(INCOMING, { recursive: true });
  const same = fs.readdirSync(INCOMING).find((f) => { try { const p = path.join(INCOMING, f); return fs.statSync(p).size === buf.length && fs.readFileSync(p).equals(buf); } catch { return false; } });
  if (same) return { same };
  for (let n = 1; ; n++) {
    const file = `${base}${n > 1 ? "-" + n : ""}${ext}`;
    try { fs.writeFileSync(path.join(INCOMING, file), buf, { flag: "wx" }); return { name: file }; } catch (e) { if (e.code !== "EEXIST" || n > 500) throw e; }
  }
}

async function handle(req, res) {
  if (!TOKEN || req.headers["x-cabinet-app-token"] !== TOKEN) return json(res, 403, { error: "Not from this cabinet." });
  const url = new URL(req.url || "/", "http://hr"), route = url.pathname, raw = route === "/file";
  if (req.method === "GET" && route === "/ping") return json(res, 200, { ok: true });
  if (req.method !== "POST" || !ROUTES.includes(route)) return json(res, 404, { error: "Not found." });
  const person = who(req);
  if (person.role !== "owner" && person.role !== "editor") return json(res, 403, { error: "Only the cabinet's owner and editors can change this." });
  // Not a type a form can send, so no other site can post a file here.
  if (raw && req.headers["content-type"] !== "application/octet-stream") return json(res, 415, { error: "Add the file on the page." });
  let b;
  try { b = await body(req, raw); } catch (e) { if (raw) return json(res, 413, { error: "That file is larger than 25 MB." }); return json(res, 400, { error: "The request was " + e.message + "." }); }
  try {
    if (raw) {
      const f = keepFile(url.searchParams.get("name"), b);
      if (f.name && typeof process.send === "function") process.send({ type: "changed", paths: ["incoming/" + f.name], message: `${person.name} added ${f.name}` });
      return json(res, 200, { ok: true, ...f });
    }
    const r = route === "/example" ? keepExample(b.example) : apply(route.slice(1), b, person.name);
    if (r.message && typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message: r.message });
    return json(res, 200, { ok: true, latest: r.latest, note: r.note });
  } catch (e) { if (e.status) return json(res, e.status, { error: e.message, code: e.code }); throw e; }
}

const server = http.createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) json(res, 500, { error: "Something went wrong. Try again." }); }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("SIGTERM", () => server.close(() => process.exit(0)));
