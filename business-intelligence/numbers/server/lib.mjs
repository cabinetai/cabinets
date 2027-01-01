// Business Intelligence's helper. It reads the exports the owner drops in the cabinet (or the Numbers Analyst brings in
// from Stripe, QuickBooks, Google Ads, Meta Ads and the store till), works out every number the page shows, and keeps
// what people and the Analyst add: goals, notes that explain a move, the weekly digest, and mismatches marked explained.
// It writes numbers/data/latest.json, and beside it orders-1.json, orders-2.json...: every order, refund and ad day of
// the last 12 weeks, which the page filters, searches and opens. Both doors write through here: the page's server
// (main.mjs) for what the owner does by hand, and the Analyst's CLI (numbers.mjs). The rules it enforces:
//   - every number is worked out here, from the rows in the exports; nobody writes a number by hand except a goal;
//   - every row shown as "why" is a real line of its export, word for word, or it is refused;
//   - an agent's words carry no amounts or percentages (the numbers come from the files), no dashes as breaks,
//     no money promises, no scores or rankings of people;
//   - a goal set by hand, a day of the books marked explained, an answered decision and an email edited by hand stay,
//     whatever an agent writes later.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createHash, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

const abs = (v) => (v && path.isAbsolute(v) ? v : null);
export const appDir = abs(process.env.CABINET_APP_DIR) || path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export const cabinetDir = path.dirname(appDir);
export const EXPORTS = path.join(cabinetDir, "exports");
const FILE = path.join(appDir, "data", "latest.json");

