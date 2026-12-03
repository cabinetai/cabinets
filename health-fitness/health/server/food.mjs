// Food, the second page: what the person eats, the energy their exports say they burned, and the week of meals the
// Training Partner plans with its shopping list. It lives in the same file as the week (data/latest.json, under "food")
// and is written through the same helper (lib.mjs), so example or own, and what is the person's, work the same way.
// The rules it adds:
//   - the calorie goal is the person's own number; the page may offer an estimate, and it says so;
//   - a meal the person describes (in words, a photo, a link or a barcode) is estimated by the Training Partner,
//     rounded to 10, and only for a description that is still waiting; each estimate says where its numbers came from
//     (a label, a product page, a recipe, or an estimate); what the person logged, changed or ticked is theirs;
//   - a photo is kept in the app's food-photos folder as a JPEG without its EXIF, XMP or IPTC data (where and when it
//     was taken, the camera), and goes when nothing uses it any more; a link is http(s) only;
//   - a plan keeps to their won't-eat and allergy lists, never repeats a dinner from the last two plans unless they
//     liked it, and its words carry no medical or diet advice, no shaming words and no calorie numbers.
// Nothing here sends anything, except lookup(): a barcode number, and nothing else, to Open Food Facts.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { appDir, isDay, addDays, today, medicalProblem, isExample, current } from "./lib.mjs";

export const MEALS = ["breakfast", "lunch", "dinner", "snacks"];
export const MEAL_NAMES = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner", snacks: "Snacks" };
export const DIETS = { any: "Anything", vegetarian: "Vegetarian", vegan: "Vegan", pescatarian: "Pescatarian", keto: "Keto", "low-carb": "Low carb", mediterranean: "Mediterranean", "gluten-free": "Gluten free", "dairy-free": "Dairy free" };
export const AISLES = ["Produce", "Meat and fish", "Dairy and eggs", "Bakery", "Pantry", "Frozen", "Other"];
const MAXF = { entries: 4000, waiting: 20, liked: 40, past: 4, meals: 28, shop: 80, ingredients: 25, steps: 15, items: 12 };
const ID = /^[a-z0-9][a-z0-9-]{1,59}$/;
const DASH = /[–—]|\s-\s/;
const line = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const newId = (p) => p + "-" + crypto.randomBytes(4).toString("hex");
const clone = (o) => JSON.parse(JSON.stringify(o));
const num = (v) => (v === "" || v == null ? NaN : Number(String(v).replace(",", ".")));
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const wd = (d) => new Date(d + "T12:00:00Z").getUTCDay();
/** The Monday of the week a day is in. */
export const monday = (d) => addDays(d, -((wd(d) + 6) % 7));

/* ── Photos, links and barcodes on a description ── */
// The folder is worked out when first used: lib.mjs (appDir) loads after this file.
export const photosDir = () => path.join(appDir, "food-photos");
// A photo's file name: p-<random>.jpg; the example's stand-ins carry [DEMO] and are never removed here.
const PHOTO = /^(?:\[DEMO\] )?[a-z0-9][a-z0-9-]{1,40}\.jpg$/;
export const isPhoto = (n) => PHOTO.test(n || "");
const demoPhoto = (n) => /^\[DEMO\]/.test(n || "");
const CODE = /^\d{8,14}$/;
export const isCode = (c) => CODE.test(c || "");
export const SOURCES = ["label", "product", "recipe", "estimate"];
const SRC = SOURCES.concat("off"); // off: Open Food Facts, found by its barcode on the page
const okLink = (v) => { try { const u = new URL(String(v)); return /^https?:$/.test(u.protocol) && u.href.length <= 300 && !/\s/.test(u.href) ? u.href : ""; } catch { return ""; } };
/** A link the person pasted: a web address (http or https), nothing else. */
function linkOf(v) {
  const s = String(v == null ? "" : v).trim();
  if (!s) return "";
  if (s.length > 300) throw no(400, "That link is too long. Paste the page's address, 300 characters at most.");
  let u; try { u = new URL(s); } catch { throw no(400, "That is not a web address. Paste the full address, starting with https://."); }
  if (!/^https?:$/.test(u.protocol)) throw no(400, "Only web links work here: an address starting with https:// or http://.");
  return okLink(u.href) || (() => { throw no(400, "That link is too long. Paste the page's address, 300 characters at most."); })();
}
/** A JPEG as it is kept: everything but its APP1 and APP3 to APP15 segments and comments, where a camera writes
    EXIF (where, when, which camera), XMP and IPTC. Returns { buf, w, h }, or null when it is not a whole JPEG. */
export function cleanJpeg(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  const out = [buf.subarray(0, 2)]; let i = 2, w = 0, h = 0;
  while (i + 4 <= buf.length) {
    if (buf[i] !== 0xff) return null;
    const m = buf[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { out.push(buf.subarray(i, i + 2)); i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > buf.length) return null;
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m) && len >= 7) { h = buf.readUInt16BE(i + 5); w = buf.readUInt16BE(i + 7); }
    if (!(m === 0xe1 || (m >= 0xe3 && m <= 0xef) || m === 0xfe)) out.push(buf.subarray(i, i + 2 + len));
    if (m === 0xda) {
      // Whatever a file carries after its last end marker is not the picture, so it is not kept.
      const end = buf.lastIndexOf(EOI);
      return w && h && end > i ? { buf: Buffer.concat(out.concat(buf.subarray(i + 2 + len, end + 2))), w, h } : null;
    }
    i += 2 + len;
  }
  return null;
}
const MAX_PHOTO = 4 * 1024 * 1024, photoUploads = new Map(), EOI = Buffer.from([0xff, 0xd9]);
/** A photo from the page, in parts (base64, the way an export comes): { upload, part, parts, size, data }. The page
    shrinks it to 1600px as a JPEG first; here it is checked, its metadata dropped, and kept. Returns [status, body]. */
