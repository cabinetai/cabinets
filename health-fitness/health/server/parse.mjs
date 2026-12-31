// Reads the exports a person gets from their own phone and apps, in the shapes those apps write today:
//   - Apple Health: export.zip from the Health app (Export All Health Data), with apple_health_export/export.xml
//     inside, or that export.xml on its own. Steps, sleep, resting heart rate, active and resting energy, and workouts.
//   - Strava: activities.csv from the account archive, on its own or inside the archive's zip, with each activity's calories.
// A whole archive also holds the recording of each run (GPX or FIT): from it come the times mile by mile.
// It only reads. A file that is not one of these, or is damaged or cut off, is refused in plain words: it never
// throws anything else at the page. Nothing here reaches the network.
import fs from "node:fs";
import zlib from "node:zlib";
import crypto from "node:crypto";
import { StringDecoder } from "node:string_decoder";
import { Readable } from "node:stream";

class Refusal extends Error { constructor(message) { super(message); this.refusal = true; } }
const no = (m) => { throw new Refusal(m); };
const NOT_EXPORT = "This is not an Apple Health or Strava export. Pick the export from the Health app, or the activities file from your Strava archive.";
/** Strava writes the names of its columns in the language of the account. */
const OTHER = /^\W*\S*(?:Aktivit|Activit(?!y)|Actividad|Attivit|Atividade)/i, LANGUAGE = "This Strava file is in a language this page cannot read yet. In Strava, set the language to English, ask for the archive again, and add the new file.";
const DAMAGED = "This zip file is damaged. Export it again and add the new file.";
const CUT_OFF = "This export looks cut off before its end. Export it again and add the new file.";

const DAY = /^\d{4}-\d\d-\d\d$/;
const isDay = (d) => { if (!DAY.test(d || "")) return false; const t = new Date(d + "T12:00:00Z"); return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d; };

/* ── Kinds of workout, as each app names them ── */
const APPLE = {
  Running: "run", Walking: "walk", Cycling: "ride", HandCycling: "ride", Swimming: "swim", Hiking: "hike",
  TraditionalStrengthTraining: "strength", FunctionalStrengthTraining: "strength", CoreTraining: "strength",
  Yoga: "yoga", Pilates: "yoga",
};
const STRAVA = {
  run: "run", trailrun: "run", virtualrun: "run", walk: "walk", ride: "ride", virtualride: "ride", ebikeride: "ride",
  gravelride: "ride", mountainbikeride: "ride", swim: "swim", hike: "hike", weighttraining: "strength", crossfit: "strength",
  yoga: "yoga", pilates: "yoga",
};
const METERS = { m: 1, km: 1000, mi: 1609.344, yd: 0.9144, ft: 0.3048 };
const SECONDS = { s: 1, sec: 1, min: 60, hr: 3600, h: 3600 };
// Energy as the Health app writes it: kcal (older exports "Cal"), or kJ when the phone is set to kilojoules.
const KCAL = { kcal: 1, Cal: 1, cal: 0.001, kJ: 1 / 4.184 };
const ENERGY = { HKQuantityTypeIdentifierActiveEnergyBurned: "active", HKQuantityTypeIdentifierBasalEnergyBurned: "rest" };

/** Reads one file: { kind: "apple" | "strava", hash, days: { day: { steps, sleep, rhr, active, rest } }, workouts: [...], first, last }.
 *  A day's sleep is the night that ended on that morning, in minutes asleep. active and rest are the day's active and
 *  resting energy in kcal. A workout may carry kcal, the energy it burned. tz turns Strava's UTC times into local ones. */
