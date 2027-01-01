// A plain Word file, made here so it needs nothing installed: a name, headings, bullets. Any hiring system can read it.
//   docx([{ t: "text", s: "Title" | "Contact" | "Heading1" | "Heading2" | "ListBullet" | "Normal" }]) gives the file's bytes
const TABLE = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = ~0; for (const x of b) c = TABLE[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0; };
/** A zip with its files stored as they are. */
function zip(files) {
  const parts = [], dir = []; let at = 0;
  for (const [name, text] of files) {
    const n = Buffer.from(name), d = Buffer.from(text), h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(0x21, 8); h.writeUInt32LE(crc(d), 10); h.writeUInt32LE(d.length, 14); h.writeUInt32LE(d.length, 18); h.writeUInt16LE(n.length, 22);
    parts.push(Buffer.from("PK\x03\x04"), h, n, d);
    const c = Buffer.alloc(14); c.writeUInt32LE(at, 10); dir.push(Buffer.from("PK\x01\x02\x14\x00"), h, c, n);
    at += 30 + n.length + d.length;
  }
  const d = Buffer.concat(dir), e = Buffer.alloc(18); e.writeUInt16LE(files.length, 4); e.writeUInt16LE(files.length, 6); e.writeUInt32LE(d.length, 8); e.writeUInt32LE(at, 12);
  return Buffer.concat([...parts, d, Buffer.from("PK\x05\x06"), e]);
}
const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"', R = "http://schemas.openxmlformats.org/", T = "application/vnd.openxmlformats-officedocument.wordprocessingml.";
const esc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const RTL = /[\u0590-\u08ff\ufb1d-\ufefc]/;
const style = (id, name, size, before, after, more = "", bold = false) => `<w:style w:type="paragraph" w:styleId="${id}"><w:name w:val="${name}"/>${id === "Normal" ? "" : '<w:basedOn w:val="Normal"/>'}<w:pPr>${/^Heading/.test(id) ? "<w:keepNext/>" : ""}${more}<w:spacing w:before="${before}" w:after="${after}"/>${/^Heading/.test(id) ? `<w:outlineLvl w:val="${id.slice(-1) - 1}"/>` : ""}</w:pPr><w:rPr>${bold ? "<w:b/><w:bCs/>" : ""}<w:sz w:val="${size}"/><w:szCs w:val="${size}"/></w:rPr></w:style>`;
export function docx(lines) {
  const p = ({ t, s }) => { const r = RTL.test(t); return `<w:p><w:pPr><w:pStyle w:val="${s}"/>${r ? "<w:bidi/>" : ""}</w:pPr><w:r>${r ? "<w:rPr><w:rtl/></w:rPr>" : ""}<w:t xml:space="preserve">${esc(t)}</w:t></w:r></w:p>`; };
  return zip([
    ["[Content_Types].xml", `${X}<Types xmlns="${R}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="${T}document.main+xml"/><Override PartName="/word/styles.xml" ContentType="${T}styles+xml"/><Override PartName="/word/numbering.xml" ContentType="${T}numbering+xml"/></Types>`],
    ["_rels/.rels", `${X}<Relationships xmlns="${R}package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
    ["word/_rels/document.xml.rels", `${X}<Relationships xmlns="${R}package/2006/relationships"><Relationship Id="rId1" Type="${R}officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="${R}officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>`],
    ["word/styles.xml", `${X}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/></w:rPr></w:rPrDefault></w:docDefaults>${style("Normal", "Normal", 22, 0, 60)}${style("Title", "Title", 40, 0, 40, "", true)}${style("Contact", "Contact", 22, 0, 40)}${style("Heading1", "heading 1", 26, 280, 80, "", true)}${style("Heading2", "heading 2", 22, 140, 40, "", true)}${style("ListBullet", "List Bullet", 22, 0, 40, '<w:numPr><w:numId w:val="1"/></w:numPr>')}</w:styles>`],
    ["word/numbering.xml", `${X}<w:numbering ${W}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="260"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`],
    ["word/document.xml", `${X}<w:document ${W}><w:body>${lines.map(p).join("")}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1080" w:right="1080" w:bottom="1080" w:left="1080" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`],
  ]);
}
