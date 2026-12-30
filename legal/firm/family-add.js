/* Copied from .github/family. Edit there, then run node .github/scripts/sync-family.mjs. */
// family-add v1 (2026-12-23): "Add a connection". A button beside the Connect chips opens a searchable list of every
// service this Cabinet offers. What the person adds is kept in the page's shared data under "addedApps" (a list of
// ids in <app folder>/.data/shared.json), which the template's routines read, so only apps picked here are read.
// The template's .cabinet needs an entry with `open: true`; without one Cabinet lists only the declared services.
//   const ADD = FamilyAdd({ cab, role, conns, declared: [ids], name: (id) => "", connect: (id) => {}, lead: "", render });
//   ADD.mark("Gmail: RE: RFI 014") is that service's logo, for a line that says where something came from.
//   ADD.button() is the chip for the strip, ADD.button("mini") the round one for a top bar; both are "" when unavailable.
//   With `words: true` the top bar's button says "Add a connection" ("Connect" on a narrow page) instead of a bare plus.
(function () {
  "use strict";
  var KEY = "addedApps";
  // AI providers, browsers and media makers are how an assistant works, not a place it reads from.
  var NOT_SOURCES = ["claude-code", "codex", "gemini-cli", "gemini", "openai", "chrome", "safari", "playwright", "ai-images", "ai-video", "ai-voice", "ai-music"];
  // Where messages, events and files live. mark() shows these logos beside a source; an analytics tool or an ad platform stays words.
  var MARKS = { "gmail": "gmail", "outlook": "outlook", "outlook calendar": "outlook-calendar", "whatsapp": "whatsapp", "imessage": "imessage", "slack": "slack", "microsoft teams": "microsoft-teams", "telegram": "telegram", "discord": "discord",
    "google calendar": "google-calendar", "google drive": "google-drive", "google doc": "google-drive", "drive": "google-drive", "dropbox": "dropbox", "onedrive": "onedrive", "sharepoint": "sharepoint", "notion": "notion", "intercom": "intercom", "zendesk": "zendesk" };
  // Longer names first, so "Outlook Calendar" is not read as Outlook. A name counts at the start, or after a comma, "in" or "from".
  var MARK = new RegExp("(?:^|, | in | from )(?:your )?(" + Object.keys(MARKS).sort(function (a, b) { return b.length - a.length; }).join("|") + ")(?![\\w-])", "i");
  var PLUS = '<svg class="cxn-plus" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>';
  var CSS = ".cxn-plus{width:15px;height:15px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round}" +
    ".cxn-mini{display:inline-grid;place-items:center;width:32px;height:32px;padding:0;border-radius:50%;flex:none;color:inherit;background:none;border:0;cursor:pointer}.cxn-mini:hover{background:var(--cxn-soft)}" +
    ".cxn-words{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 13px 0 10px;border:0;border-radius:16px;flex:none;background:var(--cxn-bg);color:var(--cxn-tx);box-shadow:inset 0 0 0 1px var(--cxn-line);font:500 13px/1 var(--cxn-font,inherit);white-space:nowrap;cursor:pointer}.cxn-words:hover{background:var(--cxn-soft)}.cxn-short{display:none}@media (max-width:1099px){.cxn-long{display:none}.cxn-short{display:inline}}" +
    ".cxn{width:min(460px,calc(100vw - 32px));max-height:min(620px,calc(100dvh - 48px));margin:auto;padding:0;border:0;border-radius:16px;background:var(--cxn-bg);color:var(--cxn-tx);font:400 14px/1.45 var(--cxn-font,inherit);box-shadow:0 24px 64px -16px rgba(15,18,30,.45);overflow:hidden}" +
    ".cxn[open]{display:flex;flex-direction:column}.cxn::backdrop{background:rgba(15,18,30,.38)}.cxn *{box-sizing:border-box}" +
    ".cxn-h{display:flex;align-items:flex-start;gap:12px;padding:20px 20px 0 24px}.cxn-h h2{flex:1;margin:0;font-size:20px;line-height:1.3;color:var(--cxn-tx)}" +
    ".cxn-x{display:grid;place-items:center;width:32px;height:32px;margin:-3px 0 0;padding:0;border:0;border-radius:50%;background:none;color:var(--cxn-mut);cursor:pointer}.cxn-x:hover{background:var(--cxn-soft);color:var(--cxn-tx)}.cxn-x svg{transform:rotate(45deg)}" +
    ".cxn-l{margin:4px 24px 14px;color:var(--cxn-mut);text-wrap:pretty}" +
    ".cxn-q{display:block;width:calc(100% - 48px);height:40px;margin:0 24px 8px;padding:0 12px;border:1px solid var(--cxn-line);border-radius:10px;background:var(--cxn-bg);color:var(--cxn-tx);font:inherit;font-size:16px;flex:none}.cxn-q::placeholder{color:var(--cxn-mut);opacity:1}" +
    ".cxn-b{overflow:auto;overscroll-behavior:contain;padding:0 12px 16px;min-height:0}.cxn-b h3{margin:12px 12px 4px;font-size:14px;color:var(--cxn-tx)}" +
    ".cxn-r{display:flex;align-items:center;gap:12px;min-height:48px;padding:6px 8px 6px 12px;border-radius:10px}.cxn-r img,.cxn-r i{width:22px;height:22px;flex:none;object-fit:contain}.cxn-r i{display:grid;place-items:center;border-radius:6px;background:var(--cxn-soft);color:var(--cxn-mut);font:600 12px/1 var(--cxn-font,inherit)}" +
    ".cxn-r>span{flex:1;min-width:0;overflow-wrap:anywhere}.cxn-r small{color:var(--cxn-mut);font-size:13px}" +
    ".cxn-r button{flex:none;height:34px;padding:0 14px;border:0;border-radius:17px;background:var(--cxn-soft);color:var(--cxn-tx);font:500 13px/1 var(--cxn-font,inherit);cursor:pointer}.cxn-r button:hover{background:var(--cxn-line)}.cxn-r button.quiet{background:none;color:var(--cxn-mut)}.cxn-r button.quiet:hover{background:var(--cxn-soft);color:var(--cxn-tx)}.cxn-r button[disabled]{opacity:.6;cursor:default}" +
    ".cxn-src{display:inline-block;width:15px;height:15px;flex:none;margin:0 6px 0 0;object-fit:contain;vertical-align:-3px}" +
    ".cxn-e{margin:16px 12px;color:var(--cxn-mut)}.cxn-s{margin:0;padding:10px 24px;border-top:1px solid var(--cxn-line);font-size:13px}.cxn-s:empty{display:none}" +
    ".cxn button:focus-visible,.cxn-q:focus-visible,.cxn-mini:focus-visible,.cxn-words:focus-visible{outline:2px solid var(--cxn-tx);outline-offset:1px}" +
    "@media (pointer:coarse){.cxn-r button{height:44px;border-radius:22px}.cxn-x{width:44px;height:44px;margin:-9px -8px 0 0}}" +
    "@media print{.cxn,.cxn-mini,.cxn-words{display:none}}";
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }

  function FamilyAdd(t) {
    var box = null, q = "", status = "", busy = "", heard = false, local = null;
    var st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    function cab() { return t.cab(); }
    function conns() { return (t.conns() || []).filter(function (c) { return c && c.id; }); }
    function conn(id) { return conns().filter(function (c) { return c.id === id; })[0] || null; }
    function name(c) { return (c.name && c.name !== c.id ? c.name : "") || t.name(c.id) || c.id; }
    function mine(id) { return t.declared.indexOf(id) >= 0; }
    /** "on", "off" (can be connected), "broken" (it stopped connecting), or "na". */
    function state(c) {
      if (!c || c.state === "not-available-here") return "na";
      if (c.state === "connected" && !c.problem) return "on";
      if (c.state === "not-added") return c.canConnect ? "off" : "na";
      return "broken";
    }
    /** The ids the person added here, as the routines read them. */
    function picks() {
      var c = cab();
      if (local === null) { var v; try { v = c && c.store ? c.store.get(KEY) : null; } catch (e) { v = null; } local = Array.isArray(v) ? v.filter(function (x) { return typeof x === "string"; }) : []; }
      if (!heard && c && c.store && typeof c.store.onChange === "function") { heard = true; try { c.store.onChange(function () { local = null; redraw(); }); } catch (e) { } }
      return local;
    }
    function save(list, words) {
      var before = picks(); local = list; status = words;
      return Promise.resolve().then(function () { return cab().store.set(KEY, list); }).then(redraw, function () { local = before; status = "That was not saved. Try again."; redraw(); });
    }
    /** What the list offers: not the AI providers, and nothing this Cabinet cannot connect or use. */
    function rows() { return conns().filter(function (c) { return (state(c) !== "na" || picks().indexOf(c.id) >= 0) && (mine(c.id) || NOT_SOURCES.indexOf(c.id) < 0); }); }
    function can() {
      var c = cab();
      return !!(c && c.store && typeof c.store.set === "function" && c.connectors) && !(typeof c.canWrite === "function" && !c.canWrite()) && t.role() !== "viewer" && rows().some(function (x) { return !mine(x.id); });
    }
    function redraw() { t.render(); paint(); }

    function button(kind) {
      if (!can()) return "";
      if (kind === "mini" && t.words) return '<button type="button" class="cxn-words" data-cxn="open" aria-haspopup="dialog">' + PLUS + '<span class="cxn-long">Add a connection</span><span class="cxn-short">Connect</span></button>';
      if (kind === "mini") return '<button type="button" class="cxn-mini" data-cxn="open" aria-haspopup="dialog" aria-label="Add a connection" title="Add a connection">' + PLUS + "</button>";
      var lost = picks().map(conn).filter(function (c) { return c && !mine(c.id) && state(c) === "broken" && c.canConnect; });
      return lost.map(function (c) { return '<button type="button" class="cchip broken" data-cxn="connect" data-id="' + esc(c.id) + '">Reconnect ' + esc(name(c)) + "</button>"; }).join("") +
        '<button type="button" class="cchip cxn-add" data-cxn="open" aria-haspopup="dialog">' + PLUS + "<span>Add a connection</span></button>";
    }
    function row(c) {
      var s = state(c), here = mine(c.id) || picks().indexOf(c.id) >= 0, n = name(c), act = "", words = "", cls = "", note = "";
      if (s === "on" && mine(c.id)) note = "Connected";
      else if (s === "on" && here) { act = "remove"; words = "Remove"; cls = "quiet"; }
      else if (s === "on") { act = "add"; words = "Add"; note = "Connected in Cabinet"; }
      else if (c.canConnect) { act = "connect"; words = s === "broken" ? "Reconnect" : "Connect"; if (s === "broken") note = "Stopped connecting"; }
      else note = "The owner can reconnect it";
      if (busy === c.id) words = "Connecting";
      var img = typeof c.logo === "string" && /^data:image\//.test(c.logo) ? '<img src="' + esc(c.logo) + '" alt="" />' : '<i aria-hidden="true">' + esc(n.charAt(0).toUpperCase()) + "</i>";
      return '<div class="cxn-r" data-row="' + esc(c.id) + '">' + img + "<span>" + esc(n) + (note ? " <small>" + note + "</small>" : "") + "</span>" +
        (act ? '<button type="button" class="' + cls + '" data-cxn="' + act + '" data-id="' + esc(c.id) + '" aria-label="' + words + " " + esc(n) + '"' + (busy ? " disabled" : "") + ">" + words + "</button>" : "") +
        // One added here and lost in Cabinet can still be taken off the list the routines read.
        (act !== "remove" && !mine(c.id) && picks().indexOf(c.id) >= 0 ? '<button type="button" class="quiet" data-cxn="remove" data-id="' + esc(c.id) + '" aria-label="Remove ' + esc(n) + '">Remove</button>' : "") + "</div>";
    }
    function paint() {
      if (!box || !box.open) return;
      var all = rows().filter(function (c) { return !q || name(c).toLowerCase().indexOf(q.toLowerCase()) >= 0; }).sort(function (a, b) { return name(a).localeCompare(name(b)); });
      var used = [], fits = [], more = [];
      all.forEach(function (c) {
        if (picks().indexOf(c.id) >= 0 && !mine(c.id) || mine(c.id) && state(c) === "on") used.push(c);
        else if (mine(c.id)) fits.push(c); else more.push(c);
      });
      var part = function (title, list) { return list.length ? "<h3>" + title + "</h3>" + list.map(row).join("") : ""; };
      var body = box.querySelector(".cxn-b"), top = body.scrollTop, on = document.activeElement, was = on && box.contains(on) && on.getAttribute("data-id");
      body.innerHTML = part("In use here", used) + part("Made for this template", fits) + part("Other apps", more) || '<p class="cxn-e">No app matches \u201c' + esc(q) + "\u201d.</p>";
      body.scrollTop = top;
      box.querySelector(".cxn-s").textContent = status;
      if (was) { var back = body.querySelector('button[data-id="' + was + '"]:not([disabled])') || box.querySelector(".cxn-x"); back.focus({ preventScroll: true }); }
    }
    /** The logo of the service a source names ("Gmail: RE: RFI 014"), or "" when it names none. A saved file never gets
     *  one: it was not read through the service. `alone` is for a logo with no words beside it, so it says its name. */
    function mark(text, alone) {
      var s = String(text == null ? "" : text);
      if (/^(email, )?(from )?(a )?file( you added|:)|incoming\//i.test(s)) return "";
      var m = MARK.exec(s), c = m && conn(MARKS[m[1].toLowerCase()]);
      if (!c || typeof c.logo !== "string" || !/^data:image\//.test(c.logo)) return "";
      return '<img class="cxn-src" src="' + esc(c.logo) + '" alt="' + (alone ? esc(name(c)) : "") + '" title="' + esc(name(c)) + '" />';
    }
    function open() {
      if (!box) {
        box = document.createElement("dialog"); box.className = "cxn"; box.setAttribute("aria-labelledby", "cxn-title");
        box.innerHTML = '<div class="cxn-h"><h2 id="cxn-title">Add a connection</h2><button type="button" class="cxn-x" data-cxn="close" aria-label="Close">' + PLUS + '</button></div><p class="cxn-l">' + esc(t.lead) +
          '</p><input class="cxn-q" type="search" placeholder="Find an app" aria-label="Find an app" autocomplete="off" /><div class="cxn-b"></div><p class="cxn-s" role="status"></p>';
        document.body.appendChild(box);
        box.addEventListener("click", function (e) { if (e.target === box) box.close(); });
        box.addEventListener("input", function (e) { e.stopPropagation(); q = e.target.value.trim(); paint(); });
        // The page's own shortcuts stay quiet while the list is open.
        box.addEventListener("keydown", function (e) { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); box.close(); } });
      }
      q = ""; status = ""; busy = ""; box.querySelector(".cxn-q").value = "";
      if (!box.open) box.showModal();
      paint(); box.querySelector(".cxn-b").scrollTop = 0;
      // On a phone the keyboard would cover the list.
      box.querySelector(window.matchMedia("(pointer: coarse)").matches ? ".cxn-x" : ".cxn-q").focus();
    }
    function connect(id) {
      var c = cab(), n = name(conn(id) || { id: id });
      // A service the template already reads connects as its own chip does.
      if (mine(id)) { if (box && box.open) box.close(); t.connect(id); return; }
      busy = id; status = ""; paint();
      c.connectors.connect(id).then(function (r) {
        busy = "";
        if (r !== "connected") { status = n + " is not connected yet."; paint(); return; }
        return save(picks().filter(function (x) { return x !== id; }).concat(id), n + " is added. It is read on the next update.");
      }).catch(function (e) { busy = ""; status = (e && e.message) || "That did not open. Try again."; paint(); });
    }
    // Capture, so the page's own click handling never sees these buttons.
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-cxn]"); if (!b) return;
      e.preventDefault(); e.stopImmediatePropagation();
      var act = b.getAttribute("data-cxn"), id = b.getAttribute("data-id"), n = id ? name(conn(id) || { id: id }) : "";
      if (act === "open") open();
      else if (act === "close") box.close();
      else if (act === "connect") connect(id);
      else if (act === "add") save(picks().filter(function (x) { return x !== id; }).concat(id), n + " is added. It is read on the next update.");
      else if (act === "remove") save(picks().filter(function (x) { return x !== id; }), n + " is no longer read here. It stays connected in Cabinet.");
    }, true);
    return { button: button, open: open, picks: picks, paint: paint, mark: mark };
  }
  window.FamilyAdd = FamilyAdd;
})();
