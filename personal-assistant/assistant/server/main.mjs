// The Personal Assistant page's own server. Cabinet starts it once the cabinet's owner has allowed it, and the
// page reaches it at /api/app-server/run/<cabinet>/assistant/~/<route>. It writes what the person does by hand,
// through the same helper the agents use (lib.mjs). It never sends anything: a cancellation goes
// out only from the chat, as a card the person approves.
//
//   POST /start                          leave the sample: an empty list of your own
//   any route with { own: true }         the page shows the person's own view: a list that is still the made-up
//                                        example is left first, so the example never mixes with what they add
//   POST /refresh                        count the days again (a new day changes what is due)
//   POST /date-add  { what, when, who? }   /date-done { id, undo? }   /date-edit { id, when?, what? }   /date-remove { id }
//   POST /statements                     read every CSV in statements/
//   POST /sub-mark  { id, kind: "keep" | "ignore" | "" }   /sub-asked { id, cancel? }
//   POST /site-add  { site }   /site-remove { id }
//   POST /task-add { what, day? }   /task-done { id, undo? }   /task-move { id, day }   /task-remove { id }
//   POST /task-accept { id }   /task-dismiss { id }     a task the Assistant suggested joins the list, or stays out
//   POST /habit-add { name }   /habit-rename { id, name }   /habit-remove { id }   /habit-tick { id, on }
//   POST /project-add { name, when?, starter }   /project-archive { id, undo? }
//   POST /step-add { project, what, day? }   /step-done { project, id, undo? }   /step-date { project, id, day }   /step-remove { project, id }
//   GET  /ping
import http from "node:http";
import * as L from "./lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const WS = process.env.CABINET_WORKSPACE || "";
const LIMIT = 64 * 1024;

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
const refuse = (res, code, error, more) => json(res, code, Object.assign({ error }, more));
function who(req) {
  try { const u = JSON.parse(decodeURIComponent(req.headers["x-cabinet-user"] || "")); return { name: (u && u.name) || "you", role: (u && u.role) || "owner" }; }
  catch { return { name: "you", role: "owner" }; }
}
function body(req) {
  return new Promise((resolve, reject) => {
    // Past the cap the rest is read and dropped, so the answer still reaches the page.
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= LIMIT) chunks.push(c); });
    req.on("end", () => { if (size > LIMIT) return reject(new Error("too large")); try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}); } catch { reject(new Error("not JSON")); } });
    req.on("error", reject);
  });
}
function changed(message) {
  if (typeof process.send === "function") process.send({ type: "changed", paths: [(WS ? WS + "/" : "") + L.relFile()], message });
}
const id = (b) => String(b.id || "");

