// The Competitor Watch page's own server. Cabinet starts it once the owner allows it; the page reaches it at
// /api/app-server/run/<cabinet>/watch/~/<route>. Every change goes through the helper the agent uses. It never reads
// the web and never sends anything: a check and an email are asked of Competitor Scout in the chat.
//
//   GET  /ping
//   POST /intake   { name?, site?, sell?, buyers?, known? }  the owner's answers about their company
//   POST /suggestion { id, action }              keep (watch it from the next morning), skip, or back (from skipped)
//   POST /status   { change, status }            answered, matched, held, left, wrong, or new again
//   POST /draft    { change, kind, text }        the owner's own words in an answer (card, post, mail)
//   POST /threat   { competitor, level }         active, watch or low
//   POST /note     { competitor, text }          a note about a competitor, "" to clear
//   POST /heard    { competitor, item|fact|number|rating, value }  a price, fact, number or rating typed in, "" to clear
//   POST /prefs    { email?, parts?, more? }     what goes in the briefing, if it is offered by email, and asking for more suggestions
//   POST /track    { name, site, prices?, careers?, reviews? }  a competitor added by hand
//   POST /pause    { competitor, paused }        stop checking for now, or start again
//   POST /untrack  { competitor, back? }         remove (what was seen stays), or put back
//   POST /mine     { item, price } or { fact|number, value }  your own price, fact or company number, "" to clear
//   POST /item     { item, fact?, remove? }      a price (or, with fact, something you get) to compare, or take it off
//   POST /file?name=...  the file itself         your own price list or deck, for Competitor Scout to read
//   POST /filegone { id, back? }                 take a file off, with the numbers it gave, or put it back
//   POST /news     { id, hidden }                hide a news item, or show it again
//   POST /mention  { id, hidden }                hide something the team heard, or show it again
//   POST /turn     {}                            may this tab start the reading? One of the open tabs is told yes
//   POST /own      {}                            the owner's own watch from here: drops every example item
// Any change can carry example: true (the page shows its example): with no watch saved yet, it is made on the example.
import http from "node:http";
import { build, commit, current, setIntake, decide, setStatus, track, setPaused, untrack, setMine, setMyFact, addFile, removeFile, MAX_FILE, addItem, removeItem, setNewsHidden, setMentionHidden, setMyNumber, setHeard, setThreat, setNote, setDraft, setPrefs, isExample, dropExample, locked, plainly, Refused } from "./lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const APP = process.env.CABINET_APP_PATH || "";
const LIMIT = 16 * 1024;

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
// The host names the person on every request. With no name at all (an older Cabinet on a computer) it is the owner.
function who(req) {
  const h = req.headers["x-cabinet-user"];
  if (!h) return { name: "You", role: "owner" };
  try { const u = JSON.parse(decodeURIComponent(h)); return { name: (u && u.name) || "You", role: (u && u.role) || "viewer" }; }
  catch { return { name: "You", role: "viewer" }; }
}
async function bytes(req) {
  let size = 0; const chunks = []; for await (const c of req) { size += c.length; if (size <= MAX_FILE) chunks.push(c); }
  if (size > MAX_FILE) throw new Refused(413, "That file is over 15 MB."); return Buffer.concat(chunks);
}
function body(req) {
  return new Promise((resolve, reject) => {
    // Past the cap the rest is read and dropped, so the answer still reaches the page.
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= LIMIT) chunks.push(c); });
    req.on("end", () => {
      if (size > LIMIT) return reject(new Refused(400, "That is too much text."));
      try { const b = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}; if (!b || typeof b !== "object" || Array.isArray(b)) throw 0; resolve(b); } catch { reject(new Refused(400, "The request was not JSON.")); }
    });
    req.on("error", reject);
  });
}
const ROUTES = {
  "/intake": (l, b, me) => { setIntake(l, b, me); return "Your answers saved"; },
  "/suggestion": (l, b, me) => { const s = decide(l, b.id, b.action, me); return s.status === "kept" ? "Suggestion kept and watched" : s.status === "skipped" ? "Suggestion skipped" : "Suggestion put back"; },
  "/news": (l, b, me) => { setNewsHidden(l, b.id, b.hidden !== false, me); return b.hidden !== false ? "News item hidden" : "News item shown again"; },
  "/mention": (l, b, me) => { setMentionHidden(l, b.id, b.hidden !== false, me); return b.hidden !== false ? "Quote hidden" : "Quote shown again"; },
  "/status": (l, b, me) => { const x = setStatus(l, b.change, b.status, me); return { answered: "Change answered", matched: "Matching their price", held: "Price held", left: "Change left alone", wrong: "Change taken out as wrong" }[x.status] || "Change marked new again"; },
  "/draft": (l, b, me) => { setDraft(l, b.change, b.kind, b.text, me); return "Answer edited"; },
  "/threat": (l, b, me) => { setThreat(l, b.competitor, b.level, me); return "Threat level set"; },
  "/note": (l, b, me) => { setNote(l, b.competitor, b.text, me); return "Note saved"; },
  "/heard": (l, b, me) => { setHeard(l, b, me); return "Number added"; },
  "/prefs": (l, b) => { setPrefs(l, b); return "Briefing settings saved"; },
  "/track": (l, b, me) => { track(l, b, me); return "Competitor added"; },
  "/pause": (l, b, me) => { setPaused(l, b.competitor, b.paused !== false, me); return b.paused !== false ? "Checks paused" : "Checks started again"; },
  "/untrack": (l, b, me) => { untrack(l, b.competitor, !!b.back, me); return b.back ? "Competitor put back" : "Competitor removed"; },
  "/mine": (l, b, me) => { if (b.fact) setMyFact(l, b.fact, b.value, me); else if (b.number) setMyNumber(l, b.number, b.value, me); else setMine(l, b.item, b.price, me); return "Your number saved"; },
  "/own": (l) => { if (isExample(l)) dropExample(l, ""); return "The example cleared"; },
  "/item": (l, b, me) => { const rows = b.fact ? l.facts : l.prices; if (b.remove) removeItem(l, b.item, me, rows); else addItem(l, b.item, me, rows); return b.remove ? "Row taken off" : "Row added"; },
  "/filegone": (l, b, me) => { removeFile(l, b.id, !!b.back, me); return b.back ? "File put back" : "File taken off"; },
};
let turn = 0;
async function handle(req, res) {
  if (!TOKEN || req.headers["x-cabinet-app-token"] !== TOKEN) return json(res, 403, { error: "Not from this cabinet." });
  const url = new URL(req.url || "/", "http://watch"), route = url.pathname;
  if (req.method === "GET" && route === "/ping") return json(res, 200, { ok: true });
  if (req.method !== "POST" || (!ROUTES[route] && route !== "/turn" && route !== "/file")) return json(res, 404, { error: "Not found" });
  const me = who(req);
  if (me.role !== "owner" && me.role !== "editor") return json(res, 403, { error: "Only the cabinet's owner and editors can change this." });
  // The page starts a reading by itself once a company is added. With the page open twice, only one may.
  if (route === "/turn") { const go = Date.now() - turn > 20000; if (go) turn = Date.now(); return json(res, 200, { go }); }
  try {
    // On the page's example with no watch saved yet (example: true), the change lands on the example, which is saved with it.
    // A file is read in full before the watch is opened, so nothing saved meanwhile is lost.
    const b = route === "/file" ? await bytes(req) : await body(req), { l, message, paths } = locked(() => {
      const { l } = build(current(b.example === true));
      const message = route === "/file" ? (addFile(l, url.searchParams.get("name"), b, me.name), "File added") : ROUTES[route](l, b, me.name);
      return { l, message, paths: commit(l) };
    });
    if (typeof process.send === "function") process.send({ type: "changed", paths: paths.map((p) => `${APP.split("/").slice(0, -1).join("/")}/${p}`), message });
    return json(res, 200, { ok: true, latest: l });
  } catch (e) {
    if (e instanceof Refused) return json(res, e.code, { error: e.message });
    throw e;
  }
}
const server = http.createServer((req, res) => { handle(req, res).catch((e) => json(res, 500, { error: plainly(e) })); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("message", () => { });
const stop = () => server.close(() => process.exit(0));
process.on("SIGTERM", stop); process.on("SIGINT", stop);
