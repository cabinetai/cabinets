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
const FIGURE = /\$\s?\d|\d\s?%|\bper ?cent\b|\b\d[\d,]*\.\d\d\b/i;
const MONEY = /\b(?:refunds? (?:you|them)|we(?:'ll| will) (?:pay|refund)|guarantee\w*|money.back)\b/i;
const JUDGE = /^(score|scores|rank|ranking|rating|ratings|grade|performance)$/i;

export const isDay = (d) => { if (!DAY.test(d || "")) return false; const t = new Date(d + "T12:00:00Z"); return !Number.isNaN(+t) && t.toISOString().slice(0, 10) === d; };
export const today = () => { const n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const weekday = (d) => (new Date(d + "T12:00:00Z").getUTCDay() + 6) % 7;
export const monday = (d) => addDays(d, -weekday(d));
const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const round2 = (n) => Math.round(n * 100) / 100;
// Letters of any alphabet are kept, so two products named in Hebrew or with accents stay two segments.
const slug = (s) => String(s || "").toLowerCase().replace(/\[demo\]/g, "").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "other";
const no = (status, message) => Object.assign(new Error(message), { status });

/* ── The numbers: what each one means, where it comes from, which way is good, and how it splits ── */
export const METRICS = [
  { id: "revenue", name: "Revenue", unit: "money", good: "up", splits: ["channel", "product", "store"],
    def: "Every paid online order plus every store sale, before refunds.", from: "From your payments and till exports" },
  { id: "orders", name: "Orders", unit: "count", good: "up", splits: ["channel", "product", "store"],
    def: "Paid online orders plus store sales, one per receipt. Failed payments are left out.", from: "From your payments and till exports" },
  { id: "average", name: "Average order", unit: "money", good: "up", splits: ["channel", "store"],
    def: "Revenue divided by orders.", from: "From your payments and till exports" },
  { id: "new", name: "New customers", unit: "count", good: "up", splits: ["channel"],
    def: "Email addresses paying online for the first time in your payments export.", from: "From your payments export" },
  { id: "spend", name: "Ad spend", unit: "money", good: "down", splits: ["channel", "campaign"],
    def: "What your ad accounts charged for the days in the period.", from: "From your ads exports" },
  { id: "return", name: "Sales per ad dollar", unit: "ratio", good: "up", splits: ["channel"],
    def: "Online revenue from orders that came from an ad, divided by ad spend.", from: "From your payments and ads exports" },
  { id: "refunds", name: "Refunds", unit: "money", good: "down", splits: ["product"],
    def: "Money paid back on online orders, on the day it was paid back.", from: "From your payments export" },
];
export const METRIC = Object.fromEntries(METRICS.map((m) => [m.id, m]));
export const SPLITS = { channel: "Channel", product: "Product", store: "Store", campaign: "Campaign" };
const CHANNEL = { store: "In store", google: "Google ads", meta: "Meta ads", email: "Email", direct: "Direct and other" };
const SAID = { store: "your stores", email: "email", direct: "direct orders" };
const SOURCE = { stripe: "Stripe", store: "store sales", quickbooks: "QuickBooks", google: "Google Ads", meta: "Meta Ads" };
export const PERIODS = { week: 7, month: 28 };

/* ── Reading the exports. A file is known by its header row, so any name works and a dropped file is read as it is ── */
function cells(l, sep = ",") {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"' && !cur.trim()) q = true; else if (c === sep) { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur); return out.map((x) => x.trim());
}
/** The lines of a file. A quoted cell with a line break in it (an address, a note) stays one line, under the number it
    starts on, and the lines it runs over are empty, so every other line keeps its number. A quote nothing closes in the
    next lines is only a quote. */
function linesOf(text) {
  const L = text.split(/\r?\n/), open = (l) => { let q = false, start = true; for (let i = 0; i < l.length; i++) { const c = l[i]; if (q) { if (c === '"') { if (l[i + 1] === '"') i++; else q = false; } } else if (c === '"' && start) { q = true; start = false; } else if (/[,;\t]/.test(c)) start = true; else if (c !== " ") start = false; } return q; };
  for (let i = 0; i < L.length; i++) {
    if (!L[i].includes('"') || !open(L[i])) continue;
    let t = L[i], j = i; while (j < i + 30 && j + 1 < L.length && open(t)) t += " " + L[++j];
    if (open(t)) continue;
    L[i] = t; L.fill("", i + 1, j + 1); i = j;
  }
  return L;
}
// An amount as an export writes it: 1,250.00, $1,250.00, US$ 12.50, -$42.00, ($42.00), 42.00 USD.
// A comma before one or two last digits is a decimal comma (12,50); before three it parts thousands (1,250).
const money = (v) => { let t = String(v || "").trim(); if (/^[^,]*\d,\d{1,2}\D*$/.test(t)) t = t.replace(/\./g, "").replace(",", "."); const neg = /^\(.*\)$/.test(t) || /^[^\d.]*-/.test(t); const n = parseFloat(t.replace(/[^\d.]/g, "")); return Number.isFinite(n) ? (neg ? -n : n) : 0; };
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
const dayFirstIn = (f) => f.rows.some((r) => { const m = String(r.c[DATE_COL[f.kind]] || "").match(SLASHED); return !!m && +m[1] > 12 && +m[2] <= 12; });
// A payment counts once the money was taken: paid, and also refunded later (the refund is counted on its own day).
const TAKEN = /^(paid|succeeded|refunded|partially refunded|partial refund|disputed)$/, NOT_TAKEN = /^(failed|canceled|cancelled|uncaptured|pending|processing|incomplete|blocked|expired|requires_\w+)$/;
const KINDS = [
  ["stripe", (h) => h.includes("id") && h.includes("Created date (UTC)") && h.includes("Amount")],
  ["store", (h) => h.includes("Location") && h.includes("Net Sales") && h.includes("Transaction ID")],
  ["quickbooks", (h) => h.includes("Transaction Type") && h.includes("Amount") && h.includes("Date")],
  ["google", (h) => h.includes("Day") && h.includes("Campaign") && h.includes("Cost")],
  ["meta", (h) => h.includes("Reporting starts") && h.includes("Amount spent (USD)")],
];
const SHEET = /\.(csv|xlsx)$/i;
/** Every file under exports/: the CSV files and Excel workbooks it can read, and (other) what else is lying there. */
function exportsList() {
  const read = [], other = [];
  const walk = (dir, rel) => { let es = []; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; } for (const e of es) { if (e.name.startsWith(".") || e.name.startsWith("~$")) continue; const r = rel ? rel + "/" + e.name : e.name; if (e.isDirectory()) walk(path.join(dir, e.name), r); else if (SHEET.test(e.name)) read.push(r); else if (!/\.(txt|md)$/i.test(e.name)) other.push(r); } };
  walk(EXPORTS, "");
  return { read: read.sort(), other: other.sort() };
}
export const exportFiles = () => exportsList().read;

/* ── An Excel workbook (.xlsx), read as it is: the bookkeeping tool's "Export to Excel" needs no saving as CSV first.
   The first sheet becomes lines of CSV, one per sheet row, so "line 12" is row 12 in Excel. Dates come out as
   2026-11-05, numbers plainly (1250.5), text as written. ── */
const xml = (t) => String(t).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&");
function unzip(buf) {
  let e = buf.length - 22; while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error("not a workbook");
  const files = {}; let at = buf.readUInt32LE(e + 16);
  for (let i = buf.readUInt16LE(e + 10); i > 0 && buf.readUInt32LE(at) === 0x02014b50; i--) {
    const method = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20), nameLen = buf.readUInt16LE(at + 28), extra = buf.readUInt16LE(at + 30), note = buf.readUInt16LE(at + 32), local = buf.readUInt32LE(at + 42);
    const name = buf.toString("utf8", at + 46, at + 46 + nameLen), from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    files[name] = () => { const raw = buf.subarray(from, from + size); return (method === 8 ? zlib.inflateRawSync(raw) : raw).toString("utf8"); };
    at += 46 + nameLen + extra + note;
  }
  return files;
}
const csvCell = (v) => { const t = String(v).replace(/\r?\n/g, " "); return /[",]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
export function workbookText(buf) {
  const z = unzip(buf), get = (n) => (z[n] ? z[n]() : "");
  const strings = (get("xl/sharedStrings.xml").match(/<si\b[\s\S]*?<\/si>/g) || []).map((si) => xml((si.match(/<t\b[^>]*>[\s\S]*?<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, "")).join("")));
  // Which cell styles are dates: Excel's own date formats, or a custom one made of d, m, y, h or s.
  const styles = get("xl/styles.xml"), custom = {};
  for (const m of styles.matchAll(/<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g)) custom[m[1]] = xml(m[2]);
  const xfs = ((styles.match(/<cellXfs\b[\s\S]*?<\/cellXfs>/) || [""])[0].match(/<xf\b[^>]*>/g) || []).map((x) => (x.match(/numFmtId="(\d+)"/) || [])[1] || "0");
  const isDate = (s) => { const id = +xfs[+s || 0]; if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47)) return true; const c = custom[id]; return !!c && /[dmyhs]/i.test(c.replace(/"[^"]*"|\[[^\]]*\]|\\./g, "")); };
  const name = Object.keys(z).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0])[0];
  if (!name) throw new Error("no sheet");
  const lines = [];
  for (const row of get(name).matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const n = +((row[1].match(/\br="(\d+)"/) || [])[1] || lines.length + 1), out = [];
    for (const c of row[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const a = c[1], ref = (a.match(/\br="([A-Z]+)\d+"/) || [])[1], t = (a.match(/\bt="(\w+)"/) || [])[1], st = (a.match(/\bs="(\d+)"/) || [])[1];
      const col = ref ? [...ref].reduce((x, ch) => x * 26 + ch.charCodeAt(0) - 64, 0) - 1 : out.length;
      const v = c[2] == null ? null : (c[2].match(/<v\b[^>]*>([\s\S]*?)<\/v>/) || [])[1];
      let text = "";
      if (t === "inlineStr") text = xml(((c[2] || "").match(/<t\b[^>]*>[\s\S]*?<\/t>/g) || []).map((x) => x.replace(/<[^>]+>/g, "")).join(""));
      else if (v == null) text = "";
      else if (t === "s") text = strings[+v] || "";
      else if (t === "str" || t === "e") text = xml(v);
      else if (t === "b") text = v === "1" ? "TRUE" : "FALSE";
      else if (isDate(st) && Number.isFinite(+v)) { const d = new Date(Date.UTC(1899, 11, 30) + Math.round(+v * 86400000)); text = d.toISOString().slice(0, 10) + (+v % 1 ? " " + d.toISOString().slice(11, 19) : ""); }
      else text = Number.isFinite(+v) ? String(+(+v).toFixed(10)) : xml(v);
      while (out.length < col) out.push("");
      out[col] = text.trim();
    }
    while (lines.length < n - 1) lines.push("");
    lines[n - 1] = out.map(csvCell).join(",");
  }
  return lines.join("\n");
}
/** A file's text as lines of CSV. A workbook is read once per change (its name, size and time). */
const sheets = new Map();
function textOf(rel) {
  const p = path.join(EXPORTS, rel);
  if (!/\.xlsx$/i.test(rel)) return fs.readFileSync(p, "utf8").replace(/^\uFEFF/, "");
  const st = fs.statSync(p), key = [st.size, st.mtimeMs].join(":"), had = sheets.get(rel);
  if (had && had.key === key) return had.text;
  let text = ""; try { text = workbookText(fs.readFileSync(p)); } catch { text = ""; }
  sheets.set(rel, { key, text }); return text;
}
/* A file in a layout the helper does not know: the owner says on the page what it is and which column is which. The
   answer is kept by the file's header, so next month's export in the same layout is read without asking again. */
const COLUMN = {
  stripe: { date: "Created date (UTC)", amount: "Amount", name: "product_type (metadata)", id: "id", status: "Status", channel: "utm_source (metadata)", email: "Customer Email" },
  store: { date: "Date", amount: "Net Sales", name: "Category", id: "Transaction ID", place: "Location" },
  google: { date: "Day", amount: "Cost", name: "Campaign" }, meta: { date: "Reporting starts", amount: "Amount spent (USD)", name: "Campaign name" },
  quickbooks: { date: "Date", amount: "Amount" },
};
export const headKey = (head) => head.map((h) => h.toLowerCase()).join("|").slice(0, 600);
/** The owner's column choices, checked against the file's own header; throws what to fix. */
export function cleanMap(m, head) {
  if (!m || !COLUMN[m.kind]) throw no(400, "Say what this file is.");
  const o = { kind: m.kind };
  for (const k of Object.keys(COLUMN[m.kind])) if (m[k]) { if (!head.includes(m[k])) throw no(400, `This file has no column called "${line(m[k], 40)}".`); o[k] = m[k]; }
  if (!o.date || !o.amount) throw no(400, "Pick the columns with the date and the amount.");
  return o;
}
function mapped(c, m) {
  const o = m.kind === "stripe" ? { Status: "Paid" } : m.kind === "quickbooks" ? { "Transaction Type": "Sales Receipt", Name: "Online" } : {};
  for (const [k, col] of Object.entries(COLUMN[m.kind])) if (m[k]) o[col] = c[m[k]];
  return o;
}
/** One file's lines: its kind, its header and each data line with its line number and exact text. */
export function readText(file, text, maps = {}) {
  const lines = linesOf(text), top = lines.find((l) => l.trim()) || "", many = (ch) => top.split(ch).length;
  const sep = [";", "\t"].find((ch) => many(ch) > many(",")) || ","; let kind = null, at = -1, head = null, map = null;
  for (let i = 0; i < Math.min(lines.length, 10) && !kind; i++) { const h = cells(lines[i], sep); const k = KINDS.find(([, t]) => t(h)); if (k) { kind = k[0]; at = i; head = h; } }
  if (!kind) {
    at = lines.findIndex((l) => cells(l, sep).filter(Boolean).length > 1); if (at < 0) return { file, kind: null, head: [], rows: [] };
    head = cells(lines[at], sep); map = maps[headKey(head)] || null; if (map) kind = map.kind;
  }
  const rows = [];
  for (let i = at + 1; i < lines.length; i++) {
    if (!lines[i].trim()) continue;
    const c = cells(lines[i], sep); if (c.every((x) => !x)) continue;
    const o = Object.fromEntries(head.map((h, j) => [h, c[j] == null ? "" : c[j]]));
    rows.push({ n: i + 1, raw: lines[i], c: map ? mapped(o, map) : o });
  }
  return { file, kind, head, rows, map: !!map };
}
/** Every export file, read: its kind, its header and each data line with its line number and exact text. */
export const readExports = (list = exportFiles(), maps = {}) => list.map((rel) => readText(rel, textOf(rel), maps));
/** The exact text of line n of an export, or null. */
export function lineOf(file, n) {
  const rel = String(file || "").replace(/^\/+/, "");
  if (!rel || rel.includes("..")) return null;
  try { const l = linesOf(textOf(rel))[n - 1]; return l == null || !l.trim() ? null : l; } catch { return null; }
}
/** Why lines of a file are not in the numbers, in words. */
export function leftWords(left) {
  const W = { date: ["with a date it cannot read", "with a date it cannot read"], status: ["with a status it does not know", "with a status it does not know"], twice: ["counted once already", "counted once already"], unpaid: ["failed payment", "failed payments"],
    minus: ["return or zero sale", "returns or zero sales"], total: ["total line", "total lines"], other: ["line that is not an online sales receipt", "lines that are not online sales receipts"] };
  return Object.keys(W).filter((k) => left && left[k]).map((k) => `${left[k].toLocaleString("en-US")} ${W[k][left[k] === 1 ? 0 : 1]}`).join(", ");
}
/** Where an export came from, by where it sits under exports/: connected/ holds what the Numbers Analyst exported
    through a connected service, drive/ the copies of the Drive folder, anything else a file the owner added. The page
    and the digest name a service only for connected/; everything else is named as the file it is. */
export const viaOf = (rel) => /^connected\//i.test(rel) ? "connected" : /^drive\//i.test(rel) ? "drive" : "added";
const SERVICE = { google: "Google Ads" };
const label = (file) => String(file).replace(SHEET, "").replace(/\s*\[DEMO\]\s*/g, " ").replace(/\s+/g, " ").trim();

/* ── From rows to facts: one fact per sale, ad day, refund and first purchase, each pointing at its line ── */
function facts(files) {
  const sales = [], ads = [], refunds = [], books = [], seen = new Set(), paidBy = new Map(), rows = {};
  const keep = (f, r, show, part = "") => { const id = f.kind[0] + part + ":" + f.file + ":" + r.n; rows[id] = Object.assign({ f: f.file, src: f.kind, n: r.n, raw: r.raw }, show); return id; };
  // A payment sent back, on its own day. A later export of the same payment can say more came back than the first did.
  const sentBack = (sale, f, r, dmy) => {
    const day = dayOf(r.c["Refunded date (UTC)"], dmy), amount = money(r.c["Amount Refunded"]);
    if (!day || !(amount > (sale.back || 0))) return;
    const row = keep(f, r, { day, t: "Refund on order " + sale.no, d: [sale.productName, "ordered " + sale.day], v: amount }, "r");
    const was = refunds.findIndex((x) => x.sale === sale.row); if (was >= 0) refunds.splice(was, 1);
    sale.back = amount; sale.backOn = day;
    refunds.push({ day, channel: sale.channel, store: "online", no: sale.no, bought: sale.day, product: sale.product, productName: sale.productName, amount, row, sale: sale.row });
  };
  // Two ad reports, or two exports of the books, that cover the same day: the one that runs longer counts for that day,
  // because a report saved before the day was over holds only part of it.
  const holds = {}, dayKey = (f, r, d) => f.kind + ":" + d + ":" + (f.kind === "google" ? r.c.Campaign : f.kind === "meta" ? r.c["Campaign name"] : "");
  files.forEach((f, i) => {
    if (!["google", "meta", "quickbooks"].includes(f.kind)) return;
    const dmy = dayFirstIn(f), ds = f.rows.map((r) => [r, dayOf(r.c[DATE_COL[f.kind]], dmy)]).filter((x) => x[1]), end = ds.reduce((a, x) => (a > x[1] ? a : x[1]), "");
    for (const [r, d] of ds) { const k = dayKey(f, r, d); if (!holds[k] || end >= holds[k].end) holds[k] = { i, end }; }
  });
  for (const f of files) {
    // Every line is either counted or left out for a reason the page and the Analyst can say. Nothing goes missing quietly.
    f.counted = 0; f.left = {}; f.first = {}; f.days = [];
    if (!f.kind) continue;
    const dmy = dayFirstIn(f), i = files.indexOf(f);
    const skip = (why, r, what) => { f.left[why] = (f.left[why] || 0) + 1; if (!f.first[why]) f.first[why] = { n: r.n, what: line(what, 40) }; };
    const twice = (k) => { if (seen.has(k)) return true; seen.add(k); return false; };
    for (const r of f.rows) {
      const c = r.c, written = c[DATE_COL[f.kind]], day = dayOf(written, dmy);
      if (day) f.days.push(day);
      if (f.kind === "stripe") {
        if (!day) { skip("date", r, written); continue; }
        if (c.id && paidBy.has(c.id)) { sentBack(paidBy.get(c.id), f, r, dmy); skip("twice", r); continue; }
        const status = String(c.Status).trim().toLowerCase(), paid = TAKEN.test(status) || (status === "" && /true/i.test(c.Captured));
        if (!paid) { skip(status === "" || NOT_TAKEN.test(status) ? "unpaid" : "status", r, c.Status); continue; }
        const channel = ["google", "meta", "email"].includes(String(c["utm_source (metadata)"]).toLowerCase()) ? String(c["utm_source (metadata)"]).toLowerCase() : "direct";
        const product = line(c["product_type (metadata)"], 120) || "Other";
        const order = (String(c.Description || "").match(/#\s*([A-Za-z0-9][\w-]{0,39})|\b([A-Z]{2,6}-\d+)\b/) || []).slice(1).find(Boolean) || c.id;
        const id = keep(f, r, { day, t: "Order " + order, d: [CHANNEL[channel], product], v: money(c.Amount) });
        const sale = { day, min: minuteOf(written), no: order || "Line " + r.n, channel, product: slug(product), productName: product, store: "online", storeName: "Online", revenue: money(c.Amount), row: id, email: String(c["Customer Email"] || "").toLowerCase() };
        sales.push(sale); if (c.id) paidBy.set(c.id, sale);
        f.counted++;
        sentBack(sale, f, r, dmy);
      } else if (f.kind === "store") {
        if (!day) { skip("date", r, written); continue; }
        if (c["Transaction ID"] && twice("t:" + c["Transaction ID"])) { skip("twice", r); continue; }
        const v = money(c["Net Sales"]); if (v <= 0) { skip("minus", r); continue; }
        const product = line(c.Category, 120) || "Other", at = line(c.Location, 120) || "Store";
        // "Online" is the web shop's own name here: a till that is called that stays a till.
        const store = slug(at) === "online" ? "Online (till)" : at;
        const id = keep(f, r, { day, t: "Sale " + (c["Transaction ID"] || r.n), d: [store, product], v });
        sales.push({ day, min: minuteOf(c.Time || written), no: c["Transaction ID"] || "Line " + r.n, channel: "store", product: slug(product), productName: product, store: slug(store), storeName: store, revenue: v, row: id, email: "" });
        f.counted++;
      } else if (f.kind === "google" || f.kind === "meta") {
        if (!day) { skip(/^\s*(total|grand total)\b/i.test(String(written)) || !String(written).trim() ? "total" : "date", r, written); continue; }
        // The same line twice is the same report saved twice. Two lines for one campaign and day that differ (a report
        // split by device or network) are both spend, and both count.
        if (holds[dayKey(f, r, day)].i !== i || twice(f.kind + ":" + r.raw)) { skip("twice", r); continue; }
        const camp = line(f.kind === "google" ? c.Campaign : c["Campaign name"], 60) || "All ads";
        const spend = money(f.kind === "google" ? c.Cost : c["Amount spent (USD)"]);
        const clicks = Math.round(money(f.kind === "google" ? c.Clicks : c["Link clicks"]));
        const id = keep(f, r, { day, t: camp, d: [CHANNEL[f.kind], clicks.toLocaleString("en-US") + " clicks"], v: spend });
        ads.push({ day, channel: f.kind, campaign: f.kind + "-" + slug(camp), campaignName: camp, spend, clicks, row: id });
        f.counted++;
      } else if (f.kind === "quickbooks") {
        if (!day) { skip(/total/i.test(String(written)) || !String(written).trim() ? "total" : "date", r, written); continue; }
        if (!/sales receipt/i.test(c["Transaction Type"]) || !/stripe|online/i.test(c.Name + " " + c.Account)) { skip("other", r); continue; }
        if (holds[dayKey(f, r, day)].i !== i || twice("q:" + r.raw)) { skip("twice", r); continue; }
        const id = keep(f, r, { day, t: (c["Transaction Type"] + " " + (c.Num || "")).trim(), d: [line(c.Account, 40) || "Online sales"], v: money(c.Amount) });
        books.push({ day, amount: money(c.Amount), row: id });
        f.counted++;
      }
    }
  }
  // A first purchase: the earliest paid order from an address in the Stripe file.
  const firsts = []; const met = new Set();
  for (const s of sales.filter((x) => x.email).sort((a, b) => a.day.localeCompare(b.day) || a.row.localeCompare(b.row))) if (!met.has(s.email)) { met.add(s.email); firsts.push(s); s.first = true; }
  // With no online payment tagged with where the buyer came from, "Direct and other" is simply every online sale.
  const tagged = sales.some((x) => x.channel === "google" || x.channel === "meta" || x.channel === "email");
  if (!tagged) for (const x of sales) if (x.channel === "direct") x.channelName = "Online";
  return { sales, ads, refunds, books, firsts, rows };
}

/* ── Windows: the newest day in the files is "as of"; a period is the days up to it, compared with the same days before ── */
const inW = (d, w) => d >= w[0] && d <= w[1];
const win = (end, days) => [addDays(end, -days + 1), end];
const back = (w, days) => [addDays(w[0], -days), addDays(w[1], -days)];

function segOf(metric, split, x) {
  if (split === "channel") return [x.channel, x.channelName || CHANNEL[x.channel]];
  if (split === "product") return [x.product, x.productName];
  if (split === "store") return [x.store, x.storeName];
  if (split === "campaign") return [x.campaign, x.campaignName];
  return ["all", "All"];
}
/** The value of a number over a window, for one segment of a split or for all. Ratios are worked out from their parts. */
function value(F, metric, w, split, seg) {
  const has = (x) => inW(x.day, w) && (!split || segOf(metric, split, x)[0] === seg);
  if (metric === "revenue") return round2(F.sales.filter(has).reduce((a, x) => a + x.revenue, 0));
  if (metric === "orders") return F.sales.filter(has).length;
  if (metric === "average") { const s = F.sales.filter(has); return s.length ? round2(s.reduce((a, x) => a + x.revenue, 0) / s.length) : 0; }
  if (metric === "new") return F.firsts.filter(has).length;
  if (metric === "spend") return round2(F.ads.filter(has).reduce((a, x) => a + x.spend, 0));
  if (metric === "refunds") return round2(F.refunds.filter(has).reduce((a, x) => a + x.amount, 0));
  if (metric === "return") {
    const chans = split === "channel" ? [seg] : ["google", "meta"];
    const rev = F.sales.filter((x) => inW(x.day, w) && chans.includes(x.channel)).reduce((a, x) => a + x.revenue, 0);
    const sp = F.ads.filter((x) => inW(x.day, w) && chans.includes(x.channel)).reduce((a, x) => a + x.spend, 0);
    return sp ? round2(rev / sp) : 0;
  }
  return 0;
}
/** The facts a number is made of, for its rows. */
function source(F, metric) {
  return metric === "new" ? F.firsts : metric === "spend" ? F.ads : metric === "refunds" ? F.refunds : metric === "return" ? F.ads : F.sales;
}
function segments(F, metric, split) {
  const list = new Map(), src = metric === "return" ? F.ads : source(F, metric);
  for (const x of src) { const [id, name] = segOf(metric, split, x); if (id && !list.has(id)) list.set(id, name); }
  if (metric === "new" && split === "channel") list.delete("store");
  return [...list.entries()];
}
export const pct = (cur, prev) => (prev ? Math.round(((cur - prev) / Math.abs(prev)) * 100) : null);
const ROWS = 12;
function rowsFor(F, metric, split, seg, cur, prev) {
  const src = source(F, metric).filter((x) => segOf(metric, split, x)[0] === seg);
  const now = src.filter((x) => inW(x.day, cur)), before = src.filter((x) => inW(x.day, prev));
  // Sales for each ad dollar is made of two things: the ad days and the sales they brought.
  if (metric === "return" && split === "channel") now.push(...F.sales.filter((x) => x.channel === seg && inW(x.day, cur)));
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
  const sig = JSON.stringify([maps]) + JSON.stringify(list.map((f) => { const st = fs.statSync(path.join(EXPORTS, f)); return [f, st.size, st.mtimeMs]; }));
  if (!memo || memo.sig !== sig) { const files = readExports(list, maps); memo = { sig, files, F: facts(files) }; }
  return { files: memo.files, other: all.other, F: Object.assign({}, memo.F, { rows: Object.assign({}, memo.F.rows) }) };
}

/** The online payments less the books on one day, and whether the owner's explanation was given for that difference. */
const gapOn = (F, day) => round2(F.sales.filter((x) => x.day === day && x.store === "online").reduce((a, x) => a + x.revenue, 0) - F.books.filter((x) => x.day === day).reduce((a, x) => a + x.amount, 0));
const stands = (c, gap) => !!c && (c.gap == null || Math.abs(c.gap - gap) < 0.5);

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
const EMPTY = (company = "") => ({ company, goals: [], notes: [], decisions: [], digests: [], checks: {}, maps: {} });
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {}), arr = (v) => (Array.isArray(v) ? v : []);
const state = (l) => ({ company: line(l.company, 80), goals: arr(l.goals), notes: arr(l.notes), decisions: arr(l.decisions), digests: arr(l.digests), checks: obj(l.checks), maps: obj(l.maps) });

/* ── What the page opens: every order, refund and ad day of the 12 weeks up to the newest day, each with its file and
   line. Kept apart from latest.json, in parts under 1.5 MB, because Cabinet hands a page at most 2 MB at a time. ── */
export const DAYS = 84;
function pack(F, asOf, files) {
  const from = addDays(asOf, -DAYS + 1), at = (d) => Math.round((Date.parse(d + "T12:00:00Z") - Date.parse(from + "T12:00:00Z")) / 86400000), cent = (n) => Math.round(n * 100), inside = (x) => x.day >= from && x.day <= asOf;
  const lists = { files: [], products: [], stores: [], campaigns: [] }, seen = {}, idx = (list, id, item) => { const k = list + ":" + id; if (seen[k] == null) { seen[k] = lists[list].length; lists[list].push(item); } return seen[k]; };
  const line0 = (row) => [idx("files", F.rows[row].f, F.rows[row].f), F.rows[row].n], P = (x) => idx("products", x.product, [x.product, x.productName]), first = F.sales.reduce((a, x) => (a && a < x.day ? a : x.day), "");
  // day, minute, channel, product, store, cents, order number, file, line, first order, cents sent back, day sent back
  const orders = F.sales.filter(inside).sort((a, b) => a.day.localeCompare(b.day) || a.min - b.min).map((x) => [at(x.day), x.min, x.channel, P(x), idx("stores", x.store, [x.store, x.storeName]), cent(x.revenue), x.no, ...line0(x.row), x.first ? 1 : 0, ...(x.back ? [cent(x.back), at(x.backOn)] : [])]);
  const refunds = F.refunds.filter(inside).map((x) => [at(x.day), x.channel, P(x), cent(x.amount), x.no, x.bought, ...line0(x.row)]);
  const ads = F.ads.filter(inside).map((x) => [at(x.day), idx("campaigns", x.campaign, [x.campaign, x.channel, x.campaignName]), cent(x.spend)]);
  const books = {}; for (const b of F.books) if (inside(b)) books[at(b.day)] = round2((books[at(b.day)] || 0) + b.amount);
  const booksFrom = F.books.reduce((a, x) => (a && a < x.day ? a : x.day), ""), upto = {};
  for (const f of files) if (f.kind && f.counted) { const d = f.days.reduce((a, x) => (a > x ? a : x), ""); if (!upto[f.kind] || upto[f.kind] < d) upto[f.kind] = d; }
  const untagged = F.sales.some((x) => x.channelName === "Online");
  return { from, asOf, first: first && first > from ? at(first) : 0, untagged, upto, books, booksFrom: booksFrom ? at(booksFrom) : null, lists, orders, refunds, ads };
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
  // A refund paid back after the newest sale is still news: its day counts as the newest too.
  const days = [...F.sales, ...F.ads, ...F.refunds].map((x) => x.day).sort();
  const asOf = days.length ? days[days.length - 1] : null;
  const out = Object.assign({ updated: new Date().toISOString(), asOf, sources: [] }, st);
  out.sources = files.map((f) => {
    const ds = (f.days || []).slice().sort();
    return { file: f.file, name: label(f.file), kind: f.kind, via: viaOf(f.file), service: viaOf(f.file) === "connected" ? SERVICE[f.kind] || null : null, rows: f.rows.length, counted: f.counted || 0, left: f.left || {}, leftText: leftWords(f.left), from: ds[0] || null, to: ds[ds.length - 1] || null };
  });
  for (const f of files) {
    if (!f.kind) { problems.push(`${f.file}: not a Stripe, store sales, QuickBooks, Google Ads or Meta Ads export. It is left out`); continue; }
    // Lines the numbers should hold but can't: said out loud, with the first line, so the file can be fixed.
    if (f.left.date) problems.push(`${f.file}: ${f.left.date} ${f.left.date === 1 ? "line has" : "lines have"} a date the helper cannot read (line ${f.first.date.n} says "${f.first.date.what}"). Left out of every number. Write dates as 2026-11-05 or 11/05/2026`);
    if (f.left.status) problems.push(`${f.file}: ${f.left.status} ${f.left.status === 1 ? "payment has" : "payments have"} a status the helper does not know (line ${f.first.status.n} says "${f.first.status.what}"). Left out of every number`);
  }
  for (const f of other) problems.push(`${f}: not a CSV file or an Excel workbook (.xlsx). It is left out. Save it as CSV and drop it in again`);
  out.problems = problems;
  if (!asOf) { out.metrics = {}; out.rows = {}; out.hero = null; out.recon = null; out.goalsView = []; out.notesView = []; out.digestsView = []; return { l: out, problems, facts: F }; }
  out.pack = pack(F, asOf, files);
  // A note whose lines say something else now is out of date, and the page leaves it out.
  out.notesView = st.notes.map((n) => Object.assign({}, n, { state: (n.rows || []).every((r) => lineOf(r.file, r.n) === r.raw) ? "ok" : "gone" }));
  if (light) return { l: out, problems, facts: F };

  const used = new Set(), metrics = {};
  for (const m of METRICS) {
    const o = { id: m.id, periods: {}, weeks: [], segWeeks: {} };
    for (let k = 11; k >= 0; k--) o.weeks.push(value(F, m.id, win(addDays(asOf, -7 * k), 7), null, null));
    for (const [p, n] of Object.entries(PERIODS)) {
      const cur = win(asOf, n), prev = back(cur, n), P = { cur: value(F, m.id, cur, null, null), prev: value(F, m.id, prev, null, null), window: cur, before: prev, split: {} };
      P.change = round2(P.cur - P.prev); P.pct = pct(P.cur, P.prev);
      for (const sp of m.splits) {
        P.split[sp] = segments(F, m.id, sp).map(([id, name]) => {
          const c = value(F, m.id, cur, sp, id), b = value(F, m.id, prev, sp, id), r = rowsFor(F, m.id, sp, id, cur, prev);
          r.ids.concat(r.idsBefore).forEach((x) => used.add(x));
          return { id, name, cur: c, prev: b, change: round2(c - b), pct: pct(c, b), rows: r.ids, rowsBefore: r.idsBefore, count: r.count, countBefore: r.before };
        }).filter((s) => s.cur || s.prev).sort((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.name.localeCompare(b.name));
      }
      o.periods[p] = P;
    }
    for (const sp of m.splits) {
      o.segWeeks[sp] = {};
      for (const s of o.periods.month.split[sp].concat(o.periods.week.split[sp])) if (!o.segWeeks[sp][s.id]) { const ws = []; for (let k = 11; k >= 0; k--) ws.push(value(F, m.id, win(addDays(asOf, -7 * k), 7), sp, s.id)); o.segWeeks[sp][s.id] = ws; }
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
  for (const sp of ["channel", "product", "store"]) { if (W.split[sp].length < 2) continue; const s = W.split[sp].find((x) => Math.sign(x.change) === Math.sign(W.change)); if (s && W.change) { driver = { split: sp, id: s.id, name: s.name, change: s.change, cur: s.cur, prev: s.prev }; break; } }
  out.hero = { metric: "revenue", cur: W.cur, prev: W.prev, change: W.change, pct: W.pct, window: W.window, before: W.before, days: daysCur, daysBefore: daysPrev, driver };

  // Stripe against the books (an accounting export such as QuickBooks): the online sales each says came in, day by day, the last two weeks.
  if (F.books.length) {
    // Only days the books file reaches: a day after it ends is not a difference, it is not entered yet.
    const rdays = [], two = win(asOf, 14), start = F.books.reduce((a, x) => (a < x.day ? a : x.day), "9"), end = F.books.reduce((a, x) => (a > x.day ? a : x.day), "");
    for (let i = 0; i < 14; i++) {
      const d = addDays(two[0], i); if (d < start || d > end) continue;
      const s = F.sales.filter((x) => x.day === d && x.store === "online"), b = F.books.filter((x) => x.day === d);
      const stripe = round2(s.reduce((a, x) => a + x.revenue, 0)), books = round2(b.reduce((a, x) => a + x.amount, 0));
      const diff = round2(stripe - books);
      const refundRows = F.refunds.filter((x) => x.day === d);
      const top = Math.abs(diff) >= 0.5 ? s.slice().sort((a, z) => F.rows[z.row].v - F.rows[a.row].v).slice(0, 6).map((x) => x.row) : [];
      if (Math.abs(diff) >= 0.5) { b.forEach((x) => used.add(x.row)); top.forEach((x) => used.add(x)); refundRows.forEach((x) => used.add(x.row)); }
      rdays.push({ day: d, stripe, stripeCount: s.length, books, bookRows: Math.abs(diff) >= 0.5 ? b.map((x) => x.row) : [], diff, stripeRows: top,
        refunded: round2(refundRows.reduce((a, x) => a + x.amount, 0)), refundRows: Math.abs(diff) >= 0.5 ? refundRows.map((x) => x.row) : [] });
      // What the rows show: no entry that day, an entry net of that day's refunds, or a gap the rows do not explain.
      const last = rdays[rdays.length - 1];
      last.why = Math.abs(diff) < 0.5 ? "same" : !b.length ? "missing" : Math.abs(diff - last.refunded) < 0.5 ? "refunds" : "other";
    }
    const stripe = round2(rdays.reduce((a, x) => a + x.stripe, 0)), books = round2(rdays.reduce((a, x) => a + x.books, 0));
    const off = rdays.filter((x) => Math.abs(x.diff) >= 0.5).map((x) => x.day);
    out.recon = { window: two, stripe, books, diff: round2(stripe - books), days: rdays, off, explained: off.filter((d) => stands(st.checks[d], rdays.find((x) => x.day === d).diff)) };
  } else out.recon = null;

  // Goals: this month so far against the goal, at the pace the month has run.
  const m0 = asOf.slice(0, 8) + "01", dim = new Date(Date.UTC(+asOf.slice(0, 4), +asOf.slice(5, 7), 0)).getUTCDate(), ran = +asOf.slice(8, 10);
  // Every number's month so far, so a goal added later on the example the page showed has its number too.
  out.month = { from: m0, to: asOf, days: dim, ran, actual: Object.fromEntries(METRICS.map((m) => [m.id, value(F, m.id, [m0, asOf], null, null)])) };
  out.goalsView = goalsView(st.goals, out.month);

  // The weekly digest: the numbers worked out for its week, the Analyst's words, and the decision.
  out.digestsView = st.digests.map((dg) => digestView(F, dg, st.company, files)).sort((a, b) => b.week.localeCompare(a.week));
  out.rows = {}; for (const id of used) if (F.rows[id]) out.rows[id] = F.rows[id];
  return { l: out, problems, facts: F };
}

function goalsView(goals, month) {
  return goals.filter((g) => METRIC[g.metric]).map((g) => {
    const actual = month.actual[g.metric] || 0, ratio = METRIC[g.metric].unit === "ratio" || g.metric === "average";
    const pace = ratio ? g.target : round2(g.target * month.ran / month.days), good = METRIC[g.metric].good === "up" ? actual >= pace : actual <= pace;
    return { id: g.id, metric: g.metric, target: g.target, actual, pace, status: good ? "on track" : "behind", share: g.target ? Math.round(actual / g.target * 100) : 0, by: g.by, on: g.on, hand: !!g.hand };
  });
}

/** A digest's week runs Monday to Sunday. Each change is a number (and maybe one segment of it), that week against the week before. */
export function digestView(F, dg, company = "", files = null) {
  const w = [dg.week, addDays(dg.week, 6)], b = back(w, 7);
  const changes = (dg.changes || []).map((c) => {
    const m = METRIC[c.metric]; if (!m) return null;
    const cur = value(F, c.metric, w, c.split || null, c.seg || null), prev = value(F, c.metric, b, c.split || null, c.seg || null);
    const segName = c.split ? (segments(F, c.metric, c.split).find(([id]) => id === c.seg) || [])[1] || c.seg : "";
    const dir = cur > prev ? "rose" : cur < prev ? "fell" : "held";
    const who = c.split === "channel" ? SAID[c.seg] || segName : segName;
    const title = (segName ? (c.metric === "revenue" ? (c.split === "product" ? "Sales of " : "Revenue from ") + who : m.name + ", " + segName) : m.name) + " " + dir;
    return { metric: c.metric, split: c.split || null, seg: c.seg || null, segName, title, cur, prev, pct: pct(cur, prev), note: c.note || "" };
  }).filter(Boolean);
  const v = Object.assign({}, dg, { changes, weekEnd: w[1], company });
  // The email names only the exports that were read: no Meta Ads line for a business with no Meta Ads report.
  if (files) {
    // One short sentence: services only through their connection, files by kind and where they came from.
    const SHORT = { stripe: "payments", store: "till", google: "ads", meta: "ads" }, svc = [], by = { drive: [], added: [] };
    for (const f of files.filter((x) => x.kind && x.kind !== "quickbooks" && x.counted)) {
      const via = viaOf(f.file);
      if (via === "connected" && SERVICE[f.kind]) { if (!svc.includes(SERVICE[f.kind])) svc.push(SERVICE[f.kind]); continue; }
      const g = by[via === "drive" ? "drive" : "added"]; if (!g.includes(SHORT[f.kind])) g.push(SHORT[f.kind]);
    }
    v.from = svc.concat([["drive", "in your Drive folder"], ["added", "you added"]].filter(([k]) => by[k].length).map(([k, w]) => "the " + listed(by[k]) + (by[k].length > 1 ? " exports " : " export ") + w));
  }
  v.body = digestText(v);
  return v;
}
const listed = (a) => (a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a[a.length - 1] : a[0] || "");
const fmt = (unit, n) => unit === "each" ? "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : unit === "money" ? "$" + Math.round(n).toLocaleString("en-US") : unit === "ratio" ? "$" + n.toFixed(2) + " for each ad dollar" : Math.round(n).toLocaleString("en-US");
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const human = (d) => MON[+d.slice(5, 7) - 1] + " " + +d.slice(8, 10);
export function digestText(v) {
  const name = String(v.company || "").replace(/\s*\[DEMO\]\s*/g, " ").trim(), days = `${human(v.week)} to ${v.week.slice(0, 7) === v.weekEnd.slice(0, 7) ? +v.weekEnd.slice(8) : human(v.weekEnd)}`;
  const lines = [`Subject: ${name ? name + ", " : ""}${days}`, ""];
  v.changes.forEach((c, i) => { const u = c.metric === "average" ? "each" : METRIC[c.metric].unit; lines.push(`${i + 1}. ${c.title}${c.cur === c.prev ? " at" : " to"} ${fmt(u, c.cur)}${c.cur === c.prev ? "" : ", from " + fmt(u, c.prev)}.${c.note ? " " + c.note : ""}`, ""); });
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
  const l = b.l, o = Object.assign({ updated: l.updated, asOf: l.asOf }, state(l), { sources: l.sources, problems: b.problems });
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
function wordsProblem(where, t, max = 300) {
  const s = String(t == null ? "" : t);
  if (!s.trim()) return `${where}: needs words`;
  if (s.length > max) return `${where}: at most ${max} characters`;
  if (DASH.test(s)) return `${where}: uses a dash as a break. Write two sentences instead`;
  if (FIGURE.test(s)) return `${where}: carries an amount or a percentage. The numbers come from the files: write the words, the helper adds the numbers`;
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
export const DSTATES = ["open", "list", "done", "no"];
const newest = (st) => { const l = build(st, true).l; return l.asOf; };
export function merge(cur, inc) {
  const out = state(JSON.parse(JSON.stringify(cur))), kept = [], refused = [];
  inc = inc || {};
  for (const k of Object.keys(inc)) if (JUDGE.test(k)) refused.push(`"${k}" is not kept. Nobody is scored or ranked here`);
  for (const k of ["checks", "maps", "metrics", "rows", "hero", "recon", "sources"]) if (inc[k] !== undefined) refused.push(`"${k}" is not written by hand: ${k === "checks" ? "only the owner marks a day of the books explained" : k === "maps" ? "the owner says on the page what a file is" : "the helper works it out from the exports"}`);
  if (inc.company && (!out.company || isExample(out))) out.company = line(inc.company, 80); // a name the owner typed stays
  const asOf = (inc.notes || []).length || (inc.decisions || []).length ? newest(out) : null;
  /** The lines something rests on, copied word for word. */
  const rowsOf = (where, list) => {
    if (!Array.isArray(list) || !list.length) { refused.push(`${where}: it rests on at least one export line: rows [{ file, n }]`); return []; }
    const rows = [];
    for (const r of list) { const p = !isExample(out) && r && EXAMPLE_FILE.test(String(r.file)) ? `"${r.file}" is the example's, not the person's` : rowProblem(r); if (p) refused.push(`${where}: ${p}`); else rows.push({ file: r.file, n: r.n, raw: lineOf(r.file, r.n) }); }
    return rows;
  };
  for (const n of inc.notes || []) {
    const where = `Note ${n && n.id ? n.id : "(no id)"}`;
    if (!n || !ID.test(n.id || "")) { refused.push(`${where}: the id is lower case letters, numbers and hyphens`); continue; }
    if (!METRIC[n.metric]) { refused.push(`${where}: "metric" is one of ${METRICS.map((m) => m.id).join(", ")}`); continue; }
    if (n.period && !PERIODS[n.period]) refused.push(`${where}: "period" is week or month`);
    if (n.split && !METRIC[n.metric].splits.includes(n.split)) refused.push(`${where}: ${METRIC[n.metric].name} splits by ${METRIC[n.metric].splits.join(", ")}`);
    for (const k of Object.keys(n)) if (JUDGE.test(k)) refused.push(`${where}: "${k}" is not kept`);
    const bad = wordsProblem(where, n.text, 400); if (bad) refused.push(bad);
    const rows = rowsOf(where, n.rows);
    const o = { id: n.id, metric: n.metric, period: n.period || "week", split: n.split || null, seg: n.seg || null, text: line(n.text, 400), rows, by: "Numbers Analyst", at: new Date().toISOString(), asOf };
    const i = out.notes.findIndex((x) => x.id === n.id); if (i >= 0) out.notes[i] = o; else out.notes.push(o);
  }
  for (const d of inc.decisions || []) {
    const where = `Decision ${d && d.id ? d.id : "(no id)"}`;
    if (!d || !ID.test(d.id || "")) { refused.push(`${where}: the id is lower case letters, numbers and hyphens`); continue; }
    const i = out.decisions.findIndex((x) => x.id === d.id), e = out.decisions[i];
    if (e && (e.st !== "open" || e.own)) { kept.push(`${d.id}: the owner already answered it, left as it is`); continue; }
    if (d.drop) { if (e) out.decisions.splice(i, 1); continue; }
    if (!METRIC[d.metric]) { refused.push(`${where}: "metric" is one of ${METRICS.map((m) => m.id).join(", ")}`); continue; }
    if (d.split && !METRIC[d.metric].splits.includes(d.split)) refused.push(`${where}: ${METRIC[d.metric].name} splits by ${METRIC[d.metric].splits.join(", ")}`);
    if (d.split && !d.seg) refused.push(`${where}: "split" needs "seg", the segment's id from why`);
    for (const k of Object.keys(d)) if (JUDGE.test(k)) refused.push(`${where}: "${k}" is not kept`);
    for (const bad of [wordsProblem(where + " q", d.q, 90), wordsProblem(where + " text", d.text, 320), d.draft ? wordsProblem(where + " draft", d.draft, 1500) : null]) if (bad) refused.push(bad);
    if (d.q && !/\?$/.test(String(d.q).trim())) refused.push(`${where}: "q" is a question the owner answers with yes or not now`);
    const o = { id: d.id, q: line(d.q, 90), text: line(d.text, 320), metric: d.metric, split: d.split || null, seg: d.seg || null, rows: rowsOf(where, d.rows), draft: d.draft ? String(d.draft).trim().slice(0, 1500) : "", st: "open", by: "Numbers Analyst", at: e ? e.at : new Date().toISOString(), asOf: e ? e.asOf : asOf };
    if (i >= 0) out.decisions[i] = o; else out.decisions.push(o);
  }
  if ((inc.decisions || []).length && out.decisions.filter((x) => x.st === "open").length > 3) refused.push("At most three decisions wait for the owner at once. Drop one with { id, drop: true }");
  for (const g of inc.goals || []) {
    if (!g || !METRIC[g.metric]) { refused.push(`a goal needs "metric", one of ${METRICS.map((m) => m.id).join(", ")}`); continue; }
    if (!(typeof g.target === "number" && g.target > 0)) { refused.push(`Goal ${g.metric}: "target" is a number above zero`); continue; }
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
    if (ch.length !== 3) refused.push(`${where}: three changes, no more and no fewer`);
    ch.forEach((c, i) => {
      if (!c || !METRIC[c.metric]) return refused.push(`${where}: change ${i + 1} needs "metric"`);
      if (c.split && !METRIC[c.metric].splits.includes(c.split)) refused.push(`${where}: change ${i + 1}: ${METRIC[c.metric].name} splits by ${METRIC[c.metric].splits.join(", ")}`);
      if (c.note != null && c.note !== "") { const b = wordsProblem(`${where}: change ${i + 1}`, c.note, 200); if (b) refused.push(b); }
    });
    const bd = wordsProblem(`${where}: the decision`, d.decision, 240); if (bd) refused.push(bd);
    const id = "digest-" + d.week, e = out.digests.find((x) => x.id === id);
    const o = { id, week: d.week, changes: ch.map((c) => ({ metric: c.metric, split: c.split || null, seg: c.seg || null, note: line(c.note, 200) })), decision: line(d.decision, 240), drafted: new Date().toISOString(), status: "drafted" };
    if (e && (e.status === "asked" || e.status === "sent")) kept.push(`${id}: ${e.status === "sent" ? "already emailed" : "waiting for an OK in the chat"}, left as it is`);
    else if (e && e.hand) kept.push(`${id}: the owner edited it, left as it is`);
    else if (e) { if (e.decisionBy) { o.decision = e.decision; o.decisionBy = e.decisionBy; kept.push(`${id}: kept the decision ${e.decisionBy} wrote`); } Object.assign(e, o); }
    else out.digests.push(o);
  }
  return { given: out, kept, refused };
}

/* ── A file the owner adds on the page ── */
const guess = (head, rows) => {
  // A header in other words still shows itself by what is under it: days, and written amounts.
  const under = (h, t) => { const v = rows.slice(0, 40).map((r) => r.c[h]).filter(Boolean); return v.length > 0 && v.filter(t).length >= v.length * 0.8; };
  const find = (...res) => { for (const re of res) { const h = head.find((x) => re.test(x)); if (h) return h; } return ""; };
  return {
    kind: "", // the owner says what it is: a wrong guess would count one kind of money as another
    date: find(/^(date|day)$/i, /date|created|day\b/i) || head.find((h) => under(h, (v) => dayOf(v) || dayOf(v, true))) || "",
    amount: find(/^(amount|net sales|net|total|cost|spend|gross|price)$/i, /amount|total|cost|spen[dt]|sales|price/i) || head.find((h) => under(h, (v) => /^\D{0,4}\d[\d.,]*[.,]\d{2}\D{0,4}$/.test(v))) || "",
    name: find(/campaign/i, /product|item|category/i, /description|name/i), id: find(/^(id|order|order id|order number|transaction id|receipt)$/i, /order|receipt|transaction|\bid\b/i),
    status: find(/status|state/i), place: find(/location|store|branch/i), channel: find(/source|channel/i), email: find(/e-?mail/i),
  };
};
const cleanName = (v) => { const n = line(String(v || "").replace(/[\u0000-\u001f\u007f]/g, "").replace(/^.*[\\/]/, ""), 120).replace(/^[.~]+/, ""); return SHEET.test(n) ? n.replace(EXAMPLE_FILE, "").trim() : null; };
function textFrom(name, buf) {
  if (!buf.length) throw no(400, "That file is empty.");
  if (/\.xlsx$/i.test(name)) { try { return workbookText(buf); } catch { throw no(400, "That Excel file could not be opened. Save it as CSV and add that."); } }
  if (buf.subarray(0, 2).toString("latin1") === "PK" || buf.subarray(0, 4000).includes(0)) throw no(400, "That is not a CSV file. Save it as CSV or .xlsx and add that.");
  const t = buf.toString("utf8").replace(/^\uFEFF/, "");
  if (/^\s*(<!doctype html|<html|<script)/i.test(t)) throw no(400, "That is a web page and not the file itself. Download the file first, then add it.");
  return t;
}
/** What a file would bring, before it is kept: what it is, the lines counted, and why the others are left out. */
export function peek(name, buf, map) {
  const n = cleanName(name); if (!n) throw no(400, "Add a CSV file or an Excel workbook (.xlsx).");
  return look(n, textFrom(n, buf), map);
}
function look(n, text, map) {
  const st = state(current()), own = !isExample(st), f0 = readText(n, text, own ? st.maps : {});
  if (f0.head.length < 2) throw no(400, "That file has no columns to read. Save it as CSV or .xlsx with a header line.");
  const known = !!f0.kind && !f0.map, g = map || (f0.map ? st.maps[headKey(f0.head)] : guess(f0.head, f0.rows));
  let f = f0, problem = "";
  if (!known) { try { f = readText(n, text, { [headKey(f0.head)]: cleanMap(g, f0.head) }); } catch (e) { problem = e.message; f = Object.assign({}, f0, { kind: null }); } }
  // Counted next to the files already here, so a line that is in one of them says so.
  const before = own ? read(true, st.maps).files.filter((x) => x.file !== n).map((x) => Object.assign({}, x)) : [], F = f.kind ? facts(before.concat(f)) : null, ds = (f.days || []).slice().sort();
  const sum = F ? [...F.sales.map((x) => [x.row, x.revenue]), ...F.ads.map((x) => [x.row, x.spend]), ...F.books.map((x) => [x.row, x.amount])].filter(([id]) => F.rows[id].f === n).reduce((a, x) => a + x[1], 0) : 0;
  return { name: n, known, kind: f.kind, head: f0.head, map: known ? null : g, problem, lines: f0.rows.length, counted: f.counted || 0, sum: round2(sum), from: ds[0] || null, to: ds[ds.length - 1] || null, left: leftWords(f.left), exists: exportFiles().includes(n) };
}
const BIN = path.join(EXPORTS, ".removed");
const added = (rel) => { const n = String(rel || ""); if (n.includes("..") || n.startsWith("/") || n.startsWith(".") || !SHEET.test(n) || viaOf(n) !== "added") throw no(400, "Only a file you added can be changed here."); return n; };
const move = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(from, to); };
/** Keeps a file as it is in exports/. The first one of the person's own ends the example. A file with the same name is put
    aside, not lost. */
export function addFile(name, buf, map, by) {
  const p = peek(name, buf, map); if (!p.kind) throw no(400, p.problem || "Say what this file is, and which columns hold the date and the amount.");
  if (!p.counted && !p.left) throw no(400, "That file has no lines to count.");
  let st = state(current()); if (isExample(st)) st = EMPTY("");
  if (!p.known) st.maps[headKey(p.head)] = cleanMap(p.map, p.head);
  const file = path.join(EXPORTS, p.name); if (fs.existsSync(file)) move(file, path.join(BIN, p.name));
  fs.mkdirSync(EXPORTS, { recursive: true }); fs.writeFileSync(file, buf);
  return { latest: save(st).l, message: `${line(by || "you", 60)} added a file`, file: p.name };
}
/** Lines of a file for reading: newest last in the file, so shown from the end; or the ones with these words. */
export function lines(rel, q, at) {
  if (!exportFiles().includes(rel)) throw no(404, "That file is not here any more.");
  const f = readText(rel, textOf(rel), state(current()).maps), w = String(q || "").trim().toLowerCase();
  if (at) { const r = f.rows.find((x) => x.n === +at); if (!r) throw no(404, "That line is not in the file any more."); return { head: f.head, total: f.rows.length, found: 1, lines: [[r.n, r.raw]] }; }
  const hit = w ? f.rows.filter((r) => r.raw.toLowerCase().includes(w)) : f.rows.slice().reverse();
  return { head: f.head, total: f.rows.length, found: w ? hit.length : f.rows.length, lines: hit.slice(0, 80).map((r) => [r.n, r.raw]) };
}
export const peekKept = (rel, map) => { const n = added(rel); if (!exportFiles().includes(n)) throw no(404, "That file is not here any more."); return look(n, textOf(n), map); };

/* ── What the owner does by hand. Each returns { latest, message } or throws { status, message } ── */
export const REASONS = ["Not entered yet", "Refunds already taken off", "Bank was a day late", "Something else"];
const CHANGE = {
  build: (cur, b, who) => `${who} read the exports again`,
  goal(cur, b, who) {
    const m = METRIC[b.metric]; if (!m) throw no(400, "Pick a number for the goal.");
    const i = cur.goals.findIndex((g) => g.metric === b.metric);
    if (b.remove) { if (i < 0) throw no(404, "That goal is not here any more."); cur.goals.splice(i, 1); return `${who} removed a goal`; }
    const t = Number(b.target);
    if (!Number.isFinite(t) || t <= 0) throw no(400, "A goal is a number above zero.");
    if (t > 1e9) throw no(400, "That goal is too big to be right.");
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
    cur.checks[b.day] = { by: who, on: new Date().toISOString(), note: b.reason, gap: gapOn(read(!isExample(cur), cur.maps).F, b.day) };
    return `${who} explained a difference between the payments and the books`;
  },
  decide(cur, b, who) {
    if (b.add != null) {
      const q = line(b.add, 200); if (!q) throw no(400, "Write the decision first."); if (q.length > 120) throw no(400, "Keep it to 120 characters.");
      if (cur.decisions.length > 400) throw no(400, "That is a lot of decisions. Remove some first.");
      const id = ID.test(b.id || "") && !cur.decisions.some((x) => x.id === b.id) ? b.id : "own-" + randomUUID().slice(0, 8);
      cur.decisions.push({ id, q, own: true, st: "list", by: who, at: new Date().toISOString() }); return `${who} added a decision`;
    }
    const i = cur.decisions.findIndex((x) => x.id === b.id), d = cur.decisions[i]; if (!d) throw no(404, "That decision is not here any more. Reload and try again.");
    if (b.remove) { if (!d.own) throw no(409, "Answer it with Not now instead."); cur.decisions.splice(i, 1); return `${who} removed a decision`; }
    if (b.draft != null) { const t = String(b.draft).trim(); if (t.length > 4000) throw no(400, "Keep the draft to 4,000 characters."); if (t === d.draft) return null; d.draft = t; d.draftBy = who; return `${who} edited a draft`; }
    if (b.due != null) { if (b.due && !isDay(b.due)) throw no(400, "Pick a day."); if (b.due) d.due = b.due; else delete d.due; return `${who} set a day for a decision`; }
    if (!DSTATES.includes(b.st)) throw no(400, "A decision is open, on the list, done or not now.");
    if (d.own && (b.st === "open" || b.st === "no")) throw no(409, "Your own decision is on the list or done.");
    if (d.st === b.st) return null;
    d.st = b.st; d.answeredBy = who; if (b.st === "done") d.doneOn = today(); else delete d.doneOn;
    return `${who} ${{ open: "opened a decision again", list: "put a decision on the list", done: "marked a decision done", no: "said not now to a decision" }[b.st]}`;
  },
  digest(cur, b, who) {
    if (!isDay(b.week) || weekday(b.week) !== 0) throw no(400, "The email is about a week that starts on a Monday.");
    const id = "digest-" + b.week; let d = cur.digests.find((x) => x.id === id);
    if (b.action === "reopen") { if (!d || d.status !== "asked") throw no(409, "Only an email waiting in the chat can be taken back."); d.status = "drafted"; delete d.askedOn; delete d.askedBy; return `${who} took the email back`; }
    if (d && d.status === "asked" && b.action === "asked" && !b.changes) return null; // the Analyst marked it first
    if (d && d.status !== "drafted") throw no(409, d.status === "sent" ? "It was already emailed." : "It is already in the chat for your OK.");
    if (b.changes) {
      if (!Array.isArray(b.changes) || b.changes.length > 3) throw no(400, "Pick up to three changes.");
      const changes = b.changes.map((c) => { if (!c || !METRIC[c.metric] || (c.split && !METRIC[c.metric].splits.includes(c.split))) throw no(400, "Pick one of the changes in the list."); return { metric: c.metric, split: c.split || null, seg: c.split ? line(c.seg, 120) : null, note: line(c.note, 200) }; });
      const decision = line(b.decision, 240);
      if (!d) cur.digests.push(d = { id, week: b.week, status: "drafted", drafted: new Date().toISOString() });
      Object.assign(d, { changes, decision, hand: true, by: who });
    }
    if (b.action === "asked") { if (!d || !d.changes.length) throw no(400, "Pick at least one change first."); d.status = "asked"; d.askedOn = new Date().toISOString(); d.askedBy = who; return `${who} asked for the email`; }
    return `${who} edited the Monday email`;
  },
  map(cur, b, who) {
    const n = added(b.file), f = readText(n, textOf(n), {}); if (f.kind) throw no(409, "That file is read already.");
    cur.maps[headKey(f.head)] = cleanMap(b.map, f.head); return `${who} said what a file is`;
  },
  remove(cur, b, who) { const n = added(b.file); if (!exportFiles().includes(n)) throw no(404, "That file is not here any more."); move(path.join(EXPORTS, n), path.join(BIN, n)); return `${who} removed a file`; },
  restore(cur, b, who) { const n = added(b.file), from = path.join(BIN, n); if (!fs.existsSync(from) || fs.existsSync(path.join(EXPORTS, n))) throw no(409, "That file cannot be put back. Add it again."); move(from, path.join(EXPORTS, n)); return `${who} put a file back`; },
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
  for (const m of METRICS) { const x = l.metrics[m.id]; if (!x) continue; const w = x.periods.week; o[m.id] = { name: m.name, week: [w.cur, w.prev, w.pct], month: [x.periods.month.cur, x.periods.month.prev, x.periods.month.pct], moved: Object.fromEntries(Object.entries(w.split).map(([sp, s]) => [sp, s.slice(0, 2).map((z) => `${z.id}: ${z.cur} against ${z.prev}`)])) }; }
  return o;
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
    return out({ ok: true, today: today(), example: isExample(l), asOf: l.asOf, company: l.company, hero: l.hero && { revenue: [l.hero.cur, l.hero.prev, l.hero.pct], driver: l.hero.driver }, numbers: brief(l),
      books: l.recon && { window: l.recon.window, days: l.recon.days.filter((x) => l.recon.off.includes(x.day)).map((x) => ({ day: x.day, payments: x.stripe, books: x.books, why: x.why, explained: stands(l.checks[x.day], x.diff) ? l.checks[x.day].note : null })) }, goals: l.goalsView, notes: l.notesView.map((n) => ({ id: n.id, metric: n.metric, seg: n.seg, state: n.state, asOf: n.asOf, text: n.text })),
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
    const w = [mon, addDays(mon, 6)], before = back(w, 7), F = b.facts;
    const moved = (m, sp) => segments(F, m, sp).map(([id]) => ({ id, cur: value(F, m, w, sp, id), prev: value(F, m, before, sp, id) })).filter((x) => x.cur !== x.prev).sort((x, y) => Math.abs(y.cur - y.prev) - Math.abs(x.cur - x.prev)).slice(0, 3);
    return out({ ok: true, week: w, before, numbers: Object.fromEntries(METRICS.map((m) => [m.id, { cur: value(F, m.id, w, null, null), prev: value(F, m.id, before, null, null), moved: Object.fromEntries(m.splits.map((sp) => [sp, moved(m.id, sp)])) }])) });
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
    return d ? out({ ok: true, id: d.id, status: d.status, text: d.body }) : fail("No digest yet. Draft one with save @digest.json.");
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
