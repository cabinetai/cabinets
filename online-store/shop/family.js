/* Copied from .github/family. Edit there, then run node .github/scripts/sync-family.mjs. */
// The code the new templates share, loaded before each template's own script: small helpers, the toast, the Tab trap
// for side panels, and the box grid's layout engine (placing boxes, Edit layout by mouse and keyboard, and keeping the
// layout in cabinet.mine). Everything here is global. A template that uses the grid calls familyGrid() once with its
// own pieces; a template that does something differently keeps its own function, which wins inside its script.
"use strict";

var $ = function (id) { return document.getElementById(id); };
function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function undemo(h) { return String(h).replace(/(^|>)([^<]*)/g, function (m, a, t) { return a + t.replace(/\[DEMO\]\s*/g, ""); }); }
function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }
function icon(id) { return '<svg class="icon" aria-hidden="true"><use href="#' + id + '" /></svg>'; }
function fromHtml(t) { return '<p class="from">' + esc(t) + "</p>"; }
var sayTimer;
function say(text) { var el = $("say"); el.textContent = text; el.classList.add("show"); clearTimeout(sayTimer); sayTimer = setTimeout(function () { el.classList.remove("show"); }, 6000); }
var PHONE = matchMedia("(max-width: 720px)");
function phone() { return PHONE.matches; }

/** An open side panel keeps Tab inside it: from the last control back to the first, and in again from outside. */
function trapTab(e, panel, f) {
  var first = f[0], last = f[f.length - 1];
  if (!f.length) return;
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  else if (!panel.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
}

/* ── Layout: a 12 column grid, kept per person in cabinet.mine ─────────── */
// The template's own pieces, set once by familyGrid(): its state, its boxes and first layout, the grid's size, the
// cabinet.mine key, and how it draws. cab is the template's Cabinet bridge (null outside Cabinet); the template sets it.
var cab = null, S, BOXES, DEFAULT_LAYOUT, COLS, ROW, GAP, KEY, paintGrid, paintEditbar, fitBox;
function familyGrid(t) {
  S = t.S; BOXES = t.BOXES; DEFAULT_LAYOUT = t.DEFAULT_LAYOUT; COLS = t.COLS; ROW = t.ROW; GAP = t.GAP; KEY = t.KEY;
  paintGrid = t.paintGrid; paintEditbar = t.paintEditbar; fitBox = t.fitBox;
  if (t.placed) placed = t.placed;
  if (t.minOf) minOf = t.minOf;
  UNSAVED = KEY + ".unsaved";
  // Leaving or hiding the page sends a change still waiting; one cut short stays in this browser for next time.
  window.addEventListener("pagehide", flushLayout);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flushLayout(); });
  // A mouse or pen drags a box from anywhere on it, or resizes it from its corner. A press becomes a drag after 10px.
  document.addEventListener("pointerdown", function (e) {
    if (!S.editing || drag || e.button !== 0 || phone()) return;
    var el = e.target.closest && e.target.closest("#grid > .box"); if (!el) return;
    if (e.target.closest(".box-resize")) { e.preventDefault(); beginDrag("size", el, e.clientX, e.clientY); return; }
    press = { el: el, x: e.clientX, y: e.clientY };
  });
  document.addEventListener("pointermove", function (e) {
    if (drag) { moveDrag(e.clientX, e.clientY); return; }
    if (press && Math.abs(e.clientX - press.x) + Math.abs(e.clientY - press.y) > 10) { var p = press; press = null; beginDrag("move", p.el, p.x, p.y); moveDrag(e.clientX, e.clientY); }
  });
  document.addEventListener("pointerup", function () { press = null; if (drag) endDrag(false); });
  document.addEventListener("pointercancel", function () { press = null; if (drag) endDrag(true); });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { Object.keys(boxEls).forEach(function (id) { if (boxEls[id].isConnected) fitBox(boxEls[id]); }); });
}
var MIN = { w: 3, h: 3 };
/** The smallest a box may be. A template with boxes of their own minimum passes its own minOf. */
function minOf(id) { return MIN; }
function whole(n) { return typeof n === "number" && n === Math.floor(n) && n >= 0; }
function copyEntry(b) { var o = { id: b.id, x: b.x, y: b.y, w: b.w, h: b.h }; if (whole(b.o)) o.o = b.o; return o; }
function copyLayout(l) { return l.map(copyEntry); }
function layout() { return S.layout || DEFAULT_LAYOUT; }
/** Where each box lands: in order, each one as high as it fits. pinId stays exactly where it is put. */
function placed(source, pinId) {
  var out = [];
  function hits(b, y, h) { return out.some(function (o) { return b.x < o.x + o.w && o.x < b.x + b.w && y < o.y + o.h && o.y < y + h; }); }
  var boxes = (source || layout()).slice().sort(function (a, b) { return a.y - b.y || a.x - b.x; });
  boxes.forEach(function (b) { if (b.id === pinId) out.push(copyEntry(b)); });
  boxes.forEach(function (b) {
    if (b.id === pinId) return;
    var h = Math.max(b.h, S.need[b.id] || 0), y = b.y;
    while (hits(b, y, h)) y++;
    while (y > 0 && !hits(b, y - 1, h)) y--;
    out.push({ id: b.id, x: b.x, y: y, w: b.w, h: h });
  });
  return out.sort(function (a, b) { return a.y - b.y || a.x - b.x; });
}
function phoneOrder(spots) {
  var at = {}; layout().forEach(function (b) { at[b.id] = b; });
  return spots.slice().sort(function (a, b) { var oa = whole(at[a.id].o) ? at[a.id].o : 1e6, ob = whole(at[b.id].o) ? at[b.id].o : 1e6; return oa - ob || a.y - b.y || a.x - b.x; });
}
function spotIn(spots, id) { for (var i = 0; i < spots.length; i++) if (spots[i].id === id) return spots[i]; return null; }
function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }

