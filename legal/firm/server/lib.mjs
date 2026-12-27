// Legal's helper. One file holds the firm's desk (firm/data/latest.json): the open matters with their people, the
// deadlines found in filings and court mail, each matter's next step, messages, papers, tasks, time and money, the new
// inquiries with their conflict check and drafted replies, and the Monday docket reviews. Both doors write it through here: the page's server (main.mjs) for
// what the lawyers do by hand, and the Legal Assistant's CLI (firm.mjs). The rules it enforces:
//   - a deadline's sentence is word for word in its file (and on its page, for a PDF), or it is refused;
//   - the date comes from that sentence: the date it writes, or the days it counts from the served date, worked out
//     here with the weekend and legal holiday roll, and the working shown;
//   - a date, a tick, a task or a draft a person changed by hand is kept, whatever an agent writes later;
//   - an inquiry's conflict check is run and saved here, and its reply waits until a lawyer clears any name it found;
//   - time is only billed once a lawyer approved it, and money is copied from the firm's own list, never worked out;
//   - a draft never promises an outcome, a fee or money, and never advises; no scores or rankings of people.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const abs = (v) => (v && path.isAbsolute(v) ? v : null);
export const appDir = abs(process.env.CABINET_APP_DIR) || path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const root = path.dirname(appDir);
const FILE = path.join(appDir, "data", "latest.json");

export const KINDS = ["filing", "response", "hearing", "mediation", "discovery", "limitation", "other"];
export const TEAM = ["partner", "associate", "paralegal", "other"];
export const VIA = ["email", "call", "text", "court"];
export const ROLES = ["client", "opposing party", "our counsel", "opposing counsel", "judge", "other"];
export const OPEN = ["new", "drafted", "asked"];
const ID = /^[a-z0-9][a-z0-9-]{2,79}$/;
const DAY = /^\d{4}-\d\d-\d\d$/;
export const DASH = /[\u2013\u2014]|\s-\s/;
// A draft is for the lawyer to review. It never promises an outcome, a fee or money, and it never tells the person what
// to do about their case. The words are checked on every agent draft and before any draft goes for approval.
export const PROMISE = /\b(?:we(?:'ll| will| can) win|you(?:'ll| will) win|win (?:your|the) case|guarantee[sd]?|guaranteeing|promise you|you(?:'ll| will) (?:get|receive|recover|be paid)|we(?:'ll| will) get you|you have a (?:strong|good|great|winning|solid) case|your case is (?:strong|solid|a winner|easy)|you should (?:sue|settle|sign|file|quit|resign)|free (?:consultation|of charge)|no (?:fee|charge) unless|flat fee|our fee (?:is|will be)|we charge|costs? you (?:only|just|nothing)|contingency)\b|\$\s?\d|\b\d[\d,]*\s?(?:dollars|usd)\b|\b\d{1,2}\s?%/i;
// Words that judge people. No field of the desk holds a score, a rank or a rating.
const JUDGE = /^(score|scores|rank|ranking|rating|ratings|sentiment|grade|worth|risk|value)$/i;

export const isDay = (d) => DAY.test(d || "") && !Number.isNaN(Date.parse(d + "T12:00:00Z")) && new Date(d + "T12:00:00Z").toISOString().slice(0, 10) === d;
export const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
export const between = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
const weekday = (d) => (new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7; // Monday 0
export const localDay = (iso) => { const t = new Date(iso); return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const text = (v, max) => String(v == null ? "" : v).replace(/\r\n?/g, "\n").replace(/[ \t]+\n/g, "\n").trim().slice(0, max);
const plain = (s) => String(s || "").replace(/\s*\[DEMO\]\s*/g, (m) => (/^\s/.test(m) && /\s$/.test(m) ? " " : "")).trim();
/** The made-up example desk: the demo's firm name carries [DEMO]. */
export const isExample = (l) => /\[DEMO\]/.test((l && l.firm) || "");
const WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MO = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "Tue, Dec 1, 2026" */
export const said = (d) => `${WD[weekday(d)]}, ${MO[+d.slice(5, 7) - 1]} ${+d.slice(8)}, ${d.slice(0, 4)}`;

/* ── Court days: the weekend and the legal holidays (the federal list, moved to the Friday or Monday when they fall on
   a weekend). A deadline that lands on one moves to the next day the court is open. ── */
const ymd = (y, m, d) => new Date(Date.UTC(y, m, d, 12)).toISOString().slice(0, 10);
function nth(y, m, wd, n) { // n-th weekday (0 Sunday) of month m; n = -1 is the last
  if (n > 0) { const f = new Date(Date.UTC(y, m, 1, 12)).getUTCDay(); return ymd(y, m, 1 + ((wd - f + 7) % 7) + (n - 1) * 7); }
  const last = new Date(Date.UTC(y, m + 1, 0, 12)); return ymd(y, m, last.getUTCDate() - ((last.getUTCDay() - wd + 7) % 7));
}
function holidaysOf(y) {
  const out = {};
  for (const [m, d, name] of [[0, 1, "New Year's Day"], [5, 19, "Juneteenth"], [6, 4, "Independence Day"], [10, 11, "Veterans Day"], [11, 25, "Christmas Day"]]) {
    const day = ymd(y, m, d), w = weekday(day); out[w === 5 ? addDays(day, -1) : w === 6 ? addDays(day, 1) : day] = name;
  }
  Object.assign(out, { [nth(y, 0, 1, 3)]: "Martin Luther King Jr. Day", [nth(y, 1, 1, 3)]: "Washington's Birthday", [nth(y, 4, 1, -1)]: "Memorial Day", [nth(y, 8, 1, 1)]: "Labor Day", [nth(y, 9, 1, 2)]: "Columbus Day", [nth(y, 10, 4, 4)]: "Thanksgiving Day" });
  return out;
}
export function holidayOn(d) { const y = +d.slice(0, 4); return holidaysOf(y)[d] || holidaysOf(y + 1)[d] || null; }
const closed = (d) => weekday(d) >= 5 || !!holidayOn(d);

/* ── What a sentence says: the dates it writes, a time, or a number of days counted from service ── */
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MON = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const monthOf = (s) => MONTHS.findIndex((m) => m.startsWith(String(s).toLowerCase().replace(/\.$/, "").slice(0, 3))) + 1;
/** Every date written in a sentence: { y (null when no year is written), m, d }. */
export function datesIn(t) {
  const s = String(t || ""), out = [];
  for (const x of s.matchAll(new RegExp("\\b" + MON + "\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?", "gi"))) out.push({ y: x[3] ? +x[3] : null, m: monthOf(x[1]), d: +x[2] });
  for (const x of s.matchAll(new RegExp("\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:day\\s+)?(?:of\\s+)?" + MON + "(?:,?\\s+(\\d{4}))?", "gi"))) out.push({ y: x[3] ? +x[3] : null, m: monthOf(x[2]), d: +x[1] });
  for (const x of s.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)) out.push({ y: +x[3], m: +x[1], d: +x[2] });
  for (const x of s.matchAll(/\b(\d{4})-(\d\d)-(\d\d)\b/g)) out.push({ y: +x[1], m: +x[2], d: +x[3] });
  return out.filter((x) => x.m >= 1 && x.m <= 12 && x.d >= 1 && x.d <= 31);
}
/** A written date as a day: the year written, or the one that puts it nearest the reference day. */
function dayOf(x, ref) {
  if (x.y) { const d = ymd(x.y, x.m - 1, x.d); return isDay(d) ? d : null; }
  const y = +ref.slice(0, 4);
  return [y - 1, y, y + 1].map((v) => ymd(v, x.m - 1, x.d)).filter(isDay).sort((a, b) => Math.abs(between(ref, a)) - Math.abs(between(ref, b)))[0] || null;
}
/** "09:30" when the sentence writes a time like "9:30 a.m.", else null. */
export function timeIn(t) {
  const m = /\b(\d{1,2})(?::(\d\d))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)(?![a-z])/i.exec(String(t || ""));
  if (!m || +m[1] > 12 || +(m[2] || 0) > 59) return null;
  const h = (+m[1] % 12) + (/^p/i.test(m[3]) ? 12 : 0);
  return String(h).padStart(2, "0") + ":" + (m[2] || "00");
}
const UNITS = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
function number(w) {
  const s = String(w).toLowerCase().replace(/[\s-]+/g, " ").trim();
  if (/^\d{1,3}$/.test(s)) return +s;
  if (UNITS.includes(s)) return UNITS.indexOf(s);
  const [t, u] = s.split(" ");
  if (TENS[t] != null && (u == null || (UNITS.indexOf(u) > 0 && UNITS.indexOf(u) < 10))) return TENS[t] + (u ? UNITS.indexOf(u) : 0);
  return null;
}
const RULE = /\b(\d{1,3}|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[- ](?:one|two|three|four|five|six|seven|eight|nine))?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen)\s*(?:\(\d{1,3}\)\s*)?(calendar\s+|court\s+|business\s+)?days?\s+(?:after|from|following)\s+(?:the\s+)?(?:date\s+of\s+)?(?:service|being\s+served|receipt\s+of\s+service)/i;
/** { n, unit: "days" | "court days" } when the sentence counts days from service, else null. */
export function ruleIn(t) {
  const m = RULE.exec(String(t || "").replace(/\s+/g, " "));
  if (!m) return null;
  const n = number(m[1]);
  return n && n <= 365 ? { n, unit: /court|business/i.test(m[2] || "") ? "court days" : "days" } : null;
}
/** The day a count from service lands on, and the working in words. */
export function countFrom(served, n, unit) {
  if (unit === "court days") {
    let d = served, k = 0; while (k < n) { d = addDays(d, 1); if (!closed(d)) k++; }
    return { day: d, how: `Served ${said(served)}. ${n} court days after is ${said(d)}.` };
  }
  const first = addDays(served, n); let d = first;
  while (closed(d)) d = addDays(d, 1);
  let how = `Served ${said(served)}. ${n} days after is ${said(first)}.`;
  if (d !== first) how += ` The court is closed that day${holidayOn(first) ? " for " + holidayOn(first) : ""}, so it moves to ${said(d)}.`;
  return { day: d, how };
}

/* ── Files: the words in a text, email or markdown file, or in each page of a PDF ── */
const DOCX = /\.(pdf|txt|eml|md)$/i;
/** A file inside the cabinet that a deadline may cite: a relative path, nothing hidden, no climbing. */
export function docPath(p) {
  const s = String(p || "");
  if (!s || path.isAbsolute(s) || s.split("/").some((x) => !x || x === ".." || x.startsWith("."))) return null;
  if (!DOCX.test(s)) return null;
  const a = path.join(root, s);
  return a.startsWith(root + path.sep) && fs.existsSync(a) && fs.statSync(a).isFile() ? a : null;
}
const cache = new Map();
/** The file's pages of text (one page for anything but a PDF), or null when it isn't there. */
export function fileText(rel) {
  const a = docPath(rel); if (!a) return null;
  const st = fs.statSync(a), c = cache.get(a);
  if (c && c.m === st.mtimeMs && c.z === st.size) return c.v;
  const buf = fs.readFileSync(a), v = /\.pdf$/i.test(a) ? pdfPages(buf) : [buf.toString("utf8")];
  cache.set(a, { m: st.mtimeMs, z: st.size, v });
  return v;
}
/** A PDF's text, page by page, from its content streams (plain or Flate). Pages whose words can't be read come back as
    text with few letters, and the quote check says so. */
