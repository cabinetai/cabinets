// The Brain page's own server. Cabinet starts it once the cabinet's owner has allowed it, and the page
// reaches it at /api/app-server/run/<cabinet>/<app>/~/<route>. It writes only what the team does by hand
// on the page, into the same index the agent writes (brain/.data/full.json), through the same helper.
// It sends nothing to anyone: sending is asked of the agent in the chat, which makes an approval card.
//
// Who is asking comes from Cabinet (the x-cabinet-user header), never from the page. The owner and editors
// write, and every add, change, settle, rule update and undo is kept in the index's edits with who and when.
// A viewer reads and asks, and can flag an answer, check a text and say they saw a correction. Nothing else. Only the owner sends
// to staff or colleagues, because only the owner approves cards in the chat, and only the owner sees what is marked for the owner.
// Everyone gets the index as they may see it (viewFor): nobody gets another person's checks, or their unanswered questions.
//
//   GET  /ping
//   GET  /source?path=                                    the text of one source file. Staff: only a document on their list
//   GET  /original?path=                                  the file itself, for one Brain keeps out of the cabinet's files
//   GET  /memos                                           the voice memos: title, date, audio file and its length
//   GET  /audio?path=                                     a memo's audio, with ranges so the player can seek
//   POST /ask         { q }                               logs a question typed into the ask bar, with who asked. What
//                                                         nothing answers waits in Needs you until it has an answer, each
//                                                         part of it on its own. ask: the id Brain answers it under.
//                                                         With missed: the saved answer it found is not what they asked
//   POST /note        { text, q?, gap?, answer?, note?, pick?, from? }  a team answer, live at once. With gap: settles it
//                                                         (pick 0 or 1 takes that side). With answer: corrects that
//                                                         answer. With note: changes that team answer. Neither: adds one.
//                                                         from: the document that says so. The line is found in it, or refused
//   POST /note-remove { id }                              takes a team answer back; its gap opens again
//   POST /still-right { id }                              "Still right": an answer or team answer, checked by this person
//   POST /check       { text, save? }                     Check it against our rules: the instant check of a pasted text.
//                                                         The owner and editors keep their own (the last five); nobody else sees it
//   POST /check-remove { id }                             removes a kept check
//   POST /undo        { id }                              puts back what an edit replaced, as a new edit
//   POST /staff       { ids: [], status }                 asked (approved, the agent was asked to send), copied (a WhatsApp
//                                                         answer a person sends there; kept as sent), skipped, waiting
//   POST /staff-edit  { id, draft }                       the owner's own wording for a drafted answer
//   POST /told        { id, do, draft? }                  people who got an answer that was corrected since. do: asked (approved,
//                                                         the agent was asked to send), copied (a person sends it on WhatsApp),
//                                                         skip, back, edit (the owner's own wording), or seen: anyone, for the
//                                                         question they asked on the page themselves
//   POST /change      { id, do: update|keep|undo }        a rule that changed: move the answers onto the new rule,
//                                                         keep the old rule (as the owner's note), or undo either
//   POST /colleague   { gap, who, cancel? }               Brain was asked to message the person picked; cancel stops waiting
//   GET  /files                                           the cabinet's text files, to link one to a site: owner and editors
//   GET  /full                                            the index as this person may see it
//   POST /flag        { id, text }                        "This is wrong" on an answer or team answer, with one line. Anyone,
//                                                         viewers too. It waits in Needs your call
//   POST /flag-settle { id, do: still|remove }            a flag settled: Still true (checked by this person) or Remove the
//                                                         answer. Change it is /note with flag
//   POST /private     { id, on } | { path, who }          who sees an answer, or a file or folder: everyone, managers or owner
//   POST /share       { rows: [{ id, who }] }             new documents: who sees each one, from now on
//   POST /doc-right   { path }                            "Still right" on a document: read again by this person today
//   POST /file?name=  the file's own bytes                adds a document to files/, held until a manager says who sees it. A PDF or a Word file also gets a readable
//                                                         copy under read/files/ when its words can be read out here
//   POST /site        { id?, name, kind, aliases }        adds a customer or site, or changes its name, kind and other names
//   POST /site-link   { id, path, on }                    links a file to a site's view, or unlinks one that only mentions it
//
// Managers are the people Cabinet gives edit access (owner and editors). Staff (viewers) get the staff copy of the
// index from every route, never a managers-only answer: asking about one returns only who to ask.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { startDue, seedExample, lookup, itemsOf, viewFor, canon, at, vault, idFor, lineFor, isExample, empty, ruleCheck, audioFile, memos, build, changeAct, commit, current, lastEdit, line, logEdit, now, sourceText, undoable, undoEdit, pdfText, managersOnly, trueName, decode, demoFile, forManagers, ownerName, privatePath, norm, lock, unlock, fullFile, openFlag, flagTarget, root, appName, fileList, keep, corrections, toldNow, byChat } from "./lib.mjs";

