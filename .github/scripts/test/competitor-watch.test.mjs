// The Competitor Watch template's helper (competitor-watch/watch/watch.mjs) and page server, each run the way Cabinet runs them, on a copy.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fork, spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../competitor-watch/watch");
const dirs = [], servers = [];
after(() => { servers.forEach((s) => s.close()); dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })); });

// The helper reads public addresses only, so in these tests http://p<port>.site.test stands for a server on this computer.
const NET = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "watch-net-")), "net.mjs"); dirs.push(path.dirname(NET));
fs.writeFileSync(NET, `import dns from "node:dns/promises";
const real = globalThis.fetch, look = dns.lookup;
dns.lookup = async (h, o) => /\\.site\\.test$/.test(h) ? [{ address: h.startsWith("inside.") ? "192.168.1.1" : "93.184.215.14", family: 4 }] : look(h, o);
globalThis.fetch = (u, o) => real(String(u).replace(/^http:\\/\\/p(\\d+)\\.site\\.test/, "http://127.0.0.1:$1"), o);`);
const open = (s) => `http://p${s.address().port}.site.test`;

const page = (t) => `<html><body>${t.split("\n").map((l) => `<p>${l}</p>`).join("")}</body></html>`;
async function site(pages) { // a competitor's website that the test can change
  const s = http.createServer((q, r) => { const p = pages[q.url], t = typeof p === "function" ? p() : p; r.writeHead(t ? 200 : 404, { "content-type": "text/html" }); r.end(t ? page(t) : ""); });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok)); servers.push(s); return open(s);
}
async function desk() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "watch-")), dir = path.join(root, "watch"); dirs.push(root); fs.cpSync(SRC, dir, { recursive: true });
  const env = { ...process.env, CABINET_APP_DIR: dir, CABINET_WORKSPACE_DIR: root, NODE_OPTIONS: `--import ${pathToFileURL(NET)}`, CABINET_CHROME_PATH: "none" };
  const run = (...args) => new Promise((done) => { const k = spawn(process.execPath, [path.join(dir, "watch.mjs"), ...args], { env, cwd: root }); let text = ""; k.stdout.on("data", (b) => text += b); k.stderr.on("data", (b) => text += b); k.on("close", (c) => done({ ok: c === 0, text })); });
  const read = (json, cmd = "read") => { fs.writeFileSync(path.join(root, "in.json"), JSON.stringify(json)); return run(cmd, "@in.json"); };
  return { root, dir, env, run, read, now: () => JSON.parse(fs.readFileSync(path.join(dir, "data/latest.json"), "utf8")) };
}
const saved = (r) => { assert.ok(r.ok, r.text); return r; };
async function watching() {
  const pages = { "/": "Northfield\nTrusted by 12,000 companies around the world", "/pricing": "Plans for every team\nTeam $45\nBusiness $85\nEvery plan includes chat" }, url = await site(pages), d = await desk();
  saved(await d.run("own", "Harbor Desk")); saved(await d.run("track", "Northfield", url, "--prices", url + "/pricing")); saved(await d.run("check"));
  const copy = (k) => { const day = d.now().checks.at(-1).day; return `captures/northfield/${day}-${k}.md`; };
  const yesterday = () => { // one day is one reading, so a change needs a copy from the day before
    const day = d.now().checks.at(-1).day, was = new Date(Date.parse(day + "T12:00:00Z") - 864e5).toISOString().slice(0, 10), dir = path.join(d.root, "captures/northfield"), f = path.join(d.dir, "data/latest.json");
    for (const n of fs.readdirSync(dir)) fs.renameSync(path.join(dir, n), path.join(dir, n.replace(day, was))); fs.writeFileSync(f, fs.readFileSync(f, "utf8").replaceAll(day, was));
  };
  return { ...d, pages, url, copy, yesterday };
}
async function server(d) {
  const kid = fork(path.join(d.dir, "server/main.mjs"), { env: { ...d.env, CABINET_APP_TOKEN: "t", CABINET_APP_PATH: "watch" } }), port = await new Promise((ready) => kid.on("message", (m) => m.type === "ready" && ready(m.port)));
  const go = async (route, body, role = "owner") => { const r = await fetch(`http://127.0.0.1:${port}/${route}`, { method: "POST", headers: { "x-cabinet-app-token": "t", "x-cabinet-user": encodeURIComponent(JSON.stringify({ name: "Dana", role })) }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  return { go, close: () => kid.kill() };
}

test("the first real run drops every example item", async () => {
  const d = await desk(); saved(await d.run("own", "Harbor Desk")); assert.equal(/DEMO/.test(JSON.stringify(d.now())), false);
});

test("a price or a number whose quote is not in the copy is refused", async () => {
  const d = await watching(), price = { competitor: "Northfield", item: "Business plan", price: "$85", per: "a seat each month", path: d.copy("prices"), quote: "Business $85" }, num = { competitor: "Northfield", number: "customers", value: 12000, path: d.copy("home"), quote: "Trusted by 12,000 companies" };
  saved(await d.read({ prices: [price], numbers: [num] })); assert.equal(d.now().numbers.customers.theirs.northfield.value, 12000);
  assert.equal((await d.read({ prices: [{ ...price, price: "$75", quote: "Business $75" }] })).ok, false); assert.equal((await d.read({ numbers: [{ ...num, value: 13000 }] })).ok, false);
});

test("a changed page becomes a change, and saying you will match it never changes your own price", async () => {
  const d = await watching(); saved(await d.read({ prices: [{ competitor: "Northfield", item: "Business plan", price: "$85", path: d.copy("prices"), quote: "Business $85" }] }));
  d.yesterday(); d.pages["/pricing"] = d.pages["/pricing"].replace("$85", "$69"); saved(await d.run("check"));
  const x = d.now().changes[0]; assert.ok(x.removed.includes("Business $85") && x.added.includes("Business $69"));
  saved(await d.read({ changes: [{ id: x.id, title: "Business plan is down to $69", kind: "price", weight: "major", mark: "act", to: "$69", item: "Business plan", quote: "Business $69", sowhat: `${"Their plan is now under yours. ".repeat(8)}This one runs past the end of the room there is.`, draft: { post: "Our Business plan includes phone support." } }] }));
  assert.match(d.now().changes[0].sowhat, /under yours\.$/); // a long text ends at a whole sentence
  const s = await server(d);
  try {
    assert.equal((await s.go("mine", { item: "Business plan", price: "$79" })).status, 200);
    const mine = (r) => r.body.latest.prices[0].mine.price;
    assert.equal(mine(await s.go("status", { change: x.id, status: "matched" })), "$79"); assert.equal(mine(await s.go("status", { change: x.id, status: "new" })), "$79");
    const r = await s.go("draft", { change: x.id, kind: "post", text: "Our own words." }); assert.equal(r.body.latest.changes[0].mine.post.text, "Our own words."); assert.equal(r.body.latest.changes[0].draft.post, "Our Business plan includes phone support.");
    assert.equal((await s.go("status", { change: x.id, status: "held" }, "viewer")).status, 403);
  } finally { s.close(); }
});

test("what a person set by hand stays when the agent writes", async () => {
  const d = await watching(), s = await server(d);
  try {
    await s.go("item", { item: "Team plan" }); assert.equal((await s.go("heard", { competitor: "northfield", item: "Team plan", value: "$39" })).status, 200); assert.equal((await s.go("threat", { competitor: "northfield", level: "low" })).status, 200);
  } finally { s.close(); }
  saved(await d.read({ prices: [{ competitor: "Northfield", item: "Team plan", price: "$45", path: d.copy("prices"), quote: "Team $45" }], competitors: [{ name: "Northfield", threat: "active", threatWhy: "Cheaper on every plan." }] }));
  assert.equal(d.now().prices[0].theirs.northfield.price, "$39"); assert.equal(d.now().competitors[0].threat.level, "low");
});

test("every quote in the example is in the example's pages", () => {
  const ex = JSON.parse(fs.readFileSync(path.join(SRC, "data/EXAMPLE-latest.json"), "utf8")), copies = JSON.parse(fs.readFileSync(path.join(SRC, "data/EXAMPLE-copies.json"), "utf8")), flat = (s) => String(s).replace(/\s+/g, " ").trim();
  let n = 0; const has = (p, q) => { n++; assert.ok(flat(copies[p] || "").includes(flat(q)), `${p}: ${q}`); };
  for (const r of ex.prices) for (const v of Object.values(r.theirs)) if (v.path) has(v.path, v.quote);
  for (const r of Object.values(ex.numbers)) for (const v of Object.values(r.theirs)) if (v.path) has(v.path, v.quote);
  for (const r of ex.facts) for (const v of [r.mine, ...Object.values(r.theirs)]) has(v.path, v.quote);
  for (const x of ex.changes) assert.ok([x.before, x.after].some((p) => flat(copies[p] || "").includes(flat(x.quote))), x.id);
  assert.ok(n > 20);
});

test("the page is one file, so people who are not the owner can open it on Cabinet Cloud", () => {
  const html = fs.readFileSync(path.join(SRC, "index.html"), "utf8").replace(/(<script[^>]*>)[^]*?<\/script>/g, "$1"); // the markup itself: a built tool's own frame is written by the script
  assert.equal(/<(script|link|img)[^>]+(src|href)="(?!data:)/.test(html), false); assert.equal(/fonts\.googleapis|<link/.test(html), false);
});

test("a page that shows two versions at random is not a change, and a real change on it still is", async () => {
  const d = await watching(), a = d.pages["/pricing"], b = a.replace("Every plan includes chat", "Chat on every plan"); let n = 0;
  d.yesterday(); d.pages["/pricing"] = () => (n++ % 2 ? a : b); saved(await d.run("check"));
  assert.equal(d.now().changes.length, 0); assert.equal(d.now().checks.at(-1).result, "same");
  d.pages["/pricing"] = () => (n++ % 2 ? a : b) + "\nStart free"; saved(await d.run("check")); assert.equal(d.now().changes.length, 0); // a small new line waits a day
  n = 0; d.pages["/pricing"] = () => (n++ % 2 ? a : b).replace("$85", "$69"); saved(await d.run("check"));
  const x = d.now().changes; assert.equal(x.length, 1); assert.deepEqual([x[0].removed, x[0].added], [["Business $85"], ["Business $69"]]);
});

test("a new watch starts with what the company announced lately, from its own feed or its own page", async () => {
  const ago = (n) => new Date(Date.now() - n * 864e5), iso = (d) => d.toISOString().slice(0, 10), words = (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const item = (t, n, u) => `<item><description><![CDATA[<title>not this</title>]]></description><title><![CDATA[${t}]]></title><link>${u}</link><pubDate>${ago(n).toUTCString()}</pubDate></item>`;
  const pages = { "/": 'Northfield <a href="/blog">Blog</a> <a href="/changelog">New</a>', "/blog": "How to answer faster" }, url = await site(pages), d = await desk();
  pages["/changelog"] = `<link rel="alternate" type="application/rss+xml" href="/feed.xml">Changelog`;
  pages["/feed.xml"] = item("v2.1.0: Chat &amp; calls in one place", 3, url + "/chat") + item("Too old to matter", 200, url + "/old") + item("Not out yet", -5, url + "/soon") + item("A bad link", 4, "javascript:alert(1)");
  const plain = { "/": 'Ostermill <a href="/changelog">New</a>', "/changelog": `Changelog\n${words(ago(6))}\nShared inbox for teams\nMore words` }, url2 = await site(plain);
  saved(await d.run("own", "Harbor Desk")); saved(await d.run("track", "Northfield", url, "--offers", url + "/blog")); saved(await d.run("track", "Ostermill", url2, "--offers", url2 + "/changelog")); saved(await d.run("check"));
  assert.deepEqual(d.now().news.map((n) => [n.competitor, n.title, n.url, n.date, n.before]), [["northfield", "Chat & calls in one place", url + "/chat", iso(ago(3)), true], ["ostermill", "Shared inbox for teams", url2 + "/changelog", iso(ago(6)), true]]);
  pages["/feed.xml"] = item("Something newer", 1, url + "/newer") + pages["/feed.xml"]; saved(await d.run("check")); assert.equal(d.now().news.length, 2); // read once: from then on, changes are found by comparing
});

test("a rating typed in stays until it is cleared", async () => {
  const d = await watching(), s = await server(d), add = (competitor, value) => s.go("heard", { competitor, rating: true, value });
  try {
    assert.equal((await add("northfield", "7")).status, 400); assert.equal((await add("you", "4,6")).body.latest.reviews.you.rating, "4.6"); assert.equal((await add("northfield", "4.4")).status, 200);
    d.pages["/"] += "\nRated 4.9 on review sites"; saved(await d.run("copy", "Northfield", d.url)); const f = fs.readdirSync(path.join(d.root, "captures/northfield")).find((x) => x.endsWith("-source.md"));
    const read = { reviews: [{ competitor: "Northfield", path: `captures/northfield/${f}`, rating: "4.9", quote: "Rated 4.9 on review sites" }] };
    saved(await d.read(read)); assert.equal(d.now().reviews.northfield.rating, "4.4");
    await add("northfield", ""); saved(await d.read(read)); assert.equal(d.now().reviews.northfield.rating, "4.9");
  } finally { s.close(); }
});

test("companies just added are read at once, with the owner's own website, and nothing done meanwhile is lost", async () => {
  const d = await desk(), s = await server(d); let during = null;
  const shop = async (home, more = {}) => { // a website with links to its other pages
    const links = '<a href="/about">About</a><a href="/pricing?ref=nav">Pricing</a><a href="/careers/">Jobs</a>';
    const w = http.createServer(async (q, r) => { if (during) { const f = during; during = null; await f(); } const t = q.url === "/" ? links + page(home) : more[q.url]; r.writeHead(t ? 200 : 404); r.end(t || ""); });
    await new Promise((ok) => w.listen(0, "127.0.0.1", ok)); servers.push(w); return open(w);
  };
  try {
    const mine = await shop("Harbor Desk", { "/pricing": page("Basic\n$20") }), north = await shop("Northfield\nTrusted by 12,000 companies", { "/pricing": page("Team\n$45\na seat each month"), "/careers/": page("Open roles") });
    await s.go("own", {}); await s.go("intake", { name: "Harbor Desk", site: mine, sell: "Support software" }); await s.go("track", { name: "Northfield", site: north });
    assert.match((await d.run()).text, /Never read: Northfield/);
    during = () => s.go("track", { name: "Late One", site: north }); // the owner adds one more while the first is read
    const r = saved(await d.run("first")); assert.match(r.text, /\$45/); assert.match(r.text, /12,000 companies/);
    const w = d.now(), day = w.checks[0].day; assert.deepEqual(w.competitors.map((c) => c.id), ["northfield", "late-one"]); assert.ok(w.competitors[0].pages.prices.endsWith("/pricing") && w.competitors[0].pages.careers);
    assert.match((await d.run()).text, /Never read: Late One/);
    const price = (competitor, id, v, quote) => ({ competitor, item: "Starting price", price: v, per: "a seat each month", path: `captures/${id}/${day}-prices.md`, quote });
    saved(await d.read({ prices: [price("you", "you", "$20", "Basic $20"), price("Northfield", "northfield", "$45", "Team $45")] }));
    assert.equal(d.now().prices[0].mine.price, "$20"); assert.equal(d.now().prices[0].theirs.northfield.price, "$45");
    await s.go("mine", { item: "Starting price", price: "$25" }); saved(await d.read({ prices: [price("you", "you", "$20", "Basic $20")] })); assert.equal(d.now().prices[0].mine.price, "$25"); // typed by hand stays
    saved(await d.read({ prices: [{ ...price("Northfield", "northfield", "$45", "Team $45"), item: "Starting price plan" }] })); assert.equal(d.now().prices.length, 1); // one row, whichever way it is written
    assert.deepEqual((await Promise.all([s.go("turn", {}), s.go("turn", {})])).map((r) => r.body.go).sort(), [false, true]); // two open tabs, one reading
  } finally { s.close(); }
});

test("what a buyer gets needs its words on the page, and the owner's own file comes before their website", async () => {
  const d = await watching(), s = await server(d), fact = (over) => ({ facts: [{ competitor: "Northfield", item: "Support", value: "Chat", path: d.copy("prices"), quote: "Every plan includes chat", ...over }] });
  try {
    saved(await d.read(fact())); assert.equal(d.now().facts[0].theirs.northfield.value, "Chat"); assert.match(d.now().facts[0].theirs.northfield.url, /pricing$/);
    for (const over of [{ quote: "Phone support" }, { value: "24/7 chat" }, { value: "Not listed" }, { value: "x".repeat(37) }]) assert.equal((await d.read(fact(over))).ok, false, JSON.stringify(over));
    const send = (name, text) => s.go("file?name=" + encodeURIComponent(name), text);
    assert.equal((await send("photo.heic", "x")).status, 400);
    const f = (await send("../Price list.csv", "Business,$79,phone support")).body.latest.files[0]; assert.equal(f.path, "your-files/Price list.csv"); assert.match((await d.run()).text, /file you have not read: "Price list.csv"/);
    const own = (value, path, quote) => fact({ competitor: "you", value, path, quote });
    saved(await d.read({ ...own("Phone", f.copy, "phone support"), files: ["Price list.csv"] })); assert.ok(d.now().files[0].read);
    saved(await d.run("copy", "you", d.url)); const web = "captures/you/" + fs.readdirSync(path.join(d.root, "captures/you")).find((x) => x.endsWith("-source.md"));
    saved(await d.read(own("Website", web, "Northfield"))); assert.equal(d.now().facts[0].mine.value, "Phone");
    assert.equal((await s.go("filegone", { id: f.id })).body.latest.facts[0].mine, undefined); assert.equal((await s.go("filegone", { id: f.id, back: true })).body.latest.facts[0].mine.value, "Phone");
    await s.go("mine", { fact: "Support", value: "Chat and phone" }); saved(await d.read(own("Phone", f.copy, "phone support"))); assert.equal(d.now().facts[0].mine.value, "Chat and phone"); // typed by hand stays
    await send("scan.pdf", "%PDF-1.4 no words in it"); assert.match((await d.run()).text, /could not read: "scan.pdf"/);
    fs.writeFileSync(path.join(d.root, "w.txt"), "Starter $19"); saved(await d.run("words", "scan.pdf", "@w.txt")); assert.ok(d.now().files[1].copy);
  } finally { s.close(); }
});

test("only apps the owner added are read, nobody is named, and what was hidden stays hidden", async () => {
  const d = await watching(), s = await server(d), day = d.now().checks[0].day;
  const said = (over) => ({ mentions: [{ competitor: "Northfield", app: "slack", quote: "They offered us sixty a seat", day, where: "#sales", ...over }] });
  const add = (...apps) => { fs.mkdirSync(path.join(d.dir, ".data"), { recursive: true }); fs.writeFileSync(path.join(d.dir, ".data/shared.json"), JSON.stringify({ addedApps: apps })); };
  fs.writeFileSync(path.join(d.root, "p.txt"), "Business plan $79 a seat"); const page = () => d.run("app", "notion", "Our prices", "@p.txt");
  try {
    const r = await d.read(said()); assert.equal(r.ok, false); assert.match(r.text, /not an app the owner added/); assert.equal((await page()).ok, false);
    add("slack", "notion"); assert.match((await d.run()).text, /added these apps to read: slack, notion/);
    for (const over of [{ author: "Dana" }, { quote: "Too short" }, { day: "2999-01-01" }, { competitor: "Nobody" }]) assert.equal((await d.read(said(over))).ok, false, JSON.stringify(over));
    saved(await d.read(said())); const m = d.now().mentions[0]; assert.equal(m.where, "#sales");
    assert.ok((await s.go("mention", { id: m.id, hidden: true })).body.latest.mentions[0].hidden);
    saved(await d.read(said())); assert.equal(d.now().mentions.length, 1); assert.ok(d.now().mentions[0].hidden);
    saved(await page()); const f = d.now().files[0]; assert.equal(f.app, "notion"); assert.match((await page()).text, /Nothing new/); assert.equal(d.now().files.length, 1);
    await s.go("filegone", { id: f.id }); assert.match((await page()).text, /took "Our prices" off/);
  } finally { s.close(); }
});

test("nothing is read or written until the owner has started", async () => {
  const d = await desk(), files = () => fs.readdirSync(d.dir, { recursive: true }).sort().join(), before = files();
  for (const cmd of [["check"], ["first"], ["reviews"], ["track", "Northfield", "northfield.com"]]) { const r = await d.run(...cmd); assert.equal(r.ok, false, cmd[0]); assert.match(r.text, /has not started/); }
  assert.match((await d.run()).text, /has not started/); assert.equal(files(), before);
});

test("only public pages of a sensible size are read", async () => {
  const d = await desk(); saved(await d.run("own", "Harbor Desk"));
  for (const u of ["localhost:3000", "http://127.0.0.1", "10.0.0.8", "192.168.1.1", "169.254.169.254/latest", "http://2130706433", "http://[::1]/", "http://[::ffff:127.0.0.1]/", "printer.local", "localhost."]) assert.match((await d.run("track", "Inside", u)).text, /not a public web address/, u);
  let hits = 0; const inner = http.createServer((q, r) => { hits++; r.end("secret"); }); await new Promise((ok) => inner.listen(0, "127.0.0.1", ok)); servers.push(inner);
  const s = http.createServer((q, r) => {
    const to = { "/in": `http://127.0.0.1:${inner.address().port}/`, "/name": "http://inside.site.test/", "/file": "file:///etc/hosts", "/loop": "/loop", "/moved": "/fine" }[q.url];
    if (to) { r.writeHead(302, { location: to }); return r.end(); }
    r.writeHead(200, { "content-type": "text/html" }); r.end(q.url === "/big" ? "x".repeat(11 * 1024 * 1024) : page("Northfield"));
  });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok)); servers.push(s); saved(await d.run("track", "Northfield", open(s)));
  const copy = (p) => d.run("copy", "Northfield", open(s) + p);
  for (const p of ["/in", "/name", "/file"]) assert.match((await copy(p)).text, /not on the public web/, p);
  assert.match((await copy("/loop")).text, /another address/); assert.match((await copy("/big")).text, /too big/); saved(await copy("/moved")); assert.equal(hits, 0);
});

test("a page's own code never runs when its picture is taken", { skip: process.platform === "win32" }, async () => {
  const d = await watching(), chrome = path.join(d.root, "chrome"), seen = path.join(d.root, "seen.json");
  fs.writeFileSync(chrome, `#!${process.execPath}\nconst fs = require("fs"), a = process.argv, of = (k) => a.find((x) => x.startsWith(k)).slice(k.length);
fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ html: fs.readFileSync(a.at(-1).replace("file://", ""), "utf8"), prefs: JSON.parse(fs.readFileSync(of("--user-data-dir=") + "/Default/Preferences", "utf8")) })); fs.writeFileSync(of("--screenshot="), "png");`, { mode: 0o755 });
  d.env.CABINET_CHROME_PATH = chrome; d.yesterday(); d.pages["/pricing"] = d.pages["/pricing"].replace("$85", "$69") + '<img src="x" onerror="alert(1)">'; saved(await d.run("check"));
  const { html, prefs } = JSON.parse(fs.readFileSync(seen, "utf8")); assert.ok(d.now().changes[0].picture);
  assert.equal(prefs.profile.default_content_setting_values.javascript, 2); assert.match(html, /^<!doctype html><meta http-equiv="Content-Security-Policy" content="script-src 'none'; frame-src 'none'/);
});

test("a change marked wrong brings the whole earlier reading back, and a second check that day keeps what was decided", async () => {
  const d = await watching(), price = (v) => ({ prices: [{ competitor: "Northfield", item: "Business plan", price: v, path: d.copy("prices"), quote: "Business " + v }] });
  saved(await d.read(price("$85"))); d.yesterday(); d.pages["/pricing"] = d.pages["/pricing"].replace("$85", "$69"); saved(await d.run("check"));
  const first = d.now().prices[0].theirs.northfield, id = d.now().changes[0].id;
  saved(await d.read({ ...price("$69"), changes: [{ id, title: "Business plan is down to $69", kind: "price", to: "$69", item: "Business plan", quote: "Business $69" }] }));
  const now = d.now().prices[0].theirs.northfield, s = await server(d), set = async (status) => { const r = await s.go("status", { change: id, status }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.latest.prices[0]; };
  try {
    assert.deepEqual((await set("wrong")).theirs.northfield, first); assert.deepEqual((await set("new")).theirs.northfield, now);
    await s.go("mine", { item: "Business plan", price: "$79" }); await s.go("draft", { change: id, kind: "post", text: "Our own words." });
    assert.equal((await set("matched")).mine.price, "$79");
    d.pages["/pricing"] += "\nStart free"; saved(await d.run("check")); // the same day's change is built again, with one more line
    const x = d.now().changes[0]; assert.ok(x.added.includes("Start free")); assert.equal(x.title, undefined); assert.equal(x.status, "matched"); assert.equal(x.mine.post.text, "Our own words.");
    assert.equal((await set("new")).mine.price, "$79"); await set("wrong");
    d.pages["/pricing"] += "\nCall us"; saved(await d.run("check")); assert.deepEqual((await set("new")).theirs.northfield, now);
  } finally { s.close(); }
});

test("prices are read as they are written, in any currency and unit", async () => {
  const { parsePrice: p, unitOf: u } = await import(pathToFileURL(path.join(SRC, "server/price.mjs")));
  for (const [t, v, cur] of [["$1,299", 1299, "$"], ["€1.299,50", 1299.5, "€"], ["99 Kč", 99, "Kč"], ["$1.2k", 1200, "$"], ["$0.002", 0.002, "$"]]) { const r = p(t); assert.deepEqual([r.v, r.cur], [v, cur], t); }
  assert.ok(!p("Talk to sales")); assert.equal(u("a seat each month"), u("per seat a month")); assert.notEqual(u("a seat each month"), u("a month, flat"));
});

test("a number inside a longer number is no proof, and an answer uses only what it can show", async () => {
  const d = await watching(), at = { competitor: "Northfield", item: "Business plan", path: d.copy("prices") };
  assert.equal((await d.read({ prices: [{ ...at, price: "$8", quote: "Business $85" }] })).ok, false);
  assert.equal((await d.read({ prices: [{ ...at, price: "$85", seats: "Up to 50 seats", quote: "Business $85" }] })).ok, false); // the page names no limit
  saved(await d.read({ prices: [{ ...at, price: "$85", quote: "Business $85" }] }));
  d.yesterday(); d.pages["/pricing"] = d.pages["/pricing"].replace("$85", "$69\nNew customers only, up to 50 seats"); saved(await d.run("check"));
  saved(await d.read({ prices: [{ ...at, path: d.copy("prices"), price: "$69", seats: "Up to 50 seats", terms: "New customers only", quote: "Business $69" }] }));
  const c = d.now().prices[0].theirs.northfield; assert.deepEqual([c.seats, c.terms], ["Up to 50 seats", "New customers only"]);
  const x = d.now().changes[0], say = (kind, draft) => d.read({ changes: [{ id: x.id, title: "Business plan is down to $69", kind, weight: "major", mark: "act", quote: "Business $69", sowhat: "It is lower.", draft }] });
  for (const post of ["Unlike Northfield, we answer the phone.", "Switch to us and save 43%."]) assert.equal((await say("price", { post })).ok, false, post);
  assert.equal((await say("jobs", { post: "We are hiring." })).ok, false); saved(await say("jobs", { mail: { subject: "They list fewer jobs", text: "Please keep this inside the team." } }));
});

test("an empty page is said to be unread, in the briefing too, and never becomes a change", async () => {
  const d = await watching(); d.yesterday(); d.pages["/pricing"] = " "; saved(await d.run("check"));
  assert.equal(d.now().changes.length, 0); const c = d.now().checks.at(-1), day = c.day; assert.equal(d.now().checks.filter((k) => k.page === "prices").at(-1).result, "blocked");
  saved(await d.read({ week: day, headline: "A quiet week.", moves: [], todo: [] }, "brief"));
  assert.equal(d.now().briefings[0].unchecked[0].page, "prices"); assert.match((await d.run("briefing")).text, /not checked/i);
});

test("names in any alphabet stay apart, and a company the owner removed stays removed", async () => {
  const d = await watching(); saved(await d.run("track", "Северное поле", d.url)); saved(await d.run("track", "Южное поле", d.url));
  assert.equal(new Set(d.now().competitors.map((c) => c.id)).size, 3);
  const s = await server(d); try { assert.equal((await s.go("untrack", { competitor: "northfield" })).status, 200); } finally { s.close(); }
  const left = () => d.now().competitors.filter((c) => c.id === "northfield"); const was = left(); await d.read({ competitors: [{ name: "Northfield", site: d.url }] }); assert.deepEqual(left(), was);
});

test("saves at the same moment all stay", async () => {
  const d = await watching(), s = await server(d);
  try {
    const r = await Promise.all([..."abcdef"].map(async (k, i) => { await s.go("item", { item: `Plan ${k}` }); return s.go("mine", { item: `Plan ${k}`, price: `$${i + 1}` }); }));
    assert.ok(r.every((x) => x.status === 200), JSON.stringify(r.find((x) => x.status !== 200))); assert.equal(d.now().prices.filter((x) => /^Plan /.test(x.item) && x.mine).length, 6);
  } finally { s.close(); }
});

// ---- Found by using it on real companies ----
const later = async (d, change) => { d.yesterday(); change(d.pages); saved(await d.run("check")); return d.now().changes; };

test("nothing the example's company says about itself is left on the owner's side", async () => {
  const d = await desk(), s = await server(d); try {
    assert.equal((await s.go("intake", { name: "Harbor Desk" })).status, 200); const l = d.now();
    assert.deepEqual([...l.prices, ...l.facts, ...Object.values(l.numbers)].filter((r) => r.mine), []);
  } finally { s.close(); }
});

test("punctuation, letters nobody sees, ages and counters are not a change", async () => {
  const d = await watching(); d.pages["/news"] = "Community news\nIt&amp;#x27;s here\nPri\u200bcing  help\n2 months ago\n240\nAdmin and settings 168\nWe opened an office in Leeds";
  saved(await d.read({ competitors: [{ name: "Northfield", offers: d.url + "/news" }] })); saved(await d.run("check"));
  assert.deepEqual(await later(d, (p) => { p["/news"] = "Community news\nIt's here\nPricing help\n3 months ago\n242\nAdmin and settings 169\nWe opened an office in Leeds"; }), []);
  const more = await later(d, (p) => { p["/news"] += "\nWe raised $20 million"; }); assert.deepEqual(more[0].added, ["We raised $20 million"]);
});

test("a sentence that only moved is not a change, a price that moved is", async () => {
  const d = await watching(); d.pages["/pricing"] = "Plans\nTeam $45\nBusiness $85\nStart with Free today\nEvery plan includes chat"; saved(await d.run("check"));
  assert.deepEqual(await later(d, (p) => { p["/pricing"] = "Every plan includes chat\nPlans\nTeam $45\nBusiness $85\nStart with Free today"; }), []);
  const l = await later(d, (p) => { p["/pricing"] = "Every plan includes chat\nPlans\nTeam $85\nBusiness $85\nStart with Free today"; }); assert.deepEqual([l[0].removed, l[0].added], [["Team $45"], ["Team $85"]]);
});

test("a bare number on a pricing page is still a price that changed", async () => {
  const d = await watching(); d.pages["/pricing"] = "Plans\nTeam\n45\nBusiness\n85"; saved(await d.run("check"));
  const l = await later(d, (p) => { p["/pricing"] = "Plans\nTeam\n45\nBusiness\n69"; }); assert.deepEqual([l[0].removed, l[0].added], [["85"], ["69"]]);
});

test("a company that moved to another address is read there", async () => {
  const pages = { "/uk": '<a href="blog">News</a> Welcome', "/pricing": "From $5" };
  const s = http.createServer((q, r) => { if (q.url === "/") { r.writeHead(301, { location: "/uk/" }); return r.end(); } const ok = { "/uk/": '<a href="blog/">Blog</a><p>Welcome to our home page</p>', "/uk/blog/": "<p>Our blog</p>", "/uk/pricing-plans": "<p>Plans: ask us for a quote</p>" }[q.url]; if (q.url === "/pricing") { r.writeHead(301, { location: "/uk/pricing-plans" }); return r.end(); } r.writeHead(ok ? 200 : 404); r.end(ok || ""); });
  await new Promise((ok) => s.listen(0, "127.0.0.1", ok)); servers.push(s);
  const d = await desk(); saved(await d.run("own", "Harbor Desk")); saved(await d.run("track", "Moved", open(s))); saved(await d.run("first"));
  const c = d.now().competitors[0]; assert.match(c.pages.offers, /\/uk\/blog\/$/); assert.match(c.pages.prices, /\/pricing$/); assert.equal(d.now().checks.some((k) => k.result === "blocked"), false);
});

test("a price list from Excel on Windows keeps its signs, and its bare numbers count once the currency is known", async () => {
  const { wordsIn } = await import(pathToFileURL(path.join(SRC, "server/files.mjs"))); assert.match(wordsIn("a.csv", Buffer.from("Core;47,00;\xa3;add-on for teams", "latin1")), /£/);
  const d = await watching(), s = await server(d); try {
    fs.mkdirSync(path.join(d.root, "captures/you"), { recursive: true });
    const list = "captures/you/2026-01-02-abc-file.md", none = "captures/you/2026-01-02-def-file.md";
    fs.writeFileSync(path.join(d.root, list), "---\nx: y\n---\nPrices (GBP)\nCore 5 to 9 | 47 | 42.3\n"); fs.writeFileSync(path.join(d.root, none), "---\nx: y\n---\nCore 5 to 9 | 47\n");
    const p = { competitor: "you", item: "Core", price: "£47", per: "a month", seats: "5 to 9 people", path: list, quote: "Core 5 to 9 | 47" };
    assert.equal((await d.read({ prices: [{ ...p, price: "$47" }] })).ok, false); assert.equal((await d.read({ prices: [{ ...p, path: none }] })).ok, false); assert.equal((await d.read({ prices: [{ ...p, price: "£48" }] })).ok, false);
    saved(await d.read({ prices: [p] })); assert.equal(d.now().prices[0].mine.price, "£47");
  } finally { s.close(); }
});

// The page alone compares sizes, so its own function is the one tested.
const pageSameSize = async () => { const { unitOf } = await import(pathToFileURL(path.join(SRC, "server/price.mjs"))), html = fs.readFileSync(path.join(SRC, "index.html"), "utf8"); return new Function("unitOf", html.match(/function sizeOf\([\s\S]*?\n}\n[\s\S]*?function sameSize\([\s\S]*?\n}\n/)[0] + "return sameSize;")(unitOf); };
test("flat prices compare only for companies of the same size", async () => {
  const { unitOf } = await import(pathToFileURL(path.join(SRC, "server/price.mjs"))), sameSize = await pageSameSize();
  assert.equal(sameSize("1-4 team members", "1 to 10 people"), true); assert.equal(sameSize("15 to 29 people", "21 to 50 people"), false); assert.equal(sameSize("25 employees or fewer", "250+"), false);
  assert.equal(sameSize("1-4 team members", undefined), false); assert.equal(sameSize(undefined, ""), true); assert.equal(unitOf("per employee per month"), unitOf("a user each month"));
});

test("what a price covers stays with that price, and never heads the whole row", async () => {
  const { tidyPrices } = await import(pathToFileURL(path.join(SRC, "server/price.mjs"))), sameSize = await pageSameSize();
  const [r] = tidyPrices([{ per: "a month, up to 10k pageviews", mine: { price: "$9" }, theirs: { a: { price: "$15", per: "a month, up to 100,000 pageviews" }, b: { price: "$20", per: "a month, 100k pageviews", seats: "Includes 1 user" }, c: { price: "$5", per: "a seat each month" }, d: { price: "$1", per: "per 1,000 emails" } } }]);
  assert.equal(r.per, "a month"); assert.equal(r.mine.seats, "Up to 10k pageviews"); assert.deepEqual(r.theirs.a, { price: "$15", seats: "Up to 100,000 pageviews" }); assert.equal(r.theirs.b.seats, "100k pageviews. Includes 1 user"); assert.equal(r.theirs.c.per, "a seat each month"); assert.equal(r.theirs.d.per, "per 1,000 emails");
  assert.equal(JSON.stringify(tidyPrices(structuredClone([r]))), JSON.stringify([r]));
  assert.equal(sameSize("Up to 10k pageviews", "100k pageviews. Includes 1 user"), true); assert.equal(sameSize("Up to 10k pageviews", "50,000 hits"), false);
});
