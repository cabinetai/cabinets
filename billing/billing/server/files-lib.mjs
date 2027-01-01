// What was dropped in incoming/, and what became of each file. A file is dealt with when something on the list was read
// from it, or when it was set aside with a reason. So no file is passed over without a word.
import fs from "node:fs";
import path from "node:path";

// An export or a calendar is dropped again under the same name, so these are done only for the size they had.
const AGAIN = /\.(csv|tsv|ics)$/i;
const key = (rel) => rel.normalize("NFC").toLowerCase();
const PICTURE = /\.(jpe?g|png|webp|heic|gif|tiff?|pdf)$/i, WORDS = /\.(txt|md)$/i;
const stem = (rel) => rel.replace(/\.[^./]+$/, "");
const store = (root) => path.join(root, "billing", "data", "files.json");
const done = (root) => { try { const v = JSON.parse(fs.readFileSync(store(root), "utf8")); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; } };

/** Every file in incoming/, without hidden ones and the folder's own note. A linked folder is not followed. */
export function dropped(root) {
  const out = [];
  const walk = (dir, deep) => {
    let list = []; try { list = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      const rel = `${dir}/${e.name}`;
      if (/^[.~]/.test(e.name) || rel === "incoming/index.md") continue;
      if (e.isDirectory()) { if (deep < 6) walk(rel, deep + 1); } else if (e.isFile()) out.push(rel);
    }
  };
  walk("incoming", 0);
  return out.sort();
}

const sizeOf = (root, rel) => { try { return fs.statSync(path.join(root, rel)).size; } catch { return -1; } };
/** The files nothing was recorded from and nobody set aside. A photo and the words read from it are one. An export that
 *  waits for the owner's answer on the page is not here: nobody else can deal with it. */
export function unread(root, l) {
  const all = dropped(root), marks = done(root), used = new Set(), use = (p) => { if (p && !AGAIN.test(p)) used.add(key(String(p))); };
  const pictures = new Set(all.filter((f) => PICTURE.test(f)).map((f) => stem(key(f))));
  for (const x of [].concat(l.invoices || [], l.bills || [], l.receipts || [])) { use(x.path); use(x.ref); }
  for (const j of l.jobs || []) { use(j.photo); use(j.price && j.price.path); use(j.said && j.said.path); }
  return all.filter((rel) => {
    const k = key(rel), m = marks[k];
    if (AGAIN.test(rel)) return !m || m.size !== sizeOf(root, rel);
    // The words beside a picture go with the picture.
    if (WORDS.test(k) && pictures.has(stem(k))) return false;
    return !m && !used.has(k) && !(PICTURE.test(k) && (used.has(stem(k) + ".txt") || used.has(stem(k) + ".md")));
  });
}

/**
 * What is not in the sums yet, for the page to say next to the total: { path, state, why, eg }. state is "new" (nobody
 * read it), "currency" or "dates" (an export that waits for the owner's answer) or "missing" (read, but something in it
 * could not be counted).
 */
export function notCounted(root, l) {
  const marks = done(root), left = unread(root, l), isNew = new Set(left), out = [];
  for (const rel of dropped(root)) {
    const m = marks[key(rel)];
    if (isNew.has(rel)) out.push({ path: rel, state: "new" });
    else if (m && (m.wait || m.missing)) out.push({ path: rel, state: m.wait || "missing", why: m.why, ...(m.eg ? { eg: m.eg } : {}) });
  }
  return out;
}
/** The exports that wait for the owner to say the currency or the order of the dates, as they were when they were read. */
export function waiting(root) {
  const marks = done(root);
  return dropped(root).filter((rel) => { const m = marks[key(rel)]; return m && m.wait && m.size === sizeOf(root, rel); });
}

/** Sets files aside, each with what it was. `missing`: money in it could not be counted. `wait`: what the owner has to say first. */
export function setAside(root, list, now) {
  const marks = done(root), all = new Map(dropped(root).map((rel) => [key(rel), rel])), problems = [], notes = [];
  for (const x of list) {
    const rel = all.get(key(path.posix.normalize(String((x && x.path) || "")))), why = String((x && x.why) || "").replace(/\s+/g, " ").trim().slice(0, 160);
    if (!rel) { problems.push(`there is no file ${(x && x.path) || "?"} in incoming`); continue; }
    if (!why) { problems.push(`${rel}: say in a few words what it is`); continue; }
    marks[key(rel)] = { why, on: now, size: sizeOf(root, rel), ...(x.missing === true ? { missing: true } : {}), ...(x.wait ? { wait: x.wait } : {}), ...(x.eg ? { eg: x.eg } : {}) }; notes.push(`${rel}: ${why}`);
  }
  if (notes.length) { fs.mkdirSync(path.dirname(store(root)), { recursive: true }); const tmp = `${store(root)}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(marks, null, 1)); fs.renameSync(tmp, store(root)); }
  return { notes, problems };
}

/** The entries of the calendar files in incoming/: { title, from, to, cancelled, repeats, utc }. */
export function calendar(root) {
  const out = [], day = (v) => { const m = /(\d{4})(\d\d)(\d\d)/.exec(v || ""); return m ? `${m[1]}-${m[2]}-${m[3]}` : null; };
  for (const rel of dropped(root).filter((f) => /\.ics$/i.test(f))) {
    let text = ""; try { text = fs.readFileSync(path.join(root, rel), "utf8").replace(/\r?\n[ \t]/g, ""); } catch { continue; }
    for (const block of text.split(/^BEGIN:VEVENT\s*$/m).slice(1)) {
      const lines = block.split(/^END:VEVENT/m)[0].split(/\r?\n/), get = (n) => { const s = lines.find((x) => new RegExp(`^${n}[;:]`).test(x)); return s ? s.replace(/^(?:"[^"]*"|[^":])*:/, "") : ""; };
      const starts = get("DTSTART"), ends = get("DTEND"), from = day(starts); if (!from) continue;
      let to = day(ends) || from;
      // An all-day entry ends on the morning after its last day.
      if (/^\d{8}$/.test(ends.trim()) && to > from) to = new Date(Date.parse(to) - 86400000).toISOString().slice(0, 10);
      out.push({ title: get("SUMMARY").replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim(), from, to, cancelled: /^CANCELLED/i.test(get("STATUS")), repeats: !!get("RRULE"), utc: /Z\s*$/.test(starts) });
    }
  }
  return out.sort((a, b) => a.from.localeCompare(b.from));
}