export function photoPart(b) {
  const id = String(b.upload || ""), part = b.part, parts = b.parts, size = b.size;
  if (!/^[a-z0-9]{8,32}$/.test(id)) return [400, { error: "The photo needs its id." }];
  if (!Number.isInteger(part) || !Number.isInteger(parts) || parts < 1 || parts > 8 || part < 0 || part >= parts) return [400, { error: "The photo's parts are out of order. Add it again." }];
  if (!Number.isInteger(size) || size <= 0) return [400, { error: "That photo is empty." }];
  if (size > MAX_PHOTO) return [413, { error: "That photo is over 4 MB. Add it again: the page makes it smaller first." }];
  if (typeof b.data !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(b.data)) return [400, { error: "The photo was not readable. Add it again." }];
  let u = photoUploads.get(id);
  if (part === 0) {
    // A photo left half sent (the page was closed) is let go: after ten idle minutes, and past 8 waiting at once.
    for (const [k, v] of photoUploads) if (Date.now() - v.at > 10 * 60000 || photoUploads.size >= 8) photoUploads.delete(k);
    u = { bufs: [], got: 0, next: 0, size, parts }; photoUploads.set(id, u);
  }
  if (u) u.at = Date.now();
  if (!u || u.next !== part || u.parts !== parts || u.size !== size) return [409, { error: "The photo's parts are out of order. Add it again." }];
  const buf = Buffer.from(b.data, "base64");
  if (u.got + buf.length > size) { photoUploads.delete(id); return [400, { error: "The photo was bigger than it said. Add it again." }]; }
  u.bufs.push(buf); u.got += buf.length; u.next++;
  if (part < parts - 1) return [200, { ok: true, part }];
  photoUploads.delete(id);
  if (u.got !== size) return [400, { error: "Part of the photo did not arrive. Add it again." }];
  const j = cleanJpeg(Buffer.concat(u.bufs));
  if (!j) return [415, { error: "That file is not a photo. Add a photo of the food, its label or its barcode." }];
  if (j.w > 4096 || j.h > 4096) return [413, { error: "That photo is too large. Add it again: the page makes it smaller first." }];
  fs.mkdirSync(photosDir(), { recursive: true });
  const name = newId("p") + crypto.randomBytes(2).toString("hex") + ".jpg", tmp = path.join(photosDir(), ".incoming-" + name);
  fs.writeFileSync(tmp, j.buf); fs.renameSync(tmp, path.join(photosDir(), name));
  sweepPhotos();
  return [200, { ok: true, photo: name, w: j.w, h: j.h }];
}
const usedPhotos = (f) => new Set([...(f.entries || []), ...(f.waiting || [])].map((x) => x && x.photo).filter(Boolean));
/** Photos nothing uses any more (taken back, removed), deleted after the week is saved. The example's stay. */
export function dropPhotos(names, f) {
  const used = usedPhotos(f || {});
  for (const n of names || []) if (isPhoto(n) && !demoPhoto(n) && !used.has(n)) { try { fs.unlinkSync(path.join(photosDir(), n)); } catch { } }
}
/** A photo sent and never used (the sheet was closed before Send), an hour later. */
function sweepPhotos() {
  let used; try { used = usedPhotos(current().food || {}); } catch { return; }
  let names = []; try { names = fs.readdirSync(photosDir()); } catch { return; }
  for (const n of names) {
    const p = path.join(photosDir(), n);
    if (demoPhoto(n) || used.has(n)) continue;
    try { if (Date.now() - fs.statSync(p).mtimeMs > 3600e3) fs.unlinkSync(p); } catch { }
  }
}
/** A barcode looked up on Open Food Facts, for when the page cannot reach it itself. Only the number goes out. */
export async function lookup(code) {
  if (!isCode(code)) return [400, { error: "A barcode is 8 to 14 digits." }];
  const base = process.env.HF_FOOD_FACTS_URL || "https://world.openfoodfacts.org";
  try {
    const r = await fetch(`${base}/api/v2/product/${code}.json?fields=code,product_name,brands,serving_size,serving_quantity,quantity,nutriments`, { headers: { "user-agent": "CabinetHealthFitness/1.0" }, signal: AbortSignal.timeout(8000) });
    if (r.status === 404) return [200, { ok: true, status: 0 }];
    if (!r.ok) return [502, { error: "Open Food Facts did not answer. Try again, or send it for an estimate." }];
    const j = await r.json();
    return [200, { ok: true, status: j.status === 1 ? 1 : 0, product: j.status === 1 ? j.product : undefined }];
  } catch { return [502, { error: "Open Food Facts did not answer. Try again, or send it for an estimate." }]; }
}

/* ── The starter list: common foods, one serving each (health/foods.json, read by the page too) ── */
let FOODS = null;
export function foods() {
  if (FOODS) return FOODS;
  try { FOODS = JSON.parse(fs.readFileSync(path.join(appDir, "foods.json"), "utf8")).foods.filter((f) => f && f.key && f.name && Number.isFinite(f.kcal)); }
  catch { FOODS = []; }
  return FOODS;
}

/* ── Words: no medical or diet advice, no shaming, no dashes as a break ── */
// People with eating disorders use apps like this one: a meal is never good or bad, never earned or burned off.
const SHAME = /\bcheat(?:s|ed|ing)?\b|\bguilt\w*|\bguilty\b|\bbad foods?\b|\bjunk\b|\bburn (?:it |that )?off\b|\bearn(?:ed|s)? (?:it|this|that|your)\b|\bdetox\w*|\bcleanse\b|\bfat[ -]burning\b|\blose weight\b|\bweight loss\b|\bover ?eat\w*|\bbinge\w*|\bnaughty\b|\bsinful\b|\bguilt[ -]free\b|\bskinny\b|\bslim(?:ming)?\b|\byou should (?:eat|cut|avoid|stop)\b|\bcut out\b/i;
export function foodWordProblems(text, where) {
  const t = String(text || ""), p = [], bad = medicalProblem(t), m = SHAME.exec(t);
  if (bad) p.push(`${where}: ${bad}`);
  if (m) p.push(`${where}: "${m[0]}" judges food or eating. Say what it is, plainly, with no judgement`);
  if (DASH.test(t)) p.push(`${where}: no dashes as a break. Write two sentences instead`);
  return p;
}

