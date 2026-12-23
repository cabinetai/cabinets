/* Copied from .github/family. Edit there, then run node .github/scripts/sync-family.mjs. */
// family-b v4
// family-b v5 (2026-12-03): the strip has an x that hides it per person; a box then offers its own Connect button.
// Layout B, shared by every template: the top row (tabs, the ask pill and its short placeholder), the strip under it
// (the EXAMPLE label, Connect chips, Update now with its "Updated" time), example or own (never mixed, kept in
// cabinet.mine), and Update now as Gmail for Business does it (runNow, watchRun, setJobs, connect then run, the
// .first-read reading view fed by data/reading.json, the failure notice). One global: FamilyB(config) returns the
// template's handle. It needs nothing else from the page and works beside family.js. How a template adopts it:
// ~/Desktop/tools-round2/v3/FAMILY-B-API.md.
(function () {
  "use strict";
  var DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var $ = function (id) { return document.getElementById(id); };
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function icon(id, cls) { return '<svg class="icon' + (cls ? " " + cls : "") + '" aria-hidden="true"><use href="#' + id + '" /></svg>'; }
  function today() { var n = new Date(); return new Date(n.getTime() - n.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  function at(d) { return new Date(d + "T12:00:00Z"); }
  function addDays(d, n) { return new Date(at(d).getTime() + n * 86400000).toISOString().slice(0, 10); }
  function localDay(iso) { var t = new Date(iso); return isNaN(t) ? String(iso).slice(0, 10) : new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  function dshort(d) { return DAYS[(at(d).getUTCDay() + 6) % 7] + ", " + dmon(d); }
  function dmon(d) { return MON[at(d).getUTCMonth()] + " " + at(d).getUTCDate(); }
  function ampm(t) { var h = t.getHours(), m = t.getMinutes(); return (h % 12 || 12) + ":" + ("0" + m).slice(-2) + (h < 12 ? " AM" : " PM"); }
  /** "7:00 AM" today; "yesterday" or "Mon, Nov 24" before ("Nov 24" with dateWords "short"). */
  function whenWords(iso, shortDay) { var t = new Date(iso); if (isNaN(t)) return ""; var d = localDay(iso), n = today(); return d === n ? ampm(t) : d === addDays(n, -1) ? "yesterday" : shortDay ? dmon(d) : dshort(d); }
  function lineHtml(line) { return esc(line).replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>"); }

  function FamilyB(t) {
    var S = t.S, R = t.reading || {};
    var READ_FRESH_MIN = t.freshMin || 20, REVEAL_MS = 1200;
    var DATA = t.dataFile || "data/latest.json", READING = t.readingFile || "data/reading.json", LAST_TRY = t.lastTryFile || "data/last-try.json";
    var CONNECT = t.connect || [], NEEDS = t.needs || [], NAMES = t.names || {}, TABS = t.tabs || [];
    var ASK_FORM = t.askForm || "tell", ASK_INPUT = t.askInput || "tellText";
    // ownOnlyWithData(l): true when the saved data holds a record of the person's own. A template that passes it keeps
    // the example after a run (or a connection) until its data holds such a record, says when the last run found
    // nothing, and offers its own page by hand. Without it, a template switches as it always has.
    var KEEP = typeof t.ownOnlyWithData === "function";
    var defaults = { sample: true, exampleData: false, ownView: false, updated: null, lastTry: null, loaded: false, conns: null, jobs: [],
      running: false, runErr: "", sawRun: false, runFrom: 0, readFloor: 0, reading: null, readShown: 0, readStartedAt: null, sawReading: false };
    Object.keys(defaults).forEach(function (k) { if (!(k in S)) S[k] = defaults[k]; });
    var when = function (iso) { return whenWords(iso, t.dateWords === "short"); };
    var cab = function () { return t.cab(); }, app = function () { return t.app(); }, role = function () { return t.role ? t.role() : "owner"; };
    var render = function () { t.render(); };
    var say = function (text) { if (t.say) t.say(text); };

    /* ── What to connect: the template's declared entries (as in .cabinet), and their state from Cabinet ── */
    function group(key) { return CONNECT.filter(function (g) { return g.key === key; })[0]; }
    function conn(id) { return (S.conns || []).filter(function (c) { return c && c.id === id; })[0] || null; }
    /** Cabinet's name for a service (a name equal to the id is no name); with preferNames, the template's names win. */
    function name(id) { var c = conn(id), cn = c && c.name && c.name !== id ? c.name : ""; return (t.preferNames ? NAMES[id] || cn : cn || NAMES[id]) || id; }
    /** "on", "off" (can be connected), "broken" (it stopped connecting), "na" (not here), or null (not listed). */
    function state(id) {
      var c = conn(id); if (!c) return null;
      if (c.state === "not-available-here") return "na";
      if (c.state === "connected" && !c.problem) return "on";
      if (c.state === "not-added") return c.canConnect ? "off" : "na";
      return "broken";
    }
    function groupOn(g) { return !!g && g.ids.some(function (id) { return state(id) === "on"; }); }
    function anyOn() { return CONNECT.some(groupOn); }
    /** The service an entry's chip names: its first id that Cabinet lists and that is available here. */
    function chipId(g) { return g.ids.filter(function (id) { var c = conn(id); return c && c.state !== "not-available-here"; })[0] || ""; }
    function brokenId(g) { return g.ids.filter(function (id) { return state(id) === "broken"; })[0] || ""; }
    /** An entry's chip: Reconnect the one that stopped connecting, else Connect its first offered id; null once one is on. */
    function chip(g) {
      if (groupOn(g)) return null;
      var b = brokenId(g); if (b) return { id: b, words: "Reconnect " + name(b), broken: true };
      var id = chipId(g); return id ? { id: id, words: "Connect " + name(id), broken: false } : null;
    }
    /** The entries still to connect (or reconnect), as Cabinet reports them (none without the bridge). */
    function toConnect() { return S.conns ? CONNECT.filter(function (g) { return !!chip(g); }) : []; }
    function canConnect() { return role() !== "viewer" && (S.conns || []).some(function (c) { return c && c.canConnect; }); }
    /** Cabinet reports connections often; keep the list and redraw only when a declared one really changed. */
    function connKey(l) { return JSON.stringify((l || []).filter(function (c) { return c && t.add || c && CONNECT.some(function (g) { return g.ids.indexOf(c.id) >= 0; }); })
      .map(function (c) { return [c.id, c.state, !!c.canConnect, c.name || "", c.logo || "", !!c.problem]; })); }
    function setConns(l) {
      if (!Array.isArray(l)) return false;
      var changed = !S.conns || connKey(l) !== connKey(S.conns);
      S.conns = l;
      if (!KEEP && !S.ownView && CONNECT.length && CONNECT.every(groupOn)) {
        goOwn();
        reload();
      } else if (changed) render();
      if (changed && t.add) t.add().paint();
      return changed;
    }
    /** A box's empty line: what fills it, or, while its entry is not connected, that it needs connecting. */
    function fillLine(key, filled) {
      var g = group(key), c = g && chip(g);
      if (!c) return filled;
      if (c.broken) return esc(name(c.id)) + " stopped connecting, so this stopped updating. " + (canConnect() ? "Reconnect it above." : "The owner can reconnect it.");
      if (!canConnect()) return "The owner can connect " + esc(name(c.id)) + " to fill this.";
      return S.stripHidden ? '<button type="button" class="linkb" data-act="connect" data-id="' + esc(c.id) + '">Connect ' + esc(name(c.id)) + "</button> to fill this." : "Connect " + esc(name(c.id)) + " above to fill this.";
    }
    /** For a box that still shows items: one plain line when its source stopped connecting, else "". */
    function stoppedLine(key) {
      var g = group(key), c = g && chip(g);
      return c && c.broken ? '<p class="from fb-stopped">' + esc(name(c.id)) + " stopped connecting, so this stopped updating. " + (canConnect() ? "Reconnect it above." : "The owner can reconnect it.") + "</p>" : "";
    }

    /* ── Example or own, never mixed. The page shows the example until the data is the person's own, or an update
       ran with something connected; from then on, kept in cabinet.mine, no example item shows again. ── */
    function example() { return S.sample || (S.exampleData && !S.ownView); }
    function goOwn() {
      if (S.ownView) return; S.ownView = true;
      var c = cab();
      try { if (c && c.mine && typeof c.mine.set === "function") c.mine.set(t.ownKey, true).catch(function () { }); } catch (e) { }
      // The template clears whatever example it still holds (its data, its caches).
      if (t.onOwn) t.onOwn();
    }

    /* ── The top row: tabs, and the ask pill that gives way first ── */
    function paintPages() {
      if (!TABS.length || !$("pages")) return;
      var page = t.page ? t.page() : "";
      var h = TABS.map(function (p) { return '<button type="button" data-act="go" data-page="' + p[0] + '"' + (page === p[0] ? ' aria-current="page"' : "") + ">" + p[1] + "</button>"; }).join("");
      if (h !== paintPages.last) { $("pages").innerHTML = h; paintPages.last = h; }
    }
    var ASK_PH = t.askPlaceholders || [];
    /** When the ask pill's placeholder would not fit, the next shorter one in the template's own words. */
    function fitAsk() {
      // One rule: the room is the input's inner width (clientWidth less its padding) less 2px for the caret.
      var i = $(ASK_INPUT); if (!i || !i.clientWidth || !ASK_PH.length) return;
      var c = fitAsk.c || (fitAsk.c = document.createElement("canvas").getContext("2d")), cs = getComputedStyle(i), room = i.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 2;
      c.font = cs.fontWeight + " " + cs.fontSize + " " + cs.fontFamily;
      var ph = ASK_PH.filter(function (x) { return c.measureText(x).width <= room; })[0] || ASK_PH[ASK_PH.length - 1];
      if (i.placeholder !== ph) i.placeholder = ph;
    }
    if ($(ASK_INPUT) && ASK_PH.length) {
      if (window.ResizeObserver) new ResizeObserver(fitAsk).observe($(ASK_INPUT));
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitAsk);
    }

    /* ── The top row in a mid-size frame (721 to 1000px: Cabinet beside its sidebar or chat): the ask pill folds into
       a 36px round button, so the tabs, "Updated" and Update now keep their room. The button opens the same ask box
       across the top row; Escape, or leaving it, folds it again. Shown and hidden by family-b.css. ── */
    (function askButton() {
      var form = $(ASK_INPUT) && $(ASK_INPUT).closest(".gsearch"), bar = form && form.closest(".gbar");
      if (!form || !bar || bar.querySelector(".fb-askbtn")) return;
      var go = form.querySelector(".go"), words = (go && go.textContent.trim()) || $(ASK_INPUT).getAttribute("placeholder") || "Ask";
      var mark = form.querySelector("svg.icon"), b = document.createElement("button");
      b.type = "button"; b.className = "fb-askbtn"; b.setAttribute("aria-label", words); b.title = words; b.setAttribute("aria-expanded", "false");
      b.innerHTML = mark ? mark.outerHTML : '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>';
      // A pill viewers do not get (data-viewer-off) gives them no button either.
      if (form.hasAttribute("data-viewer-off")) b.setAttribute("data-viewer-off", "");
      form.parentNode.insertBefore(b, form);
      var fold = function () { if (!bar.classList.contains("fb-asking")) return; bar.classList.remove("fb-asking"); b.setAttribute("aria-expanded", "false"); };
      b.addEventListener("click", function () { bar.classList.add("fb-asking"); b.setAttribute("aria-expanded", "true"); $(ASK_INPUT).focus(); fitAsk(); });
      // Once asked, the box folds again, so the tabs are back under the person's hand.
      form.addEventListener("submit", function () { setTimeout(function () { if (!bar.classList.contains("fb-asking")) return; var i = $(ASK_INPUT); if (i && document.activeElement === i) i.blur(); fold(); }, 0); });
      form.addEventListener("keydown", function (e) { if (e.key === "Escape" && bar.classList.contains("fb-asking")) { fold(); b.focus(); } });
      form.addEventListener("focusout", function (e) { if (!e.relatedTarget || !form.contains(e.relatedTarget)) setTimeout(function () { if (!form.contains(document.activeElement)) fold(); }, 0); });
    })();

    /* ── Ideas on a phone (600px and under): the template's own Ideas button sits in a box header; here it moves to the
       top row, left of Update now, and never gets a row of its own. A copy in the top row presses the original, which
       family-b.css hides at that width. A template whose Ideas is already in the top row gets no second one. ── */
    var ideasCopy = null, ideasFrom = null;
    function ideasSource() {
      var all = document.querySelectorAll('[data-act="ideas"]');
      for (var i = 0; i < all.length; i++) {
        var o = all[i];
        if (o.closest(".gbar")) return null;
        // The first one the page really shows (the copy hides it only on a phone, so its parent tells).
        if (!o.disabled && !o.hidden && !o.closest("[hidden]") && o.parentElement && o.parentElement.getClientRects().length) return o;
      }
      return null;
    }
    function paintIdeas() {
      var runbox = $("runbox"), o = ideasSource();
      if (ideasFrom && ideasFrom !== o) ideasFrom.classList.remove("fb-ideas-from");
      ideasFrom = o;
      // Ideas joins the ask box and Update now; where neither shows (a viewer, the sample) it stays in its box.
      var row = runbox && runbox.closest(".gbar") ? runbox.parentNode : null;
      var beside = row && [].some.call(row.children, function (el) { return el !== ideasCopy && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden"; });
      if (!o || !beside) { if (ideasCopy) ideasCopy.hidden = true; if (o) o.classList.remove("fb-ideas-from"); ideasFrom = null; return; }
      o.classList.add("fb-ideas-from");
      if (!ideasCopy) {
        ideasCopy = document.createElement("button"); ideasCopy.type = "button"; ideasCopy.className = "btn fb-ideas"; ideasCopy.setAttribute("aria-haspopup", "dialog");
        ideasCopy.addEventListener("click", function () { if (ideasFrom) ideasFrom.click(); });
      }
      if (ideasCopy.nextSibling !== runbox || ideasCopy.parentNode !== runbox.parentNode) runbox.parentNode.insertBefore(ideasCopy, runbox);
      // Its own words when they are as short as "Ideas"; a longer label ("Plan posts") keeps the icon, its words in the
      // name and the tooltip, so the ask box keeps room for its short words.
      var words = o.textContent.replace(/\s+/g, " ").trim(), short = words.length <= 6, h = short ? o.innerHTML : (o.querySelector("svg") ? o.querySelector("svg").outerHTML : "") || esc(words);
      if (ideasCopy.innerHTML !== h) ideasCopy.innerHTML = h;
      ideasCopy.classList.toggle("fb-round", !short);
      if (short) ideasCopy.removeAttribute("aria-label"); else ideasCopy.setAttribute("aria-label", words);
      if (o.title || !short) ideasCopy.title = o.title || words; else ideasCopy.removeAttribute("title");
      if (o.hasAttribute("data-viewer-off")) ideasCopy.setAttribute("data-viewer-off", ""); else ideasCopy.removeAttribute("data-viewer-off");
      ideasCopy.hidden = false;
    }
    // Templates draw their boxes after paint(), and some show or hide Ideas on their own: follow the page.
    var ideasQueued = false;
    function queueIdeas() { if (ideasQueued) return; ideasQueued = true; (window.requestAnimationFrame || setTimeout)(function () { ideasQueued = false; paintIdeas(); }); }
    if (window.MutationObserver && document.querySelector(".main")) new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) if (!ideasCopy || !ideasCopy.contains(list[i].target)) return queueIdeas();
    }).observe(document.querySelector(".main"), { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "disabled"] });

    /* ── The strip: the Example label, Connect chips, and Update now at the right ── */
    function logoImg(c) { return c && typeof c.logo === "string" && /^data:image\//.test(c.logo) ? '<img src="' + esc(c.logo) + '" alt="" />' : ""; }
    function paintStrip() {
      var ex = example() ? (t.exampleName ? t.exampleName() : "") : "", left = "";
      if (ex) left += '<p class="st-ex"><span class="tag-example">Example</span><span><b>' + esc(ex) + "</b>, " + esc(t.exampleWords || "a made-up business.") + "</span></p>";
      if (ex && KEEP && cab()) { var none = foundNothing();
        left += '<p class="st-owner">' + (none ? esc(none) + " " : "") + '<button type="button" class="cchip" data-act="own-view">' + esc(t.ownWords || "Show my own page") + "</button></p>"; }
      // t.add (opt-in, family-add.js): "Add a connection" after the Connect chips, or alone beside the Example label.
      // t.noChips: the template offers its own entries elsewhere.
      var todo = t.noChips ? [] : toConnect(), add = t.add ? t.add().button() : "";
      if (todo.length && canConnect()) left += '<div class="st-chips">' + todo.map(function (g) { var c = chip(g), img = logoImg(conn(c.id)), label = c.words;
        // On a phone a chip with a logo shows the logo only; its name stays in the label and the tooltip.
        return '<button type="button" class="cchip' + (img ? " has-logo" : "") + (c.broken ? " broken" : "") + '" data-act="connect" data-id="' + esc(c.id) + '"' + (img ? ' aria-label="' + esc(label) + '" title="' + esc(label) + '"' : "") + ">" + img + '<span class="cl">' + (t.add && !c.broken ? '<span class="cw">Connect </span>' + esc(name(c.id)) : esc(label)) + "</span></button>"; }).join("") + add + "</div>";
      else if (add && (ex || add.indexOf("broken") > 0)) left += '<div class="st-chips">' + add + "</div>";
      else if (todo.length) left += '<p class="st-owner">Ask the owner to connect what this uses.</p>';
      // Written only when it changes, so a redraw never swaps a button under a press.
      // A broken connection is a problem, not a hint: it shows even after the person hid the bar.
      var broken = todo.some(function (g) { var c = chip(g); return c && c.broken; });
      if (left) left += '<button type="button" class="st-x" data-act="strip-hide" aria-label="Hide this bar" title="Hide this bar"><svg class="icon" aria-hidden="true"><use href="#i-x" /></svg></button>';
      if (left !== paintStrip.last) { $("st-main").innerHTML = left; paintStrip.last = left; }
      var off = !left || (S.stripHidden && !broken); paintStrip.off = off;
      paintRun();
      $("strip").hidden = off;
    }

    /* ── Update now: runs the main routine in the background, as Gmail for Business does. It never opens a chat. ── */
    function canRun() { var c = cab(); return !!(c && c.jobs && typeof c.jobs.run === "function") && role() !== "viewer"; }
    function mainJob() { return (S.jobs || []).filter(function (j) { return j && j.id === t.job; })[0] || null; }
    function paintRun() {
      var upd = !example() && S.updated && !S.running ? when(S.updated) : "";
      // With no strip to hold it, "Add a connection" is a small button beside Update now.
      var html = (t.add && paintStrip.off ? t.add().button("mini") : "") + (canRun() ? (upd ? '<span class="when">Updated <span class="nw">' + esc(upd) + "</span></span>" : "") +
        (S.running ? '<button type="button" class="upd" data-act="run" disabled>' + icon("i-refresh", "spinning") + "Updating…</button>" : '<button type="button" class="upd" data-act="run">Update now</button>') : "");
      if (html !== paintRun.last) { $("runbox").innerHTML = html; paintRun.last = html; }
      var line = $("runline"), fail = failure(), last = S.running && !example() ? stillReading() : "";
      if (last) { line.className = "runline"; line.innerHTML = '<i class="pulse-dot" aria-hidden="true"></i><span>Still reading: ' + lineHtml(last) + "</span>"; line.hidden = false; }
      else if (S.running && !example()) { line.className = "runline"; line.innerHTML = '<i class="pulse-dot" aria-hidden="true"></i><span>' + esc(t.runningLine || "Updating in the background. This page refreshes when it is done.") + "</span>"; line.hidden = !canRun(); }
      else if (S.readErr) { line.className = "runline bad"; line.innerHTML = esc(S.readErr) + ' <button type="button" class="btn" data-act="reread">Try again</button>'; line.hidden = false; }
      else if (S.runErr) { line.className = "runline bad"; line.innerHTML = esc(S.runErr) + (canRun() ? ' <button type="button" class="btn" data-act="run">Try again</button>' : ""); line.hidden = false; }
      else if (fail && !example()) { line.className = "runline bad"; line.innerHTML = "<b>" + esc(fail.head) + "</b> " + esc(fail.why) + " " + failButtons(false); line.hidden = false; }
      else { line.hidden = true; line.innerHTML = ""; }
    }
    /** While the example shows: the line for a main run that finished and brought nothing of the person's own, or "". */
    function foundNothing() {
      var job = mainJob(), r = job && job.lastRun;
      if (S.running || !r || r.ok === false || !r.at) return "";
      var w = when(r.at);
      return (w ? "The update " + (/^\d/.test(w) ? "at " : "") + w : "The last update") + " found nothing of yours yet, so this still shows the example.";
    }
    /** A run that did not work, newer than the data on screen: { head, why }, or null. */
    function failure() {
      if (S.running) return null;
      var shown = !example() && S.updated ? Date.parse(S.updated) : 0, job = mainJob();
      var tryAt = S.lastTry && S.lastTry.ok === false ? Date.parse(S.lastTry.at) : NaN;
      var jobAt = job && job.lastRun && job.lastRun.ok === false ? Date.parse(job.lastRun.at) : NaN;
      var at0 = 0, why = "";
      if (tryAt && tryAt > shown) { at0 = tryAt; why = String(S.lastTry.why || "").slice(0, 240) || t.failureLine || "The update could not read what you connected."; }
      else if (jobAt && jobAt > shown) { at0 = jobAt; why = "It stopped before it finished."; }
      if (!at0) return null;
      var w = when(new Date(at0).toISOString());
      return { why: why, head: w ? "The update " + (/^\d/.test(w) ? "at " : "") + w + " didn't work." : "The last update didn't work." };
    }
    /** Try again, and "Connect <X> again" when a needed entry is the cause. primary: the hero's main button. */
    function failButtons(primary) {
      var again = NEEDS.map(group).filter(function (g) { return g && !groupOn(g) && chipId(g) && (conn(chipId(g)) || {}).canConnect; })[0];
      return (canRun() ? '<button type="button" class="btn' + (primary ? " primary" : "") + '" data-act="run">' + icon("i-refresh") + "Try again</button>" : "") +
        (again ? '<button type="button" class="btn" data-act="connect" data-id="' + esc(chipId(again)) + '">Connect ' + esc(name(chipId(again))) + " again</button>" : "");
    }
    function runNow() {
      if (!canRun() || S.running) return;
      // The template may take the press over (competitor-watch opens its questions first); false runs nothing.
      if (t.beforeRun && t.beforeRun({ example: example() }) === false) return;
      var need = NEEDS.map(group).filter(function (g) { return g && !groupOn(g); })[0];
      if (need && S.conns) {
        var id = need.ids.filter(function (x) { var c = conn(x); return c && c.canConnect; })[0];
        if (!id) { S.runErr = "Ask the owner to connect " + name(need.ids[0]) + " first."; paintRun(); return; }
        connect(id); return;
      }
      // A run pressed here counts only a reading.json started after the press (a minute's grace for the clock), so an
      // earlier run's lines never flash up. A run already going (busy) may have started up to 15 minutes before.
      S.running = true; S.runErr = ""; S.sawRun = false; S.runFrom = Date.now(); S.readFloor = S.runFrom - 60000; S.reading = null; render();
      cab().jobs.run(t.job).then(watchRun, function (e) {
        if (e && e.code === "busy") { S.sawRun = true; S.readFloor = S.runFrom - 15 * 60000; watchRun(); return; }
        S.running = false; S.runErr = (e && e.message) || "The update did not start. Try again."; render();
      });
    }
    /** Connect (or reconnect) one service. When it comes back connected while the example shows, the update starts
        straight away, so the next thing the person sees is their own page. */
    function connect(id) {
      var c = cab(), fromExample = example();
      if (!c || !c.connectors || typeof c.connectors.connect !== "function") return;
      c.connectors.connect(id).then(function (result) {
        return c.connectors.list().then(function (l) { setConns(l); if (result === "connected" && fromExample && canRun()) runNow(); });
      }).catch(function (e) { say(e && e.message ? e.message : "That did not open. Try again."); });
    }
    // jobs.onChange says when the run ends; this is the fallback if a change is ever missed.
    var runTimer = 0;
    function watchRun() { clearInterval(runTimer); runTimer = setInterval(function () { if (!S.running) { clearInterval(runTimer); return; } cab().jobs.list().then(setJobs, function () { }); }, 8000); }
    function setJobs(items) {
      if (!Array.isArray(items)) return;
      S.jobs = items; var job = mainJob();
      if (job && job.running) { if (!S.running) { S.runFrom = Date.now(); S.readFloor = S.runFrom - 15 * 60000; S.running = true; watchRun(); } S.sawRun = true; }
      else if (S.running && job && (S.sawRun || (job.lastRun && Date.parse(job.lastRun.at) >= S.runFrom - 1000))) {
        S.running = false; S.sawRun = false;
        // An update that ran with something connected brings the person's own page, even if it found nothing yet.
        // ownAfterAnyRun: any run that did not fail does (a template whose main source needs no connection).
        // With ownOnlyWithData, only data of the person's own does (load()); a run that found nothing keeps the example.
        if (!KEEP && (t.ownAfterAnyRun ? !(job.lastRun && job.lastRun.ok === false) : S.conns && anyOn())) goOwn();
        reload();
      }
      render();
    }

    /* ── The reading: lines the routine writes to data/reading.json as it goes (<app>/progress.mjs) ── */
    function cleanReading(d) {
      if (!d || typeof d !== "object" || !Array.isArray(d.lines)) return null;
      var lines = d.lines.map(function (l) { return String(typeof l === "string" ? l : (l && l.text) || "").replace(/\s+/g, " ").trim().slice(0, 200); }).filter(Boolean).slice(-14);
      return { startedAt: d.startedAt, done: d.done === true, lines: lines };
    }
    function fresh() { var a = S.reading ? Date.parse(S.reading.startedAt) : NaN; return !isNaN(a) && (Date.now() - a) / 60000 < READ_FRESH_MIN && a >= S.readFloor; }
    function freshLines() { return fresh() ? S.reading.lines : []; }
    // Only this run's reading can say it is done; an earlier run's "done" says nothing about this one.
    function readDone() { return fresh() && S.reading.done; }
    function stillReading() { var l = freshLines(); return S.reading && !S.reading.done && l.length ? l[l.length - 1] : ""; }
    function revealing() { return !!(S.sawReading && S.reading && S.readShown < freshLines().length + (readDone() ? 1 : 0)); }
    /** The first update from the example fills the page with the reading; with readingWhenEmpty (a function that says
        the page has no data of its own yet, or true for "no Updated time yet"), so does a first run from an empty page. */
    function emptyNow() { var e = t.readingWhenEmpty; return typeof e === "function" ? !!e() : e === true ? !S.updated : false; }
    function firstRead() { return canRun() && ((S.running && (example() || emptyNow())) || revealing()); }
    function setReading(r) { if (r && r.startedAt !== S.readStartedAt) { S.readShown = 0; S.readStartedAt = r.startedAt; } S.reading = r; }
    function readingHtml() {
      var all = freshLines(), lines = all.slice(0, Math.min(S.readShown, all.length)), done = readDone() && lines.length === all.length;
      S.sawReading = true;
      return "<h2>" + esc(R.title || "Reading what you connected") + "</h2><p>" + esc(R.lead || "About a minute. You don't need to do anything.") + "</p>" +
        '<ul class="read-lines">' + lines.map(function (l) { return "<li>" + icon("i-check") + "<span>" + lineHtml(l) + "</span></li>"; }).join("") +
        '<li class="now"><i class="pulse-dot" aria-hidden="true"></i><span>' + esc(done ? R.together || "Putting your page together…" : lines.length ? R.on || "Reading on…" : R.opening || "Opening what you connected…") + "</span></li></ul>" +
        '<p class="fine">' + esc(R.fine || "Only reads. Nothing is sent, and it all stays in your cabinet.") + "</p>";
    }
    function paintReading() { var on = firstRead(); document.documentElement.classList.toggle("first-read", on); $("reading").hidden = !on; if (!on) { paintReading.last = ""; return; } var h = readingHtml(); if (h !== paintReading.last) { $("reading").innerHTML = h; paintReading.last = h; } }
    function readJson(path) { var c = cab(); return c && c.files ? c.files.read(app() + "/" + path).then(function (x) { return JSON.parse(x); }).catch(function () { return null; }) : Promise.resolve(null); }
    setInterval(function () {
      if (!cab() || (!S.running && !revealing())) return;
      readJson(READING).then(function (d) {
        var r = cleanReading(d);
        if (!r || (S.reading && r.lines.join("\n") === S.reading.lines.join("\n") && r.done === S.reading.done && r.startedAt === S.reading.startedAt)) return;
        setReading(r); render();
        if (r.done) reload();
      });
    }, 2500);
    setInterval(function () { if (!revealing()) return; S.readShown++; render(); }, REVEAL_MS);

    /** Tabs, strip and reading view: call once at the top of the template's render(). */
    function paint() { paintPages(); paintStrip(); paintReading(); queueIdeas(); }

    /* ── Loading: the data file, example or own. A template whose data is not one JSON file passes its own `load`
       instead; it then sets S.sample, S.exampleData, S.updated and S.lastTry itself and calls goOwn() for own data. ── */
    function reload() { return t.load ? t.load() : load(); }
    function load() {
      // Only a file that is not there is an empty page (the sample, or the own view's empty boxes). A read that fails, or a
      // file that does not parse (half written, damaged), is tried twice more, then the last good view stays with one
      // plain line and Try again: a busy Cabinet is not an empty one. A file over the bridge's 2 MiB limit is read from
      // the app's own assets, which Cabinet serves to this page too, so a big business never falls back to the sample.
      var FAILED = {}, big = function (e) { if (!e || e.code !== "too-big") throw e; return fetch(DATA, { credentials: "same-origin", cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("unavailable"); return r.text(); }); };
      var c = cab(), tries = 0, readOnce = function () {
        return c.files.read(app() + "/" + DATA).then(null, big).then(function (x) { try { return JSON.parse(x); } catch (e) { return FAILED; } }, function (e) { return e && e.code === "not-found" ? null : FAILED; })
          .then(function (v) { return v === FAILED && ++tries < 3 ? new Promise(function (r) { setTimeout(r, 1500); }).then(readOnce) : v; });
      };
      var read = c ? readOnce() : Promise.resolve(null);
      return Promise.all([read, readJson(LAST_TRY)]).then(function (got) {
        var l = got[0];
        S.readErr = l === FAILED ? (S.loaded ? t.readErrLater || "Your latest changes could not be read just now, so this page still shows what it had." : t.readErrFirst || "Your saved page could not be read just now. Nothing was changed.") : "";
        // Never the sample over it: the last good view stays (on a first load, nothing is drawn over it), with Try again.
        if (l === FAILED) { S.sample = false; S.loaded = true; if (t.loaded) t.loaded(); else render(); return; }
        var has = t.hasData ? t.hasData(l) : !!(l && typeof l === "object");
        S.lastTry = got[1] && typeof got[1] === "object" ? got[1] : null;
        if (!cab()) { S.sample = true; t.sample(); }
        else if (!has) { if (S.ownView) { S.sample = false; S.exampleData = false; S.updated = null; t.show(null); } else { S.sample = true; t.sample(); } }
        else {
          // Example data is the template's own test (a [DEMO] tag, a flag). Data without it is the person's own, and so is the page from then on.
          S.sample = false; S.exampleData = !!t.isExample(l);
          // With ownOnlyWithData, a file with nothing of the person's own in it keeps the example until they open their page.
          if (KEEP && !S.exampleData && !S.ownView && !t.ownOnlyWithData(l)) { S.sample = true; S.updated = null; t.sample(); }
          else {
            if (!S.exampleData) goOwn();
            S.updated = S.exampleData ? null : (t.updatedOf ? t.updatedOf(l) : l.updated || l.generatedAt) || null;
            t.show(S.ownView && S.exampleData ? null : l);
          }
        }
        S.loaded = true; if (t.loaded) t.loaded(); else render();
      });
    }

    // Templates with their own data loaders attach after their bridge and page are ready.
    function observe(bridge) {
      // Pages that start the bridge themselves come through here: the hidden-bar choice is read here too.
      try { if (bridge.mine && typeof bridge.mine.get === "function" && bridge.mine.get(t.ownKey + ":strip") === true) S.stripHidden = true; } catch (e) { }
      // The main routine's state, kept live, for Update now.
      try { if (bridge.jobs && typeof bridge.jobs.list === "function") { bridge.jobs.list().then(setJobs, function () { }); if (typeof bridge.jobs.onChange === "function") bridge.jobs.onChange(setJobs); } } catch (e) { }
      // Which declared connections are in place, kept live. An older Cabinet has no connectors list: no Connect chips.
      try {
        if (bridge.connectors && typeof bridge.connectors.list === "function") bridge.connectors.list().then(setConns, function () { });
        if (bridge.connectors && typeof bridge.connectors.onChange === "function") bridge.connectors.onChange(setConns);
      } catch (e) { }
    }
    /** Starts the page in Cabinet: waits for the bridge (a second at most, then the sample), reads the own switch,
        asks where it is, loads, and keeps jobs, connections and the data folder live. Without a bridge: the sample.
        Inside Cabinet's frame it waits 10s before giving up (1s when opened on its own), so the made-up example never
        flashes before the person's own page; t.lateMs sets another wait.
        h.bridge(c): the template's bridge variable (null when Cabinet never answers); h.ready(c): read your own
        cabinet.mine keys; h.here(info): set your HERE / APP / ROLE; h.hold(): true to put off a reload (a drag). */
    function start(h) {
      h = h || {};
      var bridge = cab(); if (!bridge) { reload(); return; }
      var answered = false, late = setTimeout(function () { if (!answered) { if (h.bridge) h.bridge(null); reload(); } }, t.lateMs || (window.top === window ? 1000 : 10000));
      (bridge.ready || Promise.resolve()).then(function () {
        clearTimeout(late); if (h.bridge) h.bridge(bridge);
        if (bridge.mine && typeof bridge.mine.get === "function") { S.ownView = bridge.mine.get(t.ownKey) === true; S.stripHidden = bridge.mine.get(t.ownKey + ":strip") === true; }
        if (h.ready) h.ready(bridge);
        return bridge.here().then(function (x) { answered = true; if (h.here) h.here(x || {}); }, function () { answered = true; if (h.here) h.here({}); }).then(reload).then(function () {
          observe(bridge);
          var again = function () { if (h.hold && h.hold()) return setTimeout(again, 500); reload(); };
          bridge.files.onChange(app() + "/data", again);
        });
      });
    }

    // Update now, Try again, a Connect chip and "Connect X again" work wherever they are drawn.
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-act]"), act = b && b.getAttribute("data-act");
      if (act === "run") runNow(); else if (act === "connect") connect(b.getAttribute("data-id"));
      // The family's own Try again under the strip (a template's own "reread" button elsewhere is the template's).
      else if (act === "reread" && b.closest("#runline")) reload();
      // ownOnlyWithData: the person's own page, by hand, from the strip.
      else if (act === "own-view") { goOwn(); reload(); }
      else if (act === "strip-hide") {
        S.stripHidden = true;
        var c = cab(); try { if (c && c.mine && typeof c.mine.set === "function") c.mine.set(t.ownKey + ":strip", true).catch(function () { }); } catch (err) { }
        t.render(); if (t.say) t.say("Hidden. Each box that needs a connection has its own Connect button.");
      }
    });

    return {
      paint: paint, paintRun: paintRun, load: reload, start: start, observe: observe, fitAsk: fitAsk,
      example: example, goOwn: goOwn, canRun: canRun, canConnect: canConnect, mainJob: mainJob,
      group: group, conn: conn, name: name, state: state, on: function (key) { return groupOn(group(key)); }, groupOn: groupOn, anyOn: anyOn, chipId: chipId, toConnect: toConnect,
      fillLine: fillLine, stoppedLine: stoppedLine, failure: failure, failButtons: failButtons,
      runNow: runNow, connect: connect, readJson: readJson, whenWords: when, lineHtml: lineHtml, firstRead: firstRead,
    };
  }
  window.FamilyB = FamilyB;
})();