export function pdfPages(buf) {
  const s = buf.toString("latin1"), objs = new Map();
  for (const m of s.matchAll(/(\d+)\s+\d+\s+obj\b/g)) { const a = m.index + m[0].length, e = s.indexOf("endobj", a); if (e > 0 && !objs.has(+m[1])) objs.set(+m[1], s.slice(a, e)); }
  const streamOf = (body) => {
    const i = (body || "").indexOf("stream"); if (i < 0) return null;
    const dict = body.slice(0, i); let j = i + 6; if (body[j] === "\r") j++; if (body[j] === "\n") j++;
    let raw = Buffer.from(body.slice(j, body.lastIndexOf("endstream")), "latin1");
    const len = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict); if (len && +len[1] <= raw.length) raw = raw.subarray(0, +len[1]);
    if (/\/FlateDecode/.test(dict)) { try { raw = zlib.inflateSync(raw); } catch { try { raw = zlib.inflateSync(raw, { finishFlush: zlib.constants.Z_SYNC_FLUSH }); } catch { return null; } } }
    else if (/\/Filter/.test(dict)) return null;
    return { dict, data: raw.toString("latin1") };
  };
  for (const body of [...objs.values()]) if (/\/Type\s*\/ObjStm/.test(body)) {
    const st = streamOf(body); if (!st) continue;
    const N = +((/\/N\s+(\d+)/.exec(st.dict) || [])[1] || 0), first = +((/\/First\s+(\d+)/.exec(st.dict) || [])[1] || 0);
    const nums = st.data.slice(0, first).trim().split(/\s+/).map(Number);
    for (let i = 0; i < N; i++) { const on = nums[2 * i], off = nums[2 * i + 1], next = i + 1 < N ? nums[2 * i + 3] : st.data.length - first; if (!objs.has(on)) objs.set(on, st.data.slice(first + off, first + next)); }
  }
  const pages = [], cat = [...objs.values()].find((b) => /\/Type\s*\/Catalog/.test(b)), top = cat && /\/Pages\s+(\d+)\s+\d+\s+R/.exec(cat);
  // The value of a key: the dictionary written there, or the object it points to.
  const val = (b, k) => {
    const m = new RegExp("/" + k + "(?![A-Za-z0-9_+.-])\\s*").exec(b || ""); if (!m) return "";
    const t = b.slice(m.index + m[0].length), ref = /^(\d+)\s+\d+\s+R/.exec(t); if (ref) return objs.get(+ref[1]) || "";
    if (!t.startsWith("<<")) return "";
    let d = 0; for (let i = 0; i < t.length - 1; i++) { if (t[i] === "<" && t[i + 1] === "<") { d++; i++; } else if (t[i] === ">" && t[i + 1] === ">") { d--; i++; if (!d) return t.slice(0, i + 1); } }
    return "";
  };
  // A font's own table from its codes to letters. Word, Chrome and macOS write the text in codes that mean nothing without it.
  const tables = new Map();
  const letters = (font) => {
    if (tables.has(font)) return tables.get(font);
    const st = streamOf(val(font, "ToUnicode")), map = new Map(), wide = /\/Subtype\s*\/Type0\b/.test(font), plainCodes = /\/MacRomanEncoding\b/.test(font) ? MAC : W1252;
    if (st) {
      const u = (h) => { let o = ""; for (let i = 0; i + 4 <= h.length; i += 4) o += String.fromCharCode(parseInt(h.slice(i, i + 4), 16)); return o; }, hx = (t) => t.replace(/\s/g, "");
      for (const b of st.data.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const m of b[1].matchAll(/<([^>]*)>\s*<([^>]*)>/g)) map.set(parseInt(hx(m[1]), 16), u(hx(m[2])));
      for (const b of st.data.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) for (const m of b[1].matchAll(/<([^>]*)>\s*<([^>]*)>\s*(?:<([^>]*)>|\[([^\]]*)\])/g)) {
        const a = parseInt(hx(m[1]), 16), z = Math.min(parseInt(hx(m[2]), 16), a + 65535);
        if (m[3] != null) { const t = u(hx(m[3])), last = t.charCodeAt(t.length - 1); for (let c = a; c <= z; c++) map.set(c, t.slice(0, -1) + String.fromCharCode(last + c - a)); }
        else [...m[4].matchAll(/<([^>]*)>/g)].forEach((x, i) => { if (a + i <= z) map.set(a + i, u(hx(x[1]))); });
      }
    }
    const read = (t) => { let o = ""; for (let i = 0; i < t.length; i += wide ? 2 : 1) { const c = wide ? t.charCodeAt(i) * 256 + (t.charCodeAt(i + 1) || 0) : t.charCodeAt(i); o += map.has(c) ? map.get(c) : wide ? "\ufffd" : plainCodes[c] || String.fromCharCode(c); } return o; };
    tables.set(font, read); return read;
  };
  const words = (data, res, depth) => {
    const fonts = val(res, "Font"), forms = val(res, "XObject");
    return shown(data, (name) => { const f = val(fonts, name.slice(1)); return f ? letters(f) : null; }, (name) => {
      const x = depth < 5 ? val(forms, name.slice(1)) : ""; if (!/\/Subtype\s*\/Form\b/.test(x)) return "";
      const st = streamOf(x); return st ? "\n" + words(st.data, val(st.dict, "Resources") || res, depth + 1) + "\n" : "";
    });
  };
  const walk = (n, depth, up) => {
    const b = objs.get(n); if (!b || depth > 30) return;
    const res = val(b, "Resources") || up;
    if (/\/Type\s*\/Pages\b/.test(b)) { const k = /\/Kids\s*\[([^\]]*)\]/.exec(b); if (k) for (const r of k[1].matchAll(/(\d+)\s+\d+\s+R/g)) walk(+r[1], depth + 1, res); }
    else if (/\/Type\s*\/Page\b/.test(b)) pages.push([b, res]);
  };
  if (top) walk(+top[1], 0, "");
  return pages.map(([b, res]) => { const c = /\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/.exec(b); return c ? words([...c[1].matchAll(/(\d+)\s+\d+\s+R/g)].map((r) => { const st = streamOf(objs.get(+r[1])); return st ? st.data : ""; }).join("\n"), res, 0) : ""; });
}
const MAC = { 0xca: " ", 0xd0: "\u2013", 0xd1: "\u2014", 0xd2: "\u201c", 0xd3: "\u201d", 0xd4: "\u2018", 0xd5: "\u2019", 0xde: "fi", 0xdf: "fl" };
const W1252 = { 0x85: "\u2026", 0x91: "\u2018", 0x92: "\u2019", 0x93: "\u201c", 0x94: "\u201d", 0x95: "\u2022", 0x96: "\u2013", 0x97: "\u2014" };
/** The text a content stream shows: Tj, TJ, ' and ", a new line at each line move. `font` gives a font's reader by its
    name on the page, `form` the text of a block drawn with Do. */
function shown(c, font, form) {
  let out = "", i = 0, read = (t) => t, at = null; const saved = []; const n = c.length, stack = [];
  const ESC = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" };
  while (i < n) {
    const ch = c[i];
    if (ch === "(") {
      let depth = 1, j = i + 1, str = "";
      while (j < n) {
        const x = c[j];
        if (x === "\\") { const y = c[j + 1]; if (ESC[y]) { str += ESC[y]; j += 2; } else if (/[0-7]/.test(y)) { const o = /^[0-7]{1,3}/.exec(c.slice(j + 1, j + 4))[0]; str += String.fromCharCode(parseInt(o, 8)); j += 1 + o.length; } else if (y === "\n" || y === "\r") j += 2; else { str += y; j += 2; } continue; }
        if (x === "(") depth++; else if (x === ")" && !--depth) break;
        str += x; j++;
      }
      stack.push({ s: str }); i = j + 1; continue;
    }
    if (ch === "<" && c[i + 1] !== "<") { const j = c.indexOf(">", i), hex = c.slice(i + 1, j).replace(/\s/g, ""); let str = ""; for (let k = 0; k < hex.length; k += 2) str += String.fromCharCode(parseInt((hex.slice(k, k + 2) + "0").slice(0, 2), 16)); stack.push({ s: str }); i = j + 1; continue; }
    if (ch === "[") { stack.push({ open: true }); i++; continue; }
    if (ch === "]") { const arr = []; while (stack.length && !stack[stack.length - 1].open) arr.unshift(stack.pop()); stack.pop(); stack.push({ arr }); i++; continue; }
    if (/\s/.test(ch)) { i++; continue; }
    if (ch === "%") { const e = c.indexOf("\n", i); i = e < 0 ? n : e; continue; }
    if (ch === "/") { let j = i + 1; while (j < n && !/[\s()[\]<>/%]/.test(c[j])) j++; stack.push({ name: c.slice(i, j) }); i = j; continue; }
    let j = i; while (j < n && !/[\s()[\]<>/%]/.test(c[j])) j++;
    if (j === i) { i++; continue; }
    const tok = c.slice(i, j); i = j;
    if (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(tok)) { stack.push({ num: +tok }); continue; }
    if (tok === "Tj" || tok === "'" || tok === '"') { const t = stack.pop(); if (tok !== "Tj") out += "\n"; if (t && t.s != null) out += read(t.s); }
    else if (tok === "TJ") { const t = stack.pop(); if (t && t.arr) for (const x of t.arr) { if (x.s != null) out += read(x.s); else if (x.num != null && x.num < -200) out += " "; } }
    else if (tok === "Tf") { const f = stack[stack.length - 2]; read = (f && f.name && font(f.name)) || ((t) => t); }
    else if (tok === "q") saved.push(read); else if (tok === "Q") read = saved.pop() || read;
    else if (tok === "Do") { const f = stack[stack.length - 1]; if (f && f.name) out += form(f.name); }
    else if (tok === "Tm") { const y = stack[stack.length - 1], v = y && y.num; if (at != null && v !== at) out += "\n"; at = v; }
    else if (tok === "T*" || tok === "ET") out += "\n";
    else if (tok === "Td" || tok === "TD") { const y = stack[stack.length - 1]; out += y && y.num ? "\n" : " "; }
    stack.length = 0;
  }
  return out;
}
const label = (rel) => plain(path.basename(String(rel)).replace(/\.(pdf|txt|eml|md)$/i, ""));