const TOKEN = process.env.CABINET_APP_TOKEN || "";
const APP = process.env.CABINET_APP_PATH || "";
const WS = process.env.CABINET_WORKSPACE || "";
const LIMIT = 64 * 1024;

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); };
const refuse = (res, code, error) => json(res, code, { error });
// Cabinet always says who is asking and their role. When it does not, they get what staff get, never the owner's view.
// Only a server started by hand, with no token, has no one to name: then it is the owner of this computer.
function who(req) {
  let u = null; try { u = JSON.parse(decodeURIComponent(req.headers["x-cabinet-user"] || "")); } catch { }
  if (!u || typeof u !== "object") return { name: TOKEN ? "A teammate" : "The owner", role: TOKEN ? "viewer" : "owner", named: false };
  const role = ["owner", "editor", "viewer"].includes(u.role) ? u.role : "viewer";
  const name = line(u.name, 60) || line(u.email, 60);
  return { name: name || (role === "owner" ? "The owner" : "A teammate"), role, named: !!name };
}
// A file that goes away while it is being sent ends that one answer, not the server.
const pour = (res, file, range) => { const s = fs.createReadStream(file, range); s.on("error", () => res.destroy()); res.on("close", () => s.destroy()); s.pipe(res); };
const isStaff = (person) => person.role !== "owner" && person.role !== "editor";
const OWNER_ONLY = { "/staff": (b) => b.status === "asked", "/told": (b) => b.do === "asked", "/colleague": () => true };
function body(req) {
  return new Promise((resolve, reject) => {
    // Past the cap the rest is read and dropped, so the answer still reaches the page.
    let size = 0; const chunks = [];
    req.on("data", (c) => { size += c.length; if (size <= LIMIT) chunks.push(c); });
    req.on("end", () => { if (size > LIMIT) return reject(new Error("too large")); try { const v = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {}; if (!v || typeof v !== "object") throw 0; resolve(v); } catch { reject(new Error("not JSON")); } });
    req.on("error", reject);
  });
}
const low0 = (t) => String(t || "").toLowerCase();
const words = (s) => (String(s).trim().match(/\S+/g) || []).length;
// Writes the changed index. The helper re-checks every quote on the way, and the notes page follows.
// With an edit (was: the index before the press), the edit is kept with what it replaced; then(edit, l) marks more.
function save(res, l, message, extra, edit, was, then) {
  const out = build({}, l);
  if (edit) {
    const e = logEdit(was, out.l, edit); if (e && then) { then(e, out.l); undoable(out.l); }
    // Who was told the old answer. An undo goes back to words people already had, so only those told in between are added.
    const of = edit.kind === "undo" && edit.ofKind !== "undo" && was.edits.find((y) => y.id === edit.of);
    if (e && edit.kind !== "keep" && edit.ofKind !== "keep") corrections(was, out.l, { by: edit.by, since: of && of.at });
  }
  const paths = commit(out.l).map((p) => `${WS}/${p}`);
  if (typeof process.send === "function") process.send({ type: "changed", paths, message });
  return json(res, 200, Object.assign({ ok: true, latest: viewFor(out.l, res.person) }, typeof extra === "function" ? extra(out.l) : extra));
}

// Undo: what the edit replaced goes back, as a new edit, and both keep a line in Recent changes.
function undo(res, l, was, by, e, extra) {
  const why = undoEdit(l, e); if (why) return refuse(res, 409, why);
  return save(res, l, "Undone on the Brain", extra, { by, kind: "undo", q: e.q, text: e.kind === "undo" ? "" : e.text, of: e.id, ofBy: e.by, ofKind: e.kind }, was, (u, out) => {
    const x = out.edits.find((y) => y.id === e.id); if (x) { x.undone = { by, at: u.at, edit: u.id }; delete x.canUndo; }
    // Undoing an undo brings the first edit back.
    if (e.kind === "undo" && e.of) { const first = out.edits.find((y) => y.id === e.of); if (first) delete first.undone; }
  });
}

