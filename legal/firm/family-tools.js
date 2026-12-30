/* Copied from .github/family. Edit there, then run node .github/scripts/sync-family.mjs. */
// family-tools v2 (2026-12-27): "Add a tool". The person describes a page they want, the template's agent builds it as
// one file in <app folder>/tools/<id>.html, and it shows here beside the template's own sections.
// The files are the truth: a tool the agent was asked for in the chat shows too. How a tool is written is in
// tools/README.md (family-tools.md), which the agent reads first.
// A tool runs sealed: a frame with no origin and no network, so it cannot reach Cabinet, a connected service or the
// internet. It can read the page's data and keep its own entries, through the few calls in SHIM below.
//   const TOOLS = FamilyTools({ cab, role, app: () => APP, agent: "slug", who: "Head of Marketing", ideas: [..3],
//     dataFile, exampleFile, data: () => ({ example, data }), accent: ["--hd", "--bg"], leave: () => {}, render,
//     page: { main, hide, box, btn, nav, head: (name, buttons) => html, at: () => "what is open" } });
//   An open tool takes the place of a section's content: same menu, same page title, same cards, tables and buttons
//   (page, and the --tl-... values each template sets in its extra.css). TOOLS.sync() goes first in the page's render.
//   css (optional) is a little more of the template's own style for a tool, for what the --tl-... values do not cover.
//   TOOLS.on() is the open tool or null, so the menu marks no section while one is open.
//   TOOLS.tabs("nv-b") is a button for each tool and then "Add a tool", in the template's own class.
//   TOOLS.add("cchip") is the one button alone: "Add a tool", or "Tools" once there are some. Both are "" when unavailable.
// Kept in the page's shared data: "toolAsks" (what was asked for and is not built yet), "toolsHidden" (taken off the
// page; the file stays) and "toolData:<id>" (what people entered in a tool).
(function () {
  "use strict";
  var LATE = 45 * 60000, MAX = 24;
  var P = { plus: '<path d="M12 5v14M5 12h14"/>', grid: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM16.500 13.500v6M13.500 16.500h6"/>' };
  function ic(n) { return '<svg class="cft-ic" viewBox="0 0 24 24" aria-hidden="true">' + P[n] + "</svg>"; }
  var CSS = ".cft-ic{width:15px;height:15px;flex:none;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}" +
    ".cft-n{display:inline-block;max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:1.4}[data-cft].cft-tab{justify-content:flex-start;gap:6px}" +
    ".cft{margin:auto;padding:0;border:0;border-radius:16px;width:min(520px,calc(100vw - 32px));max-height:min(720px,calc(100dvh - 48px));background:var(--cxn-bg);color:var(--cxn-tx);font:400 14px/1.45 var(--cxn-font,inherit);box-shadow:0 24px 64px -16px rgba(15,18,30,.45);overflow:auto;overscroll-behavior:contain}" +
    ".cft::backdrop{background:rgba(15,18,30,.38)}.cft *,.cftv *{box-sizing:border-box}" +
    ".cft-h{display:flex;align-items:flex-start;gap:12px;padding:20px 20px 0 24px}.cft h2{flex:1;margin:0;font-size:20px;line-height:1.3;color:var(--cxn-tx)}" +
    ".cft-x{display:grid;place-items:center;width:32px;height:32px;margin:-3px 0 0;padding:0;border:0;border-radius:50%;background:none;color:var(--cxn-mut);cursor:pointer}.cft-x:hover{background:var(--cxn-soft);color:var(--cxn-tx)}.cft-x svg{transform:rotate(45deg)}" +
    ".cft-f{margin:0;padding:4px 24px 20px}.cft-f>p{margin:0 0 14px;color:var(--cxn-mut);text-wrap:pretty}" +
    ".cft-w{display:block;width:100%;min-height:96px;margin:0;padding:10px 12px;border:1px solid var(--cxn-line);border-radius:10px;background:var(--cxn-bg);color:var(--cxn-tx);font:400 16px/1.45 var(--cxn-font,inherit);resize:vertical}.cft-w::placeholder{color:var(--cxn-mut);opacity:1}" +
    ".cft-i{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 16px}" +
    ".cft-b{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:34px;padding:6px 14px;border:0;border-radius:17px;background:var(--cxn-soft);color:var(--cxn-tx);font:500 13px/1.3 var(--cxn-font,inherit);text-align:left;cursor:pointer}.cft-b:hover{background:var(--cxn-line)}.cft-b.go{background:var(--cft-a);color:var(--cft-o);min-height:38px;padding:6px 18px;border-radius:19px}.cft-b.go:hover{opacity:.9}.cft-b.quiet{background:none;color:var(--cxn-mut)}.cft-b.quiet:hover{background:var(--cxn-soft);color:var(--cxn-tx)}.cft-b[hidden],.cft-f[hidden]{display:none}.cft-b[disabled]{opacity:.55;cursor:default}" +
    ".cft-s{margin:12px 0 0!important;font-size:13px}.cft-s:empty{display:none}" +
    ".cft-l{border-top:1px solid var(--cxn-line);padding:8px 12px 14px}.cft-l:empty{display:none}.cft-r{display:flex;align-items:center;gap:8px;min-height:48px;padding:6px 8px 6px 12px}.cft-r>span{flex:1;min-width:0;overflow-wrap:anywhere}.cft-r small{display:block;color:var(--cxn-mut);font-size:13px}" +
    ".cftv{position:absolute;z-index:1;outline:0;font:400 14px/1.45 var(--cxn-font,inherit)}.cftv[hidden]{display:none}.cftv *{box-sizing:border-box}.cftv button{white-space:nowrap}" +
    ".cftv-c{display:flex;align-items:flex-end;gap:8px;margin:0 0 14px}.cftv-c[hidden],.cftv-s:empty{display:none}.cftv-c .cft-w{min-height:44px;flex:1}.cftv-s{margin:0 0 14px;color:var(--cxn-mut);font-size:13px}" +
    // wider than its column by what the tool's page keeps free, so the shadow of a card is not cut off
    ".cftv iframe{display:block;width:calc(100% + 32px);height:240px;margin:-4px -16px 0;border:0;background:none}" +
    ".cft-t{position:fixed;z-index:90;left:50%;bottom:calc(24px + env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;align-items:center;gap:10px;max-width:calc(100vw - 32px);padding:8px 8px 8px 18px;border-radius:24px;background:var(--cxn-bg);color:var(--cxn-tx);font:500 14px/1.4 var(--cxn-font,inherit);box-shadow:0 0 0 1px var(--cxn-line),0 16px 40px -12px rgba(15,18,30,.45)}.cft-t[hidden]{display:none}" +
    ".cft button:focus-visible,.cft-w:focus-visible,.cftv button:focus-visible,.cft-t button:focus-visible{outline:2px solid var(--cxn-tx);outline-offset:1px}" +
    "@media (max-width:760px){.cft-t{bottom:calc(76px + env(safe-area-inset-bottom));width:max-content}}" +
    "@media (pointer:coarse){.cft-b{min-height:44px;border-radius:22px}.cft-x{width:44px;height:44px;margin:-9px -8px 0 0}}@media print{.cft-t{display:none}}";

  // What a tool gets: the page's look, its data, and a place to keep entries. The look is the template's own: extra.css of
  // each template sets these on the page as --tl-..., and a tool reads them from there, in light and in dark.
  var KIT = "card card-sh card-r card-p tb-sh tb-r tb-p tb th th-w cell rule btn btn-tx btn-sh btn-r btn-h btn-p btn-w go go-tx go-sh go-w in in-sh in-r in-h h2 size good good-bg warn warn-bg bad bad-bg tag-r".split(" ");
  var POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com data:; img-src data: blob:; media-src data: blob:; form-action 'none'; base-uri 'none'";
  var LOOK = "*{box-sizing:border-box}html{color-scheme:light;overflow-y:hidden}html[data-dark]{color-scheme:dark}html[data-long]{overflow-y:auto}body{margin:0;padding:4px 16px 40px;color:var(--text);font:400 var(--size)/1.5 var(--font);-webkit-font-smoothing:antialiased}[hidden]{display:none!important}" +
    "h2,h3{margin:24px 0 10px;color:var(--head);font:500 var(--h2)/1.3 Lora,Georgia,serif;letter-spacing:-.015em;text-wrap:balance}h3{font-size:var(--size)}.card>h2:first-child,.card>h3:first-child,body>h2:first-child,h1[hidden]+h2{margin-top:0}p{margin:0 0 14px;text-wrap:pretty}small,.muted{color:var(--muted);font-size:13px}b,strong{font-weight:600}a{color:var(--accent)}" +
    "label{display:block;margin:0 0 12px;font-weight:500}input,select,textarea{display:block;width:100%;height:var(--in-h);margin-top:4px;padding:0 10px;border:0;border-radius:var(--in-r);background:var(--in);box-shadow:var(--in-sh);color:var(--text);font:400 var(--size)/1.4 var(--font)}::placeholder{color:var(--muted);opacity:1}textarea{height:auto;min-height:96px;padding:9px 10px;resize:vertical}input[type=checkbox],input[type=radio]{display:inline-block;width:17px;height:17px;margin:0 8px 0 0;box-shadow:none;vertical-align:-3px;accent-color:var(--accent)}input[type=range]{padding:0;background:none;box-shadow:none;accent-color:var(--accent)}input[type=file]{height:auto;padding:8px 10px}" +
    "select{appearance:none;padding-right:30px;background-image:linear-gradient(45deg,transparent 50%,var(--muted) 50%),linear-gradient(-45deg,transparent 50%,var(--muted) 50%);background-size:5px 5px;background-position:calc(100% - 17px) 50%,calc(100% - 12px) 50%;background-repeat:no-repeat;background-color:var(--in)}" +
    "button{display:inline-flex;align-items:center;justify-content:center;gap:7px;height:var(--btn-h);padding:0 var(--btn-p);border:0;border-radius:var(--btn-r);background:var(--btn);box-shadow:var(--btn-sh);color:var(--btn-tx);font:var(--btn-w) var(--size)/1.3 var(--font);white-space:nowrap;cursor:pointer;transition:transform .14s cubic-bezier(.23,1,.32,1),filter .14s ease}button:hover{filter:brightness(.97)}html[data-dark] button:hover{filter:brightness(1.12)}button:active{transform:scale(.97)}button.primary{background:var(--go);box-shadow:var(--go-sh);color:var(--go-tx);font-weight:var(--go-w)}button[disabled],input[disabled],select[disabled],textarea[disabled]{opacity:.55;cursor:default}:focus-visible{outline:2px solid var(--accent);outline-offset:1px}" +
    // the parts a tool is built from
    ".row{display:flex;flex-wrap:wrap;align-items:flex-end;gap:10px 12px;margin:0 0 16px}.row>*{margin:0}.row>label{flex:0 1 220px;min-width:0}.row>button{height:var(--in-h)}.row .end{margin-left:auto}" +
    ".card,.stat{padding:var(--card-p);border-radius:var(--card-r);background:var(--card);box-shadow:var(--card-sh)}.card{margin:0 0 16px}.card>:last-child{margin-bottom:0}.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;margin:0 0 16px}.stat small{display:block}.stat b{display:block;font-size:24px;line-height:1.25;letter-spacing:-.02em;font-variant-numeric:tabular-nums;color:var(--head);overflow-wrap:anywhere}" +
    ".scroll,table{margin:0 0 16px;border-radius:var(--tb-r);background:var(--tb);box-shadow:var(--tb-sh)}.scroll{overflow-x:auto;padding:var(--tb-p)}table{width:100%;border-spacing:0;font-variant-numeric:tabular-nums}.scroll table,.card table{margin:0;border-radius:0;background:none;box-shadow:none}.card .scroll{margin:0 -8px;padding:0;border-radius:0;background:none;box-shadow:none}" +
    "th,td{padding:var(--cell);border-bottom:1px solid var(--rule);text-align:left;vertical-align:middle}tbody:last-child tr:last-child>*,tfoot tr:last-child>*{border-bottom:0}th{background:var(--th);color:var(--muted);font-weight:var(--th-w);font-size:13px}thead tr:first-child th:first-child{border-top-left-radius:var(--tb-r)}thead tr:first-child th:last-child{border-top-right-radius:var(--tb-r)}tbody th{background:none;color:inherit;font-size:inherit}tfoot td{font-weight:600}td small{display:block}td label{margin:0}td input,td select{margin:0}.num{text-align:right}td input.num,.num input{text-align:right}" +
    ".tag{display:inline-block;padding:1px 8px;border-radius:var(--tag-r);background:var(--soft);font-size:13px;font-weight:500;white-space:nowrap}.good{color:var(--good)}.warn{color:var(--warn)}.bad{color:var(--bad)}.tag.good{background:var(--good-bg)}.tag.warn{background:var(--warn-bg)}.tag.bad{background:var(--bad-bg)}" +
    "@media (max-width:600px){.row>label{flex:1 1 100%}.stats{grid-template-columns:repeat(2,minmax(0,1fr))}}@media (pointer:coarse){button{min-height:44px}input,select,textarea{min-height:44px;font-size:16px}input[type=checkbox],input[type=radio]{min-height:0}}";
  var SHIM = "(function(){var n=0,w={},s=__START__;function look(l){for(var k in l.v)document.documentElement.style.setProperty(k,l.v[k]);document.documentElement.toggleAttribute('data-dark',!!l.dark)}look(s.look);" +
    "function call(op,a){return new Promise(function(y,x){var i=++n;w[i]=[y,x];parent.postMessage({cft:'req',id:i,op:op,args:a},'*')})}" +
    "addEventListener('message',function(e){if(e.source!==parent||!e.data)return;var m=e.data;if(m.cft==='look')look(m.look);if(m.cft==='long')document.documentElement.setAttribute('data-long','');if(m.cft==='res'&&w[m.id]){var p=w[m.id];delete w[m.id];m.ok?p[0](m.value):p[1](new Error(m.error))}});" +
    "function size(){parent.postMessage({cft:'size',h:Math.ceil(document.body.getBoundingClientRect().height)},'*')}addEventListener('DOMContentLoaded',function(){new ResizeObserver(size).observe(document.body)});" +
    "window.tool={get:function(k){return Object.prototype.hasOwnProperty.call(s.saved,k)?s.saved[k]:undefined},set:function(k,v){return call('set',{key:String(k),value:v===undefined?null:v}).then(function(){s.saved[k]=v})},canSave:s.canSave,data:function(){return call('data')}}})();";

  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function obj(v) { return v && typeof v === "object" && !Array.isArray(v) ? v : {}; }

  function FamilyTools(t) {
    var tools = [], seen = {}, started = false, reading = false, again = false, first = true, changing = {};
    var box = null, view = null, cur = null, note = null, busy = false, lastAsk = 0;
    var st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    function cab() { return t.cab(); }
    function dir() { return t.app() + "/tools"; }
    function kept(k) { var c = cab(), v; try { v = c && c.store ? c.store.get(k) : null; } catch (e) { v = null; } return v; }
    function asks() { return obj(kept("toolAsks")); }
    function hidden() { var v = kept("toolsHidden"); return Array.isArray(v) ? v : []; }
    function put(k, v) { return Promise.resolve().then(function () { return cab().store.set(k, v); }); }
    function canSave() { var c = cab(); return !!(c && c.store && typeof c.store.set === "function") && !(typeof c.canWrite === "function" && !c.canWrite()); }
    function can() { var c = cab(); return !!(c && typeof c.ask === "function" && c.files && typeof c.files.list === "function") && t.role() !== "viewer" && canSave(); }
    function shown() { var h = hidden(); return tools.filter(function (x) { return h.indexOf(x.id) < 0; }); }
    function byId(id) { return tools.filter(function (x) { return x.id === id; })[0] || null; }
    function waiting() { var a = asks(); return Object.keys(a).filter(function (id) { return !byId(id); }).map(function (id) { var r = obj(a[id]); return { id: id, ask: String(r.ask || ""), sent: r.sent !== false, late: Date.now() - Date.parse(r.at) > LATE }; }); }
    function redraw() { t.render(); paint(); }

    /* ── The tools on disk ── */
    function start() {
      var c = cab(); if (started || !c || !c.files || typeof c.files.list !== "function") return;
      started = true; load();
      try { c.files.onChange(dir(), load); } catch (e) { /* they show at the next visit */ }
      try { c.store.onChange(function () { redraw(); }); } catch (e) { }
    }
    var unseen = 0;
    function load() {
      if (reading) { again = true; return; }
      reading = true;
      cab().files.list(dir()).then(function (l) {
        l = (l || []).filter(function (f) { return !f.isDir && /^[\w-]+\.html$/i.test(f.name); }); unseen = Math.max(0, l.length - MAX);
        return Promise.all(l.slice(0, MAX).map(function (f) {
          var id = f.name.replace(/\.html$/i, ""), old = seen[id];
          if (old && old.modified === f.modified) return old;
          return cab().files.read(dir() + "/" + f.name).then(function (text) {
            // Half written: it is read again when the file changes.
            if (!/<\/html>\s*(?:<!--[\s\S]*?-->\s*)*$/i.test(text)) return old || null;
            var d = new DOMParser().parseFromString(text, "text/html");
            return { id: id, modified: f.modified, text: text, name: (d.title || "").trim().replace(/^([\s\S]{58})[\s\S]{3,}$/, "$1\u2026") || id.replace(/-/g, " ") };
          }, function () { return old || null; });
        }));
      }, function (e) { if (e && e.code === "not-found") return []; throw e; }).then(function (l) {
        var a = asks(), done = [], news = null;
        tools = l.filter(Boolean).sort(function (x, y) { return x.name.localeCompare(y.name); });
        var had = seen; seen = {};
        tools.forEach(function (x) {
          seen[x.id] = x;
          if (a[x.id]) { done.push(x.id); news = [x, "is ready"]; }
          else if (!first && !had[x.id]) news = [x, "is ready"];
          else if (had[x.id] && had[x.id].text !== x.text) { if (changing[x.id]) { delete changing[x.id]; news = [x, "is updated"]; } if (cur === x.id) show(x.id); }
        });
        first = false;
        if (done.length && canSave()) { var left = {}; Object.keys(a).forEach(function (id) { if (done.indexOf(id) < 0) left[id] = a[id]; }); put("toolAsks", left).catch(function () { }); }
        if (cur && !byId(cur)) shut();
        // With the list open the message would sit behind it, so the list says it; its row has the Open button.
        if (news && cur !== news[0].id && hidden().indexOf(news[0].id) < 0) { if (box && box.open) status(news[0].name + " " + news[1] + "."); else say(news[0].name + " " + news[1], "show", news[0].id, "Open"); }
        redraw();
      }).catch(function () { /* the last list stays */ }).then(function () { reading = false; if (again) { again = false; load(); } });
    }

    /* ── The buttons ── */
    function tabs(cls) {
      start();
      return shown().map(function (x) { return '<button type="button" class="' + cls + ' cft-tab' + (cur === x.id ? ' on" aria-current="page' : "") + '" data-k="tool:' + esc(x.id) + '" data-cft="show" data-id="' + esc(x.id) + '" title="' + esc(x.name) + '"><span class="cft-n">' + esc(x.name) + "</span></button>"; }).join("") +
        (can() ? '<button type="button" class="' + cls + ' cft-tab" data-k="tools" data-cft="open" aria-haspopup="dialog">' + ic("plus") + "Add a tool</button>" : "");
    }
    function add(cls) {
      start();
      var some = shown().length > 0;
      if (!can() && !some) return "";
      return '<button type="button" class="' + cls + '" data-cft="open" aria-haspopup="dialog">' + ic(some ? "grid" : "plus") + "<span>" + (some ? "Tools" : "Add a tool") + "</span></button>";
    }

    /* ── Add a tool ── */
    // An accent is one of the page's CSS variables ("--k") or a plain colour ("#fff").
    function dress(el) { [["--cft-a", 0], ["--cft-o", 1]].forEach(function (p) { var c = t.accent[p[1]]; el.style.setProperty(p[0], /^--/.test(c) ? "var(" + c + ")" : c); }); }
    function open() {
      if (!box) {
        box = document.createElement("dialog"); box.className = "cft"; box.setAttribute("aria-labelledby", "cft-title"); dress(box);
        box.innerHTML = '<div class="cft-h"><h2 id="cft-title"></h2><button type="button" class="cft-x" data-cft="close" aria-label="Close">' + ic("plus") + "</button></div>" +
          '<div class="cft-f"><p>Describe what you need. Your ' + esc(t.who) + ' builds it in a few minutes, and it stays here as its own page.</p>' +
          '<textarea class="cft-w" maxlength="1500" aria-label="What should the tool do?" placeholder="What should it do?"></textarea>' +
          '<div class="cft-i">' + t.ideas.map(function (x, i) { return '<button type="button" class="cft-b" data-cft="idea" data-id="' + i + '">' + esc(x[0]) + "</button>"; }).join("") + "</div>" +
          '<button type="button" class="cft-b go" data-cft="build">Build it</button><p class="cft-s" role="status"></p></div><div class="cft-l"></div>';
        document.body.appendChild(box);
        box.addEventListener("click", function (e) { if (e.target === box) box.close(); });
        box.addEventListener("input", function (e) { e.stopPropagation(); status(""); draft(e.target.value); });
        box.querySelector(".cft-w").value = draft();
        // The page's own shortcuts stay quiet while the box is open.
        box.addEventListener("keydown", function (e) { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); box.close(); } });
      }
      status(""); if (!box.open) box.showModal();
      paint(); box.scrollTop = 0;
      if (can() && !window.matchMedia("(pointer: coarse)").matches) box.querySelector(".cft-w").focus();
    }
    /** What is being typed is kept for this tab, so a reload does not lose it. */
    function draft(v) { var k = "cft." + dir(); try { if (v == null) return sessionStorage.getItem(k) || ""; if (v) sessionStorage.setItem(k, v); else sessionStorage.removeItem(k); } catch (e) { } return ""; }
    function status(s) { box.querySelector(".cft-s").textContent = s; }
    function paint() {
      if (!box || !box.open) return;
      var ok = can(), l = shown();
      box.querySelector("h2").textContent = ok ? "Add a tool" : "Tools"; box.querySelector(".cft-f").hidden = !ok;
      box.querySelector(".cft-l").innerHTML = waiting().map(function (x) {
        return '<div class="cft-r"><span>' + esc(x.ask.length > 70 ? x.ask.slice(0, 68).trim() + "\u2026" : x.ask) + "<small>" + (x.late ? "Not finished. The chat says why." : x.sent ? "Being built. You can close this." : "Not started. Press Send in the chat first.") + "</small></span>" +
          (ok ? (x.late ? '<button type="button" class="cft-b" data-cft="retry" data-id="' + esc(x.id) + '">Try again</button>' : "") + '<button type="button" class="cft-b quiet" data-cft="forget" data-id="' + esc(x.id) + '" aria-label="Take this request off the list">Remove</button>' : "") + "</div>";
      }).join("") + l.map(function (x) { return '<div class="cft-r"><span>' + esc(x.name) + (changing[x.id] ? "<small>Being changed</small>" : "") + '</span><button type="button" class="cft-b" data-cft="show" data-id="' + esc(x.id) + '" aria-label="Open ' + esc(x.name) + '">Open</button></div>'; }).join("") +
        (ok ? tools.filter(function (x) { return l.indexOf(x) < 0; }).map(function (x) { return '<div class="cft-r"><span>' + esc(x.name) + '<small>Removed from this page</small></span><button type="button" class="cft-b quiet" data-cft="back" data-id="' + esc(x.id) + '" aria-label="Put back ' + esc(x.name) + '">Put back</button></div>'; }).join("") : "") + (unseen ? '<div class="cft-r"><span><small>' + unseen + " more in " + esc(dir()) + " not shown. This page holds " + MAX + ".</small></span></div>" : "");
    }
    /** The request goes to the agent in the chat, as the person's own message. */
    function ask(text) {
      if (Date.now() - lastAsk < 2100) return Promise.reject(new Error("One moment, then press again."));
      lastAsk = Date.now();
      return cab().ask(text, { agent: t.agent });
    }
    function build(words, id) {
      if (busy) return; busy = true;
      if (!id) id = (words.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(function (w) { return !/^(a|an|the|to|for|of|and|that|which|with|my|our|me|i|it|make|build)$/.test(w); }).slice(0, 4).join("-").slice(0, 36) || "tool") + "-" + Math.random().toString(36).slice(2, 6);
      ask("Build a new tool for the " + t.name + " page. What it should do:\n\n" + words + "\n\nSave it as " + dir() + "/" + id + ".html. First read " + dir() + "/README.md and follow it: it says what a tool can do and how it is written. The page's data is " + t.dataFile + "; while that file does not exist, the example in " + t.exampleFile + " has the same shape. Change no other file. When it is saved, tell me in one or two plain sentences what it does.").then(function (r) {
        var a = Object.assign({}, asks()); a[id] = { ask: words, at: new Date().toISOString(), sent: !!(r && r.conversationId) };
        return put("toolAsks", a).then(function () {
          box.querySelector(".cft-w").value = ""; draft("");
          status(r && r.conversationId ? "Your " + t.who + " is building it. You can follow along in the chat." : "It is in the chat box. Press Send there to start.");
        });
      }).catch(function (e) { status((e && e.message) || "The chat did not open. Try again."); }).then(function () { busy = false; redraw(); });
    }

    /* ── A tool, open: it takes the place of the section's content, under the same menu ── */
    // t.page: main (the element that holds a section), hide (what steps aside), box (the classes of the elements the
    // template puts round a section, from outside in) and head (the template's own page title, with buttons at its end).
    var from = "", grown = 0, grownAt = 0;
    var hides = document.createElement("style"); document.head.appendChild(hides);
    hides.textContent = "html[data-tool] :is(" + t.page.hide + "){display:none!important}html[data-tool] " + t.page.main + "{min-height:var(--cft-h)!important}@media print{.cftv .cft-b,.cftv-c{display:none!important}}";
    function look() {
      var s = getComputedStyle(document.documentElement), g = function (k) { return /^--/.test(k) ? s.getPropertyValue(k).trim() : k; };
      var v = { "--bg": g("--cxn-bg"), "--text": g("--cxn-tx"), "--head": g("--hd") || g("--cxn-tx"), "--muted": g("--cxn-mut"), "--line": g("--cxn-line"), "--soft": g("--cxn-soft"), "--font": "Inter," + (g("--cxn-font") || "system-ui, sans-serif"), "--accent": g(t.accent[0]), "--on-accent": g(t.accent[1]) };
      KIT.forEach(function (k) { v["--" + k] = g("--tl-" + k); });
      return { dark: document.documentElement.classList.contains("dark"), v: v };
    }
    function page(x) {
      var d = new DOMParser().parseFromString(x.text, "text/html"), h = d.head, h1 = d.querySelector("h1");
      // The page draws the title, in its own style.
      if (h1) h1.hidden = true;
      var start = JSON.stringify({ saved: obj(kept("toolData:" + x.id)), look: look(), canSave: canSave() && t.role() !== "viewer" }).replace(/</g, "\\u003c");
      var top = '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + esc(POLICY) + '"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Lora:wght@400..700&display=swap"><style>' + LOOK + (t.css || "") + "</style><script>" + SHIM.replace("__START__", function () { return start; }) + "<\/script>";
      h.insertAdjacentHTML("afterbegin", top);
      return "<!doctype html>" + d.documentElement.outerHTML;
    }
    /** Where the section's content would be. The section grows with the tool, so the page scrolls as it always does. */
    function place() {
      if (!cur) return;
      var m = document.querySelector(t.page.main); if (!m) return;
      var r = m.getBoundingClientRect(), s = view.style;
      s.left = r.left + scrollX + "px"; s.top = r.top + scrollY + "px"; s.width = r.width + "px";
      document.documentElement.style.setProperty("--cft-h", view.offsetHeight + "px");
    }
    function shut() {
      if (!cur) return;
      cur = null; view.hidden = true; var f = view.querySelector("iframe"); if (f) f.remove();
      document.documentElement.removeAttribute("data-tool"); document.documentElement.style.removeProperty("--cft-h");
    }
    /** The template calls this at the start of each redraw: a section or a record that opens takes the tool's place. */
    function sync() { if (!cur) return; if (t.page.at() !== from) shut(); else Promise.resolve().then(place); }
    function show(id) {
      var x = byId(id); if (!x) return;
      if (!view) {
        view = document.createElement("section"); view.className = "cftv"; view.tabIndex = -1; dress(view);
        view.innerHTML = t.page.box.reduceRight(function (inner, c) { return '<div class="' + c + '">' + inner + "</div>"; }, '<div class="cftv-t"></div><div class="cftv-c" hidden><textarea class="cft-w" rows="1" maxlength="1500" aria-label="What should change?" placeholder="What should change?"></textarea><button type="button" class="cft-b go" data-cft="send">Send</button></div><p class="cftv-s" role="status"></p>');
        document.body.appendChild(view);
        view.addEventListener("input", function (e) { e.stopPropagation(); });
        view.addEventListener("keydown", function (e) { e.stopPropagation(); });
        var ro = new ResizeObserver(place); ro.observe(view); ro.observe(document.body); addEventListener("resize", place);
      }
      if (box && box.open) box.close();
      if (note) note.hidden = true;
      var fresh = cur !== id;
      if (fresh) { view.querySelector(".cftv-c").hidden = true; view.querySelector(".cft-w").value = ""; }
      cur = id; from = t.page.at(); grown = 0; view.hidden = false; view.setAttribute("aria-label", x.name); document.documentElement.setAttribute("data-tool", id);
      view.querySelector(".cftv-t").innerHTML = t.page.head(esc(x.name), can() ? '<button type="button" class="' + t.page.btn + '" data-cft="change" aria-expanded="' + !view.querySelector(".cftv-c").hidden + '">Change</button><button type="button" class="' + t.page.btn + '" data-cft="remove">Remove</button>' : "");
      view.querySelector(".cftv-s").textContent = changing[id] ? "Being changed. This page refreshes when it is done." : "";
      // A new frame each time: an old one keeps the last tool's page and history.
      var old = view.querySelector("iframe"), f = document.createElement("iframe");
      f.setAttribute("sandbox", "allow-scripts allow-forms allow-downloads"); f.setAttribute("allow", "clipboard-write"); f.title = x.name;
      f.style.colorScheme = look().dark ? "dark" : "light"; if (old && !fresh) f.style.height = old.style.height; f.srcdoc = page(x);
      if (old) old.remove(); view.querySelector(".cftv-s").after(f);
      t.render(); place();
      if (fresh) {
        scrollTo(0, 0); view.focus({ preventScroll: true });
        // On a phone the menu can be a row that scrolls: the tool's button comes into view.
        var on = document.querySelector(".cft-tab.on"); if (on && on.offsetParent) on.scrollIntoView({ block: "nearest", inline: "center" });
      }
    }
    /** As tall as its content. A page that grows with its own frame would never stop, so it gets its own scroll bar. */
    function tall(f, h) {
      if (f.dataset.long || !(h > 0)) return;
      var now = Date.now(), was = parseFloat(f.style.height) || 0; if (now - grownAt > 1000) grown = 0; grownAt = now; if (h > was) grown++;
      if (grown > 30 || h > 20000) { f.dataset.long = "1"; h = Math.min(h, Math.max(480, innerHeight - 160)); f.contentWindow.postMessage({ cft: "long" }, "*"); }
      f.style.height = h + "px";
    }
    var saving = Promise.resolve(), sized = 0;
    addEventListener("message", function (e) {
      var f = view && view.querySelector("iframe"), m = e.data;
      if (!f || !cur || e.source !== f.contentWindow || !m) return;
      if (m.cft === "size") { if (!sized) requestAnimationFrame(function () { var h = sized; sized = 0; if (f.isConnected) tall(f, h); }); sized = Number(m.h) || 1; return; }
      if (m.cft !== "req") return;
      var id = cur, win = f.contentWindow, a = obj(m.args);
      // One at a time: three saves in a row all land, none over another.
      saving = saving.then(function () {
        if (m.op === "data") return JSON.parse(JSON.stringify(t.data()));
        if (m.op !== "set") throw new Error("A tool cannot do that.");
        if (!canSave() || t.role() === "viewer") throw new Error("Only the owner and editors can save here.");
        var v = Object.assign({}, obj(kept("toolData:" + id))); v[String(a.key).slice(0, 120)] = a.value;
        return put("toolData:" + id, v);
      }).then(function (v) { win.postMessage({ cft: "res", id: m.id, ok: true, value: v }, "*"); }, function (x) { win.postMessage({ cft: "res", id: m.id, ok: false, error: (x && x.message) || "That was not saved." }, "*"); });
    });
    new MutationObserver(function () { var f = view && view.querySelector("iframe"); if (!f || !cur) return; var l = look(); f.style.colorScheme = l.dark ? "dark" : "light"; f.contentWindow.postMessage({ cft: "look", look: l }, "*"); }).observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
    function change() {
      var w = view.querySelector(".cft-w"), words = w.value.trim(), x = byId(cur), s = view.querySelector(".cftv-s"); if (!words) { w.focus(); return; }
      ask("Change the tool " + x.name + " (" + dir() + "/" + x.id + ".html) on the " + t.name + " page:\n\n" + words + "\n\nFollow " + dir() + "/README.md. Keep the file's name and the keys it saves under, so nothing people entered is lost. Change no other file.").then(function (r) {
        changing[x.id] = true; if (cur !== x.id) return; if (w.value.trim() === words) w.value = ""; view.querySelector(".cftv-c").hidden = true; view.querySelector('[data-cft="change"]').setAttribute("aria-expanded", "false");
        s.textContent = r && r.conversationId ? "Being changed. This page refreshes when it is done." : "It is in the chat box. Press Send there to start.";
      }, function (e) { if (cur === x.id) s.textContent = (e && e.message) || "The chat did not open. Try again."; });
    }

    /* ── One line at the foot of the page, with a button ── */
    function say(words, act, id, label) {
      if (!note) { note = document.createElement("div"); note.className = "cft-t"; note.setAttribute("role", "status"); document.body.appendChild(note); }
      note.innerHTML = "<span>" + esc(words) + "</span>" + (act ? '<button type="button" class="cft-b" data-cft="' + act + '" data-id="' + esc(id) + '">' + label + "</button>" : "");
      note.hidden = false; clearTimeout(say.t); say.t = setTimeout(function () { note.hidden = true; }, 12000);
    }
    function hide(id, off) { return put("toolsHidden", hidden().filter(function (x) { return x !== id; }).concat(off ? id : [])); }

    // Capture, so the page's own click handling never sees these buttons.
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-cft]");
      if (!b) { if (cur && e.target.closest && e.target.closest(t.page.nav)) shut(); return; }
      e.preventDefault(); e.stopImmediatePropagation();
      var act = b.getAttribute("data-cft"), id = b.getAttribute("data-id"), w;
      if ((act === "open" || act === "show") && t.leave) t.leave();
      if (act === "open") open();
      else if (act === "close") box.close();
      else if (act === "idea") { w = box.querySelector(".cft-w"); w.value = t.ideas[id][1]; status(""); w.focus(); }
      else if (act === "build") { w = box.querySelector(".cft-w"); if (w.value.trim()) build(w.value.trim()); else { status("Say what it should do first."); w.focus(); } }
      else if (act === "retry") build(String(obj(asks()[id]).ask || ""), id);
      else if (act === "forget") { w = Object.assign({}, asks()); delete w[id]; put("toolAsks", w).then(redraw, function () { status("That was not saved. Try again."); }); }
      else if (act === "show") show(id);
            else if (act === "change") { w = view.querySelector(".cftv-c"); w.hidden = !w.hidden; b.setAttribute("aria-expanded", String(!w.hidden)); if (!w.hidden) w.querySelector("textarea").focus(); }
      else if (act === "send") change();
      else if (act === "remove") { var x = byId(cur); hide(x.id, true).then(function () { shut(); say(x.name + " is removed", "back", x.id, "Put back"); redraw(); }, function () { view.querySelector(".cftv-s").textContent = "That was not saved. Try again."; }); }
      else if (act === "back") hide(id, false).then(function () { if (note) note.hidden = true; redraw(); }, function () { say("That was not saved. Try again."); });
    }, true);
    return { tabs: tabs, add: add, open: open, show: show, load: load, list: shown, sync: sync, on: function () { return cur ? byId(cur) : null; } };
  }
  window.FamilyTools = FamilyTools;
})();