/* ── Quotes: word for word, ignoring only spacing, line breaks and curly quote marks ── */
export const qnorm = (s) => String(s || "").normalize("NFKC").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\s\u00a0]+/g, " ").trim().toLowerCase();
/** Why this quote can't stand, or null when its words are in the file (and on the page, for a PDF) as written. */
export function quoteProblem(src) {
  if (!src || typeof src !== "object") return "a deadline needs its source: { file, quote } and, for a PDF, the page";
  const pages = fileText(src.file);
  if (!pages) return `"${src.file || ""}" is not a PDF, email, text or markdown file in this cabinet. Give its path from the cabinet's folder`;
  const words = qnorm(src.quote);
  if (words.split(" ").filter(Boolean).length < 4) return "a quote is the whole sentence, at least four words, copied from the file";
  if (words.length > 600) return "a quote is one sentence, at most 600 characters";
  const pdf = /\.pdf$/i.test(src.file);
  if (pdf && !(Number.isInteger(src.page) && src.page >= 1 && src.page <= pages.length)) return `give the PDF page the sentence is on, 1 to ${pages.length}`;
  if (!pdf && src.page != null) return "only a PDF has pages. Leave the page out";
  const t = pdf ? pages[src.page - 1] : pages[0];
  if (!qnorm(t).includes(words)) {
    const letters = (t.match(/[a-z]/gi) || []).length;
    if (pdf && (letters < 20 || letters < t.replace(/\s/g, "").length * 0.5)) return `the helper cannot read the words on page ${src.page} of ${label(src.file)}. Ask for a text copy of it`;
    return `the quote is not word for word in ${label(src.file)}${pdf ? ", page " + src.page : ""}. Copy the sentence exactly as the file has it`;
  }
  return null;
}
/** A deadline's date from its sentence: the day, the time it writes, and how the day was worked out. Or a problem. */
export function derive(d, ref = today()) {
  const q = d.source && d.source.quote, written = datesIn(q), time = timeIn(q);
  if (written.length) {
    const days = [...new Set(written.map((x) => dayOf(x, ref)).filter(Boolean))];
    const day = d.day ? (days.includes(d.day) ? d.day : null) : days.length === 1 ? days[0] : null;
    if (!day) return { problem: d.day ? `the sentence writes ${days.join(" and ")}, not ${d.day}` : `the sentence writes ${days.length} dates (${days.join(", ")}). Give the one that is the deadline as "day"` };
    return { day, time, how: `The date is written in the sentence: ${said(day)}.` };
  }
  const rule = ruleIn(q);
  if (!rule) return { problem: "the sentence neither writes a date nor counts days from service. Save it as a task instead" };
  const s = d.served;
  if (!s || !isDay(s.day) || !s.quote) return { problem: `the sentence counts ${rule.n} ${rule.unit} from service. Give "served": { day, quote } with the sentence that says when it was served` };
  const sf = { file: s.file || d.source.file, page: s.page, quote: s.quote };
  if (!/\.pdf$/i.test(sf.file)) delete sf.page;
  const bad = quoteProblem(sf);
  if (bad) return { problem: "the served date's sentence: " + bad };
  if (!datesIn(s.quote).some((x) => dayOf(x, s.day) === s.day)) return { problem: `the served sentence does not write ${s.day}` };
  const c = countFrom(s.day, rule.n, rule.unit);
  if (d.day && d.day !== c.day) return { problem: `the sentence and the served date give ${c.day}, not ${d.day}. Leave "day" out and the helper works it out` };
  return { day: c.day, time, how: c.how, rule };
}

/* ── The desk on disk ── */
const LISTS = ["matters", "deadlines", "documents", "tasks", "inquiries", "messages", "time"];
function ownDesk(desk) {
  const clean = { firm: "", updated: desk.updated };
  const ownRecord = (row) => row && !/\[DEMO\]/.test(JSON.stringify(row));
  clean.matters = (desk.matters || []).filter(ownRecord);
  const ownMatters = new Set(clean.matters.map((m) => m.id));
  for (const list of LISTS) {
    if (list !== "matters") clean[list] = (desk[list] || []).filter((row) => ownRecord(row) && (!row.matter || ownMatters.has(row.matter)));
  }
  clean.unread = (desk.unread || []).filter(ownRecord); clean.reviews = [];
  return clean;
}
/** Starts the firm's own desk: every example item goes, and the name is the firm's. */
export const startOwn = (cur, firm) => commit(Object.assign(ownDesk(cur), { firm: line(plain(firm), 80) }));
export function current() {
  try {
    const l = JSON.parse(fs.readFileSync(FILE, "utf8"));
    const validRows = (rows) => Array.isArray(rows) && rows.every((row) => row && typeof row === "object" && !Array.isArray(row));
    if (!l || !(Array.isArray(l.matters) || Array.isArray(l.deadlines)) ||
        LISTS.some(function (key) { return l[key] !== undefined && !validRows(l[key]); })) throw new Error("The saved matter records are unreadable.");
    for (const k of LISTS) if (!Array.isArray(l[k])) l[k] = [];
    if (isExample(l)) {
      const clean = ownDesk(l);
      if (LISTS.some((key) => clean[key].length)) return clean;
    }
    return l;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const l = { firm: "" }; for (const k of LISTS) l[k] = []; return l;
  }
}
function judged(o, where, problems) { for (const k of Object.keys(o || {})) if (JUDGE.test(k)) problems.push(`${where}: "${k}" is not kept. Nobody here is scored or ranked`); }
const uniqId = (seen, kind, id) => { const k = kind + ":" + id; if (seen.has(k)) return false; seen.add(k); return true; };
const idProblem = (name) => `${name}: the id must be lower case letters, numbers and hyphens, 3 to 80 long, and used once`;
const past = (iso) => iso && !Number.isNaN(Date.parse(iso)) && Date.parse(iso) <= Date.now() + 60000;