var boxEls = {};
var sizeWatch = window.ResizeObserver ? new ResizeObserver(function (es) { es.forEach(function (e) { if (e.target.isConnected && !drag) fitBox(e.target); }); }) : null;
function boxEl(id) {
  if (!boxEls[id]) {
    var el = document.createElement("section");
    el.className = "box"; el.id = "box-" + id; el.setAttribute("data-box", id);
    boxEls[id] = el; if (sizeWatch) sizeWatch.observe(el);
  }
  return boxEls[id];
}
/** Out of Edit layout each box is as tall as what it holds: the grid runs on 4px rows and keeps the gap by hand.
    Counted in 4px rows. Edit mode keeps the 64px rows the layout is saved in. */
function packed(spots) {
  var out = [], U = 4, gap = GAP / U;
  spots.forEach(function (s) {
    var top = 0, h = Math.ceil((S.px[s.id] || s.h * (ROW + GAP) - GAP) / U);
    out.forEach(function (o) { if (s.x < o.x + o.w && o.x < s.x + s.w) top = Math.max(top, o.top + o.h + gap); });
    out.push({ id: s.id, x: s.x, w: s.w, top: top, h: h });
  });
  return out;
}
/** How tall the content of a box body is, from its children. */
function rowsHeight(body) {
  var bottom = 0;
  [].forEach.call(body.children, function (c) { if (!c.hidden) bottom = Math.max(bottom, c.offsetTop + c.offsetHeight + (parseFloat(getComputedStyle(c).marginBottom) || 0)); });
  return bottom + (parseFloat(getComputedStyle(body).paddingBottom) || 0);
}

