// The Competitor Watch helper. Two doors into the same files: node watch/watch.mjs (the agent's command line) and
// watch/server/main.mjs (the page's own server, for what the person does by hand).
//
// The daily check reads each competitor's home, pricing, news and careers pages, keeps a dated copy of the text in
// captures/<competitor>/<day>-<page>.md (and a picture of the page when Chrome is on this computer), and compares it
// with the last copy. A page that changed becomes a change: the lines that went and came, with both dated copies as
// the evidence. The agent then names each change, says what it means and suggests one move, quoting the copy. On
// Mondays it reads each competitor's public reviews page the same way, searches the web for news and posts, and
// writes the weekly briefing. The checks cost nothing: no AI reads a page to fetch it.
//
// build() reads and writes nothing; commit() writes watch/data/latest.json. What the person did by hand (the answers
// about their company, a suggestion kept or skipped, what they decided about a change, a competitor added, paused or
// removed, a threat level, a note, their own numbers, a number they heard on a call, an answer they edited, a news
// item or a word from the team hidden) is kept whatever an agent run gives: the rules are in the functions below, not only in the persona.
//
//   node watch/watch.mjs                              where things stand: who is watched, changes this week
//   node watch/watch.mjs own ["<business name>"]      the first real run: drops every example item (they carry [DEMO])
//   node watch/watch.mjs intake                       the owner's answers about their company (read only here)
//   node watch/watch.mjs first                        read every company that was never read, and the owner's own website:
//                                                     finds their pages, keeps the copies, shows the lines with numbers
//   node watch/watch.mjs check [<competitor>]         read every watched competitor's pages now (paused ones wait)
//   node watch/watch.mjs reviews                      keep a dated copy of each competitor's public reviews page
//   node watch/watch.mjs changes [--new]              the changes, newest first, with their ids and lines
//   node watch/watch.mjs show <change id>             one change: every line that went and came, and both copies
//   node watch/watch.mjs track "<name>" <website> [--prices <url>] [--offers <url>] [--careers <url>] [--reviews <url>]
//   node watch/watch.mjs copy <competitor|you> <url>  keep a dated copy of one more public page, to quote a number from
//   node watch/watch.mjs suggestions                  the suggested competitors and what the owner chose
//   node watch/watch.mjs read @notes.json             what the agent read: { business, suggestions, competitors,
//                                                     changes, prices, facts, numbers, reviews, news, files, mentions }
//   node watch/watch.mjs words "<file>" @words.txt   the words of a file the owner added, when the helper could not read them
//   node watch/watch.mjs app <app id> "<title>" @words.txt   the owner's own price list or product page, from an app they added
//   node watch/watch.mjs brief @briefing.json         the weekly briefing: { week, headline, moves: [{ change, sowhat }], reviews, news, todo }
//   node watch/watch.mjs briefing [YYYY-MM-DD]        a briefing as plain text, for an email
//   node watch/watch.mjs prices                       every price and company number side by side, with where each was read
//
// Every name for a change, every competitor price, number and review is backed by a quote. The quote must be
// found, word for word, in a dated copy of that competitor's page, or the helper refuses it. No line the owner reads
// may promise a refund, money back or a guarantee: the helper refuses that wording too.
import fs from "node:fs";
import path from "node:path";
import { wordsIn, FILE_TYPES } from "./files.mjs";
import { parsePrice, tidyPrices, unitOf } from "./price.mjs";
import os from "node:os";
import net from "node:net";
import dns from "node:dns/promises";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

// The server runs from a read-only copy of this code, so the host names the app folder in the data tree.
const fromEnv = process.env.CABINET_APP_DIR;
const appDir = fromEnv && path.isAbsolute(fromEnv) ? fromEnv : path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const root = path.dirname(appDir);
const dataDir = path.join(appDir, "data");
const capturesDir = path.join(root, "captures");
const LATEST = path.join(dataDir, "latest.json");

export class Refused extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const no = (code, msg) => { throw new Refused(code, msg); };
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const rel = (abs) => path.relative(root, abs).split(path.sep).join("/");
const pad = (n) => String(n).padStart(2, "0");
function today(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
function now() { return new Date().toISOString(); }
// One line of plain text, with no dash used as a sentence break.
const line = (v, max = 300) => String(v == null ? "" : v).replace(/\s+/g, " ").replace(/\s[\u2013\u2014-]\s/g, ", ").replace(/[\u2013\u2014]/g, ", ").trim().slice(0, max);
// A sentence the owner reads: too long, it ends at its last whole sentence, or at a whole word with "…". Never half way.
const whole = (v, max) => {
  const t = line(v, 5000); if (t.length <= max) return t;
  const head = t.slice(0, max), end = Math.max(...[...head.matchAll(/[.!?](?=\s)/g)].map((m) => m.index), -1);
  return end > max * .3 ? head.slice(0, end + 1) : t.slice(0, max - 1).replace(/\s+\S*$/, "").replace(/[,;:]$/, "") + "…";
};
// A company's id, and the name of its folder. A name the plain letters cannot hold (Яндекс, C++) or that means something else
// here ("you") gets a few letters of its own, so two companies never share one.
const slug = (s) => {
  const t = String(s).replace(/^\[demo\]\s*/i, "").replace(/\s*\[demo\]$/i, "").trim().toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").replace(/&/g, " and "), full = t.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), id = full.slice(0, 40).replace(/-$/, "");
  return /[^a-z0-9\s.,'’"()!?:;/|_-]/.test(t) || full.length > 40 || !id || id === "you" || id in {} ? `${id || "company"}-${hash(t).slice(0, 5)}` : id;
};
const DAY = /^(\d{4})-(\d\d)-(\d\d)$/;
const isDay = (s) => { const m = DAY.exec(String(s || "")); if (!m) return false; const d = new Date(+m[1], m[2] - 1, +m[3]); return d.getDate() === +m[3] && d.getMonth() === m[2] - 1; };
const addDays = (s, n) => { const [y, m, d] = s.split("-").map(Number); return today(new Date(y, m - 1, d + n, 12)); };

const only = (o) => Object.assign(Object.create(null), o); // no word but these: "constructor" is not one of them
const PAGES = { home: "Home page", prices: "Pricing page", offers: "News page", careers: "Careers page", reviews: "Reviews page", source: "Other page" };
const DAILY = ["home", "prices", "offers", "careers"]; // the pages the daily check reads; reviews are read on Mondays
const EXTRA = ["prices", "offers", "careers", "reviews"];
const KINDS = only({ price: "Price", offer: "Offer", product: "Product", jobs: "Hiring", growth: "Growth", funding: "Funding", message: "Message", hours: "Hours", news: "News", other: "Other" });
const INTAKE = { name: "What is your company called?", site: "Your website", sell: "What do you sell?", buyers: "Who buys it?", known: "Who do buyers choose instead of you?" };
/** What some companies publish about themselves. Shown on that company's own sheet, only when it was found. */
const NUMBERS = only({ customers: "Customers", people: "Employees", jobs: "Open jobs" });
const THREATS = only({ active: "Active threat", watch: "Monitoring", low: "Low priority" });
// What the owner decided about a change. A wrong one is taken out: not counted, not in the briefing.
const STATUS = ["new", "answered", "matched", "held", "left", "wrong"];
// About their people, money or size: something for the team to know, never something to say to a buyer.
const TEAM_ONLY = ["jobs", "funding", "growth"];
const MARKS = ["act", "good", "know"]; // worth acting on, good for the owner, good to know
const PARTS = ["prices", "product", "company", "reviews", "news"]; // what the owner wants in the briefing
const KEEP_DAYS = 35, MAX_OPEN = 8, MAX_FACTS = 8;
export const MAX_FILE = 15 * 1024 * 1024;

// No promise of money in anything the owner reads or sends: a suggested move, a so-what, a briefing.
const MONEY = /\b(refunds?|refunded|refunding|money[- ]?back|reimburs\w*|guarantee[ds]?|guaranteeing|cash[- ]?back|compensat\w*|store credit|pay (you|them) back|we('| wi)ll pay)\b/i;
function noMoney(text, where) { if (MONEY.test(text)) no(400, `${where}: no money promises. Leave out refunds, money back and guarantees.`); return text; }

// The example as the page shows it (moved forward in whole weeks, so its last check is this week, and nothing later
// than now), marked sample: a change the person makes on it first saves it whole.
function exampleNow() {
  let t; try { t = fs.readFileSync(path.join(dataDir, "EXAMPLE-latest.json"), "utf8"); } catch { return null; }
  const at = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d, 12); };
  const last = (t.match(/\d{4}-\d\d-\d\d/g) || []).sort().pop(), weeks = last ? Math.max(0, Math.floor((at(today()) - at(last)) / 864e5 / 7)) : 0, nowMs = Date.now();
  if (weeks) t = t.replace(/(\d{4})-(\d\d)-(\d\d)/g, (m, y, mo, d) => today(new Date(+y, mo - 1, +d + weeks * 7, 12)));
  t = t.replace(/"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z)"/g, (m, iso) => (Date.parse(iso) > nowMs ? `"${new Date(nowMs - 60000).toISOString()}"` : m));
  return Object.assign(JSON.parse(t), { sample: true });
}
/** The watch on disk. With no file yet: an empty watch, or with example, the example the page shows. */
export function current(example) {
  const base = { schema: 2, business: null, intake: null, suggestions: [], competitors: [], checks: [], changes: [], prices: [], facts: [], files: [], mentions: [], numbers: {}, reviews: {}, news: [], briefings: [], prefs: {}, last: {} };
  let l;
  try { l = JSON.parse(fs.readFileSync(LATEST, "utf8")); }
  catch (error) {
    if (error.code === "ENOENT") { l = example && exampleNow(); if (!l) return base; }
    else no(409, "Can't read the saved watchlist. Restore a readable copy before saving changes.");
  }
  if (!l || !Array.isArray(l.competitors)
      || ["suggestions", "checks", "changes", "prices", "facts", "files", "mentions", "news", "briefings"].some(key => l[key] != null && !Array.isArray(l[key]))
      || ["last", "reviews", "numbers", "prefs"].some(key => l[key] != null && (typeof l[key] !== "object" || Array.isArray(l[key])))) {
    no(409, "The saved watchlist has an invalid format. Restore a valid copy before saving changes.");
  }
  for (const k of Object.keys(base)) if (l[k] == null) l[k] = base[k];
  tidyPrices(l.prices);
  return l;
}
/** The apps the owner added on the page with "Add a connection". Only these are read. */
function addedApps() {
  const v = (readJson(path.join(appDir, ".data", "shared.json")) || {}).addedApps;
  return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
}
function appOf(v) {
  const id = line(v, 60); if (!addedApps().includes(id)) no(403, `"${id}" is not an app the owner added on the page. Read only: ${addedApps().join(", ") || "none"}.`);
  return id;
}
const hasIntake = (l) => !!(l.intake && Object.keys(INTAKE).some((k) => l.intake[k]));
/** The made-up example: its files carry [DEMO] in the business's or a competitor's name. */
export const isExample = (l) => [l.business && l.business.name, ...(l.competitors || []).map((c) => c.name), ...(l.suggestions || []).map((s) => s.name)].some((n) => /\[DEMO\]/.test(n || ""));
/** Without the example's items. The owner's own records stay when a watch holds both; null when there is nothing to drop. */
function ownWatch(data, example) {
  const tagged = value => typeof value === "string" && /\[DEMO\]/i.test(value);
  const competitors = (data.competitors || []).filter(c => !tagged(c.name));
  const demoIds = new Set((data.competitors || []).filter(c => tagged(c.name)).map(c => c.id));
  const suggestions = (data.suggestions || []).filter(s => !tagged(s.name));
  if (!demoIds.size && suggestions.length === (data.suggestions || []).length && !tagged(data.business?.name)) return null;
  const keep = row => !demoIds.has(row.competitor);
  const entries = (dict, allowed) => Object.fromEntries(Object.entries(dict || {}).filter(([key]) => allowed(key)));
  // While the business is still the example, what stands on its own side and nobody typed in is the example's too.
  const ours = mine => mine && !tagged(mine.by) && (mine.by || !tagged(data.business?.name)) ? mine : null;
  const live = rows => (rows || []).map(row => {
    const theirs = entries(row.theirs, id => !demoIds.has(id));
    const mine = ours(row.mine);
    if (!mine && !Object.keys(theirs).length && (!row.addedBy || tagged(row.addedBy))) return null;
    const result = { ...row, theirs };
    if (!mine) delete result.mine;
    return result;
  }).filter(Boolean);
  const prices = live(data.prices), facts = live(data.facts);
  const examples = new Set((example.briefings || []).map(b => b.headline));
  const numbers = {};
  for (const [key, row] of Object.entries(data.numbers || {})) {
    const theirs = entries(row.theirs, id => !demoIds.has(id)), mine = ours(row.mine);
    if (mine || Object.keys(theirs).length) numbers[key] = mine ? { theirs, mine } : { theirs };
  }
  const own = { ...data, numbers, business: tagged(data.business?.name) ? null : data.business,
    intake: tagged(data.intake?.by) ? null : data.intake, competitors, suggestions, prices, facts,
    files: (data.files || []).filter(f => !tagged(f.by)),
    checks: (data.checks || []).filter(keep), changes: (data.changes || []).filter(keep), news: (data.news || []).filter(keep), mentions: (data.mentions || []).filter(keep),
    reviews: entries(data.reviews, id => !demoIds.has(id) && !(id === "you" && tagged(data.business?.name))), last: entries(data.last, key => !demoIds.has(key.split("/")[0]) && !(key === "you/reviews" && tagged(data.business?.name))),
    briefings: (data.briefings || []).filter(b => !examples.has(b.headline)) };
  delete own.totals; delete own.sample;
  return own;
}
/** The first real run: every example item goes, so the page never mixes the example with the owner's own. */
export function dropExample(l, name) {
  const own = ownWatch(l, readJson(path.join(dataDir, "EXAMPLE-latest.json")) || {});
  if (own) Object.assign(l, own);
  delete l.sample;
  const n = line(name || "", 80).replace(/\[DEMO\]/gi, "").trim();
  if (n) l.business = { name: n };
  return l;
}

// ---- Web pages as text ----
// Deliberately plain (no browser, no AI): enough to see that "$65" became "$75", not to draw the page.
const NAMED = { nbsp: " ", amp: "&", lt: "<", gt: ">", apos: "'", rsquo: "'", lsquo: "'", quot: '"', ldquo: '"', rdquo: '"', middot: "·", bull: "·", euro: "€", pound: "£", yen: "¥", cent: "¢", mdash: "—", ndash: "–", hellip: "…", copy: "©", reg: "®", trade: "™", times: "×", eacute: "é", egrave: "è", ecirc: "ê", agrave: "à", aacute: "á", ccedil: "ç", ntilde: "ñ", ouml: "ö", uuml: "ü", auml: "ä", szlig: "ß", oslash: "ø", aring: "å", iacute: "í", oacute: "ó", uacute: "ú" };
const decode = (t) => t.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|([a-z]{2,8}));/gi, (m, x, d, n) => {
  if (n) return Object.hasOwn(NAMED, n) ? NAMED[n] : Object.hasOwn(NAMED, n.toLowerCase()) ? (n[0] < "a" ? NAMED[n.toLowerCase()].toUpperCase() : NAMED[n.toLowerCase()]) : m;
  const c = x ? parseInt(x, 16) : +d; return c > 0 && c <= 0x10ffff && !(c >= 0xd800 && c <= 0xdfff) ? String.fromCodePoint(c) : m;
});
// Everything between two marks goes. One walk over the text, so a page with thousands of open tags cannot stall the check.
function without(t, open, close) {
  const low = t.toLowerCase(); let out = "", at = 0;
  for (;;) { const a = low.indexOf(open, at); if (a < 0) return out + t.slice(at); const b = low.indexOf(close, a + open.length); if (b < 0) return out + t.slice(at, a); out += t.slice(at, a) + " "; at = b + close.length; }
}
const MAX_TEXT = 3e6, MAX_LINES = 5000;
// Letters nobody sees, which some site builders leave inside words: "Pric\u200bing".
const unseen = (t) => t.replace(/[\u200B\u2060\uFEFF\u00AD]/g, "");
function htmlToText(html) {
  let t = String(html).slice(0, MAX_TEXT); for (const x of ["script", "style", "noscript"]) t = without(t, "<" + x, `</${x}>`);
  return unseen(decode(without(t, "<!--", "-->")
    .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h[1-6]|section|article|tr|td|th|header|footer|nav|ul|ol|table|main|blockquote)>/gi, "\n")
    .replace(/<[^<>]+>/g, " ")))
    .split("\n").map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean).slice(0, MAX_LINES).join("\n");
}
// These anti-spam fields rotate their labels even when the public page stays the same.
// Nor is it a change when only the spacing or a mark's coding moved, when "2 months ago" became 3, or when a news page counts one more like.
const AGO = /^(posted |updated )?(\d+|an?|one) (second|minute|hour|day|week|month|year)s? ago$/i, TALLY = /^\d[\d,.]*\s?[km]?( (likes?|views?|repl(y|ies)|comments?|votes?))?$/i;
const COUNTED = /^(?!.*\b(version|release|build|v\d))[^\d]{3,40}\s(?!20\d\d$)\d{3,6}$/i; // a topic with its number of posts: "Admin and settings 168"
const comparisonText = (text, page) => unseen(decode(text.replace(/^[^\n]*\nThis field is for validation purposes and should be left unchanged\.?$/gim, "")))
  .split("\n").map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x && !AGO.test(x) && !(page === "offers" && TALLY.test(x))).map((x) => page === "offers" && COUNTED.test(x) ? x.replace(/\s\d+$/, "") : x).join("\n");