// Each route changes the list (or refuses) and says what it did.
const ROUTES = {
  "/start": (l) => ({ message: "Started your own list" }),
  "/refresh": () => ({ message: "Counted the days again" }),
  "/date-add": (l, b, p, now) => Object.assign(L.addDate(l, b, "hand", now), { message: "Added a date" }),
  "/date-done": (l, b, p, now) => Object.assign(L.dateDone(l, id(b), !!b.undo, "hand", now), { message: b.undo ? "Marked a date not done" : "Marked a date done" }),
  "/date-edit": (l, b) => { const x = {}; if ("when" in b) x.when = b.when; if ("what" in b) x.what = b.what; if ("who" in b) x.who = b.who; return Object.assign(L.dateEdit(l, id(b), x, "hand"), { message: "Changed a date" }); },
  "/date-remove": (l, b) => Object.assign(L.dateRemove(l, id(b)), { message: "Removed a date" }),
  "/statements": (l, b, p, now) => Object.assign(L.readStatements(l, L.STATEMENTS, now), { message: "Read your statements" }),
  "/sub-mark": (l, b, p, now) => {
    const k = b.kind == null ? "" : String(b.kind);
    if (k && k !== "keep" && k !== "ignore") return { error: "Keep it, or not a subscription." };
    const x = l.subs.list.find((s) => s.id === id(b));
    if (x && x.asked && k) return { error: "It is waiting for your OK in the chat. Take it back first." };
    return Object.assign(L.subMark(l, id(b), k, "hand", now), { message: k ? "Marked a subscription" : "Put a subscription back" });
  },
  "/sub-asked": (l, b, p, now) => {
    const x = l.subs.list.find((s) => s.id === id(b));
    if (x && !b.cancel && x.mark && x.mark.kind !== "keep") return { error: "That one is not on your list of subscriptions." };
    return Object.assign(L.setAsked(l.subs.list, id(b), p.name, !!b.cancel, now), { message: b.cancel ? "Took back a cancellation request" : "Sent a cancellation request to the chat to approve" });
  },
  "/site-add": (l, b) => Object.assign(L.siteAdd(l, b.site), { message: "Added a news site" }),
  "/site-remove": (l, b) => Object.assign(L.siteRemove(l, id(b)), { message: "Removed a news site" }),
  "/task-add": (l, b, p, now) => Object.assign(L.taskAdd(l, b, "hand", now), { message: "Added a task" }),
  "/task-done": (l, b, p, now) => Object.assign(L.taskDone(l, id(b), !!b.undo, now), { message: b.undo ? "Unticked a task" : "Ticked a task" }),
  "/task-move": (l, b) => Object.assign(L.taskMove(l, id(b), b.day, "hand"), { message: "Moved a task" }),
  "/task-remove": (l, b) => Object.assign(L.taskRemove(l, id(b)), { message: "Removed a task" }),
  "/task-accept": (l, b, p, now) => Object.assign(L.taskAccept(l, id(b), now), { message: "Accepted a suggested task" }),
  "/task-dismiss": (l, b, p, now) => Object.assign(L.taskDismiss(l, id(b), now), { message: "Said no to a suggested task" }),
  "/habit-add": (l, b, p, now) => Object.assign(L.habitAdd(l, b.name, now), { message: "Added a habit" }),
  "/habit-rename": (l, b) => Object.assign(L.habitRename(l, id(b), b.name), { message: "Renamed a habit" }),
  "/habit-remove": (l, b) => Object.assign(L.habitRemove(l, id(b)), { message: "Removed a habit" }),
  "/habit-tick": (l, b, p, now) => { if (typeof b.on !== "boolean") return { error: "on is true or false." }; return Object.assign(L.habitTick(l, id(b), b.on, now, now), { message: b.on ? "Ticked a habit" : "Unticked a habit" }); },
  "/project-add": (l, b, p, now) => Object.assign(L.projectAdd(l, b, "hand", now), { message: "Started a project" }),
  "/project-archive": (l, b, p, now) => Object.assign(L.projectArchive(l, id(b), !!b.undo, now), { message: b.undo ? "Reopened a project" : "Finished a project" }),
  "/step-add": (l, b) => Object.assign(L.stepAdd(l, String(b.project || ""), b, "hand"), { message: "Added a step" }),
  "/step-done": (l, b, p, now) => Object.assign(L.stepDone(l, String(b.project || ""), id(b), !!b.undo, now), { message: b.undo ? "Unticked a step" : "Ticked a step" }),
  "/step-date": (l, b) => Object.assign(L.stepDate(l, String(b.project || ""), id(b), b.day), { message: "Dated a step" }),
  "/step-remove": (l, b) => Object.assign(L.stepRemove(l, String(b.project || ""), id(b)), { message: "Removed a step" }),
};

async function handle(req, res) {
  if (TOKEN && req.headers["x-cabinet-app-token"] !== TOKEN) return refuse(res, 403, "Not from this cabinet.");
  const url = new URL(req.url || "/", "http://assistant");
  if (req.method === "GET" && url.pathname === "/ping") return json(res, 200, { ok: true });
  const route = ROUTES[url.pathname];
  if (req.method !== "POST" || !route || !Object.hasOwn(ROUTES, url.pathname)) return refuse(res, 404, "Not found");
  const person = who(req);
  if (person.role !== "owner" && person.role !== "editor") return refuse(res, 403, "Only the cabinet's owner and editors can change this list.");
  let b;
  try { b = await body(req); } catch (e) { return refuse(res, 400, "The request was " + e.message + "."); }
  if (!b || typeof b !== "object" || Array.isArray(b)) return refuse(res, 400, "The request was not an object.");
  const now = L.today();
  // A list that is there but cannot be read is never written over: the person's records may still be in it.
  let l;
  try { l = L.current(); } catch (e) { return refuse(res, 409, L.UNREADABLE, { code: "unreadable" }); }
  // The page shows the person's own view (it sends own) while the file still holds the made-up example: what they
  // do now starts their own list, so the example never mixes with it and never hides it.
  if (b.own === true && L.isExample(l)) l = L.own(l);
  else if (url.pathname === "/start" && L.hasList()) return json(res, 200, { ok: true, latest: L.build(l, now).l });
  const r = route(l, b, person, now);
  if (r.missing) return refuse(res, 404, "That is no longer on your list. Reload the page and try again.");
  if (r.error) return refuse(res, r.code === "no-statements" || r.code === "no-charges" ? 409 : 400, r.error, r.code ? { code: r.code } : null);
  const { l: next, problems } = L.build(l, now);
  if (problems.length) return refuse(res, 409, "That did not save. Your list could not be written: " + problems.join("; "));
  L.commit(next);
  changed(r.message);
  return json(res, 200, { ok: true, latest: next, note: r.note, id: r.item ? r.item.id : undefined });
}

const server = http.createServer((req, res) => { handle(req, res).catch((e) => { try { refuse(res, 500, "That did not save because of an error: " + (e && e.message ? e.message : String(e))); } catch { } }); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("message", () => { /* the host's replies; this server asks nothing */ });
const stop = () => server.close(() => process.exit(0));
process.on("SIGTERM", stop); process.on("SIGINT", stop);