// A document added on the page. Its name is kept, a second one with that name gets a number, and nothing is overwritten.
const FILE_LIMIT = 20 * 1024 * 1024, KINDS = /\.(md|txt|csv|eml|pdf|docx)$/i;
async function addFile(req, res, url) {
  const name = path.basename(String(url.searchParams.get("name") || "").replace(/\\/g, "/")).replace(/[\u0000-\u001f<>:"|?*]/g, "").replace(/^\.+/, "").trim().slice(-120);
  const chunks = []; let size = 0; for await (const c of req) { size += c.length; if (size <= FILE_LIMIT) chunks.push(c); }
  if (!name || !KINDS.test(name)) return refuse(res, 400, "Add a PDF, Word, text, Markdown, CSV or email file.");
  if (!size) return refuse(res, 400, "That file is empty.");
  if (size > FILE_LIMIT) return refuse(res, 413, "That file is over 20 MB.");
  // More text than Brain can read would be on no list, so nobody could say who sees it.
  if (size > 2 * 1024 * 1024 && !/\.(pdf|docx)$/i.test(name)) return refuse(res, 413, "That file holds over 2 MB of text. Split it into smaller files.");
  const bytes = Buffer.concat(chunks), text = /\.(pdf|docx)$/i.test(name) ? "" : decode(bytes);
  if (text == null || (!/\.(pdf|docx)$/i.test(name) && !text.trim())) return refuse(res, 400, "Brain cannot read words in that file. Save it as plain text or PDF, then add it again.");
  if (demoFile(name, text)) return refuse(res, 400, "Files marked [DEMO] belong to the example company. Take that word out and add it again.");
  const pdf = /\.pdf$/i.test(name) ? await pdfText(bytes) : null; // read before the lock: nobody waits for it
  lock(); // the caller lets go
  // It goes where staff cannot open it, until a manager says who sees it. Its path is files/<name> either way.
  const dir = path.join(vault, "files"); fs.mkdirSync(dir, { recursive: true });
  const dot = name.lastIndexOf("."); let as = name, n = 2; while (fs.existsSync(at("files/" + as))) as = `${name.slice(0, dot)} ${n++}${name.slice(dot)}`;
  fs.writeFileSync(path.join(dir, as), text ? text.replace(/^\uFEFF/, "") : bytes);
  let shown = "files/" + as;
  if (/\.(pdf|docx)$/i.test(as)) { const code = process.exitCode, log = []; try { keep(["files", path.join(dir, as)], (x) => log.push(x), () => { }, new Map([[path.join(dir, as), pdf]])); } catch { } process.exitCode = code; shown = fs.existsSync(at("read/files/" + as + ".md")) ? `read/files/${as}.md` : null; }
  // The first file of a company's own begins its own index: the made-up example never comes back over it.
  const l = current(); if (isExample(l)) { const o = empty(); if (res.person.role === "owner" && res.person.named) o.settings.owner = res.person.name; return save(res, o, "Document added on the Brain", { file: "files/" + as, path: shown }); }
  return save(res, l, "Document added on the Brain", { file: "files/" + as, path: shown });
}

const fileName = (rel) => rel.split("/").pop().replace(/\.[a-z0-9]+$/i, "").replace(/^\[DEMO\]\s*/, "");
// Says who sees a file or folder: everyone, managers, or the owner only. Returns why not, or null.
function sees(l, rel, who, person) {
  if (!["everyone", "managers", "owner"].includes(who)) return [400, "Say who sees it: everyone, managers or only the owner."];
  if (who === "owner" && person.role !== "owner") return [403, "Only the owner can keep a document to themselves."];
  const key = canon(rel), has = l.private.find((x) => canon(x.path) === key), above = l.private.find((x) => x !== has && key.startsWith(x.path + "/"));
  if (above && who === "everyone") return [409, "Its folder is private. Change the folder instead."];
  const held = l.held.some((x) => canon(x.path) === key); if (!held && !has && who === "everyone") return [409, "Everyone can see that one already."];
  if (has && (has.level === "owner" ? "owner" : "managers") === who) return [409, "That is who sees it already."];
  // A personal document inside the folder stays the owner's: only the owner says otherwise.
  l.held = l.held.filter((x) => canon(x.path) !== key && !(key0(x.path, key, who) && (person.role === "owner" || !x.why))); l.private = l.private.filter((x) => x !== has);
  if (who !== "everyone") { const row = { id: idFor("p-", key), path: key, by: person.name, at: now() }; if (who === "owner") row.level = "owner"; l.private.push(row); }
  return null;
}
// A folder made private settles the new documents inside it too.
const key0 = (p, folder, who) => who !== "everyone" && canon(p).startsWith(folder + "/");

async function handle(req, res) {
  if (TOKEN && req.headers["x-cabinet-app-token"] !== TOKEN) return refuse(res, 403, "Not from this cabinet.");
  const url = new URL(req.url || "/", "http://brain");
  if (req.method === "GET" && url.pathname === "/ping") return json(res, 200, { ok: true });
  const person = who(req), me = line(url.searchParams.get("me"), 60); if (!person.named && me) person.name = me;
  // An approved rule that starts today takes effect with the first visit of the day.
  if (current().changes.some((c) => c.due)) { lock(); try { const l1 = startDue(current()); if (l1) commit(l1); } finally { unlock(); } }
  // May this person open that file? Staff: only one on the list they see, so a new file is not open before it is listed.
  const open = (rel, l0) => !privatePath(l0, rel, person.role) && (!isStaff(person) || isExample(l0) || (l0.docs || []).some((d) => canon(d.path) === canon(rel)));
  // A source's text, for the page to show the quoted words in place. Mail saved as .eml is text the page cannot read itself.
  if (req.method === "GET" && url.pathname === "/source") {
    const rel = trueName(url.searchParams.get("path")), l0 = current();
    if (!open(rel, l0)) return refuse(res, 403, forManagers(l0));
    const text = sourceText(rel); return text == null ? refuse(res, 404, "That file is not in the cabinet any more.") : json(res, 200, { ok: true, text });
  }
  if (req.method === "GET" && url.pathname === "/original") {
    const rel = trueName(canon(trueName(url.searchParams.get("path")))), l0 = current(), f = at(rel);
    if (!/^(files|read)\//.test(rel) || rel.split("/").some((x) => x.startsWith(".")) || !open(rel, l0)) return refuse(res, 403, forManagers(l0));
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) return refuse(res, 404, "That file is not in the cabinet any more.");
    res.writeHead(200, { "content-type": "application/octet-stream", "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(rel))}`, "content-length": fs.statSync(f).size, "cache-control": "no-store", "x-content-type-options": "nosniff" });
    return pour(res, f);
  }
  if (req.method === "GET" && url.pathname === "/files") { if (isStaff(person)) return refuse(res, 403, "You can read and ask. Ask the owner for edit access to add answers."); const l0 = current(); return json(res, 200, { ok: true, files: fileList().filter((f) => !privatePath(l0, f.path || f, person.role)) }); }
  if (req.method === "GET" && url.pathname === "/full") return json(res, 200, { ok: true, latest: viewFor(current(), person) });
  if (req.method === "GET" && url.pathname === "/memos") { const l0 = current(); return json(res, 200, { ok: true, memos: memos().filter((m) => open(m.path, l0)) }); }
  if (req.method === "GET" && url.pathname === "/audio") {
    const ap = trueName(url.searchParams.get("path")), l0 = current(), a = !privatePath(l0, ap, person.role) && open(path.posix.join(path.posix.dirname(ap), "index.md"), l0) && audioFile(ap); if (!a) return refuse(res, 404, "That recording is not in the cabinet any more.");
    const type = /\.mp3$/i.test(a.file) ? "audio/mpeg" : /\.wav$/i.test(a.file) ? "audio/wav" : "audio/mp4";
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
    if (m && (m[1] || m[2])) {
      let start = m[1] ? +m[1] : a.size - +m[2], end = m[1] && m[2] ? Math.min(+m[2], a.size - 1) : a.size - 1;
      if (start < 0) start = 0;
      if (start > end || start >= a.size) { res.writeHead(416, { "content-range": `bytes */${a.size}` }); return res.end(); }
      res.writeHead(206, { "content-type": type, "accept-ranges": "bytes", "content-range": `bytes ${start}-${end}/${a.size}`, "content-length": end - start + 1, "cache-control": "no-store" });
      return pour(res, a.file, { start, end });
    }
    res.writeHead(200, { "content-type": type, "accept-ranges": "bytes", "content-length": a.size, "cache-control": "no-store" });
    return pour(res, a.file);
  }
  if (req.method !== "POST") return refuse(res, 404, "Not found");
  if (isStaff(person) && !["/ask", "/check", "/flag", "/told"].includes(url.pathname)) return refuse(res, 403, "You can read and ask. Ask the owner for edit access to add answers.");
  res.person = person;
  if (url.pathname === "/file") try { return await addFile(req, res, url); } finally { unlock(); }
  let b;
  try { b = await body(req); } catch (e) { return refuse(res, 400, "The request was " + e.message + "."); }
  // Cabinet on one computer names no one: then the name is the one Cabinet's bridge gave the page (me).
  if (!person.named && typeof b.me === "string" && line(b.me, 60)) person.name = line(b.me, 60);
  if (person.role !== "owner" && OWNER_ONLY[url.pathname] && OWNER_ONLY[url.pathname](b)) return refuse(res, 403, "Only the owner can do this: it makes a card that only the owner approves in the chat.");
  // From here to the save nothing waits, so nobody else writes in between.
  lock(); try { return change(res, url, person, b); } finally { unlock(); }
}

function change(res, url, person, b) {
  if (!isStaff(person)) seedExample();
  // The page showed this person their own empty brain, not the example: what they save starts it.
  const fresh = b.own === true && !isStaff(person) && isExample(current()), l = fresh ? empty() : current(), was = fresh ? empty() : current(), by = person.name;
  // Who owns the business, for "Ask <the owner>": the person Cabinet calls the owner, by name.
  // A shorter spelling of the same person ("Dana" for "Dana Whitfield") keeps the fuller name; another person replaces it.
  const was0 = l.settings.owner || "";
  if (person.role === "owner" && by && by !== "The owner" && !(was0.split(" ")[0].toLowerCase() === by.split(" ")[0].toLowerCase() && was0.length >= by.length)) l.settings.owner = by;

  for (const k of ["path", "from"]) if (typeof b[k] === "string" && b[k]) b[k] = trueName(b[k]);
  // Nobody acts on what they may not see: an editor on what is the owner's, or on another person's question.
  if (person.role === "editor") {
    const v = viewFor(l, person), R = managersOnly(l, "editor"), has = (k, id) => v[k].some((x) => x.id === id), k = { "/change": "changes", "/staff-edit": "staff", "/told": "fixes", "/flag-settle": "flags", "/undo": "edits", "/check-remove": "checks" }[url.pathname];
    if ([b.id, b.answer, b.note].some((id) => id && R.has(String(id))) || (b.path && privatePath(l, String(b.path), "editor")) || (b.gap && !has("gaps", b.gap)) || (b.flag && !has("flags", b.flag)) || (k && !has(k, b.id)) || (url.pathname === "/staff" && Array.isArray(b.ids) && !b.ids.every((id) => has("staff", String(id)))))
      return refuse(res, 404, `That one is not on your list. Ask ${ownerName(l)}.`);
  }
  if (url.pathname === "/ask") {
    const q = line(b.q, 300);
    if (!q) return refuse(res, 400, "Type a question first.");
    const rnd = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5), low = (t) => String(t).toLowerCase(), aid = /^[a-z0-9-]{3,40}$/.test(String(b.ask || "")) ? String(b.ask) : null;
    // A question nothing answers waits in Needs you until it has an answer, whoever asked it: a staff question for every
    // manager, a manager's own only for them. The same open question is one line there.
    const wait = (t, need) => {
      if (!isStaff(person) && isExample(l)) return null;
      let g = l.gaps.find((x) => x.status === "open" && x.kind !== "conflict" && low(x.q) === low(t) && (!x.own || low(x.by) === low(by)));
      if (!g) { g = { id: "g-k-" + rnd(), kind: "none", q: line(t, 240), askedBy: `${by}, the ask bar, ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric" })}`, status: "open", at: now(), by }; if (!isStaff(person)) g.own = person.role; l.gaps.push(g); }
      if (need) g.need = true; if (aid) g.ask = aid; return g.id;
    };
    // "Not what you asked?": the question waits for a person though a saved answer matched it.
    if (b.missed) {
      const g = wait(q, true), k = l.asks.slice().reverse().find((x) => x.who === by && low(x.q) === low(q));
      if (k) { k.found = null; delete k.also; if (g) k.gap = g; }
      return save(res, l, "Question sent to the owner from the Brain", { found: null, gap: g });
    }
    // The answers this person may see, looked up the way the page does it. What only managers see is never told to staff.
    const mine = lookup(itemsOf(viewFor(l, person)), q), rows = mine.rows || [{ q, hit: mine.hit }], all = isStaff(person) ? itemsOf(l) : null;
    const hidden = (t) => { const h = all && lookup(all, t).hit; return h && managersOnly(l).has(h.id) ? h : null; };
    const mgr = !mine.hit && !mine.which && !mine.rows && hidden(q), found = mgr ? mgr.id : (rows.find((x) => x.hit) || { hit: null }).hit, foundId = mgr ? mgr.id : found && found.id;
    // The same person asking the same thing again within ten minutes counts once.
    const dup = l.asks.slice().reverse().find((k) => k.who === by && low(k.q) === low(q) && Date.now() - Date.parse(k.at) < 600000);
    const gaps = mgr || mine.which ? [] : rows.filter((x) => !x.hit && !hidden(x.q)).map((x) => wait(x.q)).filter(Boolean);
    if (!dup) { const k = { id: "k-" + rnd(), q, who: by, role: person.role, at: now(), found: foundId || null }; if (gaps[0]) k.gap = gaps[0]; const also = [...new Set(rows.map((x) => x.hit && x.hit.id))].filter((x) => x && x !== foundId); if (also.length) k.also = also; l.asks.push(k); }
    return save(res, l, "Question asked on the Brain", mgr ? { found: null, managers: { owner: ownerName(l), text: forManagers(l) }, gap: null } : { found: foundId || null, gap: gaps[0] || null, gaps });
  }

  if (url.pathname === "/note") {
    const gap = b.gap ? l.gaps.find((g) => g.id === b.gap) : null, ans = b.answer ? l.answers.find((a) => a.id === b.answer) : null;
    if (b.gap && !gap) return refuse(res, 404, "That question is not here any more. Reload and try again.");
    if (b.answer && !ans) return refuse(res, 404, "That answer is not here any more. Reload and try again.");
    if (gap && gap.status === "settled") return refuse(res, 409, "This one is already settled. Undo it first to change it.");
    // A team answer already there is changed in place: the one behind a corrected answer, or the one named.
    const own = b.note ? l.notes.find((n) => n.id === b.note) : ans && ans.note ? l.notes.find((n) => n.id === ans.note) : null;
    if (b.note && !own) return refuse(res, 404, "That answer is not here any more. Reload and try again.");
    // They wrote over the words they saw. When those changed under them, they read the new ones first.
    const nowText = own ? own.text : ans ? ans.a : null, by0 = own && ((own.changed && own.changed.by) || own.by);
    if (nowText != null && typeof b.saw === "string" && line(b.saw, 600) !== line(nowText, 600)) return json(res, 409, { error: `${by0 || "Brain"} changed this answer while you were writing. It says now: \u201c${nowText.replace(/[.\s]+$/, "")}\u201d. Save again to use yours instead.`, now: nowText, latest: viewFor(l, person) });
    const side = gap && gap.kind === "conflict" && (b.pick === 0 || b.pick === 1) ? gap.sides[b.pick] : null;
    const text = line(b.text, 600) || (side ? side.quote : "");
    if (!text) return refuse(res, 400, "Write the answer first.");
    if (words(text) > 60) return refuse(res, 400, "Keep it under 60 words, so it reads as one short answer.");
    // The document that says so: its own line is found here, never typed.
    let from = side ? { path: side.path, title: side.title, quote: side.quote } : null;
    if (b.from) {
      const rel = String(b.from), x = privatePath(l, rel, person.role) ? null : lineFor(rel, text);
      if (!x) return refuse(res, 409, "No line in that document says this. Pick another document, or leave it empty.");
      from = { path: x.path, title: x.title, quote: x.quote };
    }
    // Change it, from a flag: the normal change, and the flag is settled as changed.
    const fl = b.flag ? l.flags.find((f) => f.id === b.flag && f.status === "open") : null;
    if (b.flag && !fl) return refuse(res, 409, "That flag is settled already. Reload to see it.");
    const settleFlag = () => { if (fl) Object.assign(fl, { status: "changed", doneBy: by, doneAt: now() }); };
    if (own) {
      if (own.text === text && !b.from) return refuse(res, 409, "That is the answer already.");
      // The words changed, so the old quote does not stand behind them unless it says the new words too.
      if (from) own.from = from; else if (own.text !== text && own.from) { const x = lineFor(own.from.path, text); if (!x || x.quote !== own.from.quote) delete own.from; }
      own.text = text; own.changed = { by, at: now() }; delete own.checked; settleFlag();
      return save(res, l, "Team answer changed on the Brain", null, { by, kind: "change", q: own.q, text }, was);
    }
    const q = line((gap && gap.q) || (ans && ans.q) || b.q, 300);
    if (!q) return refuse(res, 400, "Say which question this answers.");
    const note = { id: "n-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), q, text, by, at: now() };
    if (from) note.from = from;
    if (gap) { note.gap = gap.id; gap.status = "settled"; gap.note = note.id; }
    if (ans) { note.answer = ans.id; ans.note = note.id; if (ans.managers) note.managers = ans.managers; }
    l.notes.push(note); settleFlag();
    return save(res, l, gap ? "Settled on the Brain" : ans ? "Answer changed on the Brain" : "Team answer added on the Brain", { id: note.id }, { by, kind: gap ? "settle" : ans ? "change" : "add", q, text }, was);
  }
  if (url.pathname === "/note-remove") {
    const n = l.notes.find((x) => x.id === b.id);
    if (!n) return refuse(res, 404, "That answer is not here any more. Reload and try again.");
    // The edit that made it is undone when nothing changed it since; otherwise taking it back is an edit of its own.
    const e = lastEdit(l, "notes/" + n.id, ["add", "change", "settle", "keep"]);
    if (e && e.before["notes/" + n.id] === null) return undo(res, l, was, by, e);
    l.notes = l.notes.filter((x) => x !== n);
    for (const g of l.gaps) if (g.note === n.id) { g.status = "open"; delete g.note; }
    for (const a of l.answers) if (a.note === n.id) delete a.note;
    for (const c of l.changes) if (c.note === n.id) { c.status = "open"; for (const k of ["note", "doneAt", "doneBy"]) delete c[k]; }
    return save(res, l, "Team answer taken back on the Brain", null, { by, kind: "remove", q: n.q, text: n.text }, was);
  }
  if (url.pathname === "/check") {
    const text = String(b.text == null ? "" : b.text).replace(/\r\n/g, "\n").trim();
    if (!text) return refuse(res, 400, "Paste the text to check first.");
    if (Buffer.byteLength(text) > LIMIT - 1024) return refuse(res, 400, "That text is over 64 KB. Check a shorter part.");
    const findings = ruleCheck(viewFor(l, person), text);
    if (b.save === false || isStaff(person)) return json(res, 200, { ok: true, findings, saved: false });
    const c = { id: "ck-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), text, by, role: person.role, at: now(), findings };
    l.checks.push(c);
    // The message names nothing: a check is that person's own.
    return save(res, l, "The Brain was used", { id: c.id, findings });
  }
  if (url.pathname === "/check-remove") {
    if (!l.checks.some((c) => c.id === b.id && low0(c.by) === low0(by))) return refuse(res, 404, "That check is not here any more.");
    l.checks = l.checks.filter((c) => c.id !== b.id);
    return save(res, l, "Check removed on the Brain");
  }
  if (url.pathname === "/still-right") {
    const x = l.answers.find((a) => a.id === b.id) || l.notes.find((n) => n.id === b.id);
    if (!x) return refuse(res, 404, "That answer is not here any more. Reload and try again.");
    if (x.outdated) return refuse(res, 409, "A rule this answer uses changed. Settle it under What changed first.");
    x.checked = { by, at: now() };
    return save(res, l, "Answer checked on the Brain");
  }
  if (url.pathname === "/flag") {
    const id = String(b.id || ""), x = l.answers.find((a) => a.id === id) || l.notes.find((n) => n.id === id);
    if (!x || (isStaff(person) && managersOnly(l).has(id))) return refuse(res, 404, "That answer is not here any more. Reload and try again.");
    const text = line(b.text, 200);
    if (!text) return refuse(res, 400, "Say in one line what is wrong, like \u201cthe gate code changed in October\u201d.");
    if (words(text) > 30) return refuse(res, 400, "Keep it to one line, 30 words at most.");
    if (l.flags.some((f) => f.status === "open" && f.target === id && f.by === by)) return refuse(res, 409, "You flagged this one already. It is being checked.");
    const f = { id: "f-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), target: id, kind: l.notes.includes(x) ? "note" : "answer", q: x.q, text, by, where: "page", at: now(), status: "open" };
    l.flags.push(f);
    return save(res, l, "Answer flagged on the Brain", { id: f.id }, { by, kind: "flag", q: x.q, text }, was);
  }
  if (url.pathname === "/flag-settle") {
    const f = l.flags.find((x) => x.id === b.id);
    if (!f) return refuse(res, 404, "That flag is not here any more. Reload and try again.");
    if (f.status !== "open") return refuse(res, 409, "That flag is settled already. Undo it in Recent changes first.");
    const x = flagTarget(l, f);
    if (b.do === "still") {
      if (!x) return refuse(res, 404, "That answer is not here any more. Reload and try again.");
      Object.assign(f, { status: "still", doneBy: by, doneAt: now() }); x.checked = { by, at: now() };
      return save(res, l, "Flag settled on the Brain: still true", null, { by, kind: "flag-still", q: f.q, text: f.text }, was);
    }
    if (b.do === "remove") {
      Object.assign(f, { status: "removed", doneBy: by, doneAt: now() });
      if (x && f.kind === "answer") { l.answers = l.answers.filter((a) => a !== x); if (x.note) l.notes = l.notes.filter((n) => n.id !== x.note); }
      else if (x) { l.notes = l.notes.filter((n) => n !== x); for (const g of l.gaps) if (g.note === x.id) { g.status = "open"; delete g.note; } for (const a of l.answers) if (a.note === x.id) delete a.note; }
      return save(res, l, "Flagged answer removed on the Brain", null, { by, kind: "flag-remove", q: f.q, text: f.text }, was);
    }
    return refuse(res, 400, "A flag is settled with Still true, Change it or Remove the answer.");
  }
  if (url.pathname === "/private") {
    if (typeof b.on !== "boolean" && !["everyone", "managers", "owner"].includes(b.who)) return refuse(res, 400, "Say who sees it.");
    if (b.id) {
      const x = l.answers.find((a) => a.id === b.id) || l.notes.find((n) => n.id === b.id);
      if (!x) return refuse(res, 404, "That answer is not here any more. Reload and try again.");
      const tied = [x].concat(x.note ? l.notes.filter((n) => n.id === x.note) : [], x.answer ? l.answers.filter((a) => a.id === x.answer) : []);
      if (!!x.managers === b.on) return refuse(res, 409, b.on ? "That one is for managers already." : "Everyone can see that one already.");
      for (const y of tied) { if (b.on) y.managers = { by, at: now() }; else delete y.managers; }
      return save(res, l, b.on ? "Answer made managers only on the Brain" : "Answer shown to everyone on the Brain", null, { by, kind: b.on ? "private" : "public", q: x.q }, was);
    }
    const rel = canon(norm(b.path).replace(/\/+$/, "")), who1 = b.who || (b.on ? "managers" : "everyone");
    if (!rel || rel.startsWith("..") || rel.split("/").some((p) => p.startsWith(".")) || rel.startsWith(appName + "/") || (!fs.existsSync(at(rel)) && !(l.docs || []).some((d) => d.path === rel || d.path.startsWith(rel + "/"))))
      return refuse(res, 404, "That file or folder is not in the cabinet.");
    const no = sees(l, rel, who1, person); if (no) return refuse(res, no[0], no[1]);
    return save(res, l, who1 === "everyone" ? "File shown to everyone on the Brain" : "File made private on the Brain", null, { by, kind: who1 === "everyone" ? "public" : who1 === "owner" ? "owner-only" : "private", q: fileName(rel) }, was);
  }
  if (url.pathname === "/share") {
    const rows = Array.isArray(b.rows) ? b.rows.map((x) => ({ h: l.held.find((h) => h.id === String((x && x.id) || "")), who: String((x && x.who) || "") })) : [];
    if (!rows.length) return refuse(res, 400, "Pick at least one document.");
    if (rows.some((x) => !x.h || (person.role === "editor" && x.h.why))) return refuse(res, 404, "One of those documents is not waiting any more. Reload and try again.");
    for (const x of rows) { const no = sees(l, x.h.path, x.who, person); if (no) return refuse(res, no[0], no[1]); }
    const open = rows.filter((x) => x.who === "everyone").length, q = rows.length === 1 ? fileName(rows[0].h.path) : rows.length + " new documents";
    return save(res, l, "New documents settled on the Brain", null, { by, kind: "share", q, text: open === rows.length ? "Everyone sees " + (open === 1 ? "it" : "them") : open ? `Everyone sees ${open} of ${rows.length}` : "Not for staff" }, was);
  }
  if (url.pathname === "/site") {
    const name = line(b.name, 60), kind = b.kind === "customer" ? "customer" : b.kind === "site" ? "site" : "";
    if (!name) return refuse(res, 400, "Give the customer a name.");
    if (words(name) > 6) return refuse(res, 400, "Keep the name to six words or fewer.");
    if (!kind) return refuse(res, 400, "Say whether it is a customer or a place.");
    const aliases = [...new Set((Array.isArray(b.aliases) ? b.aliases : String(b.aliases || "").split(",")).map((x) => line(x, 60)).filter((x) => x && x.toLowerCase() !== name.toLowerCase()))].slice(0, 12);
    const old = b.id ? l.sites.find((x) => x.id === b.id) : null;
    if (b.id && !old) return refuse(res, 404, "That one is not here any more. Reload and try again.");
    const clash = l.sites.find((x) => x !== old && [x.name].concat(x.aliases).some((n) => n.toLowerCase() === name.toLowerCase()));
    if (clash) return refuse(res, 409, `${clash.name} already goes by that name.`);
    if (old) { Object.assign(old, { name, kind, aliases, changed: { by, at: now() } }); return save(res, l, "Site changed on the Brain", { id: old.id }, { by, kind: "site-change", q: name }, was); }
    const id = idFor("st-", name.toLowerCase());
    l.sites.push({ id, name, kind, aliases, links: [], unlinks: [], rules: [], by, at: now() });
    return save(res, l, "Site added on the Brain", { id }, { by, kind: "site-add", q: name }, was);
  }
  if (url.pathname === "/site-link") {
    const st = l.sites.find((x) => x.id === b.id), rel = String(b.path || "").replace(/^\/+/, "");
    if (!st) return refuse(res, 404, "That one is not here any more. Reload and try again.");
    if (typeof b.on !== "boolean") return refuse(res, 400, "Say link or unlink.");
    if (sourceText(rel) == null) return refuse(res, 404, "That file is not in the cabinet.");
    const shown = ((l.siteViews || {})[st.id] || { files: [] }).files.some((f) => f.path === rel);
    if (b.on) { if (shown && !st.unlinks.includes(rel)) return refuse(res, 409, "That file is linked already."); st.unlinks = st.unlinks.filter((p) => p !== rel); if (!st.links.includes(rel)) st.links.push(rel); }
    else { if (!shown) return refuse(res, 409, "That file is not linked."); st.links = st.links.filter((p) => p !== rel); if (!st.unlinks.includes(rel)) st.unlinks.push(rel); }
    return save(res, l, b.on ? "File linked on the Brain" : "File unlinked on the Brain", null, { by, kind: b.on ? "site-link" : "site-unlink", q: st.name, text: rel.split("/").pop().replace(/\.[a-z0-9]+$/i, "").replace(/^\[DEMO\]\s*/, "") }, was);
  }
  if (url.pathname === "/doc-right") {
    const rel = String(b.path || "").replace(/^\/+/, ""), d = (l.docs || []).find((x) => x.path === rel);
    if (sourceText(rel) == null) return refuse(res, 404, "That document is not in the cabinet any more.");
    l.rights = l.rights.filter((x) => x.path !== rel); l.rights.push({ id: idFor("r-", rel), path: rel, by, at: now() });
    return save(res, l, "Document checked on the Brain", null, { by, kind: "doc-right", q: ((d && d.title) || rel.split("/").pop()).replace(/^\[DEMO\]\s*/, "") }, was);
  }
  if (url.pathname === "/undo") {
    const e = l.edits.find((x) => x.id === b.id);
    if (!e) return refuse(res, 404, "That change is not here any more. Reload and try again.");
    return undo(res, l, was, by, e);
  }
  if (url.pathname === "/staff") {
    const ids = Array.isArray(b.ids) ? b.ids.map(String) : [], status = String(b.status || "");
    if (!["asked", "skipped", "waiting", "copied"].includes(status)) return refuse(res, 400, "A question is approved, copied, skipped or put back.");
    if (!ids.length) return refuse(res, 400, "Pick at least one question.");
    const rows = ids.map((id) => l.staff.find((s) => s.id === id));
    if (rows.some((s) => !s)) return refuse(res, 404, "One of those questions is not here any more. Reload and try again.");
    if (rows.some((s) => s.status === "sent")) return refuse(res, 409, "One of those was already sent.");
    // Cabinet never sends on WhatsApp: a person copies the answer and sends it there. Email and Slack go out from a card.
    if (status === "copied" && rows.some((s) => s.where !== "whatsapp")) return refuse(res, 400, "Only a WhatsApp answer is copied. Email and Slack answers go out from a card in the chat.");
    if (status === "asked" && rows.some((s) => s.where === "whatsapp")) return refuse(res, 400, "Cabinet does not send on WhatsApp. Copy the answer and send it there yourself.");
    for (const s of rows) {
      if (status === "copied") { s.status = "sent"; s.copied = true; s.sentAt = now(); delete s.askedAt; continue; }
      s.status = status; if (status === "asked") s.askedAt = now(); else delete s.askedAt;
    }
    return save(res, l, status === "asked" ? "Answers approved on the Brain" : "Staff questions changed on the Brain");
  }
  if (url.pathname === "/staff-edit") {
    const s = l.staff.find((x) => x.id === b.id);
    if (!s) return refuse(res, 404, "That question is not here any more. Reload and try again.");
    if (s.status !== "waiting") return refuse(res, 409, "Put it back to waiting before changing the answer.");
    const draft = line(b.draft, 600);
    if (!draft) return refuse(res, 400, "The answer can't be empty.");
    if (words(draft) > 60) return refuse(res, 400, "Keep it under 60 words.");
    s.draft = draft; s.edited = true;
    return save(res, l, "Answer reworded on the Brain");
  }
  if (url.pathname === "/told") {
    if (isStaff(person) && b.do !== "seen") return refuse(res, 403, "You can read and ask. Ask the owner for edit access to add answers.");
    const chat = (p) => p.where !== "page", wait = (p) => p.status === "waiting";
    const pick = {
      asked: (p) => wait(p) && byChat(p), copied: (p) => wait(p) && chat(p) && !byChat(p), skip: (p) => wait(p) && chat(p), edit: (p) => wait(p) && chat(p),
      back: (p) => chat(p) && (p.status === "asked" || p.status === "skipped"), seen: (p) => wait(p) && !chat(p) && p.who.toLowerCase() === by.toLowerCase()
    }[String(b.do)];
    if (!pick) return refuse(res, 400, "A correction is approved, copied, skipped, put back, reworded or seen.");
    const f = l.fixes.find((x) => x.id === b.id), people = f ? f.people.filter(pick) : [];
    if (!people.length) return refuse(res, 409, "There is nobody left to tell here. Reload to see it.");
    if (b.do === "edit") {
      const draft = line(b.draft, 1100);
      if (!draft) return refuse(res, 400, "The message can't be empty.");
      if (words(draft) > 120) return refuse(res, 400, "Keep it under 120 words.");
      if (f.managers) return refuse(res, 409, "This answer is for managers, so staff get only these words.");
      f.draft = draft; f.edited = true;
    }
    for (const p of people) {
      if (b.do === "copied" || b.do === "seen") toldNow(f, p);
      else if (b.do === "asked") { p.status = "asked"; p.askedAt = now(); }
      else if (b.do === "skip") p.status = "skipped";
      else if (b.do === "back") { p.status = "waiting"; delete p.askedAt; }
    }
    return save(res, l, b.do === "asked" ? "Correction approved on the Brain" : "Correction changed on the Brain");
  }
  if (url.pathname === "/change") {
    const c = l.changes.find((x) => x.id === b.id);
    if (!c) return refuse(res, 404, "That change is not here any more. Reload and try again.");
    if (!["update", "keep", "undo"].includes(b.do)) return refuse(res, 400, "A change is updated, kept or undone.");
    const rule = String(c.title).split(":")[0];
    if (b.do === "undo") { const e = lastEdit(l, "changes/" + c.id, ["update", "keep"]); if (e) return undo(res, l, was, by, e, { redo: [] }); }
    const r = changeAct(l, c, b.do, by);
    if (typeof r === "string") return refuse(res, 409, r);
    return save(res, l, b.do === "update" ? c.due ? "New rule approved on the Brain" : "Answers moved to the new rule on the Brain" : b.do === "keep" ? "Old rule kept on the Brain" : "Rule change undone on the Brain", c.due ? { redo: r.redo, from: c.from } : { redo: r.redo },
      { by, kind: b.do, q: rule, text: b.do === "update" ? c.new.quote : b.do === "keep" ? c.old.quote : "" }, was);
  }
  if (url.pathname === "/colleague") {
    const g = l.gaps.find((x) => x.id === b.gap);
    if (!g || g.kind !== "none") return refuse(res, 404, "That question is not here any more. Reload and try again.");
    if (b.cancel) {
      if (!g.colleague || g.colleague.status !== "asked") return refuse(res, 409, "Nobody is being waited on for this one.");
      delete g.colleague; return save(res, l, "Stopped waiting on a colleague on the Brain");
    }
    if (g.status !== "open") return refuse(res, 409, "This one is already answered.");
    if (g.colleague && g.colleague.status === "asked") return refuse(res, 409, `${g.colleague.who} was already asked.`);
    // The owner picks the person each time, from the people seen in the staff chats and mail.
    if (typeof b.who !== "string" || !b.who.trim()) return refuse(res, 400, "Pick who to ask.");
    const t = (l.team || []).find((x) => x.who.toLowerCase() === b.who.trim().toLowerCase());
    if (!t) return refuse(res, 409, "Pick someone from the list. Brain only messages people it has seen in your chats or mail.");
    if (String(g.askedBy || "").toLowerCase().startsWith(t.who.toLowerCase())) return refuse(res, 409, `${t.who} asked this one. Pick someone else.`);
    g.colleague = { who: t.who, where: t.where, at: now(), status: "asked", by: person.name };
    return save(res, l, "Colleague asked on the Brain");
  }
  return refuse(res, 404, "Not found");
}

// A save that was cut off the last time this ran is finished first.
try { if (fs.existsSync(fullFile)) lock(2000); } catch { } finally { unlock(); }
const server = http.createServer((req, res) => { handle(req, res).catch((e) => e && (e.code === "unreadable-index" || e.code === "busy") ? refuse(res, e.code === "busy" ? 503 : 409, "Not saved: " + e.message + ".") : refuse(res, 500, "The Brain's server hit a snag: " + (e && e.message ? e.message : String(e)))); });
server.listen(0, "127.0.0.1", () => { if (typeof process.send === "function") process.send({ type: "ready", port: server.address().port }); });
process.on("message", () => { /* replies this server never asks for */ });
const stop = () => server.close(() => process.exit(0));
process.on("SIGTERM", stop); process.on("SIGINT", stop);
