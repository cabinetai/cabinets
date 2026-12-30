// The Online Store page. Reads data/latest.json (built by server/lib.mjs from the person's exports), draws the five pages
// and the side panel, and sends what the person does by hand to the page's own server (server/main.mjs).
(function () {
  "use strict";
  cab = window.cabinet && window.cabinet.ask ? window.cabinet : null;
  var AGENT = "shop-assistant", APP = "shop", HERE = null, ROLE = "owner";
  // d: the data. sample: showing the example. page: the open page. sheet: the open side panel. tick: pieces ticked while
  // packing (this visit only). trk: a tracking number being typed.
  var S = { d: null, sample: true, busy: false, page: "today", sheet: null, sheetBack: null, order: null, item: null, view: "all", sentView: "all", stockView: "all", shown: 20, tick: {}, trk: null, promo: {}, off: "", hits: [], hit: 0, shopLinks: [], retFrom: null, retOrder: null };
  // Ticks stay when the page is opened again, in this browser and for this cabinet.
  var TICKS = "online-store.ticks:" + location.pathname; try { S.tick = JSON.parse(localStorage.getItem(TICKS)) || {}; } catch (e) { }
  function saveTicks() {
    if (S.sample) return;
    // Only the orders still to pack and today's list: the rest is done.
    var live = {}; toPack().forEach(function (o) { o.items.forEach(function (i, n) { if (!i.out) live[tickKey(o, i, n)] = 1; }); }); ((S.d && S.d.picklist) || []).forEach(function (p) { live[pickKey(p)] = 1; });
    Object.keys(S.tick).forEach(function (k) { if (!S.tick[k] || !live[k]) delete S.tick[k]; });
    try { localStorage.setItem(TICKS, JSON.stringify(S.tick)); } catch (e) { }
  }
  // A new order for the same item makes a new line, so an old tick never hides it.
  // Two of the same item with different words on them are two lines, each with its own tick.
  function tickKey(o, i, n) { return o.id + "|" + keyOf(i) + "|" + n; }
  function pickKey(p) { return "pick|" + p.key + "|" + p.orders.join(","); }
  var SAMPLE = SAMPLE_DATA;
  // The built-in sample was made on one day. Every date in it moves by the same number of days, so its "today"
  // is today: the greeting, the waits and the week's chart agree, and nothing in it is dated after now.
  (function () {
    var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(SAMPLE.generatedAt || ""), n = new Date(); if (!m) return;
    var by = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate(), 12) - new Date(+m[1], m[2] - 1, +m[3], 12)) / 864e5);
    if (by <= 0) return;
    var text = JSON.stringify(SAMPLE).replace(/(^|[^\d])(\d{4})-(\d\d)-(\d\d)(?!\d)/g, function (all, pre, y, mo, d) { return pre + ymd(new Date(+y, mo - 1, +d + by, 12)); });
    SAMPLE = JSON.parse(text);
    SAMPLE.generatedAt = new Date(n.getFullYear(), n.getMonth(), n.getDate(), 6, 10).toISOString();
  })();
  // Kept for this cabinet only: another shop in the same browser starts with its own example.
  var OWN = "online-store.own:" + location.pathname, wantOwn = false; try { wantOwn = localStorage.getItem(OWN) === "1"; } catch (e) { }
  if (location.hash === "#sample") wantOwn = false;

  // On disk every demo name starts with "[DEMO] ". On screen the EXAMPLE ribbon says it instead.
  function nm(v) { return String(v == null ? "" : v).replace(/\[DEMO\]\s*/gi, ""); }
  function num(n) { return Number(n).toLocaleString("en-US"); }
  function big(n) { return '<span class="big' + (n > 999 ? " many" : "") + '">' + num(n) + "</span>"; }
  // Keeps a name written right to left from turning around the words and numbers beside it.
  function iso(v) { return "\u2068" + v + "\u2069"; }
  function parseDay(s) { var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(s || ""); return m ? new Date(+m[1], m[2] - 1, +m[3], 12) : null; }
  function day(s) { var d = parseDay(s); return d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric" }) : ""; }
  function ymd(d) { var p = function (n) { return String(n).padStart(2, "0"); }; return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); }
  // The Sample is shown as of the day it was made, so its numbers always read as they did that day.
  function now() { if (S.sample) { var t = Date.parse(SAMPLE.generatedAt || ""); if (!isNaN(t)) return new Date(t); } return new Date(); }
  function todayStr() { return ymd(now()); }
  function addDays(s, n) { var d = parseDay(s); return ymd(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12)); }
  function daysOld(s) { var d = parseDay(s), t = parseDay(todayStr()); return d ? Math.round((t - d) / 864e5) : null; }
  function waitWords(n) { return n <= 0 ? "today" : plural(n, "day", "days"); }
  function sinceWords(s) { var n = daysOld(s); return n == null ? "" : n <= 0 ? "today" : n === 1 ? "yesterday" : day(s); }
  function money(n, cur) { try { return new Intl.NumberFormat("en-US", { style: "currency", currency: cur || "USD", minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(n); } catch (e) { return "$" + n; } }
  function first(name) { return nm(name).split(/\s+/)[0]; }

  /* ── The data, read the way the helper reads it (shop/server/lib.mjs) ──── */
  function orders() { return (S.d && S.d.orders) || []; }
  function toShip() { return orders().filter(function (o) { return o.state === "to-ship"; }); }
  function stock() { return (S.d && S.d.stock) || []; }
  function emails() { return (S.d && S.d.emails) || []; }
  // Already logged as a return. The customer still waits for a reply, so the email stays until it is answered.
  function returnedEmail(e) { return returns().some(function (r) { return r.email === e.id; }); }
  function openEmails() { return emails().filter(function (e) { return !e.done; }).sort(function (a, b) { return a.on < b.on ? -1 : a.on > b.on ? 1 : 0; }); }
  function orderOf(id) { return orders().filter(function (o) { return o.id === id; })[0] || null; }
  function itemOf(key) { return stock().filter(function (s) { return s.key === key; })[0] || null; }
  function emailOf(id) { return emails().filter(function (e) { return e.id === id; })[0] || null; }
  function promos() { return (S.d && S.d.hand && S.d.hand.promos) || []; }
  function hand() { return (S.d && S.d.hand) || {}; }
  function suppliers() { return hand().suppliers || []; }
  function supplierOf(id) { return suppliers().filter(function (x) { return x.id === id; })[0] || null; }
  function returns() { return hand().returns || []; }
  function returnOf(id) { return returns().filter(function (r) { return r.id === id; })[0] || null; }
  var REASONS = { damaged: "Damaged or faulty", different: "Not as described", wrong: "Wrong item", unsuited: "Does not suit", late: "Arrived too late", mind: "Changed their mind", other: "Something else" };
  var OUTCOME = { refund: "Refund", exchange: "Exchange", credit: "Store credit" };
  function orderName(o) { return o.channel === "Etsy" ? "Etsy order " + o.id : o.id; }
  function hasAny() { return !!(orders().length || stock().length || emails().length); }
  // The example can be changed too, unless it plays as a film or is only shown over the person's own shop.
  function peeking() { return S.sample && (previewingSample || location.hash === "#sample" || filming()); }
  function canEdit() { return !!cab && !peeking() && ROLE !== "viewer"; }
  function whyNot() {
    if (!cab) say(S.sample ? "This is the example. Open this in Cabinet to work on your own shop." : "Open this in Cabinet to change your shop's page.");
    else if (filming()) say("This is the example, so nothing here is saved.");
    else if (peeking()) say("This is the example. Go back to your own shop to change it.");
    else say("Only the owner and editors can change this.");
  }
  /** Why Shop Assistant can't be asked from here, or "" when it can. */
  function noAsk() { return S.sample || (S.d && S.d.example) ? "These work once your own shop is here." : !cab ? "Open this in Cabinet to ask Shop Assistant." : ROLE === "viewer" ? "Only the owner and editors can ask Shop Assistant." : ""; }

  /* ── Reading and writing ──────────────────────────────────────────────── */
  var snapshotVersion = 0, hadSnapshot = false, previewingSample = false, loaded = false;
  function readProblem(failed) {
    $("read-problem").hidden = !failed;
    document.documentElement.toggleAttribute("data-read-unavailable", failed && !hadSnapshot);
  }
  function readSnapshot() {
    return cab.files.read(APP + "/data/latest.json").then(JSON.parse, function (error) {
      if (!hadSnapshot && error && (error.code === "not-found" || error.code === "no-file")) return undefined;
      if (!error || error.code !== "too-big") throw error;
      return fetch("data/latest.json", { credentials: "same-origin", cache: "no-store" }).then(function (response) {
        if (!response.ok) throw new Error("Saved records unavailable");
        return response.json();
      });
    });
  }
  function load() {
    if (cab && cab.mine && cab.mine.get && cab.mine.get("online-store-own@1") === true) updateState.ownView = true;
    if (!cab) return Promise.resolve();
    var version = ++snapshotVersion;
    return readSnapshot().then(function (d) {
      if (version !== snapshotVersion) return;
      function validRows(rows) { return Array.isArray(rows) && rows.every(function (row) { return row && typeof row === "object" && !Array.isArray(row); }); }
      if (d !== undefined && (!d || !Array.isArray(d.orders) ||
          ["orders", "stock", "emails"].some(function (key) { return d[key] !== undefined && !validRows(d[key]); }))) throw new Error("Invalid shop records");
      if (d) hadSnapshot = true;
      loaded = true;
      readProblem(false);
      var has = d && (d.orders.length || (d.stock || []).length || (d.emails || []).length);
      if (location.hash === "#sample") { S.d = SAMPLE; S.sample = true; }
      else if (has) { previewingSample = false; S.d = d; S.sample = false; }
      else if (wantOwn && !previewingSample) { S.d = d || { orders: [], stock: [], emails: [] }; S.sample = false; }
      else { S.d = SAMPLE; S.sample = true; }
      render();
    }).catch(function () { if (version === snapshotVersion) readProblem(true); });
  }
  function serverUrl(route) { var p = ((HERE && HERE.cabinetPath) || "") + "/" + APP; return "/api/app-server/run/" + p.split("/").filter(Boolean).map(encodeURIComponent).join("/") + "/~/" + route; }
  // The first change on the example saves the example as this shop's data (only when there is none yet), then the change.
  function post(route, body, quiet) {
    if (!S.sample || route === "sync") return send(route, body, quiet);
    return send("example", { shop: S.d.shop, orders: S.d.orders, stock: S.d.stock, emails: S.d.emails, hand: S.d.hand }, quiet).then(function (ok) { return ok && send(route, body, quiet); });
  }
  function send(route, body, quiet) {
    if (!quiet) S.busy = true;
    return fetch(serverUrl(route), { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j || {} }; }, function () { return { ok: false, j: {} }; }); })
      .then(function (x) {
        S.busy = false;
        if (x.ok && x.j.latest) { var l = x.j.latest; if (l.orders.length || (l.stock || []).length || !S.sample) { S.d = l; S.sample = false; } render(); return true; }
        if (!quiet) say(x.j.code === "app-not-allowed" ? "Press Allow at the top of this app first, then try again." : x.j.error || "That did not save. Try again.");
        return false;
      }, function () { S.busy = false; if (!quiet) say("The shop's server did not answer. Try again."); return false; });
  }
  function ask(text, then) {
    var why = noAsk(); if (why) { say(why); return false; }
    cab.ask(text, { agent: AGENT }).then(function () { tell(then); }, function (e) { say(e && e.message ? e.message : "The chat did not open. Try again."); });
    return true;
  }

  /* ── The shared strip and Update now ─────────────────────────────────────────── */
  function shopName() { return nm(S.d && S.d.shop); }
  function isDemo() { return !S.sample && (!!(S.d && S.d.example) || /^\[DEMO\]/i.test((S.d && S.d.shop) || "") || orders().some(function (o) { return /^\[DEMO\]/i.test(o.customer || ""); })); }
  var updateState = {};
  var B = FamilyB({
    S: updateState, cab: function () { return HERE ? cab : null; }, app: function () { return APP; }, role: function () { return ROLE; },
    ownKey: "online-store-own@1", job: "morning-shop", ownAfterAnyRun: true, say: say,
    tabs: [["today", "Today"], ["sent", "Shipments"], ["stock", "Stock"], ["customers", "Customers"], ["money", "Money"]], page: function () { return TOOLS.on() ? "" : S.page === "pack" ? "today" : S.page; },
    // The strip has its own "Add a connection"; once it is hidden, the button is under More instead of in the top row.
    add: function () { return Object.assign({}, ADD, { button: function (kind) { return kind === "mini" ? "" : ADD.button(kind); } }); },
    connect: [
      { key: "gmail", ids: ["gmail"] },
      { key: "google-drive", ids: ["google-drive"] }
    ],
    exampleName: function () { return shopName() || "Example"; }, exampleWords: "a made-up shop.",
    askForm: "findform", askInput: "q", askPlaceholders: ["Search orders, items…", "Search"],
    load: load, render: function () { render(); },
    reading: { title: "Checking your shop", fine: "Nothing is sent." }
  });
  /* ── Add a connection, Add a tool (family-add.js, family-tools.js) ─────────── */
  var ADD = FamilyAdd({
    cab: function () { return HERE ? cab : null; }, role: function () { return ROLE; }, conns: function () { return updateState.conns; },
    declared: ["gmail", "google-drive"], name: function (id) { return { gmail: "Gmail", "google-drive": "Google Drive" }[id] || ""; },
    connect: function (id) { B.connect(id); }, render: function () { render(); },
    lead: "Shop Assistant reads what you add here every morning, for new order and stock files and news about your orders and suppliers. Emails to answer come from Gmail."
  });
  // Counts each page asked for from outside the menu, so a tool steps aside even for the page it was opened from.
  var asked = 0;
  // What a tool looks like beyond the shared parts: this page's serif figures, on the same coloured tiles as Today.
  var TOOL_CSS = ":focus-visible{outline-color:var(--text)}input:not([type=checkbox]):not([type=radio]):not([type=range]),select,textarea{padding-left:14px}h2,h3{letter-spacing:-.015em}h3{font-size:18px}.stats{gap:14px}.stat{display:flex;flex-direction:column;justify-content:space-between;gap:14px}.stat small{color:inherit;font-size:14px}.stat b{font:500 40px/1 Lora,Georgia,serif;letter-spacing:-.035em;font-variant-numeric:lining-nums}" +
    ".stat:nth-child(1){background:linear-gradient(155deg,#ff9670d9,#ff6b43d1 65%);color:#260b02}.stat:nth-child(1) *{color:inherit}.stat:nth-child(2){background:light-dark(#ffe7ab99,#6b53208c)}.stat:nth-child(3){background:light-dark(#cdf3bf8c,#2f5a3a8c)}.stat:nth-child(4){background:light-dark(#d3ccff8c,#4038808c)}" +
    ".tag{padding:4px 10px}label{color:var(--muted);font-size:13px}label input,label select,label textarea{color:var(--text)}button:not(.primary):hover{filter:none;background:light-dark(#fff,#ffffff29)}" +
    // Fields and buttons sit on a tile, as everything on this page does.
    "body>.row:has(label){padding:var(--card-p);border-radius:var(--card-r);background:var(--card);box-shadow:var(--card-sh);margin-bottom:14px}@media (max-width:700px){body{padding-inline:14px}.stat b{font-size:32px}}";
  var TOOLS = FamilyTools({
    cab: function () { return HERE ? cab : null; }, role: function () { return ROLE; }, app: function () { return APP; }, agent: AGENT, who: "Shop Assistant", name: "Online Store", render: function () { render(); },
    dataFile: "shop/data/latest.json", exampleFile: "shop/sample.js", data: function () { return { example: S.sample || isDemo(), data: JSON.parse(undemo(JSON.stringify(S.d || {}))) }; },
    accent: ["--mark", "--onmark"], css: TOOL_CSS, leave: function () { closeSheet(); closeSugg(); },
    page: { main: "#view", hide: "#view > *", box: [], btn: "btn q sm", nav: "#pages [data-page]",
      // Change stays beside the title; Remove is under More.
      head: function (name, buttons) { return '<div class="hi"><h1>' + name + '</h1><div class="row">' + buttons.replace(/<button[^>]*data-cft="remove"[^>]*>.*?<\/button>/, "") + "</div></div>"; },
      at: function () { return S.page + asked; } },
    ideas: [
      ["Price calculator", "A price calculator. I pick an item, or type what it costs me, the postage and the profit I want, and it shows the price to ask on Shopify and on Etsy after fees."],
      ["Craft fair packing list", "A packing list for a craft fair. It lists my items with what is free on the shelf, I say how many of each I take, and it adds up what the table is worth if it all sells."],
      ["Discount check", "A discount check. I pick an item and a discount, and it shows the new price, what I still earn on each one and how many I must sell to earn the same as now."]]
  });
  var CARET = '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9.5l6 6 6-6"></path></svg>';
  /** The menu ends in one entry however many tools there are: "Add a tool", then "Tools" with a list under it.
      While the example plays as a film it stays out. */
  function paintTools() {
    var bar = $("pages"), list = $("tool-list"), html = cab && !(S.sample && cab.film) ? TOOLS.tabs("") : "", some = TOOLS.list().length > 0 && !!html;
    if (html !== paintTools.last) { list.innerHTML = some ? html : ""; paintTools.last = html; }
    var btnHtml = some ? '<button type="button" class="tools" id="tools-btn" data-k="tools-menu" aria-controls="tool-list" aria-expanded="' + !list.hidden + '"' + (TOOLS.on() ? ' aria-current="true"' : "") + ">Tools" + CARET + "</button>" : html.replace("cft-tab", "tools cft-tab");
    var old = bar.querySelector(".tools"); if (old ? old.outerHTML === btnHtml : !btnHtml) return;
    var had = old && old === document.activeElement; if (old) old.remove();
    bar.insertAdjacentHTML("beforeend", btnHtml); if (!some) openMenu("tools", false);
    if (had && bar.querySelector(".tools")) bar.querySelector(".tools").focus({ preventScroll: true });
  }
  /** One top row for as long as it fits: the search box folds, then the page's name, then Update now goes under More.
      Only a phone gives the menu a row of its own, where it slides sideways. */
  var FITS = ["", "find-round", "find-round no-name", "find-round no-name small", "menu-below", "menu-below find-round", "menu-below find-round no-name"];
  function fitMenu() {
    var bar = $("pages"), row = bar.parentNode, name = $("logo"), rest = row.querySelector(".header-actions");
    if (row.querySelector(".gsearch").contains(document.activeElement)) return;
    for (var i = 0; i < FITS.length; i++) {
      row.className = "gbar " + FITS[i];
      if ((i > 3 || bar.scrollWidth <= bar.clientWidth + 1) && row.scrollWidth <= row.clientWidth + 1 && (!name.offsetHeight || rest.offsetTop < name.offsetTop + name.offsetHeight)) break;
    }
    paintMore();
  }
  $("q").addEventListener("blur", function () { setTimeout(fitMenu, 0); });
  /* ── More: what is needed now and then, out of the way of the day's work ───── */
  function paintMore() {
    var when = $("runbox").querySelector(".when"), run = $("runbox").querySelector(".upd"), list = $("more-list"), can = !!ADD.button();
    var html = (run && /small/.test($("pages").parentNode.className) ? '<button type="button" data-act="run"' + (run.disabled ? " disabled" : "") + ">" + icon("i-refresh") + (run.disabled ? "Updating\u2026" : "Update now") + "</button>" : "") +
      '<button type="button" data-act="ideas" aria-haspopup="dialog">' + icon("i-bulb") + "Ideas</button>" + (can ? '<button type="button" data-cxn="open" aria-haspopup="dialog">' + icon("i-plus") + "Add a connection</button>" : "") +
      (cab && !filming() && ROLE !== "viewer" && TOOLS.on() ? '<button type="button" data-cft="remove">' + icon("i-x") + "Remove this tool</button>" : "") + (when ? "<p>" + when.innerHTML + "</p>" : "");
    if (html !== paintMore.last) { list.innerHTML = html; paintMore.last = html; }
  }
  // The two lists that drop from the top row: Tools and More.
  var MENUS = { tools: ["tools-btn", "tool-list"], more: ["more-btn", "more-list"] };
  function openMenu(k, on, back) {
    var b = $(MENUS[k][0]), l = $(MENUS[k][1]); l.hidden = !on; if (!b) return; b.setAttribute("aria-expanded", String(on));
    if (on && k === "tools") { var bar = l.parentNode, x = b.getBoundingClientRect(), box = bar.getBoundingClientRect(); l.style.left = Math.max(0, Math.min(x.left - box.left, box.width - l.offsetWidth)) + "px"; l.style.top = x.bottom - box.top + 10 + "px"; }
    if (back) b.focus();
  }
  function menuOf(t) { return !t || !t.closest ? "" : t.closest("#tools-btn, #tool-list") ? "tools" : t.closest("#more") ? "more" : ""; }
  // On window, so first in line: the button gets the focus back before anything opens, and closing that returns there.
  addEventListener("click", function (e) {
    var k = menuOf(e.target), b = k && e.target.closest("button"); if (!b) return;
    if (b.id === MENUS[k][0]) openMenu(k, $(MENUS[k][1]).hidden); else openMenu(k, false, true);
  }, true);
  document.addEventListener("keydown", function (e) { var k = menuOf(e.target); if (k && e.key === "Escape" && !$(MENUS[k][1]).hidden) { e.stopPropagation(); openMenu(k, false, true); } }, true);
  document.addEventListener("focusin", function (e) { Object.keys(MENUS).forEach(function (k) { if (menuOf(e.target) !== k) openMenu(k, false); }); });
  document.addEventListener("pointerdown", function (e) { Object.keys(MENUS).forEach(function (k) { if (menuOf(e.target) !== k) openMenu(k, false); }); });
  addEventListener("blur", function () { openMenu("tools", false); openMenu("more", false); });
  addEventListener("resize", fitMenu);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitMenu);
  function syncLayout() {
    updateState.sample = S.sample;
    updateState.exampleData = !!(isDemo());
    if (updateState.ownView && !(previewingSample && S.sample) && (updateState.sample || updateState.exampleData)) {
      S.d = { orders: [], stock: [], emails: [] };
      S.sample = updateState.sample = updateState.exampleData = false;
    }
    updateState.updated = S.d && S.d.generatedAt || null;
    if (!updateState.sample && !updateState.exampleData && updateState.updated) B.goOwn();
  }
  function loadShopLinks() {
    var file = cab ? cab.files.read("shops.md") : fetch("../shops.md", { cache: "no-cache" }).then(function (r) { return r.ok ? r.text() : ""; });
    return file.then(function (text) {
      S.shopLinks = [];
      text.split(/\r?\n/).forEach(function (line) {
        var match = line.match(/^\s*-\s+\[([^\]]+)\]\((https?:\/\/[^\s]+)\)\s*$/i);
        if (!match) return;
        if (/^https?:\/\/[^/]*\.example(?:[/:]|$)/i.test(match[2])) return;
        try { S.shopLinks.push({ name: match[1], url: new URL(match[2]).href }); } catch {}
      });
      paintShops();
    }).catch(function () {});
  }
  function paintShops() { $("shops").innerHTML = S.shopLinks.length ? "<span>Your shops</span>" + S.shopLinks.map(function (s) { return '<a target="_blank" rel="noopener noreferrer" href="' + esc(s.url) + '">' + esc(s.name) + icon("i-out") + "</a>"; }).join("") : ""; }
  function lateOrders() { return toShip().filter(function (o) { return !o.unpaid && o.shipBy && o.shipBy <= todayStr(); }); }
  function lateMail() { return lateOrders().filter(function (o) { return o.email; }); }
  function askedOrders() { var asked = {}; openEmails().forEach(function (e) { if (e.order) asked[e.order] = e; }); return asked; }
  // The views of the queue. A view with nothing in it is not offered; the one in use stays until you change it.
  function orderViews() {
    var ts = toShip(), asked = askedOrders(), v = [{ id: "all", name: "All", list: ts }];
    v.push({ id: "late", name: "Due today or late", list: lateOrders() }, { id: "packed", name: "Packed", list: ts.filter(function (o) { return o.packed; }) });
    v.push({ id: "asked", name: "Asked by email", list: ts.filter(function (o) { return asked[o.id]; }) }, { id: "unpaid", name: "Not paid yet", list: ts.filter(function (o) { return o.unpaid; }) }, { id: "fast", name: "Express", list: ts.filter(function (o) { return o.fast; }) });
    var ch = {}; ts.forEach(function (o) { ch[o.channel] = 1; });
    if (Object.keys(ch).length > 1) Object.keys(ch).sort().forEach(function (c) { v.push({ id: "shop:" + c, name: c, list: ts.filter(function (o) { return o.channel === c; }) }); });
    return v.filter(function (x) { return x.id === "all" || x.list.length; });
  }
  var KIND = { where: "Where is my order", "return": "Return", question: "Question", complaint: "Problem", other: "" };
  function statusOf(e) {
    if (!e.order) return "";
    var o = orderOf(e.order);
    if (!o) return "Order " + e.order + " is not in your exports yet.";
    if (o.state === "shipped") return orderName(o) + " shipped" + (o.shippedOn ? " " + day(o.shippedOn) : "") + (o.byHand && o.byHand.shipped ? " (you marked it)" : "") + ".";
    if (o.state === "cancelled") return orderName(o) + (o.back ? " was refunded." : " was cancelled.");
    return orderName(o) + " has not shipped. Placed " + day(o.on) + ", " + waitWords(daysOld(o.on)) + " ago.";
  }
  // True when any of a shop's fees come from the built-in estimate rather than a payouts export or the person's own rate.
  function feesGuessed(sh, p) { return !!(((p.fees || {})[sh.shop] || {}).estimate && (!sh.feesFromExport || sh.feesEstimated)); }
  /* ── Words and small pieces ───────────────────────────────────────────── */
  var trend = function () { return (S.d && S.d.trend) || { days: [], weeks: [0, 0, 0, 0], last7: 0, before: 0, currency: "USD" }; };
  var cur = function () { return trend().currency; };
  var round = function (n) { return money(Math.round(n), cur()); };
  var lack = function (o) { return ((S.d && S.d.lacks) || {})[o.id] || null; };
  var lackCount = function (o) { var l = lack(o); return l ? Object.keys(l).reduce(function (n, k) { return n + l[k]; }, 0) : 0; };
  var canGo = function () { return toShip().filter(function (o) { return !lack(o) && !o.unpaid; }); };
  var keyOf = function (i) { return i.key || i.sku || (stock().filter(function (s) { return s.name === i.name; })[0] || {}).key || i.name; };
  var sent = function () { return orders().filter(function (o) { return o.state === "shipped" && !o.noParcel; }).sort(function (a, b) { return (b.shippedOn || "").localeCompare(a.shippedOn || "") || b.on.localeCompare(a.on) || String(b.id).localeCompare(String(a.id)); }); };
  var LOGO = { Shopify: "i-shopify", Etsy: "i-etsy", UPS: "i-ups", USPS: "i-usps", FedEx: "i-fedex" };
  var mk = function (ch) { return '<span class="mk ' + esc(String(ch).toLowerCase()) + '" title="' + esc(ch) + '">' + (LOGO[ch] ? '<svg aria-hidden="true"><use href="#' + LOGO[ch] + '"/></svg>' : '<span aria-hidden="true">' + esc(String(ch)[0]) + "</span>") + '<span class="sr">' + esc(ch) + "</span></span>"; };
  var tag = function (words, kind) { return '<span class="tag ' + (kind || "") + '">' + words + "</span>"; };
  var btn = function (act, words, o) { o = o || {}; return '<button type="button" class="btn ' + (o.c || "") + '" data-act="' + act + '"' + (o.id != null ? ' data-id="' + esc(o.id) + '"' : "") + (o.view ? "" : " data-viewer-off") + (o.off ? " disabled" : "") + ">" + (o.i ? icon("i-" + o.i) : "") + esc(words) + (o.of ? '<span class="sr"> ' + esc(nm(o.of)) + "</span>" : "") + "</button>"; };
  var go = function (page, words) { return '<button type="button" class="lnk" data-act="go" data-page="' + page + '">' + esc(words) + icon("i-right") + "</button>"; };
  var NUM = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
  var numWord = function (n) { return NUM[n] || num(n); };
  // What of an order goes in the box: not a gift card, and not a piece that went out before.
  var boxOf = function (o) { return o.state === "to-ship" ? o.items.filter(function (i) { return !i.out; }) : o.items; };
  // What the buyer typed or picked that the item's name does not say. It has to be read before the box is closed.
  var sayLine = function (i) { return i.say ? '<span class="say">' + esc(iso(i.say.replace(/^([A-Za-z ]{1,40}):(?=[^\s\d])/, "$1: ").replace(/,\s*(personali[sz]ation):\s*/i, ", $1: "))) + "</span>" : ""; };
  var fastTag = function (o) { return o.fast && o.state === "to-ship" ? tag(esc(o.method), "warn") : ""; };
  var qtyName = function (i) { return num(i.qty) + " × " + i.name; };
  // The day an order has to leave: when it was placed, and the days the person gives themselves.
  var byWords = function (o) { var n = daysOld(o.shipBy); return n == null ? "" : n > 0 ? plural(n, "day", "days") + " late" : n === 0 ? "Ship today" : n === -1 ? "By tomorrow" : "By " + day(o.shipBy); };
  var orderTag = function (o) { var m = lackCount(o), n = daysOld(o.shipBy), k = n > 0 ? "bad" : n === 0 ? "warn" : ""; return o.unpaid ? tag("Not paid yet", "warn") : m ? tag(num(m) + " missing", "bad") : o.packed ? tag(icon("i-box") + (n > 0 ? "Packed, late" : "Packed"), n > 0 ? "bad" : "good") : tag(byWords(o), k || "plain"); };
  // One line that says it all: what is left to sell, whether to reorder, what is on its way.
  var stockLine = function (s) { return '<span class="sl ' + (s.free <= 0 ? "bad" : s.low ? "warn" : "") + '">' + esc((s.free < 0 ? num(-s.free) + " short" : s.free === 0 ? "None left" : num(s.free) + " left to sell") + (s.reorder ? ", " + num(s.reorder.qty) + " on order" + (s.reorder.late ? ", late" : s.reorder.sent ? ", due " + day(s.reorder.arrives) : ", waits for your OK") : "")) + "</span>"; };
  var stockTag = function (s) { return s.free < 0 ? tag(num(-s.free) + " short", "bad") : s.slow ? tag("Not selling") : s.low ? tag(s.daysLeft == null ? s.free + " to spare" : s.free === 0 ? "0 to spare" : plural(s.daysLeft, "day", "days") + " left", "warn") : tag(s.daysLeft == null ? "No recent sales" : s.daysLeft > 365 ? "Over a year" : plural(s.daysLeft, "day", "days") + " left", s.daysLeft == null ? "" : "good"); };
  var byNeed = function (a, b) { var r = function (s) { return s.free < 0 ? -1e6 + s.free : s.daysLeft == null ? (s.low ? 500 : 1e6) : s.daysLeft; }; return r(a) - r(b) || a.name.localeCompare(b.name); };
  // An item's pieces: dark ones wait for an order, light ones are free, dashed ones are missing. Past 24 each stands for more.
  function pieces(s) {
    var p = Math.min(s.onHand, s.promised), f = s.onHand - p, m = Math.max(0, s.promised - s.onHand), t = p + f + m, u = Math.max(1, t / 24), z = t <= 4 ? 70 : t <= 10 ? 42 : 27;
    var draw = function (c, n) { return n ? new Array(Math.max(1, Math.round(n / u)) + 1).join('<i class="' + c + '"></i>') : ""; };
    return '<div class="br" style="--z:' + z + 'px" role="img" aria-label="' + esc(p + " promised, " + f + " free" + (m ? ", " + m + " missing" : "")) + '">' + draw("p", p) + draw("f", f) + draw("m", m) + "</div>";
  }
  function reorderWords(s) { var r = s.reorder; return !r ? "" : r.late ? num(r.qty) + " are " + plural(Math.max(1, daysOld(r.arrives)), "day", "days") + " late" : r.sent ? num(r.qty) + " due " + day(r.arrives) : num(r.qty) + " wait for your OK"; }
  // Bars, one a day. rows: [{ day, v, words }]; the last seven are the ones that count.
  function chart(rows, fmt, label) {
    var top = Math.max.apply(null, [1].concat(rows.map(function (r) { return r.v; }))), p = Math.pow(10, Math.floor(Math.log10(top))), max = [1, 2, 2.5, 3, 4, 5, 6, 8, 10].map(function (n) { return n * p; }).filter(function (n) { return n >= top; })[0];
    if (fmt === String) { max = Math.ceil(max); if (max % 2) max++; }
    return '<div class="ch"><div class="y num" aria-hidden="true"><span>' + fmt(max) + "</span><span>" + fmt(max / 2) + "</span><span>" + fmt(0) + '</span></div><div class="plot" role="img" tabindex="0" aria-label="' + esc(label) + '">' +
      rows.map(function (r, i) { return '<span class="' + (r.off ? "off" : i >= rows.length - 7 ? "now" : "") + '" data-v="' + esc(day(r.day) + ", " + r.words) + '"><i style="height:' + (r.v / max * 100).toFixed(1) + '%"></i></span>'; }).join("") +
      '</div><div class="xl" aria-hidden="true"><span>' + esc(rows.length ? day(rows[0].day) : "") + "</span><span>" + esc(rows.length ? day(rows[Math.floor(rows.length / 2)].day) : "") + "</span><span>Today</span></div>" +
      '<table class="sr"><caption>A day at a time</caption><tbody>' + rows.map(function (r) { return '<tr><th scope="row">' + esc(day(r.day)) + "</th><td>" + esc(r.words) + "</td></tr>"; }).join("") + "</tbody></table></div>";
  }
  function salesChart() { var t = trend(); return chart(t.days.map(function (d) { return { day: d.day, v: d.sales, off: d.unknown, words: d.unknown ? "not in your files yet" : money(d.sales, t.currency) + ", " + plural(d.orders, "order", "orders") }; }), function (n) { return esc(money(n, t.currency)); }, "Sales a day for four weeks. The last 7 days came to " + money(t.last7, t.currency) + ", the 7 before to " + money(t.before, t.currency) + "."); }
  function change() { var t = trend(); if (t.partial || !t.before || !t.last7) return ""; var c = Math.round((t.last7 / t.before - 1) * 100); return c === 0 ? "Same as last week" : (c > 0 ? "Up " : "Down ") + Math.abs(c) + "% on last week"; }
  function changeTag() { if (trend().partial) return tag("Orders up to " + esc(day(trend().upTo))); var c = change(); return c ? tag((/^Up/.test(c) ? icon("i-up") : /^Down/.test(c) ? icon("i-down") : "") + esc(c)) : ""; }

  /* ── Today ────────────────────────────────────────────────────────────── */
  function emptyView() {
    return '<section class="glass empty"><h1>Bring in your first orders</h1><p>Drop your order files from Shopify or Etsy in this cabinet\'s exports folder. They fill this page with what to pack, what has gone out and what you sold.</p>' +
      '<div class="row wrapx">' + btn("sync", "Read my exports") + btn("find", "Look in my Drive and mail", { c: "q" }) + btn("sample", "See the example", { c: "q", view: 1 }) + "</div></section>";
  }
  function orderRow(o) { return '<button type="button" class="li" data-act="order" data-id="' + esc(o.id) + '">' + mk(o.channel) + '<span class="tx"><b>' + esc(nm(o.customer) || o.id) + '</b><span class="s">' + esc(boxOf(o).map(qtyName).join(" + ")) + "</span></span>" + (o.fast && !o.unpaid && !lack(o) && !(daysOld(o.shipBy) >= 0) ? fastTag(o) : orderTag(o)) + "</button>"; }
  function headline() {
    var n = toShip().filter(function (o) { return !o.unpaid; }).length;
    if (trend().best) return "Your best week this month";
    if (n) return numWord(n) + (n === 1 ? " order to pack" : " orders to pack");
    return orders().length ? "Every order has gone out" : "No orders yet";
  }
  function coverWords() { var u = S.d && S.d.upTo; return u ? Object.keys(u).sort().reverse().map(function (c, i) { return (i ? c : c + " orders") + " up to " + day(u[c]); }).join(", ") + "." : ""; }
  /** What the files cover, when that changes how to read the page: the newest order of each shop, and Etsy's held back weeks. */
  function asOf() {
    var u = !S.sample && S.d && S.d.upTo, bad = (S.d && S.d.skipped) || []; if (S.sample) return "";
    var gap_ = u && trend().partial, l = [];
    if (u && (gap_ || u.Etsy)) l.push(coverWords());
    if (u && u.Etsy) l.push("Etsy leaves about the last two weeks out of its file.");
    return (l.length ? '<div class="asof"><p>' + esc(l.join(" ")) + "</p>" + (u.Etsy ? btn("order-add", "Add a missing order", { c: "q sm", i: "plus" }) : "") + "</div>" : "") +
      bad.slice(0, 3).map(function (x) { return '<div class="asof bad"><p>' + esc("Couldn\u2019t use " + String(x.path).split("/").pop() + ". " + cap(x.why) + ".") + "</p></div>"; }).join("");
  }
  /** Zero emails means something only once the mail has been read. */
  function mailUnread() { return !S.sample && !(S.d && S.d.example) && !(S.d && S.d.mailOn) && !emails().length; }
  function todayView() {
    if (!hasAny()) return emptyView();
    var t = trend(), ts = toShip(), ready = canGo().length, late = lateMail(), st = stock().slice().sort(byNeed), top = st.filter(function (s) { return s.free < 0 || s.low; })[0], es = openEmails(), und = returns().filter(function (r) { return !r.outcome; }), gone = sent();
    var spot = "";
    if (!st.length) spot = "<div><h2>No stock file yet</h2><p style=\"margin-top:8px\">Drop your Shopify inventory export or Etsy listings file in the exports folder.</p></div>" + btn("sync", "Read my exports", { c: "sm" });
    else if (!top) spot = "<h2>Nothing is running low</h2>" + '<div>' + go("stock", "All stock") + "</div>";
    else {
      var ro = reorderWords(top);
      spot = '<div><div class="row sp" style="align-items:start"><h2>' + esc(top.name) + "</h2>" + stockTag(top) + '</div><p style="margin-top:8px;font-weight:500">' + esc(num(top.onHand) + " on the shelf, " + num(top.promised) + " ordered") + "</p></div>" + pieces(top) +
        '<div class="row sp wrapx"><span class="x">' + esc(ro ? ro.charAt(0).toUpperCase() + ro.slice(1) : "Nothing on order") + "</span>" + (top.reorder && top.reorder.late ? btn("ask-late", "Ask the supplier", { id: top.key, i: "mail", c: "sm" }) : btn("item", top.reorder ? "Open" : "Reorder", { id: top.key, c: "sm", view: 1 })) + "</div>";
    }
    return '<div class="hi"><div><h1>' + esc(headline()) + '</h1></div><div class="row wrapx" data-cabinet-pdf="skip">' + (ts.length ? btn("pick", "Pick list", { c: "q", i: "list", view: 1 }) + btn("order", toPack().length ? (ts.length === 1 ? "Pack the order" : "Start packing") : ts.some(function (o) { return o.packed; }) ? "Send the packed" : "Open the order", { id: (toPack().filter(function (o) { return !lack(o); })[0] || toPack()[0] || ts.filter(function (o) { return o.packed; })[0] || ts[0]).id, i: "box", view: 1 }) : "") + "</div></div>" + asOf() +
      '<div class="bento"><section class="glass sales"><div class="row sp wrapx" style="align-items:start"><div><p style="font-weight:600;margin-bottom:12px">Sold in 7 days</p><span class="big">' + esc(round(t.last7)) + "</span></div>" + changeTag() + "</div>" + salesChart() + "</section>" +
      '<section class="glass topk"><div class="row sp"><h2>To pack</h2>' + (ts.length ? tag(ready + " can go", ready ? "good" : "bad") : "") + "</div>" + (ts.length ? ts.slice(0, 8).map(orderRow).join("") : '<p class="none">Nothing to pack. New orders show here with your next export.</p>') +
      (ts.length > 8 || late.length ? '<div class="ft">' + (ts.length > 8 ? '<div>' + go("pack", "All " + ts.length + " orders") + "</div>" : "") + (late.length ? btn("delay-note", late.length === 1 ? "Write to the one due or late" : "Write to the " + late.length + " due or late", { c: "q sm", i: "mail" }) : "") + "</div>" : "") + "</section>" +
      '<section class="glass spot">' + spot + "</section>" +
      '<div class="duo"><button type="button" class="glass rp" data-act="go" data-page="customers"><span><span class="big">' + (mailUnread() ? "\u2013" : es.length) + "</span><b>" + (mailUnread() ? "Mail not read yet" : es.length === 1 ? "email to answer" : "emails to answer") + "</b></span>" + icon("i-out") + "</button>" +
      '<button type="button" class="glass rp b" data-act="go" data-page="customers"><span><span class="big">' + und.length + "</span><b>" + (und.length === 1 ? "return to decide" : "returns to decide") + "</b></span>" + icon("i-out") + "</button></div>" +
      '<section class="glass last"><div class="row sp"><h2>Days of stock left</h2>' + go("stock", "All stock") + "</div>" + ringsHtml(st) + "</section>" +
      '<section class="glass gone"><div class="row sp"><h2>Gone out</h2>' + go("sent", "All shipments") + "</div>" + (gone.length ? gone.slice(0, 4).map(function (o) { return '<button type="button" class="li" data-act="order" data-id="' + esc(o.id) + '">' + mk(o.channel) + '<span class="tx"><b>' + esc(nm(o.customer) || o.id) + '</b></span><span class="s x">' + esc(o.shippedOn ? cap(sinceWords(o.shippedOn)) : "No date") + "</span></button>"; }).join("") : '<p class="none">Orders you ship show here.</p>') + "</section></div>";
  }
  function cap(t) { return String(t).charAt(0).toUpperCase() + String(t).slice(1); }
  function outOf(st) { return st.filter(function (s) { return s.free <= 0; }); }
  function lowOf(st) { return st.filter(function (s) { return s.low && s.free > 0; }); }
  function ringsHtml(st) {
    var l = st.filter(function (s) { return s.daysLeft != null || s.free < 0; }).slice(0, 5), c = 2 * Math.PI * 45;
    if (!l.length) return '<p class="none">' + (st.length ? "Nothing sold in the last 4 weeks, so there is no pace to count with." : "This fills in when your stock file is here.") + "</p>";
    return '<div class="ds">' + l.map(function (s) {
      var out = s.free <= 0, part = out ? 1 : Math.min(1, s.daysLeft / 30), col = out ? "#c4281b" : s.low ? "#e08a1e" : "#2f9a6c";
      return '<button type="button" data-act="item" data-id="' + esc(s.key) + '"><span class="ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="45" stroke="var(--soft2)"/>' + (part ? '<circle cx="50" cy="50" r="45" stroke="' + col + '" stroke-dasharray="' + (c * part).toFixed(1) + " " + c.toFixed(1) + '"/>' : "") + '</svg><span class="big">' + (out ? 0 : s.daysLeft > 99 ? "99+" : s.daysLeft) + "</span></span><b>" + esc(s.name) + "</b></button>"; }).join("") + "</div>";
  }

  // Every order to pack, when there are more than Today shows.
  function filters(list, on, act) { return '<div class="fl" role="group" aria-label="Show">' + list.map(function (v) { return '<button type="button" data-act="' + act + '" data-id="' + esc(v.id) + '" aria-pressed="' + (v.id === on) + '">' + esc(v.name) + '<span class="num">' + num(v.list.length) + "</span></button>"; }).join("") + "</div>"; }
  function more(list, shown) { return list.length > shown + 4 ? '<div style="padding:14px 10px 4px">' + btn("more", "Show " + Math.min(20, list.length - shown) + " more", { c: "q sm", view: 1 }) + "</div>" : ""; }
  function upTo(list) { return list.length > S.shown + 4 ? list.slice(0, S.shown) : list; }
  function packView() {
    var vs = orderViews(), v = vs.filter(function (x) { return x.id === S.view; })[0] || vs[0];
    return '<div class="hi"><div><h1>' + esc(headlinePack()) + '</h1></div><div class="row">' + btn("order-add", "Add an order", { c: "q", i: "plus" }) + (toShip().length ? btn("pick", "Pick list", { c: "q", i: "list", view: 1 }) : "") + "</div></div>" + (vs.length > 1 ? filters(vs, v.id, "view") : "") +
      '<section class="glass list">' + (v.list.length ? upTo(v.list).map(orderRow).join("") + more(v.list, S.shown) : '<p class="none">Nothing to pack.</p>') + "</section>";
  }
  function canPdf() { return !!(cab && cab.page && typeof cab.page.pdf === "function"); }
  function toPack() { return toShip().filter(function (o) { return !o.packed && !o.unpaid; }); }
  function shipDays(ch) { return ((S.d && S.d.shipDays) || {})[ch] || 3; }
  function weekends() { return !!((S.d && S.d.shipDays) || {}).weekends; }
  function daysWords(ch) { var n = shipDays(ch); return n + (weekends() ? "" : " working") + (n === 1 ? " day" : " days"); }
  function daysButton() { return '<button type="button" class="lnk x" data-act="ship-days">' + esc("When orders have to leave") + icon("i-right") + "</button>"; }
  function headlinePack() { var n = toShip().filter(function (o) { return !o.unpaid; }).length; return n ? numWord(n) + (n === 1 ? " order to pack" : " orders to pack") : "Every order has gone out"; }

  /* ── Shipments: what has gone out ─────────────────────────────────────── */
  // A carrier's own tracking page, only where the number's shape leaves no doubt. The example's numbers lead nowhere, so
  // they get no link.
  function carrierOf(n) { return /^1Z[0-9A-Z]{16}$/.test(n || "") ? "UPS" : /^9[2-5]\d{20}$|^[A-Z]{2}\d{9}US$/.test(n || "") ? "USPS" : /^\d{12}$|^\d{15}$/.test(n || "") ? "FedEx" : null; }
  var TRACK = { UPS: "https://www.ups.com/track?tracknum=", USPS: "https://tools.usps.com/go/TrackConfirmAction?tLabels=", FedEx: "https://www.fedex.com/fedextrack/?trknbr=" };
  function trackLink(n) { var c = carrierOf(n); return !c || S.sample || (S.d && S.d.example) ? null : [c, TRACK[c] + n]; }
  function gap(o) { return o.shippedOn ? Math.max(0, Math.round((parseDay(o.shippedOn) - parseDay(o.on)) / 864e5)) : null; }
  function gapWords(o) { var n = gap(o); return n == null ? "" : n === 0 ? "Left the same day" : "Left in " + plural(n, "day", "days"); }
  function sentViews() {
    var all = sent(), asked = askedOrders(), from = addDays(todayStr(), -6), v = [{ id: "all", name: "All", list: all }, { id: "week", name: "Last 7 days", list: all.filter(function (o) { return o.shippedOn && o.shippedOn >= from; }) }];
    v.push({ id: "none", name: "No tracking number", list: all.filter(bare) }, { id: "asked", name: "Asked by email", list: all.filter(function (o) { return asked[o.id]; }) });
    var ch = {}; all.forEach(function (o) { ch[o.channel] = 1; });
    if (Object.keys(ch).length > 1) Object.keys(ch).sort().forEach(function (c) { v.push({ id: "shop:" + c, name: c, list: all.filter(function (o) { return o.channel === c; }) }); });
    return v.filter(function (x) { return x.id === "all" || x.list.length || x.id === S.sentView; });
  }
  // Exports carry no tracking numbers, so an older parcel does not ask for one. It can still be added in its panel.
  function bare(o) { return !o.tracking && o.shippedOn && o.shippedOn >= addDays(todayStr(), -13); }
  function shipRow(o) {
    var t = o.tracking, l = trackLink(t);
    var end = t ? (carrierOf(t) ? mk(carrierOf(t)) : "") + '<span class="trk num">' + esc(t) + '</span><button type="button" class="ib sm" data-act="copy" data-id="' + esc(t) + '" aria-label="' + esc("Copy the tracking number of " + o.id) + '" title="Copy">' + icon("i-copy") + "</button>" + (l ? '<a class="lnk" href="' + esc(l[1]) + '" target="_blank" rel="noopener noreferrer">' + l[0] + icon("i-out") + "</a>" : "")
      : bare(o) ? btn("add-tracking", "Add tracking", { of: "to " + o.id, id: o.id, c: "q sm", i: "plus" }) : "";
    return '<div class="shp"><button type="button" class="li" data-act="order" data-id="' + esc(o.id) + '">' + mk(o.channel) + '<span class="tx"><b>' + esc(nm(o.customer) || o.id) + '</b><span class="s">' + esc([o.city ? "To " + iso(o.city) : "", nm(o.customer) ? o.id : ""].filter(Boolean).join(", ")) + '</span></span><span class="tx it2"><span>' + esc(o.items.map(qtyName).join(" + ")) + '</span></span><span class="s x">' + esc(o.shipBy ? "" : gap(o) > shipDays(o.channel) + (weekends() ? 0 : 2) ? gapWords(o) : "") + '</span></button><div class="end">' + end + "</div></div>";
  }
  function sentView() {
    var all = sent(), vs = sentViews(), v = vs.filter(function (x) { return x.id === S.sentView; })[0] || vs[0], today = todayStr();
    if (!all.length) return '<div class="hi"><h1>Shipments</h1></div><section class="glass empty" style="margin-top:0"><h2>Nothing has gone out yet</h2><p>Mark an order shipped and it moves here.</p>' + (toShip().length ? go("today", "What to pack") : "") + "</section>";
    var by = {}; all.forEach(function (o) { if (o.shippedOn) by[o.shippedOn] = (by[o.shippedOn] || 0) + 1; });
    var rows = []; for (var i = 27; i >= 0; i--) { var d = addDays(today, -i), n = by[d] || 0; rows.push({ day: d, v: n, words: plural(n, "parcel", "parcels") }); }
    var week = rows.slice(21).reduce(function (n, r) { return n + r.v; }, 0), from = addDays(today, -29), recent = all.filter(function (o) { return o.shippedOn && o.shippedOn >= from; }), avg = recent.length ? recent.reduce(function (n, o) { return n + gap(o); }, 0) / recent.length : null;
    var none = all.filter(bare).length, last = null;
    var list = upTo(v.list).map(function (o) {
      var h = ""; if (o.shippedOn !== last) { last = o.shippedOn; var dt = parseDay(last), ago = daysOld(last);
        h = '<h2 class="day">' + esc(!dt ? "No date in your export" : ago <= 0 ? "Today" : ago === 1 ? "Yesterday" : dt.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })) + "</h2>"; }
      return h + shipRow(o); }).join("");
    return '<div class="hi"><div><h1>' + esc(week ? numWord(week) + (week === 1 ? " parcel" : " parcels") + " out this week" : "No parcels out this week") + "</h1></div></div>" +
      '<div class="top3"><section class="glass out"><div class="hd"><span class="big">' + num(all.length) + '</span><p>' + (all.length === 1 ? "parcel sent in all" : "parcels sent in all") + "</p></div>" + chart(rows, String, "Parcels sent a day for four weeks, " + week + " in the last 7 days.") + "</section>" +
      '<section class="glass tile"><span class="big">' + (avg == null ? "?" : avg < .05 ? "0" : avg.toFixed(1).replace(/\.0$/, "")) + "</span><p><b>" + (avg != null && avg.toFixed(1) === "1.0" ? "day" : "days") + ' from order to parcel</b></p></section>' +
      (none ? '<button type="button" class="glass tile y" data-act="sent-view" data-id="none"><span class="up"><span class="big">' + none + "</span>" + icon("i-out") + "</span><p><b>without a tracking number</b></p></button>" : '<section class="glass tile y"><span class="big">0</span><p><b>without a tracking number</b></p></section>') + "</div>" +
      filters(vs, v.id, "sent-view") + '<section class="glass list">' + (list || '<p class="none">No parcels here.</p>') + more(v.list, S.shown) + "</section>";
  }

  /* ── Stock ────────────────────────────────────────────────────────────── */
  function stockView() {
    var st = stock().slice().sort(byNeed), out = outOf(st), few = lowOf(st), slow = st.filter(function (s) { return s.slow; }), counts = st.map(function (s) { return s.onHand; }).sort(function (a, b) { return a - b; });
    // The bars share one scale. An item with far more than the rest fills its bar instead of flattening the others.
    var top = Math.max(1, Math.min(counts[counts.length - 1] || 1, 4 * (counts[counts.length >> 1] || 1)));
    if (!st.length) return '<div class="hi"><h1>Stock</h1></div><section class="glass empty" style="margin-top:0"><h2>No stock file yet</h2><p>Drop your Shopify inventory export or Etsy listings file in the exports folder.</p>' + btn("sync", "Read my exports") + "</section>";
    var vs = [{ id: "all", name: "All", list: st }, { id: "out", name: "Sold out", list: out }, { id: "low", name: "Low", list: few }, { id: "order", name: "On order", list: st.filter(function (s) { return s.reorder; }) }, { id: "slow", name: "Not selling", list: slow }].filter(function (x) { return x.id === "all" || x.list.length || x.id === S.stockView; }), v = vs.filter(function (x) { return x.id === S.stockView; })[0] || vs[0];
    var rows = upTo(v.list).map(function (s) {
      var a = Math.min(s.onHand, s.promised), max = Math.max(top, s.onHand), ro = s.reorder;
      return '<div class="st"><button type="button" class="li" data-act="item" data-id="' + esc(s.key) + '">' + big(s.onHand) + '<span class="tx"><b>' + esc(s.name) + '</b>' + (s.free <= 0 || s.low || s.reorder ? stockLine(s) : "") + "</span>" +
        '<span class="lv" role="img" aria-label="' + esc(s.onHand + " on the shelf, " + s.promised + " for orders") + '"><i class="p" style="width:' + a / max * 100 + '%"></i><i class="f" style="width:' + (s.onHand - a) / max * 100 + '%"></i></span><span>' + (s.free <= 0 ? tag("Sold out", "bad") : stockTag(s)) + "</span></button>" +
        '<div class="end">' + (ro && ro.late ? btn("ask-late", "Ask", { of: "about " + s.name, id: s.key, c: "q sm" }) : !ro && s.low ? btn("item", "Reorder", { of: s.name, id: s.key, c: "q sm" }) : "") + "</div></div>"; }).join("");
    var picked = slow.filter(function (s) { return S.promo[s.key]; }), p = promos()[0];
    return '<div class="hi"><div><h1>' + esc(out.length && few.length ? numWord(out.length) + " sold out, " + numWord(few.length).toLowerCase() + " running low" : out.length ? numWord(out.length) + (out.length === 1 ? " item is sold out" : " items are sold out") : few.length ? numWord(few.length) + (few.length === 1 ? " item is running low" : " items are running low") : "Nothing is running low") + '</h1></div>' + btn("suppliers", "Suppliers", { c: "q", view: 1 }) + "</div>" + (vs.length > 1 ? filters(vs, v.id, "stock-view") : "") + '<section class="glass list"><p class="key s x" aria-hidden="true"><span>On the shelf</span><span><i class="p"></i>For orders</span><span><i class="f"></i>Free</span></p>' + (rows || '<p class="none">Nothing here.</p>') + more(v.list, S.shown) + "</section>" +
      (slow.length ? '<section class="glass" style="margin-top:14px"><div class="row sp wrapx"><h2>Not selling</h2><div class="promo" data-viewer-off><label class="s" for="off">Discount %</label><input class="field n" type="number" min="5" max="70" step="5" inputmode="numeric" id="off" placeholder="None" value="' + esc(S.off || "") + '" />' + btn("promo", "Draft a promotion", { i: "send" }) + '</div></div><div style="margin-top:12px">' +
        slow.map(function (s) { return '<button type="button" class="it" data-act="promo-pick" data-id="' + esc(s.key) + '" aria-pressed="' + !!S.promo[s.key] + '">' + big(s.onHand) + '<span class="tx"><b>' + esc(s.name) + '</b><span class="s">' + esc(s.lastSold ? "Last sold " + day(s.lastSold) : "No sale in your exports") + '</span></span><span class="box">' + icon("i-check") + "</span></button>"; }).join("") + "</div>" +
        (p ? '<p class="fine" style="margin-top:8px">' + esc("Last promotion asked " + sinceWords(p.on) + ": " + (p.off ? p.off + "% off " : "") + p.keys.map(function (k) { var s = itemOf(k); return s ? s.name : k; }).join(", ") + ".") + "</p>" : "") + "</section>" : "");
  }

  /* ── Customers: emails to answer, then returns ────────────────────────── */
  // The order a question is about, right beside it: what is in it, where it is, and whether the reply says so.
  function orderCard(e, o) {
    if (!e.order) return ""; if (!o) return '<p class="s">' + esc(statusOf(e)) + "</p>";
    var times = orders().filter(function (x) { return x.state !== "cancelled" && nm(x.customer) && nm(x.customer).toLowerCase() === nm(o.customer).toLowerCase(); }).length, t = o.tracking, gone = o.state === "shipped", d = nm(e.draft || "");
    return '<div class="oc">' + mk(o.channel) + '<div class="g" style="gap:3px"><button type="button" class="ol" data-act="order" data-id="' + esc(o.id) + '">' + esc(o.items.map(qtyName).join(" + ")) + '</button><span class="s x">' + esc(statusOf(e) + (o.packed && !gone ? " It is packed." : "") + (times > 1 ? " Ordered " + times + " times." : "")) + "</span>" +
      (gone ? '<span class="row wrapx" style="gap:8px">' + (t ? (carrierOf(t) ? mk(carrierOf(t)) : "") + '<span class="num x">' + esc(t) + "</span>" : '<span class="s x">No tracking number yet.</span>' + btn("add-tracking", "Add it", { id: o.id, c: "q sm" })) + ((t ? d.indexOf(t) < 0 : NOT_YET.test(d)) && !e.asked ? btn("fill-reply", t ? "Put it in the reply" : "Say it has shipped", { id: e.id, c: "q sm" }) : "") + "</span>" : "") + "</div></div>";
  }
  var NOT_YET = /not (?:yet )?(?:been )?(?:shipped|gone out|left)|packing it now|will send you the tracking/i;
  // The reply with the shipment in it: only the sentences that say it has not shipped go, every other word stays. The
  // shipment takes the place of the first of them, or goes above the name at the end.
  function filledReply(e, o, text) {
    var t = o.tracking, c = carrierOf(t), says = (!o.shippedOn ? "Your order has shipped" : "Your order left " + (o.shippedOn < todayStr() ? "on " + day(o.shippedOn) : "today")) + "." + (t ? " Your " + (c ? c + " " : "") + "tracking number is " + t + "." : "");
    if (!text.trim()) return "Hi " + first(e.name) + ",\n\n" + says;
    var told = false, parts = text.trim().split(/\n\s*\n/).map(function (p) { return NOT_YET.test(p) ? (p.match(/[^.?!]+[.?!]*\s*/g) || [p]).map(function (x) { if (!NOT_YET.test(x)) return x; if (told) return ""; told = true; return says + " "; }).join("").trim() : p; }).filter(Boolean);
    if (told) return parts.join("\n\n");
    var end = parts.length > 1 ? parts[parts.length - 1] : "", sign = end.length < 40 && end && !/[.?!]$/.test(end) ? parts.pop() : "";
    if (parts.length > 1) parts[parts.length - 1] += " " + says; else parts.push(says);
    return parts.concat(sign ? [sign] : []).join("\n\n");
  }
  function customersView() {
    var es = openEmails(), rs = returns(), top = (S.d.returnsNow || {}).top;
    var cards = es.map(function (e) {
      var o = e.order ? orderOf(e.order) : null, k = KIND[e.kind] || "";
      return '<section class="glass g" style="gap:16px" data-email="' + esc(e.id) + '"><div class="row sp wrapx" style="align-items:start"><h2>' + esc(nm(e.name)) + '</h2><span class="s x" style="padding-top:6px;white-space:nowrap">' + esc(cap((e.via === "Etsy" ? "Etsy message, " : "") + (k ? (e.via === "Etsy" ? k.toLowerCase() : k) + ", " : "") + sinceWords(e.on))) + '</span></div><p class="quote">\u201c' + esc(iso(e.quote)) + '\u201d</p>' + orderCard(e, o) +
        '<label class="fld"><span class="sr">' + esc("Your reply to " + nm(e.name)) + '</span><textarea class="field" id="draft-' + esc(e.id) + '" data-draft="' + esc(e.id) + '" placeholder="No reply drafted yet. Write one, or ask Shop Assistant.">' + esc(nm(e.draft || "")) + '</textarea></label><div class="row wrapx" data-viewer-off>' +
        (e.asked ? tag("Waiting for your OK in the chat", "warn") + btn("unask", "Not waiting", { id: e.id, c: "q sm" }) : e.via === "Etsy" ? btn("copy-reply", "Copy the reply", { id: e.id, i: "copy" }) : btn("reply", "Send for my OK", { id: e.id, i: "send" })) + btn("answered", "Mark answered", { id: e.id, c: "q", i: "check" }) + (o && (e.kind === "return" || e.kind === "complaint") && !returnedEmail(e) ? btn("return-from-email", "Add a return", { id: e.id, c: "q", i: "return" }) : "") + "</div></section>"; }).join("");
    var rets = rs.map(function (r) {
      return '<li><div class="tx" style="flex:1"><b>' + esc(iso(nm(r.customer) || r.order) + ", " + r.name) + '</b><span class="s" style="white-space:normal">' + esc((r.quote ? "\u201c" + iso(r.reason) + "\u201d" : r.reason + ".") + " " + day(r.on)) + '</span><div class="row wrapx" style="padding-top:8px" role="group" aria-label="' + esc("Reason and outcome, " + (nm(r.customer) || r.order) + ", " + r.name) + '"><label class="sr" for="why-' + esc(r.id) + '">Kind of reason</label><select class="pick" id="why-' + esc(r.id) + '" data-why="' + esc(r.id) + '">' + whyOptions(r.why) + "</select>" +
        Object.keys(OUTCOME).map(function (k) { return '<button type="button" class="btn sm ' + (r.outcome === k ? "" : "q") + '" data-act="outcome" data-id="' + esc(r.id) + '" data-outcome="' + (r.outcome === k ? "" : k) + '" aria-pressed="' + (r.outcome === k) + '">' + esc(OUTCOME[k]) + "</button>"; }).join("") + '<button type="button" class="lnk x" data-act="return-remove" data-id="' + esc(r.id) + '" data-viewer-off>Remove<span class="sr">' + esc(" the return of " + r.name) + '</span></button></div></div>' + (r.outcome ? "" : tag("Decide", "warn")) + "</li>"; }).join("");
    return '<div class="hi"><div><h1>' + esc(es.length ? numWord(es.length) + (es.length === 1 ? " customer is waiting" : " customers are waiting") : mailUnread() ? "Your mail has not been read yet" : "Nobody is waiting for a reply") + "</h1>" + (S.d.mailOn && !S.sample ? '<p class="s" style="margin-top:8px">' + esc("Mail read " + sinceWords(S.d.mailOn) + ".") + "</p>" : "") + "</div>" + btn("check-mail", "Check my mail", { c: "q", i: "mail" }) + "</div>" + B.stoppedLine("gmail") +
      '<div class="c2">' + cards + '<section class="glass" style="grid-column:1/-1"><div class="row sp wrapx"><h2>Returns</h2>' + btn("return-add", "Add a return", { c: "q", i: "plus" }) + "</div>" + reasonCounts(top) + (rs.length ? '<ul class="rows" style="margin-top:10px">' + rets + "</ul>" : '<p class="none">Nothing has come back.</p>') + "</section></div>";
  }

  function whyOptions(on) { return '<option value="">' + (on ? "No reason picked" : "Pick a reason") + "</option>" + Object.keys(REASONS).map(function (k) { return '<option value="' + k + '"' + (k === on ? " selected" : "") + ">" + REASONS[k] + "</option>"; }).join(""); }
  // Returns in 30 days by reason, so an item with a fault stands out.
  function reasonCounts(top) { var l = (S.d.returnsNow || {}).reasons || []; return l.length ? '<div class="row wrapx" style="margin-top:14px" role="group" aria-label="Returns by reason in 30 days">' + l.map(function (x) { return tag('<b class="num">' + x.qty + "</b> " + esc(x.name), x.why === "damaged" || x.why === "wrong" ? "bad" : ""); }).join("") + (top ? tag("Most returned: " + esc(top.name)) : "") + "</div>" : ""; }

  /* ── Money ────────────────────────────────────────────────────────────── */
  function moneyView() {
    var t = trend(), p = S.d.profit || { items: [], shops: [] }, w = S.d.week || {}, c = p.currency || t.currency, best = Math.max.apply(null, [1].concat(p.shops.map(function (s) { return s.left; }))), each = p.items.filter(function (x) { return x.each != null; }).sort(function (a, b) { return b.each - a.each; }), top = Math.max.apply(null, [.01].concat(each.map(function (x) { return x.each; }))), bare = p.items.filter(function (x) { return x.left == null; }), rp = repeats(), fresh = p.items.length && !each.length;
    // Before the first cost is entered there is no profit to show, so the shops are compared by what they sold.
    if (fresh) best = Math.max.apply(null, [1].concat(p.shops.map(function (s) { return s.sales; })));
    return '<div class="hi"><div><h1>' + esc(round(t.last7)) + ' sold in 7 days</h1><p class="s" style="margin-top:8px">Paid items after discounts and refunds. Shipping and tax are left out.' + (t.partial && !S.sample && coverWords() ? " " + esc(coverWords()) : "") + '</p></div>' + btn("costs", "Costs and fees", { c: "q", view: 1 }) + '</div><section class="glass" style="--h:240px">' + (change() || w.top ? '<div class="row sp wrapx" style="margin-bottom:24px">' + (w.top ? "<b>Best seller: " + esc(w.top.name) + "</b>" : "<span></span>") + changeTag() + "</div>" : "") + salesChart() + (w.otherCurrency ? '<p class="fine" style="margin-top:10px">' + esc(plural(w.otherCurrency, "order", "orders") + " in another currency not counted.") + "</p>" : "") + '</section><div class="c2" style="margin-top:14px"><section class="glass g" style="gap:18px"><h2>' + (fresh ? "Sold in 30 days" : esc(round(Math.abs(p.left || 0)) + (p.left < 0 ? " loss" : " profit") + " in 30 days")) + '</h2>' +
      (p.shops.length ? p.shops.map(function (s) { return '<div class="g" style="gap:7px"><div class="row sp"><span class="row">' + mk(s.shop) + "<b>" + esc(s.shop) + '</b></span>' + (!fresh && s.counted === 0 ? '<span class="s">No cost yet</span>' : '<span class="num">' + esc(money(fresh ? s.sales : s.left, c)) + "</span>") + '</div><div class="lv"><i style="width:' + Math.max(0, fresh ? s.sales : s.left) / best * 100 + "%;background:" + (s.shop === "Etsy" ? "#d9571f" : "#5a8f3c") + '"></i></div><p class="s x">' + esc((fresh ? "" : s.noCost.length && s.counted ? "From " + money(s.covered, c) + " of the " + money(s.sales, c) + " sold. The rest has no cost yet. " : money(s.sales, c) + " sold. ") + money(s.fees, c) + " in fees" + (feesGuessed(s, p) ? s.feesFromExport ? ", partly estimated" : ", estimated" : "") + "." + (s.freePost && !fresh ? " " + plural(s.freePost, "order", "orders") + " had free shipping, and that postage is not counted." : "")) + "</p>" + (s.freePost && !fresh ? "<div>" + btn("costs", "Add what postage costs", { c: "q sm", view: 1 }) + "</div>" : "") + "</div>"; }).join("") : '<p class="none">No sales in the last 30 days.</p>') +
      (bare.length && !fresh ? '<p class="fine">' + esc(bare.length > 3 ? bare.length + " items have no cost yet, so they are not counted." : "Not counted: " + bare.map(function (x) { return x.name; }).join(", ") + (bare.length === 1 ? ", which has" : ", which have") + " no cost yet.") + "</p>" + btn("costs", "Add the cost", { c: "q sm" }) : "") + '</section><section class="glass g"><h2>Profit on each one sold</h2>' +
      (each.length ? each.map(function (x) { return '<div class="pb"><b title="' + esc(x.name) + '">' + esc(x.name) + '</b><span class="lv"><i style="width:' + Math.max(0, x.each) / top * 100 + '%"></i></span><span class="num' + (x.each < 0 ? '" style="color:var(--bad)' : "") + '">' + esc(money(x.each, c)) + "</span></div>"; }).join("") : '<div class="none"><p style="margin-bottom:16px">Add what each item costs you to see this.</p>' + btn("costs", "Add your costs", { c: "sm" }) + "</div>") + "</section>" +
      (rp ? '<section class="glass row sp wrapx" style="grid-column:1/-1"><h2>' + esc(plural(rp, "customer", "customers") + " came back") + '</h2>' + btn("thank-repeat", "Draft thank-you notes", { c: "q", i: "mail" }) + "</section>" : "") + "</div>";
  }

  /* ── Drawing ──────────────────────────────────────────────────────────── */
  var VIEWS = { today: todayView, pack: packView, sent: sentView, stock: stockView, customers: customersView, money: moneyView }, drawn = "";
  function cssq(s) { return String(s).replace(/["\\]/g, "\\$&"); }
  function render(force) {
    if (!S.d) return;
    syncLayout();
    document.documentElement.setAttribute("data-role", ROLE === "viewer" ? "viewer" : "editor");
    $("logo").textContent = shopName() || "Online Store";
    TOOLS.sync(); B.paint(); paintTools(); fitMenu();
    // On a narrow phone the open page's name is slid into sight.
    var bar = $("pages"), on = bar.querySelector("[aria-current]"); if (on && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2;
    var a = document.activeElement, v = $("view"), inside = a && v.contains(a), html = (previewingSample && S.sample && !filming() ? '<div class="row" style="padding-top:8px">' + btn("own", "Back to my shop", { c: "q sm", view: 1 }) + "</div>" : "") + undemo(hasAny() ? VIEWS[S.page]() : emptyView());
    // Words being typed are never drawn over.
    if (html !== drawn && (force || !(inside && a.matches("textarea, input")))) {
      var act = inside && a.getAttribute("data-act"), id = inside && a.getAttribute("data-id"), own = inside && a.id;
      v.innerHTML = html; drawn = html;
      if (act) { var back = v.querySelector('[data-act="' + act + '"]' + (id ? '[data-id="' + cssq(id) + '"]' : "")); if (back) back.focus({ preventScroll: true }); }
      else if (own && $(own)) $(own).focus({ preventScroll: true });
    }
    if (S.sheet && S.sheet !== "return") paintSheet();
    if ($("q").value && document.activeElement === $("q")) paintSugg();
    paintFilm();
  }
  function show(page) {
    if (!VIEWS[page]) page = "today";
    var moved = S.page !== page, from = document.activeElement, bar = from && $("pages").contains(from);
    asked++; if (moved) { S.shown = 20; S.page = page; }
    if (location.hash !== "#sample" && !filming()) try { history.replaceState(null, "", "#" + page); } catch (e) { }
    render(true); toTop();
    // The button that was pressed went with its page, so reading goes on from the new page's heading.
    var h = $("view").querySelector("h1"); if (moved && !bar && h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }

  function toTop() { window.scrollTo(0, 0); $("page").scrollTop = 0; }

  /* ── The example film: Cabinet plays the made-up shop, then offers the person's own ──
     The player is Cabinet's (window.cabinet.film). Only the clicks and the words are here. Without it the page shows the
     example as before, with its own Example label. */
  var filmOn = false;
  /** The made-up shop plays as a film once the page knows there is no shop of the person's own to show, and no first read is on its way. */
  function filming() { return !!(cab && cab.film && loaded && S.sample && $("read-problem").hidden && !B.firstRead()); }
  /** The order to open first: one still to pack whose customer wrote and has a reply ready. */
  function filmRow() {
    var o = toShip().slice(0, 8).filter(function (x) { var e = emailAbout(x.id); return e && e.draft; })[0];
    return o && document.querySelector('.topk [data-act="order"][data-id="' + cssq(o.id) + '"]');
  }
  var FILM = {
    frame: "#frame", fit: "fill", start: "film", lang: "en",
    shots: [
      { rest: 900, find: filmRow },
      { rest: 1500, find: '#sheet:not([hidden]) [data-act="order-email"]' },
      { rest: 1500, find: '#pages [data-page="sent"]' },
      { rest: 1200 }
    ],
    onReplay: atStart
  };
  /** The page as it first was: Today from its top, nothing open, ticked, picked or typed. */
  function atStart() {
    closeSheet(); hush(); closeSugg();
    S.page = "today"; S.view = S.sentView = S.stockView = "all"; S.shown = 20; S.tick = {}; S.promo = {}; S.off = ""; S.order = S.item = null;
    drawn = null; render(true); toTop();
  }
  function paintFilm() {
    var film = cab && cab.film; if (!film) return;
    if (!filming()) { if (filmOn) { filmOn = false; film.stop(); atStart(); } return; }
    if (!filmOn) { filmOn = true; atStart(); return; }
    var mine = ROLE !== "viewer";
    film.play(Object.assign(FILM, {
      press: mine ? ACTS.own : null,
      words: {
        title: "This is how your shop looks in Cabinet", made: "A made-up shop", endTitle: "Now, your own shop", button: "Start with my shop",
        line: mine ? "Bring in your order files from Shopify or Etsy, and this page fills with your own orders." : "The owner of this cabinet can bring in the shop\u2019s orders."
      }
    }));
  }

  /* ── Panels: an order, an item, the pick list ─────────────────────────── */
  function emailAbout(id) { return openEmails().filter(function (e) { return e.order === id; })[0] || null; }
  function sheetOrder() {
    var o = orderOf(S.order), waiting = o.state === "to-ship", miss = lack(o), e = emailAbout(o.id), n = daysOld(o.on), l = trackLink(o.tracking), late = null;
    var items = o.items.map(function (i, at) {
      var k = keyOf(i), tk = tickKey(o, i, at), s = itemOf(k), m = miss && miss[k], said = sayLine(i), line2 = i.out === "sent" ? "Already sent" : i.out && waiting ? "Nothing to pack" : !waiting ? money(i.price * i.qty, o.currency) : o.packed ? "" : !s ? "Not in your stock file" : m ? (i.qty > m ? "Only " + num(i.qty - m) : "None") + " left for this order" : "";
      if (m && s && s.reorder && s.reorder.late) late = s;
      return waiting && !o.packed && !i.out ? '<button type="button" class="it" data-act="tick" data-id="' + esc(tk) + '" aria-pressed="' + !!S.tick[tk] + '">' + big(i.qty) + '<span><b>' + esc(i.name) + "</b>" + (line2 ? '<br><span class="s"' + (m ? ' style="color:var(--bad)"' : "") + ">" + esc(line2) + "</span>" : "") + said + '</span><span class="box">' + icon("i-check") + "</span></button>"
        : '<div class="it">' + big(i.qty) + "<span><b>" + esc(i.name) + "</b>" + said + '</span><span class="s num">' + esc(line2) + "</span></div>"; }).join("");
    var out = (waiting && o.fast ? "<div>" + fastTag(o) + "</div>" : "") + "<div>" + items + "</div>";
    if (o.added) out += '<div class="note"><p>You added this order. When it comes in your ' + esc(o.channel) + " file, the file takes its place.</p>" + btn("order-remove", S.sure === "order-remove|" + o.id ? "Yes, remove it" : "Remove this order", { id: o.id, c: "q sm" }) + "</div>";
    if (o.note) out += '<div class="note"><p>' + esc(o.note) + "</p></div>";
    if (o.unpaid) out += '<div class="note bad"><p><b>Not paid yet.</b> Your export says the payment is not complete.</p></div>';
    if (o.hold) out += '<div class="note bad"><p><b>The payment is not taken yet.</b> ' + esc(o.channel) + " holds the money. Take it there before you ship.</p></div>";
    if (waiting && o.refunded) out += '<div class="note bad"><p><b>' + esc(money(o.refunded, o.currency)) + " refunded.</b> Your export does not say for which item. Check in " + esc(o.channel) + " what still has to go.</p></div>";
    if (e) out += '<div class="note"><p class="quote">\u201c' + esc(iso(e.quote)) + '\u201d</p><button type="button" class="lnk" data-act="order-email" data-id="' + esc(e.id) + '">' + esc("Reply to " + first(e.name)) + icon("i-right") + "</button></div>";
    if (miss) { var ks = Object.keys(miss); out += '<div class="note bad"><p><b>' + esc(ks.map(function (k) { var s = itemOf(k); return num(miss[k]) + " " + (s ? s.name : k); }).join(" and ") + " missing.") + "</b> " + esc(late ? cap(reorderWords(late)) + (late.reorder.supplierName ? " from " + nm(late.reorder.supplierName) : "") + "." : "The shelf cannot fill this order yet.") + '</p><div class="row wrapx">' + (late ? btn("ask-late", "Ask the supplier", { id: late.key, c: "sm", i: "mail" }) : btn("item", "Reorder", { id: ks[0], c: "sm" })) + btn("delay-one", "Tell " + first(o.customer || "them"), { id: o.id, c: "q sm", i: "chat", off: !o.email && o.channel !== "Etsy" }) + "</div></div>"; }
    if (o.state !== "cancelled") {
      out += '<label class="fld" for="trk-in" data-viewer-off>' + (waiting ? "Tracking number, if you have one" : "Tracking number") + '<input class="field num" id="trk-in" maxlength="60" autocomplete="off" spellcheck="false" value="' + esc(S.trk != null ? S.trk : o.tracking || "") + '" /></label>';
      if (waiting) out += '<div class="g" style="gap:8px">' + btn("ship", S.sure === "ship|" + o.id ? (o.unpaid ? "Not paid yet. Ship it anyway" : o.hold ? "Payment not taken. Ship it anyway" : "Items are missing. Ship it anyway") : "Mark shipped", { id: o.id, i: "truck", c: "w" }) + (o.packed ? btn("unpack", "Not packed after all", { id: o.id, i: "undo", c: "q w" }) : btn("packed", "Packed, goes out later", { id: o.id, i: "box", c: "q w" })) + "</div>";
      else out += '<div class="row wrapx">' + btn("save-tracking", o.tracking ? "Save the change" : "Save tracking number", { id: o.id }) + (l ? '<a class="btn q" href="' + esc(l[1]) + '" target="_blank" rel="noopener noreferrer">Track at ' + l[0] + icon("i-out") + "</a>" : "") + "</div>";
    }
    if (waiting && o.to) out += '<div class="addr"><div class="row sp"><h3>Ship to</h3>' + btn("copy-address", "Copy", { id: o.id, c: "q sm", i: "copy", view: 1 }) + "</div><p>" + esc(nm(o.to)).replace(/\n/g, "<br>") + "</p>" + (o.method ? '<p class="s x">' + esc(o.method) + "</p>" : "") + "</div>";
    out += '<ol class="tl" aria-label="What happened">' + story(o).map(function (x) { return '<li class="' + (x.next ? "next" : "") + '"><b>' + esc(x.b) + '</b>' + (x.next ? '<button type="button" class="s x ol" data-act="ship-days">' + esc(x.s) + "</button>" : '<span class="s x">' + esc(x.s) + "</span>") + "</li>"; }).join("") + "</ol>";
    out += '<dl class="facts">' + (o.email ? "<dt>Email</dt><dd>" + esc(o.email) + "</dd>" : "") + "<dt>Total</dt><dd>" + esc(money(o.total, o.currency)) + "</dd></dl>";
    if (o.state === "shipped") out += '<div class="row wrapx">' + btn("return-order", "Add a return", { id: o.id, c: "q sm", i: "return" }) + (o.byHand && o.byHand.shipped && o.exportSays !== "shipped" ? btn("unship", "Not shipped after all", { id: o.id, c: "q sm", i: "undo" }) : "") + "</div>";
    if (waiting) out += '<p class="fine">Mark it shipped in ' + esc(o.channel) + " too, so the customer hears from the shop.</p>";
    return out;
  }
  // One order from the day it was placed, step by step, with who did what.
  function story(o) {
    var l = [{ on: o.on, r: 0, b: "Ordered on " + o.channel }], tr = (hand().tracking || {})[o.id], who = function (h) { return h && h.by && h.by !== "You" ? "by " + nm(h.by) : ""; };
    emails().forEach(function (e) { if (e.order !== o.id) return; l.push({ on: e.on, r: 1, b: first(e.name) + " wrote", w: KIND[e.kind] || nm(e.subject) }); if (e.done) l.push({ on: e.done.on, r: 2, b: "Answered", w: e.done.by === "Gmail" ? "in Gmail" : who(e.done) }); });
    if (o.packed) l.push({ on: o.packed.on, r: 3, b: "Packed", w: who(o.packed) });
    if (o.state === "shipped") l.push({ on: o.shippedOn || "", r: 4, b: "Shipped", w: [o.exportSays === "shipped" || !o.byHand ? "in your " + o.channel + " export" : "marked " + (who(o.byHand) || "here"), gapWords(o).toLowerCase()].filter(Boolean).join(", ") });
    if (tr) l.push({ on: tr.on, r: 5, b: "Tracking number added", w: [carrierOf(tr.number), who(tr)].filter(Boolean).join(", ") });
    returns().forEach(function (r) { if (r.order !== o.id) return; l.push({ on: r.on, r: 6, b: "Return: " + r.name, w: r.why ? REASONS[r.why] : "" }); if (r.decided) l.push({ on: r.decided.on, r: 7, b: OUTCOME[r.outcome], w: who(r.decided) }); });
    l.sort(function (a, b) { return a.on < b.on ? -1 : a.on > b.on ? 1 : a.r - b.r; });
    l = l.map(function (x) { return { b: x.b, s: [x.on ? cap(sinceWords(x.on)) : "No date in your export", x.w].filter(Boolean).join(", ") }; });
    if (o.state === "cancelled") l.push({ b: o.back ? "Refunded" : "Cancelled", s: "" });
    if (o.state === "to-ship") l.push({ next: 1, b: "Ship by " + day(o.shipBy), s: byWords(o) === "Ship today" ? "That is today" : daysOld(o.shipBy) > 0 ? byWords(o) : "Tap to change the days" });
    return l;
  }
  function orderNav() {
    var o = orderOf(S.order); if (!o) return "";
    var q = toShip(), at = q.indexOf(o), head = mk(o.channel) + '<span class="num s">' + esc(o.id) + "</span>";
    return head + (at >= 0 && q.length > 1 ? '<button type="button" class="ib sm" data-act="step" data-id="-1" aria-label="Previous order"' + (at ? "" : " disabled") + ">" + icon("i-prev") + '</button><button type="button" class="ib sm" data-act="step" data-id="1" aria-label="Next order"' + (at < q.length - 1 ? "" : " disabled") + ">" + icon("i-next") + "</button>" : "");
  }
  function sheetItem() {
    var s = itemOf(S.item), ro = s.reorder, sup = suppliers(), who = toShip().filter(function (o) { return boxOf(o).some(function (i) { return keyOf(i) === s.key; }); });
    var out = pieces(s) + '<div class="nums"><div><span class="big">' + num(s.onHand) + '</span><span class="s x">on the shelf</span></div><div><span class="big">' + num(s.promised) + '</span><span class="s x">for orders</span></div><div><span class="big">' + num(s.sold28) + '</span><span class="s x">sold in 4 weeks</span></div></div>';
    if (ro) out += '<div class="note' + (ro.late ? " bad" : "") + '"><p><b>' + esc(num(ro.qty) + " on order") + "</b>" + esc(" from " + (nm(ro.supplierName) || "your supplier") + (ro.late ? ", " + plural(Math.max(1, daysOld(ro.arrives)), "day", "days") + " late." : ro.sent ? ", due " + day(ro.arrives) + "." : ", due " + day(ro.arrives) + ". The email waits for your OK in the chat.")) + '</p><div class="row wrapx" data-viewer-off>' + (ro.late ? btn("ask-late", "Ask the supplier", { id: s.key, c: "sm", i: "mail" }) : !ro.sent ? btn("ro-sent", "I sent it", { id: s.key, c: "sm", i: "check" }) : "") + btn("ro-clear", S.sure === "ro-clear|" + s.key ? "Yes, remove the reorder" : "Not coming", { id: s.key, c: "q sm" }) + '</div></div><div class="form" data-viewer-off><label class="fld" for="ro-got">How many came in<input class="field n" type="number" min="1" id="ro-got" value="' + ro.qty + '" inputmode="numeric" /></label>' + btn("ro-got", "Add to the shelf", { id: s.key, i: "box", c: ro.late || ro.sent ? "" : "q" }) + "</div>";
    else out += '<div class="form" data-viewer-off><h3>Reorder</h3>' + (sup.length ? '<div class="two"><label class="fld" for="ro-qty">How many<input class="field" type="number" min="1" id="ro-qty" inputmode="numeric" value="' + Math.max(6, Math.ceil((s.sold28 * 2 - s.free) / 6) * 6) + '" /></label><label class="fld" for="ro-day">Needed by<input class="field" type="date" id="ro-day" min="' + todayStr() + '" value="' + addDays(todayStr(), 21) + '" /></label></div><label class="fld" for="ro-sup">Supplier<select class="field" id="ro-sup">' + sup.map(function (x) { return '<option value="' + esc(x.id) + '">' + esc(nm(x.name)) + "</option>"; }).join("") + "</select></label>" + btn("reorder", "Draft the email", { id: s.key, i: "mail" }) + '<p class="fine">Enough for about 8 weeks at this pace.</p>' : '<p class="s">Add the supplier you buy this from first.</p>' + btn("suppliers", "Add a supplier", { c: "q" })) + "</div>";
    out += '<label class="fld" for="ro-at" data-viewer-off>Counts as low when this many are free<input class="field n" type="number" min="0" id="ro-at" data-at="' + esc(s.key) + '" inputmode="numeric" value="' + s.reorderAt + '" /></label><label class="fld" for="lead" data-viewer-off>Made to order? Days you need to make one<input class="field n" type="number" min="1" max="180" id="lead" data-lead="' + esc(s.key) + '" inputmode="numeric" placeholder="None" value="' + (s.lead || "") + '" /></label>';
    if (who.length) out += "<div><h3>Orders waiting for it</h3>" + who.slice(0, 8).map(orderRow).join("") + "</div>";
    return out;
  }
  // Each piece to fetch, and who it is for. The oldest orders get theirs first.
  function sheetPick() {
    var l = (S.d.picklist || []); if (!l.length) return '<p class="s">' + (toShip().some(function (o) { return o.packed; }) ? "Everything is packed." : "Nothing to pack.") + "</p>";
    return '<div class="row sp wrapx noprint">' + daysButton() + btn("print", canPdf() ? "Save as PDF" : "Print", { c: "q sm", i: "print", view: 1 }) + "</div><div>" + l.map(function (p) {
      var s = itemOf(p.key), left = s ? s.onHand : Infinity, k = pickKey(p);
      return '<button type="button" class="it" data-act="tick" data-id="' + esc(k) + '" aria-pressed="' + !!S.tick[k] + '">' + big(p.qty) + "<span><b>" + esc(p.name) + '</b><span class="fo">' + toPack().map(function (o) {
        var n = boxOf(o).reduce(function (t, i) { return t + (keyOf(i) === p.key ? i.qty : 0); }, 0); if (!n) return "";
        var m = lack(o) && lack(o)[p.key]; return '<i class="' + (m || o.refunded ? "m" : "") + '">' + esc((n > 1 ? num(n) + " for " : "") + iso(nm(o.customer) || "No name") + " " + o.id + (m ? ", " + num(m) + " missing" : "") + (o.refunded ? ", " + money(o.refunded, o.currency) + " refunded, check what goes" : "")) + boxOf(o).filter(function (i) { return keyOf(i) === p.key && i.say; }).map(sayLine).join("") + (o.added && o.note ? sayLine({ say: o.note }) : "") + "</i>"; }).join("") + '</span></span><span class="box">' + icon("i-check") + "</span></button>"; }).join("") + "</div>";
  }
  // Ideas: a few real asks, one tap each. The answer comes in the chat; the page claims nothing.
  var IDEAS = [
    ["What do I need to pack today?", "What do I need to pack today? Use node shop/shop.mjs picklist and node shop/shop.mjs ship. Give me one short pick list in the chat, and say which items are short. Send nothing."],
    ["Which items should I reorder this week?", "Which items should I reorder this week? Use node shop/shop.mjs stock. List the low items, how many are left and how fast they sell. Draft nothing and send nothing yet."],
    ["Who do I buy each low item from?", null],
    ["Which items leave me the most money?", "Which items leave me the most money after item costs and shop fees? Use node shop/shop.mjs profit. Tell me the top three and the bottom three in the chat, and name any item with no cost yet."],
    ["Draft replies to every email waiting", "Draft a reply to every customer email still open (node shop/shop.mjs emails), using each order's real status. Show me each draft for approval. Send nothing."]
  ];
  function sheetIdeas() {
    var why = noAsk();
    return (why ? '<p class="fine">' + esc(why) + "</p>" : "") + '<ul class="ideas">' + IDEAS.map(function (x, i) { return '<li><button type="button" data-act="idea" data-id="' + i + '"><b>' + esc(x[0]) + "</b></button></li>"; }).join("") + "</ul>";
  }
  function costItems() {
    var p = S.d.profit || {}, seen = {}, out = [], cost = hand().cost || {};
    stock().forEach(function (x) { seen[x.key] = 1; out.push({ key: x.key, name: x.name }); });
    (p.items || []).forEach(function (x) { if (!seen[x.key]) { seen[x.key] = 1; out.push({ key: x.key, name: x.name }); } });
    return out.sort(function (a, b) { return (!!cost[a.key]) - (!!cost[b.key]) || a.name.localeCompare(b.name); });
  }
  function sheetCosts() {
    var cost = hand().cost || {}, p = S.d.profit || {}, fees = p.fees || {};
    var items = costItems().map(function (it) {
      var k = cost[it.key];
      return '<li data-costrow="' + esc(it.key) + '"><span class="tx"><b>' + esc(it.name) + "</b></span>" +
        '<span><label class="sr" for="cost-' + esc(it.key) + '">What ' + esc(it.name) + ' costs you</label><input class="field n" type="number" min="0" step="0.01" inputmode="decimal" id="cost-' + esc(it.key) + '" data-cost="' + esc(it.key) + '" placeholder="0.00" value="' + (k ? k.cost : "") + '" /></span></li>';
    }).join("");
    var shops = ["Etsy", "Shopify"].map(function (sh) {
      var f = fees[sh] || {};
      return '<li style="display:grid" data-feerow="' + sh + '"><span class="tx"><b>' + sh + "</b><span class=\"s\" style=\"white-space:normal\">" + esc(f.estimate ? "Estimate" + (f.why ? " from " + f.why : "") : "Your rate") + "</span></span>" +
        '<div class="row wrapx"><label class="fld" for="fee-pct-' + sh + '">Percent</label><input class="field n" type="number" min="0" max="30" step="0.1" inputmode="decimal" id="fee-pct-' + sh + '" data-fee="' + sh + '" value="' + f.pct + '" />' +
        '<label class="fld" for="fee-fixed-' + sh + '">Plus per order $</label><input class="field n" type="number" min="0" max="10" step="0.01" inputmode="decimal" id="fee-fixed-' + sh + '" data-fee="' + sh + '" value="' + f.fixed + '" />' +
        '<label class="fld" for="post-' + sh + '">Postage per parcel $</label><input class="field n" type="number" min="0" max="500" step="0.01" inputmode="decimal" id="post-' + sh + '" data-post="' + sh + '" placeholder="0.00" value="' + (((hand().postage || {})[sh] || {}).cost != null ? hand().postage[sh].cost : "") + '" />' +
        (f.estimate ? "" : '<button type="button" class="btn sm q" data-act="fee-reset" data-id="' + sh + '">Use the estimate</button>') + "</div></li>";
    }).join("");
    return "<h3>What each item costs you</h3>" + '<ul class="rows">' + items + "</ul>" +
      '<h3>What each shop takes</h3><p class="fine">A Shopify payouts export brings the real fees. Etsy ads and offsite ads are not in the estimate, so raise the percent if you pay for them. Add what a parcel costs you to post, on average. Left empty, it counts as whatever the buyer paid.</p><ul class="rows">' + shops + "</ul>";
  }
  function sheetSuppliers() {
    var list = suppliers().map(function (x) {
      return '<li data-sup="' + esc(x.id) + '"><span class="tx"><b>' + esc(nm(x.name)) + "</b><span class=\"s\">" + esc(x.email || "No email") + "</span></span>" +
        '<button type="button" class="btn sm q" data-act="supplier-remove" data-id="' + esc(x.id) + '">Remove<span class="sr">' + esc(" " + nm(x.name)) + '</span></button></li>';
    }).join("");
    return (list ? '<ul class="rows">' + list + "</ul>" : '<p class="fine">No suppliers yet. Add the ones you reorder from.</p>') +
      '<h3>Add a supplier</h3><div class="form"><label class="fld" for="sup-name">Name<input class="field" id="sup-name" maxlength="80" autocomplete="off" /></label>' +
      '<label class="fld" for="sup-email">Email<input class="field" type="email" id="sup-email" maxlength="120" autocomplete="off" /></label>' +
      '<button type="button" class="btn" data-act="supplier-add">Add supplier</button></div>';
  }
  function itemOptions(o) { return (o ? o.items : []).map(function (i) { return '<option value="' + esc(i.sku || i.name) + '">' + esc(i.name) + "</option>"; }).join(""); }
  // Opened from an email, it is filled in from it: that order, and the customer's own words as the reason.
  function sheetReturn() {
    var e = S.retFrom ? emailOf(S.retFrom) : null, eo = S.retOrder ? orderOf(S.retOrder) : e && e.order ? orderOf(e.order) : null;
    var os = eo ? [eo] : orders().filter(function (o) { return o.state !== "cancelled"; }).slice().reverse();
    return '<div class="form"><label class="fld" for="ret-order">Order<select class="field" id="ret-order"' + (eo ? " disabled" : "") + ">" + os.map(function (o) { return '<option value="' + esc(o.id) + '">' + esc(o.id + " " + nm(o.customer || "") + ", " + day(o.on)) + "</option>"; }).join("") + "</select></label>" +
      '<label class="fld" for="ret-item">Item<select class="field" id="ret-item">' + itemOptions(os[0]) + "</select></label>" +
      '<label class="fld" for="ret-qty">How many<input class="field n" type="number" min="1" step="1" inputmode="numeric" id="ret-qty" value="1" /></label>' +
      (e ? '<label class="fld" for="ret-why">Why it came back<input class="field" id="ret-why" readonly value="' + esc(e.quote) + '" /></label>'
        : '<label class="fld" for="ret-why">Why it came back<input class="field" id="ret-why" maxlength="300" autocomplete="off" placeholder="Arrived chipped" /></label>') +
      '<label class="fld" for="ret-kind">Kind of reason<select class="field" id="ret-kind">' + whyOptions(e && e.kind === "complaint" ? "damaged" : "") + "</select></label>" +
      '<label class="fld" for="ret-out">Outcome<select class="field" id="ret-out"><option value="">Not decided yet</option>' + Object.keys(OUTCOME).map(function (k) { return '<option value="' + k + '">' + OUTCOME[k] + "</option>"; }).join("") + "</select></label>" +
      '<label class="fld" for="ret-on">The day it came back<input class="field d" type="date" id="ret-on" max="' + todayStr() + '" value="' + todayStr() + '" /></label>' +
      '<button type="button" class="btn" data-act="return-save">Save return</button></div>';
  }
  /* Asks that act on what is open. The answer comes in the chat; the page claims nothing. */
  var ASKS = {
    delay: "For each order whose ship-by day is today or past (node shop/shop.mjs ship), leaving out the ones not paid yet and the ones with no email address, draft a short, kind note to the customer: thank them, say their order has not shipped yet, and that I will send it soon. Promise no date. Show me each draft for approval. Send nothing.",
    suppliers: "For each low item (node shop/shop.mjs stock), look in my mail for the supplier I last ordered it from: their name, their email and when. List it in the chat. Draft nothing and send nothing yet.",
    repeat: "Find the customers who ordered from me more than once in my exports (node shop/shop.mjs ship and the orders files in exports/). Draft a short thank-you note to each, with no discount unless I say so. Show me each draft for approval. Send nothing."
  };
  function repeats() { var c = {}; orders().forEach(function (o) { var k = nm(o.customer || "").toLowerCase(); if (k) c[k] = (c[k] || 0) + 1; }); return Object.keys(c).filter(function (k) { return c[k] > 1; }).length; }

  /* ── The rest of the panels ───────────────────────────────────────────── */
  var SHEETS = {
    days: function () { var ro = canEdit() || S.sample ? "" : " disabled"; return ["When orders have to leave", "", '<div class="two">' + ["Shopify", "Etsy"].map(function (c) { return '<label class="fld" for="days-' + c + '">' + c + ', days after the order<input class="field" type="number" min="1" max="60" id="days-' + c + '" data-days="' + c + '" inputmode="numeric" value="' + shipDays(c) + '"' + ro + " /></label>"; }).join("") + '</div><label class="chk" for="weekends"><input type="checkbox" id="weekends"' + (weekends() ? " checked" : "") + ro + ' />Count weekends too</label><p class="fine">Match the processing time each shop promises. An item you make to order can have its own days, in Stock.</p>']; },
    "order-add": function () { return ["Add an order", "", '<div class="form"><p class="s">For an order your shop\u2019s file does not have yet. When the file brings it, the file\u2019s own takes its place.</p><div class="two"><label class="fld" for="add-shop">Shop<select class="field" id="add-shop"><option>Etsy</option><option>Shopify</option></select></label><label class="fld" for="add-on">Ordered on<input class="field" type="date" id="add-on" max="' + todayStr() + '" value="' + todayStr() + '" /></label></div><label class="fld" for="add-id">Order number<input class="field" id="add-id" maxlength="40" autocomplete="off" /></label><label class="fld" for="add-name">Customer<input class="field" id="add-name" maxlength="80" autocomplete="off" /></label><label class="fld" for="add-items">What they ordered, one item on each line<textarea class="field" id="add-items" style="min-height:96px" placeholder="2 x Stoneware mug, Sage"></textarea></label><label class="fld" for="add-note">Personalization or a note<input class="field" id="add-note" maxlength="600" autocomplete="off" /></label>' + btn("order-save", "Add the order") + "</div>"]; },
    ideas: function () { return ["Ideas", "", sheetIdeas()]; },
    costs: function () { return ["Costs and fees", "", sheetCosts()]; },
    suppliers: function () { return ["Suppliers", "", sheetSuppliers()]; },
    "return": function () { var e = S.retFrom && emailOf(S.retFrom); return ["Add a return", e ? "From " + first(e.name) + "'s email" : "", sheetReturn()]; },
    pick: function () { return ["Pick list", num((S.d.totals || {}).items || 0) + ((S.d.totals || {}).items === 1 ? " piece" : " pieces") + " for " + plural(toPack().length, "order", "orders"), sheetPick()]; },
    order: function () { var o = orderOf(S.order), n = o && daysOld(o.on); return o && [nm(o.customer) || o.id, o.state === "shipped" ? "Shipped " + (o.shippedOn ? sinceWords(o.shippedOn) : "") + (o.city ? " to " + iso(o.city) : "") : o.state === "cancelled" ? (o.back ? "Refunded, nothing to send" : "Cancelled") : (o.city ? "Going to " + iso(o.city) + ". " : "") + (n > 0 ? "Waiting " + waitWords(n) + "." : "Ordered today."), sheetOrder()]; },
    item: function () { var s = itemOf(S.item); return s && [s.name, s.free < 0 ? num(-s.free) + " short for the orders waiting" : s.daysLeft == null ? "No sale in the last 4 weeks" : num(s.free) + " free, about " + plural(s.daysLeft, "day", "days") + " at this pace", sheetItem()]; }
  };
  var sheetFrom = null, sheetKey = null;
  function paintSheet() {
    var d = SHEETS[S.sheet](); if (!d) return closeSheet();
    // A redraw while the person types keeps what they typed.
    var f = document.activeElement, box = $("sheet"), fid = f && box.contains(f) ? f.id : null, act = fid === "" && f.getAttribute("data-act"), aid = act && f.getAttribute("data-id"), kept = {};
    if (paintSheet.of === S.sheet + "|" + (S.sheet === "order" ? S.order : S.item)) [].forEach.call($("sheet-body").querySelectorAll("input:not([type=checkbox]), select, textarea"), function (i) { if (i.id && (i.id === fid || /^(sup|ro|add)-/.test(i.id)) && i.id !== "ro-at") kept[i.id] = i.value; });
    paintSheet.of = S.sheet + "|" + (S.sheet === "order" ? S.order : S.item);
    $("sheet-title").textContent = nm(d[0]); $("sheet-sub").textContent = nm(d[1]); $("sheet-sub").hidden = !d[1]; $("sheet-body").innerHTML = undemo(d[2]); $("sheet-nav").innerHTML = S.sheet === "order" ? orderNav() : S.sheetBack ? '<button type="button" class="lnk" data-act="sheet-back">' + icon("i-prev") + "Back</button>" : "";
    Object.keys(kept).forEach(function (k) { if ($(k)) $(k).value = kept[k]; });
    var back = fid ? $(fid) : act ? box.querySelector('[data-act="' + act + '"]' + (aid ? '[data-id="' + cssq(aid) + '"]' : "")) : null;
    if (back && !back.disabled) back.focus({ preventScroll: true }); else if (act || fid) box.querySelector(".panel").focus();
  }
  function openSheet(mode, o) {
    o = o || {};
    if (!S.sheet) { sheetFrom = document.activeElement; var a = sheetFrom && sheetFrom.getAttribute && sheetFrom.getAttribute("data-act"), i = a && sheetFrom.getAttribute("data-id"); sheetKey = a ? '[data-act="' + a + '"]' + (i ? '[data-id="' + cssq(i) + '"]' : "") : null; S.sheetBack = null; }
    else if (mode !== S.sheet) S.sheetBack = o.back ? { sheet: S.sheet, item: S.item, order: S.order } : null;
    S.retFrom = o.email || null; S.retOrder = o.returnOrder || null; S.trk = null; S.sure = null;
    if (o.order) S.order = o.order; if (o.item) S.item = o.item;
    S.sheet = mode; $("sheet").hidden = false; document.documentElement.setAttribute("data-sheet", mode); $("page").inert = true; paintSheet(); $("sheet").querySelector(".panel").scrollTop = 0; $("sheet").querySelector(".panel").focus();
  }
  function closeSheet() { if (!S.sheet) return; S.sheet = S.sheetBack = null; S.sure = null; S.retFrom = null; S.trk = null; $("sheet").hidden = true; $("page").inert = false; var back = sheetFrom && document.contains(sheetFrom) ? sheetFrom : sheetKey && $("view").querySelector(sheetKey); if (back) back.focus({ preventScroll: true }); }
  function openOrder(id, focus) { if (!orderOf(id)) return; openSheet("order", { order: id }); if (focus && $("trk-in")) $("trk-in").focus(); }

  var tellTimer, undoes = null;
  // One with Undo, or that says something went wrong, stays until it is closed or the next one comes.
  function tell(text, undo, stay) {
    undoes = undo || null; var el = $("say"); el.innerHTML = "<span>" + esc(nm(text)) + "</span>" + (undo ? '<button type="button" data-act="undo">' + icon("i-undo") + "Undo</button>" : "") + (undo || stay ? '<button type="button" data-act="hush" aria-label="Close this message">' + icon("i-x") + "</button>" : "");
    el.classList.add("show"); clearTimeout(tellTimer); if (!undo && !stay) tellTimer = setTimeout(hush, 6000);
  }
  function hush() {
    var el = $("say"), had = el.contains(document.activeElement); clearTimeout(tellTimer); el.classList.remove("show");
    tellTimer = setTimeout(function () { el.innerHTML = ""; }, 200); if (had) (S.sheet ? $("sheet").querySelector(".panel") : $("view")).focus({ preventScroll: true });
  }
  function say(text) { tell(text, null, true); }
  // A field with something wrong in it: marked, in focus, and the message says what to change.
  function wrong(id, text) { var f = $(id); if (f) { f.setAttribute("aria-invalid", "true"); f.setAttribute("aria-describedby", "say"); f.focus(); } tell(text, null, true); }

  /* ── Search: an order, a customer email or an item, by any word in it ── */
  function paintSugg() {
    var plainly = function (x) { return String(x).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); }, q = plainly($("q").value.trim()), list = $("sugg");
    if (!q) { S.hits = []; list.hidden = true; $("q").setAttribute("aria-expanded", "false"); return; }
    var words = q.split(/\s+/), has = function (parts) { var hay = plainly(parts.map(nm).join(" ")); return words.every(function (w) { return hay.indexOf(w) >= 0; }); }, hits = [];
    orders().forEach(function (o) { if (has([o.id, o.customer, o.email, o.city, o.channel, o.tracking].concat(o.items.map(function (i) { return i.name + " " + (i.sku || "") + " " + (i.say || ""); })))) hits.push({ r: o.state === "to-ship" ? 0 : 3, act: "order", id: o.id, b: o.id + " " + iso(nm(o.customer)), s: o.items.map(qtyName).join(" + "), t: o.state === "to-ship" ? orderTag(o) : tag(o.state === "shipped" ? "Shipped" : o.back ? "Refunded" : "Cancelled", o.state === "shipped" ? "good" : ""), on: o.on }); });
    openEmails().forEach(function (e) { if (has([e.name, e.from, e.subject, e.quote, e.order])) hits.push({ r: 1, act: "email", id: e.id, b: nm(e.name), s: e.quote, t: tag("Email"), on: e.on }); });
    stock().forEach(function (s) { if (has([s.name, s.sku])) hits.push({ r: 2, act: "item", id: s.key, b: s.name, s: s.onHand + " on the shelf", t: stockTag(s), on: "" }); });
    hits.sort(function (a, b) { return a.r - b.r || (a.r ? b.on.localeCompare(a.on) : a.on.localeCompare(b.on)); });
    S.hits = hits.slice(0, 8); S.hit = Math.min(S.hit, Math.max(0, S.hits.length - 1));
    list.innerHTML = S.hits.length ? undemo(S.hits.map(function (h, i) { return '<li role="option" id="hit-' + i + '" data-hit="' + i + '" aria-selected="' + (i === S.hit) + '"><span class="tx"><b>' + esc(h.b) + "</b><small>" + esc(h.s) + "</small></span>" + h.t + "</li>"; }).join("")) : '<li class="none" role="option" aria-disabled="true">Nothing matches \u201c' + esc($("q").value.trim()) + "\u201d.</li>";
    list.hidden = false; $("q").setAttribute("aria-expanded", "true");
    if (S.hits.length) $("q").setAttribute("aria-activedescendant", "hit-" + S.hit); else $("q").removeAttribute("aria-activedescendant");
  }
  function closeSugg() { $("q").value = ""; S.hit = 0; paintSugg(); }
  function openHit(h) {
    closeSugg(); if (!h) return;
    // The folded search closes as it opens a result; the form keeps the place for whoever uses the keyboard.
    if (/find-round/.test($("pages").parentNode.className)) $("findform").focus();
    if (h.act === "order") openOrder(h.id); else if (h.act === "item") openSheet("item", { item: h.id }); else toEmail(h.id);
  }
  function toEmail(id) { closeSheet(); show("customers"); var c = document.querySelector('[data-email="' + cssq(id) + '"]'); if (c) { c.scrollIntoView({ block: "center" }); var t = c.querySelector("textarea"); if (t) t.focus({ preventScroll: true }); } }

  /* ── Presses ──────────────────────────────────────────────────────────── */
  $("q").addEventListener("input", function () { S.hit = 0; paintSugg(); });
  $("q").addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { if (!S.hits.length) return; e.preventDefault(); S.hit = (S.hit + (e.key === "ArrowDown" ? 1 : S.hits.length - 1)) % S.hits.length; paintSugg(); }
    else if (e.key === "Escape") closeSugg();
  });
  $("findform").addEventListener("submit", function (e) { e.preventDefault(); if (S.hits[S.hit]) openHit(S.hits[S.hit]); });
  $("sugg").addEventListener("mousedown", function (e) { e.preventDefault(); });
  $("sugg").addEventListener("click", function (e) { var li = e.target.closest("li[data-hit]"); if (li) openHit(S.hits[+li.getAttribute("data-hit")]); });
  document.addEventListener("focusout", function (e) { var on = e.target.classList && e.target.classList.contains("plot") && e.target.querySelector(".on"); if (on) on.classList.remove("on"); });
  $("q").addEventListener("blur", function () { $("sugg").hidden = true; $("q").setAttribute("aria-expanded", "false"); });
  $("q").addEventListener("focus", function () { if ($("q").value) paintSugg(); });
  document.addEventListener("keydown", function (e) {
    // The panel keeps Tab inside it and closes on Escape; Enter in the tracking box does what the button under it does.
    var plot = e.target.classList && e.target.classList.contains("plot") && e.target;
    if (plot && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { var on = plot.querySelector(".on"), to = on ? on[e.key === "ArrowLeft" ? "previousElementSibling" : "nextElementSibling"] : plot.lastElementChild; if (to) { if (on) on.classList.remove("on"); to.classList.add("on"); } return e.preventDefault(); }
    if (!S.sheet) return;
    if (e.key === "Escape") return closeSheet();
    if (e.key === "Enter" && e.target.id === "trk-in") { var b = $("sheet-body").querySelector('[data-act="ship"], [data-act="save-tracking"]'); if (b) b.click(); return; }
    if (e.key === "Tab") trapTab(e, $("sheet"), [].slice.call($("sheet").querySelectorAll("button:not([disabled]), a[href], input, select, textarea")).filter(function (x) { return x.offsetParent; }));
  });
  document.addEventListener("input", function (e) { if (e.target.getAttribute("aria-invalid")) { e.target.removeAttribute("aria-invalid"); e.target.removeAttribute("aria-describedby"); hush(); } if (e.target.id === "trk-in") S.trk = e.target.value; if (e.target.id === "off") S.off = e.target.value; });
  document.addEventListener("change", function (e) {
    var t = e.target;
    if (t.matches("[data-at]")) {
      if (!canEdit()) { render(); return whyNot(); }
      var ik = t.getAttribute("data-at"); post("reorder-at", { item: ik, at: t.value.trim() }).then(function (ok) { if (ok) tell(itemOf(ik).name + " counts as low at " + itemOf(ik).reorderAt + "."); else paintSheet(); });
      return;
    }
    if (t.matches("[data-lead]")) {
      if (!canEdit()) { render(); return whyNot(); }
      var lk = t.getAttribute("data-lead"); post("lead", { item: lk, days: t.value.trim() }).then(function (ok) { if (ok) tell(t.value.trim() ? "Orders with this item get " + plural(+t.value, "day", "days") + "." : "This item leaves in the shop\u2019s usual days."); else paintSheet(); });
      return;
    }
    if (t.matches("[data-post]")) {
      if (!canEdit()) return whyNot();
      var ps = t.getAttribute("data-post"); post("postage", { shop: ps, cost: t.value.trim() }).then(function (ok) { if (ok) tell(ps + " postage saved."); else paintSheet(); });
      return;
    }
    if (t.id === "weekends") {
      if (!canEdit()) { t.checked = weekends(); return whyNot(); }
      post("ship-days", { weekends: t.checked }).then(function (ok) { if (ok) tell(t.checked ? "Weekends count now." : "Weekends are left out now."); else t.checked = weekends(); });
      return;
    }
    if (t.matches("[data-days]")) {
      var dc = t.getAttribute("data-days"); if (!canEdit()) { t.value = shipDays(dc); return whyNot(); }
      post("ship-days", { shop: dc, days: t.value.trim() }).then(function (ok) { if (ok) tell(dc + " orders now have " + daysWords(dc) + " to leave."); else t.value = shipDays(dc); });
      return;
    }
    if (t.matches("[data-why]")) {
      var rid = t.getAttribute("data-why"); if (!canEdit()) { t.value = returnOf(rid).why || ""; return whyNot(); }
      post("return-why", { "return": rid, why: t.value }).then(function (ok) { if (ok) tell("Reason saved."); render(true); });
      return;
    }
    if (t.matches("[data-cost]")) {
      var ck = t.getAttribute("data-cost"), was = ((hand().cost || {})[ck] || {}).cost;
      if (!canEdit()) { t.value = was == null ? "" : was; return whyNot(); }
      var cn = (costItems().filter(function (x) { return x.key === ck; })[0] || {}).name || ck;
      post("cost", { item: ck, cost: t.value.trim() }).then(function (ok) { if (ok) tell(t.value.trim() === "" ? "Cost of " + cn + " removed." : "Cost of " + cn + " saved."); else t.value = was == null ? "" : was; });
      return;
    }
    if (t.matches("[data-fee]")) {
      if (!canEdit()) return whyNot();
      var sh = t.getAttribute("data-fee");
      post("fees", { shop: sh, pct: $("fee-pct-" + sh).value, fixed: $("fee-fixed-" + sh).value }).then(function (ok) { if (ok) tell(sh + " fees saved."); else paintSheet(); });
      return;
    }
    if (t.id === "ret-order") $("ret-item").innerHTML = undemo(itemOptions(orderOf(t.value)));
  });
  // An edited reply is saved when you leave the box, once, and only when it changed.
  document.addEventListener("focusout", function (e) {
    var t = e.target; if (!t.matches || !t.matches("[data-draft]")) return;
    // Pressing Send saves the words itself.
    var to = e.relatedTarget; if (to && to.getAttribute && to.getAttribute("data-act") === "reply" && to.getAttribute("data-id") === t.getAttribute("data-draft")) return;
    var id = t.getAttribute("data-draft"), em = emailOf(id), was = nm((em && em.draft) || "").trim(), now_ = t.value.trim();
    if (!em || now_ === was) return;
    if (!canEdit()) { t.value = was; return whyNot(); }
    if (!now_) { t.value = was; return tell("A reply cannot be empty. The draft is back."); }
    saveDraft(id, now_);
  });
  function saveDraft(id, text) { return post("draft", { email: id, text: text }).then(function (ok) { if (ok) tell("Your reply is saved."); return ok; }); }
  function chatLine() { return "Shop Assistant is drafting in the chat. Nothing is sent until you approve it."; }

  function copyText(text, words) { (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { tell(words); }, function () { say("Copying is not allowed here. Select the text and copy it."); }); }
  /** Shop Assistant leaves [a gap] for what only the owner knows. It must not reach the customer. True when there is one. */
  function gapIn(text, box) {
    var g = text.match(/\[[^\]\n]{3,}\]/); if (!g) return false;
    tell("Fill in " + g[0] + " first."); if (box) { box.focus(); box.setSelectionRange(box.value.indexOf(g[0]), box.value.indexOf(g[0]) + g[0].length); }
    return true;
  }
  /** A step that is hard to take back asks once more, on the same button. */
  function sure(act, id) { var k = act + "|" + id; if (S.sure === k) { S.sure = null; return true; } S.sure = k; paintSheet(); return false; }
  var ACTS = {
    skip: function (id, t, e) { e.preventDefault(); $("view").focus(); }, hush: hush,
    "retry-read": function () { load(); },
    go: function (id, t) { closeSheet(); show(t.getAttribute("data-page")); },
    "sheet-close": function (id, t, e) { if (e.target === t || t.tagName === "BUTTON") closeSheet(); },
    "sheet-back": function () { var b = S.sheetBack; S.sheetBack = null; S.item = b.item; S.order = b.order; S.sheet = b.sheet; paintSheet(); $("sheet").querySelector(".panel").focus(); },
    ideas: function () { openSheet("ideas"); }, costs: function () { openSheet("costs"); }, suppliers: function () { openSheet("suppliers", { back: S.sheet === "item" }); }, pick: function () { openSheet("pick"); },
    "return-add": function () { openSheet("return"); }, "return-order": function (id) { openSheet("return", { returnOrder: id, back: true }); },
    undo: function () { var f = undoes; hush(); if (f) f(); },
    // An app inside Cabinet cannot open the print window, so Cabinet makes a PDF of the list. Either way the panel is laid out as paper.
    print: function () {
      var d = document.documentElement, p = $("sheet").querySelector(".panel"), done = function () { d.removeAttribute("data-paper"); p.style.zoom = ""; $("sheet").setAttribute("data-cabinet-pdf", "skip"); };
      if (d.hasAttribute("data-paper")) return;
      d.setAttribute("data-paper", "");
      if (!canPdf()) { window.print(); return done(); }
      p.style.zoom = (innerWidth / 820).toFixed(2); $("sheet").removeAttribute("data-cabinet-pdf"); tell("Making the PDF.");
      cab.page.pdf({ name: "Pick list " + todayStr() }).then(function () { done(); tell("The pick list is saved as a PDF."); }, function (e) { done(); tell((e && e.message) || "The PDF could not be made. Try again in a moment.", null, true); });
    },
    "copy-address": function (id) { copyText(nm(orderOf(id).to), "Address copied."); },
    "copy-reply": function (id) { var box = document.querySelector('[data-draft="' + cssq(id) + '"]'), text = box ? box.value.trim() : ""; if (!text) return tell("Write the reply first."); var g = gapIn(text, box); if (!g) copyText(text, "Reply copied. Paste it in your Etsy messages, then press Mark answered."); },
    "order-add": function () { if (!canEdit()) return whyNot(); openSheet("order-add"); },
    order: function (id) { openOrder(id); }, item: function (id) { openSheet("item", { item: id, back: S.sheet === "order" }); },
    step: function (id) { var q = toShip(), to = q[q.indexOf(orderOf(S.order)) + Number(id)]; if (to) { S.trk = null; S.sure = null; S.order = to.id; paintSheet(); $("sheet").querySelector(".panel").scrollTop = 0; } },
    tick: function (id, t) { S.tick[id] = !S.tick[id]; saveTicks(); t.setAttribute("aria-pressed", String(!!S.tick[id])); },
    view: function (id) { S.view = id; S.shown = 20; render(true); }, "sent-view": function (id) { S.sentView = id; S.shown = 20; render(true); var b = $("view").querySelector('.fl [aria-pressed="true"]'); if (b) b.focus({ preventScroll: true }); },
    "stock-view": function (id) { S.stockView = id; S.shown = 20; render(true); var b = $("view").querySelector('.fl [aria-pressed="true"]'); if (b) b.focus({ preventScroll: true }); }, "ship-days": function () { openSheet("days", { back: true }); },
    more: function () { S.shown += 20; render(true); },
    "add-tracking": function (id) { openOrder(id, true); }, "order-email": toEmail,
    copy: function (id) { (navigator.clipboard ? navigator.clipboard.writeText(id) : Promise.reject()).then(function () { tell("Tracking number copied."); }, function () { tell("Copying is not allowed here. The number is " + id + "."); }); },
    idea: function (id) { var x = IDEAS[+id]; if (x && ask(x[1] || ASKS.suppliers, "Shop Assistant is answering in the chat.")) closeSheet(); },
    "delay-note": function () { ask(ASKS.delay, chatLine()); }, "thank-repeat": function () { ask(ASKS.repeat, chatLine()); },
    "delay-one": function (id) { var o = orderOf(id), l = lack(o); ask("Draft a short, kind note to " + nm(o.customer) + (o.email ? " <" + o.email + ">" : "") + " about " + orderName(o) + ": thank them, say " + (l ? Object.keys(l).map(function (k) { var s = itemOf(k); return s ? s.name : k; }).join(" and ") + " is out of stock for now" : "their order has not shipped yet") + ", and offer to wait, swap the item or cancel it, as they prefer. Promise no date. Show me the draft for approval. Send nothing.", chatLine()); },
    "ask-late": function (id) { var s = itemOf(id), r = s.reorder; ask("Draft a polite note to " + (nm(r.supplierName) || "my supplier") + " asking when the " + r.qty + " " + s.name + (s.sku ? " (SKU " + s.sku + ")" : "") + " will ship. They were due " + r.arrives + ". Show me the draft for approval. Send nothing.", chatLine()); },
    "check-mail": function () { ask("Check for new customer emails now: read my customer mail as your persona describes, save it with node shop/shop.mjs read, and tell me in one sentence what is new.", "Shop Assistant is reading your mail in the chat. New emails show up here."); },
    find: function () { ask("Set up Online Store with my own shop. Look in my Drive and my mail for my latest Shopify orders export, Etsy order items export and stock export (CSV files). Copy each into exports/ with its own name and run node shop/shop.mjs sync. Tell me which you found. If none, tell me in one sentence how to download them.", "Shop Assistant is looking in the chat. Your orders show up here when an export is in."); },
    own: function () {
      if (!cab) return tell("Open this in Cabinet to use your own shop.");
      previewingSample = false; wantOwn = true; B.goOwn(); try { localStorage.setItem(OWN, "1"); } catch (er) { }
      if (location.hash === "#sample") history.replaceState(null, "", location.pathname + location.search);
      return load().then(function () { if ($("read-problem").hidden && ROLE !== "viewer") post("sync", {}, true); });
    },
    // Asked for again, the example plays from its start.
    sample: function () { previewingSample = true; S.d = SAMPLE; S.sample = true; show("today"); if (filming()) cab.film.replay(); }
  };
  // These write, so only the owner and editors reach them.
  var WRITES = {
    ship: function (id, t) {
      var one = orderOf(id); if ((one.unpaid || one.hold || (lack(one) && !one.packed)) && !sure("ship", id)) return;
      var q = toShip(), at = q.indexOf(orderOf(id)), next = q[at + 1] || q[at - 1], o = orderOf(id), words = (nm(o.customer) || id) + " is marked shipped."; t.disabled = true;
      post("shipped", { order: id, shipped: true, tracking: $("trk-in") ? $("trk-in").value : "" }).then(function (ok) {
        if (!ok) { if (document.contains(t)) t.disabled = false; return; }
        // On to the next parcel, or done.
        S.trk = null; S.order = next && next.id; if (next) { paintSheet(); $("sheet").querySelector(".panel").scrollTop = 0; } else closeSheet();
        tell(words, function () { WRITES.unship(id); });
      });
    },
    packed: function (id, t) {
      var q = toPack(), at = q.indexOf(orderOf(id)), next = q[at + 1] || q[at - 1], o = orderOf(id); t.disabled = true;
      post("packed", { order: id, packed: true }).then(function (ok) { if (!ok) { if (document.contains(t)) t.disabled = false; return; } S.trk = null; if (next) { S.order = next.id; paintSheet(); $("sheet").querySelector(".panel").scrollTop = 0; } else closeSheet(); tell((nm(o.customer) || id) + " is packed. Mark it shipped when it leaves."); });
    },
    unpack: function (id) { post("packed", { order: id, packed: false }).then(function (ok) { if (ok) tell(id + " is back to be packed."); }); },
    "fill-reply": function (id) { var e = emailOf(id), box = document.querySelector('[data-draft="' + cssq(id) + '"]'), text = filledReply(e, orderOf(e.order), box ? box.value : nm(e.draft || "")); saveDraft(id, text).then(function (ok) { if (ok) { render(true); tell("The shipment is in your reply. Read it before you send it."); } }); },
    unship: function (id) { post("shipped", { order: id, shipped: false }).then(function (ok) { if (ok) tell(id + " is back on the list to pack."); }); },
    "save-tracking": function (id) { var v = $("trk-in").value; post("tracking", { order: id, tracking: v }).then(function (ok) { if (ok) { S.trk = null; closeSheet(); tell(v.trim() ? "Tracking number saved." : "Tracking number removed."); } }); },
    sync: function () { post("sync", {}).then(function (ok) { if (ok) { var n = (S.d.files || []).length; tell(n ? "Read " + plural(n, "export", "exports") + ". " + plural(toShip().length, "order", "orders") + " to pack." : "No exports found. Drop a CSV file in the exports folder."); } }); },
    reorder: function (id) {
      var s = itemOf(id), n = Number($("ro-qty").value), when = $("ro-day").value, sp = supplierOf($("ro-sup").value);
      if (!(n >= 1 && n === Math.floor(n))) return wrong("ro-qty", "Say how many to reorder, a whole number like 12.");
      if (!when || when < todayStr()) return wrong("ro-day", "Pick a day from today on.");
      if (ask("Draft a short email to " + nm(sp.name) + (sp.email ? " <" + sp.email + ">" : "") + " to reorder " + n + " " + s.name + (s.sku ? " (SKU " + s.sku + ")" : "") + ", needed by " + when + ". Show me the draft for approval. Send nothing.", "Shop Assistant is drafting in the chat. Press I sent it here once it has gone.")) post("reorder", { item: id, qty: n, supplier: sp.id, arrives: when }, true);
    },
    "ro-sent": function (id) { post("reorder-sent", { item: id }).then(function (ok) { if (ok) tell("Marked sent."); }); },
    "ro-got": function (id) { var n = $("ro-got").value; post("received", { item: id, qty: n }).then(function (ok) { if (ok) tell(n + " " + itemOf(id).name + " added to the shelf."); }); },
    "ro-clear": function (id) { if (sure("ro-clear", id)) post("reorder-clear", { item: id }).then(function (ok) { if (ok) tell("Reorder removed."); }); },
    "fee-reset": function (id) { post("fees", { shop: id, pct: "", fixed: "" }).then(function (ok) { if (ok) tell(id + " is back on the estimate."); }); },
    "supplier-add": function () {
      var sn = $("sup-name").value.trim(), se = $("sup-email").value.trim(); if (!sn) return wrong("sup-name", "Give the supplier's name.");
      post("supplier", { name: sn, email: se }).then(function (ok) { if (ok) { tell(sn + " is on your list."); if ($("sup-name")) { $("sup-name").value = ""; $("sup-email").value = ""; $("sup-name").focus(); } } });
    },
    "supplier-remove": function (id) { var sp = supplierOf(id); post("supplier-remove", { supplier: id }).then(function (ok) { if (ok) tell(nm(sp.name) + " is off your list.", function () { post("supplier", { name: sp.name, email: sp.email || "" }); }); }); },
    outcome: function (id, t) { var oc = t.getAttribute("data-outcome"); post("return-outcome", { "return": id, outcome: oc }).then(function (ok) { if (ok) tell(oc ? "Outcome saved: " + OUTCOME[oc] + "." : "It waits for your decision again."); }); },
    "return-remove": function (id) { var x = returnOf(id); post("return-remove", { "return": id }).then(function (ok) { if (ok) tell("Return removed.", function () { post("return", { order: x.order, item: x.item, qty: x.qty, email: x.email || undefined, reason: x.reason, why: x.why, outcome: x.outcome, on: x.on }); }); }); },
    "order-save": function () {
      if (!$("add-id").value.trim()) return wrong("add-id", "Give the order number, as the shop shows it.");
      if (!$("add-items").value.trim()) return wrong("add-items", "Say what was ordered, one item on each line.");
      var v = { channel: $("add-shop").value, id: $("add-id").value, on: $("add-on").value, customer: $("add-name").value, items: $("add-items").value, note: $("add-note").value };
      post("order-add", v).then(function (ok) { if (ok) { closeSheet(); var id = v.id.replace(/\s/g, ""), o = orderOf(id) || orderOf("#" + id) || orderOf(id.replace(/^#/, "")), odd = o ? o.items.filter(function (i) { return !itemOf(keyOf(i)); }) : []; tell("Order " + v.id.trim() + " is on the list to pack." + (odd.length ? " Not in your stock file: " + odd.map(function (i) { return i.name; }).join(", ") + "." : ""), null, !!odd.length); } });
    },
    "order-remove": function (id) { if (sure("order-remove", id)) post("order-remove", { order: id }).then(function (ok) { if (ok) tell("Order " + id + " removed."); }); },
    "return-from-email": function (id) { openSheet("return", { email: id }); },
    "return-save": function () {
      var e = S.retFrom ? emailOf(S.retFrom) : null, why = $("ret-why").value.trim();
      if (!e && !why) return wrong("ret-why", "Say why it came back, in a few words.");
      var r = { order: $("ret-order").value, item: $("ret-item").value, qty: Number($("ret-qty").value), outcome: $("ret-out").value, why: $("ret-kind").value, on: $("ret-on").value }; if (e) r.email = e.id; else r.reason = why;
      post("return", r).then(function (ok) { if (ok) { closeSheet(); show("customers"); tell("Return saved."); } });
    },
    "promo-pick": function (id) { S.promo[id] = !S.promo[id]; render(true); },
    promo: function () {
      var keys = stock().filter(function (x) { return x.slow && S.promo[x.key]; }).map(function (x) { return x.key; }), off = S.off === "" || S.off == null ? null : Number(S.off);
      if (!keys.length) return tell("Pick at least one item below first.");
      if (off != null && !(off >= 5 && off <= 70 && off === Math.floor(off))) return wrong("off", "The discount is a whole percent from 5 to 70, or leave it empty for none.");
      if (ask("Draft a promotion for " + keys.map(function (k) { return itemOf(k).name; }).join(", ") + (off ? ", at " + off + "% off" : ", with no discount") + ": a short social post and a short email to past customers. These items have stock and have not sold in 4 weeks. Show me both drafts for approval. Publish and send nothing.", chatLine()))
        post("promo", { items: keys, off: off == null ? "" : off }, true).then(function (ok) { if (ok) { S.promo = {}; S.off = ""; render(true); } });
    },
    reply: function (id) {
      var em = emailOf(id), box = document.querySelector('[data-draft="' + cssq(id) + '"]'), text = box ? box.value.trim() : nm(em.draft || "");
      if (gapIn(text, box)) return;
      var send_ = function () {
        var o = em.order ? orderOf(em.order) : null;
        if (ask(text ? "Make this reply to " + nm(em.name) + " <" + em.from + "> a Gmail draft, answering their email \"" + nm(em.subject) + "\" from " + em.on + ", and show it to me for approval. Use my words exactly:\n\n" + text + "\n\nDo not send it."
          : "Draft a reply to " + nm(em.name) + " <" + em.from + "> about their email \"" + nm(em.subject) + "\" from " + em.on + ": \"" + em.quote + "\"." + (o ? " Check the order first with node shop/shop.mjs order " + o.id + "." : "") + " Show me the draft for approval. Do not send it.",
          "Sent to Shop Assistant. Confirm the draft in the chat before it goes.")) post("asked", { email: id }, true);
      };
      // Changed words are saved first, so the newest ones go.
      if (text && text !== nm(em.draft || "").trim()) saveDraft(id, text).then(function (ok) { if (ok) send_(); }); else send_();
    },
    unask: function (id) { post("unasked", { email: id }); },
    answered: function (id) { post("done", { email: id, done: true }).then(function (ok) { if (ok) tell("Marked answered."); }); }
  };
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-act]"); if (!t) return;
    var act = t.getAttribute("data-act"), id = t.getAttribute("data-id");
    if (ACTS[act]) return ACTS[act](id, t, e);
    if (WRITES[act]) return canEdit() ? WRITES[act](id, t) : whyNot();
  });
  window.addEventListener("hashchange", function () { var p = location.hash.slice(1); if (VIEWS[p]) show(p); });

  /* ── Start ────────────────────────────────────────────────────────────── */
  // In Cabinet the page waits for the person's own data, so the example never flashes first; without an answer it shows.
  S.d = SAMPLE; if (VIEWS[location.hash.slice(1)]) S.page = location.hash.slice(1);
  if (!cab && location.protocol !== "file:") loadShopLinks();
  var late = cab ? setTimeout(function () { if (!HERE) render(); }, window.parent === window ? 1000 : 10000) : render();
  if (cab) (cab.ready || Promise.resolve()).then(function () { return cab.here(); }).then(function (h) {
    clearTimeout(late); HERE = h || {}; ROLE = HERE.role || "owner"; if (HERE.appPath) APP = HERE.appPath;
    return Promise.all([load(), loadShopLinks()]);
  }).then(function () {
    B.observe(cab);
    // New exports dropped in the folder are read when the page opens. Quiet when the server is not allowed yet.
    if ($("read-problem").hidden && ROLE !== "viewer" && location.hash !== "#sample") post("sync", {}, true);
    if (cab.files && cab.files.onChange) { cab.files.onChange("", loadShopLinks); cab.files.onChange(APP + "/data", function () { if (!S.busy) load(); }); }
  }).catch(function () { });
  else if (location.protocol !== "file:" && location.hash !== "#sample") fetch("data/latest.json").then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { if (d && d.orders && d.orders.length) { S.d = d; S.sample = false; render(); } }, function () { });
})();
