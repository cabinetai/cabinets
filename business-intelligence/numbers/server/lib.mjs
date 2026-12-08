// Business Intelligence's helper. It reads the exports the owner drops in the cabinet (or the Numbers Analyst brings in
// from Stripe, QuickBooks, Google Ads, Meta Ads and the store till), works out every number the page shows, and keeps
// what people and the Analyst add: goals, notes that explain a move, the weekly digest, and mismatches marked explained.
// It writes one file, numbers/data/latest.json. Both doors write through here: the page's server (main.mjs) for what
// the owner does by hand, and the Analyst's CLI (numbers.mjs). The rules it enforces:
//   - every number is worked out here, from the rows in the exports; nobody writes a number by hand except a goal;
//   - every row shown as "why" is a real line of its export, word for word, or it is refused;
//   - an agent's words carry no amounts or percentages (the numbers come from the files), no dashes as breaks,
//     no money promises, no scores or rankings of people;
//   - a goal set by hand, a mismatch marked explained and a decision edited by hand stay, whatever an agent writes later.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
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

export const isDay = (d) => DAY.test(d || "") && new Date(d + "T12:00:00Z").toISOString().slice(0, 10) === d;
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
const SOURCE = { stripe: "Stripe", store: "store sales", quickbooks: "QuickBooks", google: "Google Ads", meta: "Meta Ads" };
export const PERIODS = { week: 7, month: 28 };