/* ── Putting food in order: every field checked, nothing kept the page does not use ── */
export function blankFood() { return { goal: null, quiet: false, entries: [], waiting: [], prefs: null, plan: null, past: [], liked: [], planAsk: null }; }
function per(v) {
  const o = {}, g = (x) => Math.max(0, Math.min(500, Math.round(+x || 0)));
  o.kcal = Math.max(0, Math.min(5000, Math.round(+(v && v.kcal) || 0)));
  for (const k of ["p", "c", "f", "fb"]) if (v && v[k] != null && Number.isFinite(+v[k])) o[k] = g(v[k]);
  return o;
}
export function cleanFood(src) {
  const f = blankFood(), s = src && typeof src === "object" ? src : {};
  if (s.goal && Number.isFinite(+s.goal.kcal) && +s.goal.kcal >= 800 && +s.goal.kcal <= 6000) {
    f.goal = { kcal: Math.round(+s.goal.kcal) };
    for (const k of ["p", "c", "f"]) if (Number.isFinite(+s.goal[k]) && +s.goal[k] > 0 && +s.goal[k] <= 600) f.goal[k] = Math.round(+s.goal[k]);
    if (s.goal.estimate) f.goal.estimate = true;
    if (s.goal.mine === true) f.goal.mine = true;
  }
  f.quiet = s.quiet === true;
  const ids = new Set();
  for (const e of (s.entries || []).slice(-MAXF.entries)) {
    if (!e || !ID.test(e.id || "") || ids.has(e.id) || !isDay(e.day) || !MEALS.includes(e.meal) || !line(e.name, 80)) continue;
    ids.add(e.id);
    const o = { id: e.id, day: e.day, meal: e.meal, name: line(e.name, 80), amount: Number.isFinite(+e.amount) && +e.amount > 0 && +e.amount <= 20 ? Math.round(+e.amount * 100) / 100 : 1, per: per(e.per), from: ["list", "quick", "recent", "words", "plan", "copy", "barcode"].includes(e.from) ? e.from : "quick" };
    if (e.unit) o.unit = line(e.unit, 40);
    if (isPhoto(e.photo)) o.photo = e.photo;
    if (e.url && okLink(e.url)) o.url = okLink(e.url);
    if (isCode(e.code)) o.code = e.code;
    if (SRC.includes(e.src)) o.src = e.src;
    if (e.key) o.key = line(e.key, 40);
    if (e.text) o.text = line(e.text, 200);
    if (e.est === true) o.est = true;
    if (e.by) o.by = line(e.by, 60);
    if (e.mine === true) o.mine = true;
    f.entries.push(o);
  }
  f.entries.sort((a, b) => a.day.localeCompare(b.day) || MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal));
  for (const w of (s.waiting || []).slice(0, MAXF.waiting)) {
    const photo = isPhoto(w && w.photo) ? w.photo : "", url = w && w.url ? okLink(w.url) : "", code = isCode(w && w.code) ? w.code : "";
    if (!w || !ID.test(w.id || "") || ids.has(w.id) || !isDay(w.day) || !MEALS.includes(w.meal) || !(line(w.text, 200) || photo || url || code)) continue;
    ids.add(w.id);
    const o = { id: w.id, day: w.day, meal: w.meal, text: line(w.text, 200), on: w.on || null };
    if (photo) o.photo = photo;
    if (url) o.url = url;
    if (code) o.code = code;
    if (w.by) o.by = line(w.by, 60);
    if (w.ask) o.ask = line(w.ask, 200);
    if (w.mine === true) o.mine = true;
    f.waiting.push(o);
  }
  if (s.prefs && typeof s.prefs === "object") {
    const p = s.prefs;
    f.prefs = { diet: DIETS[p.diet] ? p.diet : "any", avoid: line(p.avoid, 200), allergies: line(p.allergies, 200), minutes: int(+p.minutes, 10, 180) ? +p.minutes : 30, servings: int(+p.servings, 1, 12) ? +p.servings : 2, meals: p.meals === "all" ? "all" : "dinners", sites: line(p.sites, 200) };
    if (p.mine === true) f.prefs.mine = true;
  }
  if (s.plan && isDay(s.plan.week) && Array.isArray(s.plan.meals)) {
    const P = s.plan, pl = { week: P.week, at: P.at || null, by: line(P.by, 60) || "Training Partner", headline: line(P.headline, 160), meals: [], shop: [] }, seen = new Set();
    for (const m of P.meals.slice(0, MAXF.meals)) {
      if (!m || !ID.test(m.id || "") || seen.has(m.id) || !isDay(m.day) || !MEALS.includes(m.meal) || !line(m.name, 80)) continue;
      seen.add(m.id);
      const o = { id: m.id, day: m.day, meal: m.meal, name: line(m.name, 80), minutes: int(+m.minutes, 1, 600) ? +m.minutes : null, servings: int(+m.servings, 1, 12) ? +m.servings : 1, per: per(m.per),
        ingredients: (m.ingredients || []).map((x) => line(x, 80)).filter(Boolean).slice(0, MAXF.ingredients), steps: (m.steps || []).map((x) => line(x, 300)).filter(Boolean).slice(0, MAXF.steps) };
      if (m.note) o.note = line(m.note, 120);
      if (m.url && /^https?:\/\/[^\s]+$/.test(m.url)) o.url = String(m.url).slice(0, 300);
      if (Array.isArray(m.logged)) o.logged = [...new Set(m.logged.filter(isDay))].sort();
      pl.meals.push(o);
    }
    pl.meals.sort((a, b) => a.day.localeCompare(b.day) || MEALS.indexOf(a.meal) - MEALS.indexOf(b.meal));
    for (const x of (P.shop || []).slice(0, MAXF.shop + 20)) {
      if (!x || !ID.test(x.id || "") || seen.has(x.id) || !line(x.item, 60)) continue;
      seen.add(x.id);
      const o = { id: x.id, item: line(x.item, 60), aisle: AISLES.includes(x.aisle) ? x.aisle : "Other", have: x.have === true };
      if (x.qty) o.qty = line(x.qty, 30);
      if (x.hand === true) o.hand = true;
      if (x.mine === true) o.mine = true;
      pl.shop.push(o);
    }
    if (P.mine === true) pl.mine = true;
    f.plan = pl;
  }
  for (const x of (s.past || []).slice(-MAXF.past)) if (x && isDay(x.week) && Array.isArray(x.names)) f.past.push({ week: x.week, names: x.names.map((n) => line(n, 80)).filter(Boolean).slice(0, MAXF.meals) });
  f.liked = [...new Set((s.liked || []).map((n) => line(n, 80)).filter(Boolean))].slice(-MAXF.liked);
  if (s.planAsk && s.planAsk.on) f.planAsk = { on: s.planAsk.on, by: line(s.planAsk.by, 60) };
  return f;
}