// Checks a whole desk and puts it in order, working each deadline's date out again from its sentence (a date set by hand
// stays). Writes nothing. A sentence that has since left its file is flagged, not refused, so the desk still saves.
const mark = (a) => ({ by: line((a && a.by) || "you", 60), on: a && isDay(a.on) ? a.on : today() });
/** What a matter's client owes and holds, copied from the firm's own list. A trust balance below zero is kept, so the page can say so. */
function fee(f, name, problems) {
  const o = { kind: f.kind === "outcome" ? "outcome" : "hourly" };
  for (const k of ["rate", "trust", "low", "unpaid", "paid"]) if (f[k] != null) { if (typeof f[k] === "number" && Number.isFinite(f[k]) && (k === "trust" || f[k] >= 0)) o[k] = Math.round(f[k] * 100) / 100; else problems.push(`${name}: fee "${k}" is a number copied from the firm's own list`); }
  if (f.dueOn) { if (isDay(f.dueOn)) o.dueOn = f.dueOn; else problems.push(`${name}: fee "dueOn" is the day the unpaid invoice was due, written YYYY-MM-DD`); }
  if (f.asOf && isDay(f.asOf)) o.asOf = f.asOf;
  return o;
}
export function build(given) {
  const g = given || {}, problems = [], seen = new Set();
  const l = { firm: line(g.firm, 80), updated: g.updated || null }; for (const k of LISTS) l[k] = [];
  // The made-up example saved from the page (`sample`): its stand-in files are not shipped, so its deadlines and
  // documents stay as the page showed them. `sample` also tells the page it is still the built-in example.
  const stand = isExample(l) && !!g.sample;
  if (stand) l.sample = true;
  for (const m of g.matters || []) {
    const name = `Matter ${m && m.id ? m.id : "(no id)"}`;
    if (!m || !ID.test(m.id || "") || !uniqId(seen, "m", m.id)) { problems.push(idProblem(name)); continue; }
    judged(m, name, problems);
    const o = { id: m.id, name: line(m.name, 100), client: line(m.client, 100), kind: line(m.kind, 40), lawyer: line(m.lawyer, 60), status: m.status === "closed" ? "closed" : "open", people: [] };
    for (const k of ["court", "caseNo", "stage", "from"]) if (m[k]) o[k] = line(m[k], 100);
    if (m.opened) { if (isDay(m.opened)) o.opened = m.opened; else problems.push(`${name}: "opened" is a day written YYYY-MM-DD`); }
    if (m.short) o.short = line(m.short, 24);
    if (m.next) { o.next = line(m.next, 160); if (DASH.test(o.next)) problems.push(`${name}: "next" uses a dash as a break`); }
    if (m.waiting) o.waiting = line(m.waiting, 60);
    if (m.nextHand) o.nextHand = { by: line(m.nextHand.by || "you", 60), on: isDay(m.nextHand.on) ? m.nextHand.on : today() };
    if (m.added) o.added = mark(m.added);
    if (m.team) o.team = m.team.filter((t) => t && line(t.name, 60)).map((t) => { if (!TEAM.includes(t.role)) problems.push(`${name}: ${line(t.name, 60)}'s "role" on the team is one of ${TEAM.join(", ")}`); return { name: line(t.name, 60), role: t.role }; });
    if (m.fee) o.fee = fee(m.fee, name, problems);
    if (m.invoice && isDay(m.invoice.on)) o.invoice = { on: m.invoice.on, by: line(m.invoice.by || "you", 60) };
    if (m.update) {
      const u = typeof m.update === "string" ? { text: m.update } : m.update; o.update = { text: text(u.text, 2000), status: ["asked", "sent"].includes(u.status) ? u.status : "drafted" };
      if (u.hand) o.update.hand = line(u.hand, 60); if (u.on) o.update.on = line(u.on, 40); if (!o.update.text) delete o.update;
    }
    if (!o.name) problems.push(`${name}: the matter needs a name, like "Hale v. Ferncastle Logistics"`);
    if (!o.client) problems.push(`${name}: "client" is who the firm acts for`);
    if (!o.lawyer) problems.push(`${name}: "lawyer" is the responsible lawyer`);
    for (const p of m.people || []) {
      judged(p, name, problems);
      if (!p || !line(p.name, 100)) { problems.push(`${name}: each person needs a name`); continue; }
      if (!ROLES.includes(p.role)) { problems.push(`${name}: ${line(p.name, 60)}'s "role" is one of ${ROLES.join(", ")}`); continue; }
      const q = { role: p.role, name: line(p.name, 100) }; if (p.org) q.org = line(p.org, 100); if (p.email) q.email = line(p.email, 100);
      o.people.push(q);
    }
    l.matters.push(o);
  }
  const matter = (id) => l.matters.find((m) => m.id === id);
  const inMatter = (o, name) => { if (!matter(o.matter)) problems.push(`${name}: "matter" is the id of a matter on the desk`); };
  l.reviews = (g.reviews || []).filter((x) => x && isDay(x.on)).slice(-30).map(mark);
  l.unread = (g.unread || []).filter((x) => x && line(x.label, 100)).slice(0, 20).map((x) => { const o = { label: line(x.label, 100), why: line(x.why, 160) }; if (x.file) o.file = line(x.file, 200); if (matter(x.matter)) o.matter = x.matter; return o; });
  for (const d of g.deadlines || []) {
    const name = `Deadline ${d && d.id ? d.id : "(no id)"}`;
    if (!d || !ID.test(d.id || "") || !uniqId(seen, "d", d.id)) { problems.push(idProblem(name)); continue; }
    judged(d, name, problems);
    const o = { id: d.id, matter: d.matter, what: line(d.what, 120), kind: d.kind, status: ["proposed", "confirmed", "dismissed"].includes(d.status) ? d.status : "proposed", found: d.found };
    if (!matter(o.matter)) problems.push(`${name}: "matter" is the id of a matter on the desk`);
    if (!o.what) problems.push(`${name}: "what" says what is due, like "Answer to the complaint"`);
    else if (DASH.test(o.what)) problems.push(`${name}: "what" uses a dash as a break`);
    if (!KINDS.includes(o.kind)) problems.push(`${name}: "kind" is one of ${KINDS.join(", ")}`);
    if (!past(o.found)) problems.push(`${name}: "found" is when it was found, an ISO time no later than now`);
    if (d.short) o.short = line(d.short, 24);
    if (d.from) o.from = line(d.from, 80);
    for (const k of ["confirmedBy", "confirmedOn", "dismissedBy", "dismissedOn", "askedOn"]) if (d[k]) o[k] = line(d[k], 60);
    if (["asked", "added", "old"].includes(d.calendar)) o.calendar = d.calendar;
    if (o.status === "dismissed" && o.calendar === "asked") delete o.calendar;
    // A date a person added has no paper behind it.
    if (d.added) {
      if (!isDay(d.day)) problems.push(`${name}: "day" is a day written YYYY-MM-DD`);
      o.added = mark(d.added); o.day = d.day; o.how = `Added by ${o.added.by}.`; l.deadlines.push(o); continue;
    }
    const s = d.source || {};
    o.source = { file: String(s.file || ""), quote: text(s.quote, 600), label: line(s.label, 80) || label(s.file) };
    if (s.page != null) o.source.page = s.page;
    if (d.served) { o.served = { day: d.served.day, quote: text(d.served.quote, 600) }; if (d.served.file) o.served.file = String(d.served.file); if (d.served.page != null) o.served.page = d.served.page; }
    o.gone = !stand && !!quoteProblem(o.source);
    if (d.hand && d.hand.day) {
      if (!isDay(d.day)) problems.push(`${name}: a date set by hand is a day written YYYY-MM-DD`);
      o.day = d.day; o.how = line(d.how, 300); o.hand = { day: true, by: line(d.hand.by || "you", 60), on: isDay(d.hand.on) ? d.hand.on : today() };
      if (isDay(d.hand.was)) o.hand.was = d.hand.was; if (d.hand.how) o.hand.how = line(d.hand.how, 300); if (d.rule) o.rule = d.rule;
      const t = timeIn(o.source.quote); if (t) o.time = t;
    } else if (o.gone) { o.day = isDay(d.day) ? d.day : null; o.how = line(d.how, 300); if (!o.day) problems.push(`${name}: its sentence is no longer in its file and it has no day`); }
    else if (stand) {
      if (!isDay(d.day)) problems.push(`${name}: "day" is a day written YYYY-MM-DD`);
      o.day = d.day; o.how = line(d.how, 300); const t = timeIn(o.source.quote); if (t) o.time = t; if (d.rule) o.rule = d.rule;
    }
    else {
      const r = derive(Object.assign({}, d, { source: o.source, day: datesIn(o.source.quote).length ? d.day : undefined }), o.found ? localDay(o.found) : today());
      if (r.problem) problems.push(`${name}: ${r.problem}`);
      else { o.day = r.day; o.how = r.how; if (r.time) o.time = r.time; if (r.rule) o.rule = r.rule; }
    }
    l.deadlines.push(o);
  }
  l.deadlines.sort((a, b) => String(a.day).localeCompare(String(b.day)) || String(a.time || "").localeCompare(String(b.time || "")) || a.id.localeCompare(b.id));
  for (const d of g.documents || []) {
    const name = `Document ${d && d.id ? d.id : "(no id)"}`;
    if (!d || !ID.test(d.id || "") || !uniqId(seen, "f", d.id)) { problems.push(idProblem(name)); continue; }
    const o = { id: d.id, matter: d.matter, title: line(d.title, 120), kind: line(d.kind, 40), day: d.day, file: String(d.file || "") };
    if (d.from) o.from = line(d.from, 80);
    if (!matter(o.matter)) problems.push(`${name}: "matter" is the id of a matter on the desk`);
    if (!o.title) problems.push(`${name}: the document needs a title`);
    if (!isDay(o.day)) problems.push(`${name}: "day" is its date, written YYYY-MM-DD`);
    if (d.draft) o.draft = true;
    if (d.review) o.review = true;
    if (d.reviewed) o.reviewed = mark(d.reviewed);
    if (!stand && !docPath(o.file)) o.gone = true;
    l.documents.push(o);
  }
  l.documents.sort((a, b) => String(b.day).localeCompare(String(a.day)) || a.title.localeCompare(b.title));
  for (const t of g.tasks || []) {
    const name = `Task ${t && t.id ? t.id : "(no id)"}`;
    if (!t || !ID.test(t.id || "") || !uniqId(seen, "t", t.id)) { problems.push(idProblem(name)); continue; }
    judged(t, name, problems);
    const o = { id: t.id, matter: t.matter, text: line(t.text, 160) };
    if (!matter(o.matter)) problems.push(`${name}: "matter" is the id of a matter on the desk`);
    if (t.due) { if (isDay(t.due)) o.due = t.due; else problems.push(`${name}: "due" is a day written YYYY-MM-DD`); }
    if (t.done) { o.done = true; o.by = line(t.by || "you", 60); o.on = isDay(t.on) ? t.on : today(); }
    if (t.hand && t.hand.text) o.hand = { text: true, by: line(t.hand.by || "you", 60), on: isDay(t.hand.on) ? t.hand.on : today() };
    if (t.from) o.from = line(t.from, 80);
    if (t.who) o.who = line(t.who, 60);
    if (t.added) o.added = mark(t.added);
    l.tasks.push(o);
  }
  for (const m of g.messages || []) {
    const name = `Message ${m && m.id ? m.id : "(no id)"}`;
    if (!m || !ID.test(m.id || "") || !uniqId(seen, "c", m.id)) { problems.push(idProblem(name)); continue; }
    judged(m, name, problems);
    const o = { id: m.id, matter: m.matter, via: m.via, who: line(m.who, 80), text: line(m.text, 160), at: m.at };
    inMatter(o, name);
    if (!VIA.includes(o.via)) problems.push(`${name}: "via" is one of ${VIA.join(", ")}`);
    if (!o.who || !o.text) problems.push(`${name}: a message needs "who" it was with and "text", one plain line on what about`);
    if (!past(o.at)) problems.push(`${name}: "at" is when it came in, an ISO time no later than now`);
    if (["open", "asked", "answered"].includes(m.status)) o.status = m.status;
    for (const k of ["file", "from", "askedOn", "doneOn", "doneBy"]) if (m[k]) o[k] = line(m[k], 200);
    if (m.added) o.added = mark(m.added);
    l.messages.push(o);
  }
  l.messages.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  for (const t of g.time || []) {
    const name = `Time ${t && t.id ? t.id : "(no id)"}`;
    if (!t || !ID.test(t.id || "") || !uniqId(seen, "h", t.id)) { problems.push(idProblem(name)); continue; }
    const o = { id: t.id, matter: t.matter, hours: t.hours, text: line(t.text, 160), day: t.day, status: ["approved", "billed", "skipped"].includes(t.status) ? t.status : "proposed" };
    inMatter(o, name);
    if (!(typeof o.hours === "number" && o.hours > 0 && o.hours <= 24)) problems.push(`${name}: "hours" is a number above 0, at most 24`);
    if (!o.text) problems.push(`${name}: "text" says what was done`);
    if (!isDay(o.day) || o.day > addDays(today(), 1)) problems.push(`${name}: "day" is the day it was done, written YYYY-MM-DD`);
    for (const k of ["from", "by", "on", "billedOn"]) if (t[k]) o[k] = line(t[k], 80);
    if (t.added) o.added = mark(t.added);
    l.time.push(o);
  }
  l.time.sort((a, b) => String(b.day).localeCompare(String(a.day)));
  for (const q of g.inquiries || []) {
    const name = `Inquiry ${q && q.id ? q.id : "(no id)"}`;
    if (!q || !ID.test(q.id || "") || !uniqId(seen, "i", q.id)) { problems.push(idProblem(name)); continue; }
    judged(q, name, problems);
    const o = { id: q.id, who: line(q.who, 80), got: q.got, text: line(q.text, 300), status: q.status };
    for (const k of ["email", "org", "file", "from"]) if (q[k]) o[k] = line(q[k], 120);
    if (q.topic) o.topic = line(q.topic, 80);
    if (q.names) o.names = q.names.map((x) => line(x, 80)).filter(Boolean).slice(0, 8);
    if (q.added) o.added = mark(q.added);
    if (q.conflict) o.conflict = q.conflict;
    if (!o.who) problems.push(`${name}: "who" is the name of the person who wrote`);
    if (!past(o.got)) problems.push(`${name}: "got" is when it came in, an ISO time no later than now`);
    if (!o.text) problems.push(`${name}: "text" is what they asked, in one line`);
    if (![...OPEN, "answered", "elsewhere"].includes(o.status)) o.status = q.draft ? "drafted" : "new";
    if (q.draft) o.draft = text(q.draft, 2000);
    if (["new", "drafted"].includes(o.status)) o.status = o.draft ? "drafted" : "new";
    if (o.status === "asked" && !o.draft) problems.push(`${name}: only a draft can be sent for an OK`);
    if (q.hand && q.hand.draft) o.hand = { draft: true, by: line(q.hand.by || "you", 60) };
    for (const k of ["askedOn", "askedBy", "doneOn", "doneBy", "doneHow"]) if (q[k]) o[k] = line(q[k], 60);
    if ((o.status === "answered" || o.status === "elsewhere") && !o.doneOn) o.doneOn = new Date().toISOString();
    l.inquiries.push(o);
  }
  l.inquiries.sort((a, b) => String(a.got).localeCompare(String(b.got)));
  return { l, problems, counts: counts(l) };
}

/* ── The numbers the page shows, worked out the same way ── */
export function counts(l, day = today()) {
  const live = l.deadlines.filter((d) => d.status !== "dismissed");
  const week = live.filter((d) => d.found && localDay(d.found) > addDays(day, -7) && localDay(d.found) <= day);
  const soon = week.filter((d) => d.day >= day && d.day <= addDays(day, 7)).sort((a, b) => a.day.localeCompare(b.day));
  const proposed = live.filter((d) => d.status === "proposed").sort((a, b) => String(a.day).localeCompare(String(b.day)));
  const next = proposed.find((d) => d.day >= day) || proposed[0] || null;
  const strip = []; for (let d = day, k = 0; k < 10; d = addDays(d, 1)) { if (weekday(d) >= 5) continue; strip.push({ day: d, confirmed: live.filter((x) => x.day === d && x.status === "confirmed").length, proposed: live.filter((x) => x.day === d && x.status === "proposed").length }); k++; }
  return {
    foundWeek: week.length, soon: soon.length, soonDays: soon.length ? between(day, soon[0].day) : null, soonest: soon[0] ? soon[0].id : null,
    needsOk: proposed.length, next: next ? next.id : null, late: proposed.filter((d) => d.day < day).length,
    upcoming: live.filter((d) => d.day >= day).length, strip,
    matters: l.matters.filter((m) => m.status === "open").length,
    inquiries: l.inquiries.filter((q) => OPEN.includes(q.status)).length,
    toAnswer: l.messages.filter((m) => m.status === "open").length,
    toReview: l.documents.filter((d) => d.review && !d.reviewed).length,
    timeToApprove: l.time.filter((t) => t.status === "proposed").length,
  };
}