/* ── Reading the exports. A file is known by its header row, so any name works and a dropped file is read as it is ── */
function cells(l) {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ",") { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur); return out.map((x) => x.trim());
}
// An amount as an export writes it: 1,250.00, $1,250.00, US$ 12.50, -$42.00, ($42.00), 42.00 USD.
const money = (v) => { const t = String(v || "").trim(), neg = /^\(.*\)$/.test(t) || /^[^\d.]*-/.test(t); const n = parseFloat(t.replace(/[^\d.]/g, "")); return Number.isFinite(n) ? (neg ? -n : n) : 0; };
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
/** Every export file, read: its kind, its header and each data line with its line number and exact text. */
export function readExports(list = exportFiles()) {
  const files = [];
  for (const rel of list) {
    const text = textOf(rel);
    const lines = text.split(/\r?\n/);
    let kind = null, at = -1, head = null;
    for (let i = 0; i < Math.min(lines.length, 10) && !kind; i++) { const h = cells(lines[i]); const k = KINDS.find(([, t]) => t(h)); if (k) { kind = k[0]; at = i; head = h; } }
    if (!kind) { files.push({ file: rel, kind: null, rows: [] }); continue; }
    const rows = [];
    for (let i = at + 1; i < lines.length; i++) {
      if (!lines[i].trim()) continue;
      const c = cells(lines[i]); if (c.every((x) => !x)) continue;
      rows.push({ n: i + 1, raw: lines[i], c: Object.fromEntries(head.map((h, j) => [h, c[j] == null ? "" : c[j]])) });
    }
    files.push({ file: rel, kind, rows });
  }
  return files;
}
/** The exact text of line n of an export, or null. */
export function lineOf(file, n) {
  const rel = String(file || "").replace(/^\/+/, "");
  if (!rel || rel.includes("..")) return null;
  try { const l = textOf(rel).split(/\r?\n/)[n - 1]; return l == null || !l.trim() ? null : l; } catch { return null; }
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
  const sales = [], ads = [], refunds = [], books = [], seen = new Set(), rows = {};
  const keep = (f, r, show) => { const id = f.kind[0] + ":" + f.file + ":" + r.n; rows[id] = Object.assign({ f: f.file, src: f.kind, n: r.n, raw: r.raw }, show); return id; };
  for (const f of files) {
    // Every line is either counted or left out for a reason the page and the Analyst can say. Nothing goes missing quietly.
    f.counted = 0; f.left = {}; f.first = {}; f.days = [];
    if (!f.kind) continue;
    const dmy = dayFirstIn(f);
    const skip = (why, r, what) => { f.left[why] = (f.left[why] || 0) + 1; if (!f.first[why]) f.first[why] = { n: r.n, what: line(what, 40) }; };
    const twice = (k) => { if (seen.has(k)) return true; seen.add(k); return false; };
    for (const r of f.rows) {
      const c = r.c, written = c[DATE_COL[f.kind]], day = dayOf(written, dmy);
      if (day) f.days.push(day);
      if (f.kind === "stripe") {
        if (!day) { skip("date", r, written); continue; }
        if (c.id && twice("s:" + c.id)) { skip("twice", r); continue; }
        const status = String(c.Status).trim().toLowerCase(), paid = TAKEN.test(status) || (status === "" && /true/i.test(c.Captured));
        if (!paid) { skip(status === "" || NOT_TAKEN.test(status) ? "unpaid" : "status", r, c.Status); continue; }
        const channel = ["google", "meta", "email"].includes(String(c["utm_source (metadata)"]).toLowerCase()) ? String(c["utm_source (metadata)"]).toLowerCase() : "direct";
        const product = line(c["product_type (metadata)"], 120) || "Other";
        const order = (String(c.Description).match(/#?\s*([A-Z]{2}-\d+)/) || [])[1] || c.id;
        const id = keep(f, r, { day, t: "Order " + order, d: [CHANNEL[channel], product], v: money(c.Amount) });
        sales.push({ day, channel, product: slug(product), productName: product, store: "online", storeName: "Online", revenue: money(c.Amount), row: id, email: String(c["Customer Email"]).toLowerCase() });
        f.counted++;
        const rd = dayOf(c["Refunded date (UTC)"], dmy), back = money(c["Amount Refunded"]);
        if (back > 0 && rd) { const rid = keep(f, r, { day: rd, t: "Refund on order " + order, d: [product, "ordered " + day], v: back }); refunds.push({ day: rd, product: slug(product), productName: product, amount: back, row: rid }); }
      } else if (f.kind === "store") {
        if (!day) { skip("date", r, written); continue; }
        if (c["Transaction ID"] && twice("t:" + c["Transaction ID"])) { skip("twice", r); continue; }
        const v = money(c["Net Sales"]); if (v <= 0) { skip("minus", r); continue; }
        const product = line(c.Category, 120) || "Other", store = line(c.Location, 120) || "Store";
        const id = keep(f, r, { day, t: "Sale " + c["Transaction ID"], d: [store, product], v });
        sales.push({ day, channel: "store", product: slug(product), productName: product, store: slug(store), storeName: store, revenue: v, row: id, email: "" });
        f.counted++;
      } else if (f.kind === "google" || f.kind === "meta") {
        if (!day) { skip(/^\s*(total|grand total)\b/i.test(String(written)) || !String(written).trim() ? "total" : "date", r, written); continue; }
        // The same line twice is the same report saved twice. Two lines for one campaign and day that differ (a report
        // split by device or network) are both spend, and both count.
        if (twice(f.kind + ":" + r.raw)) { skip("twice", r); continue; }
        const camp = line(f.kind === "google" ? c.Campaign : c["Campaign name"], 60);
        const spend = money(f.kind === "google" ? c.Cost : c["Amount spent (USD)"]);
        const clicks = Math.round(money(f.kind === "google" ? c.Clicks : c["Link clicks"]));
        const id = keep(f, r, { day, t: camp, d: [CHANNEL[f.kind], clicks.toLocaleString("en-US") + " clicks"], v: spend });
        ads.push({ day, channel: f.kind, campaign: f.kind + "-" + slug(camp), campaignName: camp, spend, row: id });
        f.counted++;
      } else if (f.kind === "quickbooks") {
        if (!day) { skip(/total/i.test(String(written)) || !String(written).trim() ? "total" : "date", r, written); continue; }
        if (!/sales receipt/i.test(c["Transaction Type"]) || !/stripe|online/i.test(c.Name + " " + c.Account)) { skip("other", r); continue; }
        if (twice("q:" + r.raw)) { skip("twice", r); continue; }
        const id = keep(f, r, { day, t: (c["Transaction Type"] + " " + (c.Num || "")).trim(), d: [line(c.Account, 40) || "Online sales"], v: money(c.Amount) });
        books.push({ day, amount: money(c.Amount), row: id });
        f.counted++;
      }
    }
  }
  // A first purchase: the earliest paid order from an address in the Stripe file.
  const firsts = []; const met = new Set();
  for (const s of sales.filter((x) => x.email).sort((a, b) => a.day.localeCompare(b.day) || a.row.localeCompare(b.row))) if (!met.has(s.email)) { met.add(s.email); firsts.push(s); }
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
  // A money number shows its biggest lines first (one large order explains a week better than the newest small ones);
  // a count shows its newest.
  const big = METRIC[metric].unit !== "count";
  const order = (a, b) => (big ? (F.rows[b.row].v - F.rows[a.row].v) : 0) || b.day.localeCompare(a.day) || F.rows[b.row].n - F.rows[a.row].n;
  return { ids: now.slice().sort(order).slice(0, ROWS).map((x) => x.row), count: now.length, before: before.length };
}

/* The page's server stays up between presses, so the exports are read again only when a file changed (its name, size
   or time). The cited rows a build adds are kept apart, so a cached read stays as the files are. */
// Once the numbers are the person's own (own, below), the example's stand-in files ([DEMO] in the name) are never read.
let memo = null;
const EXAMPLE_FILE = /\[DEMO\]/;
function read(own) {
  const all = exportsList(), list = all.read.filter((f) => !own || !EXAMPLE_FILE.test(f));
  const sig = JSON.stringify(list.map((f) => { const st = fs.statSync(path.join(EXPORTS, f)); return [f, st.size, st.mtimeMs]; }));
  if (!memo || memo.sig !== sig) { const files = readExports(list); memo = { sig, files, F: facts(files) }; }
  return { files: memo.files, other: all.other, F: Object.assign({}, memo.F, { rows: Object.assign({}, memo.F.rows) }) };
}

/* ── Build: every number, from the files, with what people and the Analyst added laid back on ── */
export function current() {
  try { const l = JSON.parse(fs.readFileSync(FILE, "utf8")); if (!l || typeof l !== "object") throw 0; return l; }
  catch { return { company: "", goals: [], notes: [], digests: [], checks: {} }; }
}
/** The example: the demo's numbers carry [DEMO] in the company name. */
export const isExample = (l) => /\[DEMO\]/.test((l && l.company) || "");
const EMPTY = (company = "") => ({ company, goals: [], notes: [], digests: [], checks: {} });
const state = (l) => ({ company: line(l.company, 80), goals: Array.isArray(l.goals) ? l.goals : [], notes: Array.isArray(l.notes) ? l.notes : [], digests: Array.isArray(l.digests) ? l.digests : [], checks: l.checks && typeof l.checks === "object" ? l.checks : {} });

export function build(given = current()) {
  const st = state(given), problems = [];
  const { files, other, F } = read(!isExample(st));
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
          r.ids.forEach((x) => used.add(x));
          return { id, name, cur: c, prev: b, change: round2(c - b), pct: pct(c, b), rows: r.ids, count: r.count, countBefore: r.before };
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

  // Stripe against the books (an accounting export such as QuickBooks): the online sales each says came in, day by day, this week.
  if (F.books.length) {
    const rdays = [];
    for (let i = 0; i < 7; i++) {
      const d = addDays(wk[0], i), s = F.sales.filter((x) => x.day === d && x.store === "online"), b = F.books.filter((x) => x.day === d);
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
    const id = "recon-" + wk[0], stripe = round2(rdays.reduce((a, x) => a + x.stripe, 0)), books = round2(rdays.reduce((a, x) => a + x.books, 0));
    out.recon = { id, window: wk, stripe, books, diff: round2(stripe - books), days: rdays, off: rdays.filter((x) => Math.abs(x.diff) >= 0.5).map((x) => x.day), explained: st.checks[id] || null };
  } else out.recon = null;

  // Goals: this month so far against the goal, at the pace the month has run.
  const m0 = asOf.slice(0, 8) + "01", dim = new Date(Date.UTC(+asOf.slice(0, 4), +asOf.slice(5, 7), 0)).getUTCDate(), ran = +asOf.slice(8, 10);
  // Every number's month so far, so a goal added later on the example the page showed has its number too.
  out.month = { from: m0, to: asOf, days: dim, ran, actual: Object.fromEntries(METRICS.map((m) => [m.id, value(F, m.id, [m0, asOf], null, null)])) };
  out.goalsView = goalsView(st.goals, out.month);

  // Notes: an Analyst's explanation of a move, with the export lines it rests on. A line that changed marks it out of date.
  out.notesView = st.notes.map((n) => {
    const cited = (n.rows || []).map((r) => { const raw = lineOf(r.file, r.n); return { file: r.file, n: r.n, raw: r.raw, ok: raw != null && raw === r.raw }; });
    // A cited line shows as the helper reads it (an order, an ad day, a receipt); a line it does not count shows as itself.
    for (const c of cited) if (c.ok) { const id = Object.keys(F.rows).find((k) => F.rows[k].f === c.file && F.rows[k].n === c.n) || "c:" + c.file + ":" + c.n; if (!F.rows[id]) F.rows[id] = { f: c.file, src: "cited", n: c.n, raw: c.raw, t: "Line " + c.n, d: [] }; used.add(id); c.id = id; }
    return Object.assign({}, n, { cited, state: cited.every((c) => c.ok) ? "ok" : "gone" });
  });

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

/* The example as the page showed it (fromPage): its numbers came with the page, not from files, so they are kept as
   they are, and only what a person changes by hand (goals, a mismatch explained, a digest's decision) is laid on them. */
function shown(base, st) {
  const out = Object.assign({}, base, st, { updated: new Date().toISOString() });
  out.goalsView = goalsView(st.goals, base.month);
  if (base.recon) out.recon = Object.assign({}, base.recon, { explained: st.checks[base.recon.id] || null });
  out.digestsView = st.digests.map((dg) => { const v = (base.digestsView || []).find((x) => x.id === dg.id); return v && Object.assign({}, v, dg, { changes: v.changes }); }).filter(Boolean);
  for (const v of out.digestsView) v.body = digestText(v);
  return out;
}
/** The first save on the example the page shows stores it, with its days as shown, as the numbers on disk. A file that
    is already there is never written over. */
function example(l) {
  if (fs.existsSync(FILE) && fs.statSync(FILE).size) return { latest: current(), note: "unchanged" };
  if (!l || !isExample(l) || !l.metrics || !l.month || !l.month.actual) throw no(400, "Only the example is saved this way.");
  const out = Object.assign({}, l, state(l), { fromPage: true });
  delete out.sample; delete out.note;
  return { latest: commit(shown(out, state(out))) };
}

/** A digest's week runs Monday to Sunday. Each change is a number (and maybe one segment of it), that week against the week before. */
export function digestView(F, dg, company = "", files = null) {
  const w = [dg.week, addDays(dg.week, 6)], b = back(w, 7);
  const changes = (dg.changes || []).map((c) => {
    const m = METRIC[c.metric]; if (!m) return null;
    const cur = value(F, c.metric, w, c.split || null, c.seg || null), prev = value(F, c.metric, b, c.split || null, c.seg || null);
    const segName = c.split ? (segments(F, c.metric, c.split).find(([id]) => id === c.seg) || [])[1] || c.seg : "";
    const dir = cur > prev ? "rose" : cur < prev ? "fell" : "held";
    const title = (segName ? (c.metric === "revenue" ? "Revenue from " + segName : m.name + ", " + segName) : m.name) + " " + dir;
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
const fmt = (unit, n) => unit === "money" ? "$" + Math.round(n).toLocaleString("en-US") : unit === "ratio" ? "$" + n.toFixed(2) + " for each ad dollar" : Math.round(n).toLocaleString("en-US");
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const human = (d) => MON[+d.slice(5, 7) - 1] + " " + +d.slice(8, 10);
export function digestText(v) {
  const name = String(v.company || "").replace(/\s*\[DEMO\]\s*/g, " ").trim();
  const lines = [`Subject: ${name ? name + ", " : ""}the week of ${human(v.week)}`, "", `Here is the week of ${human(v.week)} to ${human(v.weekEnd)} in three changes and one decision.`, ""];
  v.changes.forEach((c, i) => { const u = METRIC[c.metric].unit; lines.push(`${i + 1}. ${c.title}: ${fmt(u, c.cur)}, against ${fmt(u, c.prev)} the week before.${c.note ? " " + c.note : ""}`); });
  lines.push("", "The decision: " + (v.decision || "none yet."), "", (v.from && v.from.length ? "Every number comes from " + listed(v.from) + "." : "Every number comes from your exports."));
  return lines.join("\n");
}

/* ── Writing: on disk, all at once ── */
export function commit(l) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(l) + "\n");
  fs.renameSync(tmp, FILE);
  return l;
}
/** Builds from the files with this state and writes it. */
export function save(st) { const b = build(st); b.l.company = b.l.company || ""; commit(b.l); return b; }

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
   Notes and the digest are the Analyst's; goals set by hand, a mismatch marked explained, a decision edited by hand and a
   digest waiting for an OK in the chat are the owner's, and stay. */
export function merge(cur, inc) {
  const out = state(JSON.parse(JSON.stringify(cur))), kept = [], refused = [];
  inc = inc || {};
  for (const k of Object.keys(inc)) if (JUDGE.test(k)) refused.push(`"${k}" is not kept. Nobody is scored or ranked here`);
  for (const k of ["checks", "metrics", "rows", "hero", "recon", "sources"]) if (inc[k] !== undefined) refused.push(`"${k}" is not written by hand: ${k === "checks" ? "only the owner marks a mismatch explained" : "the helper works it out from the exports"}`);
  if (inc.company) out.company = line(inc.company, 80);
  for (const n of inc.notes || []) {
    const where = `Note ${n && n.id ? n.id : "(no id)"}`;
    if (!n || !ID.test(n.id || "")) { refused.push(`${where}: the id is lower case letters, numbers and hyphens`); continue; }
    if (!METRIC[n.metric]) { refused.push(`${where}: "metric" is one of ${METRICS.map((m) => m.id).join(", ")}`); continue; }
    if (n.period && !PERIODS[n.period]) refused.push(`${where}: "period" is week or month`);
    if (n.split && !METRIC[n.metric].splits.includes(n.split)) refused.push(`${where}: ${METRIC[n.metric].name} splits by ${METRIC[n.metric].splits.join(", ")}`);
    for (const k of Object.keys(n)) if (JUDGE.test(k)) refused.push(`${where}: "${k}" is not kept`);
    const bad = wordsProblem(where, n.text, 400); if (bad) refused.push(bad);
    if (!Array.isArray(n.rows) || !n.rows.length) refused.push(`${where}: a note rests on at least one export line: rows [{ file, n }]`);
    const rows = [];
    for (const r of n.rows || []) { const p = !isExample(out) && r && EXAMPLE_FILE.test(String(r.file)) ? `"${r.file}" is the example's, not the person's` : rowProblem(r); if (p) refused.push(`${where}: ${p}`); else rows.push({ file: r.file, n: r.n, raw: lineOf(r.file, r.n) }); }
    const o = { id: n.id, metric: n.metric, period: n.period || "week", split: n.split || null, seg: n.seg || null, text: line(n.text, 400), rows, by: "Numbers Analyst", at: new Date().toISOString() };
    const i = out.notes.findIndex((x) => x.id === n.id); if (i >= 0) out.notes[i] = o; else out.notes.push(o);
  }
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
    else if (e) { if (e.decisionBy) { o.decision = e.decision; o.decisionBy = e.decisionBy; kept.push(`${id}: kept the decision ${e.decisionBy} wrote`); } Object.assign(e, o); }
    else out.digests.push(o);
  }
  return { given: out, kept, refused };
}

/* ── What the owner does by hand. Each returns { latest, message } or throws { status, message } ── */
export function apply(route, b, by) {
  if (route === "example") return example(b.latest);
  const base = current(), fixed = !!base.fromPage && isExample(base), view = () => fixed ? shown(base, cur) : build(cur).l;
  const cur = state(base), who = line(by || "you", 60), now = new Date().toISOString();
  let message;
  if (route === "build") message = `${who} read the exports again`;
  else if (route === "goal") {
    const m = METRIC[b.metric]; if (!m) throw no(400, "Pick a number for the goal.");
    const i = cur.goals.findIndex((g) => g.metric === b.metric);
    if (b.remove) { if (i < 0) throw no(404, "That goal is not here any more."); cur.goals.splice(i, 1); message = `${who} removed a goal`; }
    else {
      const t = Number(b.target);
      if (!Number.isFinite(t) || t <= 0) throw no(400, "A goal is a number above zero.");
      if (t > 1e9) throw no(400, "That goal is too big to be right.");
      const g = { id: "goal-" + m.id, metric: m.id, target: m.unit === "count" ? Math.round(t) : round2(t), by: who, on: today(), hand: true };
      if (i >= 0) cur.goals[i] = g; else cur.goals.push(g);
      message = `${who} set a goal`;
    }
  } else if (route === "check") {
    const built = view();
    if (!built.recon || built.recon.id !== b.id) throw no(404, "That mismatch is not here any more. Reload and try again.");
    if (b.action === "reopen") { if (!cur.checks[b.id]) throw no(409, "That mismatch is not marked explained."); delete cur.checks[b.id]; message = `${who} reopened a mismatch`; }
    else if (b.action === "explained") {
      if (!built.recon.off.length) throw no(409, "The payments and the books agree this week.");
      if (cur.checks[b.id]) throw no(409, "It is already marked explained.");
      const note = line(b.note, 200);
      cur.checks[b.id] = { by: who, on: now, note };
      message = `${who} marked the payments and books mismatch explained`;
    } else throw no(400, "That is not something a mismatch can do.");
  } else if (route === "digest") {
    const d = cur.digests.find((x) => x.id === b.id);
    if (!d) throw no(404, "That digest is not here any more. Reload and try again.");
    if (b.action === "asked") { if (d.status === "asked") throw no(409, "It is already in the chat for your OK."); if (d.status === "sent") throw no(409, "It was already emailed."); d.status = "asked"; d.askedOn = now; d.askedBy = who; message = `${who} asked for the digest by email`; }
    else if (b.action === "reopen") { if (d.status !== "asked") throw no(409, "Only a digest waiting in the chat can be taken back."); d.status = "drafted"; delete d.askedOn; delete d.askedBy; message = `${who} took the digest back`; }
    else if (b.action === "decision") {
      if (d.status !== "drafted") throw no(409, "This digest is in the chat or emailed. Take it back first.");
      const t = line(b.text, 400);
      if (!t) throw no(400, "The decision needs words.");
      if (t.length > 240) throw no(400, "Keep the decision to 240 characters.");
      if (t === d.decision) return { latest: view(), note: "unchanged" };
      d.decision = t; d.decisionBy = who; message = `${who} edited the digest's decision`;
    } else throw no(400, "That is not something a digest can do.");
  } else throw no(404, "Not found.");
  return { latest: fixed ? commit(view()) : save(cur).l, message };
}

/* ── The Numbers Analyst's commands. Every one prints JSON ── */
const readArg = (v) => (v && v.startsWith("@") ? fs.readFileSync(path.resolve(v.slice(1)), "utf8") : v);
const out = (o) => console.log(JSON.stringify(o, null, 1));
const fail = (msg, more) => { out(Object.assign({ ok: false, error: msg }, more || {})); process.exitCode = 1; };
const json = (v, shape) => { try { const j = JSON.parse(readArg(v || "")); if (!j || typeof j !== "object" || Array.isArray(j)) throw 0; return j; } catch { return fail("Give it as JSON: " + shape), null; } };
const USAGE = "Commands: build, show, own [\"Company name\"], numbers, why <metric> <week|month> <split> <segment>, row <file> <line>, check @notes.json, save @notes.json, digest [<monday>], emailed <digest id>";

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
//   why <metric> <period> <split> <seg>   the export lines behind one segment's move (file, line, text)
//   row <file> <line>               the exact text of a line, to cite it in a note
//   check @x.json / save @x.json    notes { notes: [{ id, metric, period, split, seg, text, rows: [{ file, n }] }] },
//                                   a goal suggestion { goals: [{ metric, target }] }, the digest { digest: { week, changes, decision } }
//   digest [<monday>]               the digest's email text, numbers filled in by the helper
//   emailed <id>                    after the owner OK'd the email card and it went out
export function cli(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === "build") { const b = save(current()); return out({ ok: true, saved: true, asOf: b.l.asOf, sources: b.l.sources.map((s) => s.kind ? `${s.name}: ${s.kind}, ${s.counted} of ${s.rows} rows counted, ${s.from || ""} to ${s.to || ""}${leftWords(s.left) ? ". Left out: " + leftWords(s.left) : ""}` : `${s.name}: not read`), problems: b.problems }); }
  const b = build(current()), l = b.l;
  if (cmd === "show") {
    return out({ ok: true, today: today(), example: isExample(l), asOf: l.asOf, company: l.company, hero: l.hero && { revenue: [l.hero.cur, l.hero.prev, l.hero.pct], driver: l.hero.driver }, numbers: brief(l),
      recon: l.recon && { id: l.recon.id, diff: l.recon.diff, off: l.recon.off, explained: !!l.recon.explained }, goals: l.goalsView, notes: l.notesView.map((n) => ({ id: n.id, metric: n.metric, seg: n.seg, state: n.state, text: n.text })),
      digests: l.digestsView.map((d) => ({ id: d.id, week: d.week, status: d.status, decisionBy: d.decisionBy })), problems: b.problems,
      note: (isExample(l) ? "These numbers are the made-up example. Run own first: it drops every example item, then build from the person's own exports only. " : "") + "Goals set by hand, a mismatch marked explained, a decision edited by hand and a digest in the chat are the owner's. The helper keeps them." });
  }
  // The first real run: every example item goes, so the page never mixes the example with the person's own.
  if (cmd === "own") {
    const name = line(rest.join(" ").replace(/\[DEMO\]/g, ""), 80);
    if (!isExample(current())) {
      // Nothing to drop. A business name given here is kept when there is none yet (a cabinet that never had the example).
      const cur = state(current());
      if (name && !cur.company) { cur.company = name; save(cur); return out({ ok: true, saved: true, note: "The numbers are already the person's own. Nothing was dropped. The business name is saved." }); }
      return out({ ok: true, saved: false, note: "The numbers are already the person's own. Nothing was dropped." });
    }
    const b2 = save(EMPTY(name));
    return out({ ok: true, saved: true, asOf: b2.l.asOf, note: "Every example item is gone, and the example's files are no longer read. Save only the person's own exports in exports/, then run build." });
  }
  if (cmd === "numbers") return out({ ok: true, asOf: l.asOf, numbers: brief(l) });
  if (cmd === "why") {
    const [m, p, sp, seg] = rest, x = l.metrics[m];
    if (!x) return fail("No number " + m + ". One of " + METRICS.map((z) => z.id).join(", "));
    const P = x.periods[p || "week"]; if (!P) return fail("The period is week or month.");
    const s = (P.split[sp] || []).find((z) => z.id === seg); if (!s) return fail(`No segment "${seg}" in ${sp}. Segments: ${(P.split[sp] || []).map((z) => z.id).join(", ") || "none"}`);
    return out({ ok: true, metric: m, period: p, split: sp, seg, cur: s.cur, prev: s.prev, rows: s.rows.map((id) => ({ file: l.rows[id].f, n: l.rows[id].n, raw: l.rows[id].raw })), count: s.count, countBefore: s.countBefore });
  }
  if (cmd === "row") { const raw = lineOf(rest[0], +rest[1]); return raw == null ? fail(`"${rest[0]}" has no line ${rest[1]}. Run build to see the files`) : out({ ok: true, file: rest[0], n: +rest[1], raw }); }
  if (cmd === "check" || cmd === "save") {
    const inc = json(rest[0], cmd + " @x.json, shaped { notes, goals, digest }"); if (!inc) return;
    const m = merge(current(), inc);
    if (m.refused.length) return fail("Nothing was saved.", { problems: m.refused });
    if (cmd === "save") save(m.given);
    return out({ ok: true, saved: cmd === "save", kept: m.kept });
  }
  if (cmd === "digest") {
    const d = rest[0] ? l.digestsView.find((x) => x.week === rest[0] || x.id === rest[0]) : l.digestsView[0];
    return d ? out({ ok: true, id: d.id, status: d.status, text: d.body }) : fail("No digest yet. Draft one with save @digest.json.");
  }
  if (cmd === "emailed") {
    const cur = state(current()), d = cur.digests.find((x) => x.id === rest[0]);
    if (!d) return fail("No digest has the id " + rest[0] + ". Run show to see the ids.");
    if (d.status !== "asked") return fail("Only a digest the owner asked for by email, and OK'd in the chat, is marked emailed.");
    Object.assign(d, { status: "sent", sentOn: new Date().toISOString() });
    save(cur);
    return out({ ok: true, saved: true, digest: d.id });
  }
  fail(USAGE);
}