export async function readExport(file, { tz } = {}) {
  let st;
  try { st = fs.statSync(file); } catch { no("That file could not be opened."); }
  if (!st.isFile()) no(NOT_EXPORT);
  if (!st.size) no("That file is empty.");
  const fd = fs.openSync(file, "r");
  try {
    const head = Buffer.alloc(Math.min(4096, st.size)); if (st.size < 4) no(NOT_EXPORT); fs.readSync(fd, head, 0, head.length, 0);
    let out;
    if (head.readUInt32LE(0) === 0x04034b50) out = await fromZip(fd, file, st.size, tz);
    else {
      const t = head.toString("utf8").replace(/^﻿/, "");
      if (/<HealthData\b|<!DOCTYPE HealthData/.test(t)) { out = await apple(fs.createReadStream(file)); for (const w of out.workouts) delete w.route; }
      else if (/^[^\n]*Activity Date/.test(t)) { if (st.size > 200 * 1024 * 1024) no("That activities file is too big to read."); out = strava(fs.readFileSync(file, "utf8"), tz); for (const w of out.workouts) delete w.route; }
      else no(OTHER.test(t.split("\n")[0]) ? LANGUAGE : NOT_EXPORT);
    }
    out.hash = await hashOf(file);
    return out;
  } catch (e) {
    // Damaged inside in a way no check above names: the file is the problem, not the save. A full disk is not.
    if (e.refusal || /^E[A-Z]+$/.test(e.code || "")) throw e;
    no("This file is damaged. Export it again and add the new file.");
  } finally { fs.closeSync(fd); }
}
function hashOf(file) {
  return new Promise((resolve, reject) => { const h = crypto.createHash("sha256"); fs.createReadStream(file).on("data", (c) => h.update(c)).on("end", () => resolve(h.digest("hex").slice(0, 24))).on("error", reject); });
}