/* Editing the layout: every change is kept at once in cabinet.mine, Undo steps back, Reset starts over. */
// One save goes to Cabinet at a time, always the newest change. Until Cabinet answers, the change is also kept in this
// browser, so a reload straight after a move keeps it: the page uses it when it opens and sends it again.
var UNSAVED, toSave = null, saving = false;
function keepCopy(l) { try { if (l === undefined) localStorage.removeItem(UNSAVED); else localStorage.setItem(UNSAVED, JSON.stringify({ layout: l })); } catch (e) { } }
function savedCopy() { try { var t = localStorage.getItem(UNSAVED), v = t ? JSON.parse(t) : null; return v && v.layout; } catch (e) { return null; } }
function saveLayout() {
  if (!cab || !cab.mine || typeof cab.mine.set !== "function") { say("Open this in Cabinet to keep your layout."); return; }
  toSave = { layout: S.layout }; keepCopy(S.layout); flushLayout();
}
function flushLayout() {
  if (saving || !toSave || !cab || !cab.mine || typeof cab.mine.set !== "function") return;
  var next = toSave.layout; toSave = null; saving = true;
  var done = function (ok) { saving = false; if (!toSave) keepCopy(undefined); if (!ok) say("Your layout could not be saved. It goes back to how it was next time."); flushLayout(); };
  cab.mine.set(KEY, next).then(function () { done(true); }, function () { done(false); });
}
function changeLayout(next) {
  S.undo.push(copyLayout(layout())); if (S.undo.length > 30) S.undo.shift();
  S.layout = next; saveLayout(); paintGrid(); paintEditbar();
}
function previewWith(id, x, y, w, h) { return placed(copyLayout(layout()).map(function (b) { if (b.id === id) { b.x = x; b.y = y; b.w = w; b.h = h; } return b; }), id); }
function showSpots(spots) { spots.forEach(function (s) { var el = boxEls[s.id]; el.style.gridColumn = s.x + 1 + " / span " + s.w; el.style.gridRow = s.y + 1 + " / span " + s.h; }); }
/** Keeps the places a move or resize ends in. False when nothing would change on screen. */
function keepSpots(spots, pinId) {
  var at = {}; spots.forEach(function (s) { at[s.id] = s; });
  var before = copyLayout(layout()), next = copyLayout(before).map(function (b) { var s = at[b.id]; if (s) { b.x = s.x; b.y = s.y; if (b.id === pinId) { b.w = s.w; b.h = s.h; } } return b; });
  var shown = function (l) { return JSON.stringify(placed(l).map(function (s) { return [s.id, s.x, s.y, s.w, s.h]; })); };
  if (shown(next) === shown(before)) { paintGrid(); return false; }
  // Kept where the boxes settle, so the saved rows are the rows on screen.
  var fin = placed(next); next.forEach(function (b) { var s = spotIn(fin, b.id); if (s) b.y = s.y; });
  changeLayout(next); return true;
}
/** On a phone the boxes stand in one column: a box moves up or down in it. */
function moveInStack(id, d) {
  var ids = phoneOrder(placed()).map(function (s) { return s.id; }), from = ids.indexOf(id), to = clamp(from + d, 0, ids.length - 1);
  if (to === from) return;
  ids.splice(to, 0, ids.splice(from, 1)[0]);
  changeLayout(copyLayout(layout()).map(function (b) { var i = ids.indexOf(b.id); b.o = i >= 0 ? i : ids.length + (whole(b.o) ? b.o : 0); return b; }));
  say(BOXES[id].title + " moved " + (d < 0 ? "up" : "down") + ".");
}
/** The arrow keys on a box in Edit layout move it; with Shift they resize it. */
function keyMove(el, d, resize) {
  var id = el.getAttribute("data-box"), mn = minOf(id);
  if (phone()) { if (d[1]) { moveInStack(id, d[1]); el.focus(); } return; }
  var s = spotIn(placed(), id); if (!s) return;
  if (resize) { var e0 = spotIn(layout(), id); if (keepSpots(previewWith(id, s.x, s.y, clamp(e0.w + d[0], mn.w, COLS - s.x), clamp(e0.h + d[1], mn.h, 40)), id)) { el.focus(); say(BOXES[id].title + " resized."); } return; }
  // Down past empty space would only float back up, so it goes as far as it takes to move.
  for (var step = 1; step <= 40; step++) {
    var x = clamp(s.x + d[0] * step, 0, COLS - s.w), y = Math.max(0, s.y + d[1] * step);
    if (x === s.x && y === s.y) return;
    if (keepSpots(previewWith(id, x, y, spotIn(layout(), id).w, spotIn(layout(), id).h), id)) { el.focus(); say(BOXES[id].title + " moved."); return; }
    if (d[0]) return;
  }
}
var drag = null, press = null;
function metrics() { var r = $("grid").getBoundingClientRect(); return { left: r.left, top: r.top, col: (r.width + GAP) / COLS, row: ROW + GAP }; }
function dropSpot(s) { var g = $("grid"), el = g.querySelector(".drop-spot"); if (!el) { el = document.createElement("div"); el.className = "drop-spot"; el.setAttribute("aria-hidden", "true"); g.appendChild(el); } el.style.gridColumn = s.x + 1 + " / span " + s.w; el.style.gridRow = s.y + 1 + " / span " + s.h; }
function beginDrag(kind, el, x, y) {
  var id = el.getAttribute("data-box"), r = el.getBoundingClientRect(), s = spotIn(placed(), id), e0 = spotIn(layout(), id);
  drag = { kind: kind, id: id, el: el, x0: x, y0: y, sy0: scrollY, sx: s.x, sy: s.y, w: e0.w, h: e0.h, ph: s.h, gx: x - r.left, gy: y - r.top, spots: null };
  el.classList.add("lifted"); document.body.classList.add(kind === "size" ? "is-sizing" : "is-moving");
  moveDrag(x, y);
}
function moveDrag(x, y) {
  var m = metrics(), id = drag.id, tx = drag.sx, ty = drag.sy, w = drag.w, h = drag.h, mn = minOf(id);
  if (drag.kind === "move") {
    var left = x - drag.gx, top = y - drag.gy;
    tx = clamp(Math.round((left - m.left) / m.col), 0, COLS - w); ty = Math.max(0, Math.round((top - m.top) / m.row));
    if (!drag.spots || drag.tx !== tx || drag.ty !== ty) { drag.tx = tx; drag.ty = ty; drag.spots = previewWith(id, tx, ty, w, h); showSpots(drag.spots); dropSpot(spotIn(drag.spots, id)); }
    drag.el.style.transform = "translate(" + (left - (m.left + tx * m.col)) + "px," + (top - (m.top + ty * m.row)) + "px)";
  } else {
    w = clamp(Math.round((drag.w * m.col + x - drag.x0) / m.col), mn.w, COLS - drag.sx);
    h = clamp(Math.round((drag.ph * m.row + y - drag.y0 + scrollY - drag.sy0) / m.row), mn.h, 40);
    if (!drag.spots || drag.nw !== w || drag.nh !== h) { drag.nw = w; drag.nh = h; drag.spots = previewWith(id, drag.sx, drag.sy, w, h); showSpots(drag.spots); dropSpot(spotIn(drag.spots, id)); }
  }
}
function endDrag(cancel) {
  var d = drag; drag = null; if (!d) return;
  var spot = $("grid").querySelector(".drop-spot"); if (spot) spot.remove();
  d.el.classList.remove("lifted"); d.el.style.transform = ""; document.body.classList.remove("is-moving", "is-sizing");
  if (cancel || !d.spots) { paintGrid(); return; }
  if (keepSpots(d.spots, d.id)) say(BOXES[d.id].title + (d.kind === "size" ? " resized." : " moved."));
}