/* ── The numbers: each day's food, each day's energy, recent and frequent foods, whether a plan is due ── */
export const totalOf = (e) => { const t = {}; for (const k of ["kcal", "p", "c", "f", "fb"]) if (e.per[k] != null) t[k] = Math.round(e.per[k] * e.amount); return t; };
/** A day's energy from the exports: active and resting energy from Apple Health, and the energy each workout burned
    (Strava's calories, or the Health app's). Exercise, for "left", is the active energy, else the workouts'. */
export function energyOf(l, d) {
  const v = (l.days || {})[d] || {}, ws = (l.workouts || []).filter((w) => w.day === d && w.kcal > 0), o = {};
  if (Number.isFinite(v.active)) o.active = v.active;
  if (Number.isFinite(v.rest)) o.rest = v.rest;
  if (ws.length) o.workouts = ws.reduce((a, w) => a + w.kcal, 0);
  const ex = o.active != null ? o.active : o.workouts;
  if (ex != null) o.exercise = ex;
  if (o.active != null && o.rest != null) o.total = o.active + o.rest;
  return Object.keys(o).length ? o : null;
}
export function deriveFood(l, day = today()) {
  const f = l.food || blankFood();
  for (const e of f.entries) e.total = totalOf(e);
  const byDay = {};
  for (const e of f.entries) {
    const d = (byDay[e.day] = byDay[e.day] || { kcal: 0, p: 0, c: 0, f: 0, fb: 0, n: 0, meals: {} });
    for (const k of ["kcal", "p", "c", "f", "fb"]) d[k] += e.total[k] || 0;
    d.n++; d.meals[e.meal] = (d.meals[e.meal] || 0) + (e.total.kcal || 0);
  }
  f.byDay = byDay;
  // On the example the story has its own today: the last day with food in it.
  const days = Object.keys(byDay).sort();
  f.day0 = isExample(l) && days.length ? days[days.length - 1] : day;
  const burn = {}, from = addDays(f.day0, -120);
  for (const d of Object.keys(l.days || {}).concat((l.workouts || []).map((w) => w.day))) if (d >= from && !burn[d]) { const e = energyOf(l, d); if (e) burn[d] = e; }
  f.burn = burn;
  // Recent foods: each name and serving once, newest first; frequent: the ones logged most, from the last 60 days.
  const seen = new Map();
  for (const e of f.entries.filter((x) => x.day >= addDays(f.day0, -60)).reverse()) {
    const k = e.name.toLowerCase() + "|" + e.per.kcal + "|" + (e.unit || "");
    const s = seen.get(k); if (s) { s.count++; continue; }
    seen.set(k, { name: e.name, unit: e.unit || "", per: e.per, key: e.key, code: e.code, src: e.src === "off" ? "off" : undefined, meal: e.meal, last: e.day, count: 1 });
  }
  const all = [...seen.values()];
  f.recent = all.slice(0, 12);
  f.frequent = all.filter((x) => x.count > 1).sort((a, b) => b.count - a.count || b.last.localeCompare(a.last)).slice(0, 8);
  // A plan is due when none covers the week two days from now (so on Saturday it is next week's), or the person asked.
  const want = monday(addDays(day, 2));
  f.planWeek = want;
  f.planDue = !!f.planAsk || !f.plan || f.plan.week < want;
  if (f.plan) { const liked = new Set(f.liked.map((n) => n.toLowerCase())); for (const m of f.plan.meals) m.liked = liked.has(m.name.toLowerCase()); }
  for (const w of f.waiting) w.minutes = w.on ? Math.max(0, Math.round((Date.now() - Date.parse(w.on)) / 60000)) : null;
  l.food = f;
  return f;
}

/** The person's own food, out of an example: only what they added on it (mine). */
export function ownFood(f) {
  const out = blankFood(), src = f || blankFood();
  const keep = (list) => (list || []).filter((x) => x && x.mine === true).map((x) => { const o = clone(x); delete o.mine; return o; });
  out.entries = keep(src.entries); out.waiting = keep(src.waiting);
  if (src.goal && src.goal.mine) { out.goal = clone(src.goal); delete out.goal.mine; }
  if (src.prefs && src.prefs.mine) { out.prefs = clone(src.prefs); delete out.prefs.mine; }
  out.quiet = src.quiet === true;
  return out;
}

