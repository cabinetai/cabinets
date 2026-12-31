// Reads a CV as it arrives: a PDF, a Word or LibreOffice file, plain text, or a picture of one. Gives back its words and
// its links, also the ones hidden behind a word such as "Portfolio". Nothing is fetched and no link is ever opened.
// Everything it needs stays inside server/: Cabinet runs a copy of this folder alone.
// PDFs are read with pdf.js (server/vendor/pdfjs, Mozilla, Apache 2.0), which the page also draws them with.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const C = createRequire(import.meta.url)("./core.js");
const here = path.dirname(fileURLToPath(import.meta.url));
export const MAX_FILE = 15 * 1024 * 1024;
const MAX_PART = 30 * 1024 * 1024, MAX_PAGES = 30;
/** What the page can show and the assistant can look at. */
export const EXT = ["pdf", "docx", "doc", "odt", "rtf", "txt", "jpg", "png", "webp"];

/** What the file really is, from its first bytes: a web page saved as "cv.pdf" is not a CV. */
export function kindOf(buf, name = "") {
  const head = buf.subarray(0, 1024).toString("latin1"), ext = path.extname(name).slice(1).toLowerCase();
  if (head.includes("%PDF-")) return "pdf";
  if (head.startsWith("PK\x03\x04")) { try { const z = unzip(buf); return z("word/document.xml") ? "docx" : z("content.xml") && ext !== "ods" && ext !== "odp" ? "odt" : null; } catch { return null; } }
  if (head.startsWith("\xd0\xcf\x11\xe0")) return "doc";
  if (head.startsWith("{\\rtf")) return "rtf";
  if (head.startsWith("\xff\xd8\xff")) return "jpg";
  if (head.startsWith("\x89PNG")) return "png";
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WEBP") return "webp";
  if (/^\s*(<!doctype html|<html)/i.test(head)) return null;
  return ["txt", "md", ""].includes(ext) && !buf.subarray(0, 4096).includes(0) ? "txt" : null;
}

/** A reader for one zip file: name in, bytes out (null when it is not there). */
function unzip(buf) {
  let end = buf.length - 22; while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a zip");
  const at = new Map(); let p = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0 && buf.readUInt32LE(p) === 0x02014b50; n--) {
    const len = buf.readUInt16LE(p + 28);
    at.set(buf.toString("utf8", p + 46, p + 46 + len), { how: buf.readUInt16LE(p + 10), size: buf.readUInt32LE(p + 20), from: buf.readUInt32LE(p + 42) });
    p += 46 + len + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  const read = (name) => {
    const e = at.get(name); if (!e) return null;
    const s = e.from + 30 + buf.readUInt16LE(e.from + 26) + buf.readUInt16LE(e.from + 28), raw = buf.subarray(s, s + e.size);
    return (e.how === 0 ? raw : zlib.inflateRawSync(raw, { maxOutputLength: MAX_PART })).toString("utf8");
  };
  read.names = [...at.keys()];
  return read;
}
const plain = (s) => s.replace(/<[^<>]+>/g, "").replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const tidy = (s) => s.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b\ufeff]/g, "").replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/[ \t]{3,}/g, "  ").replace(/\n{3,}/g, "\n\n").trim();

/** Every <tag>...</tag> of one kind, changed by f(its opening tag, what is inside). It walks the text once from start to
    end, so a file made to keep a search busy for hours costs no more than any other. */