const hash = (s) => createHash("sha256").update(s).digest("hex").slice(0, 16);

// Line by line, the lines that went and the lines that came. Pages here are a few hundred lines, 5,000 at most.
function diffLines(before, after) {
  let a = before.split("\n").filter(Boolean), b = after.split("\n").filter(Boolean), n = 0, m = 0; // what is the same at both ends is left out first
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  while (m < a.length - n && m < b.length - n && a[a.length - 1 - m] === b[b.length - 1 - m]) m++;
  a = a.slice(n, a.length - m); b = b.slice(n, b.length - m);
  const t = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) t[i][j] = a[i - 1] === b[j - 1] ? t[i - 1][j - 1] + 1 : Math.max(t[i - 1][j], t[i][j - 1]);
  const added = [], removed = [];
  let i = a.length, j = b.length;
  while (i > 0 && j > 0) {
    if (a[i - 1] === b[j - 1]) { i--; j--; } else if (t[i - 1][j] >= t[i][j - 1]) removed.unshift(a[--i]); else added.unshift(b[--j]);
  }
  while (i > 0) removed.unshift(a[--i]);
  while (j > 0) added.unshift(b[--j]);
  return { added, removed };
}

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36";
// Only public pages are read: an address on this computer or its own network is refused, also when a public page sends
// the check there, and a page over the size cap is not kept in memory.
const MAX_PAGE = 10 * 1024 * 1024, HOPS = 5;
const PRIVATE = new net.BlockList();
for (const [ip, bits] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16], ["224.0.0.0", 3]]) PRIVATE.addSubnet(ip, bits, "ipv4");
for (const [ip, bits] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10], ["ff00::", 8], ["64:ff9b::", 96]]) PRIVATE.addSubnet(ip, bits, "ipv6");
const isPrivate = (ip) => PRIVATE.check(ip, net.isIPv6(ip) ? "ipv6" : "ipv4");
const hostOf = (u) => u.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
const isLocal = (u) => { const h = hostOf(u); return net.isIP(h) ? isPrivate(h) : !h.includes(".") || /\.(localhost|local|internal)$/.test(h); };
const leadsInside = async (u) => isLocal(u) || (!net.isIP(hostOf(u)) && (await dns.lookup(hostOf(u), { all: true })).some((x) => isPrivate(x.address)));
async function textOf(res) {
  let size = 0; const parts = [];
  for await (const part of res.body || []) { size += part.length; if (size > MAX_PAGE) return null; parts.push(part); }
  // The letters the page says it is written in, or else UTF-8.
  const all = Buffer.concat(parts), said = /charset=["']?([\w-]+)/i.exec(res.headers.get("content-type") || "") || /<meta[^<>]{0,200}charset=["']?([\w-]+)/i.exec(all.subarray(0, 4096).toString("latin1"));
  try { return new TextDecoder(said ? said[1] : "utf-8").decode(all); } catch { return new TextDecoder().decode(all); }
}
async function fetchPage(url) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 15000);
  try {
    let u = new URL(url);
    for (let hop = 0; hop <= HOPS; hop++) {
      if (!/^https?:$/.test(u.protocol) || await leadsInside(u)) return { ok: false, reason: "its address is not on the public web" };
      const res = await fetch(u, { signal: ctl.signal, headers: { "user-agent": UA, accept: "text/html,*/*" }, redirect: "manual" });
      const to = res.status >= 300 && res.status < 400 && res.headers.get("location");
      if (to) { await res.body?.cancel(); u = new URL(to, u); continue; }
      if (!res.ok) { await res.body?.cancel(); return { ok: false, reason: res.status === 403 || res.status === 429 ? "the site turned the check away" : `the site answered ${res.status}` }; }
      const html = await textOf(res);
      return html == null ? { ok: false, reason: "the page is too big to read" } : { ok: true, html, url: u.href }; // where it really is: a company that moved sends the check on
    }
    return { ok: false, reason: "the site kept sending the check to another address" };
  } catch (e) {
    return { ok: false, reason: e && e.name === "AbortError" ? "the site took too long" : "the site could not be reached" };
  } finally { clearTimeout(timer); }
}

// A picture of the page, with the Chrome already on this computer. None found is said, never hidden.
const CHROMES = {
  darwin: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"],
  linux: ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium"],
  win32: ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"],
};
function findChrome() {
  const o = process.env.CABINET_CHROME_PATH;
  if (o === "none") return null;
  if (o && fs.existsSync(o)) return o;
  return (CHROMES[process.platform] || []).find((p) => fs.existsSync(p)) || null;
}
// The picture is drawn from the very page that was read (its own pictures and styles still come from its site), so
// the text and the picture are one reading, never two. None of its code runs: JavaScript is off in the profile Chrome
// opens (its --blink-settings switch would stop the picture too), and the page's own policy stops scripts and frames.
const NO_CODE = `<!doctype html><meta http-equiv="Content-Security-Policy" content="script-src 'none'; frame-src 'none'; object-src 'none'">`;
function picture(chrome, page, url, out) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "watch-pic-")), file = path.join(tmp, "page.html"), prefs = path.join(tmp, "profile", "Default");
  fs.writeFileSync(file, `${NO_CODE}<base href="${String(url).replace(/"/g, "%22")}">${page}`);
  fs.mkdirSync(prefs, { recursive: true }); fs.writeFileSync(path.join(prefs, "Preferences"), JSON.stringify({ profile: { default_content_setting_values: { javascript: 2 } } }));
  return new Promise((resolve) => {
    execFile(chrome, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check", `--user-data-dir=${path.join(tmp, "profile")}`, "--window-size=1280,1000", `--screenshot=${out}`, "file://" + file], { timeout: 45000 }, () => {
      fs.rmSync(tmp, { recursive: true, force: true }); resolve(fs.existsSync(out));
    });
  });
}

// ---- Captures: the dated copies ----
function capturePath(id, day, page, ext = "md") { return path.join(capturesDir, id, `${day}-${page}.${ext}`); }
function captureBody(relPath) {
  const r = safeRel(relPath); if (!r || !r.startsWith("captures/")) return null;
  try { const t = fs.readFileSync(path.join(root, r), "utf8"); const m = /^---\n[\s\S]*?\n---\n/.exec(t); return m ? t.slice(m[0].length) : t; } catch { return null; }
}
function safeRel(p) {
  const r = path.posix.normalize(String(p || "").replace(/\\/g, "/")).replace(/^\/+/, "");
  return !r || r.startsWith("..") || r.split("/").some((x) => x.startsWith(".")) ? null : r;
}
function cited(l, file) {
  return [l.prices, l.facts, l.numbers, l.reviews, l.news].some(rows => JSON.stringify(rows).includes(JSON.stringify(file)));
}
function writeCopy(l, c, day, page, url, at, text) {
  let file = capturePath(c.id, day, page);
  if (cited(l, rel(file)) && captureBody(rel(file))?.trimEnd() !== text.trimEnd()) {
    file = capturePath(c.id, day, hash(text) + "-" + page);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `---\ncompetitor: ${c.name}\npage: ${PAGES[page] || page}\nurl: ${url}\ncaptured: ${at}\n---\n${text}\n`);
  return file;
}

// Many companies show two or more versions of a page at random, to test which one sells. So a page that looks changed is
// read five times more, and only what is the same in every reading is a change. On a page with several versions a price
// that was replaced is reported at once; anything smaller must still be there the next day. The versions are remembered
// for a week: when a test ends and one version stays, that is a change after all.
const AGAIN = 5, VERSION_DAYS = 7, AMOUNT = /[$€£¥₪]\s?\d|\d\s?[€£¥₪]/;
async function others(url, page) {
  const out = [];
  for (let i = 0; i < AGAIN; i++) { const got = await fetchPage(url); if (!got.ok) continue; const t = comparisonText(htmlToText(got.html), page); if (!emptyPage(t)) out.push(t); }
  return out;
}
// A page that opens but holds nothing, or only asks "are you a person", was not read.
const PUZZLE = /just a moment|checking your browser|verify (that )?you are (a )?human|are you a robot|enable javascript and cookies|attention required|access denied|unusual traffic/i;
const emptyPage = (text, was) => !text ? "the page came back empty" : text.length < 1500 && PUZZLE.test(text) ? "the site asked the check to prove it is a person" : was && was.length > 600 && text.length < was.length * .05 ? "almost nothing of the page came back" : null;
const linesOf = (t) => new Set(t.split("\n"));

/**
 * The daily check. For each watched competitor, reads its home, prices and offers pages, keeps a dated copy when the
 * page is new or changed, and records a change with the lines that went and came. A page that could not be opened is
 * kept as such, with the reason. Run twice on one day, it replaces that day's reading of a page, never adds a second.
 */