/* ── What the person does on the page. Returns { message, item?, note? } or throws { status, message } ── */
const no = (status, message) => Object.assign(new Error(message), { status });
const find = (list, id, what) => { const x = (list || []).find((y) => y.id === id); if (!x) throw no(404, `That ${what} is not here any more. Reload and try again.`); return x; };
function dayOk(d, day) {
  if (!isDay(d)) throw no(400, "Pick the day.");
  if (d > day) throw no(400, "That day is still to come. Log food once it is eaten.");
  if (d < addDays(day, -365)) throw no(400, "That day is more than a year ago.");
}
function mealOk(m) { if (!MEALS.includes(m)) throw no(400, "Pick the meal: breakfast, lunch, dinner or snacks."); }
function amountOf(v) {
  if (v == null || v === "") return 1;
  const a = num(v);
  if (!(a >= 0.25 && a <= 20)) throw no(400, "Servings are a number from 0.25 to 20.");
  return Math.round(a * 100) / 100;
}
function perOf(b) {
  const kcal = num(b.kcal);
  if (!(kcal >= 0 && kcal <= 5000)) throw no(400, "Calories are a number from 0 to 5,000.");
  const o = { kcal: Math.round(kcal) };
  for (const k of ["p", "c", "f", "fb"]) { if (b[k] == null || b[k] === "") continue; const g = num(b[k]); if (!(g >= 0 && g <= 500)) throw no(400, "Grams are a number from 0 to 500."); o[k] = Math.round(g); }
  return o;
}
export function applyFood(route, b, l, who, day, theirs) {
  const f = l.food = l.food || blankFood(), mark = (x) => { if (theirs) x.mine = true; return x; };
  const pool = (list) => (theirs ? list.filter((x) => x.mine) : list);
  if (route === "food-add") {
    dayOk(b.day, day); mealOk(b.meal);
    if (pool(f.entries).length >= MAXF.entries) throw no(409, "That is a lot of food. Remove some old days first.");
    const amount = amountOf(b.amount);
    let e;
    if (b.key) {
      const x = foods().find((y) => y.key === b.key);
      if (!x) throw no(400, "That food is not on the list any more. Pick it again.");
      e = { name: x.name, unit: x.unit, key: x.key, per: { kcal: x.kcal, p: x.p, c: x.c, f: x.f, fb: x.fb }, from: "list" };
    } else {
      const name = line(b.name, 100);
      if (name.length > 80) throw no(400, "Keep the name to 80 characters.");
      e = { name: name || "Quick add", per: perOf(b), from: b.from === "recent" || b.from === "barcode" ? b.from : "quick" };
      if (b.unit) e.unit = line(b.unit, 40);
      // A product found by its barcode (on Open Food Facts), or picked again from the recent foods: its code goes with it.
      if (b.code != null && b.code !== "") { if (!isCode(String(b.code))) throw no(400, "A barcode is 8 to 14 digits."); e.code = String(b.code); }
      if (e.from === "barcode" && !e.code) throw no(400, "A barcode is 8 to 14 digits.");
      if (b.src === "off" && e.code) e.src = "off";
    }
    Object.assign(e, { id: newId("f"), day: b.day, meal: b.meal, amount, by: who });
    f.entries.push(mark(e));
    return { message: `${who} logged ${e.name.toLowerCase()}`, item: e };
  }
  if (route === "food-edit") {
    const e = find(f.entries, b.id, "food");
    if ("amount" in b) e.amount = amountOf(b.amount);
    if ("meal" in b) { mealOk(b.meal); e.meal = b.meal; }
    if ("day" in b) { dayOk(b.day, day); e.day = b.day; }
    if ("kcal" in b || "name" in b) {
      if (e.from === "list") throw no(409, "A food from the list keeps its numbers. Change the servings instead.");
      if ("name" in b) { const n = line(b.name, 100); if (!n || n.length > 80) throw no(400, "Name the food, in 80 characters or fewer."); e.name = n; }
      if ("kcal" in b) e.per = Object.assign({}, e.per, perOf(Object.assign({}, e.per, { kcal: b.kcal })));
      delete e.est; delete e.src; // the person's own number now, not the label's or the estimate's
    }
    return { message: `${who} changed ${e.name.toLowerCase()}`, item: e };
  }
  if (route === "food-remove") {
    const e = find(f.entries, b.id, "food");
    f.entries = f.entries.filter((x) => x !== e);
    return { message: `${who} removed ${e.name.toLowerCase()}`, drop: [e.photo] };
  }
  if (route === "food-copy") {
    if (!isDay(b.from)) throw no(400, "Pick the day to copy from.");
    dayOk(b.to, day); mealOk(b.meal);
    const into = b.into ? (mealOk(b.into), b.into) : b.meal;
    const src = f.entries.filter((e) => e.day === b.from && e.meal === b.meal);
    if (!src.length) throw no(409, `Nothing was logged for ${MEAL_NAMES[b.meal].toLowerCase()} that day.`);
    if (pool(f.entries).length + src.length > MAXF.entries) throw no(409, "That is a lot of food. Remove some old days first.");
    for (const e of src) { const c = clone(e); delete c.mine; delete c.total; Object.assign(c, { id: newId("f"), day: b.to, meal: into, from: "copy", by: who }); f.entries.push(mark(c)); }
    return { message: `${who} copied ${MEAL_NAMES[b.meal].toLowerCase()}`, note: String(src.length) };
  }
  if (route === "food-words") {
    // Words, a photo, a link and a barcode, in any mix; at least one. "replace" is a description said again.
    dayOk(b.day, day); mealOk(b.meal);
    const old = b.replace ? find(f.waiting, b.replace, "description") : null;
    const t = line(b.text, 300), url = linkOf(b.url), photo = b.photo ? String(b.photo) : "", code = b.code ? String(b.code).replace(/\s/g, "") : "";
    if (photo && (!isPhoto(photo) || !fs.existsSync(path.join(photosDir(), photo)))) throw no(400, "That photo is not here any more. Add it again.");
    if (code && !isCode(code)) throw no(400, "A barcode is 8 to 14 digits.");
    if (!t && !photo && !url && !code) throw no(400, "Say what you ate in your own words, or add a photo or a link.");
    if (t && t.length < 2 && !photo && !url && !code) throw no(400, "Say what you ate, in your own words.");
    if (t.length > 200) throw no(400, "Keep it to 200 characters.");
    if (!old && pool(f.waiting).length >= MAXF.waiting) throw no(409, "A few are still waiting for an estimate. Give them a minute.");
    if (old) f.waiting = f.waiting.filter((x) => x !== old);
    const w = mark({ id: newId("fw"), day: b.day, meal: b.meal, text: t, on: new Date().toISOString(), by: who });
    if (photo) w.photo = photo;
    if (url) w.url = url;
    if (code) w.code = code;
    f.waiting.push(w);
    return { message: `${who} ${photo ? "sent a photo of a meal" : url ? "sent a link to a meal" : code ? "scanned a barcode" : "described a meal"}`, item: w, drop: old ? [old.photo] : [] };
  }
  if (route === "food-words-remove") {
    const w = find(f.waiting, b.id, "description");
    f.waiting = f.waiting.filter((x) => x !== w);
    return { message: `${who} took a description back`, drop: [w.photo] };
  }
  if (route === "food-goal") {
    if (b.kcal == null || b.kcal === "") { f.goal = null; return { message: `${who} cleared the calorie number` }; }
    const k = num(b.kcal);
    if (!(k >= 800 && k <= 6000)) throw no(400, "The daily number is between 800 and 6,000 calories.");
    const g = { kcal: Math.round(k) };
    for (const [key, words] of [["p", "Protein"], ["c", "Carbs"], ["f", "Fat"]]) {
      if (b[key] == null || b[key] === "") continue;
      const v = num(b[key]); if (!(v > 0 && v <= 600)) throw no(400, `${words} is a number of grams from 1 to 600, or empty.`);
      g[key] = Math.round(v);
    }
    if (b.estimate === true) g.estimate = true;
    f.goal = mark(g);
    return { message: `${who} set their daily number` };
  }
  if (route === "food-quiet") {
    if (typeof b.on !== "boolean") throw no(400, "Numbers are shown or hidden.");
    f.quiet = b.on;
    return { message: b.on ? `${who} hid the numbers` : `${who} showed the numbers` };
  }
  if (route === "food-prefs") {
    const p = { diet: DIETS[b.diet] ? b.diet : "any", avoid: line(b.avoid, 300), allergies: line(b.allergies, 300), minutes: Number(b.minutes), servings: Number(b.servings), meals: b.meals === "all" ? "all" : "dinners", sites: line(b.sites, 300) };
    if (p.avoid.length > 200 || p.allergies.length > 200 || p.sites.length > 200) throw no(400, "Keep each answer to 200 characters.");
    if (!int(p.minutes, 10, 180)) throw no(400, "Time to cook is 10 to 180 minutes.");
    if (!int(p.servings, 1, 12)) throw no(400, "Servings are 1 to 12.");
    f.prefs = mark(p);
    return { message: `${who} changed what they like to eat` };
  }
  if (route === "plan-log") {
    if (!f.plan) throw no(409, "There is no plan yet.");
    const m = find(f.plan.meals, b.id, "meal");
    const d = b.day || m.day, meal = b.meal || m.meal;
    dayOk(d, day); mealOk(meal);
    if (pool(f.entries).length >= MAXF.entries) throw no(409, "That is a lot of food. Remove some old days first.");
    const e = mark({ id: newId("f"), day: d, meal, name: m.name, unit: "1 serving", amount: 1, per: clone(m.per), from: "plan", by: who });
    f.entries.push(e);
    m.logged = [...new Set((m.logged || []).concat(d))].sort();
    return { message: `${who} logged ${m.name.toLowerCase()} from the plan`, item: e };
  }
  if (route === "plan-like") {
    if (!f.plan) throw no(409, "There is no plan yet.");
    const m = find(f.plan.meals, b.id, "meal"), k = m.name.toLowerCase();
    if (typeof b.on !== "boolean") throw no(400, "Liked or not.");
    f.liked = f.liked.filter((n) => n.toLowerCase() !== k);
    if (b.on) f.liked.push(m.name);
    return { message: `${who} ${b.on ? "liked" : "unliked"} ${m.name.toLowerCase()}` };
  }
  if (route === "shop-tick") {
    if (!f.plan) throw no(409, "There is no plan yet.");
    const x = find(f.plan.shop, b.id, "item");
    if (typeof b.have !== "boolean") throw no(400, "Got it or not.");
    x.have = b.have;
    return { message: `${who} ${b.have ? "ticked" : "unticked"} ${x.item.toLowerCase()}` };
  }
  if (route === "shop-add") {
    if (!f.plan) throw no(409, "There is no plan yet.");
    const item = line(b.item, 100);
    if (!item) throw no(400, "Name the item first.");
    if (item.length > 60) throw no(400, "Keep it to 60 characters.");
    if (f.plan.shop.length >= MAXF.shop + 20) throw no(409, "That is a long list. Tick some items off first.");
    const x = mark({ id: newId("s"), item, aisle: "Other", have: false, hand: true });
    f.plan.shop.push(x);
    return { message: `${who} added ${item.toLowerCase()} to the list`, item: x };
  }
  if (route === "shop-remove") {
    if (!f.plan) throw no(409, "There is no plan yet.");
    const x = find(f.plan.shop, b.id, "item");
    if (!x.hand) throw no(409, "Only an item you added can be removed. Tick the plan's items when you have them.");
    f.plan.shop = f.plan.shop.filter((y) => y !== x);
    return { message: `${who} removed ${x.item.toLowerCase()} from the list` };
  }
  if (route === "plan-ask") {
    f.planAsk = { on: new Date().toISOString(), by: who };
    return { message: `${who} asked for a new meal plan` };
  }
  throw no(404, "Not found");
}
export const FOOD_ROUTES = ["food-add", "food-edit", "food-remove", "food-copy", "food-words", "food-words-remove", "food-goal", "food-quiet", "food-prefs", "plan-log", "plan-like", "plan-ask", "shop-tick", "shop-add", "shop-remove"];