/* ── Zip: the central directory at the end names each file; zip64 for big exports ── */
function fromZip(fd, file, size, tz) {
  const entries = zipEntries(fd, size);
  const pick = (re) => entries.filter((e) => re.test(e.name)).sort((a, b) => a.name.split("/").length - b.name.split("/").length)[0];
  const xml = pick(/(^|\/)export\.xml$/i), csv = pick(/(^|\/)activities\.csv$/i);
  const open = (e) => entryStream(fd, file, size, e), byName = new Map(entries.map((e) => [e.name.split("/").slice(-2).join("/").toLowerCase(), e]));
  if (xml) return apple(open(xml)).then((x) => miles(x, byName, open));
  if (csv) return readAll(open(csv)).then((t) => miles(strava(t, tz), byName, open));
  no("This zip has no Apple Health or Strava export inside. Pick the export from the Health app, or your Strava archive.");
}
function zipEntries(fd, size) {
  const tailLen = Math.min(size, 65557 + 20), tail = Buffer.alloc(tailLen);
  fs.readSync(fd, tail, 0, tailLen, size - tailLen);
  let e = -1;
  for (let i = tailLen - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { e = i; break; }
  if (e < 0) no(DAMAGED);
  let count = tail.readUInt16LE(e + 10), cdSize = tail.readUInt32LE(e + 12), cdOff = tail.readUInt32LE(e + 16);
  if (count === 0xffff || cdSize === 0xffffffff || cdOff === 0xffffffff) {
    const at = e - 20;
    if (at < 0 || tail.readUInt32LE(at) !== 0x07064b50) no(DAMAGED);
    const z = Buffer.alloc(56); fs.readSync(fd, z, 0, 56, Number(tail.readBigUInt64LE(at + 8)));
    if (z.readUInt32LE(0) !== 0x06064b50) no(DAMAGED);
    count = Number(z.readBigUInt64LE(32)); cdSize = Number(z.readBigUInt64LE(40)); cdOff = Number(z.readBigUInt64LE(48));
  }
  if (cdOff + cdSize > size || cdSize > 256 * 1024 * 1024) no(DAMAGED);
  const cd = Buffer.alloc(cdSize); fs.readSync(fd, cd, 0, cdSize, cdOff);
  const out = [];
  for (let p = 0, n = 0; n < count; n++) {
    if (p + 46 > cd.length || cd.readUInt32LE(p) !== 0x02014b50) no(DAMAGED);
    const method = cd.readUInt16LE(p + 10), nlen = cd.readUInt16LE(p + 28), xlen = cd.readUInt16LE(p + 30), clen = cd.readUInt16LE(p + 32);
    let csize = cd.readUInt32LE(p + 20), usize = cd.readUInt32LE(p + 24), lho = cd.readUInt32LE(p + 42);
    const name = cd.toString("utf8", p + 46, p + 46 + nlen);
    for (let x = p + 46 + nlen; x + 4 <= p + 46 + nlen + xlen;) {
      const id = cd.readUInt16LE(x), len = cd.readUInt16LE(x + 2); let q = x + 4;
      if (id === 1) { if (usize === 0xffffffff) { usize = Number(cd.readBigUInt64LE(q)); q += 8; } if (csize === 0xffffffff) { csize = Number(cd.readBigUInt64LE(q)); q += 8; } if (lho === 0xffffffff) lho = Number(cd.readBigUInt64LE(q)); }
      x += 4 + len;
    }
    if (lho + 30 > size) no(DAMAGED);
    out.push({ name, method, csize, usize, lho });
    p += 46 + nlen + xlen + clen;
  }
  return out;
}
function entryStream(fd, file, size, e) {
  const lh = Buffer.alloc(30); fs.readSync(fd, lh, 0, 30, e.lho);
  if (lh.readUInt32LE(0) !== 0x04034b50) no(DAMAGED);
  const start = e.lho + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28);
  if (start + e.csize > size) no(DAMAGED);
  if (e.method !== 0 && e.method !== 8) no("This zip is packed in a way Cabinet cannot open. Export it again from the app.");
  if (!e.csize) return Readable.from([]);
  const raw = fs.createReadStream(file, { start, end: start + e.csize - 1 });
  if (e.method === 0) return raw;
  const inflate = zlib.createInflateRaw();
  raw.on("error", (x) => inflate.destroy(x));
  return raw.pipe(inflate);
}
/* ── Mile by mile: the recording of each run, a GPX or FIT file beside the list of workouts ── */
const RECENT = 200, ONE = 40 * 1024 * 1024;
async function miles(x, byName, open) {
  for (const w of x.workouts) {
    const key = String(w.route || "").split("/").slice(-2).join("/").toLowerCase(), e = byName.get(key); delete w.route;
    if (!e || w.kind !== "run" || !w.dist || Date.parse(x.last) - Date.parse(w.day) > RECENT * 864e5 || e.usize > ONE) continue;
    // A recording that cannot be read costs the run its miles, never the export.
    try {
      let b = await bytes(open(e), ONE); if (/\.gz$/.test(key)) b = zlib.gunzipSync(b, { maxOutputLength: ONE });
      const s = splitsOf(/\.fit(\.gz)?$/.test(key) ? fitPoints(b) : gpxPoints(b.toString("utf8")), w.dist, w.dur); if (s) w.splits = s;
    } catch { /* no miles for this one */ }
  }
  return x;
}
async function bytes(stream, max) { const parts = []; let n = 0; for await (const c of stream) { n += c.length; if (n > max) throw new Error("too big"); parts.push(c); } return Buffer.concat(parts); }
/** The points of a GPX track: seconds, and meters from the start. */
function gpxPoints(text) {
  const out = [], rad = Math.PI / 180, re = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>/g; let m, last = null, d = 0;
  while ((m = re.exec(text))) {
    const a = attrs(m[1]), lat = +a.lat * rad, lon = +a.lon * rad, t = Date.parse((/<time>([^<]+)<\/time>/.exec(m[2]) || [])[1]) / 1000;
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !Number.isFinite(t)) continue;
    if (last) d += 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(Math.sin((lat - last[0]) / 2) ** 2 + Math.cos(lat) * Math.cos(last[0]) * Math.sin((lon - last[1]) / 2) ** 2)));
    last = [lat, lon]; out.push([t, d]);
  }
  return out;
}
/** The points of a FIT file (a watch's own format): its record messages' time and distance. */
function fitPoints(b) {
  // The length in the header is only a claim: never read past the file.
  const size = b[0], end = Math.min(b.length, size + b.readUInt32LE(4)), defs = {}, out = []; if (b.toString("latin1", 8, 12) !== ".FIT") return out;
  let p = size, clock = 0;
  while (p < end) {
    const h = b[p++], packed = h & 0x80, id = packed ? (h >> 5) & 3 : h & 15;
    if (!packed && h & 0x40) {
      const big = b[p + 1] === 1, num = big ? b.readUInt16BE(p + 2) : b.readUInt16LE(p + 2), n = b[p + 4]; p += 5; const f = [];
      for (let i = 0; i < n; i++, p += 3) f.push([b[p], b[p + 1]]);
      if (h & 0x20) { const k = b[p++]; for (let i = 0; i < k; i++, p += 3) f.push([-1, b[p + 1]]); }
      defs[id] = { big, num, f }; continue;
    }
    const def = defs[id]; if (!def) return out;
    let t = null, d = null;
    for (const [n, len] of def.f) { if (len === 4 && (n === 253 || (n === 5 && def.num === 20))) { const v = def.big ? b.readUInt32BE(p) : b.readUInt32LE(p); if (v !== 0xffffffff) { if (n === 253) t = v; else d = v / 100; } } p += len; }
    if (t != null) clock = t; else if (packed) { const o = h & 31; t = clock = clock + ((o - (clock & 31)) & 31); }
    if (def.num === 20 && t != null && d != null) out.push([t, d]);
  }
  return out;
}
/** Seconds for each mile and each kilometer, the last one part of one. Time standing still is left out. */
function splitsOf(pts, dist, dur) {
  if (pts.length < 20) return null;
  const way = [[0, 0]]; let t = 0;
  for (let i = 1; i < pts.length; i++) { const dt = pts[i][0] - pts[i - 1][0], dd = pts[i][1] - pts[i - 1][1]; if (dt <= 0 || dd < 0) continue; if (!(dt > 8 && dd / dt < .4)) t += dt; way.push([t, way[way.length - 1][1] + dd]); }
  const all = way[way.length - 1], kd = dist / all[1], kt = dur / all[0]; if (!(kd > .85 && kd < 1.15) || !(kt > .7 && kt < 1.3)) return null;
  const cut = (U) => { const out = []; let i = 1, from = 0; for (let k = 1; ; k++) { const at = Math.min(k * U, dist) / kd; while (i < way.length - 1 && way[i][1] < at) i++; const [t0, d0] = way[i - 1], [t1, d1] = way[i], tt = (d1 > d0 ? t0 + (t1 - t0) * Math.min(1, (at - d0) / (d1 - d0)) : t1) * kt; out.push(Math.round(tt - from)); from = tt; if (k * U >= dist - U * .05) return out; } };
  return { mi: cut(1609.344), km: cut(1000) };
}
async function readAll(stream) {
  const parts = []; let n = 0;
  try { for await (const c of stream) { n += c.length; if (n > 200 * 1024 * 1024) no("That activities file is too big to read."); parts.push(c); } }
  catch (e) { if (e.refusal) throw e; no(DAMAGED); }
  return Buffer.concat(parts).toString("utf8");
}