async function check(l, { only = null, pictures = true } = {}) {
  const day = today();
  if (only && !l.competitors.some((c) => c.id === only && !c.removed)) no(404, `${only} is not watched. Run node watch/watch.mjs for the names.`);
  const chrome = pictures ? findChrome() : null, at = now(), out = { day, competitors: 0, pages: 0, changed: [], first: 0, blocked: [], pictures: !!chrome };
  for (const c of l.competitors) {
    if (only ? c.id !== only : c.paused || c.removed) continue;
    out.competitors++;
    const html = {};
    for (const page of DAILY) {
      const url = c.pages && c.pages[page];
      if (!url) continue;
      out.pages++;
      const got = await fetchPage(url);
      const key = `${c.id}/${page}`;
      l.checks = l.checks.filter((k) => !(k.day === day && k.competitor === c.id && k.page === page));
      const before = l.last[key], text = got.ok ? htmlToText(got.html) : "", reason = got.ok && emptyPage(text, before && captureBody(before.path)); if (reason) Object.assign(got, { ok: false, reason });
      if (!got.ok) { l.checks.push({ day, at, competitor: c.id, page, url, result: "blocked", reason: got.reason }); out.blocked.push(`${line(c.name)} ${PAGES[page]}: ${got.reason}`); continue; }
      html[page] = { url: got.url, html: got.html };
      const comparable = comparisonText(text, page), h = hash(comparable);
      // The copy kept earlier today is the one replaced; the one to compare with is the one before it.
      // A copy that is gone from this computer leaves nothing to compare with, so the page is read as new.
      const last = before && before.day === day ? before.prev || null : before || null, prev = last && (last.hash === h || captureBody(last.path) != null) ? last : null;
      const previousText = prev && prev.hash !== h ? captureBody(prev.path) : null;
      let same = prev && (prev.hash === h || (previousText != null && comparisonText(previousText, page) === comparable)), d = null, versions = {};
      if (prev && !same) {
        for (const [k, seen] of Object.entries(prev.versions || {})) if (seen > addDays(day, -VERSION_DAYS)) versions[k] = seen;
        if (versions[h]) same = true;
        else {
          const more = await others(url, page), sets = more.map(linesOf);
          d = diffLines(comparisonText(previousText || "", page), comparable);
          d.added = d.added.filter((x) => sets.every((t) => t.has(x))); d.removed = d.removed.filter((x) => !sets.some((t) => t.has(x)));
          // Words that only moved on the page were there before. A line with a number in it always counts.
          const moved = (x, text) => !/\d/.test(x) && x.split(" ").length > 2 && plain(text).includes(plain(x)), old = comparisonText(previousText || "", page);
          d.added = d.added.filter((x) => !moved(x, old)); d.removed = d.removed.filter((x) => !moved(x, comparable));
          const mixed = more.some((t) => hash(t) !== h);
          const none = !d.added.length && !d.removed.length, price = d.added.some((x) => AMOUNT.test(x)) && d.removed.some((x) => AMOUNT.test(x));
          same = none || (mixed && (!price && !(prev.waiting && prev.waiting < day)));
          if (mixed && (none || !same)) for (const t of [comparable, ...more]) versions[hash(t)] = day;
          if (same && !none) prev.waiting = prev.waiting || day; else delete prev.waiting;
        }
        if (same) prev.versions = versions;
      } else if (same) delete prev.waiting;
      if (same) {
        // A reverted change can still be the dated source for a price or a review.
        if (before && before.day === day && !cited(l, before.path)) {
          fs.rmSync(path.join(root, before.path), { force: true });
          fs.rmSync(path.join(root, before.path.replace(/\.md$/, ".png")), { force: true });
        }
        l.last[key] = prev;
        l.changes = l.changes.filter((x) => x.id !== `${key}/${day}`);
        l.checks.push({ day, at, competitor: c.id, page, url, result: "same", since: prev.day });
        continue;
      }
      const file = writeCopy(l, c, day, page, url, at, text);
      const shot = chrome && prev ? await picture(chrome, got.html, url, file.replace(/\.md$/, ".png")) : false;
      l.last[key] = { day, hash: h, path: rel(file) };
      if (prev && Object.keys(versions).length) l.last[key].versions = versions;
      if (prev) l.last[key].prev = { day: prev.day, hash: prev.hash, path: prev.path, ...(prev.versions && { versions: prev.versions }), ...(prev.waiting && { waiting: prev.waiting }) };
      if (!prev) { l.checks.push({ day, at, competitor: c.id, page, url, result: "first", capture: rel(file) }); out.first++; continue; }
      const id = `${key}/${day}`, was = l.changes.find((x) => x.id === id) || {};
      const change = { id, competitor: c.id, page, url, day, at, before: prev.path, beforeDay: prev.day, after: rel(file), added: d.added.slice(0, 40), removed: d.removed.slice(0, 40), addedCount: d.added.length, removedCount: d.removed.length, picture: shot ? rel(file.replace(/\.md$/, ".png")) : null, status: "new" };
      if (was.id) keepByHand(was, change);
      if (was.quote && (quoteIn(text, was.quote) || quoteIn(previousText, was.quote)) && JSON.stringify(d.added.slice(0, 40)) === JSON.stringify(was.added) && JSON.stringify(d.removed.slice(0, 40)) === JSON.stringify(was.removed)) {
        for (const k of ["title", "kind", "weight", "sowhat", "next", "quote", "readAt", "mark", "from", "to", "item", "number", "draft"]) if (was[k] != null) change[k] = was[k];
      }
      l.changes = l.changes.filter((x) => x.id !== id).concat(change);
      l.checks.push({ day, at, competitor: c.id, page, url, result: "changed", change: id, capture: rel(file) });
      out.changed.push(id);
    }
    if (!c.past && (html.home || html.offers)) { await readPast(l, c, html.home, html.offers); c.past = day; }
  }
  // Old readings go after five weeks; changes and their copies stay.
  const cut = addDays(today(), -KEEP_DAYS);
  const first = l.checks.map((k) => k.day).sort()[0]; // the first day stays, the page says since when it watches
  l.checks = l.checks.filter((k) => k.day >= cut || k.day === first).sort((a, b) => (a.day + a.competitor + a.page < b.day + b.competitor + b.page ? -1 : 1));
  return out;
}

