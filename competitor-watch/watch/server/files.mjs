// The words in a file the owner added on Your company: a price list, a deck, a one-pager. The numbers read from it are
// quoted from these words. null means they could not be read out here (a scan, a PDF with its own letters): then
// Competitor Scout opens the file itself and hands the words in with `words`.
import zlib from "node:zlib";

export const FILE_TYPES = /\.(pdf|docx|pptx|xlsx|csv|txt|md)$/i;
const unxml = (t) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, "&");
const MOST = 40 * 1024 * 1024; // one part of an Office file, opened

// The parts of a zip (every Office file is one) whose name fits, in the order of their numbers.
function unzip(buf, want) {
  const out = [], end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])); if (end < 0) return out;
  let p = buf.readUInt32LE(end + 16); const n = buf.readUInt16LE(end + 10);
  for (let i = 0; i < n && buf.readUInt32LE(p) === 0x02014b50; i++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nl = buf.readUInt16LE(p + 28), at = buf.readUInt32LE(p + 42), name = buf.toString("utf8", p + 46, p + 46 + nl);
    if (want.test(name)) {
      const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28), raw = buf.subarray(start, start + size);
      out.push([name, (method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: MOST }) : raw).toString("utf8")]);
    }
    p += 46 + nl + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  const no = (s) => +(/(\d+)\.xml$/.exec(s) || [0, 0])[1];
  return out.sort((a, b) => no(a[0]) - no(b[0]));
}
const texts = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`, "g"))].map((m) => unxml(m[1])).join("");
const paragraphs = (xml, p, t) => xml.split(`</${p}>`).map((x) => texts(x, t)).join("\n");
// Each tab under its own name, so a tab of old prices is not read as today's, and an empty cell keeps its place.
function sheets(buf) {
  const part = (re) => (unzip(buf, re)[0] || [0, ""])[1], attr = (t, a) => unxml((new RegExp(`\\s${a}="([^"]*)"`).exec(t) || [0, ""])[1]);
  const shared = part(/^xl\/sharedStrings\.xml$/).split("</si>").map((s) => texts(s, "t"));
  const files = new Map((part(/^xl\/_rels\/workbook\.xml\.rels$/).match(/<Relationship\s[^>]*>/g) || []).map((t) => [attr(t, "Id"), attr(t, "Target").replace(/^\/?(xl\/)?/, "xl/")]));
  const tabs = new Map((part(/^xl\/workbook\.xml$/).match(/<sheet\s[^>]*>/g) || []).map((t) => [files.get(attr(t, "r:id")), attr(t, "name") + (/hidden/i.test(attr(t, "state")) ? " (hidden)" : "")]));
  // A cell keeps a bare number, its look is kept apart: the sign of its money, a percent, or a date.
  const styles = part(/^xl\/styles\.xml$/), codes = new Map((styles.match(/<numFmt\s[^>]*>/g) || []).map((t) => [attr(t, "numFmtId"), attr(t, "formatCode")]));
  const looks = ((/<cellXfs[\s\S]*?<\/cellXfs>/.exec(styles) || [""])[0].match(/<xf\s[^>]*>/g) || []).map((t) => { const id = attr(t, "numFmtId"); return codes.get(id) || (/^(9|10)$/.test(id) ? "0%" : /^(1[4-7]|22)$/.test(id) ? "yyyy" : ""); });
  const shown = (a, v) => {
    const f = looks[+(/\ss="(\d+)"/.exec(a) || [0, -1])[1]] || "", n = Number(v), sign = (/\p{Sc}/u.exec(f) || [])[0]; if (!f || !v || !Number.isFinite(n)) return v;
    if (sign) return sign + (Number.isInteger(n) ? n : n.toFixed(2)); if (/%/.test(f)) return +(n * 100).toFixed(2) + "%";
    return /yy|mmm|d\W?m|m\W?d/i.test(f.replace(/"[^"]*"|\[[^\]]*\]/g, "")) && n > 20000 && n < 80000 ? new Date(Math.round((n - 25569) * 864e5)).toISOString().slice(0, 10) : v;
  };
  const column = (a) => [...(/\sr="([A-Z]+)/.exec(a) || [0, ""])[1]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
  return unzip(buf, /^xl\/worksheets\/sheet\d+\.xml$/).map(([name, xml]) => (tabs.get(name) ? `Tab: ${tabs.get(name)}\n` : "") + xml.split("</row>").map((row) => {
    const cells = [];
    for (const [, a, v] of row.matchAll(/<c\b([^>]*[^>\/])>([\s\S]*?)<\/c>/g)) { const at = column(a), t = /t="s"/.test(a) ? shared[+texts(v, "v")] || "" : /\st="(?!n")/.test(a) ? texts(v, "v") || texts(v, "t") : shown(a, texts(v, "v")); if (t.trim()) cells[at >= 0 && at < 200 ? at : cells.length] = t.trim(); }
    return Array.from(cells, (x) => x || "").join(" | ").replace(/^[\s|]+/, "");
  }).join("\n")).join("\n");
}
// A PDF's text when its pages hold plain strings. Many do not: then null.
function pdf(buf) {
  const s = buf.toString("latin1"), lines = []; let i = 0;
  const unesc = (t) => t.replace(/\\([nrtbf()\\]|[0-7]{1,3}|\r?\n)/g, (m, c) => c === "n" ? "\n" : c === "t" ? " " : /^[0-7]/.test(c) ? String.fromCharCode(parseInt(c, 8)) : /^[rbf\r\n]/.test(c) ? "" : c);
  while ((i = s.indexOf("stream", i)) >= 0) {
    const dict = s.slice(Math.max(0, s.lastIndexOf("<<", i)), i), start = i + (s[i + 6] === "\r" ? 8 : 7), end = s.indexOf("endstream", start); if (end < 0) break;
    i = end + 9; if (/\/Subtype\s*\/Image|\/FontFile|\/Length1/.test(dict)) continue;
    let body = buf.subarray(start, end);
    if (/\/FlateDecode/.test(dict)) { try { body = zlib.inflateSync(body, { finishFlush: zlib.constants.Z_SYNC_FLUSH, maxOutputLength: MOST }); } catch { continue; } } else if (/\/Filter/.test(dict)) continue;
    const c = body.toString("latin1"); if (!/\bBT\b/.test(c)) continue;
    let cur = "", m; const re = /\((?:\\[\s\S]|[^\\()])*\)\s*(?:Tj|'|")|\[((?:\((?:\\[\s\S]|[^\\()])*\)|[^\]()])*)\]\s*TJ|\bT\*|-?[\d.]+\s+-?[\d.]+\s+T[dD]\b|\bET\b|<[0-9a-fA-F\s]+>\s*Tj/g;
    while ((m = re.exec(c))) {
      const t = m[0]; if (t[0] === "<" || (t[0] === "[" && /<[0-9a-fA-F]{4,}>/.test(m[1]))) return null; // letters in the font's own code
      if (t[0] === "[") cur += [...m[1].matchAll(/\(((?:\\[\s\S]|[^\\()])*)\)|(-?\d+(?:\.\d+)?)/g)].map((x) => x[1] != null ? unesc(x[1]) : +x[2] < -200 ? " " : "").join("");
      else if (t[0] === "(") cur += unesc(t.slice(1, t.lastIndexOf(")"))) + (/['"]$/.test(t) ? "\n" : "");
      else { lines.push(cur); cur = ""; }
    }
    lines.push(cur);
  }
  const text = lines.join("\n");
  return /[\x00-\x08\x0e-\x1f\x7f-\x9f]/.test(text) ? null : text;
}

// A list saved by Excel on Windows is not UTF-8: read as such, its £ and € would be lost.
function plainText(buf) { try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { return new TextDecoder("windows-1252").decode(buf); } }

export function wordsIn(name, buf) {
  let t = null;
  try {
    if (/\.pdf$/i.test(name)) t = pdf(buf);
    else if (/\.docx$/i.test(name)) t = unzip(buf, /^word\/document\.xml$/).map(([, x]) => paragraphs(x, "w:p", "w:t")).join("\n");
    else if (/\.pptx$/i.test(name)) t = unzip(buf, /^ppt\/slides\/slide\d+\.xml$/).map(([, x]) => paragraphs(x, "a:p", "a:t")).join("\n");
    else if (/\.xlsx$/i.test(name)) t = sheets(buf);
    else if (!buf.includes(0)) t = plainText(buf);
  } catch { return null; }
  t = (t || "").split(/\r?\n/).map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n").slice(0, 400000);
  return (t.match(/[\p{L}\p{N}]/gu) || []).length > 10 ? t : null;
}