/** The Monday docket review, the same four checks as the page. */
export function docket(l, day = today()) {
  const open = l.matters.filter((m) => m.status === "open"), live = l.deadlines.filter((d) => d.status !== "dismissed" && d.day >= day), ids = (a) => [...new Set(a)];
  const last = (m) => l.messages.filter((x) => x.matter === m.id).map((x) => localDay(x.at)).concat(m.opened || []).sort().pop();
  return {
    noFilingDate: open.filter((m) => !m.caseNo && !live.some((d) => d.matter === m.id && ["filing", "response", "limitation"].includes(d.kind))).map((m) => m.id),
    courtIn7: live.filter((d) => ["hearing", "mediation"].includes(d.kind) && d.day <= addDays(day, 7)).map((d) => d.id),
    draftsDue: live.filter((d) => ["filing", "response"].includes(d.kind) && d.day <= addDays(day, 14) && l.documents.some((x) => x.matter === d.matter && x.draft && x.review && !x.reviewed)).map((d) => d.id),
    quiet: ids(open.filter((m) => { const d = last(m); return d && between(d, day) > 10; }).map((m) => m.id)),
  };
}

const no = (status, message) => Object.assign(new Error(message), { status });

/* ── One save at a time ──
   The page's server and the Legal Assistant write the same file. A save reads the desk, changes it and writes it back, and
   holds the lock for all three, so neither writes over what the other just saved. The lock holds its owner's mark: only
   the owner removes it, and commit() checks the mark right before it writes. */
const LOCK = FILE + ".lock", TAKEOVER = LOCK + ".takeover", MARK = `${process.pid}-${randomUUID()}`;
const BUSY = "Someone else is saving the desk right now. Nothing was changed. Try again in a moment.";
const claim = (file) => { try { fs.writeFileSync(file, MARK, { flag: "wx" }); return true; } catch (e) { if (e.code === "EEXIST") return false; throw e; } };
const old = (file, ms = 10000) => { try { return Date.now() - fs.statSync(file).mtimeMs > ms; } catch (e) { if (e.code === "ENOENT") return false; throw e; } };
// A lock is left over only when its process is gone, so one that is slow or paused keeps it. The number of a process that
// is gone can be given to another one, so after ten minutes it counts as left over in any case. A save takes far less.
const running = (file) => {
  let pid = 0; try { pid = parseInt(fs.readFileSync(file, "utf8"), 10) || 0; } catch (e) { if (e.code !== "ENOENT") throw e; }
  if (!pid || pid === process.pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
};
const left = (file) => old(file) && (!running(file) || old(file, 600000));
const mine = () => { try { return fs.readFileSync(LOCK, "utf8") === MARK; } catch (e) { if (e.code === "ENOENT") return false; throw e; } };
function locked(work) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  for (const until = Date.now() + 15000; !claim(LOCK);) {
    if (left(LOCK) && claim(TAKEOVER)) { try { if (left(LOCK)) fs.rmSync(LOCK, { force: true }); } finally { fs.rmSync(TAKEOVER, { force: true }); } continue; }
    if (left(TAKEOVER)) fs.rmSync(TAKEOVER, { force: true });
    if (Date.now() > until) throw no(409, BUSY);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  }
  try { return work(); } finally { if (mine()) fs.rmSync(LOCK, { force: true }); }
}

// Writes the desk. Answered inquiries and closed tasks fall off after two months; so do deadlines long past.
export function commit(l, fresh) {
  const from = addDays(today(), -60);
  const out = Object.assign({}, l, {
    updated: new Date().toISOString(),
    inquiries: l.inquiries.filter((q) => OPEN.includes(q.status) || !q.doneOn || localDay(q.doneOn) >= from),
    deadlines: l.deadlines.filter((d) => !d.day || d.day >= from || d.status === "proposed"),
    tasks: l.tasks.filter((t) => !t.done || t.on >= from),
    messages: l.messages.filter((m) => m.status === "open" || m.status === "asked" || localDay(m.at) >= addDays(today(), -365)),
    time: l.time.filter((t) => t.status === "proposed" || t.status === "approved" || t.day >= from),
  });
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(out, null, 1) + "\n");
  if (!mine()) { fs.rmSync(tmp, { force: true }); throw no(409, BUSY); }
  // fresh: only when there is no desk yet. A link never replaces a file that is there.
  if (fresh) { try { fs.linkSync(tmp, FILE); } finally { fs.rmSync(tmp, { force: true }); } } else fs.renameSync(tmp, FILE);
  return out;
}

/* ── An agent's write laid over what is on disk now ──
   Every sentence it cites must be word for word in its file now, and its date must follow from that sentence. A
   deadline a lawyer confirmed, dismissed, sent to the calendar or re-dated is left alone; a task someone ticked or
   rewrote stays theirs; an inquiry waiting in the chat or answered is left alone, and a draft the lawyer edited stays
   theirs. A draft that promises an outcome, a fee or money, or advises, is refused. */
export function merge(cur, incoming) {
  const kept = [], refused = [], inc = incoming || {};
  const out = JSON.parse(JSON.stringify(cur));
  for (const k of LISTS) for (const g of inc[k] || []) for (const f of Object.keys(g || {})) if (JUDGE.test(f)) refused.push(`${k} ${g.id}: "${f}" is not kept. Nobody here is scored or ranked`);
  // Once the desk is the firm's own, nothing from the made-up example comes back into it.
  if (!isExample(cur)) for (const k of LISTS) for (const g of inc[k] || []) if (g && /\[DEMO\]/.test(JSON.stringify(g))) refused.push(`${k} ${g.id || ""}: that is the made-up example's, tagged [DEMO]. Write only what came from the firm's own mail or files`);
  // The page shows these on one line, so a long one is sent back to be shortened, never cut in the middle of a word.
  for (const [k, f, max] of [["tasks", "text", 120], ["messages", "text", 120], ["time", "text", 120], ["matters", "next", 160], ["deadlines", "what", 60], ["inquiries", "text", 300]]) for (const g of inc[k] || []) if (g && line(g[f], 5000).length > max) refused.push(`${k} ${g.id}: "${f}" is longer than ${max} characters. Say it shorter`);
  if (inc.firm) out.firm = inc.firm;
  if (Array.isArray(inc.unread)) out.unread = inc.unread;
  const nowIso = new Date().toISOString();
  for (const g of inc.matters || []) {
    if (!g || !g.id) { refused.push("a matter without an id"); continue; }
    const e = out.matters.find((m) => m.id === g.id), n = Object.assign({}, g); for (const k of ["added", "nextHand", "invoice"]) delete n[k];
    if (n.update != null) {
      const u = String((n.update && n.update.text) || n.update || "");
      if (DASH.test(u)) refused.push(`Matter ${g.id}: the update uses a dash as a break. Write two sentences instead`);
      if (PROMISE.test(u)) refused.push(`Matter ${g.id}: the update promises an outcome, a fee or money, or tells the client what to do ("${PROMISE.exec(u)[0]}")`);
      if (e && e.update && (e.update.hand || e.update.status === "asked")) { if (u !== e.update.text) kept.push(`${e.id}: kept the client update ${e.update.hand ? e.update.hand + " wrote" : "waiting for an OK in the chat"}`); delete n.update; }
      else n.update = { text: u };
    }
    if (!e) { out.matters.push(n); continue; }
    if (e.nextHand && n.next != null && n.next !== e.next) { kept.push(`${e.id}: kept the next step ${e.nextHand.by} wrote`); delete n.next; }
    Object.assign(e, n);
  }
  for (const g of inc.deadlines || []) {
    if (!g || !g.id) { refused.push("a deadline without an id"); continue; }
    if (out.deadlines.some((d) => d.id === g.id && d.added)) { kept.push(`${g.id}: added by hand, left as it is`); continue; }
    const bad = quoteProblem(g.source);
    if (bad) { refused.push(`Deadline ${g.id}: ${bad}`); continue; }
    const e = out.deadlines.find((d) => d.id === g.id);
    const r = derive(g, e && e.found ? localDay(e.found) : today());
    if (r.problem) { refused.push(`Deadline ${g.id}: ${r.problem}`); continue; }
    const fresh = { id: g.id, matter: g.matter, what: g.what, kind: g.kind, source: g.source, served: g.served, day: r.day };
    for (const k of ["short", "from"]) if (g[k]) fresh[k] = g[k];
    if (!e) { out.deadlines.push(Object.assign(fresh, { status: "proposed", found: nowIso })); continue; }
    if (e.hand && e.hand.day) { kept.push(`${e.id}: kept ${e.day}, the date ${e.hand.by} set by hand`); continue; }
    if (e.status !== "proposed") { kept.push(`${e.id}: ${e.status} by the lawyer, left as it is`); continue; }
    if (e.calendar) { kept.push(`${e.id}: sent to the calendar, left as it is`); continue; }
    Object.assign(e, fresh);
  }
  for (const g of inc.documents || []) {
    if (!g || !g.id) { refused.push("a document without an id"); continue; }
    if (!docPath(g.file)) { refused.push(`Document ${g.id}: "${g.file || ""}" is not a PDF, email, text or markdown file in this cabinet`); continue; }
    const e = out.documents.find((d) => d.id === g.id), n = Object.assign({}, g); delete n.reviewed;
    if (!e) out.documents.push(n); else Object.assign(e, n);
  }
  for (const g of inc.messages || []) {
    if (!g || !g.id) { refused.push("a message without an id"); continue; }
    if (g.file && !docPath(g.file)) { refused.push(`Message ${g.id}: "${g.file}" is not a file in this cabinet`); continue; }
    const e = out.messages.find((m) => m.id === g.id), n = Object.assign({}, g); for (const k of ["added", "askedOn", "doneOn", "doneBy", "status", "waiting"]) delete n[k];
    if (!e) { if (g.waiting) n.status = "open"; out.messages.push(n); continue; }
    if (e.added) { kept.push(`${e.id}: logged by hand, left as it is`); continue; }
    if (e.status !== "asked" && e.status !== "answered" && g.waiting != null) { if (g.waiting) e.status = "open"; else delete e.status; }
    Object.assign(e, n);
  }
  for (const g of inc.time || []) {
    if (!g || !g.id) { refused.push("a time entry without an id"); continue; }
    const e = out.time.find((t) => t.id === g.id), n = Object.assign({}, g); for (const k of ["added", "status", "by", "on", "billedOn"]) delete n[k];
    if (g.status && g.status !== "proposed") kept.push(`${g.id}: only a lawyer approves time`);
    if (!e) out.time.push(n); else if (e.status !== "proposed" || e.added) kept.push(`${e.id}: ${e.added ? "logged by hand" : e.status}, left as it is`); else Object.assign(e, n);
  }
  for (const g of inc.tasks || []) {
    if (!g || !g.id) { refused.push("a task without an id"); continue; }
    const e = out.tasks.find((t) => t.id === g.id), n = Object.assign({}, g); for (const k of ["done", "by", "on", "hand", "added"]) delete n[k];
    if (g.done) kept.push(`${g.id}: only a person ticks a task`);
    if (!e) { out.tasks.push(n); continue; }
    if (e.hand && e.hand.text && g.text != null && g.text !== e.text) { kept.push(`${e.id}: kept the words ${e.hand.by} wrote`); delete n.text; }
    Object.assign(e, n);
  }
  for (const g of inc.inquiries || []) {
    if (!g || !g.id) { refused.push("an inquiry without an id"); continue; }
    if (g.draft != null) {
      const a = String(g.draft);
      if (DASH.test(a)) refused.push(`Inquiry ${g.id}: the draft uses a dash as a break. Write two sentences instead`);
      if (PROMISE.test(a)) refused.push(`Inquiry ${g.id}: the draft promises an outcome, a fee or money, or tells them what to do ("${PROMISE.exec(a)[0]}"). A first reply only thanks them, asks for what the lawyer needs and offers a call`);
    }
    const e = out.inquiries.find((q) => q.id === g.id), n = Object.assign({}, g); for (const k of ["hand", "added", "conflict", "askedOn", "askedBy", "doneOn", "doneBy", "doneHow"]) delete n[k];
    if (!e) { out.inquiries.push(Object.assign(n, { status: g.draft ? "drafted" : "new" })); continue; }
    if (e.status === "answered" || e.status === "elsewhere") { kept.push(`${e.id}: already answered, left as it is`); continue; }
    if (e.status === "asked") { kept.push(`${e.id}: waiting for an OK in the chat, left as it is`); continue; }
    if (e.hand && e.hand.draft && g.draft != null && g.draft !== e.draft) { kept.push(`${e.id}: kept the draft ${e.hand.by} wrote`); delete n.draft; }
    Object.assign(e, n, { status: (n.draft != null ? n.draft : e.draft) ? "drafted" : "new" });
  }
  // Every open inquiry is checked against the desk as it will be, and the check is saved with it.
  if (!refused.length) for (const q of out.inquiries) if (OPEN.includes(q.status) || !q.conflict) q.conflict = checkInquiry(q, out);
  return { given: out, kept, refused };
}

