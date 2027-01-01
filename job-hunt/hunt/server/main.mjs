// Job Hunt's own server: what she does by hand on the page.
//   GET  /ping
//   POST /stage   { job, stage, back? }                  a job moved by hand: saved, applied, interview, offer or closed
//   POST /line    { job, set: { "cv:<id>": text, "letter:<id>": text } }   her own words on lines of a tailored CV or letter
//   POST /prep    { id, text }                      her prep notes for an interview
//   POST /listing { id, url?, company?, title?, stage?, applied? }   a job link they pasted, or a job typed in by hand
//   POST /remove  { job }                           a saved job with no history, taken off the list
//   POST /memo    { job, text }                     their own notes on a job
//   POST /interview { id, job, at, kind, with, where, round } | { remove } | { back }   added by hand, taken off, or put back
//   POST /answered { id, back? }                    a reply they answered themselves, somewhere else
//   POST /offer   { job, answerBy, text }           what an employer offered, and the day to answer by
//   POST /ended   { job, how }                      how a closed job ended
//   POST /cv-doc  { job }                           the CV written for a job, as a Word file to download
//   POST /cv-file?name=<file name>                  their CV file itself as the body, kept in cv/ for the Job Coach to read
//   POST /own                                       their own page: every example item goes
//   POST /match-back { match, job? }                undo a skip or a save
//   POST /asked   { kind, id, back? }               application, reply or follow: in the chat for her OK, or taken back
//   POST /search-prefs { prefs }                    what jobs to look for: roles, places, remote, salary, level, skip, perWeek
//   POST /match-save { id, job }                    a match the Job Coach found, saved as a job; it reads the post next
//   POST /match-skip { id }                         a match skipped; it never comes back
//   POST /example { example }                       the page's example, stored before the first change to it (never over a file)
// Nothing here sends anything. An application, a reply or a follow-up goes out only from the chat, after her OK there.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { apply, keepExample, appDir, current, build, commit, isExample, own, locked, cvFile } from "./lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const APP = process.env.CABINET_APP_PATH || "";
const LIMIT = 64 * 1024;
const ROUTES = ["/stage", "/line", "/prep", "/listing", "/asked", "/search-prefs", "/match-save", "/match-skip", "/match-back", "/found-add", "/found-skip", "/found-back", "/example", "/own", "/remove", "/memo", "/interview", "/answered", "/offer", "/ended", "/cv-doc"];
const MAX_FILE = 15 * 1024 * 1024, TYPES = ["pdf", "docx", "doc", "odt", "rtf", "txt", "md"];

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

function bytes(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= MAX_FILE) chunks.push(c); });
    req.on("end", () => resolve(size > MAX_FILE ? null : Buffer.concat(chunks))); req.on("error", reject);
  });
}
/** Their CV file, kept in cv/ under a plain name. The Job Coach reads it on the next update; an older file stays. */
function keepCv(name, data) {
  const ext = (String(name).match(/\.([a-z0-9]+)$/i) || [])[1], e = String(ext || "").toLowerCase();
  if (!TYPES.includes(e)) return { status: 400, error: "Add your CV as a PDF, a Word file or a text file." };
  if (!data) return { status: 413, error: "That file is larger than 15 MB." };
  if (!data.length) return { status: 400, error: "That file is empty." };
  const base = String(name).slice(0, -e.length - 1).normalize("NFKC").replace(/[^\p{L}\p{N} _-]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "My CV";
  const dir = path.join(path.dirname(appDir), "cv"); fs.mkdirSync(dir, { recursive: true });
  let file = `${base}.${e}`, n = 2; while (fs.existsSync(path.join(dir, file))) file = `${base} ${n++}.${e}`;
  fs.writeFileSync(path.join(dir, file), data, { flag: "wx" });
  return locked(() => {
    let cur = current(); if (isExample(cur)) cur = own(cur);
    cur.cv.waiting = "cv/" + file;
    const b = build(cur); if (b.problems.length) return { status: 409, error: "The file is in, but the page could not be updated: " + b.problems[0] };
    return { latest: commit(b.l) };
  });
}

async function handle(req, res) {
  if (!TOKEN || req.headers["x-cabinet-app-token"] !== TOKEN) return json(res, 403, { error: "Not from this cabinet." });
  const route = new URL(req.url || "/", "http://hunt").pathname;
  if (req.method === "GET" && route === "/ping") return json(res, 200, { ok: true });
  if (req.method !== "POST" || !(ROUTES.includes(route) || route === "/cv-file")) return json(res, 404, { error: "Not found." });
  const person = who(req);
  if (person.role !== "owner" && person.role !== "editor") return json(res, 403, { error: "Only the cabinet's owner and editors can change this." });
  if (route === "/cv-file") {
    const r = keepCv(new URL(req.url, "http://hunt").searchParams.get("name") || "", await bytes(req));
    if (r.error) return json(res, r.status, { error: r.error });
    if (typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message: `${person.name} added a CV` });
    return json(res, 200, { ok: true, latest: r.latest });
  }
  let b;
  try { b = await body(req); } catch (e) { return json(res, 400, { error: "The request was " + e.message + "." }); }
  if (route === "/cv-doc") { const c = cvFile(current(), b.job); return c.error ? json(res, 409, { error: c.error }) : json(res, 200, { ok: true, file: c.file, data: c.data.toString("base64") }); }
  try {
    const r = route === "/example" ? keepExample(b.example) : apply(route.slice(1), b, person.name);
    if (r.message && typeof process.send === "function") process.send({ type: "changed", paths: [`${APP}/data/latest.json`], message: r.message });
    return json(res, 200, { ok: true, latest: r.latest, note: r.note });
  } catch (e) { if (e.status) return json(res, e.status, { error: e.message, now: e.now, id: e.id }); throw e; }
}

const server = http.createServer((req, res) => { handle(req, res).catch(() => { if (!res.headersSent) json(res, 500, { error: "Something went wrong. Try again." }); }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("SIGTERM", () => server.close(() => process.exit(0)));