const DAY = /^\d{4}-\d\d-\d\d$/;
const ID = /^[a-z0-9][a-z0-9-]{2,79}$/;
const DASH = /[\u2013\u2014]|\s-\s/;
// The Analyst writes words. Amounts and percentages come from the files, through this helper.
const FIGURE = /[$€£₪¥]\s?\d|\d\s?%|\bper ?cent\b|\b\d[\d,]*\.\d\d\b/i;
const MONEY = /\b(?:refunds? (?:you|them)|we(?:'ll| will) (?:pay|refund)|guarantee\w*|money.back)\b/i;
// A count in words or digits, and a cause: the lines show what happened, the helper counts it, and nobody knows why.
const COUNT = /\d|\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|dozens?|hundreds?|thousands?|half|twice|double[ds]?|triple[ds]?|majority)\b/i;
const CAUSE = /\b(?:because|caus(?:e|es|ed|ing)|due to|thanks to|owing to|as a result|result(?:s|ed) (?:in|from)|led to|drove|driven by|explains why)\b/i;
const DATES = /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.? \d{1,2}(?:st|nd|rd|th)?(?:(?: to | and |, )\d{1,2})*(?:, \d{4})?\b|\b\d{1,2} (?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi;
const JUDGE = /^(score|scores|rank|ranking|rating|ratings|grade|performance)$/i;

/** A long till export asks the same few hundred days and products a hundred thousand times over: each is worked out once. */
const once = (fn) => { const had = new Map(); return (v) => { let x = had.get(v); if (x === undefined) { if (had.size > 20000) had.clear(); had.set(v, (x = fn(v))); } return x; }; };
export const isDay = once((d) => { if (!DAY.test(d || "")) return false; const t = new Date(d + "T12:00:00Z"); return !Number.isNaN(+t) && t.toISOString().slice(0, 10) === d; });
export const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const weekday = (d) => (new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7;
export const monday = (d) => addDays(d, -weekday(d));
const line = (v, max) => String(v == null || typeof v === "object" ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const round2 = (n) => Math.round(n * 100) / 100;
// Letters of any alphabet are kept, so two products named in Hebrew or with accents stay two segments.
// So do C++ and C#, and two products named with a picture alone.
const slug = once((s) => { const t = String(s || "").toLowerCase().replace(/\[demo\]/g, "").trim(); return t.replace(/(?<=\p{L}[+#]*)[+#]/gu, (c) => (c === "+" ? "-plus" : "-sharp")).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || (t ? "u-" + [...t].map((c) => c.codePointAt(0).toString(16)).join("-") : "other"); });
const no = (status, message) => Object.assign(new Error(message), { status });

/* ── The numbers: what each one means, where it comes from, and how it splits ── */
export const METRICS = [
  { id: "revenue", name: "Revenue", unit: "money", splits: ["channel", "product", "store"],
    def: "What buyers paid online plus what the till took, before refunds. Tax, shipping, tips and gift cards are inside when the export has them inside." },
  { id: "orders", name: "Orders", unit: "count", splits: ["channel", "product", "store"],
    def: "Paid online orders plus store receipts. Items on one receipt, and payments for one order, count once. Failed payments and day totals are left out." },
  { id: "average", name: "Average order", unit: "money", splits: ["channel", "store"],
    def: "Revenue divided by orders, without takings that come as one total for the day." },
  { id: "new", name: "New online buyers", unit: "count", splits: ["channel"],
    def: "Email addresses paying online for the first time in the payments export. An older buyer from before the export starts counts as new. Store buyers are not in it." },
  { id: "spend", name: "Ad spend", unit: "money", splits: ["channel", "campaign"],
    def: "What the ad reports say each campaign cost, for the days every ad report covers." },
  { id: "return", name: "Sales per ad dollar", unit: "ratio", splits: ["channel"],
    def: "Online sales tagged Google or Meta, divided by what those ads cost, for the days every ad report and the payments file cover. A tag does not prove the ad made the sale, and what the goods cost is not in it." },
  { id: "refunds", name: "Refunds", unit: "money", splits: ["product", "channel", "store"],
    def: "Money sent back, online and in store, on the day it was sent back." },
];
/** A list looked up by a word from a file or a request: only its own words are in it, so "constructor" is not. */
const only = (o) => Object.assign(Object.create(null), o);
export const METRIC = only(Object.fromEntries(METRICS.map((m) => [m.id, m])));
const CHANNEL = { store: "In store", google: "Google", meta: "Meta", email: "Email", direct: "No source", other: "Other sources" };
const SAID = { store: "your stores", email: "email", direct: "orders with no source", other: "other sources" };
const SOURCE = { stripe: "Stripe", store: "store sales", quickbooks: "QuickBooks", google: "Google Ads", meta: "Meta Ads" };
export const PERIODS = ["week", "month"];
/* ── One currency. The business's own is the one most payments are in; a line in another is left out and said so ── */
const SIGN = only({ usd: "$", eur: "€", gbp: "£", ils: "₪", jpy: "¥", cad: "CA$", aud: "A$", nzd: "NZ$", chf: "CHF ", sek: "SEK ", nok: "NOK ", dkk: "DKK ", pln: "PLN ", inr: "₹", brl: "R$", mxn: "MX$", zar: "R ", sgd: "S$", hkd: "HK$" });
export const signOf = (c) => SIGN[c] || (c ? c.toUpperCase() + " " : "$");
/** The currency written on a line, or "" when it does not say. A bare $ says only that it is some dollar. */
function currencyOf(kind, c) {
  if (kind === "stripe" && String(c.Currency || "").trim()) { const x = String(c.Currency).trim().toLowerCase(); return /^[a-z]{3}$/.test(x) ? x : "unknown"; } // the page prints it, so only a real code goes through
  const named = String(c.Currency || c["Currency code"] || "").trim(); if (/^[a-z]{3}$/i.test(named)) return named.toLowerCase();
  const v = String(c[COLUMN[kind].amount] || ""), code = (v.match(/\b([A-Z]{3})\b/) || [])[1];
  return c._cur || (code ? code.toLowerCase() : /€/.test(v) ? "eur" : /£/.test(v) ? "gbp" : /₪/.test(v) ? "ils" : /₹|\brs\b/i.test(v) ? "inr" : /\$/.test(v) ? "$" : "");
}
const sameMoney = (c, base) => !c || c === base || (c === "$" && /\$/.test(signOf(base)));

/* ── Reading the exports. A file is known by its header row, so any name works and a dropped file is read as it is ── */
function cells(l, sep = ",") {
  if (!l.includes('"')) return l.split(sep).map((x) => x.trim());
  const out = []; let cur = "", q = false;
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"' && !cur.trim()) q = true; else if (c === sep) { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur); return out.map((x) => x.trim());
}
/** What parts the columns: the one of , ; and tab that is there most, in any of the first lines (a report can start with
    a line of title), and of two that are there as often, the one in more of the lines (980,50 has a comma too). What
    stands in quotes parts nothing, and a header the helper knows settles it. */
const sepOf = (lines) => {
  const known = [",", ";", "\t"].find((ch) => lines.slice(0, 10).some((l) => { const h = cells(l, ch); return KINDS.some(([, t]) => t(h)); })); if (known) return known;
  const top = lines.slice(0, 10).map((l) => l.replace(/(^|[,;\t])\s*"(?:[^"]|"")*"/g, "$1")), many = (ch) => Math.max(0, ...top.map((l) => l.split(ch).length)), on = (ch) => top.filter((l) => l.includes(ch)).length;
  return [";", "\t"].find((ch) => many(ch) > many(",") || (many(ch) > 1 && many(ch) === many(",") && on(ch) > on(","))) || ",";
};
/** The text of a file. One that is not UTF-8 was saved by an older Windows program, and one that starts with FF FE by Excel. */
const decode = (buf) => { if (buf[0] === 0xff && buf[1] === 0xfe) return buf.toString("utf16le").replace(/^\uFEFF/, ""); try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { return new TextDecoder("windows-1252").decode(buf); } };
/** The lines of a file. A quoted cell with a line break in it (an address, a note) stays one line, under the number it
    starts on, and the lines it runs over are empty, so every other line keeps its number. A quote nothing closes in the
    next lines is only a quote, and so is one that would swallow a line with every column of the header in it. */
let lined = { text: null, lines: [] }; // the file just read: it is asked for again with every choice
const linesOf = (text) => { if (lined.text !== text) lined = { text, lines: linesIn(text) }; return lined.lines; };
function linesIn(text) {
  const L = text.split(/\r\n|\n|\r/), sep = sepOf(L), wide = Math.max(...L.slice(0, 10).map((l) => cells(l, sep).length)), open = (l) => { let q = false, start = true; for (let i = 0; i < l.length; i++) { const c = l[i]; if (q) { if (c === '"') { if (l[i + 1] === '"') i++; else q = false; } } else if (c === '"' && start) { q = true; start = false; } else if (c === "," || c === ";" || c === "\t") start = true; else if (c !== " ") start = false; } return q; };
  for (let i = 0; i < L.length; i++) {
    if (!L[i].includes('"') || !open(L[i])) continue;
    let t = L[i], j = i, whole = false; while (j < i + 30 && j + 1 < L.length && open(t)) { t += " " + L[++j]; if (open(t) && wide > 2 && !open(L[j]) && cells(L[j], sep).length >= wide) { whole = true; break; } }
    if (whole || open(t)) continue;
    L[i] = t; L.fill("", i + 1, j + 1); i = j;
  }
  return L;
}
// An amount as an export writes it: 1,250.00, $1,250.00, US$ 12.50, -$42.00, ($42.00), 42.00 USD.
// A comma before one or two last digits is a decimal comma (12,50); before three it parts thousands (1,250).
// comma: the file writes its decimals with a comma, so a point parts thousands in all of it (1.250 is 1,250).
function money(v, comma) {
  let t = String(v || "").replace(/[\u2212\u2012\u2013]/g, "-").replace(/\p{L}+\.?/gu, " ").trim();
  const neg = /^\(.*\)$/.test(t) || /^[^\d.]*-/.test(t) || /\d\s*-$/.test(t);
  t = t.replace(/[^\d.,]/g, "");
  if (comma || /^[^,]*\d,\d{1,2}$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else { t = t.replace(/,/g, ""); if (/\..*\./.test(t)) t = t.replace(/\./g, ""); }
  const n = parseFloat(t); return Number.isFinite(n) ? (neg ? -n : n) : 0;
}
/** Whether a file writes 980,50. One amount written so and none written 980.50 says it for all; a file parted by
    semicolons whose points all stand before three digits says it too. */
function commaIn(f) {
  if (f.comma != null) return f.comma;
  const all = f.rows.flatMap((r) => [r.c[COLUMN[f.kind].amount], f.kind === "stripe" ? r.c["Amount Refunded"] : ""]).map((v) => String(v || "").replace(/[^\d.,]/g, "")).filter(Boolean);
  const point = all.some((v) => /\.\d{1,2}$/.test(v)), dots = all.filter((v) => v.includes("."));
  return (f.comma = !point && (all.some((v) => /,\d{1,2}$/.test(v)) || (f.sep === ";" && dots.length > 0 && dots.every((v) => /^\d{1,3}(\.\d{3})+$/.test(v)))));
}
/** The same, or null when the cell holds no amount ("n/a", empty): such a line is left out and said, never counted as zero. */
const amountOf = (v, comma) => (/\d/.test(String(v || "")) ? money(v, comma) : null);
/** What a line is worth: its amount, or the price of one piece times how many. No count that can be read, no amount. */
function worth(f, r, comma) {
  if (r.v !== undefined) return r.v;
  const v = amountOf(r.c[COLUMN[f.kind].amount], comma), q = r.c._qty; if (v == null || q == null) return (r.v = v);
  const n = /^\s*-?\d+\.\d{1,2}\s*$/.test(q) ? parseFloat(q) : amountOf(q, comma); // "1.0" piece stays one where prices are written 0,90
  return (r.v = n == null ? null : round2(v * n));
}
// A day as an export writes it: 2026-11-05, 2026-11-05 14:02:11, 11/5/2026, 11/05/26 (a spreadsheet's short year), with or
// without a time after it. In a file where some first number is above 12, the day comes first (25/11/2026).
const SLASHED = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4}|\d{2})(?!\d)/;
function dayOf(v, dayFirst) {
  const s = String(v || "").trim();
  let m = s.match(/^(\d{4})-(\d\d)-(\d\d)(?!\d)/);
  if (m) { const d = `${m[1]}-${m[2]}-${m[3]}`; return isDay(d) ? d : null; }
  m = s.match(SLASHED); if (!m) return null;
  const mo = dayFirst ? m[2] : m[1], da = dayFirst ? m[1] : m[2], d = `${m[3].length === 2 ? "20" + m[3] : m[3]}-${mo.padStart(2, "0")}-${da.padStart(2, "0")}`;
  return isDay(d) ? d : null;
}
/** The time of day in minutes, or -1 when the export has none: 14:02:11, 2:02 PM. */
function minuteOf(v) {
  const m = String(v || "").match(/(?:^|[ T])(\d{1,2}):(\d\d)(?::\d\d(?:\.\d+)?)?\s*([ap]m)?/i); if (!m) return -1;
  let h = +m[1]; if (m[3]) h = (h % 12) + (/p/i.test(m[3]) ? 12 : 0);
  return h < 24 && +m[2] < 60 ? h * 60 + +m[2] : -1;
}
const DATE_COL = { stripe: "Created date (UTC)", store: "Date", quickbooks: "Date", google: "Day", meta: "Reporting starts" };
/** How a file writes 05/12/2026. A number above 12 settles it, and so does a reading that would put days in the future.
    When nothing does, the owner is asked (f.dateAsk), and until then the month comes first. */
function dayFirstIn(f) {
  if (f.dayFirst != null) return f.dayFirst;
  f.dateAsk = false;
  const all = f.rows.map((r) => String(r.c[DATE_COL[f.kind]] || "")), m = all.map((v) => v.match(SLASHED)).filter(Boolean);
  if (!m.length) return (f.dayFirst = false);
  if (m.some((x) => +x[1] > 12 && +x[2] <= 12)) return (f.dayFirst = true);
  if (m.some((x) => +x[2] > 12) || m.every((x) => +x[1] === +x[2])) return (f.dayFirst = false);
  if (f.order) return (f.dayFirst = f.order === "dmy");
  const last = addDays(today(), 1), future = (dmy) => all.some((v) => { const d = dayOf(v, dmy); return d && d > last; });
  if (future(false) !== future(true)) return (f.dayFirst = future(false));
  f.dateAsk = true; return (f.dayFirst = false);
}
// A payment counts once the money was taken: paid, and also refunded later (the refund is counted on its own day).
const TAKEN = /^(paid|succeeded|refunded|partially refunded|partial refund|disputed)$/, NOT_TAKEN = /^(failed|canceled|cancelled|uncaptured|pending|processing|incomplete|blocked|expired|void|voided|authorized|unpaid|declined|requires_\w+)$/;
const SPENT = /^Amount spent \(([A-Z]{3})\)$/;
const KINDS = [
  ["stripe", (h) => h.includes("id") && h.includes("Created date (UTC)") && h.includes("Amount")],
  ["store", (h) => h.includes("Location") && h.includes("Net Sales") && h.includes("Transaction ID")],
  ["quickbooks", (h) => h.includes("Transaction Type") && h.includes("Amount") && h.includes("Date")],
  ["google", (h) => h.includes("Day") && h.includes("Campaign") && h.includes("Cost")],
  ["meta", (h) => h.includes("Reporting starts") && h.some((x) => SPENT.test(x))],
];
const SHEET = /\.(csv|xlsx)$/i;
/** Every file under exports/: the CSV files and Excel workbooks it can read, and (other) what else is lying there. */
function exportsList() {
  const read = [], other = [], sound = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }; // a shortcut to nothing is no file
  const walk = (dir, rel) => { let es = []; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; } for (const e of es) { if (e.name.startsWith(".") || e.name.startsWith("~$")) continue; const r = rel ? rel + "/" + e.name : e.name; if (e.isDirectory()) walk(path.join(dir, e.name), r); else if (SHEET.test(e.name)) (sound(path.join(dir, e.name)) && !/\.xlsx#/i.test(r) ? read : other).push(r); else if (!/\.(txt|md)$/i.test(e.name)) other.push(r); } };
  walk(EXPORTS, "");
  return { read: read.sort(), other: other.sort() };
}
const LOOSE = /\.(jpe?g|png|heic|gif|webp|pdf|eml|msg|html?|docx?|pages|zip)$/i;
export const exportFiles = () => exportsList().read;

/* ── An Excel workbook (.xlsx), read as it is: the bookkeeping tool's "Export to Excel" needs no saving as CSV first.
   A sheet becomes lines of CSV, one per sheet row, so "line 12" is row 12 in Excel. The owner picks which sheets count;
   a picked one is known as "till.xlsx#Clifton", and with no pick it is the first sheet. Dates come out as
   2026-11-05, numbers plainly (1250.5), text as written. ── */
const xml = (t) => String(t).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&");
// What a workbook may unpack to. A small file can hold a very large one, and reading that would stop the page's server.
const PART_MAX = 120e6, BOOK_MAX = 240e6;
export class TooBig extends Error {}
function unzip(buf) {
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error("not a workbook");
  const files = {}, sizes = {}; let at = buf.readUInt32LE(e + 16);
  for (let i = buf.readUInt16LE(e + 10); i > 0 && buf.readUInt32LE(at) === 0x02014b50; i--) {
    const method = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20), nameLen = buf.readUInt16LE(at + 28), extra = buf.readUInt16LE(at + 30), note = buf.readUInt16LE(at + 32), local = buf.readUInt32LE(at + 42);
    const name = buf.toString("utf8", at + 46, at + 46 + nameLen), from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    files[name] = () => { const raw = buf.subarray(from, from + size); 
      let out = raw; if (method === 8) try { out = zlib.inflateRawSync(raw, { maxOutputLength: PART_MAX }); } catch (e) { if (e && e.code === "ERR_BUFFER_TOO_LARGE") throw new TooBig(name); throw e; }
      sizes[name] = out.length; if (Object.values(sizes).reduce((a, x) => a + x, 0) > BOOK_MAX) throw new TooBig(name);
      return out.toString("utf8"); };
    at += 46 + nameLen + extra + note;
  }
  return files;
}
const csvCell = (v) => { const t = String(v).replace(/\r?\n/g, " "); return /[",]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
/** The sheets of a workbook that hold anything, in the order Excel shows them. */
function sheetList(z, get) {
  const files = Object.keys(z).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
  const rel = {}; for (const m of get("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b[^>]*>/g)) { const id = (m[0].match(/\bId="([^"]+)"/) || [])[1], t = (m[0].match(/\bTarget="([^"]+)"/) || [])[1]; if (id && t) rel[id] = t.startsWith("/") ? t.slice(1) : "xl/" + t; }
  const named = [...get("xl/workbook.xml").matchAll(/<sheet\b[^>]*>/g)].map((m) => ({ name: xml((m[0].match(/\bname="([^"]*)"/) || [])[1] || ""), file: rel[(m[0].match(/\br:id="([^"]+)"/) || [])[1]] })).filter((x) => files.includes(x.file));
  const list = named.length ? named : files.map((file, i) => ({ name: "Sheet " + (i + 1), file })), full = list.filter((x) => /<v\b|<is\b/.test(get(x.file)));
  return full.length ? full : list;
}
export function workbookText(buf, names = [], want = "") {
  const z = unzip(buf), got = {}, get = (n) => (got[n] != null ? got[n] : (got[n] = z[n] ? z[n]() : ""));
  const strings = (get("xl/sharedStrings.xml").match(/<si\b[^>]*?(?:\/>|>[\s\S]*?<\/si>)/g) || []).map((si) => xml((si.match(/<t\b[^>]*>[\s\S]*?<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, "")).join("")));
  // Which cell styles are dates: Excel's own date formats, or a custom one made of d, m, y, h or s.
  const styles = get("xl/styles.xml"), custom = {};
  for (const m of styles.matchAll(/<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)) custom[m[1]] = xml(m[2]);
  const xfs = ((styles.match(/<cellXfs\b[\s\S]*?<\/cellXfs>/) || [""])[0].match(/<xf\b[^>]*>/g) || []).map((x) => (x.match(/numFmtId="(\d+)"/) || [])[1] || "0");
  const isDate = (s) => { const id = +xfs[+s || 0]; if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47)) return true; const c = custom[id]; return !!c && /[dmyhs]/i.test(c.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "")); };
  // Some workbooks (older Excel for Mac) count their days from 1904 instead of 1900.
  const zero = /<workbookPr\b[^>]*\bdate1904="(?:1|true)"/i.test(get("xl/workbook.xml")) ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const list = sheetList(z, get), name = ((want ? list.find((x) => x.name === want) : list[0]) || {}).file || "";
  names.push(...list.map((x) => x.name));
  if (!name) throw new Error("no sheet");
  // a file says where its own cells sit: past what Excel allows, or mostly gaps, it is not read
  let gaps = 0; const room = (more, at, max) => { gaps += Math.max(0, more); if (at > max || gaps > 2e7) throw new Error("too wide"); };
  const lines = [];
  for (const row of get(name).matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const n = +((row[1].match(/\br="(\d+)"/) || [])[1] || lines.length + 1), out = [];
    room(n - 1 - lines.length, n, 1048576);
    for (const c of (row[2] || "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = c[1], ref = (a.match(/\br="([A-Z]+)\d+"/) || [])[1], t = (a.match(/\bt="(\w+)"/) || [])[1], st = (a.match(/\bs="(\d+)"/) || [])[1];
      const col = ref ? [...ref].reduce((x, ch) => x * 26 + ch.charCodeAt(0) - 64, 0) - 1 : out.length;
      const v = c[2] == null ? null : (c[2].match(/<v\b[^>]*>([\s\S]*?)<\/v>/) || [])[1];
      let text = "";
      if (t === "inlineStr") text = xml(((c[2] || "").match(/<t\b[^>]*>[\s\S]*?<\/t>/g) || []).map((x) => x.replace(/<[^>]+>/g, "")).join(""));
      else if (v == null) text = "";
      else if (t === "s") text = strings[+v] || "";
      else if (t === "str" || t === "e") text = xml(v);
      else if (t === "b") text = v === "1" ? "TRUE" : "FALSE";
      else if (isDate(st) && Number.isFinite(+v)) { const d = new Date(zero + Math.round(+v * 86400000)); text = d.toISOString().slice(0, 10) + (+v % 1 ? " " + d.toISOString().slice(11, 19) : ""); }
      else text = Number.isFinite(+v) ? String(+(+v).toFixed(10)) : xml(v);
      room(col - out.length, col, 16384);
      while (out.length < col) out.push("");
      out[col] = text.trim();
    }
    while (lines.length < n - 1) lines.push("");
    lines[n - 1] = out.map(csvCell).join(",");
  }
  return lines.join("\n");
}
/** The last workbook, by its bytes: it is asked for again at every choice the owner makes about it, and once more when it
    is read from its folder. */
let book = { key: "", sheets: new Map() };
function bookText(buf, tabs = [], sheet = "") {
  const key = createHash("sha1").update(buf).digest("hex"); if (book.key !== key) book = { key, sheets: new Map() };
  let x = book.sheets.get(sheet); if (!x) { x = { names: [] }; try { x.text = workbookText(buf, x.names, sheet); book.sheets.set(sheet, x); } catch (e) { tabs.push(...x.names); throw e; } } // a sheet that is gone still says which are there
  tabs.push(...x.names); return x.text;
}
/** A file's text as lines of CSV. A workbook is read once per change (its name, size and time). */
const sheets = new Map();
const tabsOf = (rel) => (sheets.get(rel) || { tabs: [] }).tabs;
/** "till.xlsx#Clifton" is the sheet Clifton of till.xlsx: [the file, the sheet]. */
const partsOf = (rel) => { const m = String(rel).match(/^(.*?\.xlsx)#(.+)$/i); return m ? [m[1], m[2]] : [String(rel), ""]; };
const baseOf = (rel) => partsOf(rel)[0], SHEETS_KEY = (rel) => "sheets|" + rel;
/** The entries a file stands for: itself, or one for each sheet the owner picked that is still in it. When none of them
    is, the first one picked stays as an entry with no lines: another sheet is never counted in its place. */
function entriesOf(rel, maps) {
  if (!/\.xlsx$/i.test(rel)) return [rel];
  const want = arr(obj(maps[SHEETS_KEY(rel)]).sheets); textOf(rel);
  const now = want.filter((x) => tabsOf(rel).includes(x));
  return now.length ? now.map((x) => rel + "#" + x) : want.length && tabsOf(rel).length ? [rel + "#" + want[0]] : [rel];
}
function textOf(rel) {
  const [file, sheet] = partsOf(rel), p = path.join(EXPORTS, file);
  if (!/\.xlsx$/i.test(file)) return decode(fs.readFileSync(p));
  const st = fs.statSync(p), key = [st.size, st.mtimeMs].join(":"), had = sheets.get(rel);
  if (had && had.key === key) return had.text;
  let text = ""; const tabs = []; try { text = bookText(fs.readFileSync(p), tabs, sheet); } catch { text = ""; }
  sheets.set(rel, { key, text, tabs }); return text;
}
/* A file in a layout the helper does not know: the owner says on the page what it is and which column is which. The
   answer is kept by the file's header, so next month's export in the same layout is read without asking again. */
const COLUMN = only({
  stripe: { date: "Created date (UTC)", amount: "Amount", name: "product_type (metadata)", id: "id", status: "Status", channel: "utm_source (metadata)", email: "Customer Email" },
  store: { date: "Date", amount: "Net Sales", name: "Category", id: "Transaction ID", place: "Location", status: "Status" },
  google: { date: "Day", amount: "Cost", name: "Campaign" }, meta: { date: "Reporting starts", amount: "Amount spent (USD)", name: "Campaign name" },
  quickbooks: { date: "Date", amount: "Amount" },
});
const DATES_KEY = (head) => "dates|" + headKey(head);
export const headKey = (head) => head.map((h) => h.toLowerCase()).join("|").slice(0, 600);
const CODE = (v) => { const c = String(v || "").toLowerCase(); return SIGN[c] ? c : ""; };
/** The owner's column choices, checked against the file's own header; throws what to fix. */
export function cleanMap(m, head) {
  if (m && m.kind === "none") return { kind: "none" }; // the owner looked, and it holds none of these
  if (!m || !COLUMN[m.kind]) throw no(400, "Say what this file is.");
  const o = { kind: m.kind };
  for (const k of Object.keys(COLUMN[m.kind])) if (m[k]) { if (!head.includes(m[k])) throw no(400, `This file has no column called "${line(m[k], 40)}".`); o[k] = m[k]; }
  if (!o.date || !o.amount) throw no(400, "Pick the columns with the date and the amount.");
  if (m.qty && (m.kind === "store" || m.kind === "stripe")) { if (!head.includes(m.qty)) throw no(400, `This file has no column called "${line(m.qty, 40)}".`); o.qty = m.qty; }
  if (CODE(m.cur)) o.cur = CODE(m.cur);
  if (m.kind === "stripe" && o.id && !o.qty && (m.each === "order" || m.each === "item")) o.each = m.each;
  if (m.kind === "store" && !o.id && !o.qty) { if (m.each !== "sale" && m.each !== "total") throw no(400, "Say what one line is: one sale, or everything taken that day."); o.each = m.each; }
  return o;
}
function mapped(c, m) {
  const o = m.kind === "stripe" ? { Status: "Paid" } : m.kind === "quickbooks" ? { "Transaction Type": "Sales Receipt", Name: "Online" } : {};
  for (const [k, col] of Object.entries(COLUMN[m.kind])) if (m[k]) o[col] = c[m[k]];
  if (m.kind === "google" || m.kind === "meta") for (const h of Object.keys(c)) if (SLICE.test(h) && o[h] == null) o[h] = c[h];
  for (const h of Object.keys(c)) if (/^currency( code)?$/i.test(h)) o.Currency = c[h];
  if (m.each === "total") o._total = true;
  // What was sent back, when the export says it. With no day of its own it is said, and not counted in a week.
  if (m.kind === "stripe" || m.kind === "store") for (const h of Object.keys(c)) if (/^(refunded amount|amount refunded)$/i.test(h) && !o["Amount Refunded"]) o["Amount Refunded"] = c[h]; else if (/^(refunded (date|at|on)( \(utc\))?|refund date|date refunded)$/i.test(h) && !o["Refunded date (UTC)"]) o["Refunded date (UTC)"] = c[h];
  if (m.qty) o._qty = c[m.qty];
  // A till often writes the time in a column of its own.
  const at = Object.keys(c).find((h) => /^(\w+[ _])?time$/i.test(h) && h !== m.date && minuteOf(c[h]) >= 0), day = COLUMN[m.kind].date; if (at && o[day] && minuteOf(o[day]) < 0) o[day] += " " + c[at];
  // One line for each item of an order: the order is known by its number, and no line of it is the same payment again.
  if (m.kind === "stripe" && o.id && (m.qty || m.each === "item")) { o._order = String(o.id).replace(/^#\s*/, ""); o.id = ""; }
  if (m.cur && /^\$?$/.test(currencyOf(m.kind, o))) { o.Currency = m.cur; o._ours = true; } // only where the line names none itself
  return o;
}
/** One file's lines: its kind, its header and each data line with its line number and exact text. */
export function readText(file, text, maps = {}) {
  const lines = linesOf(text), sep = sepOf(lines); let kind = null, at = -1, head = null, map = null, out = false;
  for (let i = 0; i < Math.min(lines.length, 10) && !kind; i++) { const h = cells(lines[i], sep); const k = KINDS.find(([, t]) => t(h)); if (k) { kind = k[0]; at = i; head = h; } }
  if (!kind) {
    at = lines.findIndex((l) => cells(l, sep).filter(Boolean).length > 1); if (at < 0) return { file, kind: null, head: [], rows: [] };
    head = cells(lines[at], sep); map = maps[headKey(head)] || null; if (map) kind = map.kind;
    if (kind === "none") { kind = null; map = null; out = true; }
  }
  const tab = partsOf(file)[1], rows = [], orders = new Map(), spent = kind === "meta" && !map ? head.find((x) => SPENT.test(x)) : "";
  for (let i = at + 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const c = cells(lines[i], sep); if (c.every((x) => !x)) continue;
    const o = Object.fromEntries(head.map((h, j) => [h, c[j] == null ? "" : c[j]]));
    if (spent && spent !== COLUMN.meta.amount) o[COLUMN.meta.amount] = o[spent];
    if (spent) o._cur = spent.match(SPENT)[1].toLowerCase();
    const c1 = map ? mapped(o, map) : o; if (kind === "store" && tab && !c1.Location) c1.Location = tab;
    // Some shops write an order's status and buyer on its first line only.
    if (c1._order) { const a = orders.get(c1._order); if (!a) orders.set(c1._order, c1); else for (const k of ["Status", "Customer Email"]) if (!c1[k] && a[k]) c1[k] = a[k]; }
    else if (map && kind === "store" && c1["Transaction ID"]) { const k = c1["Transaction ID"] + "|" + String(c1.Date).slice(0, 10), a = orders.get(k); if (!a) orders.set(k, c1); else { if (!c1.Status && a.Status) c1.Status = a.Status; if (amountOf(c1["Net Sales"]) == null && amountOf(a["Net Sales"]) != null) { c1._under = true; if (c1.Category && a.Category && c1.Category !== a.Category) a.Category = "Several products"; } } }
    // An order with its total on the first line and other products below it is not a sale of the first product alone.
    else if (map && kind === "stripe" && c1.id) { const a = orders.get(c1.id), P = COLUMN.stripe.name; if (!a) orders.set(c1.id, c1); else if (c1[P] && a[P] && c1[P] !== a[P] && amountOf(c1.Amount) == null) a[P] = "Several products"; }
    rows.push({ n: i + 1, raw: lines[i], c: c1 });
  }
  return { file, kind, head, rows, sep, out, map: !!map, order: (maps[DATES_KEY(head)] || {}).dates || "" };
}
/** An entry for a sheet that was picked and is not in the workbook any more. */
const lostSheet = (f) => { const t = partsOf(f.file)[1]; return !!t && !!f.tabs && f.tabs.length > 0 && !f.tabs.includes(t); };
/** Every export file, read: its kind, its header and each data line with its line number and exact text. */
export const readExports = (list = exportFiles(), maps = {}) => list.flatMap((rel) => entriesOf(rel, maps)).map((rel) => Object.assign(readText(rel, textOf(rel), maps), { at: ageOf(rel), tabs: tabsOf(rel) }));
/** When a file came here, so of two versions of one payment the later file's counts. */
const ageOf = (rel) => { try { return fs.statSync(path.join(EXPORTS, baseOf(rel))).mtimeMs; } catch { return 0; } };
/** The exact text of line n of an export, or null. */
export function lineOf(file, n) {
  const rel = String(file || "").replace(/^\/+/, "");
  if (!rel || rel.includes("..")) return null;
  try { const l = linesOf(textOf(rel))[n - 1]; return l == null || !l.trim() ? null : l; } catch { return null; }
}
/** Why lines of a file are not in the numbers, in words. */
export function leftWords(left) {
  const W = { date: ["with a date it cannot read", "with a date it cannot read"], status: ["with a status it does not know", "with a status it does not know"], twice: ["counted once already", "counted once already"], unpaid: ["failed or unpaid payment", "failed or unpaid payments"],
    amount: ["with no amount it can read", "with no amount it can read"], currency: ["in another currency", "in another currency"], future: ["dated in the future", "dated in the future"], range: ["that covers several days", "that cover several days"],
    minus: ["zero sale", "zero sales"], total: ["total line", "total lines"], other: ["line that is not an online sales receipt", "lines that are not online sales receipts"] };
  return Object.keys(W).filter((k) => left && left[k]).map((k) => `${left[k].toLocaleString("en-US")} ${W[k][left[k] === 1 ? 0 : 1]}`).join(", ");
}
/** Where an export came from, by where it sits under exports/: connected/ holds what the Numbers Analyst exported
    through a connected service, drive/ the copies of the Drive folder, apps/ the copies from the other apps the owner added, anything else a file the owner added. The page
    and the digest name a service only for connected/; everything else is named as the file it is. */
export const viaOf = (rel) => /^connected\//i.test(rel) ? "connected" : /^drive\//i.test(rel) ? "drive" : /^apps\//i.test(rel) ? "app" : "added";
const SERVICE = { google: "Google Ads" };
const label = (file) => String(file).replace(/\.xlsx#/i, ", ").replace(SHEET, "").replace(/\s*\[DEMO\]\s*/g, " ").replace(/\s+/g, " ").trim();

/* ── From rows to facts: one fact per sale, ad day, refund and first purchase, each pointing at its line ── */
const TAG = only({ google: "google", adwords: "google", googleads: "google", "google ads": "google", meta: "meta", facebook: "meta", fb: "meta", instagram: "meta", ig: "meta", email: "email", newsletter: "email", "e-mail": "email", "": "direct", direct: "direct", "(direct)": "direct" });
/** The columns that cut one ad day into parts. Names and states are not here: they change from one export to the next. */
const SLICE = /^(device|network|network \(with search partners\)|platform|device platform|impression device|placement|age|gender|country|region|ad group id|ad set id|ad id)$/i;
const PAID = /cpc|ppc|cpm|paid|\bads?\b|display|shopping|retarget/i;
/** Where a payment came from: only what its tag says. A Google or Meta tag that names an unpaid medium is not an ad. */
function channelOf(c) {
  const ch = TAG[String(c["utm_source (metadata)"] || "").trim().toLowerCase()] || "other", medium = String(c["utm_medium (metadata)"] || "").trim();
  return (ch === "google" || ch === "meta") && medium && !PAID.test(medium) ? "other" : ch;
}
/** Store files with no receipt numbers, and payments with no id: the days of a file that another export of the same sales holds too. Two files are
    the same sales when at least half of the days they share are equal, line for line; two stalls that took different
    amounts are not. A day that differs counts from the newer file, and both are named. Gives "file|store|day" to leave out. */
const PAYMENTS = "/payments"; // no store has this id
/** Whether a payment's money came in. A pending or failed line is no sale, so it is no newer version of one either. */
const unpaid = (c) => NOT_TAKEN.test(String(c.Status || "").trim().toLowerCase()); // a till's own words, such as closed, are no reason to leave a sale out
const isPaid = (c) => { const s = String(c.Status).trim().toLowerCase(); return TAKEN.test(s.replace(/_/g, " ")) || (s === "" && /true/i.test(c.Captured)); };
function repeats(files, placeOf, flags, spot, currency) {
  const list = [], out = new Set();
  files.forEach((f, i) => {
    if (f.kind !== "store" && f.kind !== "stripe") return;
    const days = new Map(), dmy = dayFirstIn(f), comma = commaIn(f), col = COLUMN[f.kind], pay = f.kind === "stripe";
    for (const r of f.rows) { const d = dayOf(r.c[col.date], dmy), v = worth(f, r, comma); if (r.c[col.id] || !d || v == null || (pay ? !isPaid(r.c) : unpaid(r.c)) || !sameMoney(currencyOf(f.kind, r.c), currency)) continue; const k = (pay ? PAYMENTS : slug(placeOf(r.c))) + "|" + d, x = days.get(k) || { l: [], r }; x.l.push([v, r.c[col.name] || "", minuteOf(r.c.Time || r.c[col.date]), pay ? r.c["Customer Email"] || r.c.Description || "" : ""].join("|")); days.set(k, x); }
    for (const x of days.values()) x.l = x.l.sort().join("\n");
    if (days.size) list.push({ i, f, days, at: f.at || 0, set: null });
  });
  for (const [n, a] of list.entries()) {
    const same = list.slice(0, n).filter((b) => { let both = 0, equal = 0; for (const [k, x] of a.days) { const y = b.days.get(k); if (y) { both++; if (y.l === x.l) equal++; } } return equal > 0 && equal * 2 >= both; });
    const all = new Set([a]); for (const b of same) for (const y of b.set) all.add(y); for (const y of all) y.set = all;
  }
  for (const set of new Set(list.map((x) => x.set))) {
    const l = [...set].sort((a, b) => a.i - b.i); if (l.length < 2) continue;
    for (const k of new Set(l.flatMap((x) => [...x.days.keys()]))) {
      const have = l.filter((x) => x.days.has(k)), newest = have.reduce((a, x) => (x.at > a.at ? x : a)), text = newest.days.get(k).l, one = newest.f.kind === "stripe" ? newest : have.find((x) => x.days.get(k).l === text), odd = have.find((x) => x.days.get(k).l !== text);
      for (const x of have) if (x !== one) out.add(x.i + "|" + k);
      if (odd) flags.conflicts.push({ what: "the sales of " + k.split("|").pop(), a: spot(odd.f, odd.days.get(k).r), b: spot(one.f, one.days.get(k).r), used: one.f.file });
    }
  }
  return out;
}
function facts(files) {
  let sales = [], refunds = [], zero = ""; const ads = [], books = [], seen = new Set(), paidBy = new Map(), tills = new Map(), rows = {}, flags = { conflicts: [], undated: [], early: [], disputed: [] };
  const keep = (f, r, show, part = "") => { const id = f.kind[0] + part + ":" + f.file + ":" + r.n; rows[id] = Object.assign({ f: f.file, src: f.kind, n: r.n, raw: r.raw }, show); return id; };
  const spot = (f, r) => `line ${r.n} of ${f.file}`;
  // The business's currency: the one most payments are in, or the one the other files name.
  const tally = (kinds) => { const n = {}; for (const f of files) if (kinds.includes(f.kind)) for (const r of f.rows) { const c = currencyOf(f.kind, r.c); if (c && c !== "$") n[c] = (n[c] || 0) + 1; } return Object.keys(n).sort((a, b) => n[b] - n[a])[0]; };
  const currency = tally(["stripe"]) || tally(["store", "quickbooks", "google", "meta"]) || "usd";
  // Two ad reports, or two exports of the books, that cover the same day: the one that runs longer counts for that day,
  // because a report saved before the day was over holds only part of it. Reports split the same way (one for mobile, one
  // for desktop) are parts of one day, so a part the longer report does not have counts as well.
  const holds = {}, slices = {}, dayKey = (f, r, d) => f.kind + ":" + d + ":" + (f.kind === "google" ? r.c.Campaign : f.kind === "meta" ? r.c["Campaign name"] : "");
  const cutOf = (f) => (f.cut = f.cut || (f.kind === "quickbooks" ? [] : f.head.filter((h) => SLICE.test(h)).sort())), partKey = (f, r, k) => k + "|" + cutOf(f).map((h) => h + "=" + (r.c[h] || "")).join("|").toLowerCase();
  const holder = (f, i, r, d) => { const k = dayKey(f, r, d); return cutOf(files[holds[k].i]).join("|") === cutOf(f).join("|") && slices[partKey(f, r, k)].i === i; };
  files.forEach((f, i) => {
    if (!["google", "meta", "quickbooks"].includes(f.kind)) return;
    const dmy = dayFirstIn(f), ds = f.rows.map((r) => [r, dayOf(r.c[DATE_COL[f.kind]], dmy)]).filter((x) => x[1]), end = ds.reduce((a, x) => (a > x[1] ? a : x[1]), "");
    for (const [r, d] of ds) { const k = dayKey(f, r, d); for (const [m, y] of [[holds, k], [slices, partKey(f, r, k)]]) if (!m[y] || end >= m[y].end) m[y] = { i, end }; }
  });
  const future = addDays(today(), 1);
  const placeOf = (c) => { const p = line(c.Location, 120) || "Store"; return slug(p) === "online" ? "Online (till)" : p; };
  /** What a line says was sent back of it, and when. A day that has not come yet is no day. */
  const sentBack = (f, r, comma, dmy) => { const w = r.c["Refunded date (UTC)"], amount = money(r.c["Amount Refunded"], comma), day = dayOf(w, dmy); return amount > 0 ? [{ amount, day: day > future ? null : day, min: minuteOf(w), f, r }] : []; };
  const again = repeats(files, placeOf, flags, spot, currency);
  for (const f of files) {
    // Every line is either counted or left out for a reason the page and the Analyst can say. Nothing goes missing quietly.
    f.counted = 0; f.left = {}; f.first = {}; f.days = [];
    if (!f.kind) continue;
    const dmy = dayFirstIn(f), comma = commaIn(f), i = files.indexOf(f), at = f.at || 0;
    const skip = (why, r, what) => { f.left[why] = (f.left[why] || 0) + 1; if (!f.first[why]) f.first[why] = { n: r.n, what: line(what, 40) }; };
    const twice = (k) => { if (seen.has(k)) return true; seen.add(k); return false; };
    /** What every kind of line needs: a day that can be, an amount, and the business's own currency. */
    const amountCol = COLUMN[f.kind].amount, sound = (r, day, written) => {
      if (day > future) { skip("future", r, written); return null; }
      const v = worth(f, r, comma); if (v == null) { skip("amount", r, r.c[amountCol] || "nothing"); return null; }
      const cur = currencyOf(f.kind, r.c); if (!sameMoney(cur, currency)) { skip("currency", r, cur.toUpperCase()); return null; }
      return v;
    };
    // A store receipt is known by its store, day and number. Lines that share one are the items on it.
    const receipts = new Map(), named = new Set();
    // The same words on two lines side by side are two of the same thing: two coffees on one receipt, two entries of 50 on
    // one day of the books. The same words again further down, with the same line beside them as the first time, are the
    // export pasted in twice. Alone among other lines they are one more item, rung up after somebody else's.
    const runs = new Map(), place = new Map(f.rows.map((r, n) => [r, n])), rawAt = (n) => (f.rows[n] ? f.rows[n].raw : null); let run = 0, before = null;
    const again2 = (r, group) => {
      if (group !== before) { run++; before = group; }
      const n = place.get(r), had = runs.get(r.raw) || [], beside = (d, o) => rawAt(n + d) != null && rawAt(n + d) === rawAt(o + d);
      const pasted = had.some((x) => x.run !== run && (beside(-1, x.n) || beside(1, x.n)));
      had.push({ n, run }); runs.set(r.raw, had); return pasted;
    };
    const receiptOf = (c, day) => (c["Transaction ID"] ? "t:" + slug(placeOf(c)) + "|" + c["Transaction ID"] + "|" + day : "");
    if (f.kind === "store") { for (const r of f.rows) { const day = dayOf(r.c.Date, dmy), k = day && receiptOf(r.c, day), v = worth(f, r, comma); if (unpaid(r.c)) continue; r.twice = !!k && again2(r, k); if (!k || v == null || r.twice) continue; const x = receipts.get(k) || { sum: 0, up: false }; x.sum = round2(x.sum + v); if (v > 0) x.up = true; receipts.set(k, x); } }
    for (const r of f.rows) {
      const c = r.c, written = c[DATE_COL[f.kind]], day = dayOf(written, dmy);
      if (day && day <= future) f.days.push(day);
      if (f.kind === "stripe") {
        if (!day) { skip("date", r, written); continue; }
        const status = String(c.Status).trim().toLowerCase(), paid = isPaid(c), had = c.id && paidBy.get(c.id);
        // The later lines of an order whose total stands on its first line.
        if (f.map && c.id && amountOf(c.Amount, comma) != null) named.add(c.id); else if (named.has(c.id)) { skip("twice", r); continue; }
        if (c._order && again2(r, c._order)) { skip("twice", r); continue; }
        if (!paid && !had) { skip(status === "" || NOT_TAKEN.test(status) ? "unpaid" : "status", r, c.Status); continue; }
        const v = sound(r, day, written); if (v == null) continue;
        const sent = sentBack(f, r, comma, dmy);
        if (had) {
          // The same payment again. When the two disagree on the amount, the later file is the correction, and both are named.
          if (paid && !had.back && Math.abs(had.revenue - v) >= 0.005) {
            const wins = at > had.at; flags.conflicts.push({ what: "payment " + had.no, a: spot(had.f, had.r), b: spot(f, r), used: wins ? f.file : had.f.file });
            if (wins) { had.revenue = v; had.at = at; had.row = keep(f, r, { day: had.day, t: "Order " + had.no, d: [CHANNEL[had.channel], had.productName], v }); had.f = f; had.r = r; }
          }
          had.sent.push(...sent);
          skip("twice", r); continue;
        }
        const channel = channelOf(c), product = line(c["product_type (metadata)"], 120) || "Other";
        if (!c.id && again.has(i + "|" + PAYMENTS + "|" + day)) { skip("twice", r); continue; }
        // "Order #1042" and "#A-7" name an order. "Gift box #3" names a product, and two of those are two orders.
        const about = String(c.Description || ""), said = c._order || (about.match(/(?:^|\b(?:order|invoice|receipt|sale|purchase|payment|deposit|balance|booking|ref|no|nr)\b[^#]{0,20})#\s*([a-z0-9][\w-]{0,39})/i) || about.match(/#\s*([A-Za-z]{0,4}-?\d{4,}[\w-]{0,30})/) || about.match(/\b([A-Z]{2,6}-\d+)\b/) || [])[1], order = said || c.id || "Line " + r.n;
        const email = String(c["Customer Email"] || "").trim().toLowerCase(), g = said ? "o:" + said + "|" + (c._order ? "" : email) : "l:" + f.file + ":" + r.n;
        // A line below zero is money sent back, on a line of its own.
        if (v < 0) { refunds.push({ day, channel, store: "online", storeName: "Online", no: order, bought: "", product: slug(product), productName: product, amount: -v, g, row: keep(f, r, { day, t: "Refund " + order, d: [CHANNEL[channel], product], v: -v }, "r") }); if (c.id) paidBy.set(c.id, { revenue: v, no: order, at, f, r, day, channel, productName: product, sent: [], back: true }); f.counted++; continue; }
        const id = keep(f, r, { day, t: "Order " + order, d: [CHANNEL[channel], product], v });
        const sale = { day, min: minuteOf(written), no: order, channel, product: slug(product), productName: product, store: "online", storeName: "Online", revenue: v, row: id, email, g, k: true, item: !!c._order, disputed: status === "disputed", sent, at, f, r };
        sales.push(sale); if (c.id) paidBy.set(c.id, sale);
        if (sale.disputed) flags.disputed.push(v);
        f.counted++;
      } else if (f.kind === "store") {
        if (!day) { skip("date", r, written); continue; }
        if (unpaid(c)) { skip("unpaid", r, c.Status); continue; }
        if (c._under) { skip("twice", r); continue; } // the later lines of an order whose total stands on its first line
        const v = sound(r, day, written); if (v == null) continue;
        if (!c["Transaction ID"] && again.has(i + "|" + slug(placeOf(c)) + "|" + day)) { skip("twice", r); continue; }
        const k = receiptOf(c, day), had = k && tills.get(k), mine = k && receipts.get(k);
        if (k && r.twice) { skip("twice", r); continue; }
        if (had && had.i !== i) {
          if (Math.abs(had.sum - mine.sum) < 0.005 || at <= had.at) { if (Math.abs(had.sum - mine.sum) >= 0.005 && !had.told) { had.told = true; flags.conflicts.push({ what: "receipt " + c["Transaction ID"], a: had.spot, b: spot(f, r), used: had.file }); } skip("twice", r); continue; }
          flags.conflicts.push({ what: "receipt " + c["Transaction ID"], a: had.spot, b: spot(f, r), used: f.file });
          sales = sales.filter((x) => x.g !== k); refunds = refunds.filter((x) => x.g !== k);
        }
        if (k && (!had || had.i !== i)) tills.set(k, { i, sum: mine.sum, at, spot: spot(f, r), file: f.file });
        if (v === 0 && c._total) { f.counted++; if (day > zero) zero = day; continue; }
        if (v === 0) { skip("minus", r); continue; }
        const product = line(c.Category, 120) || "Other", store = placeOf(c), no = c["Transaction ID"] || "Line " + r.n;
        const fact = { day, min: minuteOf(c.Time || written), no, channel: "store", product: slug(product), productName: product, store: slug(store), storeName: store };
        // A minus on a receipt that also sold something is a discount or an exchange on it. A minus alone is money sent back.
        if (v < 0 && !(mine && mine.up)) refunds.push(Object.assign(fact, { amount: -v, bought: "", g: k, row: keep(f, r, { day, t: "Return " + no, d: [store, product], v: -v }, "r") }));
        else sales.push(Object.assign(fact, { revenue: v, row: keep(f, r, { day, t: (c._total ? "Takings " : "Sale ") + no, d: [store, product], v }), email: "", g: k || "l:" + f.file + ":" + r.n, k: !c._total, total: !!c._total, sent: sentBack(f, r, comma, dmy), at, f, r }));
        f.counted++;
      } else if (f.kind === "google" || f.kind === "meta") {
        if (!day) { skip(/^\s*(total|grand total)\b/i.test(String(written)) || !String(written).trim() ? "total" : "date", r, written); continue; }
        const ends = c["Reporting ends"] && dayOf(c["Reporting ends"], dmy); if (f.kind === "meta" && ends && ends !== day) { f.days.pop(); skip("range", r, day + " to " + ends); continue; }
        // The same line twice is the same report saved twice. Two lines for one campaign and day that differ (a report
        // split by device or network) are both spend, and both count.
        if (!holder(f, i, r, day) || twice(f.kind + ":" + r.raw)) { skip("twice", r); continue; }
        const spend = sound(r, day, written); if (spend == null) continue;
        const camp = line(f.kind === "google" ? c.Campaign : c["Campaign name"], 60) || "All ads";
        const clicks = Math.round(money(f.kind === "google" ? c.Clicks : c["Link clicks"], comma));
        const id = keep(f, r, { day, t: camp, d: [CHANNEL[f.kind], clicks.toLocaleString("en-US") + " clicks"], v: spend });
        ads.push({ day, channel: f.kind, campaign: f.kind + "-" + slug(camp), campaignName: camp, spend, clicks, row: id });
        f.counted++;
      } else if (f.kind === "quickbooks") {
        if (!day) { skip(/total/i.test(String(written)) || !String(written).trim() ? "total" : "date", r, written); continue; }
        if (!/sales receipt/i.test(c["Transaction Type"]) || !/stripe|online/i.test(c.Name + " " + c.Account)) { skip("other", r); continue; }
        if (!holder(f, i, r, day) || (c.Num ? twice("q:" + r.raw) : again2(r, day))) { skip("twice", r); continue; }
        const v = sound(r, day, written); if (v == null) continue;
        const id = keep(f, r, { day, t: (c["Transaction Type"] + " " + (c.Num || "")).trim(), d: [line(c.Account, 40) || "Online sales"], v });
        books.push({ day, amount: v, row: id });
        f.counted++;
      }
    }
  }
  // k: whether a line starts an order. A deposit and the rest of it are two payments for one order, and the order is
  // counted on the day of the first one, in whatever order the export lists them. The items of one order all start it, so
  // each of its products has an order; they share g, and are counted once together.
  const inTime = (a, b) => a.day.localeCompare(b.day) || a.min - b.min || a.row.localeCompare(b.row), begun = new Map();
  for (const x of sales.filter((y) => y.store === "online").sort(inTime)) { const a = begun.get(x.g); x.k = !a || (x.item && a.item && x.f === a.f && x.day === a.day); if (!a) begun.set(x.g, x); }
  // Refunds. An export says how much of a payment came back so far, and when. Seen twice, 20 and later 50, it is 20 on the
  // first day and 30 on the second. An amount with no day that can be read is in no week, and is said.
  for (const s of sales) {
    let done = 0, last = null;
    for (const b of s.sent.filter((x) => x.day).sort((x, y) => x.amount - y.amount || x.day.localeCompare(y.day))) {
      const more = round2(b.amount - done); if (more < 0.005) continue; done = b.amount;
      const row = keep(b.f, b.r, { day: b.day, t: "Refund on order " + s.no, d: [s.productName, "ordered " + s.day], v: more }, "r");
      if (b.day < s.day || (b.day === s.day && b.min >= 0 && s.min >= 0 && b.min < s.min)) flags.early.push(spot(b.f, b.r));
      if (last && last.day === b.day) { last.amount = round2(last.amount + more); last.row = row; continue; }
      refunds.push(last = { day: b.day, channel: s.channel, store: s.store, storeName: s.storeName, no: s.no, bought: s.day, product: s.product, productName: s.productName, amount: more, row, sale: s.row });
    }
    if (last) { s.back = done; s.backOn = last.day; }
    const open = s.sent.filter((x) => !x.day).sort((x, y) => y.amount - x.amount)[0];
    if (open && open.amount - done >= 0.005) flags.undated.push({ v: round2(open.amount - done), at: spot(open.f, open.r) });
  }
  // A first purchase: the earliest paid order from an address in the payments file.
  const firsts = []; const met = new Set();
  for (const s of sales.filter((x) => x.email).sort(inTime)) if (!met.has(s.email)) { met.add(s.email); firsts.push(s); s.first = true; }
  // With no online payment tagged with where the buyer came from, "No source" is simply every online sale.
  const tagged = sales.some((x) => x.channel !== "store" && x.channel !== "direct");
  if (!tagged) for (const x of sales.concat(refunds)) if (x.channel === "direct") x.channelName = "Online";
  return { sales, ads, refunds, books, firsts, rows, flags, currency, cover: coverOf(files), zero, tagged };
}

/* ── What the files cover. A file that ends early makes a week look bad, and a week with ads missing look good, so a
   number is only compared over days its files hold ── */
const gapDays = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);
/** For each kind: its first and last day, and how many quiet days in a row are usual in it (a shop closed on Sundays). */
function coverOf(files) {
  const days = {}, o = {};
  for (const f of files) if (f.kind && f.counted) (days[f.kind] = days[f.kind] || new Set()), f.days.forEach((d) => days[f.kind].add(d));
  for (const [k, set] of Object.entries(days)) {
    const l = [...set].sort(), gaps = l.slice(1).map((d, i) => gapDays(l[i], d) - 1).sort((a, b) => a - b);
    o[k] = { from: l[0], to: l[l.length - 1], quiet: gaps.length < 10 ? 2 : Math.min(6, gaps[Math.floor(gaps.length * 0.95)]) };
  }
  return o;
}
const GONE = 43; // a file this many days behind belongs to something the shop no longer uses
/** The newest day every sales file reaches: the week ends there. A file more than a week behind does not hold the others
    back, it is said instead; and a day that is not over yet is not counted as a day. */
function lastDay(F) {
  const days = F.sales.concat(F.refunds).map((x) => x.day).sort(); if (!F.sales.length && !F.zero) return null;
  let end = days[days.length - 1] || F.zero;
  // A file that says 0 for a day has that day: the shop sold nothing, and the week does not stop before it.
  if (F.zero && F.zero > end) end = F.zero;
  const ends = ["stripe", "store"].map((k) => F.cover[k]).filter(Boolean), near = ends.filter((c) => gapDays(c.to, end) > c.quiet && gapDays(c.to, end) <= 6).map((c) => c.to).sort()[0];
  if (near && F.sales.some((x) => x.day <= near)) end = near;
  if (end >= today() && (F.sales.some((x) => x.day < today()) || (F.zero && F.cover.store.from < today()))) end = addDays(today(), -1) < end ? addDays(today(), -1) : end;
  return end;
}
const ADS = ["spend", "return"];
/** The kinds of file a number is read from, among the ones that are here. */
function kindsFor(F, metric, split, seg) {
  const have = (l) => l.filter((k) => F.cover[k]);
  if (ADS.includes(metric)) return have(split === "channel" ? [seg] : split === "campaign" ? [String(seg).split("-")[0]] : ["google", "meta"]);
  if (metric === "new") return have(["stripe"]);
  const till = split === "channel" ? seg === "store" : split === "store" ? seg !== "online" : null;
  return have(till == null ? ["stripe", "store"] : till ? ["store"] : ["stripe"]);
}
/** A number over a window against the one before, over the days its files cover. until: the ad reports end inside the
    window, so both sides stop at that day. short: the files that do not reach. prev is null when the files do not go back. */
function pair(F, metric, w, b, split = null, seg = null) {
  const none = { cur: null, prev: null, w, b, until: null, short: [], begins: null }, ref = lastDay(F) || w[1], wide = kindsFor(F, metric, split, seg);
  if (!wide.length) return none;
  // Sales per ad dollar is made of two files: without the payments for these days there is nothing to divide.
  if (metric === "return") { if (!F.cover.stripe || gapDays(F.cover.stripe.to, ref) >= GONE) return none; wide.push("stripe"); }
  const live = wide.filter((k) => gapDays(F.cover[k].to, ref) < GONE), short = live.filter((k) => gapDays(F.cover[k].to, w[1]) > F.cover[k].quiet), starts = (x) => wide.every((k) => gapDays(x[0], F.cover[k].from) <= F.cover[k].quiet);
  let until = null;
  const own = kindsFor(F, metric, split, seg);
  // begins: the files start after these days began. When they start after the last of them, there is no number, not zero.
  const late = (l) => { const x = l.map((k) => F.cover[k].from).sort()[0]; return x && l.every((k) => gapDays(w[0], F.cover[k].from) > F.cover[k].quiet) ? x : null; };
  const begins = [late(own), metric === "return" ? late(["stripe"]) : null].filter(Boolean).sort().pop() || null;
  if (begins && begins > w[1]) return Object.assign(none, { begins });
  if (ADS.includes(metric) && short.length) {
    const end = short.map((k) => F.cover[k].to).sort()[0], n = gapDays(w[0], end) + 1;
    if (n < 1) return Object.assign(none, { until: end, short });
    until = end; w = [w[0], end]; b = [b[0], addDays(b[0], n - 1)];
  }
  return { cur: value(F, metric, w, split, seg), prev: starts(b) ? value(F, metric, b, split, seg) : null, w, b, until, short, begins };
}

/* ── Windows: the newest day in the files is "as of"; a period is the days up to it, compared with the same days before ── */
const inW = (d, w) => d >= w[0] && d <= w[1];
const win = (end, days) => [addDays(end, -days + 1), end];
const back = (w, days) => [addDays(w[0], -days), addDays(w[1], -days)];
/** The week up to the newest day against the one before; and the month so far against the same days of the month before. */
function periodOf(p, asOf) {
  if (p === "week") return [win(asOf, 7), back(win(asOf, 7), 7)];
  const from = asOf.slice(0, 8) + "01", last = addDays(from, -1), was = last.slice(0, 8) + "01", end = addDays(was, gapDays(from, asOf));
  return [[from, asOf], [was, end > last ? last : end]];
}

function segOf(split, x) {
  if (split === "channel") return [x.channel, x.channelName || CHANNEL[x.channel]];
  if (split === "product") return [x.product, x.productName];
  if (split === "store") return [x.store, x.storeName];
  if (split === "campaign") return [x.campaign, x.campaignName];
  return ["all", "All"];
}
/** The value of a number over a window, for one segment of a split or for all. Ratios are worked out from their parts. */
function value(F, metric, w, split, seg) {
  const has = (x) => inW(x.day, w) && (!split || segOf(split, x)[0] === seg);
  if (metric === "revenue") return round2(F.sales.filter(has).reduce((a, x) => a + x.revenue, 0));
  if (metric === "orders") return new Set(F.sales.filter((x) => x.k && has(x)).map((x) => x.g)).size;
  if (metric === "average") { const s = F.sales.filter((x) => !x.total && has(x)), n = new Set(s.filter((x) => x.k).map((x) => x.g)).size; return n ? round2(s.reduce((a, x) => a + x.revenue, 0) / n) : null; }
  if (metric === "new") return F.firsts.filter(has).length;
  if (ADS.includes(metric) && !F.ads.length) return null;
  if (metric === "spend") return round2(F.ads.filter(has).reduce((a, x) => a + x.spend, 0));
  if (metric === "refunds") return round2(F.refunds.filter(has).reduce((a, x) => a + x.amount, 0));
  if (metric === "return") {
    if (!F.tagged) return null; // no sale says where its buyer came from: no number, not zero
    const chans = split === "channel" ? [seg] : ["google", "meta"];
    // Only sales whose own ad report covers the day: with no report for Meta, its sales have no cost to stand against.
    const rev = F.sales.filter((x) => inW(x.day, w) && chans.includes(x.channel) && F.cover[x.channel] && x.day >= F.cover[x.channel].from).reduce((a, x) => a + x.revenue, 0);
    const sp = F.ads.filter((x) => inW(x.day, w) && chans.includes(x.channel)).reduce((a, x) => a + x.spend, 0);
    return sp ? round2(rev / sp) : null;
  }
  return 0;
}
/** The facts a number is made of, for its rows. */
function source(F, metric) {
  return metric === "new" ? F.firsts : metric === "spend" ? F.ads : metric === "refunds" ? F.refunds : metric === "return" ? F.ads : F.sales;
}
function segments(F, metric, split) {
  const list = new Map(), src = source(F, metric);
  for (const x of src) { const [id, name] = segOf(split, x); if (id && !list.has(id)) list.set(id, name); }
  if (metric === "new" && split === "channel") list.delete("store");
  return [...list.entries()];
}
export const pct = (cur, prev) => (cur != null && prev ? Math.round(((cur - prev) / Math.abs(prev)) * 100) : null);
/** The facts parted by segment, once, so a shop with thousands of products is not gone through again for each. */
function parted(F, split) {
  const by = new Map();
  for (const k of ["sales", "ads", "refunds", "firsts"]) for (const x of F[k]) { const id = segOf(split, x)[0]; let g = by.get(id); if (!g) by.set(id, (g = Object.assign({}, F, { sales: [], ads: [], refunds: [], firsts: [] }))); g[k].push(x); }
  return by;
}
const ROWS = 12;
function rowsFor(F, metric, split, seg, cur, prev) {
  const src = source(F, metric).filter((x) => segOf(split, x)[0] === seg);
  const now = src.filter((x) => inW(x.day, cur)), before = src.filter((x) => inW(x.day, prev));
  // Sales for each ad dollar is made of two things: the ad days and the sales they brought.
  if (metric === "return" && split === "channel") now.push(...F.sales.filter((x) => x.channel === seg && inW(x.day, cur) && F.cover[seg] && x.day >= F.cover[seg].from));
  // A money number shows its biggest lines first (one large order explains a week better than the newest small ones);
  // a count shows its newest.
  const big = METRIC[metric].unit !== "count";
  const order = (a, b) => (big ? (F.rows[b.row].v - F.rows[a.row].v) : 0) || b.day.localeCompare(a.day) || F.rows[b.row].n - F.rows[a.row].n;
  const top = (a) => a.slice().sort(order).slice(0, ROWS).map((x) => x.row);
  return { ids: top(now), idsBefore: top(before), count: now.length, before: before.length };
}

/* The page's server stays up between presses, so the exports are read again only when a file changed (its name, size
   or time). The cited rows a build adds are kept apart, so a cached read stays as the files are. */
// Once the numbers are the person's own (own, below), the example's stand-in files ([DEMO] in the name) are never read.
let memo = null;
const EXAMPLE_FILE = /\[DEMO\]/;
function read(own, maps) {
  const all = exportsList(), list = all.read.filter((f) => !own || !EXAMPLE_FILE.test(f));
  const sig = JSON.stringify([today(), maps]) + JSON.stringify(list.map((f) => { const st = fs.statSync(path.join(EXPORTS, f)); return [f, st.size, st.mtimeMs]; }));
  if (!memo || memo.sig !== sig) { const files = readExports(list, maps); memo = { sig, files, F: facts(files) }; }
  return { files: memo.files, other: all.other, F: Object.assign({}, memo.F, { rows: Object.assign({}, memo.F.rows) }) };
}

/** The online payments less the books on one day, and whether the owner's explanation was given for that difference. */
const gapOn = (F, day) => round2(F.sales.filter((x) => x.day === day && x.store === "online").reduce((a, x) => a + x.revenue, 0) - F.books.filter((x) => x.day === day).reduce((a, x) => a + x.amount, 0));
const stands = (c, gap) => !!c && (c.gap == null || Math.abs(c.gap - gap) < 0.005);

/* ── Build: every number, from the files, with what people and the Analyst added laid back on ── */
/** The numbers file is there but cannot be read (damaged, or half written). Nothing may save over it. */
export class Damaged extends Error {}
const DAMAGED = "The numbers file (numbers/data/latest.json) cannot be read right now: it is damaged or half written. Nothing was saved, so it stays as it is. Try again in a moment; if it stays like this, put back a good copy.";
export function current() {
  let raw; try { raw = fs.readFileSync(FILE, "utf8"); } catch (e) { if (e && e.code === "ENOENT") return EMPTY(); throw new Damaged(DAMAGED); }
  let l; try { l = JSON.parse(raw); } catch { throw new Damaged(DAMAGED); }
  if (!l || typeof l !== "object" || Array.isArray(l)) throw new Damaged(DAMAGED);
  return l;
}
/** The example: the demo's numbers carry [DEMO] in the company name. */
export const isExample = (l) => /\[DEMO\]/.test((l && l.company) || "");
const EMPTY = (company = "") => ({ company, goals: [], notes: [], decisions: [], digests: [], checks: {}, maps: {}, limits: {} });
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}), arr = (v) => (Array.isArray(v) ? v : []);
const state = (l) => ({ company: line(l.company, 80), goals: arr(l.goals), notes: arr(l.notes), decisions: arr(l.decisions), digests: arr(l.digests), checks: obj(l.checks), maps: obj(l.maps), limits: obj(l.limits) });

/* ── What the page opens: every order, refund and ad day of the 12 weeks up to the newest day, each with its file and
   line. Kept apart from latest.json, in parts under 1.5 MB, because Cabinet hands a page at most 2 MB at a time. ── */
export const DAYS = 84;
function pack(F, asOf) {
  const from = addDays(asOf, -DAYS + 1), at = (d) => Math.round((Date.parse(d + "T12:00:00Z") - Date.parse(from + "T12:00:00Z")) / 86400000), cent = (n) => Math.round(n * 100), inside = (x) => x.day >= from && x.day <= asOf;
  const lists = { files: [], products: [], stores: [], campaigns: [] }, seen = {}, idx = (list, id, item) => { const k = list + ":" + id; if (seen[k] == null) { seen[k] = lists[list].length; lists[list].push(item); } return seen[k]; };
  const line0 = (row) => [idx("files", F.rows[row].f, F.rows[row].f), F.rows[row].n], P = (x) => idx("products", x.product, [x.product, x.productName]), first = ["stripe", "store"].map((k) => F.cover[k] && F.cover[k].from).filter(Boolean).sort()[0]; // a day the files cover with nothing sold is a day
  // Lines that make one receipt, or one order paid in parts, share a number (g). kind: 1 starts an order, 0 is a later
  // payment for one, 2 is a day's takings in one line. The last four are written only when a line needs them.
  const size = {}, gs = {}; for (const x of F.sales) size[x.g] = (size[x.g] || 0) + 1; let gn = 0;
  // day, minute, channel, product, store, cents, order number, file, line, first order, cents sent back, day sent back, g, kind, disputed
  const orders = F.sales.filter(inside).sort((a, b) => a.day.localeCompare(b.day) || a.min - b.min || (a.g < b.g ? -1 : a.g > b.g ? 1 : 0)).map((x) => {
    const g = size[x.g] > 1 ? gs[x.g] || (gs[x.g] = ++gn) : 0, kind = x.total ? 2 : x.k ? 1 : 0, more = g || kind !== 1 || x.disputed;
    return [at(x.day), x.min, x.channel, P(x), idx("stores", x.store, [x.store, x.storeName]), cent(x.revenue), x.no, ...line0(x.row), x.first ? 1 : 0, ...(x.back || more ? [cent(x.back || 0), x.back ? at(x.backOn) : -1] : []), ...(more ? [g, kind, x.disputed ? 1 : 0] : [])];
  });
  const refunds = F.refunds.filter(inside).map((x) => [at(x.day), x.channel, P(x), cent(x.amount), x.no, x.bought, ...line0(x.row), idx("stores", x.store, [x.store, x.storeName])]);
  const ads = F.ads.filter(inside).map((x) => [at(x.day), idx("campaigns", x.campaign, [x.campaign, x.channel, x.campaignName]), cent(x.spend)]);
  const books = {}; for (const b of F.books) if (inside(b)) books[at(b.day)] = round2((books[at(b.day)] || 0) + b.amount);
  const booksFrom = F.books.reduce((a, x) => (a && a < x.day ? a : x.day), ""), cover = {};
  for (const [k, c] of Object.entries(F.cover)) cover[k] = [at(c.from), at(c.to), c.quiet];
  const untagged = F.sales.some((x) => x.channelName === "Online");
  const u = F.flags.undated, undated = u.length ? [u.length, round2(u.reduce((a, x) => a + x.v, 0))] : null; // refunds no week can hold: how many, and how much
  return { from, asOf, first: first && first > from ? at(first) : 0, untagged, undated, cover, sign: signOf(F.currency), books, booksFrom: booksFrom ? at(booksFrom) : null, lists, orders, refunds, ads };
}
/** The parts on disk. The first carries everything but the orders that do not fit in it. */
function writeOrders(p, stamp) {
  const dir = path.dirname(FILE), head = Object.assign({}, p); delete head.orders;
  const parts = [[]]; let size = Buffer.byteLength(JSON.stringify(head));
  for (const o of p.orders) { const n = JSON.stringify(o).length + 1; if (size + n > 1400000) { parts.push([]); size = 0; } parts[parts.length - 1].push(o); size += n; }
  fs.mkdirSync(dir, { recursive: true });
  parts.forEach((orders, i) => { const f = path.join(dir, `orders-${i + 1}.json`), tmp = f + ".tmp-" + process.pid; fs.writeFileSync(tmp, JSON.stringify(Object.assign({ stamp }, i ? {} : head, { orders })) + "\n"); fs.renameSync(tmp, f); });
  for (const f of fs.readdirSync(dir)) { const m = f.match(/^orders-(\d+)\.json$/); if (m && +m[1] > parts.length) fs.rmSync(path.join(dir, f), { force: true }); }
  return parts.length;
}

/** Reads the files and works the numbers out. light: only what the page's file holds, without the tables an agent reads. */
export function build(given = current(), light = false) {
  const st = state(given), problems = [];
  const { files, other, F } = read(!isExample(st), st.maps);
  const asOf = lastDay(F);
  const out = Object.assign({ updated: new Date().toISOString(), asOf, sources: [] }, st);
  out.sources = files.map((f) => {
    const ds = (f.days || []).slice().sort();
    return { file: f.file, name: label(f.file), kind: f.kind, out: !!f.out, via: viaOf(f.file), service: viaOf(f.file) === "connected" ? SERVICE[f.kind] || null : null, rows: f.rows.length, counted: f.counted || 0, left: f.left || {}, leftText: leftWords(f.left), sheets: lostSheet(f) ? "gone" : f.tabs && f.tabs.length > 1 && !partsOf(f.file)[1] ? "ask" : "", dates: f.dateAsk ? "ask" : "", from: ds[0] || null, to: ds[ds.length - 1] || null };
  });
  for (const rel of new Set(files.filter((f) => partsOf(f.file)[1]).map((f) => baseOf(f.file)))) {
    const tabs = files.find((f) => baseOf(f.file) === rel).tabs || [], want = arr(obj(st.maps[SHEETS_KEY(rel)]).sheets), gone = tabs.length ? want.filter((x) => !tabs.includes(x)) : [];
    if (gone.length) problems.push(`${rel}: ${gone.length === 1 ? "the picked sheet " + gone[0] + " is" : "the picked sheets " + gone.join(", ") + " are"} not in it any more. ${gone.length === want.length ? "Nothing in it is counted" : "Only the other picked sheets are counted"} until the owner picks its sheets again on the page, under Files`);
  }
  for (const f of files) {
    if (lostSheet(f)) continue;
    if (f.out) continue; // the owner said so on the page
    if (!f.kind) { problems.push(`${f.file}: not a Stripe, store sales, QuickBooks, Google Ads or Meta Ads export. It is left out`); continue; }
    // Lines the numbers should hold but can't: said out loud, with the first line, so the file can be fixed.
    if (f.left.date) problems.push(`${f.file}: ${f.left.date} ${f.left.date === 1 ? "line has" : "lines have"} a date the helper cannot read (line ${f.first.date.n} says "${f.first.date.what}"). Left out of every number. Write dates as 2026-11-05 or 11/05/2026`);
    if (f.left.status) problems.push(`${f.file}: ${f.left.status} ${f.left.status === 1 ? "payment has" : "payments have"} a status the helper does not know (line ${f.first.status.n} says "${f.first.status.what}"). Left out of every number`);
  }
  for (const f of files) if (f.kind) {
    const many = (k, one, more) => `${f.file}: ${f.left[k]} ${f.left[k] === 1 ? one : more} (line ${f.first[k].n} says "${f.first[k].what}"). Left out of every number`;
    if (f.left.amount) problems.push(many("amount", "line has no amount it can read", "lines have no amount it can read"));
    if (f.left.future) problems.push(many("future", "line is dated in the future", "lines are dated in the future"));
    if (f.left.currency) problems.push(many("currency", `line is in another currency than ${F.currency.toUpperCase()}`, `lines are in another currency than ${F.currency.toUpperCase()}`));
    if (f.left.range) problems.push(many("range", "line covers several days at once", "lines cover several days at once") + ". Export the ad report again with one line for each day");
    if (f.dateAsk) problems.push(`${f.file}: its dates can be read two ways, month first or day first. They are read as month first until the owner says`);
    if (f.tabs && f.tabs.length > 1 && !partsOf(f.file)[1]) problems.push(`${f.file}: only its first sheet, ${f.tabs[0]}, is counted. ${f.tabs.length === 2 ? "Sheet " + f.tabs[1] + " is" : "Its other " + (f.tabs.length - 1) + " sheets are"} left out until the owner picks the sheets on the page, under Files`);
  }
  const cash = (n) => signOf(F.currency) + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), few = (l) => l.slice(0, 3).join(", ") + (l.length > 3 ? ` and ${l.length - 3} more` : "");
  for (const c of F.flags.conflicts.slice(0, 5)) problems.push(`Two files disagree on ${c.what}: ${c.a} and ${c.b}. The one in ${c.used} is counted, as the newer file. Remove the wrong file if that is not right`);
  if (F.flags.conflicts.length > 5) problems.push(`${F.flags.conflicts.length - 5} more payments or receipts differ between two files`);
  if (F.flags.undated.length) problems.push(`${F.flags.undated.length} ${F.flags.undated.length === 1 ? "refund has" : "refunds have"} no day (${few(F.flags.undated.map((x) => x.at))}), ${cash(F.flags.undated.reduce((a, x) => a + x.v, 0))} in all. Not in Refunds until an export has the refund date`);
  if (F.flags.early.length) problems.push(`${F.flags.early.length} ${F.flags.early.length === 1 ? "refund is" : "refunds are"} dated before the order (${few(F.flags.early)}). Counted, but check the times`);
  if (F.flags.disputed.length) problems.push(`${F.flags.disputed.length} ${F.flags.disputed.length === 1 ? "payment is" : "payments are"} disputed, ${cash(F.flags.disputed.reduce((a, x) => a + x, 0))} in all. Counted as sales until the dispute is decided`);
  // A photo, an email or a PDF is no export. One line names them all, so the files that matter are not lost among them.
  const loose = other.filter((f) => !/\.xlsx#/i.test(f) && LOOSE.test(f));
  for (const f of other) if (!loose.includes(f)) problems.push(/\.xlsx#/i.test(f) ? `${f}: a file name cannot have .xlsx# in it. It is left out. Rename it` : `${f}: not a CSV file or an Excel workbook (.xlsx). It is left out. Save it as CSV and drop it in again`);
  if (loose.length) problems.push(`${few(loose)}: ${loose.length === 1 ? "a photo, a document or an email, and no export. It is" : "photos, documents or emails, and no exports. They are"} left out`);
  out.problems = problems;
  if (!asOf) { out.currency = F.currency; out.metrics = {}; out.rows = {}; out.hero = null; out.recon = null; out.goalsView = []; out.notesView = []; out.digestsView = []; return { l: out, problems, facts: F }; }
  out.currency = F.currency; out.pack = pack(F, asOf);
  // A note whose lines say something else now is out of date, and the page leaves it out.
  out.notesView = st.notes.map((n) => Object.assign({}, n, { state: (n.rows || []).every((r) => lineOf(r.file, r.n) === r.raw) ? "ok" : "gone" }));
  if (light) return { l: out, problems, facts: F };

  const used = new Set(), metrics = {}, parts = {};
  for (const m of METRICS) {
    const o = { id: m.id, periods: {} };
    for (const p of PERIODS) {
      const [w0, b0] = periodOf(p, asOf), all = pair(F, m.id, w0, b0), P = { cur: all.cur, prev: all.prev, window: all.w, before: all.b, until: all.until, short: all.short, split: {} };
      P.change = all.cur == null || all.prev == null ? null : round2(P.cur - P.prev); P.pct = pct(P.cur, P.prev);
      for (const sp of m.splits) {
        P.split[sp] = segments(F, m.id, sp).map(([id, name]) => {
          const G = (parts[sp] = parts[sp] || parted(F, sp)).get(id), x = pair(G, m.id, w0, b0, sp, id), r = rowsFor(G, m.id, sp, id, x.w, x.b);
          r.ids.concat(r.idsBefore).forEach((y) => used.add(y));
          return { id, name, cur: x.cur, prev: x.prev, change: round2((x.cur || 0) - (x.prev || 0)), pct: pct(x.cur, x.prev), rows: r.ids, rowsBefore: r.idsBefore, count: r.count, countBefore: r.before };
        }).filter((s) => s.cur || s.prev).sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.name.localeCompare(b.name));
      }
      o.periods[p] = P;
    }
    metrics[m.id] = o;
  }
  out.metrics = metrics;

  // The hero: revenue this week against last week, day by day, and the split that moved it most.
  const W = metrics.revenue.periods.week, wk = win(asOf, 7);
  const daysCur = [], daysPrev = [];
  for (let i = 0; i < 7; i++) { const d = addDays(wk[0], i); daysCur.push({ day: d, v: value(F, "revenue", [d, d], null, null) }); const e = addDays(d, -7); daysPrev.push({ day: e, v: value(F, "revenue", [e, e], null, null) }); }
  let driver = null;
  // The channel is the most telling split (it names where the orders came from); product and store only when it can't say.
  // Only a split with two groups or more can say what moved it: one channel "moving it most" is the whole number again.
  for (const sp of ["channel", "product", "store"]) { if (W.split[sp].length < 2 || W.prev == null) continue; const s = W.split[sp].find((x) => Math.sign(x.change) === Math.sign(W.change)); if (s && W.change) { driver = { split: sp, id: s.id, name: s.name, change: s.change, cur: s.cur, prev: s.prev }; break; } }
  out.hero = { metric: "revenue", cur: W.cur, prev: W.prev, change: W.change, pct: W.pct, window: W.window, before: W.before, days: daysCur, daysBefore: daysPrev, driver };

  // Stripe against the books (an accounting export such as QuickBooks): the online sales each says came in, day by day, the last two weeks.
  if (F.books.length && F.cover.stripe) {
    // Only days both files reach: a day after one ends is not a difference, it is not there yet.
    const rdays = [], two = win(asOf, 14), start = F.books.reduce((a, x) => (a < x.day ? a : x.day), "9"), end = F.books.reduce((a, x) => (a > x.day ? a : x.day), "");
    for (let i = 0; i < 14; i++) {
      const d = addDays(two[0], i); if (d < start || d > end || d < F.cover.stripe.from || d > F.cover.stripe.to) continue;
      const s = F.sales.filter((x) => x.day === d && x.store === "online"), b = F.books.filter((x) => x.day === d);
      const stripe = round2(s.reduce((a, x) => a + x.revenue, 0)), books = round2(b.reduce((a, x) => a + x.amount, 0));
      const diff = round2(stripe - books);
      const refundRows = F.refunds.filter((x) => x.day === d && x.store === "online");
      const top = Math.abs(diff) >= 0.005 ? s.slice().sort((a, z) => F.rows[z.row].v - F.rows[a.row].v).slice(0, 6).map((x) => x.row) : [];
      if (Math.abs(diff) >= 0.005) { b.forEach((x) => used.add(x.row)); top.forEach((x) => used.add(x)); refundRows.forEach((x) => used.add(x.row)); }
      rdays.push({ day: d, stripe, stripeCount: s.length, books: b.length ? books : null, bookRows: Math.abs(diff) >= 0.005 ? b.map((x) => x.row) : [], diff, stripeRows: top,
        refunded: round2(refundRows.reduce((a, x) => a + x.amount, 0)), refundRows: Math.abs(diff) >= 0.005 ? refundRows.map((x) => x.row) : [] });
      // What the rows show: no entry that day, an entry net of that day's refunds, or a gap the rows do not explain.
      const last = rdays[rdays.length - 1];
      last.why = Math.abs(diff) < 0.005 ? "same" : !b.length ? "missing" : Math.abs(diff - last.refunded) < 0.005 ? "refunds" : "other";
    }
    const stripe = round2(rdays.reduce((a, x) => a + x.stripe, 0)), books = round2(rdays.reduce((a, x) => a + x.books, 0));
    const off = rdays.filter((x) => Math.abs(x.diff) >= 0.005).map((x) => x.day);
    out.recon = { window: two, apart: round2(rdays.reduce((a, x) => a + Math.abs(x.diff), 0)), stripe, books, diff: round2(stripe - books), days: rdays, off, explained: off.filter((d) => stands(st.checks[d], rdays.find((x) => x.day === d).diff)) };
  } else out.recon = null;

  // Goals: this month so far against the goal, at the pace the month has run.
  const m0 = asOf.slice(0, 8) + "01", dim = new Date(Date.UTC(+asOf.slice(0, 4), +asOf.slice(5, 7), 0)).getUTCDate(), ran = +asOf.slice(8, 10);
  // Every number's month so far, so a goal added later on the example the page showed has its number too.
  // A shop whose files start inside the month has run only since then.
  const born = ["stripe", "store"].filter((k) => F.cover[k]).map((k) => F.cover[k].from).sort()[0], late = born && born > m0 ? gapDays(m0, born) : 0;
  out.month = { from: m0, to: asOf, days: dim, ran, late, actual: Object.fromEntries(METRICS.map((m) => [m.id, pair(F, m.id, [m0, asOf], [m0, asOf])])) };
  out.goalsView = goalsView(st.goals, out.month);

  // The weekly digest: the numbers worked out for its week, the Analyst's words, and the decision.
  out.digestsView = st.digests.map((dg) => digestView(F, dg, st.company, files, st.decisions)).sort((a, b) => b.week.localeCompare(a.week));
  out.rows = {}; for (const id of used) if (F.rows[id]) out.rows[id] = F.rows[id];
  return { l: out, problems, facts: F };
}

function goalsView(goals, month) {
  return goals.filter((g) => METRIC[g.metric]).map((g) => {
    const x = month.actual[g.metric], actual = x.cur, ratio = METRIC[g.metric].unit === "ratio" || g.metric === "average", low = g.metric === "spend" || g.metric === "refunds";
    const pace = ratio ? g.target : round2(g.target * (month.ran - (month.late || 0)) / (month.days - (month.late || 0)));
    return { id: g.id, metric: g.metric, target: g.target, actual, pace, status: actual == null ? "no file" : x.short.length ? "not complete" : (low ? actual <= pace : actual >= pace) ? "on track" : low ? "over" : "behind", by: g.by, on: g.on, hand: !!g.hand };
  });
}

/** A digest's week runs Monday to Sunday. Each change is a number (and maybe one segment of it), that week against the week before. */
export function digestView(F, dg, company = "", files = null, decisions = []) {
  const w = [dg.week, addDays(dg.week, 6)], b = back(w, 7);
  const changes = (dg.changes || []).map((c) => {
    const m = METRIC[c.metric]; if (!m) return null;
    const x = pair(F, c.metric, w, b, c.split || null, c.seg || null), cur = x.cur, prev = x.prev; if (cur == null) return null;
    const segName = c.split ? (segments(F, c.metric, c.split).find(([id]) => id === c.seg) || [])[1] || c.seg : "";
    const dir = prev == null ? "was" : cur > prev ? "rose" : cur < prev ? "fell" : "held";
    const who = c.split === "channel" ? SAID[c.seg] || segName : segName;
    const title = (segName ? (c.metric === "revenue" ? (c.split === "product" ? "Sales of " : "Revenue from ") + who : m.name + ", " + segName) : m.name) + " " + dir;
    return { metric: c.metric, split: c.split || null, seg: c.seg || null, segName, title, cur, prev, until: x.until, from: x.w[0], pct: pct(cur, prev), note: c.note || "" };
  }).filter(Boolean);
  // A decision is said as its question. One the owner answered since is not asked again, unless the words are their own.
  const d = decisions.find((x) => x.id === (dg.decisionId || dg.decision)), decision = d && (!dg.hand || dg.decision === d.id) ? (d.st === "open" || d.st === "list" ? d.q : "") : dg.decision;
  const all = pair(F, "revenue", w, b), back2 = pair(F, "refunds", w, b);
  const v = Object.assign({}, dg, { changes, decision, weekEnd: w[1], before: b, company, sign: signOf(F.currency), total: { cur: all.cur, prev: all.prev, net: all.cur == null ? null : round2(all.cur - (back2.cur || 0)), netPrev: all.prev == null ? null : round2(all.prev - (back2.prev || 0)), short: all.short } });
  // The email names only the exports that were read: no Meta Ads line for a business with no Meta Ads report.
  if (files) {
    // One short sentence: services only through their connection, files by kind and where they came from.
    const SHORT = { stripe: "payments", store: "till", google: "ads", meta: "ads" }, svc = [], by = { drive: [], app: [], added: [] };
    for (const f of files.filter((x) => x.kind && x.kind !== "quickbooks" && x.counted && x.days.some((y) => y >= b[0] && y <= w[1]))) {
      const via = viaOf(f.file);
      if (via === "connected" && SERVICE[f.kind]) { if (!svc.includes(SERVICE[f.kind])) svc.push(SERVICE[f.kind]); continue; }
      const g = by[via === "connected" ? "app" : via]; if (!g.includes(SHORT[f.kind])) g.push(SHORT[f.kind]);
    }
    v.from = svc.concat([["drive", "in your Drive folder"], ["app", "in the apps you added"], ["added", "you added"]].filter(([k]) => by[k].length).map(([k, w]) => "the " + listed(by[k]) + (by[k].length > 1 ? " exports " : " export ") + w));
  }
  v.body = digestText(v);
  return v;
}
const listed = (a) => (a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a[a.length - 1] : a[0] || "");
const fmt = (unit, n, sign = "$") => n < 0 ? "−" + fmt(unit, -n, sign) : unit === "each" ? sign + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : unit === "money" ? sign + Math.round(n).toLocaleString("en-US") : unit === "ratio" ? sign + n.toFixed(2) : Math.round(n).toLocaleString("en-US");
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const human = (d) => MON[+d.slice(5, 7) - 1] + " " + +d.slice(8, 10);
export function digestText(v) {
  const name = String(v.company || "").replace(/\s*\[DEMO\]\s*/g, " ").trim(), days = (a, b) => a === b ? human(a) : `${human(a)} to ${a.slice(0, 7) === b.slice(0, 7) ? +b.slice(8) : human(b)}`, t = v.total, f = (u, n) => fmt(u, n, v.sign);
  const lines = [`Subject: ${name ? name + ", " : ""}${days(v.week, v.weekEnd)}`, "", `Monday to Sunday, ${t.prev == null ? "with no full week before it in the files" : "against " + days(...v.before)}.`, "",
    t.cur == null ? "No sales file covers this week." : `Revenue in all: ${f("money", t.cur)}${t.prev == null ? "" : ", from " + f("money", t.prev)}. After refunds: ${f("money", t.net)}${t.netPrev == null ? "" : ", from " + f("money", t.netPrev)}.${t.short.length ? " Not complete: a sales file stops before the week ends." : ""}`, ""];
  v.changes.forEach((c, i) => { const u = c.metric === "average" ? "each" : METRIC[c.metric].unit, same = c.cur === c.prev; lines.push(`${i + 1}. ${c.title}${same ? " at" : c.prev == null ? "" : " to"} ${f(u, c.cur)}${same || c.prev == null ? "" : ", from " + f(u, c.prev)}${c.until ? `, for ${days(c.from, c.until)} only` : ""}.${c.note ? " " + c.note : ""}`, ""); });
  if (v.decision) lines.push("To decide: " + v.decision, "");
  lines.push(v.from && v.from.length ? "Every number comes from " + listed(v.from) + "." : "Every number comes from your exports.");
  return lines.join("\n");
}

/* ── Writing: one at a time, and all at once ──
   The page's server and the Analyst's CLI are two processes that read the numbers, change them and write them back. One
   at a time holds the lock for all three steps, so neither writes over what the other just saved. A lock is left over
   only when its process is gone; after ten minutes it counts as left over in any case, because a save takes seconds. */
const LOCK = FILE + ".lock", TAKEOVER = LOCK + ".takeover", MARK = `${process.pid}-${randomUUID()}`;
export class Busy extends Error {}
const claim = (file) => { try { fs.writeFileSync(file, MARK, { flag: "wx" }); return true; } catch (e) { if (e.code === "EEXIST") return false; throw e; } };
const old = (file, ms = 10000) => { try { return Date.now() - fs.statSync(file).mtimeMs > ms; } catch (e) { if (e.code === "ENOENT") return false; throw e; } };
const running = (file) => {
  let pid = 0; try { pid = parseInt(fs.readFileSync(file, "utf8"), 10) || 0; } catch (e) { if (e.code !== "ENOENT") throw e; }
  if (!pid || pid === process.pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
};
const left = (file) => old(file) && (!running(file) || old(file, 600000));
const mine = () => { try { return fs.readFileSync(LOCK, "utf8") === MARK; } catch (e) { if (e.code === "ENOENT") return false; throw e; } };
export function locked(work) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  for (const until = Date.now() + 20000; !claim(LOCK);) {
    if (left(LOCK) && claim(TAKEOVER)) { try { if (left(LOCK)) fs.rmSync(LOCK, { force: true }); } finally { fs.rmSync(TAKEOVER, { force: true }); } continue; }
    if (left(TAKEOVER)) fs.rmSync(TAKEOVER, { force: true });
    if (Date.now() > until) throw new Busy("The numbers are being saved right now. Nothing was changed. Try again in a moment.");
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  }
  try { return work(); } finally { if (mine()) fs.rmSync(LOCK, { force: true }); }
}
/** What the page reads: the owner's and the Analyst's additions, the files, and how many parts the orders come in. */
function pageFile(b) {
  const l = b.l, o = Object.assign({ updated: l.updated, asOf: l.asOf }, state(l), { sources: l.sources, problems: b.problems, currency: l.currency });
  o.notes = l.asOf ? l.notesView : o.notes;
  if (l.pack) { o.stamp = createHash("sha1").update(JSON.stringify(l.pack)).digest("hex").slice(0, 12); o.parts = 1; }
  return o;
}
/** Builds from the files with this state and writes it: the orders first, then latest.json, which names them. Call it
    inside locked(). The orders are written again only when they changed. */
export function save(st) {
  const b = build(st, true), o = pageFile(b);
  let had = {}; try { had = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { had = {}; }
  if (o.stamp) o.parts = had.stamp === o.stamp && had.parts && fs.existsSync(path.join(path.dirname(FILE), `orders-${had.parts}.json`)) ? had.parts : writeOrders(b.l.pack, o.stamp);
  else for (const f of fs.existsSync(path.dirname(FILE)) ? fs.readdirSync(path.dirname(FILE)) : []) if (/^orders-\d+\.json$/.test(f)) fs.rmSync(path.join(path.dirname(FILE), f), { force: true });
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(o) + "\n");
  fs.renameSync(tmp, FILE);
  return { l: o, problems: b.problems };
}

/* ── Checking an agent's words and rows ── */
function wordsProblem(where, t, max = 300, names = []) {
  const s = String(t == null ? "" : t);
  if (!s.trim()) return `${where}: needs words`;
  if (s.length > max) return `${where}: at most ${max} characters`;
  if (DASH.test(s)) return `${where}: uses a dash as a break. Write two sentences instead`;
  if (FIGURE.test(s)) return `${where}: carries an amount or a percentage. The numbers come from the files: write the words, the helper adds the numbers`;
  let rest = s.replace(DATES, " ").replace(/\b[A-Z]{1,6}-\d+\b/g, " ").replace(/#\s?\d[\w-]*|\b(?:order|receipt|invoice|ticket)(?: number)? \d{3,}(?:\.0)?\b/gi, " "); for (const n of names) rest = rest.split(n).join(" ");
  if (COUNT.test(rest)) return `${where}: carries a count ("${rest.match(COUNT)[0]}"). The page counts the lines and shows them beside your words. Write it without the number`;
  if (CAUSE.test(s)) return `${where}: states a cause ("${s.match(CAUSE)[0]}"). The lines show what happened, not why. Say what they show, or "Your files do not say why"`;
  if (MONEY.test(s)) return `${where}: promises money. Leave that to the owner`;
  return null;
}
/** Why a cited row can't stand, or null when line n of the file says exactly this. */
export function rowProblem(r) {
  if (!r || typeof r !== "object") return "a row is { file, n, raw }";
  const raw = lineOf(r.file, r.n);
  if (raw == null) return `"${r.file}" has no line ${r.n}`;
  if (r.raw != null && r.raw !== raw) return `line ${r.n} of "${r.file}" does not say that. Copy the line exactly, or leave raw out and the helper copies it`;
  return null;
}

/* ── An agent's write laid over what is on disk now ──
   Notes, open decisions and the digest are the Analyst's; goals set by hand, a day of the books marked explained, an
   answered decision, an email edited by hand and one waiting for an OK in the chat are the owner's, and stay. */
const ZERO = ["spend", "refunds"]; // a goal of none is a goal here
export const DSTATES = ["open", "list", "done", "no"];
/** Why a line does not belong to the number it is cited for, or null. The line must be counted, from the week or month told
    or the one before, and from the same channel, product, store or campaign. */
function strayRow(F, asOf, x, r) {
  const at = (l) => l.filter((y) => { const z = F.rows[y.row]; return z && z.f === r.file && z.n === +r.n; });
  const sale = at(F.sales), ad = at(F.ads), back1 = at(F.refunds), book = at(F.books), first = sale.filter((y) => y.first), any = [...sale, ...ad, ...back1, ...book], here = `line ${r.n} of "${r.file}"`;
  if (!any.length) return `${here} is not counted in any number, so it shows nothing`;
  const fit = x.metric === "spend" ? ad : x.metric === "return" ? ad.concat(sale) : x.metric === "refunds" ? back1.concat(sale) : x.metric === "new" ? first : sale.concat(ad, book);
  if (!fit.length) return `${here} is not about ${METRIC[x.metric].name.toLowerCase()}`;
  const [w, b] = periodOf(x.period === "month" ? "month" : "week", asOf);
  if (!fit.some((y) => y.day >= b[0] && y.day <= addDays(w[1], 6))) return `${here} is from outside ${human(b[0])} to ${human(w[1])}`;
  if (x.split && x.seg && !fit.some((y) => { const id = segOf(x.split, y)[0]; return id == null || id === x.seg; })) return `${here} is not from ${x.seg}`;
  return null;
}
const newest = (st) => { const b = build(st, true), F = b.facts; return { asOf: b.l.asOf, F, names: [...new Set([...F.sales.flatMap((x) => [x.productName, x.storeName]), ...F.ads.map((x) => x.campaignName)])].filter(Boolean).sort((a, z) => z.length - a.length) }; };
export function merge(cur, inc) {
  const out = state(JSON.parse(JSON.stringify(cur))), kept = [], refused = [];
  inc = inc || {};
  for (const k of Object.keys(inc)) if (JUDGE.test(k)) refused.push(`"${k}" is not kept. Nobody is scored or ranked here`);
  for (const k of ["checks", "maps", "limits", "metrics", "rows", "hero", "recon", "sources"]) if (inc[k] !== undefined) refused.push(`"${k}" is not written by hand: ${k === "checks" ? "only the owner marks a day of the books explained" : k === "maps" ? "the owner says on the page what a file is" : k === "limits" ? "the owner sets it on the page" : "the helper works it out from the exports"}`);
  if (inc.company && (!out.company || isExample(out))) out.company = line(inc.company, 80); // a name the owner typed stays
  const N = (inc.notes || []).length || (inc.decisions || []).length || inc.digest ? newest(out) : null, asOf = N && N.asOf, names = N ? N.names : [];
  /** The lines something rests on, copied word for word. */
  const rowsOf = (where, list, about) => {
    if (!Array.isArray(list) || !list.length) { refused.push(`${where}: it rests on at least one export line: rows [{ file, n }]`); return []; }
    const rows = [];
    for (const r of list) { const p = !isExample(out) && r && EXAMPLE_FILE.test(String(r.file)) ? `"${r.file}" is the example's, not the person's` : rowProblem(r) || (N && asOf && METRIC[about.metric] ? strayRow(N.F, asOf, about, r) : null); if (p) refused.push(`${where}: ${p}`); else rows.push({ file: r.file, n: r.n, raw: lineOf(r.file, r.n) }); }
    return rows;
  };
  for (const n of inc.notes || []) {
    const where = `Note ${n && n.id ? n.id : "(no id)"}`;
    if (!n || !ID.test(n.id || "")) { refused.push(`${where}: the id is lower case letters, numbers and hyphens`); continue; }
    if (n.drop) { out.notes = out.notes.filter((x) => x.id !== n.id); continue; }
    if (!METRIC[n.metric]) { refused.push(`${where}: "metric" is one of ${METRICS.map((m) => m.id).join(", ")}`); continue; }
    if (n.period && !PERIODS.includes(n.period)) refused.push(`${where}: "period" is week or month`);
    if (n.split && !METRIC[n.metric].splits.includes(n.split)) refused.push(`${where}: ${METRIC[n.metric].name} splits by ${METRIC[n.metric].splits.join(", ")}`);
    for (const k of Object.keys(n)) if (JUDGE.test(k)) refused.push(`${where}: "${k}" is not kept`);
    const bad = wordsProblem(where, n.text, 400, names); if (bad) refused.push(bad);
    const rows = rowsOf(where, n.rows, n);
    const o = { id: n.id, metric: n.metric, period: n.period || "week", split: n.split || null, seg: n.seg || null, text: line(n.text, 400), rows, by: "Numbers Analyst", at: new Date().toISOString(), asOf };
    const i = out.notes.findIndex((x) => x.id === n.id); if (i >= 0) out.notes[i] = o; else out.notes.push(o);
  }
  for (const d of inc.decisions || []) {
    const where = `Decision ${d && d.id ? d.id : "(no id)"}`;
    if (!d || !ID.test(d.id || "")) { refused.push(`${where}: the id is lower case letters, numbers and hyphens`); continue; }
    const i = out.decisions.findIndex((x) => x.id === d.id), e = out.decisions[i];
    if (e && (e.st !== "open" || e.own)) { kept.push(`${d.id}: the owner already answered it, left as it is`); continue; }
    if (e && (e.draftBy || e.doer || e.cost || e.expect)) { kept.push(`${d.id}: the owner wrote in it, left as it is`); continue; }
    if (d.drop) { if (e) out.decisions.splice(i, 1); continue; }
    // A day the books do not show the money for has no line to cite: the difference itself is what it rests on.
    const books = d.metric === "books"; if (books && !((build(state(JSON.parse(JSON.stringify(out)))).l.recon || {}).off || []).length) { refused.push(`${where}: the online payments and the books are equal, so there is nothing to ask about them`); continue; }
    if (!books && !METRIC[d.metric]) { refused.push(`${where}: "metric" is one of ${METRICS.map((m) => m.id).join(", ")}, or books for a day that differs`); continue; }
    if (books) { delete d.split; delete d.seg; }
    if (d.split && !METRIC[d.metric].splits.includes(d.split)) refused.push(`${where}: ${METRIC[d.metric].name} splits by ${METRIC[d.metric].splits.join(", ")}`);
    if (d.split && !d.seg) refused.push(`${where}: "split" needs "seg", the segment's id from why`);
    for (const k of Object.keys(d)) if (JUDGE.test(k)) refused.push(`${where}: "${k}" is not kept`);
    for (const bad of [wordsProblem(where + " q", d.q, 90, names), wordsProblem(where + " text", d.text, 320, names), d.draft ? wordsProblem(where + " draft", d.draft, 1500, names) : null]) if (bad) refused.push(bad);
    if (d.q && !/\?$/.test(String(d.q).trim())) refused.push(`${where}: "q" is a question the owner answers with yes or not now`);
    const o = { id: d.id, q: line(d.q, 90), text: line(d.text, 320), metric: d.metric, split: d.split || null, seg: d.seg || null, rows: books && !(d.rows || []).length ? [] : rowsOf(where, d.rows, { metric: d.metric, split: d.split, seg: d.seg, period: "month" }), draft: d.draft ? String(d.draft).trim().slice(0, 1500) : "", st: "open", by: "Numbers Analyst", at: e ? e.at : new Date().toISOString(), asOf: e ? e.asOf : asOf };
    if (i >= 0) out.decisions[i] = o; else out.decisions.push(o);
  }
  if ((inc.decisions || []).length && out.decisions.filter((x) => x.st === "open").length > 3) refused.push("At most three decisions wait for the owner at once. Drop one with { id, drop: true }");
  for (const g of inc.goals || []) {
    if (!g || !METRIC[g.metric]) { refused.push(`a goal needs "metric", one of ${METRICS.map((m) => m.id).join(", ")}`); continue; }
    if (!(typeof g.target === "number" && (g.target > 0 || (g.target === 0 && ZERO.includes(g.metric))))) { refused.push(`Goal ${g.metric}: "target" is a number above zero`); continue; }
    const e = out.goals.find((x) => x.metric === g.metric);
    if (e && e.hand) { if (e.target !== g.target) kept.push(`goal ${g.metric}: kept ${e.target}, set by ${e.by}`); continue; }
    if (e) { e.target = g.target; continue; }
    out.goals.push({ id: "goal-" + g.metric, metric: g.metric, target: g.target, by: "Numbers Analyst", on: today() });
  }
  if (inc.digest) {
    const d = inc.digest, where = "Digest";
    if (!isDay(d.week) || weekday(d.week) !== 0) refused.push(`${where}: "week" is the Monday it starts, written YYYY-MM-DD`);
    else if (addDays(d.week, 6) >= today()) refused.push(`${where}: the week of ${d.week} has not ended yet`);
    const ch = Array.isArray(d.changes) ? d.changes : [];
    if (ch.length < 1 || ch.length > 3) refused.push(`${where}: one to three changes, only the ones that matter`);
    // A week is told only when every sales file reaches its end, and a number only when its own files do.
    if (isDay(d.week) && N) {
      const w = [d.week, addDays(d.week, 6)], b = back(w, 7), all = pair(N.F, "revenue", w, b);
      if (!asOf || asOf < w[1] || all.short.length) refused.push(`${where}: the sales files do not reach ${human(w[1])} yet, so the week is not complete. Draft nothing and say which file is behind`);
      if (all.begins) refused.push(`${where}: the sales files start on ${human(all.begins)}, after the week began, so the week is not complete. Draft nothing and say so`);
      ch.forEach((c, i) => { const x = c && METRIC[c.metric] && pair(N.F, c.metric, w, b, c.split || null, c.seg || null); if (x && !all.begins && x.begins) refused.push(`${where}: change ${i + 1}: the file behind ${METRIC[c.metric].name.toLowerCase()} starts after the week began. Pick another change`); if (x && x.short.length) refused.push(`${where}: change ${i + 1}: the file behind ${METRIC[c.metric].name.toLowerCase()} stops before the week ends. Pick another change`); });
    }
    ch.forEach((c, i) => {
      if (!c || !METRIC[c.metric]) return refused.push(`${where}: change ${i + 1} needs "metric"`);
      if (c.split && !METRIC[c.metric].splits.includes(c.split)) refused.push(`${where}: change ${i + 1}: ${METRIC[c.metric].name} splits by ${METRIC[c.metric].splits.join(", ")}`);
      if (c.note != null && c.note !== "") { const b = wordsProblem(`${where}: change ${i + 1}`, c.note, 200, names); if (b) refused.push(b); }
    });
    // The decision is one of the open ones, by its id or its question, or a question of its own, or none.
    const dq = String(d.decision || "").trim(), dd = out.decisions.find((x) => x.id === dq || x.q === dq);
    if (dd && dd.st !== "open" && dd.st !== "list") refused.push(`${where}: the owner already answered "${dd.q}". Pick another decision, or none`);
    if (dq && !dd) { const bd = wordsProblem(`${where}: the decision`, dq, 240, names) || (/\?$/.test(dq) ? null : `${where}: "decision" is a question, or the id of an open decision`); if (bd) refused.push(bd); }
    const id = "digest-" + d.week, e = out.digests.find((x) => x.id === id);
    const o = { id, week: d.week, changes: ch.map((c) => ({ metric: c.metric, split: c.split || null, seg: c.seg || null, note: line(c.note, 200) })), decision: line(dd ? dd.q : dq, 240), decisionId: dd ? dd.id : null, drafted: new Date().toISOString(), status: "drafted" };
    if (e && (e.status === "asked" || e.status === "sent")) kept.push(`${id}: ${e.status === "sent" ? "already emailed" : "waiting for an OK in the chat"}, left as it is`);
    else if (e && e.hand) kept.push(`${id}: the owner edited it, left as it is`);
    else if (e) { if (e.decisionBy) { o.decision = e.decision; o.decisionId = null; o.decisionBy = e.decisionBy; kept.push(`${id}: kept the decision ${e.decisionBy} wrote`); } Object.assign(e, o); }
    else out.digests.push(o);
  }
  return { given: out, kept, refused };
}

/* ── A file the owner adds on the page ── */
const guess = (head, rows) => {
  // A header in other words still shows itself by what is under it: days, and written amounts.
  const under = (h, t) => { const v = rows.slice(0, 40).map((r) => r.c[h]).filter(Boolean); return v.length > 0 && v.filter(t).length >= v.length * 0.8; };
  const find = (...res) => { for (const re of res) { const h = head.find((x) => re.test(x)); if (h) return h; } return ""; };
  // Shopify's own export of orders: one line for each item, and the order's total on the first of them.
  if (["Name", "Created at", "Total", "Financial Status", "Lineitem name"].every((h) => head.includes(h))) return { kind: "", date: "Created at", amount: "Total", name: "Lineitem name", id: "Name", status: "Financial Status", place: "", channel: "", email: head.includes("Email") ? "Email" : "", qty: "" };
  const amount = find(/^(amount|net sales|net|total|cost|spend|gross|price)$/i, /amount|total|cost|spen[dt]|sales|price/i) || head.find((h) => under(h, (v) => /^\D{0,4}\d[\d.,]*[.,]\d{2}\D{0,4}$/.test(v))) || "";
  return {
    kind: "", // the owner says what it is: a wrong guess would count one kind of money as another
    date: find(/^(date|day)$/i, /date|created|day\b/i) || head.find((h) => under(h, (v) => dayOf(v) || dayOf(v, true))) || "",
    amount, qty: /price|\bunit/i.test(amount) ? find(/^(qty|quantity|pieces|units)$/i, /quantity|\bqty\b/i) : "",
    // The number of the sale. A date, a status or the number of a buyer or a product is not one.
    name: find(/campaign/i, /product(?!.*\b(id|code)\b)|item|article|category/i, /description|name/i), id: find(/^(id|order|order id|order number|transaction id|receipt|invoice|ticket)$/i, /^(?!.*(date|time|status|total|amount|qty|quantity|type)).*(order|receipt|invoice|ticket|transaction)(?!s\b)/i, /^(?!.*(customer|client|buyer|user|product|item|sku|store|shop)).*\bid\b/i),
    status: find(/status|state/i), place: find(/location|store|branch/i), channel: find(/source|channel/i), email: find(/e-?mail/i),
  };
};
const cleanName = (v) => { const n = line(String(v || "").replace(/[\u0000-\u001f\u007f]/g, "").replace(/^.*[\\/]/, ""), 400).replace(/^[.~]+/, "").replace(/#/g, " ").replace(/^(.{110}).*(\.\w+)$/, "$1$2"); return SHEET.test(n) ? n.replace(EXAMPLE_FILE, "").trim() : null; };
function textFrom(name, buf) {
  if (!buf.length) throw no(400, "That file is empty.");
  if (/\.xlsx$/i.test(name)) { try { return bookText(buf); } catch (e) { if (e instanceof TooBig) throw no(400, "That workbook is too big to read. Save the sheet you need as CSV and add that."); throw no(400, "That Excel file could not be opened. Save it as CSV and add that."); } }
  if (buf.subarray(0, 2).toString("latin1") === "PK" || (buf.subarray(0, 4000).includes(0) && !(buf[0] === 0xff && buf[1] === 0xfe))) throw no(400, "That is not a CSV file. Save it as CSV or .xlsx and add that.");
  const t = decode(buf);
  if (/^\s*(<!doctype html|<html|<script)/i.test(t)) throw no(400, "That is a web page and not the file itself. Download the file first, then add it.");
  return t;
}
/** What a file would bring, before it is kept: what it is, the lines counted, and why the others are left out. */
export function peek(name, buf, map) {
  const n = cleanName(name); if (!n) throw no(400, "Add a CSV file or an Excel workbook (.xlsx).");
  if (!/\.xlsx$/i.test(n)) return look(n, () => textFrom(n, buf), map);
  const tabs = []; textFrom(n, buf); bookText(buf, tabs);
  return look(n, (sheet) => bookText(buf, [], sheet), map, tabs);
}
/** textAt(sheet): the file's text, or one sheet of it. A workbook with more than one sheet is read only once the owner picked. */
function look(n, textAt, map, tabs = []) {
  const st = state(current()), own = !isExample(st), maps = own ? st.maps : {}, many = tabs.length > 1;
  const pick = many ? arr((map && map.sheets) || obj(maps[SHEETS_KEY(n)]).sheets).filter((x) => tabs.includes(x)) : [];
  const m = map ? Object.assign({}, map) : null; if (m) delete m.sheets; map = m && Object.keys(m).length ? m : null;
  // Counted next to the files already here, so a line that is in one of them says so.
  const before = own ? read(true, st.maps).files.filter((x) => baseOf(x.file) !== n).map((x) => Object.assign({}, x)) : [];
  const count = (fs1) => {
    const F = fs1.length && fs1.every((f) => f.kind) ? facts(before.concat(fs1.map((f) => Object.assign(f, { at: Infinity })))) : null, mine = new Set(fs1.map((f) => f.file));
    const sum = F ? [...F.sales.map((x) => [x.row, x.revenue]), ...F.refunds.filter((x) => !x.sale).map((x) => [x.row, -x.amount]), ...F.ads.map((x) => [x.row, x.spend]), ...F.books.map((x) => [x.row, x.amount])].filter(([id]) => mine.has(F.rows[id].f)).reduce((a, x) => a + x[1], 0) : 0;
    return { F, sum: round2(sum) };
  };
  const files = many ? pick.map((x) => n + "#" + x) : [n], texts = files.map((f) => textAt(partsOf(f)[1]));
  // Every sheet with its lines and, when its layout is known, its total: what there is to pick from.
  const sheets1 = many ? tabs.map((x) => { const f = readText(n + "#" + x, textAt(x), maps), c = count([f]); return { name: x, lines: f.rows.length, kind: f.kind, sum: c.F ? c.sum : null, sign: c.F ? signOf(c.F.currency) : "" }; }) : [];
  if (many && !pick.length) return { name: n, known: false, kind: null, head: [], map: null, problem: "", lines: 0, counted: 0, sum: 0, from: null, to: null, left: "", exists: exportFiles().includes(n), dates: "", tabs, picked: [], sheets: sheets1, sign: "$", disagree: 0, undated: 0 };
  const f0 = readText(files[0], texts[0], maps);
  if (f0.head.length < 2) throw no(400, many ? `Sheet ${line(pick[0], 40)} has no columns to read. Pick another one.` : "That file has no columns to read. Save it as CSV or .xlsx with a header line.");
  const known = !!f0.kind && !f0.map, g = map && map.kind != null ? map : f0.out ? Object.assign(guess(f0.head, f0.rows), { kind: "none" }) : f0.map ? st.maps[headKey(f0.head)] : Object.assign(guess(f0.head, f0.rows), map || {});
  let f = f0, problem = "", use = maps;
  if (!known) { try { use = Object.assign({}, maps, { [headKey(f0.head)]: cleanMap(g, f0.head) }); f = readText(files[0], texts[0], use); } catch (e) { problem = e.message; f = Object.assign({}, f0, { kind: null }); } }
  const rows0 = f.rows, own1 = known || !f.kind ? null : use[headKey(f0.head)];
  // One order number on several lines, each with an amount: the items of an order, or its total again. Only the owner knows.
  const twiceIn = () => { const had = new Set(); return rows0.some((r) => { const k = r.c._order || r.c.id; if (!k || amountOf(r.c.Amount) == null) return false; if (had.has(k)) return true; had.add(k); return false; }); };
  const several = !!own1 && f.kind === "stripe" && !own1.qty && twiceIn(), noMoney = !!own1 && rows0.slice(0, 400).every((r) => r.c._ours || /^\$?$/.test(currencyOf(f.kind, r.c)));
  if (several && !own1.each) { problem = "Some order numbers are on more than one line. Say what one line is."; f = Object.assign({}, f, { kind: null }); }
  const all = [f, ...files.slice(1).map((x, i) => readText(x, texts[i + 1], use))]; for (const x of all) x.order = (map && map.dates) || x.order || f0.order;
  if (f.kind) { const odd = all.find((x) => !x.kind); if (odd) { problem = `Sheet ${line(partsOf(odd.file)[1], 40)} has other columns than the first one you picked. Leave it out, or save it as a file of its own`; f = Object.assign({}, f, { kind: null }); all[0] = f; } }
  const { F, sum } = count(all), ds = all.flatMap((x) => x.days || []).sort(), left = {}; for (const x of all) for (const [k, v] of Object.entries(x.left || {})) left[k] = (left[k] || 0) + v;
  return { name: n, known, kind: f.kind, out: !!f.out, head: f0.head, heads: all.map((x) => x.head), map: known ? null : g, problem, lines: all.reduce((a, x) => a + x.rows.length, 0), counted: F ? all.reduce((a, x) => a + (x.counted || 0), 0) : 0, sum, from: ds[0] || null, to: ds[ds.length - 1] || null, left: leftWords(left), exists: exportFiles().includes(n), dates: all.some((x) => x.dateAsk) ? "ask" : f.order || "", tabs, picked: pick, sheets: sheets1, sign: F ? signOf(F.currency) : "$", several, cur: noMoney && F ? own1.cur || F.currency : "", curs: noMoney ? Object.keys(SIGN) : [],
    disagree: F ? F.flags.conflicts.filter((x) => (x.a + x.b).includes(" of " + n)).length : 0, undated: F ? F.flags.undated.filter((x) => x.at.includes(" of " + n)).length : 0 };
}
const keepSheets = (st, rel, list) => { if (list && list.length) st.maps[SHEETS_KEY(rel)] = { sheets: list }; else delete st.maps[SHEETS_KEY(rel)]; };
/** heads: the header of every sheet the answer was given for. How the dates are written holds for each of them. */
const keepMap = (st, head, m, dates, heads = [head]) => { if (m) for (const h of m.kind === "none" ? heads : [head]) st.maps[headKey(h)] = cleanMap(m, h); if (dates === "dmy" || dates === "mdy") for (const h of heads) st.maps[DATES_KEY(h)] = { dates }; };
const BIN = path.join(EXPORTS, ".removed");
const added = (rel) => { const n = String(rel || ""); if (n.includes("..") || n.startsWith("/") || n.startsWith(".") || !SHEET.test(n) || viaOf(n) !== "added") throw no(400, "Only a file you added can be changed here."); return n; };
const move = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(from, to); };
/** Keeps a file as it is in exports/. The first one of the person's own ends the example. A file with the same name is put
    aside, not lost. */
export function addFile(name, buf, map, by) {
  const p = peek(name, buf, map); if (p.tabs.length > 1 && !p.picked.length) throw no(400, "Pick the sheets to count.");
  if (!p.kind) throw no(400, p.problem || "Say what this file is, and which columns hold the date and the amount.");
  if (p.dates === "ask") throw no(400, "Say how the dates are written, month first or day first.");
  if (!p.counted && !p.left) throw no(400, "That file has no lines to count.");
  let st = state(current()); if (isExample(st)) st = EMPTY("");
  keepMap(st, p.head, p.known ? null : p.map, map && map.dates, p.heads); keepSheets(st, p.name, p.picked);
  const file = path.join(EXPORTS, p.name); if (fs.existsSync(file)) move(file, path.join(BIN, p.name));
  fs.mkdirSync(EXPORTS, { recursive: true }); fs.writeFileSync(file, buf);
  return { latest: save(st).l, message: `${line(by || "you", 60)} added a file`, file: p.name };
}
/** Lines of a file for reading: newest last in the file, so shown from the end; or the ones with these words. */
export function lines(rel, q, at) {
  if (!exportFiles().includes(baseOf(rel))) throw no(404, "That file is not here any more.");
  const f = readText(rel, textOf(rel), state(current()).maps), w = String(q || "").trim().toLowerCase();
  if (at) { const r = f.rows.find((x) => x.n === +at); if (!r) throw no(404, "That line is not in the file any more."); return { head: f.head, total: f.rows.length, found: 1, lines: [[r.n, r.raw]] }; }
  const hit = w ? f.rows.filter((r) => r.raw.toLowerCase().includes(w)) : f.rows.slice().reverse();
  return { head: f.head, total: f.rows.length, found: w ? hit.length : f.rows.length, lines: hit.slice(0, 80).map((r) => [r.n, r.raw]) };
}
/** Which sheets count, what a column is and how dates are written say only how a file is read, so the owner can say them
    for a file from Drive or another app too. */
const here = (rel) => { const n = baseOf(rel || ""); if (!exportFiles().includes(n)) throw no(404, "That file is not here any more."); return n; };
export const peekKept = (rel, map) => { const n = here(rel); textOf(n); return look(n, (sheet) => textOf(sheet ? n + "#" + sheet : n), map, tabsOf(n)); };

/* ── What the owner does by hand. Each returns { latest, message } or throws { status, message } ── */
export const REASONS = ["Not entered yet", "Refunds already taken off", "Bank was a day late", "Something else"];
const MINE = [["doer", 80, "who does a decision"], ["cost", 80, "what a decision costs"], ["expect", 240, "what a decision should bring"]];
const CHANGE = {
  build: (_cur, _b, who) => `${who} read the exports again`,
  goal(cur, b, who) {
    const m = METRIC[b.metric]; if (!m) throw no(400, "Pick a number for the goal.");
    const i = cur.goals.findIndex((g) => g.metric === b.metric);
    if (b.remove) { if (i < 0) throw no(404, "That goal is not here any more."); cur.goals.splice(i, 1); return `${who} removed a goal`; }
    const t = Number(b.target);
    if (b.target == null || b.target === "" || !Number.isFinite(t) || t < 0 || (t === 0 && !ZERO.includes(m.id))) throw no(400, "A goal is a number above zero.");
    if (t > 1e9) throw no(400, "That goal is too big to be right.");
    if (t > 0 && round2(t) === 0) throw no(400, "A goal is a number above zero.");
    const g = { id: "goal-" + m.id, metric: m.id, target: m.unit === "count" ? Math.max(1, Math.round(t)) : round2(t), by: who, on: today(), hand: true };
    if (i >= 0) cur.goals[i] = g; else cur.goals.push(g);
    return `${who} set a goal`;
  },
  name(cur, b, who) {
    const n = line(b.name, 80).replace(/\s*\[DEMO\]\s*/gi, " ").trim(); if (!n) throw no(400, "Write the name first.");
    if (n === cur.company) return null; cur.company = n; return `${who} named the shop`;
  },
  check(cur, b, who) {
    if (!isDay(b.day)) throw no(400, "Pick the day.");
    if (!b.reason) { if (!cur.checks[b.day]) return null; delete cur.checks[b.day]; return `${who} opened a difference in the books again`; }
    if (!REASONS.includes(b.reason)) throw no(400, "Pick one of the reasons.");
    const words = line(b.words, 200); if (b.reason === "Something else" && !words) throw no(400, "Write what it was, so you know it later.");
    cur.checks[b.day] = { by: who, on: new Date().toISOString(), note: b.reason === "Something else" ? words : b.reason, gap: gapOn(read(!isExample(cur), cur.maps).F, b.day) };
    return `${who} explained a difference between the payments and the books`;
  },
  decide(cur, b, who) {
    if (b.add != null) {
      const q = line(b.add, 200); if (!q) throw no(400, "Write the decision first."); if (q.length > 120) throw no(400, "Keep it to 120 characters.");
      if (cur.decisions.length > 400) throw no(400, "That is a lot of decisions. Remove some first.");
      const id = ID.test(b.id || "") && !cur.decisions.some((x) => x.id === b.id) ? b.id : "own-" + randomUUID().slice(0, 8);
      const more = isDay(b.due) ? { due: b.due } : {}; for (const [k, max] of MINE) if (line(b[k], max)) more[k] = line(b[k], max);
      cur.decisions.push(Object.assign({ id, q, own: true, st: "list", by: who, at: new Date().toISOString() }, more, b.st === "done" ? Object.assign({ st: "done", doneOn: isDay(b.doneOn) && b.doneOn <= today() ? b.doneOn : today() }, line(b.did, 400) ? { did: line(b.did, 400) } : {}) : {})); return `${who} added a decision`;
    }
    const i = cur.decisions.findIndex((x) => x.id === b.id), d = cur.decisions[i]; if (!d) throw no(404, "That decision is not here any more. Reload and try again.");
    if (b.remove) { if (!d.own) throw no(409, "Answer it with Not now instead."); cur.decisions.splice(i, 1); return `${who} removed a decision`; }
    if (b.draft != null) { const t = String(b.draft).trim(); if (t.length > 4000) throw no(400, "Keep the draft to 4,000 characters."); if (t === d.draft) return null; d.draft = t; d.draftBy = who; return `${who} edited a draft`; }
    if (b.due != null && b.st == null) { if (b.due && !isDay(b.due)) throw no(400, "Pick a day."); if (b.due) d.due = b.due; else delete d.due; return `${who} set a day for a decision`; }
    if (b.did != null) { if (d.st !== "done") throw no(409, "Mark it as done first."); const t = line(b.did, 400); if (t) d.did = t; else delete d.did; return `${who} wrote what was done`; }
    for (const [k, max, say] of MINE) if (b[k] != null) { const t = line(b[k], max); if (t === (d[k] || "")) return null; if (t) d[k] = t; else delete d[k]; return `${who} wrote ${say}`; }
    if (!DSTATES.includes(b.st)) throw no(400, "A decision is open, on the list, done or not now.");
    if (d.own && (b.st === "open" || b.st === "no")) throw no(409, "Your own decision is on the list or done.");
    if (d.st === b.st) return null;
    d.st = b.st; d.answeredBy = who; if (b.st !== "list") delete d.due; if (b.st === "list" && isDay(b.due)) d.due = b.due; if (b.st === "done") d.doneOn = today(); else delete d.doneOn;
    return `${who} ${{ open: "opened a decision again", list: "put a decision on the list", done: "marked a decision done", no: "said not now to a decision" }[b.st]}`;
  },
  digest(cur, b, who) {
    if (!isDay(b.week) || weekday(b.week) !== 0) throw no(400, "The email is about a week that starts on a Monday.");
    const id = "digest-" + b.week; let d = cur.digests.find((x) => x.id === id);
    if (b.action === "reopen") { if (!d || d.status !== "asked") throw no(409, "Only an email waiting in the chat can be taken back."); d.status = "drafted"; delete d.askedOn; delete d.askedBy; return `${who} took the email back`; }
    // Nothing tells the page that the email went out after the OK in the chat, so the owner can say it.
    if (b.action === "sent") { if (!d || d.status !== "asked") throw no(409, "Only an email waiting in the chat can be marked as sent."); d.status = "sent"; d.sentOn = new Date().toISOString(); return `${who} marked the email as sent`; }
    if (d && d.status === "asked" && b.action === "asked" && !b.changes) return null; // the Analyst marked it first
    if (d && d.status !== "drafted") throw no(409, d.status === "sent" ? "It was already emailed." : "It is already in the chat for your OK.");
    if (b.changes) {
      if (!Array.isArray(b.changes) || b.changes.length > 3) throw no(400, "Pick up to three changes.");
      const changes = b.changes.map((c) => { if (!c || !METRIC[c.metric] || (c.split && !METRIC[c.metric].splits.includes(c.split))) throw no(400, "Pick one of the changes in the list."); return { metric: c.metric, split: c.split || null, seg: c.split ? line(c.seg, 120) : null, note: line(c.note, 200) }; });
      const dd = cur.decisions.find((x) => x.id === b.decision), decision = dd ? dd.q : line(b.decision, 240);
      if (!d) cur.digests.push(d = { id, week: b.week, status: "drafted", drafted: new Date().toISOString() });
      Object.assign(d, { changes, decision, hand: true, by: who }); delete d.decisionId;
    }
    if (b.action === "asked") { if (!d || !d.changes.length) throw no(400, "Pick at least one change first."); d.status = "asked"; d.askedOn = new Date().toISOString(); d.askedBy = who; return `${who} asked for the email`; }
    return `${who} edited the Monday email`;
  },
  map(cur, b, who) {
    const n = here(b.file), p = peekKept(n, b.map), dates = b.map && b.map.dates, m = obj(b.map);
    if (p.tabs.length > 1) { if (!p.picked.length) throw no(400, "Pick the sheets to count."); if (!p.kind && !p.out) throw no(400, p.problem || "Say what these sheets are."); keepSheets(cur, n, p.picked); }
    else if (cur.maps[SHEETS_KEY(n)] && p.kind) keepSheets(cur, n, []);
    else { if (p.known && !dates) throw no(409, "That file is read already."); }
    if (p.dates === "ask") throw no(400, "Say how the dates are written, month first or day first.");
    keepMap(cur, p.head, p.known || !m.kind ? null : m, dates, p.heads); return `${who} said what a file is`;
  },
  remove(cur, b, who) {
    const [n, sheet] = partsOf(b.file), k = arr(obj(cur.maps[SHEETS_KEY(n)]).sheets); added(n); if (!exportFiles().includes(n)) throw no(404, "That file is not here any more.");
    if (sheet && k.length > 1) { keepSheets(cur, n, k.filter((x) => x !== sheet)); return `${who} left out a sheet`; }
    move(path.join(EXPORTS, n), path.join(BIN, n)); return `${who} removed a file`;
  },
  restore(cur, b, who) {
    const [n, sheet] = partsOf(b.file), from = path.join(BIN, n), k = arr(obj(cur.maps[SHEETS_KEY(n)]).sheets); added(n);
    if (sheet && exportFiles().includes(n)) { if (!k.includes(sheet)) keepSheets(cur, n, k.concat(sheet)); return `${who} put a sheet back`; }
    if (!fs.existsSync(from) || fs.existsSync(path.join(EXPORTS, n))) throw no(409, "That file cannot be put back. Add it again."); move(from, path.join(EXPORTS, n)); return `${who} put a file back`;
  },
  // What the shop can take on: the plan on Goals is held against these. Neither is a goal.
  limits(cur, b, who) {
    const o = Object.assign({}, cur.limits);
    for (const k of ["orders", "ads"]) if (b[k] !== undefined) { if (b[k] === null || b[k] === "") { delete o[k]; continue; } const v = Number(b[k]); if (!Number.isFinite(v) || v < 0 || v > 1e9) throw no(400, "A limit is a number, zero or more."); o[k] = round2(v); }
    cur.limits = o; return `${who} set a limit for the month's plan`;
  },
};
export const ROUTES = Object.keys(CHANGE);
/** One change, saved. Call it inside locked(). */
export function apply(route, b, by) {
  const cur = state(current()); if (isExample(cur)) throw no(409, "These are the example's numbers. Add your own file first.");
  const message = CHANGE[route](cur, b, line(by || "you", 60));
  return message ? { latest: save(cur).l, message } : { latest: pageFile(build(cur, true)), note: "unchanged" };
}

/* ── The Numbers Analyst's commands. Every one prints JSON ── */
const readArg = (v) => (v && v.startsWith("@") ? fs.readFileSync(path.resolve(v.slice(1)), "utf8") : v);
const out = (o) => console.log(JSON.stringify(o, null, 1));
const fail = (msg, more) => { out(Object.assign({ ok: false, error: msg }, more || {})); process.exitCode = 1; };
const json = (v, shape) => { try { const j = JSON.parse(readArg(v || "")); if (!j || typeof j !== "object" || Array.isArray(j)) throw 0; return j; } catch { return fail("Give it as JSON: " + shape), null; } };
const USAGE = "Commands: build, show, own [\"Company name\"], numbers, week <monday>, why <metric> <week|month> <split> <segment>, row <file> <line>, check @notes.json, save @notes.json, digest [<monday>], asked <digest id>, emailed <digest id>";

/** The short form an agent reads: each number this period and last, and what moved it. */
function brief(l) {
  const o = {};
  for (const m of METRICS) {
    const x = l.metrics[m.id]; if (!x) continue;
    const said = (P, id) => Object.assign({ days: P.window, against: P.before, cur: P.cur, prev: P.prev, pct: P.pct }, id === "return" && (l.pack || {}).untagged && P.cur == null ? { says: "no sale in the files says which ad its buyer came from, so there is no number. Say so, never call it zero" } : P.cur == null ? { says: "no file covers these days. Say so, never call it zero" } : P.until ? { says: `the ${P.short.map((k) => SOURCE[k]).join(" and ")} file stops on ${P.until}, so this covers only the days up to then` } : P.short.length ? { says: `not complete: the ${P.short.map((k) => SOURCE[k]).join(" and ")} file stops early` } : P.prev == null ? { says: "the files do not go back far enough to compare" } : {});
    o[m.id] = { name: m.name, means: m.def, week: said(x.periods.week, m.id), month: said(x.periods.month, m.id), moved: Object.fromEntries(Object.entries(x.periods.week.split).map(([sp, s]) => [sp, s.slice(0, 2).map((z) => `${z.id}: ${z.cur} against ${z.prev == null ? "no earlier week" : z.prev}`)])) };
  }
  return o;
}
/** Where the Monday email goes: the address in notes.md. A made-up one is not an address. */
export function mailTo() {
  let t = ""; try { t = fs.readFileSync(path.join(cabinetDir, "notes.md"), "utf8"); } catch { t = ""; }
  const at = (l) => l.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || [], L = t.split(/\r?\n/), all = at(L.filter((l) => /digest|e-?mail|goes to|send/i.test(l)).join(" ")).concat(at(t)), real = all.find((a) => !/@(?:[\w-]+\.)*(?:example\.\w+|[\w-]+\.(?:test|invalid|example))$/i.test(a));
  return real ? { to: real } : { to: null, toProblem: all.length ? `notes.md has only a made-up address (${all[0]}). Ask the owner for their own before proposing the email` : "notes.md has no address. Ask the owner for theirs before proposing the email" };
}
//   own ["Company name"]            the first real run: drops every example item (goals, notes, digests, checks and
//                                   the [DEMO] files' numbers), keeps the person's own exports
//   build                           read every export again and write the numbers
//   show                            what the page shows now, short: as of, each number, what moved it, goals, notes, digests
//   numbers                         the same numbers as JSON for one period: week and month
//   week <monday>                   every number for that Monday to Sunday against the week before, and what moved it
//   why <metric> <period> <split> <seg>   the export lines behind one segment's move (file, line, text)
//   row <file> <line>               the exact text of a line, to cite it in a note
//   check @x.json / save @x.json    notes { notes: [{ id, metric, period, split, seg, text, rows: [{ file, n }] }] },
//                                   decisions { decisions: [{ id, q, text, metric, split, seg, rows, draft? }] } or { id, drop: true },
//                                   a goal suggestion { goals: [{ metric, target }] }, the digest { digest: { week, changes, decision } }
//   digest [<monday>]               the digest's email text, numbers filled in by the helper
//   asked <id>                      the owner asked for the email in the chat: it waits for their OK
//   emailed <id>                    after the owner OK'd the email card and it went out
export function cli(argv) { try { run(argv); } catch (e) { if (e instanceof Damaged || e instanceof Busy) fail(e.message); else throw e; } }
function run(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === "build") { const b = locked(() => save(current())); return out({ ok: true, saved: true, asOf: b.l.asOf, sources: b.l.sources.map((s) => s.kind ? `${s.name}: ${s.kind}, ${s.counted} of ${s.rows} rows counted, ${s.from || ""} to ${s.to || ""}${leftWords(s.left) ? ". Left out: " + leftWords(s.left) : ""}` : `${s.name}: not read`), problems: b.problems }); }
  const b = build(current()), l = b.l;
  if (cmd === "show") {
    return out({ ok: true, today: today(), example: isExample(l), asOf: l.asOf, company: l.company, currency: l.currency, week: l.hero && l.hero.window, hero: l.hero && { revenue: [l.hero.cur, l.hero.prev, l.hero.pct], driver: l.hero.driver }, numbers: brief(l),
      books: l.recon && { says: "Online receipts against the books only. Store sales, card fees and bank payouts are not checked", window: l.recon.window, off: l.recon.apart, days: l.recon.days.filter((x) => l.recon.off.includes(x.day)).map((x) => ({ day: x.day, payments: x.stripe, books: x.books, why: x.why, explained: stands(l.checks[x.day], x.diff) ? l.checks[x.day].note : null })) }, goals: l.goalsView, notes: l.notesView.map((n) => ({ id: n.id, metric: n.metric, seg: n.seg, state: n.state, asOf: n.asOf, text: n.text })),
      decisions: l.decisions.map((d) => ({ id: d.id, q: d.q, st: d.st, by: d.by, doneOn: d.doneOn })), digests: l.digestsView.map((d) => ({ id: d.id, week: d.week, status: d.status, edited: !!d.hand })), problems: b.problems,
      note: (isExample(l) ? "These numbers are the made-up example. Run own first: it drops every example item, then build from the person's own exports only. " : "") + "Goals set by hand, days of the books marked explained, answered decisions, an email the owner edited and one waiting in the chat are the owner's. The helper keeps them." });
  }
  // The first real run: every example item goes, so the page never mixes the example with the person's own.
  if (cmd === "own") {
    const name = line(rest.join(" ").replace(/\[DEMO\]/g, ""), 80);
    if (!isExample(current())) {
      // Nothing to drop. A business name given here is kept when there is none yet (a cabinet that never had the example).
      const saved = locked(() => { const cur = state(current()); if (!name || cur.company) return false; cur.company = name; save(cur); return true; });
      if (saved) { return out({ ok: true, saved: true, note: "The numbers are already the person's own. Nothing was dropped. The business name is saved." }); }
      return out({ ok: true, saved: false, note: "The numbers are already the person's own. Nothing was dropped." });
    }
    const b2 = locked(() => save(EMPTY(name)));
    return out({ ok: true, saved: true, asOf: b2.l.asOf, note: "Every example item is gone, and the example's files are no longer read. Save only the person's own exports in exports/, then run build." });
  }
  if (cmd === "numbers") return out({ ok: true, asOf: l.asOf, numbers: brief(l) });
  // One Monday-to-Sunday week against the week before: the same days the digest is about, whatever the newest day is.
  if (cmd === "week") {
    const mon = rest[0]; if (!isDay(mon) || weekday(mon) !== 0) return fail("Give the Monday the week starts, written YYYY-MM-DD.");
    const w = [mon, addDays(mon, 6)], before = back(w, 7), F = b.facts, one = (m, sp, seg) => { const x = pair(F, m, w, before, sp, seg); return Object.assign({ cur: x.cur, prev: x.prev }, x.until || x.short.length || x.begins ? Object.assign({ complete: false, upto: x.until }, x.begins ? { begins: x.begins } : {}) : {}); };
    const moved = (m, sp) => segments(F, m, sp).map(([id]) => Object.assign({ id }, one(m, sp, id))).filter((x) => x.cur !== x.prev).sort((x, y) => Math.abs(y.cur - y.prev) - Math.abs(x.cur - x.prev)).slice(0, 3);
    return out({ ok: true, week: w, before, complete: !!l.asOf && l.asOf >= w[1] && !pair(F, "revenue", w, before).begins, asOf: l.asOf, numbers: Object.fromEntries(METRICS.map((m) => [m.id, Object.assign(one(m.id, null, null), { moved: Object.fromEntries(m.splits.map((sp) => [sp, moved(m.id, sp)])) })])) });
  }
  if (cmd === "why") {
    const said = (ids) => ids.map((id) => ({ file: l.rows[id].f, n: l.rows[id].n, raw: l.rows[id].raw }));
    const [m, p, sp, seg] = rest, x = l.metrics[m];
    if (!x) return fail("No number " + m + ". One of " + METRICS.map((z) => z.id).join(", "));
    const P = x.periods[p || "week"]; if (!P) return fail("The period is week or month.");
    const s = (P.split[sp] || []).find((z) => z.id === seg); if (!s) return fail(`No segment "${seg}" in ${sp}. Segments: ${(P.split[sp] || []).map((z) => z.id).join(", ") || "none"}`);
    return out({ ok: true, metric: m, period: p, split: sp, seg, cur: s.cur, prev: s.prev, rows: said(s.rows), rowsBefore: said(s.rowsBefore), count: s.count, countBefore: s.countBefore });
  }
  if (cmd === "row") { const raw = lineOf(rest[0], +rest[1]); return raw == null ? fail(`"${rest[0]}" has no line ${rest[1]}. Run build to see the files`) : out({ ok: true, file: rest[0], n: +rest[1], raw }); }
  if (cmd === "check" || cmd === "save") {
    const inc = json(rest[0], cmd + " @x.json, shaped { notes, decisions, goals, digest }"); if (!inc) return;
    const m = locked(() => { const x = merge(current(), inc); if (!x.refused.length && cmd === "save") save(x.given); return x; });
    if (m.refused.length) return fail("Nothing was saved.", { problems: m.refused });
    return out({ ok: true, saved: cmd === "save", kept: m.kept });
  }
  if (cmd === "digest") {
    const d = rest[0] ? l.digestsView.find((x) => x.week === rest[0] || x.id === rest[0]) : l.digestsView[0];
    return d ? out(Object.assign({ ok: true, id: d.id, status: d.status, text: d.body }, mailTo())) : fail("No digest yet. Draft one with save @digest.json.");
  }
  if (cmd === "asked" || cmd === "emailed") {
    return locked(() => {
      const cur = state(current()), d = cur.digests.find((x) => x.id === rest[0]);
      if (!d) return fail("No digest has the id " + rest[0] + ". Run show to see the ids.");
      if (cmd === "asked") {
        if (d.status === "sent") return fail("That digest was already emailed.");
        if (d.status === "drafted") { Object.assign(d, { status: "asked", askedOn: new Date().toISOString() }); save(cur); }
        return out({ ok: true, saved: true, digest: d.id });
      }
      if (d.status !== "asked") return fail("Only a digest the owner asked for by email, and OK'd in the chat, is marked emailed.");
      Object.assign(d, { status: "sent", sentOn: new Date().toISOString() });
      save(cur);
      return out({ ok: true, saved: true, digest: d.id });
    });
  }
  fail(USAGE);
}