/* ── Conflict check: a name across the matters, the filed mail and the documents, each hit with its passage ── */
const MAIL = /\.eml$/i;
function filesUnder(dir, out = []) {
  let list; try { list = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { return out; }
  for (const e of list) {
    if (e.name.startsWith(".")) continue;
    const rel = dir + "/" + e.name;
    if (e.isDirectory()) filesUnder(rel, out); else if (DOCX.test(e.name)) out.push(rel);
  }
  return out;
}
/** The passages of a page: each email header, then sentences of paragraphs, as the file writes them. */
function passages(t, mail) {
  const out = []; let body = String(t).replace(/\r\n?/g, "\n");
  if (mail) { const i = body.indexOf("\n\n"); const head = i < 0 ? body : body.slice(0, i); body = i < 0 ? "" : body.slice(i + 2); for (const h of head.split("\n")) if (/^(From|To|Cc|Subject):/i.test(h)) out.push(h.trim()); }
  for (const para of body.split(/\n\s*\n/)) {
    const flat = para.replace(/\s+/g, " ").trim(); if (!flat) continue;
    for (const s of flat.split(/(?<=[.!?])\s+(?=[A-Z"(])/)) out.push(s);
  }
  return out;
}
function headerOf(t, k) { const m = new RegExp("^" + k + ":\\s*(.*)$", "mi").exec(String(t).split(/\r?\n\r?\n/)[0]); return m ? m[1].trim() : ""; }
export function conflict(name, l = current()) {
  const n = qnorm(plain(name));
  if ((n.match(/[a-z0-9]/g) || []).length < 3) return { problem: "Type at least three letters of a name." };
  const re = new RegExp("(?:^|[^a-z0-9])" + n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+") + "(?=$|[^a-z0-9])", "i");
  // Once the desk is the firm's own, the example's stand-in files are never searched: no example name shows again.
  const hits = [], files = filesUnder("matters").concat(filesUnder("inquiries")).filter((f) => isExample(l) || !/\[DEMO\]/.test(f));
  const mails = files.filter((f) => MAIL.test(f)), docs = files.filter((f) => !MAIL.test(f));
  for (const m of l.matters) {
    const where = { kind: "matter", matter: m.id, label: m.name };
    for (const [k, v] of [["Matter", m.name], ["Client", m.client]]) if (re.test(qnorm(v))) hits.push(Object.assign({ passage: `${k}: ${v}` }, where));
    for (const p of m.people) { const v = p.name + (p.org ? ", " + p.org : ""); if (re.test(qnorm(v)) && !(p.role === "client" && qnorm(p.name) === qnorm(m.client))) hits.push(Object.assign({ passage: `${p.role.charAt(0).toUpperCase() + p.role.slice(1)}: ${v}` }, where)); }
  }
  for (const f of files) {
    const pages = fileText(f) || [], mail = MAIL.test(f), mt = f.split("/")[0] === "matters" ? f.split("/")[1] : null;
    const lab = mail ? `Email from ${headerOf(pages[0], "From").replace(/\s*<.*>$/, "") || "unknown"}${headerOf(pages[0], "Subject") ? ": " + headerOf(pages[0], "Subject") : ""}` : label(f);
    pages.forEach((t, i) => { for (const p of passages(t, mail)) if (re.test(qnorm(p))) hits.push({ kind: mail ? "email" : "document", matter: l.matters.some((m) => m.id === mt) ? mt : undefined, label: lab, file: f, page: /\.pdf$/i.test(f) ? i + 1 : undefined, passage: p.slice(0, 400) }); });
  }
  const shown = hits.slice(0, 60);
  return { name: line(plain(name), 80), hits: shown, more: hits.length - shown.length, searched: { matters: l.matters.length, emails: mails.length, documents: docs.length } };
}

/** The conflict check saved with an inquiry: the person, who they name and any client or other side their words name,
    looked for in the matters and the matters' files. A name a lawyer cleared stays cleared until it turns up somewhere new. */
export function checkInquiry(q, l = current()) {
  const names = [...new Set([q.who, q.org, ...(q.names || [])].map((x) => line(plain(x), 80)).filter((x) => (x.match(/[a-z0-9]/gi) || []).length >= 3))], hits = [];
  const add = (h) => { if (hits.length < 6 && !hits.some((x) => x.matter === h.matter && x.name === h.name)) hits.push(h); };
  const words = qnorm([q.text, q.topic, ...names].join(" "));
  for (const m of l.matters) for (const p of [{ name: m.client, role: "client" }, ...(m.people || [])]) {
    if (!p.name || p.role === "judge" || p.role === "our counsel") continue;
    const key = qnorm(plain(p.name)).split(/[ ,]+/).slice(0, 2).join(" ");
    if (key.length >= 5 && new RegExp("(?:^|[^a-z0-9])" + key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=$|[^a-z0-9])").test(words)) add({ name: plain(p.name), matter: m.id, as: p.role });
  }
  let searched = { matters: l.matters.length, emails: 0, documents: 0 };
  for (const n of names) {
    const r = conflict(n, l); if (r.problem) continue; searched = r.searched;
    for (const h of r.hits) if (h.matter && (h.kind === "matter" || (h.file !== q.file && /^matters\//.test(h.file)))) add(h.kind === "matter" ? { name: n, matter: h.matter, as: "", passage: h.passage } : { name: n, matter: h.matter, passage: h.passage, file: h.file, page: h.page });
  }
  const one = hits.filter((h, i) => !hits.some((x, j) => j < i && x.matter === h.matter && (qnorm(x.name).startsWith(qnorm(h.name)) || qnorm(h.name).startsWith(qnorm(x.name)))));
  const c = q.conflict && q.conflict.cleared, out = { on: today(), names, searched, hits: one };
  if (c && one.length && one.every((h) => (c.matters || []).includes(h.matter))) out.cleared = c;
  return out;
}

/** The words around a deadline's sentence, so the page can show it where it is written. */
export function around(id, l = current()) {
  const d = l.deadlines.find((x) => x.id === id), s = d && d.source, pages = s && fileText(s.file); if (!pages) return { before: [], after: [] };
  const t = String(pages[(s.page || 1) - 1] || ""), body = MAIL.test(s.file) ? t.replace(/\r\n?/g, "\n").split(/\n\s*\n/).slice(1).join("\n\n") : t;
  const flat = body.replace(/\s+/g, " ").trim(), low = qnorm(flat), i = low.indexOf(qnorm(s.quote)); if (i < 0) return { before: [], after: [] };
  const cut = (x) => x.split(/(?<=[.!?:])\s+(?=[A-Z"(])/).map((y) => y.trim()).filter(Boolean);
  const out = { before: cut(flat.slice(0, i)).slice(-2).map((x) => x.slice(-300)), after: cut(flat.slice(i + qnorm(s.quote).length)).slice(0, 2).map((x) => x.slice(0, 300)) };
  if (MAIL.test(s.file)) out.mail = { from: headerOf(t, "From").replace(/\s*<.*>$/, ""), to: headerOf(t, "To"), subject: headerOf(t, "Subject") };
  return out;
}

/* ── What the lawyers do by hand. Each returns { latest, message } or throws { status, message } ── */
export const apply = (route, b, by) => locked(() => change(route, b, by));
function change(route, b, by) {
  let cur = current(); const who = line(by || "you", 60), now = new Date().toISOString(), hand = { by: who, on: today() };
  // The page shows the firm's own view while the example is still on disk: the example goes before anything is saved.
  if (b.own && isExample(cur)) cur = startOwn(cur, "");
  let message, note;
  const find = (list, what) => { const x = cur[list].find((y) => y.id === b.id); if (!x) throw no(404, `That ${what} is not here any more. Reload and try again.`); return x; };
  const fresh = (list, what) => { if (!ID.test(b.id || "") || cur[list].some((x) => x.id === b.id)) throw no(409, `That ${what} is already here.`); if (list !== "matters" && list !== "inquiries" && !cur.matters.some((m) => m.id === b.matter)) throw no(404, "Choose a matter first."); };
  const need = (v, max, what) => { const t = line(v, max); if (!t) throw no(400, what); return t; };
  // Undo takes back only what a person added.
  const drop = (list, what) => { const x = find(list, what); if (!x.added) throw no(409, `Only a ${what} you added can be taken away.`); cur[list] = cur[list].filter((y) => y !== x); message = `${who} took a ${what} back`; };
  const demo = isExample(cur) ? " [DEMO]" : "";
  if (route === "deadline" && b.add) {
    fresh("deadlines", "date"); if (!isDay(b.day)) throw no(400, "Choose the date it is due."); if (!KINDS.includes(b.kind)) throw no(400, "Choose a type.");
    cur.deadlines.push({ id: b.id, matter: b.matter, what: need(b.what, 120, "Say what is due."), kind: b.kind, day: b.day, status: "confirmed", confirmedBy: who, confirmedOn: today(), found: now, added: hand });
    message = `${who} added a date`;
  } else if (route === "deadline" && b.action === "remove") drop("deadlines", "date");
  else if (route === "deadline") {
    const d = cur.deadlines.find((x) => x.id === b.id);
    if (!d) throw no(404, "That deadline is not here any more. Reload and try again.");
    if (b.action === "confirm") {
      if (d.status === "dismissed") throw no(409, "This one is marked not a deadline. Bring it back first.");
      if (d.status === "confirmed" && !b.calendar) throw no(409, "This deadline is already confirmed.");
      if (b.calendar && d.calendar === "asked") throw no(409, "This deadline is already in the chat for your OK.");
      if (b.calendar && d.calendar === "added") throw no(409, "This deadline is already on your calendar.");
      if (d.status === "proposed" && !cur.sample && !d.added && quoteProblem(d.source)) throw no(409, "Its sentence is no longer in its file. Ask for it to be found again first.");
      if (d.status !== "confirmed") { d.status = "confirmed"; d.confirmedBy = who; d.confirmedOn = today(); }
      if (b.calendar) { d.calendar = "asked"; d.askedOn = now; }
      message = `${who} confirmed a deadline`;
    } else if (b.action === "unconfirm") {
      if (d.status !== "confirmed" || d.added) throw no(409, "Only a deadline you confirmed can go back.");
      if (d.calendar === "added") throw no(409, "This one is on your calendar. Take it off there first.");
      d.status = "proposed"; for (const k of ["confirmedBy", "confirmedOn", "calendar", "askedOn"]) delete d[k];
      message = `${who} took a confirmation back`;
    } else if (b.action === "undate") {
      if (!d.hand || !d.hand.was) throw no(409, "This date was not changed by hand.");
      d.day = d.hand.was; d.how = d.hand.how || d.how; delete d.hand;
      message = `${who} put a deadline's date back`;
    } else if (b.action === "day") {
      if (!isDay(b.day)) throw no(400, "Choose the date it is due.");
      if (d.status === "dismissed") throw no(409, "This one is marked not a deadline. Bring it back first.");
      if (b.day === d.day) return { latest: cur, note: "unchanged" };
      const was = d.hand && d.hand.was ? d.hand.was : d.day, how = d.hand && d.hand.how ? d.hand.how : d.how;
      d.day = b.day; if (d.added) d.added = hand; else d.hand = { day: true, by: who, on: today(), was, how };
      d.how = `Changed by hand by ${who}. The sentence gave ${said(was)}.`;
      if (d.calendar === "added") d.calendar = "old"; else if (d.calendar === "asked") delete d.calendar;
      message = `${who} changed a deadline's date`;
    } else if (b.action === "dismiss") {
      if (d.status !== "proposed" && !d.added) throw no(409, "Only a deadline waiting for your OK can be marked not a deadline.");
      if (d.calendar) throw no(409, "This one is in the chat for the calendar. Answer there first.");
      d.status = "dismissed"; d.dismissedBy = who; d.dismissedOn = today();
      message = `${who} marked something not a deadline`;
    } else if (b.action === "restore") {
      if (d.status !== "dismissed") throw no(409, "Only one marked not a deadline can be brought back.");
      d.status = d.added ? "confirmed" : "proposed"; delete d.dismissedBy; delete d.dismissedOn;
      message = `${who} brought a deadline back`;
    } else if (b.action === "unask") {
      if (d.calendar !== "asked") throw no(409, "This deadline is not waiting in the chat.");
      delete d.calendar; delete d.askedOn;
      message = `${who} took a calendar request back`;
    } else throw no(400, "That is not something a deadline can do.");
  } else if (route === "task") {
    if (b.add) {
      if (!ID.test(b.id || "")) throw no(400, "The task needs an id.");
      if (cur.tasks.some((t) => t.id === b.id)) throw no(409, "That task is already here.");
      if (!cur.matters.some((m) => m.id === b.matter)) throw no(404, "That matter is not here any more. Reload and try again.");
      const t = line(b.text, 400); if (!t) throw no(400, "A task needs words.");
      if (t.length > 160) throw no(400, "A task is at most 160 characters.");
      if (b.due && !isDay(b.due)) throw no(400, "Choose the day it is due.");
      cur.tasks.push({ id: b.id, matter: b.matter, text: t, due: b.due || undefined, hand: { text: true, by: who, on: today() }, added: hand });
      message = `${who} added a task`;
    } else if (b.action === "remove") drop("tasks", "task");
    else {
      const t = cur.tasks.find((x) => x.id === b.id);
      if (!t) throw no(404, "That task is not here any more. Reload and try again.");
      if (b.text != null) {
        const x = line(b.text, 400);
        if (!x) throw no(400, "A task needs words.");
        if (x.length > 160) throw no(400, "A task is at most 160 characters.");
        if (x === t.text) return { latest: cur, note: "unchanged" };
        t.text = x; t.hand = { text: true, by: who, on: today() };
        message = `${who} edited a task`;
      }
      if (b.done != null) {
        if (b.done) { t.done = true; t.by = who; t.on = today(); } else { delete t.done; delete t.by; delete t.on; }
        message = `${who} ${b.done ? "ticked" : "unticked"} a task`;
      }
      if (!message) throw no(400, "Say what changes: the words, or done.");
    }
  } else if (route === "matter") {
    if (b.add) {
      fresh("matters", "matter");
      const client = need(b.client, 60, "Say who the client is."), other = line(b.other, 60), lawyer = need(b.lawyer, 60, "Say which lawyer is responsible.");
      const m = { id: b.id, name: (other ? `${client} v. ${other}` : client) + demo, client, kind: line(b.kind, 40), lawyer, status: "open", opened: today(), people: [{ role: "client", name: client, email: line(b.email, 100) || undefined }], next: "Record the filing deadline.", added: hand };
      if (other) m.people.push({ role: "opposing party", name: other });
      // Opening a matter is when a conflict matters most: both names are looked for in the other matters.
      const c = checkInquiry({ who: client, org: other, text: "" }, cur); if (c.hits.length) note = { clash: c.hits[0] };
      cur.matters.push(m); message = `${who} opened a matter`;
    } else if (b.action === "remove") {
      if (["deadlines", "documents", "tasks", "messages", "time"].some((k) => cur[k].some((x) => x.matter === b.id))) throw no(409, "This matter already has records in it."); drop("matters", "matter");
    } else {
      const m = find("matters", "matter");
      if (b.next != null) { const t = line(b.next, 160); if (t) { m.next = t; m.nextHand = hand; } else { delete m.next; delete m.nextHand; } message = `${who} set a next step`; }
      else if (b.update != null) {
        const t = text(b.update, 2000); if (!t) throw no(400, "An update needs words."); if (m.update && m.update.status === "asked") throw no(409, "This update is in the chat, waiting for your OK. Take it back first.");
        m.update = { text: t, hand: who, status: "drafted" }; message = `${who} edited a client update`;
      } else if (b.action === "update-asked") {
        if (!m.update) throw no(409, "There is no update to send yet."); if (PROMISE.test(m.update.text)) throw no(409, `This update promises an outcome, a fee or money, or tells them what to do ("${PROMISE.exec(m.update.text)[0]}"). Change those words first.`);
        m.update.status = "asked"; m.update.on = now; message = `${who} sent a client update for approval`;
      } else if (b.action === "update-reopen") { if (m.update) { m.update.status = "drafted"; delete m.update.on; } message = `${who} took a client update back`; }
      else if (b.action === "invoice-asked") { m.invoice = hand; message = `${who} asked for an invoice`; }
      else if (b.action === "invoice-reopen") { delete m.invoice; message = `${who} took an invoice back`; }
      else throw no(400, "That is not something a matter can do.");
    }
  } else if (route === "message") {
    if (b.add) {
      fresh("messages", "message"); if (!VIA.includes(b.via)) throw no(400, "Choose a call, an email or a text.");
      cur.messages.push({ id: b.id, matter: b.matter, via: b.via, who: need(b.who, 80, "Say who it was with."), text: need(b.text, 160, "Say what it was about."), at: now, added: hand }); message = `${who} logged a ${b.via}`;
    } else if (b.action === "remove") drop("messages", "message");
    else {
      const m = find("messages", "message");
      if (b.action === "asked") { if (m.status !== "open") throw no(409, "This one is not waiting for an answer."); m.status = "asked"; m.askedOn = now; message = `${who} asked for a reply`; }
      else if (b.action === "answered") { m.status = "answered"; m.doneOn = now; m.doneBy = who; message = `${who} marked a message answered`; }
      else if (b.action === "reopen") { m.status = "open"; for (const k of ["askedOn", "doneOn", "doneBy"]) delete m[k]; message = `${who} took a message back`; }
      else throw no(400, "That is not something a message can do.");
    }
  } else if (route === "document") {
    const d = find("documents", "paper");
    if (b.action === "reviewed") d.reviewed = hand; else if (b.action === "unreviewed") delete d.reviewed; else throw no(400, "That is not something a paper can do.");
    message = `${who} ${b.action === "reviewed" ? "reviewed a paper" : "put a paper back to review"}`;
  } else if (route === "time") {
    if (b.add) {
      fresh("time", "time entry"); if (!(typeof b.hours === "number" && b.hours > 0 && b.hours <= 24)) throw no(400, "Hours are a number above 0, at most 24.");
      cur.time.push({ id: b.id, matter: b.matter, hours: b.hours, text: need(b.text, 160, "Say what you did."), day: today(), status: "approved", by: who, on: today(), added: hand }); message = `${who} logged time`;
    } else if (b.action === "remove") drop("time", "time entry");
    else {
      const t = find("time", "time entry"); if (t.status === "billed") throw no(409, "This time is already on an invoice.");
      if (b.action === "approve") { t.status = "approved"; t.by = who; t.on = today(); } else if (b.action === "skip") t.status = "skipped"; else if (b.action === "reopen") { t.status = "proposed"; delete t.by; delete t.on; } else throw no(400, "That is not something time can do.");
      message = `${who} ${{ approve: "approved", skip: "left out", reopen: "took back" }[b.action]} a time entry`;
    }
  } else if (route === "review") {
    cur.reviews = (cur.reviews || []).filter((x) => x.on !== today()); if (b.action === "done") cur.reviews.push(hand); else if (b.action !== "undo") throw no(400, "That is not something a review can do.");
    message = b.action === "done" ? `${who} did the docket review` : `${who} took the docket review back`;
  } else if (route === "inquiry" && b.add) {
    fresh("inquiries", "inquiry");
    const q = { id: b.id, who: need(b.who, 80, "Say who it is.") + demo, text: need(b.text, 300, "Say what they need."), email: line(b.email, 120) || undefined, got: now, status: "new", added: hand };
    q.conflict = checkInquiry(q, cur); if (q.conflict.hits.length) note = { clash: q.conflict.hits[0] }; cur.inquiries.push(q); message = `${who} added an inquiry`;
  } else if (route === "inquiry" && b.action === "remove") drop("inquiries", "inquiry");
  else if (route === "inquiry") {
    const q = cur.inquiries.find((x) => x.id === b.id);
    if (!q) throw no(404, "That inquiry is not here any more. Reload and try again.");
    if (b.draft != null) {
      const a = text(b.draft, 3000);
      if (!a) throw no(400, "A draft needs words.");
      if (a.length > 2000) throw no(400, "A draft is at most 2000 characters. Keep it short.");
      if (q.status === "answered" || q.status === "elsewhere") throw no(409, "This inquiry is already answered.");
      if (q.status === "asked") throw no(409, "This draft is in the chat, waiting for your OK. Take it back first.");
      if (a === q.draft) return { latest: cur, note: "unchanged" };
      q.draft = a; q.hand = { draft: true, by: who }; q.status = "drafted";
      message = `${who} edited a reply`;
    } else if (b.action === "asked") {
      if (!OPEN.includes(q.status)) throw no(409, "This inquiry is already answered.");
      if (q.status === "asked") throw no(409, "This draft is already in the chat for your OK.");
      if (!q.draft) throw no(409, "There is no draft to send yet.");
      if (q.conflict && q.conflict.hits.length && !q.conflict.cleared) throw no(409, "The conflict check found a name. Clear it first.");
      if (PROMISE.test(q.draft)) throw no(409, `This draft promises an outcome, a fee or money, or tells them what to do ("${PROMISE.exec(q.draft)[0]}"). Change those words first.`);
      q.status = "asked"; q.askedOn = now; q.askedBy = who;
      message = `${who} sent a reply for approval`;
    } else if (b.action === "clear") {
      if (!q.conflict || !q.conflict.hits.length) throw no(409, "The check found no name to clear.");
      q.conflict.cleared = Object.assign({ matters: q.conflict.hits.map((h) => h.matter) }, hand); message = `${who} cleared a conflict check`;
    } else if (b.action === "unclear") {
      if (q.status === "asked") throw no(409, "This reply is in the chat. Take it back first.");
      if (q.conflict) delete q.conflict.cleared; message = `${who} took a cleared check back`;
    } else if (b.action === "elsewhere") {
      if (!OPEN.includes(q.status)) throw no(409, "This inquiry is already answered.");
      q.status = "elsewhere"; q.doneOn = now; q.doneBy = who; q.doneHow = "elsewhere";
      message = `${who} marked an inquiry answered elsewhere`;
    } else if (b.action === "reopen") {
      if (q.status !== "elsewhere" && q.status !== "asked") throw no(409, "Only an inquiry marked answered elsewhere, or one waiting in the chat, can be taken back.");
      q.status = q.draft ? "drafted" : "new"; for (const k of ["askedOn", "askedBy", "doneOn", "doneBy", "doneHow"]) delete q[k];
      message = `${who} took an inquiry back`;
    } else throw no(400, "That is not something an inquiry can do.");
  } else throw no(404, "Not found.");
  const built = build(cur);
  if (built.problems.length) throw no(409, "That could not be saved: " + built.problems.join("; "));
  return { latest: commit(built.l), message, note };
}

/* The first save on the page's built-in example: the example, as the page shows it, becomes the desk, and then the
   change is applied. Never over a desk that is there: then it answers saved: false. */
export const seed = (desk) => locked(() => keepExample(desk));
function keepExample(desk) {
  if (fs.existsSync(FILE)) return { saved: false };
  if (!isExample(desk)) throw no(400, "Only the made-up example is saved this way.");
  const built = build(Object.assign({}, desk, { sample: true }));
  if (built.problems.length) throw no(409, "The example could not be saved: " + built.problems.join("; "));
  try { commit(built.l, true); } catch (e) { if (e.code === "EEXIST") return { saved: false }; throw e; }
  return { saved: true };
}

/* ── The Legal Assistant's commands. Every one prints JSON ── */
const readArg = (v) => (v && v.startsWith("@") ? fs.readFileSync(path.resolve(v.slice(1)), "utf8") : v);
const out = (o) => console.log(JSON.stringify(o, null, 1));
const fail = (msg, more) => { out(Object.assign({ ok: false, error: msg }, more || {})); process.exitCode = 1; };
const json = (v, shape) => { try { const j = JSON.parse(readArg(v || "")); if (!j || typeof j !== "object") throw 0; return j; } catch { return fail("Give it as JSON: " + shape), null; } };
const opt = (a, k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
const USAGE = 'Commands: show, counts, own ["Firm name"], quote <file> "<sentence>" [--page n], date <file> "<sentence>" [--page n] [--served YYYY-MM-DD "<served sentence>"], conflict "<name>", check @desk.json, save @desk.json, calendar <deadline id>, answered <inquiry id> [--how email|elsewhere], replied <message id>, updated <matter id>, invoiced <matter id>, review';

//   show                         the desk as it is now, and what is the lawyers'
//   counts                       the numbers the page shows
//   own ["Firm name"]            the first real run: drops every example item and the example tag. Once only
//   quote <file> "<sentence>"    is this sentence word for word in that file (and page)? Writes nothing
//   date <file> "<sentence>"     the deadline that sentence gives, with the working. Writes nothing
//   conflict "<name>"            the name across the matters, the filed mail and the documents, with each passage
//   check @desk.json             would save accept it? Writes nothing
//   save @desk.json              add or update { firm, matters, deadlines, documents, tasks, inquiries }
//   calendar <id>                after the lawyer OK'd the calendar card in the chat and the event was added
//   answered <id>                after the lawyer OK'd the reply in the chat and it was sent
//   replied <id>                 a client's message was answered: the lawyer OK'd your reply, or you found theirs in the sent mail
//   updated <matter id>          after the lawyer OK'd the client update in the chat and it was sent
//   invoiced <matter id>         after the lawyer OK'd the invoice: its approved time is billed and never billed again
//   review                       the Monday docket review: what each check finds today. Writes nothing
const WRITES = ["own", "save", "calendar", "answered", "replied", "updated", "invoiced"];
export function cli(argv) {
  try { WRITES.includes(argv[0]) ? locked(() => command(argv)) : command(argv); } catch (e) { if (!e.status) throw e; fail(e.message); }
}
function command(argv) {
  const [cmd, ...rest] = argv;
  const cur = current();
  if (cmd === "show") return out({ ok: true, today: today(), example: isExample(cur), firm: cur.firm, matters: cur.matters, deadlines: cur.deadlines, documents: cur.documents, tasks: cur.tasks, inquiries: cur.inquiries.filter((q) => OPEN.includes(q.status)), messages: cur.messages, time: cur.time.filter((t) => t.status !== "billed"), unread: cur.unread || [],
    note: (!line(cur.firm, 80) ? "The desk has no firm name yet: put \"firm\" in what you save. " : "") + (isExample(cur) ? "This desk is the made-up example. Run own first: it drops every example item, then save only what you found. " : "") + "A deadline confirmed, dismissed, re-dated by hand or sent to the calendar; a ticked or rewritten task; an inquiry asked, answered or edited by hand: these are the lawyers'. The helper keeps them." });
  if (cmd === "counts") return out(Object.assign({ ok: true }, counts(cur)));
  // The first real run: every example item goes, so the page never mixes the example with the firm's own.
  if (cmd === "own") {
    if (!isExample(cur)) return out({ ok: true, saved: false, note: "The desk is already the firm's own. Nothing was dropped." });
    startOwn(cur, rest.join(" "));
    return out({ ok: true, saved: true, note: "Every example item is gone. Save only what you found in the firm's connected mail or files, or the files dropped in matters/ and inquiries/ that are not tagged [DEMO]." });
  }
  if (cmd === "quote" || cmd === "date") {
    const page = opt(rest, "--page"), src = { file: rest[0], quote: rest[1] }; if (page != null) src.page = +page;
    const bad = quoteProblem(src); if (bad) return fail(bad);
    if (cmd === "quote") return out({ ok: true, quote: "word for word" });
    const i = rest.indexOf("--served"), served = i >= 0 ? { day: rest[i + 1], quote: rest[i + 2] } : undefined;
    const r = derive({ source: src, served }); return r.problem ? fail(r.problem) : out({ ok: true, day: r.day, time: r.time || undefined, how: r.how });
  }
  if (cmd === "conflict") { const r = conflict(rest.join(" "), cur); return r.problem ? fail(r.problem) : out(Object.assign({ ok: true }, r)); }
  if (cmd === "check" || cmd === "save") {
    const inc = json(rest[0], cmd + " @desk.json, shaped { matters, deadlines, documents, tasks, inquiries }"); if (!inc) return;
    const m = merge(cur, inc);
    if (m.refused.length) return fail("Nothing was saved.", { problems: m.refused });
    const b = build(m.given);
    if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    if (cmd === "save") commit(b.l);
    return out({ ok: true, saved: cmd === "save", kept: m.kept, counts: b.counts });
  }
  if (cmd === "calendar") {
    const d = cur.deadlines.find((x) => x.id === rest[0]);
    if (!d) return fail("No deadline has the id " + rest[0] + ". Run show to see the ids.");
    if (d.calendar !== "asked") return fail("Only a deadline the lawyer sent to the calendar, and OK'd in the chat, is marked added.");
    d.calendar = "added";
    const b = build(cur); if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    commit(b.l); return out({ ok: true, saved: true, deadline: d.id });
  }
  if (cmd === "answered") {
    const q = cur.inquiries.find((x) => x.id === rest[0]);
    if (!q) return fail("No inquiry has the id " + rest[0] + ". Run show to see the ids.");
    if (q.status !== "asked") return fail("Only a reply the lawyer sent for approval, and OK'd in the chat, is marked answered.");
    Object.assign(q, { status: "answered", doneOn: new Date().toISOString(), doneBy: "Legal Assistant", doneHow: opt(rest, "--how") === "elsewhere" ? "elsewhere" : "email" });
    const b = build(cur); if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems });
    commit(b.l); return out({ ok: true, saved: true, inquiry: q.id });
  }
  const keep = (more) => { const b = build(cur); if (b.problems.length) return fail("Nothing was saved.", { problems: b.problems }); commit(b.l); return out(Object.assign({ ok: true, saved: true }, more)); };
  if (cmd === "replied") {
    const m = cur.messages.find((x) => x.id === rest[0]); if (!m) return fail("No message has the id " + rest[0] + ". Run show to see the ids.");
    if (m.status !== "open" && m.status !== "asked") return fail("That message is not waiting for an answer.");
    Object.assign(m, { status: "answered", doneOn: new Date().toISOString(), doneBy: "Legal Assistant" }); return keep({ message: m.id });
  }
  if (cmd === "updated" || cmd === "invoiced") {
    const m = cur.matters.find((x) => x.id === rest[0]); if (!m) return fail("No matter has the id " + rest[0] + ". Run show to see the ids.");
    if (cmd === "updated") {
      if (!m.update || m.update.status !== "asked") return fail("Only a client update the lawyer sent for approval, and OK'd in the chat, is marked sent.");
      const c = m.people.find((p) => p.role === "client"); m.update = { text: m.update.text, status: "sent", on: new Date().toISOString() };
      cur.messages.push({ id: "update-" + Date.now().toString(36), matter: m.id, via: "email", who: c ? c.name : m.client, text: "Your update on the case", at: new Date().toISOString() });
      return keep({ matter: m.id });
    }
    if (!m.invoice) return fail("Only an invoice the lawyer asked for, and OK'd in the chat, is marked billed.");
    const l = cur.time.filter((t) => t.matter === m.id && t.status === "approved"); l.forEach((t) => { t.status = "billed"; t.billedOn = today(); }); delete m.invoice;
    return keep({ matter: m.id, entries: l.length, hours: l.reduce((a, t) => a + t.hours, 0) });
  }
  if (cmd === "review") return out(Object.assign({ ok: true, today: today() }, docket(cur)));
  fail(USAGE);
}
