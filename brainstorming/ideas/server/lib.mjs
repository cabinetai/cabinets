// Brainstorming's helper. One file holds the team's ideas (ideas/data/latest.json): where ideas came up (a Slack
// thread, a meeting transcript, a voice memo, a session), the backlog of ideas with their quotes and repeats, the
// groups, the votes, the value and effort board, the action items, and the session running on the Session board.
// Both doors write it through here: the page's server (main.mjs) for what the team does by hand, and the Idea
// Keeper's CLI (ideas.mjs). The rules it enforces:
//   - every quote is word for word in its source file, or it is refused;
//   - "raised again" is counted here, from repeats that each carry their own quote; a count is never taken as given;
//   - an agent never rewrites a note a person wrote on the board, nor what a person sorted, renamed, moved, placed,
//     voted or ticked;
//   - votes are kept per idea only: nothing records who voted, who wrote a note, or who has the most ideas;
//   - while the board is the made-up example ([DEMO] in the company name), what a person adds by hand is marked
//     own: true, so their notes, actions, groups and sessions stay when every example item goes (own).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const abs = (v) => (v && path.isAbsolute(v) ? v : null);
export const appDir = abs(process.env.CABINET_APP_DIR) || path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const cabinetDir = path.dirname(appDir);
const FILE = path.join(appDir, "data", "latest.json");

export const KINDS = ["slack", "meeting", "memo", "session", "logged"];
export const STATUS = ["new", "kept", "parked", "not", "merged"];
export const PLACES = ["quick", "big", "nice", "hard"];
export const PHASES = ["writing", "revealed", "voting"];
const EXT = { slack: /\.json$/i, meeting: /\.(vtt|txt)$/i, memo: /\.(txt|md)$/i };
const ID = /^[a-z0-9][a-z0-9-]{2,59}$/;
const DAY = /^\d{4}-\d\d-\d\d$/;
const DASH = /[–—]|\s-\s/;
// Words that judge or count people. No field here holds a score, a rank, a leaderboard or who voted.
const JUDGE = /^(score|scores|rank|ranking|rating|ratings|leaderboard|top|grade|voter|voters|votedby|voted_by|author|authors|writer)$/i;
// Counts are the helper's to make. An agent that sends one is refused.
const COUNTED = /^(raisedagain|raised_again|repeatcount|repeat_count|mentions|timesraised)$/i;