/* ── Connect: what to connect, said the same way in every template ───────── */
// The template calls familyConnect() once with its own words and ids:
//   { cab, noun: "business", readOnly, main: { id, label, say, cls, box, files, found(), own() }, others: [{ id, box, files }],
//     example(): true while the Example shows, connected(id, pressed): a service just connected, paint(): draw again }
// Cabinet's list says what is connected. Connect only opens from a press, as Cabinet requires. Outside Cabinet (no
// list) none of this shows and the template keeps its own Example. Once the main service has been connected the Example
// stays gone, even if the connection breaks later: the page says so in the box instead.
var FC = null;
function familyConnect(t) {
  FC = { t: t, list: null, fresh: false, gone: false };
  var c = t.cab && t.cab.connectors;
  if (!c || typeof c.list !== "function") return;
  c.list().then(fcTake, function () { });
  if (typeof c.onChange === "function") c.onChange(fcTake);
}
function fcTake(l) {
  var t = FC.t, was = FC.list ? fcState(t.main.id) : null;
  FC.list = Array.isArray(l) ? l : [];
  var now = fcState(t.main.id);
  // Connected while the page is open, or found connected while the Example shows: the Example goes away.
  if (now === "on" && was !== "on" && (was !== null || fcExample())) { if (was !== null) FC.fresh = true; FC.gone = true; if (t.connected) t.connected(t.main.id, false); }
  if (now === "on") FC.gone = true;
  t.paint();
}
function fcExample() { return !FC.gone && !!FC.t.example(); }
function fcEntry(id) { return FC && FC.list ? FC.list.filter(function (c) { return c.id === id; })[0] || null : null; }
/** "on", "off" (can be connected), "broken" (stopped connecting), "na" (cannot be connected here), or null. */
function fcState(id) {
  var c = fcEntry(id); if (!c) return null;
  if (c.state === "not-available-here") return "na";
  if (c.state === "connected" && !c.problem) return "on";
  if (c.state === "not-added") return c.canConnect ? "off" : "na";
  return "broken";
}
function fcOn(id) { return fcState(id) === "on"; }
function fcList() { return (FC && FC.list) || []; }
function fcName(id) { var c = fcEntry(id); return c && c.name ? c.name : id; }
function fcButton(id, words, cls) { return '<button type="button" class="' + cls + '" data-fconnect="' + esc(id) + '" data-viewer-off>' + esc(words) + "</button>"; }
/** What the Example says. null: the template keeps its own (outside Cabinet, or nothing to connect here). "": none. */
function familyExample() {
  if (!FC || !FC.list) return null;
  var t = FC.t, m = t.main, s = fcState(m.id), c = fcEntry(m.id), name = esc(fcName(m.id)), made = "This is a made-up " + esc(t.noun || "business") + ".";
  var cls = (m.cls || "btn") + " fc-main", own = m.own && m.own();
  if (s === "on" || FC.gone) return "";
  if (s === "off") return '<div class="fc-text"><p class="fc-say">' + made + " " + (m.say ? esc(m.say) : "Connect " + name + " to see yours.") + "</p>" +
    '<p class="fc-trust">' + (t.readOnly ? "Reads only." : "Nothing is sent without your OK.") + "</p></div>" + fcButton(m.id, m.label, cls) +
    (own ? '<button type="button" class="btn quiet" data-act="' + esc(own.act) + '" data-viewer-off>' + esc(own.words) + "</button>" : "");
  if (s === "broken") return '<div class="fc-text"><p class="fc-say">' + made + " " + name + " stopped connecting." + (c.canConnect ? "" : " The owner can reconnect it.") + "</p></div>" + (c.canConnect ? fcButton(m.id, "Reconnect", cls) : "");
  return null;
}
/** What a box says about the services it needs: a Connect link for each one not connected, Reconnect for a broken
    one, and, just after the main one connects, what it found. Nothing while the Example shows: the Example says it. */