/* ── The Training Partner's writes: an estimate for a waiting description, and the week's plan ── */
/** items: [{ name, portion?, kcal, p?, c?, f?, fb?, source? }], kcal for what they ate, rounded to 10. source says
    where the numbers came from (label, product, recipe or estimate); it is needed on a photo, a link or a barcode.
    Returns { f, problems }. */
export function estimate(l, id, items) {
  const f = clone(l.food || blankFood()), p = [], w = f.waiting.find((x) => x.id === id);
  if (!w) return { problems: [`No description is waiting with the id ${id}. Run food to see what is waiting; the person may have taken it back`] };
  if (!Array.isArray(items) || !items.length) return { problems: ["Give the estimate as a list of foods: [{ \"name\", \"portion\", \"kcal\", \"p\", \"c\", \"f\" }]"] };
  if (items.length > MAXF.items) return { problems: [`At most ${MAXF.items} foods in one meal`] };
  const out = [], more = !!(w.photo || w.url || w.code);
  items.forEach((x, i) => {
    const at = `Food ${i + 1}${x && x.name ? ` (${line(x.name, 40)})` : ""}`, name = line(x && x.name, 100), kcal = Number(x && x.kcal);
    if (!name || name.length > 80) { p.push(`${at}: a name of 80 characters or fewer`); return; }
    if (!Number.isInteger(kcal) || kcal < 0 || kcal > 3000) { p.push(`${at}: kcal is a whole number from 0 to 3,000`); return; }
    if (kcal % 10) p.push(`${at}: round kcal to the nearest 10 (${Math.round(kcal / 10) * 10}). An estimate is an estimate`);
    const g = {};
    for (const k of ["p", "c", "f", "fb"]) { if (x[k] == null) continue; const v = Number(x[k]); if (!Number.isInteger(v) || v < 0 || v > 500) p.push(`${at}: ${k} is whole grams from 0 to 500`); else g[k] = v; }
    p.push(...foodWordProblems([name, x.portion].filter(Boolean).join(" "), at));
    const src = x.source == null || x.source === "" ? (more ? null : "estimate") : String(x.source);
    if (!SOURCES.includes(src)) p.push(`${at}: "source" says where the numbers came from: label, product, recipe or estimate`);
    else if ((src === "label" || src === "recipe") && !line(x.portion, 40)) p.push(`${at}: a ${src}'s numbers are for one serving. Put the serving you used in "portion", as the ${src} says it`);
    if (/https?:\/\/|www\./i.test(name)) p.push(`${at}: the food's name, not an address`);
    out.push({ id: newId("f"), day: w.day, meal: w.meal, name, unit: x.portion ? line(x.portion, 40) : undefined, amount: 1, per: Object.assign({ kcal }, g), from: "words", est: true, src: src || undefined, text: w.text || undefined, photo: w.photo, url: w.url, code: w.code, by: "Training Partner", mine: w.mine || undefined });
  });
  if (out.reduce((a, e) => a + e.per.kcal, 0) > 6000) p.push("The meal adds up to more than 6,000 kcal. Look at the portions again");
  if (f.entries.length + out.length > MAXF.entries) p.push("The food diary is full, so this was not added. Tell them to remove some old days first");
  if (p.length) return { problems: p };
  f.waiting = f.waiting.filter((x) => x !== w);
  f.entries.push(...out.map((e) => JSON.parse(JSON.stringify(e))));
  return { f, problems: [], added: out.length, kcal: out.reduce((a, e) => a + e.per.kcal, 0) };
}
/** The description could not be estimated: the question the page shows the person beside it. */
export function unclear(l, id, question) {
  const f = clone(l.food || blankFood()), w = f.waiting.find((x) => x.id === id), q = line(question, 300);
  if (!w) return { problems: [`No description is waiting with the id ${id}`] };
  if (!q || q.length > 200) return { problems: ["Ask one short question, 200 characters at most"] };
  const p = foodWordProblems(q, "The question");
  if (p.length) return { problems: p };
  w.ask = q;
  return { f, problems: [] };
}
const terms = (s) => String(s || "").toLowerCase().split(/[,;\n/]|\band\b|\bor\b/).map((t) => t.replace(/^\s*(no|not|any|none|nothing)\s+/, "").replace(/[^a-zÀ-ɏ' ]/g, " ").replace(/\s+/g, " ").trim()).filter((t) => t.length >= 3 && !/^(none|nothing|no|n\/a)$/.test(t));
// Hyphens read as spaces on both sides, so "tree-nut mix" has "tree nuts". A guard for plain matches, not a promise.
const has = (text, t) => new RegExp(`\\b${t.replace(/-/g, " ").replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/s$/i, "")}(?:e?s)?\\b`, "i").test(text.replace(/-/g, " "));
/** plan: { week, headline, meals: [{ day, meal, name, minutes, servings, kcal, p, c, f, fb, note, url, ingredients, steps }], shop: [{ item, qty, aisle }] } */
export function planProblems(l, plan, day = today()) {
  const f = l.food || blankFood(), prefs = f.prefs || {}, p = [];
  if (!plan || typeof plan !== "object") return ['Give the plan as JSON: { "week", "headline", "meals": [...], "shop": [...] }'];
  if (!isDay(plan.week) || wd(plan.week) !== 1) p.push('"week" is the Monday the plan starts, written YYYY-MM-DD');
  else if (plan.week < monday(day)) p.push("That week is over. Plan this week or the next one");
  const meals = Array.isArray(plan.meals) ? plan.meals : [];
  if (!meals.length) p.push("A plan needs its meals");
  if (meals.length > MAXF.meals) p.push(`At most ${MAXF.meals} meals in a week`);
  if (plan.headline) p.push(...foodWordProblems(plan.headline, "The headline"));
  if (/\b\d[\d,.]*\s*(?:k?cals?|calories)\b/i.test(plan.headline || "")) p.push("The headline: no calorie numbers in words. Each meal's kcal field holds them");
  const avoid = terms(prefs.avoid), allergic = terms(prefs.allergies), seen = new Set();
  const recent = new Set(f.past.slice(-2).flatMap((x) => x.names).map((n) => n.toLowerCase())), liked = new Set(f.liked.map((n) => n.toLowerCase()));
  meals.forEach((m, i) => {
    const at = m && m.name ? `${line(m.name, 40)}${isDay(m && m.day) ? ` (${new Date(m.day + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" })})` : ""}` : `Meal ${i + 1}`;
    if (!m || !line(m.name, 80)) { p.push(`${at}: a name`); return; }
    if (!isDay(m.day) || !isDay(plan.week) || m.day < plan.week || m.day > addDays(plan.week, 6)) p.push(`${at}: "day" is a day in the plan's week, YYYY-MM-DD`);
    if (!MEALS.includes(m.meal)) p.push(`${at}: "meal" is breakfast, lunch, dinner or snacks`);
    else if (prefs.meals !== "all" && m.meal !== "dinner") p.push(`${at}: they asked for dinners only`);
    const slot = m.day + "|" + m.meal; if (seen.has(slot)) p.push(`${at}: one ${m.meal} a day`); seen.add(slot);
    if (!Number.isInteger(m.minutes) || m.minutes < 5 || m.minutes > 240) p.push(`${at}: "minutes" is the honest time it takes, 5 to 240`);
    else if (prefs.minutes && m.minutes > prefs.minutes && ![0, 6].includes(wd(m.day))) p.push(`${at}: ${m.minutes} minutes on a weeknight, and they have ${prefs.minutes}. Keep the longer cooking for the weekend`);
    if (!Number.isInteger(m.servings) || m.servings < 1 || m.servings > 12) p.push(`${at}: "servings" is 1 to 12`);
    if (!Number.isInteger(m.kcal) || m.kcal < 50 || m.kcal > 3000 || m.kcal % 10) p.push(`${at}: "kcal" is one serving's estimate, rounded to 10, from 50 to 3,000`);
    for (const k of ["p", "c", "f", "fb"]) if (m[k] != null && (!Number.isInteger(m[k]) || m[k] < 0 || m[k] > 500)) p.push(`${at}: "${k}" is whole grams`);
    const ing = Array.isArray(m.ingredients) ? m.ingredients : [], steps = Array.isArray(m.steps) ? m.steps : [];
    if (!ing.length || ing.length > MAXF.ingredients) p.push(`${at}: 1 to ${MAXF.ingredients} ingredients, each with its amount`);
    if (!steps.length || steps.length > MAXF.steps) p.push(`${at}: 1 to ${MAXF.steps} steps`);
    if (m.url && !/^https?:\/\/[^\s]+$/.test(m.url)) p.push(`${at}: "url" is the recipe page's full address, or leave it out`);
    const words = [m.name, m.note, ...ing, ...steps].filter(Boolean).join(". ");
    p.push(...foodWordProblems(words, at));
    if (/\b\d[\d,.]*\s*(?:k?cals?|calories)\b/i.test(m.note || "")) p.push(`${at}: the note has no calorie numbers. The kcal field holds them`);
    const text = [m.name, ...ing].join(" ");
    for (const t of allergic) if (has(text, t)) p.push(`${at}: it has ${t}, and they listed ${t} as an allergy`);
    for (const t of avoid) if (has(text, t)) p.push(`${at}: it has ${t}, which they won't eat`);
    if (recent.has(String(m.name).toLowerCase().trim()) && !liked.has(String(m.name).toLowerCase().trim())) p.push(`${at}: it was in one of the last two plans. Pick something else, unless they liked it`);
  });
  const shop = Array.isArray(plan.shop) ? plan.shop : [];
  if (!shop.length) p.push("A plan comes with its shopping list");
  if (shop.length > MAXF.shop) p.push(`At most ${MAXF.shop} items on the list`);
  shop.forEach((x, i) => {
    const at = `List item ${i + 1}${x && x.item ? ` (${line(x.item, 30)})` : ""}`;
    if (!x || !line(x.item, 60)) p.push(`${at}: the item, 60 characters at most`);
    else if (String(x.item).length > 60) p.push(`${at}: 60 characters at most`);
    if (x && !AISLES.includes(x.aisle)) p.push(`${at}: "aisle" is one of ${AISLES.join(", ")}`);
    if (x) p.push(...foodWordProblems([x.item, x.qty].filter(Boolean).join(" "), at));
  });
  return p;
}
/** The plan, saved: the last one's dinners go to "past" (so they are not repeated), ticks on the same items stay. */
export function savePlan(l, plan) {
  const f = clone(l.food || blankFood()), old = f.plan;
  if (old && old.week !== plan.week) f.past = f.past.concat({ week: old.week, names: old.meals.map((m) => m.name) }).slice(-MAXF.past);
  const had = new Map((old && old.week === plan.week ? old.shop : []).map((x) => [x.item.toLowerCase(), x]));
  f.plan = {
    week: plan.week, at: new Date().toISOString(), by: "Training Partner", headline: line(plan.headline, 160),
    meals: plan.meals.map((m) => ({ id: newId("m"), day: m.day, meal: m.meal, name: line(m.name, 80), minutes: m.minutes, servings: m.servings, per: Object.fromEntries([["kcal", m.kcal], ...["p", "c", "f", "fb"].filter((k) => m[k] != null).map((k) => [k, m[k]])]),
      note: m.note ? line(m.note, 120) : undefined, url: m.url || undefined, ingredients: m.ingredients.map((x) => line(x, 80)), steps: m.steps.map((x) => line(x, 300)) })),
    shop: plan.shop.map((x) => ({ id: newId("s"), item: line(x.item, 60), qty: x.qty ? line(x.qty, 30) : undefined, aisle: x.aisle, have: !!(had.get(line(x.item, 60).toLowerCase()) || {}).have }))
      .concat(old && old.week === plan.week ? old.shop.filter((x) => x.hand) : []),
  };
  f.planAsk = null;
  return f;
}

/** What the CLI's food command shows: the last week of food, what is waiting, the goal, the tastes, the plan. */
export function foodShow(l) {
  const f = l.food, d0 = f.day0, days = Array.from({ length: 7 }, (_, i) => addDays(d0, i - 6));
  return {
    today: d0, goal: f.goal, quiet: f.quiet, prefs: f.prefs,
    days: days.map((d) => ({ day: d, eaten: f.byDay[d] ? f.byDay[d].kcal : 0, burned: f.burn[d] || null, foods: f.entries.filter((e) => e.day === d).map((e) => ({ meal: e.meal, name: e.name, amount: e.amount, unit: e.unit, kcal: e.total.kcal })) })),
    waiting: f.waiting.map((w) => ({ id: w.id, day: w.day, meal: w.meal, text: w.text || undefined, photo: w.photo ? path.join(photosDir(), w.photo) : undefined, link: w.url, barcode: w.code, ask: w.ask })),
    plan: f.plan && { week: f.plan.week, headline: f.plan.headline, meals: f.plan.meals.map((m) => ({ day: m.day, meal: m.meal, name: m.name, minutes: m.minutes, liked: m.liked })) },
    planDue: f.planDue, planWeek: f.planWeek, planAsked: !!f.planAsk, lastPlans: f.past.slice(-2), liked: f.liked,
    theirs: "What the person logged, changed or ticked, their number, their tastes and their shopping ticks are theirs. You write estimates for waiting descriptions and the plan, through the helper.",
  };
}