export const isDay = (d) => DAY.test(d || "") && !Number.isNaN(Date.parse(d + "T12:00:00Z")) && new Date(d + "T12:00:00Z").toISOString().slice(0, 10) === d;
export const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
export const monday = (d) => addDays(d, -((new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7));
export const localDay = (iso) => { const t = new Date(iso); return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const isTime = (v) => typeof v === "string" && !Number.isNaN(Date.parse(v));
const slugOf = (s) => String(s || "").toLowerCase().replace(/\[demo\]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50);
const newId = (p) => p + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** The example board: demo files carry [DEMO] in the company name. */
export const isExample = (l) => /\[DEMO\]/.test((l && l.company) || "");
const DEMO = /\[DEMO\]/;
const mine = (x) => !!(x && x.own);
/** Only what the team made by hand on the example (marked own), with every example item gone. The page shows this
    in the person's own view; the own command writes it. Notes keep their words, ideas their quotes. */
export function ownPart(l, company = "") {
  const out = empty(); out.company = line(String(company || "").replace(DEMO, ""), 80);
  const s = l.session;
  if (s && (mine(s) || (s.notes || []).some(mine))) {
    const notes = mine(s) ? s.notes : s.notes.filter(mine), ids = new Set(notes.map((n) => n.id));
    const groups = (s.groups || []).filter((g) => notes.some((n) => n.group === g.id));
    const votes = {}; for (const [k, v] of Object.entries(s.votes || {})) if (ids.has(k)) votes[k] = v;
    out.session = Object.assign({}, s, { notes, groups, votes }); delete out.session.proposal;
  }
  out.groups = (l.groups || []).filter(mine);
  const gids = new Set(out.groups.map((g) => g.id));
  out.ideas = (l.ideas || []).filter(mine).map((i) => Object.assign({}, i));
  const iids = new Set(out.ideas.map((i) => i.id));
  out.sessions = (l.sessions || []).map((r) => {
    const ideas = (r.ideas || []).filter((x) => iids.has(x));
    return ideas.length ? Object.assign({}, r, { ideas, notes: (r.notes || []).filter((n) => ideas.includes((r.id + "-" + n.id).slice(0, 60))) }) : null;
  }).filter(Boolean);
  const sids = new Set(out.sessions.map((r) => r.id));
  out.sources = (l.sources || []).filter((x) => (x.kind === "session" && sids.has(x.id)) || (x.kind === "logged" && mine(x)));
  const srcs = new Set(out.sources.map((x) => x.id));
  for (const i of out.ideas) {
    if (i.group && !gids.has(i.group)) delete i.group;
    i.repeats = (i.repeats || []).filter((r) => srcs.has(r.source));
    // Merged into an example idea that is gone: it stands on its own again, with its votes.
    if (i.status === "merged" && !iids.has(i.into)) { i.status = "kept"; i.votes = i.mergedVotes || 0; delete i.into; delete i.mergedVotes; }
  }
  out.actions = (l.actions || []).filter(mine).map((a) => { const o = Object.assign({}, a); if (o.idea && !iids.has(o.idea)) delete o.idea; if (o.quote && !srcs.has(o.quote.source)) delete o.quote; return o; });
  return out;
}

export function empty() { return { company: "", sources: [], ideas: [], groups: [], actions: [], session: null, sessions: [] }; }
// A file that is not there (or is empty) reads as nothing. A file that is there but is not JSON is damaged: it is
// refused, never read as empty, so the next save can't write over every idea in it.
export const DAMAGED = "The ideas file (ideas/data/latest.json) is damaged and could not be read, so nothing was changed.";
export function current() {
  let t; try { t = fs.readFileSync(FILE, "utf8"); } catch (e) { if (e && e.code === "ENOENT") return empty(); throw Object.assign(new Error(DAMAGED), { code: "damaged", status: 409 }); }
  if (!t.trim()) return empty();
  let l; try { l = JSON.parse(t); } catch { l = null; }
  if (!l || typeof l !== "object" || Array.isArray(l)) throw Object.assign(new Error(DAMAGED), { code: "damaged", status: 409 });
  for (const k of ["sources", "ideas", "groups", "actions", "sessions"]) if (!Array.isArray(l[k])) l[k] = [];
  if (!l.session || typeof l.session !== "object") l.session = null;
  return l;
}

/* ── Sources: what was said, where and when, read from the file itself ── */
// Slack exports keep &amp; &lt; &gt; and wrap mentions and links in < >. The words are quoted as people read them.
const unent = (s) => String(s).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const slackText = (s) => unent(String(s).replace(/<([@#!]?)([^<>|]*)\|([^<>]*)>/g, (_, p, _id, label) => (p === "@" ? "@" : p === "#" ? "#" : "") + label).replace(/<([^<>]*)>/g, "$1"));
const clock = (s) => { const m = /^(?:(\d+):)?(\d\d):(\d\d)[.,](\d{1,3})$/.exec(s.trim()); return m ? ((+(m[1] || 0) * 60 + +m[2]) * 60 + +m[3]) * 1000 + +m[4].padEnd(3, "0") : null; };
/** The spoken or written pieces of a source: [{ text, who, at }]. Throws a plain sentence when the file can't be read. */
export function segments(src, l) {
  if (src.kind === "logged") return [{ text: src.words || "", who: src.who || null, at: src.when }];
  if (src.kind === "session") {
    const s = (l && l.sessions || []).find((x) => x.id === src.id);
    return (s ? s.notes : []).map((n) => ({ text: n.text, who: null, at: n.at || src.when }));
  }
  const f = path.resolve(cabinetDir, src.file || "");
  if (!f.startsWith(cabinetDir + path.sep) || !fs.existsSync(f)) throw new Error(`the file for "${src.title}" is not in this cabinet any more`);
  const raw = fs.readFileSync(f, "utf8");
  if (src.kind === "slack") {
    let msgs; try { msgs = JSON.parse(raw); } catch { throw new Error(`"${src.title}" is not a Slack export (a JSON list of messages)`); }
    if (!Array.isArray(msgs)) msgs = Array.isArray(msgs && msgs.messages) ? msgs.messages : [];
    return msgs.filter((m) => m && typeof m.text === "string").map((m) => ({ text: slackText(m.text), who: (m.user_profile && (m.user_profile.real_name || m.user_profile.display_name)) || m.user_name || null, at: m.ts ? new Date(parseFloat(m.ts) * 1000).toISOString() : src.when }));
  }
  if (src.kind === "meeting") {
    // A WebVTT transcript, as meeting apps save it: cues, each "start --> end" then "Name: what they said".
    const out = [], start = Date.parse(src.when);
    for (const block of raw.replace(/\r/g, "").split(/\n{2,}/)) {
      const lines = block.split("\n"), t = lines.findIndex((x) => x.includes("-->"));
      if (t < 0) continue;
      const off = clock(lines[t].split("-->")[0]), body = lines.slice(t + 1).join(" ").trim(), m = /^([^:]{2,60}):\s+(.*)$/.exec(body);
      if (!body) continue;
      out.push({ text: m ? m[2] : body, who: m ? m[1].trim() : null, at: new Date(start + (off || 0)).toISOString(), cue: off });
    }
    if (out.length || raw.includes("-->")) return out;
    // A .txt transcript as some meeting apps save it: "[Name] 10:01:40" then what they said. Times count from the first.
    let first = null;
    for (const block of raw.replace(/\r/g, "").split(/\n\s*\n/)) {
      const lines = block.trim().split("\n"), h = /^\[([^\]]{1,60})\]\s+(\d{1,2}:\d\d(?::\d\d)?)\s*$/.exec(lines[0].trim());
      const body = (h ? lines.slice(1) : lines).join(" ").trim(), m = !h && /^([^:]{2,60}):\s+(.*)$/.exec(body);
      if (!body) continue;
      const t = h ? h[2].split(":").reduce((a, x) => a * 60 + +x, 0) * (h[2].split(":").length === 2 ? 60 : 1) * 1000 : null;
      if (t != null && first == null) first = t;
      out.push({ text: m ? m[2] : body, who: h ? h[1].trim() : m ? m[1].trim() : null, at: new Date(start + (t != null ? t - first : 0)).toISOString() });
    }
    return out;
  }
  return raw.replace(/\r/g, "").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => ({ text: p, who: src.who || null, at: src.when }));
}

/* ── Quotes: word for word, ignoring only spacing, case and curly quote marks ── */
export const qnorm = (s) => unent(String(s || "")).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim().toLowerCase();
/** { problem } when this quote can't stand, else { seg }: the piece of the source that holds it. */
export function findQuote(q, l) {
  if (!q || typeof q !== "object") return { problem: "a quote is { source, words }, the words copied from the source" };
  const src = (l.sources || []).find((s) => s.id === q.source);
  if (!src) return { problem: `there is no source "${q.source}". Run sources to see their ids, or add it with source first` };
  const words = qnorm(q.words);
  // A logged idea is the person's own words, whole: two words are enough. A quote from a file needs four.
  if (src.kind !== "logged" && words.split(" ").filter(Boolean).length < 4) return { problem: "a quote is at least four words, copied from the source" };
  if (words.length > 300) return { problem: "a quote is at most 300 characters" };
  let segs; try { segs = segments(src, l); } catch (e) { return { problem: e.message }; }
  const seg = segs.find((s) => qnorm(s.text).includes(words));
  if (!seg) return { problem: `the quote is not word for word in "${src.title}". Copy the words exactly as they were said or written` };
  return { seg, src };
}
const stamp = (q, seg) => { const o = { source: q.source, words: line(unent(q.words), 300), at: isTime(seg.at) ? new Date(seg.at).toISOString() : seg.at }; if (seg.who) o.who = line(seg.who, 80); if (seg.cue != null) o.cue = seg.cue; return o; };
const sameQuote = (a, b) => a && b && a.source === b.source && qnorm(a.words) === qnorm(b.words);

function judged(o, where, problems) {
  for (const k of Object.keys(o || {})) {
    if (JUDGE.test(k)) problems.push(`${where}: "${k}" is not kept. Ideas here are never scored by person, and nothing records who voted`);
    if (COUNTED.test(k)) problems.push(`${where}: "${k}" is counted by the helper from linked repeats. Send each repeat with its source and words instead`);
  }
}

/* ── Checks a whole file and puts it in order. Writes nothing. Quotes are checked where they are written. ── */
export function build(given) {
  const g = given || {}, problems = [];
  const l = { company: line(g.company, 80), updated: g.updated || null, sources: [], ideas: [], groups: [], actions: [], session: null, sessions: [] };
  // The example as the page showed it, saved on its first change: the page still asks no agent about it.
  if (g.fromPage && isExample(g)) l.fromPage = true;
  const seen = new Set(), uniq = (kind, id) => { const k = kind + ":" + id; if (seen.has(k)) return false; seen.add(k); return true; };
  const bad = (name) => `${name}: the id must be lower case letters, numbers and hyphens, 3 to 60 long, and used once`;

  for (const s of g.sessions || []) {
    if (!s || !ID.test(s.id || "") || !uniq("ss", s.id)) { problems.push(bad(`Session ${s && s.id}`)); continue; }
    l.sessions.push(Object.assign({ id: s.id, title: line(s.title, 100), on: s.on, notes: (s.notes || []).map((n) => Object.assign({ id: n.id, text: line(n.text, 200), at: n.at }, n.own ? { own: true } : {})), ideas: (s.ideas || []).slice(0, 200) }, s.own ? { own: true } : {}));
  }
  for (const s of g.sources || []) {
    const name = `Source ${s && s.id ? s.id : "(no id)"}`;
    if (!s || !ID.test(s.id || "") || !uniq("src", s.id)) { problems.push(bad(name)); continue; }
    // Times are kept in UTC, so ideas sort by when they were said: "+02:00" and "Z" never compare as text.
    const o = { id: s.id, kind: s.kind, title: line(s.title, 100), when: isTime(s.when) ? new Date(s.when).toISOString() : s.when };
    if (!KINDS.includes(o.kind)) problems.push(`${name}: "kind" is slack, meeting, memo or session`);
    if (!o.title) problems.push(`${name}: a source needs a title, like "Product sync"`);
    if (!isTime(o.when)) problems.push(`${name}: "when" is when it was said or written, as an ISO time`);
    else if (Date.parse(o.when) > Date.now() + 60000) problems.push(`${name}: "when" is later than now`);
    if (o.kind === "logged") {
      o.words = line(s.words, 300);
      if (!o.words) problems.push(`${name}: a logged idea has its words`);
    } else if (o.kind !== "session") {
      o.file = String(s.file || "");
      if (!o.file || path.isAbsolute(o.file) || o.file.split(/[\\/]/).includes("..")) problems.push(`${name}: "file" is the file's path inside this cabinet`);
      else if (EXT[o.kind] && !EXT[o.kind].test(o.file)) problems.push(`${name}: a ${o.kind} source is a ${o.kind === "slack" ? ".json Slack export" : o.kind === "meeting" ? ".vtt transcript" : ".txt transcript"}`);
    } else if (!l.sessions.some((x) => x.id === o.id)) problems.push(`${name}: a session source is a finished session`);
    if (s.who) o.who = line(s.who, 80);
    if (s.from) o.from = line(s.from, 80);
    if (s.own) o.own = true;
    l.sources.push(o);
  }
  const srcIds = new Set(l.sources.map((s) => s.id));
  const quoteOk = (q, where) => {
    if (!q || !srcIds.has(q.source) || !line(q.words, 300) || !isTime(q.at)) { problems.push(`${where}: a quote needs its source, its words and when it was said`); return null; }
    const o = { source: q.source, words: line(q.words, 300), at: new Date(q.at).toISOString() }; if (q.who) o.who = line(q.who, 80); if (typeof q.cue === "number") o.cue = q.cue; if (q.from) o.from = String(q.from); return o;
  };

  for (const gr of g.groups || []) {
    if (!gr || !ID.test(gr.id || "") || !uniq("g", gr.id)) { problems.push(bad(`Group ${gr && gr.id}`)); continue; }
    const o = { id: gr.id, name: line(gr.name, 60) };
    if (!o.name) problems.push(`Group ${gr.id}: a group needs a name`);
    if (gr.hand) o.hand = true;
    if (gr.own) o.own = true;
    l.groups.push(o);
  }
  const groupIds = new Set(l.groups.map((x) => x.id));
  for (const i of g.ideas || []) {
    const name = `Idea ${i && i.id ? i.id : "(no id)"}`;
    if (!i || !ID.test(i.id || "") || !uniq("i", i.id)) { problems.push(bad(name)); continue; }
    judged(i, name, problems);
    const o = { id: i.id, text: line(i.text, 140), quote: quoteOk(i.quote, name), repeats: [], status: STATUS.includes(i.status) ? i.status : "new", votes: Number.isInteger(i.votes) && i.votes > 0 ? Math.min(i.votes, 999) : 0 };
    if (!o.text) problems.push(`${name}: "text" names the idea in one plain line`);
    else if (DASH.test(o.text)) problems.push(`${name}: the idea uses a dash as a break. Write it as one plain line`);
    for (const r of i.repeats || []) { const q = quoteOk(r, name + " repeat"); if (q && !o.repeats.some((x) => sameQuote(x, q)) && !sameQuote(q, o.quote)) o.repeats.push(q); }
    o.repeats.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    if (o.status === "merged") { o.into = String(i.into || ""); if (Number.isInteger(i.mergedVotes) && i.mergedVotes > 0) o.mergedVotes = i.mergedVotes; }
    if (o.status !== "new") { o.sortedOn = isTime(i.sortedOn) ? i.sortedOn : new Date().toISOString(); if (i.sortedBy) o.sortedBy = line(i.sortedBy, 60); }
    if (i.group && groupIds.has(i.group)) o.group = i.group;
    if (PLACES.includes(i.place)) o.place = i.place;
    if (i.session) o.session = String(i.session);
    if (i.hand && typeof i.hand === "object") { const h = {}; for (const k of ["text", "group", "place"]) if (i.hand[k]) h[k] = true; if (Object.keys(h).length) o.hand = h; }
    if (i.own) o.own = true;
    l.ideas.push(o);
  }
  for (const o of l.ideas) if (o.status === "merged" && (!o.into || o.into === o.id || !l.ideas.some((x) => x.id === o.into && x.status !== "merged"))) problems.push(`Idea ${o.id}: a merged idea names the idea it joined, one that is not itself merged`);
  l.ideas.sort((a, b) => String(a.quote && a.quote.at).localeCompare(String(b.quote && b.quote.at)) || a.id.localeCompare(b.id));

  for (const a of g.actions || []) {
    const name = `Action ${a && a.id ? a.id : "(no id)"}`;
    if (!a || !ID.test(a.id || "") || !uniq("a", a.id)) { problems.push(bad(name)); continue; }
    judged(a, name, problems);
    const o = { id: a.id, text: line(a.text, 140), owner: line(a.owner, 80), due: a.due || null };
    if (!o.text) problems.push(`${name}: "text" says what was decided, in one line`);
    else if (DASH.test(o.text)) problems.push(`${name}: the action uses a dash as a break. Write it as one plain line`);
    if (o.due && !isDay(o.due)) problems.push(`${name}: "due" is a day written YYYY-MM-DD`);
    if (a.idea) o.idea = String(a.idea);
    if (a.quote) o.quote = quoteOk(a.quote, name);
    if (a.done) { o.done = true; o.doneOn = isDay(a.doneOn) ? a.doneOn : today(); o.doneBy = line(a.doneBy || "you", 60); }
    if (a.addedBy) o.addedBy = line(a.addedBy, 60);
    if (a.hand) o.hand = true;
    if (a.own) o.own = true;
    l.actions.push(o);
  }
  l.actions.sort((a, b) => (a.done ? 1 : 0) - (b.done ? 1 : 0) || String(a.due || "9999").localeCompare(String(b.due || "9999")) || a.id.localeCompare(b.id));

  if (g.session) {
    const s = g.session, name = "The session";
    judged(s, name, problems);
    const o = { id: String(s.id || ""), title: line(s.title, 100), prompt: line(s.prompt, 200), phase: s.phase, minutes: Number.isInteger(s.minutes) ? s.minutes : 5, dots: Number.isInteger(s.dots) ? s.dots : 3, startedAt: s.startedAt, notes: [], groups: [], votes: {}, turns: Number.isInteger(s.turns) && s.turns > 0 ? s.turns : 0 };
    if (s.own) o.own = true;
    if (!ID.test(o.id)) problems.push(`${name}: the session needs an id`);
    if (!o.title) problems.push(`${name}: a session needs a title`);
    if (!PHASES.includes(o.phase)) problems.push(`${name}: the phase is writing, revealed or voting`);
    if (o.minutes < 1 || o.minutes > 60) problems.push(`${name}: the timer is 1 to 60 minutes`);
    if (o.dots < 1 || o.dots > 10) problems.push(`${name}: each person has 1 to 10 dots`);
    if (!isTime(o.startedAt)) problems.push(`${name}: "startedAt" is an ISO time`);
    const t = s.timer || {};
    o.timer = { left: Number.isFinite(t.left) ? Math.max(0, Math.min(t.left, o.minutes * 60000)) : o.minutes * 60000, endsAt: isTime(t.endsAt) ? t.endsAt : null };
    const nid = new Set();
    for (const n of s.notes || []) {
      if (!n || !/^n-[a-z0-9]{2,30}$/.test(n.id || "") || nid.has(n.id)) { problems.push(`${name}: each note has its own id`); continue; }
      judged(n, "A note", problems);
      nid.add(n.id);
      const x = { id: n.id, text: line(n.text, 200), at: isTime(n.at) ? n.at : new Date().toISOString() };
      if (!x.text) problems.push(`${name}: a note has words`);
      if (n.group) x.group = String(n.group);
      if (n.edited) x.edited = true;
      if (n.own) x.own = true;
      o.notes.push(x);
    }
    if (o.notes.length > 120) problems.push(`${name}: at most 120 notes`);
    const gid = new Set();
    for (const gr of s.groups || []) { if (!gr || !/^sg-[a-z0-9-]{1,40}$/.test(gr.id || "") || gid.has(gr.id)) { problems.push(`${name}: each group has its own id`); continue; } gid.add(gr.id); o.groups.push({ id: gr.id, name: line(gr.name, 60) || "Group" }); }
    for (const n of o.notes) if (n.group && !gid.has(n.group)) delete n.group;
    for (const [k, v] of Object.entries(s.votes || {})) if (nid.has(k) && Number.isInteger(v) && v > 0) o.votes[k] = Math.min(v, 999);
    if (o.phase === "voting") {
      const tu = s.turn || {}, placed = {};
      for (const [k, v] of Object.entries(tu.placed || {})) if (nid.has(k) && Number.isInteger(v) && v > 0 && (o.votes[k] || 0) >= v) placed[k] = v;
      const used = Object.values(placed).reduce((a, b) => a + b, 0);
      o.turn = { placed, left: Math.max(0, o.dots - used) };
    }
    if (s.proposal && Array.isArray(s.proposal.groups)) {
      const pg = [];
      for (const gr of s.proposal.groups) pg.push({ id: String(gr.id), name: line(gr.name, 60), notes: (gr.notes || []).filter((x) => nid.has(x)) });
      o.proposal = { at: s.proposal.at, by: line(s.proposal.by || "Idea Keeper", 60), groups: pg.filter((x) => x.notes.length) };
      if (!o.proposal.groups.length) delete o.proposal;
    }
    l.session = o;
  }
  return { l, problems, counts: counts(l) };
}

/* ── The numbers the page shows, worked out the same way ── */
const live = (i) => i.status !== "not" && i.status !== "merged";
export function counts(l, day = today()) {
  const wk = monday(day), sorted = [0, 0, 0, 0, 0], from = {};
  const fresh = l.ideas.filter((i) => live(i) && i.quote && localDay(i.quote.at) >= wk && localDay(i.quote.at) <= day);
  for (const i of fresh) from[i.quote.source] = (from[i.quote.source] || 0) + 1;
  for (const i of l.ideas) if (i.status !== "new" && i.sortedOn && i.sortedBy) { const k = Math.round((Date.parse(localDay(i.sortedOn) + "T12:00:00Z") - Date.parse(wk + "T12:00:00Z")) / 864e5); if (k >= 0 && k < 5) sorted[k]++; }
  const top = Object.entries(from).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const src = top && top[1] > 1 ? l.sources.find((s) => s.id === top[0]) : null;
  const toSort = l.ideas.filter((i) => i.status === "new");
  return {
    newWeek: fresh.length,
    raisedAgain: l.ideas.filter((i) => live(i) && i.repeats.some((r) => localDay(r.at) >= wk && localDay(r.at) <= day)).length,
    toSort: toSort.length, next: toSort[0] ? toSort[0].id : null,
    mostFrom: src ? { id: src.id, title: src.title, kind: src.kind, when: src.when, n: top[1] } : null,
    sorted, sortedWeek: sorted.reduce((a, b) => a + b, 0),
    kept: l.ideas.filter((i) => i.status === "kept").length,
    openActions: l.actions.filter((a) => !a.done).length,
  };
}
/** The kept ideas with the most votes, for the value and effort board: at most eight, older first on a tie. */
export function topIdeas(l, n = 8) {
  return l.ideas.filter((i) => i.status === "kept").slice().sort((a, b) => b.votes - a.votes || String(a.quote.at).localeCompare(String(b.quote.at)) || a.id.localeCompare(b.id)).slice(0, n);
}

// Writes the file. Nothing is ever dropped here: an idea goes only when a person removes it. "Not an idea" stays,
// hidden behind its filter on the page, so a rejected idea said again is still recognised.
export function commit(l) {
  const out = Object.assign({}, l, { updated: new Date().toISOString() });
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(out, null, 1) + "\n");
  fs.renameSync(tmp, FILE);
  return out;
}

/* ── An agent's write laid over what is on disk now ──
   A new idea needs a quote that is word for word in its source. A repeat is a quote of its own, linked to the idea it
   repeats; a count of repeats is never taken. What the team decided stays theirs: an idea's status, its group, its
   place on the board and its votes; a name the team edited; an action they ticked or wrote. The agent never touches
   the Session board's notes: it only proposes groups (propose). */
export function merge(cur, incoming) {
  const kept = [], refused = [], inc = incoming || {};
  const out = JSON.parse(JSON.stringify(cur));
  if (inc.company) out.company = inc.company;
  for (const g of inc.ideas || []) {
    if (!g || !g.id) { refused.push("an idea without an id"); continue; }
    const name = `Idea ${g.id}`;
    judged(g, name, refused);
    if (g.repeats) refused.push(`${name}: repeats go in "repeats", each { idea, source, words }, so each one is checked`);
    if (g.text != null && DASH.test(String(g.text))) refused.push(`${name}: the idea uses a dash as a break. Write it as one plain line`);
    const e = out.ideas.find((i) => i.id === g.id);
    if (!e) {
      const f = findQuote(g.quote, out);
      if (f.problem) { refused.push(`${name}: ${f.problem}`); continue; }
      const dup = out.ideas.find((i) => sameQuote(i.quote, g.quote) || i.repeats.some((r) => sameQuote(r, g.quote)));
      if (dup) { refused.push(`${name}: these words are already ${dup.id}'s. Send them as a repeat only if they are a new mention`); continue; }
      out.ideas.push({ id: g.id, text: g.text, quote: stamp(g.quote, f.seg), repeats: [], status: "new", votes: 0 });
      continue;
    }
    for (const k of ["status", "group", "place", "votes", "into"]) if (g[k] !== undefined && JSON.stringify(g[k]) !== JSON.stringify(e[k])) kept.push(`${e.id}: "${k}" is the team's, left as it is`);
    if (g.quote && !sameQuote(g.quote, e.quote)) kept.push(`${e.id}: the first quote stays; send a new mention as a repeat`);
    if (g.text != null && g.text !== e.text) { if (e.hand && e.hand.text) kept.push(`${e.id}: kept the name the team wrote`); else e.text = g.text; }
  }
  for (const r of inc.repeats || []) {
    const e = r && out.ideas.find((i) => i.id === r.idea);
    if (!e) { refused.push(`a repeat names an idea that is not here (${r && r.idea}). Run show to see the ids`); continue; }
    if (!r.source || !r.words) { refused.push(`Repeat of ${e.id}: a repeat is linked to where it was said: { idea, source, words }`); continue; }
    const f = findQuote(r, out);
    if (f.problem) { refused.push(`Repeat of ${e.id}: ${f.problem}`); continue; }
    if (sameQuote(e.quote, r) || e.repeats.some((x) => sameQuote(x, r))) { kept.push(`${e.id}: that repeat is already linked`); continue; }
    const other = out.ideas.find((i) => i.id !== e.id && sameQuote(i.quote, r));
    if (other) { refused.push(`Repeat of ${e.id}: these words are idea ${other.id}. The team merges two ideas with Merge with`); continue; }
    e.repeats.push(stamp(r, f.seg));
    if (e.status === "not") kept.push(`${e.id}: raised again, though the team marked it not an idea. The repeat is linked; how it is sorted stays theirs`);
  }
  for (const g of inc.actions || []) {
    if (!g || !g.id) { refused.push("an action without an id"); continue; }
    judged(g, `Action ${g.id}`, refused);
    if (g.text != null && DASH.test(String(g.text))) refused.push(`Action ${g.id}: the action uses a dash as a break. Write it as one plain line`);
    const e = out.actions.find((a) => a.id === g.id);
    if (!e) {
      // An agent writes down only what was decided where people said it, so it carries that quote.
      const f = findQuote(g.quote, out);
      if (f.problem) { refused.push(`Action ${g.id}: an action from a meeting or thread carries the quote where it was decided: ${f.problem}`); continue; }
      out.actions.push({ id: g.id, text: g.text, owner: g.owner, due: g.due || null, idea: g.idea, quote: stamp(g.quote, f.seg) });
      continue;
    }
    if (e.hand || e.done) { kept.push(`${e.id}: ${e.done ? "ticked done" : "written"} by the team, left as it is`); continue; }
    for (const k of ["text", "owner", "due", "idea"]) if (g[k] !== undefined) e[k] = g[k];
    if (g.done) kept.push(`${e.id}: only the team ticks an action done`);
  }
  return { given: out, kept, refused };
}

/** The Idea Keeper's proposed groups for the session's notes. Each note by its id only: a person's words are theirs. */
export function propose(cur, inc) {
  const s = cur.session;
  if (!s) return { problem: "there is no session on the board" };
  if (s.phase === "writing") return { problem: "the notes are still hidden. Groups are proposed after the team reveals them" };
  if (!inc || !Array.isArray(inc.groups) || !inc.groups.length) return { problem: 'give the groups as { "groups": [{ "name", "notes": [note ids] }] }' };
  if (inc.groups.length > 12) return { problem: "at most 12 groups" };
  const used = new Set(), groups = [];
  for (const [i, gr] of inc.groups.entries()) {
    const nm = line(gr && gr.name, 60);
    if (!nm) return { problem: `group ${i + 1} needs a short name` };
    if (DASH.test(nm)) return { problem: `"${nm}" uses a dash as a break` };
    const notes = [];
    for (const x of gr.notes || []) {
      const id = typeof x === "string" ? x : x && x.id, n = s.notes.find((y) => y.id === id);
      if (!n) return { problem: `there is no note "${id}" on the board` };
      if (x && typeof x === "object" && x.text != null && line(x.text, 200) !== n.text) return { problem: `note ${id} is a person's words. Group it by its id; never rewrite it` };
      if (used.has(id)) return { problem: `note ${id} is in two groups` };
      used.add(id); notes.push(id);
    }
    if (!notes.length) return { problem: `"${nm}" has no notes` };
    groups.push({ id: "sg-" + (slugOf(nm) || "group").slice(0, 30) + "-" + (i + 1), name: nm, notes });
  }
  return { proposal: { at: new Date().toISOString(), by: "Idea Keeper", groups } };
}

/* ── What the team does by hand. Each returns { latest, message } or throws { status, message } ── */
const no = (status, message) => Object.assign(new Error(message), { status });
const SORT_WORDS = { keep: "kept", park: "parked", not: "marked not an idea" };
/** The first save on the example the page shows: that example, with its days as shown, becomes the board on disk, and
    the save lands on it. A board that is already there is never written over. */
function example(l) {
  if (fs.existsSync(FILE) && fs.statSync(FILE).size) return { latest: current(), note: "unchanged" };
  if (!isExample(l)) throw no(400, "Only the example is saved this way.");
  const built = build(Object.assign({}, l, { fromPage: true }));
  if (built.problems.length) throw no(409, "The example could not be saved: " + built.problems.slice(0, 3).join("; "));
  return { latest: commit(built.l) };
}

export function apply(route, b, by) {
  if (route === "example") return example(b.latest);
  const cur = current(), who = line(by || "you", 60), now = new Date().toISOString();
  // On the example, what a person makes by hand is theirs: it stays when every example item goes. The example's own
  // story is written by its [DEMO] people, so it is never marked.
  const own = isExample(cur) && !DEMO.test(String(by || "")) ? { own: true } : {};
  let message;
  const idea = (id) => { const i = cur.ideas.find((x) => x.id === id); if (!i) throw no(404, "That idea is not here any more. Reload and try again."); return i; };
  const sess = () => { if (!cur.session) throw no(409, "There is no session on the board. Start one first."); return cur.session; };
  if (route === "sort") {
    const i = idea(b.id);
    if (i.status === "merged" && b.action !== "unmerge") throw no(409, "This idea was merged. Undo the merge first.");
    if (SORT_WORDS[b.action]) { i.status = { keep: "kept", park: "parked", not: "not" }[b.action]; i.sortedOn = now; i.sortedBy = who; message = `${who} ${SORT_WORDS[b.action]} an idea`; }
    else if (b.action === "new") { if (i.status === "new") return { latest: cur, note: "unchanged" }; i.status = "new"; delete i.sortedOn; delete i.sortedBy; message = `${who} put an idea back to sort`; }
    else if (b.action === "merge") {
      const t = idea(b.into);
      if (t.id === i.id) throw no(400, "An idea can't be merged with itself.");
      if (t.status === "merged" || t.status === "not") throw no(409, "Merge it with an idea that is still in the backlog.");
      if (cur.ideas.some((x) => x.status === "merged" && x.into === i.id)) throw no(409, "Other ideas were merged into this one. Merge those first, or merge the other way.");
      // Its first mention becomes a repeat of the idea it joins, linked back, so Undo can take it out again.
      t.repeats.push(Object.assign({}, i.quote, { from: i.id }));
      for (const r of i.repeats) t.repeats.push(Object.assign({}, r, { from: i.id }));
      // Votes follow the idea they joined, and come back on Undo.
      const mv = i.votes || 0; t.votes += mv; i.votes = 0; if (mv) i.mergedVotes = mv;
      i.status = "merged"; i.into = t.id; i.sortedOn = now; i.sortedBy = who;
      message = `${who} merged two ideas`;
    } else if (b.action === "unmerge") {
      if (i.status !== "merged") throw no(409, "This idea is not merged.");
      const t = cur.ideas.find((x) => x.id === i.into);
      if (t) { t.repeats = t.repeats.filter((r) => r.from !== i.id); if (i.mergedVotes) t.votes = Math.max(0, t.votes - i.mergedVotes); }
      i.votes = i.mergedVotes || 0; i.status = "new"; delete i.into; delete i.sortedOn; delete i.sortedBy; delete i.mergedVotes;
      message = `${who} took a merge back`;
    } else throw no(400, "That is not something an idea can do.");
  } else if (route === "log") {
    const t = line(b.text, 400);
    if (!t) throw no(400, "Write the idea first.");
    if (t.length > 300) throw no(400, "Keep it to 300 characters. The name can be shorter.");
    if (DEMO.test(t)) throw no(400, "That is the example's. Write your own idea.");
    const sid = "logged-" + Date.now().toString(36), name = t.length > 140 ? t.slice(0, 139).replace(/\s+\S*$/, "") + "…" : t;
    let id = "i-" + (slugOf(name).slice(0, 40) || "idea"); while (cur.ideas.some((x) => x.id === id)) id += "-2";
    cur.sources.push(Object.assign({ id: sid, kind: "logged", title: "Logged in Cabinet", when: now, who, words: t }, own));
    cur.ideas.push(Object.assign({ id, text: name, quote: { source: sid, words: t, at: now, who }, repeats: [], status: "kept", votes: 0, sortedOn: now, sortedBy: who }, own));
    message = `${who} logged an idea`;
    var logged = id;
  } else if (route === "unlog") {
    const i = idea(b.id), src = cur.sources.find((x) => x.id === (i.quote && i.quote.source));
    if (!src || src.kind !== "logged") throw no(409, "Only an idea logged here can be taken back.");
    if (i.votes || (i.repeats || []).length || cur.actions.some((a) => a.idea === i.id) || cur.ideas.some((x) => x.into === i.id)) throw no(409, "This idea has votes, repeats or actions now. Park it instead.");
    cur.ideas = cur.ideas.filter((x) => x !== i); cur.sources = cur.sources.filter((x) => x !== src);
    message = `${who} took back a logged idea`;
  } else if (route === "idea") {
    const i = idea(b.id), t = line(b.text, 300);
    if (!t) throw no(400, "An idea needs a name.");
    if (t.length > 140) throw no(400, "Keep the name to 140 characters.");
    if (t === i.text) return { latest: cur, note: "unchanged" };
    i.text = t; i.hand = Object.assign({}, i.hand, { text: true });
    message = `${who} renamed an idea`;
  } else if (route === "theme") {
    if (b.action === "add") {
      const nm = line(b.name, 80); if (!nm || nm.length > 60) throw no(400, "A group needs a name of at most 60 characters.");
      if (cur.groups.some((g) => g.name.toLowerCase() === nm.toLowerCase())) throw no(409, "There is a group with that name.");
      const id = "g-" + (slugOf(nm) || "group") ; if (cur.groups.some((g) => g.id === id)) throw no(409, "There is a group with that name.");
      cur.groups.push(Object.assign({ id, name: nm, hand: true }, own)); message = `${who} added a group`;
    } else if (b.action === "rename") {
      const g = cur.groups.find((x) => x.id === b.id); if (!g) throw no(404, "That group is not here any more. Reload and try again.");
      const nm = line(b.name, 80); if (!nm || nm.length > 60) throw no(400, "A group needs a name of at most 60 characters.");
      if (cur.groups.some((x) => x.id !== g.id && x.name.toLowerCase() === nm.toLowerCase())) throw no(409, "There is a group with that name.");
      if (nm === g.name) return { latest: cur, note: "unchanged" };
      g.name = nm; g.hand = true; message = `${who} renamed a group`;
    } else if (b.action === "move") {
      const i = idea(b.idea);
      if (i.status !== "kept") throw no(409, "Only a kept idea goes in a group.");
      if (b.to && !cur.groups.some((x) => x.id === b.to)) throw no(404, "That group is not here any more. Reload and try again.");
      if ((i.group || "") === (b.to || "")) return { latest: cur, note: "unchanged" };
      if (b.to) i.group = b.to; else delete i.group;
      i.hand = Object.assign({}, i.hand, { group: true }); message = `${who} moved an idea`;
    } else throw no(400, "That is not something a group can do.");
  } else if (route === "place") {
    const i = idea(b.id);
    if (i.status !== "kept") throw no(409, "Only a kept idea goes on the board.");
    if (b.place != null && !PLACES.includes(b.place)) throw no(400, "Choose Quick wins, Big bets, Nice to have or Hard for little.");
    if ((i.place || null) === (b.place || null)) return { latest: cur, note: "unchanged" };
    if (b.place) i.place = b.place; else delete i.place;
    i.hand = Object.assign({}, i.hand, { place: true }); message = `${who} placed an idea`;
  } else if (route === "item") {
    if (b.action === "add") {
      const t = line(b.text, 300), o = line(b.owner, 120);
      if (!t || t.length > 140) throw no(400, "Say what was decided, in at most 140 characters.");
      if (!o || o.length > 80) throw no(400, "Name who does it.");
      if (b.due && (!isDay(b.due) || b.due < today())) throw no(400, "The date is today or later.");
      if (b.idea) idea(b.idea);
      cur.actions.push(Object.assign({ id: "a-" + Date.now().toString(36), text: t, owner: o, due: b.due || null, hand: true, addedBy: who }, b.idea ? { idea: b.idea } : {}, own));
      message = `${who} added an action`;
    } else {
      const a = cur.actions.find((x) => x.id === b.id); if (!a) throw no(404, "That action is not here any more. Reload and try again.");
      if (b.action === "done") { if (a.done) return { latest: cur, note: "unchanged" }; a.done = true; a.doneOn = today(); a.doneBy = who; message = `${who} ticked an action done`; }
      else if (b.action === "undone") { if (!a.done) return { latest: cur, note: "unchanged" }; delete a.done; delete a.doneOn; delete a.doneBy; message = `${who} took a tick back`; }
      else if (b.action === "remove") { cur.actions = cur.actions.filter((x) => x !== a); message = `${who} removed an action`; }
      else throw no(400, "That is not something an action can do.");
    }
  } else if (route === "session") {
    if (b.action === "start") {
      // In the person's own view the example's session is not shown, so a new one may take its place; never theirs.
      const exampleOnly = cur.session && b.over === "example" && isExample(cur) && !mine(cur.session) && !cur.session.notes.some(mine);
      if (cur.session && !exampleOnly) throw no(409, "A session is already on the board. Finish it first.");
      const t = line(b.title, 200), p = line(b.prompt, 300), m = b.minutes == null ? 5 : b.minutes, d = b.dots == null ? 3 : b.dots;
      if (!t || t.length > 100) throw no(400, "Give the session a title of at most 100 characters.");
      if (p.length > 200) throw no(400, "Keep the question to 200 characters.");
      if (!Number.isInteger(m) || m < 1 || m > 60) throw no(400, "The timer is 1 to 60 minutes.");
      if (!Number.isInteger(d) || d < 1 || d > 10) throw no(400, "Each person has 1 to 10 dots.");
      cur.session = Object.assign({ id: "session-" + Date.now().toString(36), title: t, prompt: p, phase: "writing", minutes: m, dots: d, startedAt: now, timer: { left: m * 60000, endsAt: null }, notes: [], groups: [], votes: {}, turns: 0 }, own);
      message = `${who} started a session`;
    } else {
      const s = sess();
      if (b.action === "reveal") { if (s.phase !== "writing") throw no(409, "The notes are already showing."); if (!s.notes.length) throw no(409, "Add a note first."); s.phase = "revealed"; s.timer = { left: s.timer.endsAt ? Math.max(0, Date.parse(s.timer.endsAt) - Date.now()) : s.timer.left, endsAt: null }; message = `${who} revealed the notes`; }
      else if (b.action === "vote") {
        if (s.phase !== "revealed") throw no(409, s.phase === "writing" ? "Reveal the notes first." : "Voting has started.");
        if (b.dots != null) { if (!Number.isInteger(b.dots) || b.dots < 1 || b.dots > 10) throw no(400, "Each person has 1 to 10 dots."); s.dots = b.dots; }
        delete s.proposal; s.phase = "voting"; s.votes = {}; s.turns = 0; s.turn = { placed: {}, left: s.dots }; message = `${who} started the voting`;
      } else if (b.action === "discard") {
        if (s.notes.length) throw no(409, "This session has notes. Finish it to keep them.");
        cur.session = null; message = `${who} cleared the board`;
      } else if (b.action === "finish") {
        if (s.phase === "writing") throw no(409, "Reveal the notes first.");
        // The notes become kept ideas in the backlog, with their votes and their groups, quoting the session.
        cur.sessions.push(Object.assign({ id: s.id, title: s.title, on: s.startedAt, notes: s.notes.map((n) => Object.assign({ id: n.id, text: n.text, at: n.at }, n.own ? { own: true } : {})), ideas: [] }, s.own ? { own: true } : {}));
        cur.sources.push({ id: s.id, kind: "session", title: s.title, when: s.startedAt });
        const rec = cur.sessions[cur.sessions.length - 1];
        for (const gr of s.groups) if (!cur.groups.some((g) => g.name.toLowerCase() === gr.name.toLowerCase())) { let id = "g-" + (slugOf(gr.name) || "group"); while (cur.groups.some((g) => g.id === id)) id += "-2"; cur.groups.push(Object.assign({ id, name: gr.name }, s.own || s.notes.some((n) => n.own && n.group === gr.id) ? { own: true } : {})); }
        for (const n of s.notes) {
          const gname = n.group && (s.groups.find((g) => g.id === n.group) || {}).name, g = gname && cur.groups.find((x) => x.name.toLowerCase() === gname.toLowerCase());
          const id = (s.id + "-" + n.id).slice(0, 60);
          cur.ideas.push(Object.assign({ id, text: n.text.slice(0, 140), quote: { source: s.id, words: n.text, at: n.at }, repeats: [], status: "kept", votes: s.votes[n.id] || 0, sortedOn: now, sortedBy: who, session: s.id }, g ? { group: g.id } : {}, s.own || n.own ? { own: true } : {}));
          rec.ideas.push(id);
        }
        cur.session = null; message = `${who} added the session's ideas to the backlog`;
      } else throw no(400, "That is not something a session can do.");
    }
  } else if (route === "note") {
    const s = sess();
    if (s.phase === "voting") throw no(409, "Voting has started. Notes stay as they are.");
    if (b.id) {
      const n = s.notes.find((x) => x.id === b.id); if (!n) throw no(404, "That note is not here any more. Reload and try again.");
      if (b.remove) { s.notes = s.notes.filter((x) => x !== n); if (s.proposal) for (const g of s.proposal.groups) g.notes = g.notes.filter((x) => x !== n.id); message = `${who} took a note off the board`; }
      else { const t = line(b.text, 300); if (!t) throw no(400, "A note needs words."); if (t.length > 200) throw no(400, "A note is at most 200 characters."); if (t === n.text) return { latest: cur, note: "unchanged" }; n.text = t; n.edited = true; message = `${who} edited a note`; }
    } else {
      const t = line(b.text, 300);
      if (!t) throw no(400, "A note needs words.");
      if (t.length > 200) throw no(400, "A note is at most 200 characters.");
      if (s.notes.length >= 120) throw no(409, "The board holds 120 notes.");
      s.notes.push(Object.assign({ id: "n-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), text: t, at: now }, own));
      message = s.phase === "writing" ? "A note was added, face down" : `${who} added a note`;
    }
  } else if (route === "timer") {
    const s = sess(), t = s.timer;
    if (b.action === "start") { if (t.endsAt) return { latest: cur, note: "unchanged" }; if (t.left <= 0) t.left = s.minutes * 60000; t.endsAt = new Date(Date.now() + t.left).toISOString(); message = `${who} started the timer`; }
    else if (b.action === "pause") { if (!t.endsAt) return { latest: cur, note: "unchanged" }; t.left = Math.max(0, Date.parse(t.endsAt) - Date.now()); t.endsAt = null; message = `${who} paused the timer`; }
    else if (b.action === "reset") { t.left = s.minutes * 60000; t.endsAt = null; message = `${who} reset the timer`; }
    else throw no(400, "Start, pause or reset.");
  } else if (route === "vote") {
    const s = sess();
    if (s.phase !== "voting") throw no(409, "Start the voting first.");
    if (b.action === "next") { if (!Object.keys(s.turn.placed).length) throw no(409, "Place a dot first, then pass the screen on."); s.turns += 1; s.turn = { placed: {}, left: s.dots }; message = "The next person is voting"; }
    else {
      const n = s.notes.find((x) => x.id === b.note); if (!n) throw no(404, "That note is not here any more. Reload and try again.");
      if (b.dir === 1) { if (s.turn.left <= 0) throw no(409, "No dots left. Press Next person to pass the screen on."); s.votes[n.id] = (s.votes[n.id] || 0) + 1; s.turn.placed[n.id] = (s.turn.placed[n.id] || 0) + 1; s.turn.left -= 1; }
      else if (b.dir === -1) { if (!s.turn.placed[n.id]) throw no(409, "Only a dot placed in this turn can be taken back."); s.votes[n.id] -= 1; if (!s.votes[n.id]) delete s.votes[n.id]; s.turn.placed[n.id] -= 1; if (!s.turn.placed[n.id]) delete s.turn.placed[n.id]; s.turn.left += 1; }
      else throw no(400, "A vote adds a dot or takes one back.");
      message = "A dot was placed";
    }
  } else if (route === "group") {
    const s = sess();
    if (b.action === "accept") {
      if (!s.proposal) throw no(409, "There is no proposal to accept.");
      const names = b.names && typeof b.names === "object" ? b.names : {}, only = b.only ? [String(b.only)] : null;
      for (const gr of s.proposal.groups) {
        if (only && !only.includes(gr.id)) continue;
        const nm = names[gr.id] != null ? line(names[gr.id], 80) : gr.name;
        if (!nm || nm.length > 60) throw no(400, "A group needs a name of at most 60 characters.");
        let g = s.groups.find((x) => x.name.toLowerCase() === nm.toLowerCase());
        if (!g) { let id = gr.id; while (s.groups.some((x) => x.id === id)) id += "-b"; g = { id, name: nm }; s.groups.push(g); }
        // Only which group a note sits in changes. The note's words are never touched.
        for (const nid of gr.notes) { const n = s.notes.find((x) => x.id === nid); if (n) n.group = g.id; }
      }
      s.proposal.groups = s.proposal.groups.filter((gr) => only && !only.includes(gr.id));
      if (!s.proposal.groups.length) delete s.proposal;
      message = `${who} grouped the notes`;
    } else if (b.action === "dismiss") { if (!s.proposal) return { latest: cur, note: "unchanged" }; delete s.proposal; message = `${who} set the proposed groups aside`; }
    else if (b.action === "rename") {
      const g = s.groups.find((x) => x.id === b.id); if (!g) throw no(404, "That group is not here any more. Reload and try again.");
      const nm = line(b.name, 80); if (!nm || nm.length > 60) throw no(400, "A group needs a name of at most 60 characters.");
      if (nm === g.name) return { latest: cur, note: "unchanged" };
      g.name = nm; message = `${who} renamed a group`;
    } else if (b.action === "move") {
      const n = s.notes.find((x) => x.id === b.note); if (!n) throw no(404, "That note is not here any more. Reload and try again.");
      if (b.to && !s.groups.some((x) => x.id === b.to)) throw no(404, "That group is not here any more. Reload and try again.");
      if ((n.group || "") === (b.to || "")) return { latest: cur, note: "unchanged" };
      if (b.to) n.group = b.to; else delete n.group; message = `${who} moved a note`;
    } else throw no(400, "That is not something a group can do.");
  } else throw no(404, "Not found.");
  const built = build(cur);
  if (built.problems.length) throw no(409, "That could not be saved: " + built.problems.join("; "));
  return { latest: commit(built.l), message, id: typeof logged === "string" ? logged : undefined };
}

/* ── The Idea Keeper's commands. Every one prints JSON ── */
const readArg = (v) => (v && v.startsWith("@") ? fs.readFileSync(path.resolve(v.slice(1)), "utf8") : v);
const out = (o) => console.log(JSON.stringify(o, null, 1));
const fail = (msg, more) => { out(Object.assign({ ok: false, error: msg }, more || {})); process.exitCode = 1; };
const json = (v, shape) => { try { const j = JSON.parse(readArg(v || "")); if (!j || typeof j !== "object") throw 0; return j; } catch { return fail("Give it as JSON: " + shape), null; } };
const USAGE = 'Commands: show, own ["Company name"], sources, counts, quote <source> "<words>", source @sources.json, check @ideas.json, save @ideas.json, propose @groups.json, prepare @session.json';

//   show                       the backlog (to sort, kept, parked), the actions and the session on the board
//   own ["Company name"]       the first real run: every example item goes; what the team made by hand stays
//   sources                    every source: id, kind, title, file, when
//   counts                     the numbers the page shows
//   quote <source> "<words>"   are these words word for word in that source? Writes nothing
//   source @sources.json       add where ideas came up: { sources: [{ id, kind, title, file, when, who }] }
//   check @ideas.json          would save accept it? Writes nothing
//   save @ideas.json           { ideas: [{ id, text, quote }], repeats: [{ idea, source, words }], actions: [{ id, text, owner, due, quote }] }
//   propose @groups.json       groups for the session's notes: { groups: [{ name, notes: [note ids] }] }
//   prepare @session.json      put the next session on the board from an invite: { title, prompt, minutes, dots }
export function cli(argv) {
  const [cmd, ...rest] = argv;
  let cur; try { cur = current(); } catch (e) { if (e && e.code === "damaged") return fail(e.message + " Tell the team. Do not write over it."); throw e; }
  if (cmd === "show") {
    const s = cur.session, brief = (st) => cur.ideas.filter((i) => i.status === st).map((i) => Object.assign({ id: i.id, text: i.text }, i.repeats.length ? { repeats: i.repeats.length } : {}, st === "merged" ? { into: i.into } : {}));
    return out({ ok: true, today: today(), example: isExample(cur), company: cur.company,
      // Compact, so a backlog of thousands keeps a run small: id and name for every idea, rejected ones too, for
      // spotting repeats. A repeat is linked to the idea it repeats, whatever its status.
      toSort: brief("new"), kept: brief("kept"), parked: brief("parked"), notIdeas: brief("not"), merged: brief("merged"),
      groups: cur.groups, actions: cur.actions,
      session: s ? { title: s.title, prompt: s.prompt, phase: s.phase, notes: s.phase === "writing" ? s.notes.length + " notes, hidden until the team reveals them" : s.notes.map((n) => ({ id: n.id, text: n.text, group: n.group })), groups: s.groups, proposal: s.proposal || null } : null,
      note: (isExample(cur) ? "This board is the made-up example. Run own first: it drops every example item, then add only what you found. " : "") + "Status, group, place, votes, a name under hand, a ticked or hand-written action, and every note on the board are the team's. The helper keeps them." });
  }
  // The first real run: every example item goes, so the page never mixes the example with the team's own.
  if (cmd === "own") {
    if (!isExample(cur)) return out({ ok: true, saved: false, note: "The board is already the team's own. Nothing was dropped." });
    const b = build(ownPart(cur, rest.join(" ")));
    if (b.problems.length) return fail("Nothing was dropped.", { problems: b.problems });
    commit(b.l);
    const kept = (b.l.session ? b.l.session.notes.length : 0) + b.l.ideas.length + b.l.actions.length + b.l.groups.length;
    return out({ ok: true, saved: true, kept, note: "Every example item is gone" + (kept ? ", and what the team added by hand stayed" : "") + ". Add only what you found in connected services or the team's own files." });
  }
  if (cmd === "sources") return out({ ok: true, sources: cur.sources });
  if (cmd === "counts") return out(Object.assign({ ok: true }, counts(cur), { top: topIdeas(cur).map((i) => i.id) }));
  if (cmd === "quote") { const f = findQuote({ source: rest[0], words: rest[1] }, cur); return f.problem ? fail(f.problem) : out({ ok: true, quote: "word for word", who: f.seg.who, at: f.seg.at }); }
  if (cmd === "source") {
    const inc = json(rest[0], 'source @sources.json, shaped { "sources": [...] }'); if (!inc) return;
    if (!Array.isArray(inc.sources)) return fail('Give the sources as { "sources": [...] }');
    const next = JSON.parse(JSON.stringify(cur)), kept = [];
    for (const s of inc.sources) {
      if (s && s.kind === "session") return fail("A session becomes a source when the team finishes it on the board.");
      const e = next.sources.find((x) => x.id === (s && s.id));
      if (e) { kept.push(`${e.id}: already here, left as it is`); continue; }
      if (s && s.file && !fs.existsSync(path.resolve(cabinetDir, String(s.file)))) return fail(`Source ${s.id}: there is no file "${s.file}" in this cabinet.`);
      // The same export saved twice under another name is one source: its ideas would otherwise come back as repeats.
      let body = null; try { if (s && s.file) body = fs.readFileSync(path.resolve(cabinetDir, String(s.file)), "utf8").replace(/\r/g, "").trim(); } catch { body = null; }
      const twin = body && next.sources.find((x) => x.file && (() => { try { return fs.readFileSync(path.resolve(cabinetDir, x.file), "utf8").replace(/\r/g, "").trim() === body; } catch { return false; } })());
      if (twin) { kept.push(`${s.id}: "${s.file}" is the same file as ${twin.id} ("${twin.file}"), so it was not added again`); continue; }
      next.sources.push(s);
    }
    const b = build(next);
    if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    commit(b.l);
    return out({ ok: true, saved: true, sources: b.l.sources.length, kept });
  }
  if (cmd === "check" || cmd === "save") {
    const inc = json(rest[0], cmd + " @ideas.json, shaped { ideas, repeats, actions }"); if (!inc) return;
    if (inc.session || inc.notes) return fail("The Session board's notes are the team's. Propose groups with propose @groups.json.");
    if (inc.groups || inc.votes) return fail("Groups and votes come from the team: on the Session board, and on Home.");
    if (inc.sources) return fail("Add sources with source @sources.json first.");
    const m = merge(cur, inc);
    if (m.refused.length) return fail("Nothing was saved.", { problems: m.refused });
    const b = build(m.given);
    if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    if (cmd === "save") commit(b.l);
    return out({ ok: true, saved: cmd === "save", kept: m.kept, counts: b.counts });
  }
  if (cmd === "propose") {
    const inc = json(rest[0], 'propose @groups.json, shaped { "groups": [{ "name", "notes": [ids] }] }'); if (!inc) return;
    const p = propose(cur, inc);
    if (p.problem) return fail(p.problem);
    const next = JSON.parse(JSON.stringify(cur)); next.session.proposal = p.proposal;
    const b = build(next);
    if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    commit(b.l);
    return out({ ok: true, saved: true, groups: p.proposal.groups.map((g) => ({ name: g.name, notes: g.notes.length })), note: "The team accepts, renames or sets them aside on the board." });
  }
  if (cmd === "prepare") {
    const inc = json(rest[0], "prepare @session.json, shaped { title, prompt, minutes, dots }"); if (!inc) return;
    if (cur.session) return fail("A session is already on the board. The team finishes it first.");
    try { const r = apply("session", Object.assign({ action: "start" }, inc), "Idea Keeper"); return out({ ok: true, saved: true, session: r.latest.session.title }); }
    catch (e) { return fail(e.message); }
  }
  fail(USAGE);
}