// ---- The first read ----
// The pages of a company, from the links on its own home page. A guess is kept only when the page opens.
const FIND = { prices: /\/((product-|our-)?pricing(-(and-)?plans)?|plans|prices|plans-(and-)?pricing)(\/|$|\?|\.)/i, careers: /\/(careers?|jobs|join-us|work-with-us)(\/|$|\?|\.)/i, offers: /\/(changelog|whats-new|what-is-new|releases|updates|newsroom|news|press|blog)(\/|$|\?|\.)/i };
// The page that says what is new in the product says more than a blog or a press page, so it wins when both are linked.
const UPDATES = /\/(changelog|whats-new|what-is-new|release-notes|releases|updates)(\/|$|\?|\.)/i;
const site = (h) => { const p = h.replace(/^www\./, "").split("."); return p.slice(p.length > 2 && /^(co|com|org|net|ac|gov|edu)$/.test(p[p.length - 2]) ? -3 : -2).join("."); }; // northfield.co.uk is a company, co.uk is not
function linksIn(html, base) {
  const out = {}, home = new URL(base);
  for (const m of String(html).matchAll(/<a\b[^>]*\bhref=["']([^"'#]+)/gi)) {
    let u; try { u = new URL(m[1].replace(/&amp;/g, "&"), base); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || site(u.hostname) !== site(home.hostname)) continue;
    const best = (a, b) => (UPDATES.test(a.pathname) !== UPDATES.test(b)) ? UPDATES.test(a.pathname) : a.href.length < b.length;
    u.search = ""; for (const [k, re] of Object.entries(FIND)) if (re.test(u.pathname) && (!out[k] || best(u, out[k]))) out[k] = u.href;
  }
  return out;
}

// ---- What they did just before the watch began ----
// A watch that starts today has nothing to compare with yet. Most companies date their own news, so the newest of it is
// read once, from the feed their news page links to, or from the dates written on the page. Their own headline, day and
// link: nothing here is guessed, and no AI reads it.
const PAST_DAYS = 60, PAST_MAX = 5;
const bare = (s) => line(decode(htmlToText(String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1"))).replace(/^v?\d+(\.\d+)+:\s+/i, ""), 300);
const dayOf = (s) => { const t = Date.parse(String(s || "").trim()); return isNaN(t) ? null : new Date(t).toISOString().slice(0, 10); };
function feedItems(xml) {
  const parts = String(xml).slice(0, MAX_TEXT).split(/<\/(?:item|entry)>/i).slice(0, 200).map((x) => x.slice(Math.max(x.lastIndexOf("<item"), x.lastIndexOf("<entry")))).filter((x) => /^<(item|entry)\b/.test(x));
  return parts.map((x) => {
    const t = x.replace(/<(description|content:encoded|content|summary)\b[\s\S]*?<\/\1>/gi, ""), of = (k) => (new RegExp(`<${k}\\b[^>]*>([\\s\\S]*?)</${k}>`, "i").exec(t) || [])[1];
    return { title: bare(of("title")), url: bare(of("link")) || ((/<link\b[^>]*\bhref=["']([^"']+)/i.exec(t) || [])[1] || "").replace(/&amp;/g, "&"), date: dayOf(bare(of("pubDate") || of("published") || of("dc:date") || of("updated"))) };
  });
}
const DATED = /^((jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,2},? \d{4}|\d{1,2} (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{4}|\d{4}-\d\d-\d\d)$/i;
function datedLines(text, url) {
  const L = text.split("\n");
  return L.flatMap((x, n) => DATED.test(x) && L[n + 1] && !DATED.test(L[n + 1]) && /\S\s+\S/.test(L[n + 1]) && L[n + 1].length <= 120 ? [{ title: bare(L[n + 1]), url, date: dayOf(isDay(x) ? x : x + " UTC") }] : []);
}
// Lessons for buyers, and the words on a link, are not news about the company.
const LESSON = /^(?:(read|learn|see|find out|show) more\b.{0,3}$|(the |an? )?(\w+ ){0,2}guide to|how (to|do|does|can|much|many)\b|what (is|are|does)\b(?! new)|why (you|your|is|are|do)\b|\d+ (\w+ ){0,3}(ways|tips|steps|ideas|examples|reasons|questions|mistakes)\b)/i;
async function readPast(l, c, home, news) {
  const own = (u, base) => { try { const x = new URL(u, base); return /^https?:$/.test(x.protocol) && site(x.hostname) === site(new URL(base).hostname) ? x.href : null; } catch { return null; } };
  const linked = [home, news].map((p) => p && linksIn(p.html, p.url).offers).find((u) => u && UPDATES.test(u)), pages = [];
  if (news && UPDATES.test(new URL(news.url).pathname)) pages.push(news);
  else { if (linked) { const got = await fetchPage(linked); if (got.ok) pages.push({ url: got.url, html: got.html }); } if (news) pages.push(news); }
  const start = c.addedAt ? today(new Date(c.addedAt)) : today(), from = addDays(start, -PAST_DAYS);
  for (const p of pages) {
    const at = new URL(p.url).pathname; if (/\/blog(\/|$)/i.test(at) && !UPDATES.test(at)) continue; // advice for buyers, mostly: Competitor Scout picks what is news there
    const tag = [...p.html.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]).find((x) => /application\/(rss|atom)\+xml/i.test(x)), href = tag && (/\bhref=["']([^"']+)/i.exec(tag) || [])[1];
    const feed = href && own(href.replace(/&amp;/g, "&"), p.url), got = feed ? await fetchPage(feed) : null;
    let items = got && got.ok ? feedItems(got.html) : []; if (!items.length) items = datedLines(htmlToText(p.html), p.url);
    const seen = new Set(); items = items.filter((x) => !LESSON.test(x.title || ""));
    items = items.map((x) => ({ ...x, title: whole(x.title, 120), url: /^https?:\/\//i.test(x.url) ? x.url : own(x.url, p.url) })).filter((x) => x.title && x.url && x.date && x.date >= from && x.date <= start && !seen.has(x.title) && seen.add(x.title)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, PAST_MAX);
    if (!items.length) continue;
    // Items read from a page itself share its address, so the headline is part of their name.
    for (const x of items) { const id = hash(x.url === p.url ? x.url + x.title : x.url); if (!l.news.some((y) => y.id === id)) l.news.push({ id, competitor: c.id, title: x.title, url: x.url, date: x.date, kind: "news", found: today(), before: true }); }
    sortNews(l); return;
  }
}
const sortNews = (l) => l.news.sort((a, b) => (a.date === b.date ? (a.id < b.id ? -1 : 1) : a.date < b.date ? 1 : -1));

async function findPages(home, have = {}) {
  const got = await fetchPage(home), at = got.ok ? got.url : home, out = got.ok ? linksIn(got.html, at) : {};
  if (!out.prices && !have.prices) { const u = new URL("/pricing", at).href, p = await fetchPage(u); if (p.ok && (AMOUNT.test(htmlToText(p.html)) || /pric|plans/i.test(new URL(p.url).pathname) && !/not found|\b404\b/i.test(htmlToText(p.html).slice(0, 300)))) out.prices = u; } // one without prices is watched too: the day they show one is news
  return { pages: out, home: got };
}
// The lines a number could be quoted from, each with the lines just before it that say what it is.
const COUNT = /\d[\d,.]*\s?(k|m|million|thousand|\+)?\+?\s+(\w+\s+){0,3}(customers|companies|teams|businesses|organi[sz]ations|users|people|employees|teammates|countries)\b|\b[1-5]\.\d\b.{0,30}(stars?|out of|\/\s?5|g2|capterra|reviews)/i;
// and the lines that say what a buyer gets: free or a trial, paying yearly, AI, company login, support
const GET = /\bfree\b|\btrial\b|yearly|annual|\bSSO\b|\bSAML\b|single sign|\bAI\b|support/i;
function telling(text, re, before, also) {
  const L = text.split("\n"), keep = new Set(); L.forEach((x, n) => { if (also && x.length < 160 && also.test(x)) keep.add(n); if (re.test(x)) for (let k = Math.max(0, n - before); k <= n + 1 && k < L.length; k++) keep.add(k); });
  return [...keep].sort((a, b) => a - b).slice(0, 110).map((n) => L[n].slice(0, 200));
}
const unread = (l) => l.competitors.filter((c) => !c.removed && !c.paused && !l.checks.some((k) => k.competitor === c.id));
/** Everything never read, at once: the owner's own website first, then each company. save() keeps each one as it is read. */
async function firstRead(l, save, say) {
  const show = (id, name, files) => { say(`\n== ${name} (${id})`); for (const [page, f] of files) { const t = captureBody(f) || "", x = page === "prices" ? telling(t, AMOUNT, 3, GET) : telling(t, COUNT, 0); say(`${page}: ${f}${x.length ? "\n  " + x.join("\n  ") : "\n  no numbers on it"}`); } };
  const you = competitorOf(l, "you"), list = unread(l);
  if (you.pages.home && !(l.last["you/home"] && l.last["you/home"].day === today())) {
    const { pages, home } = await findPages(you.pages.home), files = [];
    for (const [page, url] of [["home", you.pages.home], ["prices", pages.prices]]) {
      const got = page === "home" ? home : url && await fetchPage(url); if (!got || !got.ok) continue;
      const f = rel(writeCopy(l, you, today(), page, url, now(), htmlToText(got.html))); l.last[`you/${page}`] = { day: today(), path: f }; files.push([page, f]);
    }
    if (files.length) { l = save(l); show("you", nm(you.name) + ", the owner's own", files); } else say(`\nThe owner's own website could not be opened: ${home.reason || "no address"}.`);
  }
  for (const c of list) {
    const { pages } = await findPages(c.pages.home, c.pages), mine = l.competitors.find((x) => x.id === c.id); if (!mine) continue;
    for (const [k, u] of Object.entries(pages)) if (!mine.pages[k]) mine.pages[k] = u;
    const r = await check(l, { only: c.id, pictures: false }); l = save(l);
    show(c.id, nm(c.name), ["home", "prices"].filter((k) => l.last[`${c.id}/${k}`]).map((k) => [k, l.last[`${c.id}/${k}`].path]));
    const none = ["prices", "offers", "careers"].filter((k) => !mine.pages[k]); if (none.length) say(`  no link found for: ${none.join(", ")}`);
    if (r.blocked.length) say(`  could not be opened: ${r.blocked.join("; ")}`);
  }
  return list.length;
}

/** Mondays: a dated copy of each watched competitor's public reviews page, for the agent to read. Never a diff. */
async function readReviews(l) {
  const day = today(), at = now(), out = { day, read: [], blocked: [], none: [] };
  for (const c of l.competitors) {
    if (c.paused || c.removed) continue;
    const url = c.pages && c.pages.reviews;
    if (!url) { out.none.push(line(c.name)); continue; }
    const got = await fetchPage(url), r = (l.reviews[c.id] = l.reviews[c.id] || { items: [] });
    if (!got.ok) { r.blocked = { day, reason: got.reason }; out.blocked.push(`${line(c.name)}: ${got.reason}`); continue; }
    delete r.blocked;
    const file = writeCopy(l, c, day, "reviews", url, at, htmlToText(got.html));
    l.last[`${c.id}/reviews`] = { day, path: rel(file) };
    out.read.push(rel(file));
  }
  return out;
}

/** One more public page kept as a dated copy, so a number can be quoted from it. Not compared from day to day. */
async function keepCopy(l, who, address) {
  const c = competitorOf(l, who); if (!c) no(404, `${line(who)} is not watched.`);
  const url = urlOf(address, "the page"); if (!url) no(400, "Give the page's address.");
  const got = await fetchPage(url); if (!got.ok) no(409, `${url} could not be opened: ${got.reason}.`);
  return rel(writeCopy(l, c, today(), `${hash(url)}-source`, url, now(), htmlToText(got.html)));
}

// ---- Quotes ----
// Compared without dashes and the commas they become in a saved line, so "Pro \u2014 $49" is found as it stands on the page.
const plain = (s) => unseen(String(s || "")).toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[\u2013\u2014]/g, " ").replace(/\s+/g, " ").replace(/(^|\s)-(?=\s)/g, " ").replace(/,(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
// A value stands in a quote as a whole: "$9" is not in "$99", and "4" is not in "4.6".
const standsIn = (q, v) => new RegExp(`(?<!\\d|\\d[.,])${plain(v).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\d|[.,]\\d)`, "u").test(plain(q));
// The numbers written in a line: "12,000 companies" is 12000, "$88 million" is 88000000.
const UNIT = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9 };
function numbersIn(s) {
  const out = [];
  for (const m of String(s).matchAll(/(\d[\d,. ]*\d|\d)\s?(k|thousand|mn|m|million|bn|b|billion)?(?![a-z])/gi)) {
    let d = m[1].replace(/ /g, "");
    d = /^[1-9]\d{0,2}([.,]\d{3})+$/.test(d) ? d.replace(/[.,]/g, "") : d.replace(/,(?=\d{3}(\D|$))/g, "").replace(",", ".");
    const n = parseFloat(d) * (m[2] ? UNIT[m[2].toLowerCase()] : 1); if (Number.isFinite(n)) out.push(+n.toFixed(6));
  }
  return out;
}
function quoteIn(text, q) { return text != null && plain(text).includes(plain(q)); }
const PRICE = /^[^\d]{0,6}\d[\d,.\s'’]*(k|M)?( ?[\p{L}\p{Sc}%.]{1,6})?( ?(\/|a|an|per) ?\p{L}{1,10})?$/iu;

// A competitor by its id or its name, "Spoke & Chain" finds "[DEMO] Spoke & Chain".
// "you" is the owner's own company, for its own website and its rating.
function competitorOf(l, v) {
  const s = slug(v || "");
  if (v === "you") return { id: "you", name: (l.business && l.business.name) || "You", pages: { home: (l.intake && l.intake.site) || null } };
  return l.competitors.find((c) => c.id === v || c.id === s || slug(c.name) === s) || null;
}
function urlOf(v, label) {
  const u = line(v, 400); if (!u) return null;
  let p; try { p = new URL(/^https?:\/\//i.test(u) ? u : "https://" + u); } catch { no(400, `${label}: "${u}" is not a web address.`); }
  if (!/^https?:$/.test(p.protocol) || isLocal(p)) no(400, `${label}: "${u}" is not a public web address.`);
  return p.href;
}
function copyOf(c, p, what, page) {
  const r = safeRel(p); if (!r || !r.startsWith(`captures/${c.id}/`) || (page && !r.endsWith(`-${page}.md`))) no(400, `${what}: quote a copy of ${line(c.name)}'s ${page ? PAGES[page].toLowerCase() + " " : ""}page, in captures/${c.id}/.`);
  const body = captureBody(r); if (body == null) no(404, `${what}: there is no copy ${r}.`);
  const m = /(\d{4}-\d\d-\d\d)-[^/]+\.md$/.exec(r);
  return { r, body, day: m ? m[1] : today() };
}

/** A competitor to watch: its name, its website and, when known, its prices, offers and reviews pages. */
// The owner's price list often holds bare numbers: "Team | 47", with "GBP" in its heading or only on their website.
function ownSign(l, cp, q, price) {
  const p = parsePrice(price), bare = (/\d[\d.,]*/.exec(price) || [""])[0].replace(/[.,]$/, ""); if (!p || !p.cur || !bare || !fromFile(cp.r) || !standsIn(q, bare)) return false;
  const code = { $: "USD", "€": "EUR", "£": "GBP" }[p.cur], has = (t) => t != null && (t.includes(p.cur) || !!code && new RegExp(`\\b${code}\\b`).test(t));
  return !/\p{Sc}/u.test(q) && (has(cp.body) || has(captureBody((l.last["you/prices"] || {}).path || "")));
}
export function track(l, g, by) {
  const name = line(g && g.name, 80); if (!name) no(400, "Give the competitor's name.");
  const pages = { home: urlOf(g.site || g.home, name + "'s website") };
  if (!pages.home) no(400, `Give ${name}'s website.`);
  for (const k of EXTRA) { const u = urlOf(g[k] || (g.pages && g.pages[k]), `${name}'s ${PAGES[k].toLowerCase()} page`); if (u) pages[k] = u; }
  const id = slug(name), was = l.competitors.find((c) => c.id === id);
  if (was && !was.removed) no(409, `${line(was.name).replace(/\s*\[DEMO\]\s*/gi, "")} is watched already.`);
  if (was && by === "agent") no(409, `The owner removed ${line(was.name)}. Leave it.`);
  const c = { id, name, pages, where: line(g.where, 40) || undefined, why: whole(g.why, 160) || undefined, addedBy: by, addedAt: now() };
  if (was) { Object.assign(was, c, { removed: undefined, back: { by, at: now() } }); delete was.removed; } else l.competitors.push(c);
  return was || c;
}

/**
 * Suggested competitors, from the agent's web search. Each needs a reason and the link it was found at. The owner's
 * Keep or Skip stands: a suggestion they decided is never opened again, and one already watched is not suggested.
 */
function suggest(l, list) {
  if (!hasIntake(l)) no(409, "The owner has not answered the questions on Your company yet. Suggestions come from those answers.");
  if (!Array.isArray(list)) no(400, "suggestions: give a list.");
  if (list.length > MAX_OPEN) no(400, `suggestions: ${MAX_OPEN} at most at a time.`);
  delete l.prefs.more; // the owner asked for more, and here they are
  const out = { added: 0, updated: 0, kept: 0, watched: 0 };
  for (const g of list) {
    const name = line(g && g.name, 80); if (!name) no(400, "A suggestion needs the competitor's name.");
    const site = urlOf(g.site, name + "'s website"); if (!site) no(400, `${name}: give their website.`);
    const reason = noMoney(whole(g.reason, 160), name); if (!reason) no(400, `${name}: say in one line why they compete with the owner.`);
    const src = g.source && typeof g.source === "object" ? g.source : { url: g.source };
    const source = { url: urlOf(src.url, `${name}: the source`), title: line(src.title, 100) || null };
    if (!source.url) no(400, `${name}: give the link where you found them.`);
    const id = slug(name);
    if (l.competitors.some((c) => c.id === id && !c.removed)) { out.watched++; continue; }
    const was = l.suggestions.find((s) => s.id === id);
    if (was && was.status !== "new") { out.kept++; continue; } // the owner's Keep or Skip stands
    if (was) { Object.assign(was, { name, site, reason, source, at: now() }); out.updated++; continue; }
    l.suggestions.push({ id, name, site, reason, source, status: "new", by: "agent", at: now() });
    out.added++;
  }
  if (l.suggestions.filter((s) => s.status === "new").length > MAX_OPEN) no(409, `That would leave more than ${MAX_OPEN} suggestions waiting. Let the owner Keep or Skip some first.`);
  return out;
}

// "Pro" and "Pro plan" are one row.
const planName = (s) => line(s, 60).toLowerCase().replace(/(\s+plan)+$/, "");
const rowOf = (l, item, rows = l.prices) => rows.find((x) => x.item.toLowerCase() === item.toLowerCase()) || rows.find((x) => planName(x.item) === planName(item));
// What the owner typed stays. Their own file comes before their website, whichever is read first.
const fromFile = (p) => /-file\.md$/.test(p || "");
const mineStays = (row, p) => !!(row.mineOff || (row.mine && (row.mine.by || (fromFile(row.mine.path) && !fromFile(p)))));

// The whole reading a new one replaces, so marking the new one wrong brings it back with its own page and quote.
const replaced = ({ was, ...reading }) => reading;

/** What the agent read. Never touches what the person set by hand. Refuses anything it cannot trace to a copy. */
function read(l, given) {
  const g = given || {}, out = { competitors: 0, changes: 0, prices: 0, facts: 0, numbers: 0, reviews: 0, news: 0, mentions: 0, suggestions: null };
  for (const k of ["suggestions", "competitors", "changes", "numbers", "prices", "facts", "reviews", "news", "mentions", "files"]) if (g[k] != null && (!Array.isArray(g[k]) || g[k].some((x) => x == null || (typeof x !== "object") !== (k === "files")))) no(400, `${k}: give a list, like the one in your persona.`);
  if (g.intake) no(403, "The answers on Your company are the owner's. An agent never writes them.");
  if (g.business) {
    const name = (l.intake && l.intake.name && l.business && l.business.name) || line(g.business.name, 80); if (!name) no(400, "business: give the name."); // the name the owner typed stays
    l.business = { name, site: g.business.site ? urlOf(g.business.site, "business") : (l.business && l.business.site) || null, kind: line(g.business.kind, 60) || (l.business && l.business.kind) || null };
  }
  if (g.suggestions) out.suggestions = suggest(l, g.suggestions);
  for (const c of g.competitors || []) {
    const was = competitorOf(l, c.name);
    if (was) {
      // The agent may add what it learned; paused and removed are the person's.
      if (c.why) was.why = whole(c.why, 160);
      if (c.where) was.where = line(c.where, 40);
      for (const k of EXTRA) { const u = urlOf(c[k] || (c.pages && c.pages[k]), `${line(was.name)}'s ${k} page`); if (u && !was.pages[k]) was.pages[k] = u; }
    } else track(l, c, "agent");
    if (c.threat != null) {
      if (!THREATS[c.threat]) no(400, `${line(c.name)}: threat is one of ${Object.keys(THREATS).join(", ")}.`);
      const x = competitorOf(l, c.name), why = whole(c.threatWhy, 260); if (!why) no(400, `${line(c.name)}: say in one line why, in threatWhy.`);
      x.threat = x.threat && x.threat.by ? { ...x.threat, why } : { level: c.threat, why }; // a level the owner picked stays
    }
    out.competitors++;
  }
  for (const n of g.changes || []) {
    const x = l.changes.find((y) => y.id === n.id); if (!x) no(404, `There is no change ${n.id}. Run node watch/watch.mjs changes for the ids.`);
    const title = whole(n.title, 90); if (!title) no(400, `${n.id}: give it a short name, like "Business plan is down to $69".`);
    if (!KINDS[n.kind]) no(400, `${n.id}: kind is one of ${Object.keys(KINDS).join(", ")}.`);
    const q = line(n.quote, 300); if (!q) no(400, `${n.id}: quote the words on the page that show it.`);
    if (!quoteIn(captureBody(x.after), q) && !quoteIn(captureBody(x.before), q)) no(400, `${n.id}: these words are not in ${x.after} or ${x.before}: "${q.slice(0, 80)}". Copy them exactly.`);
    const sowhat = n.sowhat != null ? noMoney(whole(n.sowhat, 260), n.id) : undefined, next = n.next != null ? noMoney(whole(n.next, 260), n.id) : undefined;
    Object.assign(x, { title, kind: n.kind, weight: n.weight === "major" ? "major" : "minor", quote: q, readAt: now() });
    if (sowhat !== undefined) { if (sowhat) x.sowhat = sowhat; else delete x.sowhat; }
    if (next !== undefined) { if (next) x.next = next; else delete x.next; }
    if (n.mark != null) { if (!MARKS.includes(n.mark)) no(400, `${n.id}: mark is one of ${MARKS.join(", ")}.`); x.mark = n.mark; }
    // The old and the new value, each in its own copy.
    for (const [k, p] of [["from", x.before], ["to", x.after]]) if (n[k] != null) {
      const v = line(n[k], 40); if (v && !standsIn(captureBody(p), v)) no(400, `${n.id}: "${v}" is not in ${p}. Copy it exactly.`);
      if (v) x[k] = v; else delete x[k];
    }
    if (n.item != null) x.item = (rowOf(l, line(n.item, 60)) || { item: line(n.item, 60) }).item || undefined; // the row in l.prices
    if (n.number != null) { if (!NUMBERS[n.number]) no(400, `${n.id}: number is one of ${Object.keys(NUMBERS).join(", ")}.`); x.number = n.number; }
    if (n.draft != null) x.draft = draftOf(n.draft, n.id, l, x);
    out.changes++;
  }
  for (const v of g.numbers || []) {
    const c = competitorOf(l, v.competitor); if (!c) no(404, `${line(v.competitor)} is not watched.`);
    if (!NUMBERS[v.number]) no(400, `${line(c.name)}: number is one of ${Object.keys(NUMBERS).join(", ")}.`);
    const what = `${line(c.name)}'s ${NUMBERS[v.number].toLowerCase()}`, value = Number(v.value);
    if (!Number.isFinite(value) || value < 0) no(400, `${what}: give the value as a number, 12000 and not "12K".`);
    const cp = copyOf(c, v.path, what), q = line(v.quote, 200); if (!q) no(400, `${what}: quote the words on the page that give it.`);
    if (!quoteIn(cp.body, q)) no(400, `${what}: these words are not in ${cp.r}: "${q.slice(0, 80)}". Copy them exactly.`);
    // Open jobs may be counted from the list on the careers page. Every other number is written there.
    const counted = v.number === "jobs" && v.counted === true;
    if (!counted && !numbersIn(q).includes(value)) no(400, `${what}: the quote does not show ${value}.`);
    const row = (l.numbers[v.number] = l.numbers[v.number] || { theirs: {} }), old = c.id === "you" ? row.mine : row.theirs[c.id];
    if (c.id === "you" && mineStays(row, cp.r)) continue;
    if (old && (old.heard || old.day > cp.day)) continue; // what the owner added stays, and an older copy never replaces a newer one
    const next = { value, day: cp.day, path: cp.r, quote: q }; if (counted) next.counted = true;
    if (c.id === "you") { row.mine = next; out.numbers++; continue; }
    if (old && old.value !== value) next.was = replaced(old); else if (old && old.was) next.was = old.was;
    row.theirs[c.id] = next; out.numbers++;
  }
  for (const p of g.prices || []) {
    const c = competitorOf(l, p.competitor); if (!c) no(404, `${line(p.competitor)} is not watched.`);
    const item = line(p.item, 60); if (!item) no(400, `A price of ${line(c.name)} needs the item, like "Business plan".`);
    const price = line(p.price, 24); if (!price || !PRICE.test(price)) no(400, `${item}: "${price}" is not a price.`);
    const q = line(p.quote, 200); if (!q) no(400, `${item}: quote the words on the page that give the price.`);
    const cp = copyOf(c, p.path, item);
    if (!quoteIn(cp.body, q)) no(400, `${item}: these words are not in ${cp.r}: "${q.slice(0, 80)}". Copy them exactly.`);
    if (!standsIn(q, price) && !(c.id === "you" && ownSign(l, cp, q, price))) no(400, `${item}: the quote does not show ${price}.`);
    let row = rowOf(l, item);
    if (!row) { row = { item, theirs: {} }; l.prices.push(row); }
    if (row.removed) continue; // the person took this row off the comparison
    // Said beside that one price: yearly billing, how many seats it is for, who can have it, and what it is for when that is
    // not what the row is for ("a seat each month").
    const per = line(p.per, 60).replace(/,?\s*\(?(when |if )?(billed|paid) (yearly|annually|monthly)\)?/i, ""), more = p.billed === "yearly" ? { yearly: true } : {};
    if (per && !row.per) row.per = per; else if (per && unitOf(per) !== unitOf(row.per)) more.per = per;
    for (const k of ["seats", "terms"]) { const v = line(p[k], 40); if (!v) continue; const odd = numbersIn(v).find((n) => !numbersIn(cp.body).includes(n)); if (odd != null) no(400, `${item}: "${v}" is not on the page, it does not show ${odd}.`); more[k] = v; }
    if (c.id === "you") {
      if (!mineStays(row, cp.r)) { row.mine = { price, day: cp.day, path: cp.r, quote: q, ...more }; out.prices++; }
      continue;
    }
    const old = row.theirs[c.id];
    if (old && old.heard) { old.listed = { price, day: cp.day, path: cp.r, quote: q, ...more }; out.prices++; continue; } // what the owner heard stays, with the public price beside it
    if (old && old.day > cp.day) continue; // an older copy never replaces a newer price
    row.theirs[c.id] = { price, day: cp.day, path: cp.r, quote: q, ...more };
    if (old && old.price !== price) row.theirs[c.id].was = replaced(old);
    else if (old && old.was) row.theirs[c.id].was = old.was;
    out.prices++;
  }
  // What a buyer gets, in a few words: "Free plan", "Save 20%", "On the Business plan". Backed by a quote like a price.
  for (const f of g.facts || []) {
    const c = competitorOf(l, f.competitor); if (!c) no(404, `${line(f.competitor)} is not watched.`);
    const item = line(f.item, 40); if (!item) no(400, `A fact about ${line(c.name)} needs the item, like "Pay yearly".`);
    const what = `${line(c.name)}, ${item}`, value = line(f.value, 200); if (!value) no(400, `${what}: give the value in a few words.`);
    if (value.length > 36) no(400, `${what}: "${value.slice(0, 50)}" is too long for the table. 36 characters at most.`);
    if (/^(no|none|unknown|n\/?a|not (listed|found|public|offered|available))\b/i.test(value)) no(400, `${what}: leave out what the page does not say. The table shows it as not listed.`);
    const cp = copyOf(c, f.path, what), q = line(f.quote, 200); if (!q) no(400, `${what}: quote the words on the page that say it.`);
    if (!quoteIn(cp.body, q)) no(400, `${what}: these words are not in ${cp.r}: "${q.slice(0, 80)}". Copy them exactly.`);
    const odd = numbersIn(value).find((n) => !numbersIn(q).includes(n)); if (odd != null) no(400, `${what}: the quote does not show ${odd}.`);
    let row = rowOf(l, item, l.facts);
    if (!row) { if (l.facts.filter((x) => !x.removed).length >= MAX_FACTS) no(400, `${what}: ${MAX_FACTS} rows at most. Use the ones that are there: ${l.facts.filter((x) => !x.removed).map((x) => x.item).join(", ")}.`); row = { item, theirs: {} }; l.facts.push(row); }
    if (row.removed) continue; // the person took this one off
    const next = { value, day: cp.day, path: cp.r, quote: q }, url = (/^url: (https?:.+)$/m.exec(fs.readFileSync(path.join(root, cp.r), "utf8")) || [])[1]; if (url) next.url = url;
    if (c.id === "you") { if (!mineStays(row, cp.r)) { row.mine = next; out.facts++; } continue; }
    const old = row.theirs[c.id]; if (old && (old.heard || old.day > cp.day)) continue;
    row.theirs[c.id] = next; out.facts++;
  }
  for (const n of g.files || []) { const f = l.files.find((x) => !x.removed && (x.name === String(n).trim() || line(x.name, 200) === line(n, 200))); if (!f) no(404, `There is no file "${line(n, 80)}".`); if (!f.copy) no(400, `${f.name}: save its words first (node watch/watch.mjs words).`); f.read = now(); }
  for (const v of g.reviews || []) {
    const c = competitorOf(l, v.competitor); if (!c) no(404, `${line(v.competitor)} is not watched.`);
    const cp = copyOf(c, v.path, `${line(c.name)}'s reviews`); // the reviews page, or another page that shows the rating
    const r = (l.reviews[c.id] = l.reviews[c.id] || { items: [] });
    if (v.rating != null) {
      const rating = line(v.rating, 6); if (!/^\d(\.\d)?$/.test(rating) || +rating > 5) no(400, `${line(c.name)}: "${rating}" is not a rating out of 5, like 4.6.`);
      const q = line(v.quote, 200); if (!q) no(400, `${line(c.name)}: quote the words on the page that give the rating.`);
      if (!quoteIn(cp.body, q)) no(400, `${line(c.name)}: these words are not in ${cp.r}: "${q.slice(0, 80)}". Copy them exactly.`);
      if (!standsIn(q, rating)) no(400, `${line(c.name)}: the quote does not show ${rating}.`);
      const count = v.count == null ? null : Number(v.count);
      if (count != null && (!Number.isInteger(count) || count < 0 || !plain(q).replace(/(\d),(\d)/g, "$1$2").includes(String(count)))) no(400, `${line(c.name)}: the number of reviews must be in the quote.`);
      if (!r.heard && !(r.day && r.day > cp.day)) { // an older copy never replaces a newer rating
        if (r.rating && r.rating !== rating) r.was = { rating: r.rating, day: r.day };
        Object.assign(r, { rating, count, quote: q, path: cp.r, day: cp.day, url: (/^url: (.+)$/m.exec(fs.readFileSync(path.join(root, cp.r), "utf8")) || [])[1] || c.pages.reviews || null });
      }
    }
    for (const it of v.items || []) {
      // The people who wrote the reviews are never named or judged here: only their words, word for word.
      if (it && ["author", "reviewer", "name", "by", "user", "who", "score", "sentiment"].some((k) => it[k] != null)) no(400, `${line(c.name)}: reviewers are not named or judged here. Give only the words of the review.`);
      const q = line(it && it.quote, 300); if (q.split(" ").length < 3) no(400, `${line(c.name)}: quote at least a few words of the review.`);
      if (!quoteIn(cp.body, q)) no(400, `${line(c.name)}: these words are not in ${cp.r}: "${q.slice(0, 80)}". Copy them exactly.`);
      if (it.posted != null && (!isDay(it.posted) || it.posted > today())) no(400, `${line(c.name)}: "${it.posted}" is not a past day, YYYY-MM-DD.`);
      if (r.items.some((x) => plain(x.quote) === plain(q))) continue;
      r.items.push({ quote: q, posted: it.posted || null, seen: cp.day, path: cp.r });
      out.reviews++;
    }
    r.items = r.items.sort((a, b) => ((b.posted || b.seen) > (a.posted || a.seen) ? 1 : -1)).slice(0, 30);
  }
  for (const n of g.news || []) {
    const c = competitorOf(l, n.competitor); if (!c) no(404, `${line(n.competitor)} is not watched.`);
    const title = whole(n.title, 120); if (!title) no(400, "A news item needs its headline.");
    const url = urlOf(n.url, title); if (!url) no(400, `${title}: give its link.`);
    if (!isDay(n.date) || n.date > today()) no(400, `${title}: give the day it was published, YYYY-MM-DD, not later than today.`);
    const id = hash(url), was = l.news.find((x) => x.id === id);
    const item = { id, competitor: c.id, title, url, date: n.date, kind: n.kind === "post" ? "post" : "news", found: today(), ...(c.addedAt && n.date <= today(new Date(c.addedAt)) && { before: true }) };
    if (was) Object.assign(was, { title, date: n.date, kind: item.kind }); // hidden by hand stays hidden
    else { l.news.push(item); out.news++; }
  }
  sortNews(l);
  // What the owner's own team or customers said about a competitor, in an app the owner added. Never anyone's name.
  for (const m of g.mentions || []) {
    const c = competitorOf(l, m.competitor); if (!c || c.id === "you") no(404, `${line(m.competitor)} is not watched.`);
    const what = `${line(c.name)}, from ${line(m.app)}`, app = appOf(m.app), q = line(m.quote, 240);
    if (q.split(" ").length < 3) no(400, `${what}: quote at least a few words of the message.`);
    if (["author", "name", "by", "user", "who"].some((k) => m[k] != null)) no(400, `${what}: nobody is named here. Give only the words and where they were said.`);
    if (!isDay(m.day) || m.day > today()) no(400, `${what}: give the day it was said, YYYY-MM-DD, not later than today.`);
    const id = hash(c.id + " " + plain(q)); if (l.mentions.some((x) => x.id === id)) continue; // hidden by hand stays hidden
    const url = urlOf(m.url, what), where = line(m.where, 60);
    l.mentions.push({ id, competitor: c.id, app, quote: q, day: m.day, ...(where && { where }), ...(url && { url }) }); out.mentions++;
  }
  l.mentions = l.mentions.sort((a, b) => (b.day > a.day ? 1 : -1)).slice(0, 200);
  return out;
}

/** The pages that did not open at the last check, and the day each was last read. */
function unopened(l) {
  return l.competitors.filter((c) => !c.removed && !c.paused).flatMap((c) => DAILY.flatMap((page) => {
    const ks = l.checks.filter((k) => k.competitor === c.id && k.page === page).sort((a, b) => (a.day < b.day ? 1 : -1)); if (!ks.length || ks[0].result !== "blocked") return [];
    const ok = ks.find((k) => k.result !== "blocked"), since = ok ? ok.day : (l.last[`${c.id}/${page}`] || {}).day; return [{ competitor: c.id, page, ...(since && { since }) }];
  }));
}

/** The weekly briefing. Every move points at a change; what to do is the agent's advice, in a line each. */
function brief(l, g) {
  const week = String((g && g.week) || today());
  if (!isDay(week)) no(400, `"${week}" is not a day. Use YYYY-MM-DD.`);
  if (week > today()) no(400, `${week} is later than today.`);
  const headline = noMoney(whole(g.headline, 160), "headline"); if (!headline) no(400, "Give the week's headline: the one move that matters most, and why.");
  const moves = (Array.isArray(g.moves) ? g.moves : []).map((m) => {
    const x = l.changes.find((y) => y.id === (m && m.change)); if (!x) no(404, `There is no change ${m && m.change}. A move points at a change.`);
    if (x.day > week) no(400, `${x.id} is after the week of ${week}.`);
    if (x.status === "wrong") no(400, `${x.id} was taken out by the owner. Leave it out.`);
    return { change: x.id, sowhat: noMoney(whole(m.sowhat, 260), x.id) || x.sowhat || "" };
  });
  const todo = (Array.isArray(g.todo) ? g.todo : []).map((t) => noMoney(whole(t, 200), "todo")).filter(Boolean).slice(0, 5);
  const b = { week, headline, moves, todo, at: now() }, shut = unopened(l); if (shut.length) b.unchecked = shut;
  for (const k of ["reviews", "news"]) { const v = noMoney(whole(g[k], 500), k); if (v) b[k] = v; }
  l.briefings = l.briefings.filter((x) => x.week !== week).concat(b).sort((a, c) => (a.week < c.week ? 1 : -1));
  return b;
}

// ---- By hand, from the page ----
// An answer to a competitor's change: a card for the sales team, a post, and an email to the team.
function draftOf(d, where, l, x) {
  if (!d || typeof d !== "object") no(400, `${where}: a draft is { card: { title, big, text }, post, mail: { subject, text } }.`);
  if (TEAM_ONLY.includes(x.kind) && (d.card || d.post)) no(400, `${where}: a change in their hiring, money or size is not something to tell a buyer or to post. Write only the email.`);
  const say = (v, max, what) => noMoney(whole(v, max), `${where}, ${what}`), out = {};
  if (d.card) out.card = { title: say(d.card.title, 80, "the card"), big: say(d.card.big, 16, "the card"), text: String(d.card.text || "").split("\n").map((t) => say(t, 200, "the card")).filter(Boolean).slice(0, 4).join("\n") };
  if (d.post) out.post = say(d.post, 600, "the post");
  if (d.mail) out.mail = { subject: say(d.mail.subject, 120, "the email"), text: say(d.mail.text, 900, "the email") };
  if (!out.card && !out.post && !out.mail) no(400, `${where}: the draft is empty.`);
  const named = out.post && l.competitors.find((c) => { const n = plain(nmOf(c.name)); return n && new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u").test(plain(out.post)); });
  if (named) no(400, `${where}: the post names ${nmOf(named.name)}. A public post never names a competitor.`);
  // Every amount and percentage in a draft is one the page has: in a saved copy, in the numbers, in the owner's own answers,
  // or the difference between two prices of one row.
  const words = Object.values(out).map((v) => (typeof v === "string" ? v : Object.values(v).join("\n"))).join("\n"), odd = [...words.matchAll(CLAIM)].map((m) => m[0].trim()).find((c) => !known(l, x, c));
  if (odd) no(400, `${where}: "${odd}" is in the draft, and not in a saved page, the numbers or the owner's answers. Leave it out.`);
  return out;
}
const nmOf = (s) => line(s).replace(/\s*\[DEMO\]\s*/gi, " ").trim();
const CLAIM = /\p{Sc}\s?\d(?:[\d.,]*\d)?|\d(?:[\d.,]*\d)?\s?(?:%|percent\b|\p{Sc})/gu;
function known(l, x, claim) {
  const n = numbersIn(claim)[0], per = /%|percent/.test(claim), rows = [...l.prices, ...l.facts].filter((r) => !r.removed), here = [];
  for (const r of rows) for (const v of [r.mine, r.theirs[x.competitor]]) if (v) here.push(v.price || v.value, v.quote, v.was && v.was.price, v.listed && v.listed.price);
  const texts = [...here, x.from, x.to, ...Object.values(l.intake || {}), captureBody(x.before), captureBody(x.after)], dir = path.join(capturesDir, "you");
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f.endsWith(".md")) texts.push(captureBody(`captures/you/${f}`));
  const all = texts.filter(Boolean).join("\n");
  if (per) return [...all.matchAll(/(\d(?:[\d.,]*\d)?)\s?(?:%|percent\b)/g)].some((m) => numbersIn(m[1])[0] === n);
  if (numbersIn(all.replace(/%/g, " percent ")).includes(n)) return true;
  const sums = [[x.from, x.to], ...l.prices.filter((r) => !r.removed).map((r) => [r.mine && r.mine.price, (r.theirs[x.competitor] || {}).price])].map(([a, b]) => { const p = parsePrice(a), q = parsePrice(b); return p && q && p.cur === q.cur ? Math.abs(p.v - q.v) : null; });
  return sums.some((v) => v != null && Math.abs(v - n) < 1e-6);
}

/** The owner's answers about their company. Only the page writes them; an agent never does. */
export function setIntake(l, g, by) {
  const next = {}, was = l.intake && !/\[DEMO\]/i.test(l.intake.by || "") ? l.intake : {}; let any = false; // the example's answers are never taken for the owner's
  for (const k of Object.keys(INTAKE)) {
    if (g[k] == null) { next[k] = was[k] || ""; continue; }
    if (typeof g[k] !== "string") no(400, `${INTAKE[k]} The answer is words.`);
    next[k] = g[k].replace(/\r\n?/g, "\n").replace(/\s*[\u2013\u2014]\s*/g, ", ").trim().slice(0, 400); any = true;
  }
  if (!any) no(400, "Give at least one answer.");
  if (next.site) next.site = urlOf(next.site, INTAKE.site);
  l.intake = { ...next, by, at: now() };
  if (g.name != null || next.name) l.business = { ...(l.business || {}), name: line(next.name, 80).replace(/\[DEMO\]/gi, "").trim(), site: next.site || null };
  return l.intake;
}
export function decide(l, id, action, by) {
  const s = l.suggestions.find((x) => x.id === id); if (!s) no(404, "That suggestion is not here any more. Reload and try again.");
  if (action === "keep") {
    if (s.status === "kept") no(409, "It is watched already.");
    const c = l.competitors.find((x) => x.id === s.id);
    if (!c || c.removed) track(l, { name: s.name, site: s.site, why: s.reason }, by);
    Object.assign(s, { status: "kept", decidedBy: by, decidedAt: now() });
  } else if (action === "skip") {
    if (s.status !== "new") no(409, s.status === "kept" ? "It is watched. Remove it under Competitors." : "It is skipped already.");
    Object.assign(s, { status: "skipped", decidedBy: by, decidedAt: now() });
  } else if (action === "back") {
    if (s.status !== "skipped") no(409, s.status === "kept" ? "It is watched. Remove it under Competitors." : "It is waiting already.");
    s.status = "new"; delete s.decidedBy; delete s.decidedAt;
  } else no(400, "A suggestion is kept, skipped, or put back.");
  return s;
}
export function setStatus(l, id, status, by) {
  const x = l.changes.find((y) => y.id === id); if (!x) no(404, "That change is not here any more. Reload and try again.");
  if (!STATUS.includes(status)) no(400, "That is not something to decide about a change.");
  if (x.status === status) no(409, "That is decided already.");
  const row = x.item && l.prices.find((p) => p.item.toLowerCase() === x.item.toLowerCase() && !p.removed), num = x.number && l.numbers[x.number];
  // Taking back "This is wrong" brings the number back, unless something newer stands there by now.
  if (x.theirsWas) { const box = row || num; if (box && JSON.stringify(box.theirs[x.competitor]) === JSON.stringify(x.theirsWas.was)) box.theirs[x.competitor] = x.theirsWas; delete x.theirsWas; }
  // Matching is a decision. The owner's own price moves when they change it, on their list and then here.
  if (status === "matched" && (!row || !x.to)) no(409, "There is no price to match on this change.");
  // A wrong reading takes the number it brought back to the one before, or away when there was none.
  if (status === "wrong") { const box = row || num, cur = box && box.theirs[x.competitor]; if (cur && !cur.heard && cur.day === x.day) { x.theirsWas = cur; if (cur.was) box.theirs[x.competitor] = cur.was; else delete box.theirs[x.competitor]; } }
  x.status = status;
  if (status === "new") { delete x.statusBy; delete x.statusAt; } else { x.statusBy = by; x.statusAt = now(); }
  return x;
}
function own(l, id) { const c = l.competitors.find((x) => x.id === id); if (!c) no(404, "That competitor is not here any more. Reload and try again."); return c; }
export function setPaused(l, id, paused, by) {
  const c = own(l, id); if (c.removed) no(409, "That competitor was removed. Put it back first.");
  if (!!c.paused === !!paused) no(409, paused ? "It is paused already." : "It is not paused.");
  if (paused) c.paused = { by, at: now() }; else delete c.paused;
  return c;
}
// Removing stops the checks; what was seen stays, and it can be put back.
export function untrack(l, id, back, by) {
  const c = own(l, id);
  if (back) { if (!c.removed) no(409, "It is watched already."); delete c.removed; c.back = { by, at: now() }; return c; }
  if (c.removed) no(409, "It was removed already.");
  c.removed = { by, at: now() }; return c;
}
/** One of the owner's own company numbers, typed as people write it: 8,200 or 12K. "" clears it. */
export function setMyNumber(l, number, value, by) {
  if (!NUMBERS[number]) no(400, "That number is not kept here.");
  const row = (l.numbers[number] = l.numbers[number] || { theirs: {} }), v = line(value, 24);
  if (!v) { delete row.mine; row.mineOff = true; return row; } delete row.mineOff;
  const n = numbersIn(v)[0]; if (n == null) no(400, `"${v}" is not a number. Write it like 8,200.`);
  row.mine = { value: n, by, at: now() };
  return row;
}
/** A competitor's price or number the owner heard on a call or saw in a quote. It stays until they clear it with "". */
export function setHeard(l, g, by) {
  if (g.rating) return setRating(l, g, by);
  if (g.fact) { const c = own(l, g.competitor), row = factRow(l, g.fact), v = line(g.value, 36); if (v) row.theirs[c.id] = { value: v, day: today(), heard: { by, at: now() } }; else if ((row.theirs[c.id] || {}).heard) delete row.theirs[c.id]; return row; }
  const c = own(l, g.competitor), v = line(g.value, 24), row = g.number ? (NUMBERS[g.number] ? (l.numbers[g.number] = l.numbers[g.number] || { theirs: {} }) : no(400, "That number is not kept here.")) : l.prices.find((x) => x.item.toLowerCase() === line(g.item, 60).toLowerCase() && !x.removed);
  if (!row) no(404, "That price is not here any more. Reload and try again.");
  if (!v) { if (row.theirs[c.id] && row.theirs[c.id].heard) { if (row.theirs[c.id].listed) row.theirs[c.id] = row.theirs[c.id].listed; else delete row.theirs[c.id]; } return row; }
  const n = numbersIn(v)[0]; if (n == null) no(400, `"${v}" is not a number.`);
  const heard = { by, at: now() };
  if (g.number) row.theirs[c.id] = { value: n, day: today(), heard };
  else { const cur = (parsePrice((row.mine || Object.values(row.theirs)[0] || {}).price) || {}).cur || "$", old = row.theirs[c.id], p = /^[\d.,]+$/.test(v) ? (cur.length > 2 || /^\p{L}+$/u.test(cur) ? `${v} ${cur}` : cur + v) : v; if (!PRICE.test(p)) no(400, `"${v}" is not a price. Write it like $69.`); row.theirs[c.id] = { price: p, day: today(), heard, ...(old && (old.listed || !old.heard) && { listed: old.listed || replaced(old) }) }; }
  return row;
}
// Most review sites turn the check away, so a rating can be typed in. It stays until it is cleared.
function setRating(l, g, by) {
  const c = competitorOf(l, g.competitor); if (!c) no(404, "That company is not watched any more. Reload and try again.");
  const r = (l.reviews[c.id] = l.reviews[c.id] || { items: [] }), v = line(g.value, 6).replace(",", ".");
  if (!v) { if (r.heard) for (const k of ["rating", "count", "quote", "path", "day", "heard", "was"]) delete r[k]; return r; }
  if (!/^\d(\.\d\d?)?$/.test(v) || +v > 5) no(400, `"${v}" is not a rating out of 5. Write it like 4.6.`);
  for (const k of ["count", "quote", "path", "was"]) delete r[k];
  return Object.assign(r, { rating: (+v).toFixed(1), day: today(), heard: { by, at: now() } });
}
export function setThreat(l, id, level, by) {
  const c = own(l, id); if (!THREATS[level]) no(400, "That is not a threat level.");
  c.threat = { ...(c.threat || {}), level, by, at: now() }; return c;
}
export function setNote(l, id, note, by) {
  const c = own(l, id), v = String(note == null ? "" : note).trim().slice(0, 1000);
  if (v) c.note = { text: v, by, at: now() }; else delete c.note; return c;
}
/** The owner's own words in an answer. The agent's draft stays under it. */
export function setDraft(l, id, kind, text, by) {
  const x = l.changes.find((y) => y.id === id); if (!x) no(404, "That change is not here any more. Reload and try again.");
  if (!["card", "post", "mail"].includes(kind)) no(400, "An answer is a card, a post or an email.");
  const v = String(text == null ? "" : text).trim(); if (v.length > 4000) no(400, "That is over 4,000 characters. Make it shorter, and it is saved."); x.mine = x.mine || {};
  if (v) x.mine[kind] = { text: v, by, at: now() }; else delete x.mine[kind]; return x;
}
export function setPrefs(l, g) {
  if (g.email != null) l.prefs.email = !!g.email;
  if (g.more != null) { if (g.more) l.prefs.more = true; else delete l.prefs.more; }
  if (g.parts != null) { if (!Array.isArray(g.parts) || g.parts.some((p) => !PARTS.includes(p))) no(400, "That is not a part of the briefing."); l.prefs.parts = PARTS.filter((p) => g.parts.includes(p)); }
  return l.prefs;
}
export function setMine(l, item, price, by) {
  const row = l.prices.find((x) => x.item.toLowerCase() === line(item, 60).toLowerCase() && !x.removed); if (!row) no(404, "That price is not here any more. Reload and try again.");
  const p = line(price, 24);
  if (!p) { delete row.mine; row.mineOff = true; return row; } delete row.mineOff;
  if (!PRICE.test(p) || !/\d/.test(p)) no(400, `"${p}" is not a price. Write it as on your price list, like $70.`);
  row.mine = { price: p, by, at: now() }; return row;
}
const factRow = (l, item) => l.facts.find((x) => x.item.toLowerCase() === line(item, 40).toLowerCase() && !x.removed) || no(404, "That row is not here any more. Reload and try again.");
/** The owner's own words for one row of What you get. "" clears it, and it stays cleared. */
export function setMyFact(l, item, value, by) {
  const row = factRow(l, item), v = line(value, 36);
  if (v) { row.mine = { value: v, by, at: now() }; delete row.mineOff; } else { delete row.mine; row.mineOff = true; } return row;
}
/** A file the owner added: kept in your-files/, with its words as a dated copy, so a number can be quoted from it. */
export function addFile(l, given, buf, by) {
  const name = path.basename(String(given || "").replace(/\\/g, "/")).replace(/[\u0000-\u001f<>:"|?*]/g, "").replace(/^\.+/, "").trim().slice(-120);
  if (!FILE_TYPES.test(name)) no(400, "Add a PDF, Word, PowerPoint, Excel, CSV or text file.");
  if (!buf.length) no(400, "That file is empty."); if (buf.length > MAX_FILE) no(413, "That file is over 15 MB.");
  if (l.files.filter((f) => !f.removed).length >= 12) no(409, "Twelve files is the most. Remove one first.");
  const dir = path.join(root, "your-files"), dot = name.lastIndexOf("."); fs.mkdirSync(dir, { recursive: true });
  let as = name, n = 2; while (fs.existsSync(path.join(dir, as))) as = `${name.slice(0, dot)} ${n++}${name.slice(dot)}`;
  fs.writeFileSync(path.join(dir, as), buf);
  const f = { id: hash(as), name: as, path: "your-files/" + as, copy: null, by, at: now() }, t = wordsIn(as, buf); if (t) f.copy = fileCopy(f, t);
  l.files.push(f); return f;
}
function fileCopy(f, text) {
  const file = capturePath("you", today(), f.id + "-file"); fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `---\ncompetitor: you\npage: ${f.name}\ncaptured: ${now()}\n---\n${text}\n`); return rel(file);
}
/** The owner's own price list or product page, kept in an app they added. It stands with their files, and a newer text takes its place. */
function appPage(l, app, title, text) {
  const id = appOf(app), name = line(title, 120); if (!name) no(400, "Give the page's title.");
  const f = l.files.find((x) => x.app === id && x.name === name);
  if (f && f.removed) no(409, `The owner took "${name}" off. Leave it.`);
  if (f && plain(captureBody(f.copy)) === plain(text)) return { f, same: true };
  if (!f && l.files.filter((x) => !x.removed).length >= 12) no(409, "Twelve files is the most, and the owner has twelve.");
  const x = f || { id: hash(id + "/" + name), name, app: id, at: now() }, old = x.copy; x.copy = fileCopy(x, text); x.at = now(); delete x.read;
  // What still stands in the newer text is quoted from it now.
  for (const r of [...l.prices, ...l.facts, ...Object.values(l.numbers)]) if (old && r.mine && r.mine.path === old && quoteIn(text, r.mine.quote)) r.mine.path = x.copy;
  if (!f) l.files.push(x); return { f: x };
}
// Taking a file off takes the numbers it gave with it. The file itself stays in your-files/, so it can be put back.
export function removeFile(l, id, back, by) {
  const f = l.files.find((x) => x.id === id); if (!f || !!f.removed !== !!back) no(404, "That file is not here any more. Reload and try again.");
  const rows = [...l.prices.map((r) => ["p:" + r.item, r]), ...l.facts.map((r) => ["f:" + r.item, r]), ...Object.entries(l.numbers).map(([k, r]) => ["n:" + k, r])];
  if (back) { for (const [k, r] of rows) if (f.gave && f.gave[k] && !r.mine && !r.mineOff) r.mine = f.gave[k]; delete f.gave; delete f.removed; return f; }
  f.gave = {}; for (const [k, r] of rows) if (f.copy && r.mine && r.mine.path === f.copy) { f.gave[k] = r.mine; delete r.mine; }
  f.removed = { by, at: now() }; return f;
}
export function addItem(l, item, by, rows = l.prices) {
  const it = line(item, rows === l.facts ? 40 : 60); if (!it) no(400, "Name what to compare, like \"Business plan\".");
  if (rows === l.facts && rows.filter((x) => !x.removed).length >= MAX_FACTS) no(409, `${MAX_FACTS} is the most. Take one off first.`);
  const row = rows.find((x) => x.item.toLowerCase() === it.toLowerCase());
  if (row && !row.removed) no(409, `${it} is compared already.`);
  if (row) { delete row.removed; return row; }
  const r = { item: it, theirs: {}, addedBy: by }; rows.push(r); return r;
}
export function removeItem(l, item, by, rows = l.prices) {
  const row = rows.find((x) => x.item.toLowerCase() === line(item, 60).toLowerCase() && !x.removed); if (!row) no(404, "That price is not here any more. Reload and try again.");
  row.removed = { by, at: now() }; return row;
}
export function setNewsHidden(l, id, hidden, by) {
  const n = l.news.find((x) => x.id === id); if (!n) no(404, "That news item is not here any more. Reload and try again.");
  if (!!n.hidden === !!hidden) no(409, hidden ? "It is hidden already." : "It is showing already.");
  if (hidden) n.hidden = { by, at: now() }; else delete n.hidden;
  return n;
}

export function setMentionHidden(l, id, hidden, by) {
  const m = l.mentions.find((x) => x.id === id); if (!m) no(404, "That is not here any more. Reload and try again.");
  if (hidden) m.hidden = { by, at: now() }; else delete m.hidden;
  return m;
}

// ---- Counting: what the page shows, counted here and never typed ----
function lastWeek(l, day = today()) {
  const from = addDays(day, -6), n = { changed: 0, same: 0, blocked: 0, first: 0, all: 0, from, to: day };
  for (const k of l.checks) if (k.day >= from && k.day <= day) { n[k.result]++; n.all++; }
  return n;
}
function tally(l) {
  const day = today(), from = addDays(day, -6);
  const live = l.competitors.filter((c) => !c.removed), liveIds = new Set(live.map((c) => c.id));
  for (const c of l.competitors) {
    const ks = l.checks.filter((k) => k.competitor === c.id), lastDay = ks.map((k) => k.day).sort().pop() || null;
    const latest = lastDay ? ks.filter((k) => k.day === lastDay) : [];
    c.tally = { lastDay, lastAt: latest.map((k) => k.at).sort().pop() || null, pages: Object.keys(c.pages || {}).length,
      week: l.changes.filter((x) => x.competitor === c.id && x.day >= from && x.status !== "wrong").length, blocked: latest.filter((k) => k.result === "blocked").map((k) => k.page) };
  }
  const mine = l.changes.filter((x) => liveIds.has(x.competitor)), week = mine.filter((x) => x.day >= from && x.status !== "wrong");
  l.totals = { competitors: live.length, paused: live.filter((c) => c.paused).length, week: week.length, weekPrices: week.filter((x) => x.kind === "price").length,
    unread: mine.filter((x) => x.status === "new").length, decided: mine.filter((x) => x.status !== "new").length, lastWeek: lastWeek(l, day),
    suggestions: l.suggestions.filter((s) => s.status === "new").length,
    reviews: Object.keys(l.reviews).filter((id) => liveIds.has(id)).reduce((n, id) => n + l.reviews[id].items.filter((i) => i.seen >= from).length, 0),
    news: l.news.filter((x) => liveIds.has(x.competitor) && !x.hidden).length };
  return l;
}

export function build(cur = current()) { const l = JSON.parse(JSON.stringify(cur)); l.generatedAt = cur.generatedAt || null; return { l }; }
export function commit(l) {
  tidyPrices(l.prices); tally(l); l.generatedAt = now(); l.changes.sort((a, b) => (a.day === b.day ? (a.id < b.id ? -1 : 1) : a.day < b.day ? 1 : -1));
  fs.mkdirSync(dataDir, { recursive: true });
  const tmp = LATEST + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(l)); fs.renameSync(tmp, LATEST);
  return [rel(LATEST)];
}

// The page's server and the agent both write this file. One at a time: each opens the watch as the other left it.
const LOCK = path.join(dataDir, ".saving");
export function locked(work) {
  for (const from = Date.now(); ;) {
    try { fs.mkdirSync(dataDir, { recursive: true }); fs.closeSync(fs.openSync(LOCK, "wx")); break; }
    catch (e) {
      if (e.code !== "EEXIST") throw e;
      try { if (Date.now() - fs.statSync(LOCK).mtimeMs > 15000) { fs.rmSync(LOCK, { force: true }); continue; } } catch { continue; } // left by a run that was stopped
      if (Date.now() - from > 20000) no(409, "Something else is saving just now. Try again in a moment.");
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  try { return work(); } finally { fs.rmSync(LOCK, { force: true }); }
}

// ---- Words for the command line and the email ----
const nm = nmOf;
function briefingText(l, week) {
  const b = week ? l.briefings.find((x) => x.week === week) : l.briefings[0];
  if (!b) return null;
  const who = (id) => { const x = l.changes.find((y) => y.id === id) || {}; const c = l.competitors.find((y) => y.id === x.competitor) || {}; return { x, c }; };
  const out = [`Competitor briefing, week of ${b.week}${l.business ? ", " + nm(l.business.name) : ""}`, "", b.headline, ""];
  if (b.moves.length) { out.push("What moved:"); for (const m of b.moves) { const { x, c } = who(m.change); out.push(`- ${nm(c.name)}: ${x.title || (PAGES[x.page] || x.page) + " changed"} (${x.day}, ${x.url})`); if (m.sowhat) out.push(`  ${m.sowhat}`); } out.push(""); }
  for (const [k, h] of [["reviews", "Reviews:"], ["news", "News:"]]) if (b[k]) out.push(h, b[k], "");
  if (b.todo.length) { out.push("What to do:"); for (const t of b.todo) out.push(`- ${t}`); out.push(""); }
  for (const u of b.unchecked || []) out.push(`Not checked: ${nm((l.competitors.find((c) => c.id === u.competitor) || {}).name)}'s ${PAGES[u.page].toLowerCase()} did not open${u.since ? `, last read ${u.since}` : ""}.`);
  return out.join("\n").trim();
}
// The owner starts their own watch on the page (Use my company). Until then a scheduled run leaves everything as it is.
const started = (l) => fs.existsSync(LATEST) && !isExample(l);
const NOT_STARTED = "The owner has not started their own watch yet, so the page shows the made-up example. In a scheduled run, stop here and write nothing. Only when the owner asks you in the chat to start: node watch/watch.mjs own.";
function say(l, args) {
  const [cmd, ...rest] = args;
  if (!cmd) {
    tally(l);
    const t = l.totals;
    const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
    if (!started(l)) console.log(NOT_STARTED);
    console.log(`${l.business ? nm(l.business.name) + ": " : ""}${n(t.competitors, "competitor", "competitors")} watched${t.paused ? `, ${t.paused} paused` : ""}. ${n(t.week, "change", "changes")} in the last 7 days, ${t.unread} not looked at yet.${t.suggestions ? ` ${n(t.suggestions, "suggestion waits", "suggestions wait")} for the owner.` : ""}${hasIntake(l) ? "" : " The owner has not answered the questions on Your company yet."}`);
    if (l.prefs.email === false) console.log("The owner turned the Monday email off.");
    if (l.prefs.more) console.log("The owner asked for more companies to watch. Search the web and suggest them (persona, \"Suggested competitors\").");
    const fresh = unread(l); if (fresh.length) console.log(`Never read: ${fresh.map((c) => nm(c.name)).join(", ")}. The owner is waiting to see them. Run node watch/watch.mjs first now (persona, "The first read").`);
    for (const f of l.files.filter((x) => !x.removed && !x.read)) console.log(f.copy ? `The owner added a file you have not read: "${f.name}". Its words are in ${f.copy} (persona, "The owner's files").` : `The owner added a file the helper could not read: "${f.name}". Open ${f.path} yourself, write its words as they stand to a text file, and run node watch/watch.mjs words "${f.name}" @<that file>.`);
    if (started(l) && addedApps().length) console.log(`The owner added these apps to read: ${addedApps().join(", ")} (persona, "The owner's apps").`);
    const shown = l.facts.filter((r) => !r.removed), thin = l.competitors.filter((c) => !c.removed && !c.paused && !shown.some((r) => r.theirs[c.id])); if (thin.length && !fresh.length) console.log(`Nothing under What you get yet for: ${thin.map((c) => nm(c.name)).join(", ")}. Look in the saved pages (persona, "What you get").`);
    const still = l.competitors.filter((c) => !c.removed && !c.paused && c.past && c.past >= addDays(today(), -2) && !l.news.some((x) => x.competitor === c.id)); if (still.length) console.log(`No dated news from before the watch for: ${still.map((c) => nm(c.name)).join(", ")}. The Changes page shows it until something changes. One search each (persona, "Before the watch").`);
    const empty = shown.filter((r) => r.addedBy && !Object.keys(r.theirs).length); if (empty.length) console.log(`The owner wants to compare: ${empty.map((r) => r.item).join(", ")}. Look for it in the saved pages, their own website and files too.`);
    const rows = l.prices.filter((r) => !r.removed && !Object.keys(r.theirs).length); if (rows.length && !fresh.length) console.log(`Nobody's price is filled in yet for: ${rows.map((r) => r.item).join(", ")}. Look in the saved pricing pages.`);
    for (const c of l.competitors.filter((x) => !x.removed)) console.log(`- ${nm(c.name)} (${c.id})${c.paused ? ", paused" : ""}: ${Object.keys(c.pages).join(", ")}. Last checked ${c.tally.lastDay || "never"}${c.tally.blocked.length ? `, could not open ${c.tally.blocked.join(", ")}` : ""}.`);
    return;
  }
  if (cmd === "intake") {
    if (!hasIntake(l)) return console.log("No answers yet. The owner answers on the Your company page.");
    for (const k of Object.keys(INTAKE)) console.log(`${INTAKE[k]} ${l.intake[k] || "(not answered)"}`);
    return;
  }
  if (cmd === "suggestions") {
    if (!l.suggestions.length) return console.log("No suggestions yet.");
    for (const s of l.suggestions) console.log(`${s.id}  [${s.status === "new" ? "waiting" : s.status}]  ${nm(s.name)}, ${s.site}\n  ${s.reason} (${s.source.url})`);
    return;
  }
  if (cmd === "changes") {
    const xs = l.changes.filter((x) => !rest.includes("--new") || x.status === "new");
    if (!xs.length) return console.log(rest.includes("--new") ? "Nothing new to read." : "No changes yet.");
    for (const x of xs) console.log(`${x.id}  [${x.status}]  ${x.title || "(not named yet)"}\n  + ${x.added.slice(0, 3).join(" | ") || "nothing"}\n  - ${x.removed.slice(0, 3).join(" | ") || "nothing"}\n  copies: ${x.before} then ${x.after}`);
    return;
  }
  if (cmd === "show") {
    const x = l.changes.find((y) => y.id === rest[0]); if (!x) no(404, `There is no change ${rest[0]}.`);
    console.log(`${x.id}, ${x.url}\nBefore (${x.beforeDay}): ${x.before}\nAfter (${x.day}): ${x.after}${x.picture ? `\nPicture: ${x.picture}` : ""}\nWent:\n${x.removed.map((s) => "  - " + s).join("\n") || "  nothing"}\nCame:\n${x.added.map((s) => "  + " + s).join("\n") || "  nothing"}`);
    return;
  }
  if (cmd === "briefing") { const t = briefingText(l, rest[0]); console.log(t || "No briefing yet. Write one with node watch/watch.mjs brief @briefing.json."); return; }
  if (cmd === "prices") {
    for (const r of l.facts.filter((x) => !x.removed)) console.log(`${r.item}: you ${r.mine ? r.mine.value : "not found"}; ` + l.competitors.filter((c) => !c.removed).map((c) => `${nm(c.name)} ${r.theirs[c.id] ? r.theirs[c.id].value : "not found"}`).join("; "));
    for (const [k, r] of Object.entries(l.numbers)) if (NUMBERS[k]) console.log(`${NUMBERS[k]}: you ${r.mine ? r.mine.value : "not set"}; ` + l.competitors.filter((c) => !c.removed).map((c) => { const p = r.theirs[c.id]; return `${nm(c.name)} ${p ? `${p.value} (${p.day}, ${p.heard ? "added by the owner" : p.path})` : "not found"}`; }).join("; "));
    const rows = l.prices.filter((r) => !r.removed); if (!rows.length) return console.log("No prices yet.");
    for (const r of rows) console.log(`${r.item}: you ${r.mine ? r.mine.price : "not set"}; ` + l.competitors.filter((c) => !c.removed).map((c) => { const p = r.theirs[c.id]; return `${nm(c.name)} ${p ? `${p.price} (${p.day}, ${p.heard ? "added by the owner" : p.path})` : "not found"}`; }).join("; "));
    return;
  }
  no(400, `Unknown command "${cmd}". Run node watch/watch.mjs help.`);
}
const fileArg = (a) => { if (!a || !a.startsWith("@")) no(400, "Give the file as @file.json."); const v = readJson(path.resolve(a.slice(1))); if (!v) no(400, `${a.slice(1)} is not a JSON file.`); return v; };

// A web check can take minutes, and the owner may add a company, type a price or decide something meanwhile. All of that
// is kept: the check adds only what it read to the watch as it is now.
const THEIRS = ["status", "statusBy", "statusAt", "mine", "theirsWas"];
function keepByHand(from, to) {
  for (const k of THEIRS) if (from[k] !== undefined) to[k] = from[k]; else delete to[k];
  // Taking a decision back needs the row it was made on.
  if (from.theirsWas) for (const k of ["item", "number"]) if (from[k] && !to[k]) to[k] = from[k];
}
const saveReading = (l) => locked(() => merge(l));
function merge(l) {
  const { l: cur } = build();
  if (cur.generatedAt === l.generatedAt) { commit(l); return build().l; }
  if (isExample(cur) !== isExample(l)) no(409, "The watch was started again during this check. Run the check again.");
  const was = new Map(cur.changes.map((x) => [x.id, x]));
  // A change this check did not write again stays as it is now: it may have been named, answered or decided meanwhile.
  l.changes = l.changes.map((x) => { const o = was.get(x.id); if (!o) return x; if (o.at === x.at) return o; keepByHand(o, x); return x; });
  Object.assign(cur, { checks: l.checks, last: l.last, changes: l.changes });
  for (const c of cur.competitors) { const m = l.competitors.find((x) => x.id === c.id); if (m) { c.pages = { ...m.pages, ...c.pages }; if (m.past) c.past = m.past; } }
  for (const n of l.news) if (!cur.news.some((x) => x.id === n.id) && cur.competitors.some((c) => c.id === n.competitor)) cur.news.push(n);
  sortNews(cur);
  for (const [id, r] of Object.entries(l.reviews)) { const o = (cur.reviews[id] = cur.reviews[id] || { items: [] }); if (r.blocked) o.blocked = r.blocked; else delete o.blocked; }
  commit(cur); return build().l;
}

/** What went wrong, for a person: never a file's address or a trace. */
export const plainly = (e) => (/^(EACCES|EPERM|EROFS)$/.test(e && e.code) ? "That did not save: the cabinet's files cannot be written on this computer." : e && e.code === "ENOSPC" ? "That did not save: this computer's disk is full." : "That did not work. Nothing was changed.");
export async function cli(argv) {
  try {
    const [cmd, ...rest] = argv, flag = (k) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : null; };
    if (cmd === "help" || cmd === "--help") { console.log(fs.readFileSync(fileURLToPath(import.meta.url), "utf8").split("\nimport ")[0].replace(/^\/\/ ?/gm, "")); return; }
    const save = (work) => locked(() => { const { l } = build(); if (["read", "track", "brief", "app"].includes(cmd) && !started(l)) no(409, NOT_STARTED); return work(l); });
    const { l } = build(); // for what only reads, and for the reading of pages, which takes minutes and is put together when it is saved
    if (["check", "first", "reviews", "read", "track", "brief", "app"].includes(cmd) && !started(l)) no(409, NOT_STARTED);
    if (cmd === "check") {
      const one = rest[0] ? (competitorOf(l, rest[0]) || { id: rest[0] }).id : null, r = { competitors: 0, pages: 0, changed: [], first: 0, blocked: [], pictures: true, day: today() };
      let w = l; // saved after each company, so a run that is stopped keeps what it read
      for (const id of one ? [one] : l.competitors.filter((c) => !c.paused && !c.removed).map((c) => c.id)) {
        if (!one && !w.competitors.some((c) => c.id === id && !c.paused && !c.removed)) continue;
        const x = await check(w, { only: id }); w = saveReading(w);
        for (const k of ["competitors", "pages", "first"]) r[k] += x[k]; r.changed.push(...x.changed); r.blocked.push(...x.blocked); r.pictures = x.pictures;
      }
      console.log(`Checked ${r.competitors} ${r.competitors === 1 ? "competitor" : "competitors"}, ${r.pages} ${r.pages === 1 ? "page" : "pages"} on ${r.day}: ${r.changed.length} changed${r.first ? `, ${r.first} read for the first time` : ""}${r.blocked.length ? `, ${r.blocked.length} could not be opened (${r.blocked.join("; ")})` : ""}.${r.pictures ? "" : " No Chrome found, so no pictures of the pages this time."}`);
      for (const id of r.changed) console.log("  changed: " + id);
      return;
    }
    if (cmd === "first") {
      const n = await firstRead(l, saveReading, (t) => console.log(t));
      console.log(n ? `\nRead ${n} for the first time. Save what each one shows with read @notes.json, one company at a time.` : "\nEvery company was read before.");
      return;
    }
    if (cmd === "reviews") {
      const r = await readReviews(l); saveReading(l);
      console.log(`Reviews pages read on ${r.day}: ${r.read.length}${r.blocked.length ? `, ${r.blocked.length} could not be opened (${r.blocked.join("; ")})` : ""}${r.none.length ? `. No reviews page known for ${r.none.join(", ")}` : ""}.`);
      for (const p of r.read) console.log("  copy: " + p);
      return;
    }
    if (cmd === "copy") { console.log("copy: " + (await keepCopy(l, rest[0], rest[1]))); return; }
    if (cmd === "track") {
      const c = save((l) => { const c = track(l, { name: rest[0], site: rest[1], prices: flag("--prices"), offers: flag("--offers"), careers: flag("--careers"), reviews: flag("--reviews") }, "agent"); commit(l); return c; });
      console.log(`Watching ${nm(c.name)}: ${Object.keys(c.pages).join(", ")}.`); return;
    }
    const wordsOf = (a) => { let t = ""; try { t = fs.readFileSync(path.resolve(String(a || "").replace(/^@/, "")), "utf8").trim(); } catch { } if (!t) no(400, "Give its words as @file.txt."); return t; };
    if (cmd === "words") {
      const t = wordsOf(rest[1]), f = save((l) => { const f = l.files.find((x) => !x.removed && x.name === rest[0]); if (!f) no(404, `There is no file "${rest[0]}".`); if (f.copy) no(409, `${f.name} was read already: ${f.copy}.`); f.copy = fileCopy(f, t); commit(l); return f; });
      console.log("copy: " + f.copy); return;
    }
    if (cmd === "app") {
      const t = wordsOf(rest[2]), { f, same } = save((l) => { const r = appPage(l, rest[0], rest[1], t); if (!r.same) commit(l); return r; });
      console.log(same ? `Nothing new in ${f.name}: ${f.copy}` : "copy: " + f.copy); return;
    }
    if (cmd === "read") {
      const g = fileArg(rest[0]), r = save((l) => { const r = read(l, g); commit(l); return r; });
      const s = r.suggestions;
      console.log(`Read: ${r.competitors} competitors, ${r.changes} changes named, ${r.prices} prices, ${r.facts} under What you get, ${r.numbers} company numbers, ${r.reviews} new reviews, ${r.news} news items${r.mentions ? `, ${r.mentions} from the owner's apps` : ""}.` +
        (s ? ` Suggestions: ${s.added} new, ${s.updated} updated${s.kept ? `, ${s.kept} left as the owner chose` : ""}${s.watched ? `, ${s.watched} already watched` : ""}.` : ""));
      return;
    }
    if (cmd === "own") {
      if (!isExample(l) && fs.existsSync(LATEST)) { console.log("The watch is already the owner's own. Nothing was dropped."); return; }
      save((l) => { dropExample(l, rest.join(" ")); commit(l); });
      console.log("Every example item is gone. Add only what you found: the owner's answers, your own web search and their public pages.");
      return;
    }
    if (cmd === "brief") { const g = fileArg(rest[0]), b = save((l) => { const b = brief(l, g); commit(l); return b; }); console.log(`Briefing for the week of ${b.week} saved, ${b.moves.length} moves.`); return; }
    say(l, argv);
  } catch (e) {
    console.error(e instanceof Refused ? e.message : plainly(e)); process.exitCode = 1;
  }
}