function familyConnectLine(box) {
  if (!FC || !FC.list || fcExample()) return "";
  var t = FC.t, out = [];
  [t.main].concat(t.others || []).forEach(function (o) {
    if (o.box !== box) return;
    var s = fcState(o.id), c = fcEntry(o.id), name = fcName(o.id);
    if (s === "broken") out.push('<p class="fc-line warn">' + esc(name) + " stopped connecting. " + (c.canConnect ? fcButton(o.id, "Reconnect", "fc-link") : "The owner can reconnect it.") + "</p>");
    else if (s === "off") out.push('<p class="fc-line">' + fcButton(o.id, "Connect " + name, "fc-link") + " " + esc(c.why || "") + (o.files ? " " + esc(o.files) : "") + "</p>");
    else if (s === "on" && o === t.main && FC.fresh) out.push('<p class="fc-line ok" role="status">' + esc((o.found && o.found()) || "Connected to " + name + ". Nothing read from it yet.") + "</p>");
  });
  return out.length ? '<div class="fc-lines">' + out.join("") + "</div>" : "";
}
/** Connect, from a press. "connected" takes the new list and tells the template; "closed" changes nothing. */
function familyConnectPress(id) {
  var t = FC && FC.t, c = t && t.cab && t.cab.connectors;
  if (!c || typeof c.connect !== "function") { say("Open this in Cabinet to connect."); return Promise.resolve(null); }
  return c.connect(id).then(function (r) {
    if (r !== "connected") return r;
    return c.list().then(function (l) { fcTake(l); }, function () { }).then(function () {
      if (id === t.main.id) { FC.fresh = true; FC.gone = true; }
      if (t.connected) t.connected(id, true);
      t.paint(); return r;
    });
  }, function (e) { say((e && e.message) || "That did not open. Try again."); return null; });
}
document.addEventListener("click", function (e) {
  var b = e.target.closest && e.target.closest("[data-fconnect]"); if (!b || !FC) return;
  e.preventDefault(); familyConnectPress(b.getAttribute("data-fconnect"));
});
/** Copies text from a press. Resolves true when it reached the clipboard. A WhatsApp reply is copied, never sent. */
function familyCopy(text) {
  var old = function () { var t = document.createElement("textarea"), ok = false; t.value = text; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0"; document.body.appendChild(t); t.select(); try { ok = document.execCommand("copy"); } catch (e) { } t.remove(); return ok; };
  // The old way first: it works from a press in a sealed frame, where the newer one may wait on a permission.
  if (old()) return Promise.resolve(true);
  if (!navigator.clipboard || !navigator.clipboard.writeText) return Promise.resolve(false);
  return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return false; });
}