/* ── Apple Health: export.xml, read as it streams, one tag at a time ── */
const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unent = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, k) => k[0] === "#" ? String.fromCodePoint(k[1] === "x" || k[1] === "X" ? parseInt(k.slice(2), 16) : +k.slice(1)) : ENT[k.toLowerCase()]);
function attrs(s) { const o = {}; s.replace(/([A-Za-z_][\w.-]*)\s*=\s*"([^"]*)"/g, (m, k, v) => { o[k] = unent(v); return ""; }); return o; }
// "2026-11-20 07:12:03 -0600": the day and time as the phone wrote them (the person's own clock), and the instant.
function appleTime(s) {
  const m = /^(\d{4}-\d\d-\d\d) (\d\d):(\d\d):(\d\d) ([+-])(\d\d)(\d\d)$/.exec(s || "");
  if (!m || !isDay(m[1])) return null;
  const at = Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}${m[5]}${m[6]}:${m[7]}`);
  if (Number.isNaN(at)) return null;
  // A night runs noon to noon on the person's own clock: sleep that starts after noon counts for the next morning.
  const night = new Date(Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`) + 12 * 3600000).toISOString().slice(0, 10);
  return { day: m[1], local: `${m[1]}T${m[2]}:${m[3]}`, at, night };
}
async function apple(stream) {
  // A value may hold a plain < or >, as a device's name does: device="<<HKDevice: 0x28>, name:Apple Watch>". So a tag
  // ends at the first > outside quotes, and what is kept for the next chunk starts at the tag that is not whole yet.
  const TAG = /<(\/?)(HealthData|Record|WorkoutStatistics|Workout|FileReference)\b([^>"]*(?:"[^"]*"[^>"]*)*)>/g, OPEN = /<\/?(?:HealthData|Record|WorkoutStatistics|Workout|FileReference)\b/;
  const steps = {}, rhr = {}, nights = {}, workouts = [], energy = { active: {}, rest: {} };
  let buf = "", root = false, end = false, w = null, seen = 0, bad = 0;
  const dec = new StringDecoder("utf8");
  const take = (close, name, a) => {
    if (name === "HealthData") { if (close) end = true; else root = true; return; }
    if (name === "Workout" && close) { if (w) { finish(w); w = null; } return; }
    const x = attrs(a);
    if (name === "FileReference") { if (w && /\.gpx$/i.test(x.path || "")) w.route = x.path; return; }
    if (name === "Record") {
      seen++;
      const t = x.type || "";
      if (t === "HKQuantityTypeIdentifierStepCount") {
        const s = appleTime(x.startDate), v = Number(x.value);
        if (!s || !Number.isFinite(v) || v < 0) { bad++; return; }
        const src = x.sourceName || "", d = (steps[s.day] = steps[s.day] || {}); d[src] = (d[src] || 0) + v;
      } else if (t === "HKCategoryTypeIdentifierSleepAnalysis") {
        const s = appleTime(x.startDate), e = appleTime(x.endDate), v = x.value || "";
        if (!s || !e || e.at <= s.at) { bad++; return; }
        const kind = /Asleep/.test(v) ? "asleep" : /InBed/.test(v) ? "bed" : null; if (!kind) return;
        const key = s.night + "|" + (x.sourceName || "") + "|" + kind; (nights[key] = nights[key] || []).push([s.at, e.at]);
      } else if (t === "HKQuantityTypeIdentifierRestingHeartRate") {
        const s = appleTime(x.startDate), v = Number(x.value);
        if (!s || !Number.isFinite(v) || v <= 0) { bad++; return; }
        const r = (rhr[s.day] = rhr[s.day] || [0, 0]); r[0] += v; r[1]++;
      } else if (ENERGY[t]) {
        // Like steps, the phone and the watch may both count: each source is added up apart, a day keeps the larger.
        const s = appleTime(x.startDate), v = Number(x.value) * (KCAL[x.unit || "kcal"] || NaN);
        if (!s || !Number.isFinite(v) || v < 0) { bad++; return; }
        const by = energy[ENERGY[t]], d = (by[s.day] = by[s.day] || {}), src = x.sourceName || ""; d[src] = (d[src] || 0) + v;
      }
      return;
    }
    if (name === "Workout") {
      seen++;
      const s = appleTime(x.startDate), type = String(x.workoutActivityType || "").replace(/^HKWorkoutActivityType/, "");
      const dur = Number(x.duration) * (SECONDS[x.durationUnit || "min"] || 0);
      if (!s || !type || !Number.isFinite(dur) || dur <= 0) { bad++; w = null; return; }
      w = { source: "apple", kind: APPLE[type] || "other", start: s.local, day: s.day, at: Math.round(s.at / 1000), dur: Math.round(dur), app: x.sourceName || "" };
      if (x.totalDistance && METERS[x.totalDistanceUnit]) w.dist = Number(x.totalDistance) * METERS[x.totalDistanceUnit];
      if (x.totalEnergyBurned && KCAL[x.totalEnergyBurnedUnit]) w.kcal = Number(x.totalEnergyBurned) * KCAL[x.totalEnergyBurnedUnit];
      if (/\/\s*$/.test(a)) { finish(w); w = null; }
      return;
    }
    if (name === "WorkoutStatistics" && w && /Distance/.test(x.type || "") && x.sum && METERS[x.unit]) w.dist = Number(x.sum) * METERS[x.unit];
    if (name === "WorkoutStatistics" && w && x.type === "HKQuantityTypeIdentifierHeartRate" && Number(x.average) > 30) w.hr = Math.round(Number(x.average));
    if (name === "WorkoutStatistics" && w && x.type === "HKQuantityTypeIdentifierActiveEnergyBurned" && x.sum && KCAL[x.unit]) w.kcal = Number(x.sum) * KCAL[x.unit];
  };
  const finish = (x) => {
    if (!(x.dist > 0)) delete x.dist; else x.dist = Math.round(x.dist);
    if (!(x.kcal > 0 && x.kcal < 10000)) delete x.kcal; else x.kcal = Math.round(x.kcal);
    workouts.push(x);
  };
  try {
    for await (const chunk of stream) {
      buf += typeof chunk === "string" ? chunk : dec.write(chunk);
      let last = 0, m; TAG.lastIndex = 0;
      while ((m = TAG.exec(buf))) { take(m[1], m[2], m[3]); last = TAG.lastIndex; }
      buf = buf.slice(last); const at = buf.search(OPEN), lt = at < 0 ? buf.lastIndexOf("<") : at; buf = lt < 0 ? "" : buf.slice(lt);
      if (buf.length > 1e6) no(NOT_EXPORT);
    }
  } catch (e) { if (e.refusal) throw e; no(DAMAGED); }
  if (!root) no(NOT_EXPORT);
  if (!end) no(CUT_OFF);
  if (seen && bad / seen > 0.2) no("Too much of this export could not be read. Export it again and add the new file.");
  // The phone and the watch both count steps: a day keeps the source that counted most, as the Health app does.
  const days = {}, put = (d, k, v) => { (days[d] = days[d] || {})[k] = v; };
  for (const [d, by] of Object.entries(steps)) put(d, "steps", Math.round(Math.max(...Object.values(by))));
  for (const [d, [sum, n]] of Object.entries(rhr)) put(d, "rhr", Math.round(sum / n));
  for (const k of ["active", "rest"]) for (const [d, by] of Object.entries(energy[k])) { const v = Math.round(Math.max(...Object.values(by))); if (v < 20000) put(d, k, v); }
  // A night is minutes asleep, overlaps counted once; a source that only knows time in bed counts that instead.
  const night = {};
  for (const [key, list] of Object.entries(nights)) {
    const [d, , kind] = key.split("|"), mins = Math.round(union(list) / 60000), n = (night[d] = night[d] || { asleep: 0, bed: 0 });
    n[kind] = Math.max(n[kind], mins);
  }
  for (const [d, n] of Object.entries(night)) { const v = n.asleep || n.bed; if (v > 0 && v < 24 * 60) put(d, "sleep", v); }
  return result("apple", days, workouts);
}
function union(list) {
  list.sort((a, b) => a[0] - b[0]); let total = 0, s = null, e = null;
  for (const [a, b] of list) { if (s == null || a > e) { if (s != null) total += e - s; s = a; e = b; } else e = Math.max(e, b); }
  return s == null ? total : total + (e - s);
}

/* ── Strava: activities.csv (quoted fields, commas inside dates, newlines inside descriptions) ── */
function csvRows(text) {
  const rows = []; let row = [], f = "", q = false, i = 0;
  const t = text.replace(/^﻿/, "");
  for (; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
    if (c === '"') q = true; else if (c === ",") { row.push(f); f = ""; } else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; } else f += c;
  }
  if (q) no(CUT_OFF);
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter((r) => r.length > 1 || r[0]);
}
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
// Strava writes "Nov 20, 2026, 1:12:03 PM" in UTC (older archives "2026-11-20 13:12:03").
function stravaTime(s, tz) {
  let m = /^([A-Za-z]{3})[a-z]* (\d{1,2}), (\d{4}),? (\d{1,2}):(\d\d):(\d\d) ?([AP]M)$/i.exec((s || "").trim()), at;
  if (m) { let h = +m[4] % 12; if (/p/i.test(m[7])) h += 12; const mo = MON[m[1].toLowerCase()]; if (mo == null) return null; at = Date.UTC(+m[3], mo, +m[2], h, +m[5], +m[6]); if (new Date(at).getUTCDate() !== +m[2]) return null; }
  else if ((m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d):(\d\d)Z?$/.exec((s || "").trim()))) at = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  else return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: tz || undefined, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  const day = `${p.year}-${p.month}-${p.day}`;
  return isDay(day) ? { day, local: `${day}T${p.hour}:${p.minute}`, at } : null;
}
function strava(text, tz) {
  const rows = csvRows(text), head = (rows[0] || []).map((h) => h.trim());
  const col = (name, last) => (last ? head.lastIndexOf(name) : head.indexOf(name));
  const iDate = col("Activity Date"), iType = col("Activity Type"), iName = col("Activity Name");
  if (iDate < 0 || iType < 0) no(OTHER.test(head.join()) ? LANGUAGE : NOT_EXPORT);
  // The archive has two Distance and two Elapsed Time columns: the first in km and seconds, the later ones in meters
  // and seconds with decimals. Moving time is what Strava uses for pace.
  const dists = head.map((h, i) => (h === "Distance" ? i : -1)).filter((i) => i >= 0), iMove = col("Moving Time"), iElapsed = col("Elapsed Time"), iCal = col("Calories"), iFile = col("Filename"), iHr = col("Average Heart Rate");
  const workouts = []; let bad = 0;
  for (const r of rows.slice(1)) {
    if (r.length < Math.max(iDate, iType) + 1) { bad++; continue; }
    const s = stravaTime(r[iDate], tz), type = (r[iType] || "").toLowerCase().replace(/[^a-z]/g, "");
    const dur = Number(r[iMove] || r[iElapsed]) || Number(r[iElapsed]);
    if (!s || !type || !Number.isFinite(dur) || dur <= 0) { bad++; continue; }
    const w = { source: "strava", kind: STRAVA[type] || "other", start: s.local, day: s.day, at: Math.round(s.at / 1000), dur: Math.round(dur) };
    const meters = dists.length > 1 ? Number(r[dists[dists.length - 1]]) : dists.length ? Number(String(r[dists[0]]).replace(/,/g, "")) * 1000 : NaN;
    if (meters > 0) w.dist = Math.round(meters);
    const kcal = iCal >= 0 ? Number(String(r[iCal] || "").replace(/,/g, "")) : NaN;
    if (kcal > 0 && kcal < 10000) w.kcal = Math.round(kcal);
    if (iHr >= 0 && Number(r[iHr]) > 30) w.hr = Math.round(Number(r[iHr]));
    if (iFile >= 0 && /\.(gpx|fit)(\.gz)?$/i.test(r[iFile] || "")) w.route = r[iFile];
    if (iName >= 0 && r[iName]) w.name = String(r[iName]).replace(/\s+/g, " ").trim().slice(0, 80);
    workouts.push(w);
  }
  if (!workouts.length && bad) no("None of the activities in this file could be read. Download your Strava archive again.");
  return result("strava", {}, workouts);
}

function result(kind, days, workouts) {
  const all = Object.keys(days).concat(workouts.map((w) => w.day)).sort();
  if (!all.length) no(kind === "apple" ? "This Health export has no steps, sleep, energy or workouts in it." : "This Strava file has no activities in it.");
  return { kind, days, workouts, first: all[0], last: all[all.length - 1] };
}