function spans(x, tag, f) {
  const open = `<${tag}`, close = `</${tag}>`; let out = "", at = 0;
  for (let a = x.indexOf(open); a >= 0;) {
    const e = x.indexOf(">", a); if (e < 0) break;
    if (/[\w:-]/.test(x[a + open.length]) || x[e - 1] === "/") { a = x.indexOf(open, e); continue; } // another tag, or an empty one
    const b = x.indexOf(close, e); if (b < 0) break;
    out += x.slice(at, a) + f(x.slice(a, e + 1), x.slice(e + 1, b)); at = b + close.length; a = x.indexOf(open, at);
  }
  return out + x.slice(at);
}
const none = () => "";
function docx(buf) {
  const z = unzip(buf), links = [], out = [], parts = z.names.filter((n) => /^word\/header\d*\.xml$/.test(n)).sort().concat("word/document.xml", z.names.filter((n) => /^word\/(footer\d*|footnotes)\.xml$/.test(n)).sort());
  for (const part of parts) {
    const rels = {}, r = z(part.replace("word/", "word/_rels/") + ".rels") || "";
    for (const m of r.matchAll(/<Relationship\b[^<>]*>/g)) { const id = /\bId="([^"]+)"/.exec(m[0]), to = /\bTarget="([^"]+)"/.exec(m[0]); if (id && to && /hyperlink"/.test(m[0])) rels[id[1]] = plain(to[1]); }
    // A text box is written twice, once for old versions of Word; words that were deleted or are field codes are not text.
    let x = spans(spans(z(part) || "", "mc:Fallback", none), "w:del", none);
    spans(x, "w:hyperlink", (t, inside) => { const id = /\br:id="([^"]+)"/.exec(t); if (id && rels[id[1]]) links.push({ url: rels[id[1]], label: plain(inside) }); return ""; });
    for (const m of x.matchAll(/HYPERLINK\s{1,9}(?:"|&quot;)((?:(?!&quot;)[^"<]){1,600})(?:"|&quot;)([\s\S]{0,4000}?)fldCharType="end"/g)) links.push({ url: plain(m[1]), label: plain(spans(m[2], "w:instrText", none) + ">").replace(/^[^>]*>|>$/g, "") });
    x = spans(x, "w:instrText", none).replace(/<w:p\b[^<>]*>(?:(?!<w:p\b|<\/w:p>)[\s\S])*?<w:numPr>/g, "$&\u0001").replace(/<w:tab\/>|<w:tab [^<>]*\/>(?!\s*<\/w:tabs>|\s*<w:tab )/g, "\t").replace(/<w:(br|cr)\b[^<>]*\/>/g, "\n").replace(/<\/w:p>\s*<\/w:tc>/g, "\t</w:tc>").replace(/<\/w:(p|tr)>/g, "\n").replace(/\s*\n\s*(?=<)/g, "\n");
    x = spans(x, "w:tabs", none);
    out.push(plain(x).replace(/^[\t ]*\u0001/gm, "- ").replace(/\u0001/g, ""));
  }
  return { text: out.join("\n"), links };
}
function odt(buf) {
  const x = unzip(buf)("content.xml").replace(/^[\s\S]*?<office:body>/, ""), links = []; spans(x, "text:a", (t, inside) => { const to = /xlink:href="([^"]+)"/.exec(t); if (to) links.push({ url: plain(to[1]), label: plain(inside) }); return ""; });
  return { text: plain(x.replace(/<text:list-item>/g, "- ").replace(/<text:(tab|s)\b[^<>]*\/>/g, " ").replace(/<text:line-break\/>/g, "\n").replace(/<\/text:(p|h)>/g, "\n")), links };
}
/** The whole words of one run of text that lie between two places on the line. */
function under(t, x1, x2) {
  const per = t.width / (t.str.length || 1), from = (x1 - t.transform[4]) / per, to = (x2 - t.transform[4]) / per;
  return [...t.str.matchAll(/\S+/g)].filter((w) => { const mid = w.index + w[0].length / 2; return mid > from && mid < to; }).map((w) => w[0]).join(" ");
}
async function pdf(buf) {
  // pdf.js warns that it cannot draw here. Only the page draws; the words and links need no canvas.
  const warn = console.warn; console.warn = () => {};
  let lib; try { lib = await import("./vendor/pdfjs/pdf.min.js"); } finally { console.warn = warn; }
  lib.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdfjs/pdf.worker.min.js", import.meta.url).href;
  const doc = await lib.getDocument({ data: new Uint8Array(buf), verbosity: 0, useSystemFonts: false, disableFontFace: true, isEvalSupported: false, stopAtErrors: false }).promise;
  const pages = [], links = [];
  try {
    for (let i = 1; i <= Math.min(doc.numPages, MAX_PAGES); i++) {
      const page = await doc.getPage(i), items = (await page.getTextContent()).items.filter((t) => typeof t.str === "string");
      pages.push(items.map((t) => t.str + (t.hasEOL ? "\n" : "")).join(""));
      for (const a of await page.getAnnotations()) {
        if (a.subtype !== "Link" || !(a.url || a.unsafeUrl)) continue;
        const [x1, y1, x2, y2] = a.rect, on = items.filter((t) => t.str.trim() && t.transform[5] >= y1 - 3 && t.transform[5] <= y2 && t.transform[4] < x2 - 1 && t.transform[4] + t.width > x1 + 1);
        // Only the words under the link: one run of text can hold a whole line of them.
        links.push({ url: a.url || a.unsafeUrl, label: on.map((t) => under(t, x1, x2)).filter(Boolean).join(" ").trim() });
      }
    }
    return { text: pages.join("\n\n"), links, pages: doc.numPages };
  } finally { await doc.loadingTask.destroy(); }
}
/** Old Word and rich text: macOS reads them itself. Elsewhere the person is asked for a PDF or a newer Word file. */
function old(buf, ext) {
  const f = path.join(os.tmpdir(), `hiring-cv-${process.pid}-${Date.now()}.${ext}`);
  try { fs.writeFileSync(f, buf, { mode: 0o600 }); return { text: execFileSync("/usr/bin/textutil", ["-convert", "txt", "-stdout", f], { encoding: "utf8", timeout: 20000, maxBuffer: MAX_PART }), links: [buf.toString("latin1"), buf.toString("utf16le"), buf.subarray(1).toString("utf16le")].flatMap((t) => [...t.matchAll(/HYPERLINK\s+"(https?:[^"]+)"/g)]).map((m) => ({ url: m[1], label: "" })) }; } catch { return { text: "", links: [] }; } finally { fs.rmSync(f, { force: true }); }
}

export const sumOf = (buf) => createHash("sha256").update(buf).digest("hex").slice(0, 16);
/** What a file is called in a command: its name can hold anything, and is never typed there. */
export const codeOf = (rel) => createHash("sha256").update(rel).digest("hex").slice(0, 8);
/** The files in incoming/, and the CVs in a Drive or Dropbox folder linked to this cabinet, that nobody's CV is a copy of,
    whatever they are called. */
export function unreadFiles(root, l) {
  const sums = new Set((l.candidates || []).map((c) => c.cv && c.cv.sum).concat((l.deleted || []).map((x) => x.sum))), notes = (l.candidates || []).map((c) => { try { return fs.readFileSync(path.join(root, c.file || ""), "utf8"); } catch { return ""; } });
  const walk = (d, deep) => { try { return fs.readdirSync(d, { withFileTypes: true }).filter((e) => !e.name.startsWith(".")).flatMap((e) => (e.isDirectory() ? (deep ? walk(path.join(d, e.name), deep - 1) : []) : e.isFile() ? [path.join(d, e.name)] : [])); } catch { return []; } };
  // Cabinet links a connected folder into the cabinet's own folder. It may hold anything, so only files that can be a CV count.
  let linked = []; try { linked = fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isSymbolicLink() && !e.name.startsWith(".")).map((e) => path.join(root, e.name)).filter((d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } }); } catch { /* none */ }
  const docs = linked.flatMap((d) => walk(d, 1)).filter((f) => EXT.concat("jpeg").includes(path.extname(f).slice(1).toLowerCase())).slice(0, 200);
  return walk(path.join(root, "incoming"), 2).concat(docs).filter((f) => { try { const rel = path.relative(root, f).split(path.sep).join("/"); return fs.statSync(f).size > MAX_FILE || !(sums.has(sumOf(fs.readFileSync(f))) || notes.some((n) => n.split("\n").includes(`source: ${rel}`))); } catch { return false; } }).map((f) => path.relative(root, f).split(path.sep).join("/"));
}
/** Keeps the document in candidates/cv/ and its words in candidates/<id>.md. Returns { cv, file, text } or { error }. */
export async function keepCv(root, id, buf, name, source) {
  const r = await readCv(buf, name); if (r.error) return r;
  const dir = path.join(root, "candidates", "cv"), file = `candidates/cv/${id}.${r.kind}`, note = `candidates/${id}.md`, md = path.join(root, note);
  fs.mkdirSync(dir, { recursive: true });
  for (const k of EXT) if (k !== r.kind) fs.rmSync(path.join(dir, `${id}.${k}`), { force: true }); // a newer CV replaces the old one
  fs.writeFileSync(path.join(root, file), buf);
  const words = r.text || "(This CV is a picture. Its words are not written out yet.)";
  let was = ""; try { was = fs.readFileSync(md, "utf8").replace(/\r\n/g, "\n"); } catch { /* the first one */ }
  const cut = was.search(/^## CV[ \t]*$/m), before = (cut < 0 ? was : was.slice(0, cut)).trim();
  fs.writeFileSync(md, `${before || `---\nsource: ${String(source || name).replace(/[\r\n]+/g, " ")}\n---`}\n\n## CV\n\n${words}\n`);
  return { file: note, text: r.text, cv: { file, name: path.basename(name).replace(/[\u0000-\u001f]/g, "").slice(0, 120), kind: r.kind, sum: sumOf(buf), ...(r.pages ? { pages: r.pages } : {}), ...(r.links.length ? { links: r.links } : {}), ...(r.text ? {} : { picture: true }) } };
}

/** { kind, text, links, pages } or { error } in plain words. No text means it is a picture: someone has to look at it. */
export async function readCv(buf, name = "") {
  if (!buf.length) return { error: "That file is empty." };
  if (buf.length > MAX_FILE) return { error: "That file is larger than 15 MB." };
  const kind = kindOf(buf, name);
  if (!kind) return { error: "That file is not a resume Hiring can open. Use a PDF, a Word file or a picture." };
  let r = { text: "", links: [] };
  try { r = kind === "pdf" ? await pdf(buf) : kind === "docx" ? docx(buf) : kind === "odt" ? odt(buf) : kind === "txt" ? { text: buf.toString("utf8"), links: [] } : ["doc", "rtf"].includes(kind) ? old(buf, kind) : r; } catch (e) {
    // Its own reader missing or failing to start is not the file's fault.
    if (e && (["ERR_MODULE_NOT_FOUND", "ERR_CABINET_OUTSIDE_APP"].includes(e.code) || /worker failed/i.test(e.message || ""))) { console.error("Hiring CV reader:", e); return { error: "Hiring could not open PDFs just now. The file itself may be fine." }; }
    return { error: /password/i.test(`${e && e.name} ${e && e.message}`) ? "That PDF is locked with a password. Ask for one without it." : "That file is damaged and could not be read. Ask for it again." };
  }
  const text = tidy(r.text);
  return { kind, text, links: C.cvLinks(text, r.links), ...(r.pages ? { pages: r.pages } : {}) };
}
