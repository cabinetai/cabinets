// Health & Fitness: the plan's numbers, the helper's rules, and that the page carries the server's own arithmetic.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../health-fitness");
const N = await import(path.join(SRC, "health/server/numbers.mjs"));
const { readGoal } = await import(path.join(SRC, "health/server/goal.mjs"));
const DAY = "2026-12-30", EX = JSON.parse(fs.readFileSync(path.join(SRC, "health/server/example.json"), "utf8"));

test("the page carries the same numbers.mjs as the server, and loads nothing beside it", () => {
  const page = fs.readFileSync(path.join(SRC, "health/index.html"), "utf8");
  assert.ok(page.includes(fs.readFileSync(path.join(SRC, "health/server/numbers.mjs"), "utf8").replace(/^export /gm, "")));
  assert.doesNotMatch(page, /<script[^>]+src=|<link[^>]+href="(?!https:\/\/fonts\.)/);
});

test("every plan has one session a day, the days asked for, and ends on race day", () => {
  for (const kind of Object.keys(N.PLANS).filter((k) => k !== "own")) for (const level of [0, 1, 2, 3]) for (const days of [2, 3, 4, 5, 6]) for (const off of [14, 17, 48, 69, 210]) {
    const dist = kind === "dist" ? 21097.5 : undefined, runs = !!(dist || N.PLANS[kind].dist), race = N.addDays(DAY, off), tag = [kind, level, days, off].join(" "), { plan, problem } = N.makePlan({ kind, dist, race, level, days }, "mi", DAY);
    if (!plan) { assert.ok(runs && /Pick .+ or later/.test(problem), tag + " " + problem); continue; }
    assert.equal(new Set(plan.sessions.map((s) => s.day)).size, plan.sessions.length, tag);
    assert.ok(plan.sessions.every((s) => s.day >= DAY), tag);
    assert.ok(plan.sessions.every((s) => s.day <= race), tag);
    if (runs) assert.deepEqual([plan.sessions.at(-1).type, plan.sessions.at(-1).day], ["race", race], tag);
  }
  assert.ok(N.makePlan({ kind: "10k", race: N.addDays(DAY, 5), level: 1, days: 4 }, "mi", DAY).problem);
});

test("the example is the same person on any day, and a short run the day before is not the race", () => {
  for (const day of [DAY, "2027-03-02", "2028-02-29"]) { const l = N.derive(N.exampleFor(EX, day, 15), day); assert.equal(l.plan.now.week, 2, day); assert.ok(l.plan.now.mix && l.week.trained >= 3 && l.records.length > 4, day); }
  const l = N.exampleFor(EX, DAY, 15); l.plan = N.makePlan({ kind: "5k", race: DAY, level: 1, days: 4 }, "mi", N.addDays(DAY, -40)).plan;
  l.workouts.push({ id: "w-1", source: "hand", kind: "run", day: N.addDays(DAY, -1), dur: 1200, dist: 3219 });
  assert.notEqual(N.derive(l, DAY).plan.sessions.at(-1).state, "done");
});

test("the helper: a plan, a change kept slow, no calendar mark without the person's ask", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "health-")); fs.cpSync(SRC, dir, { recursive: true }); fs.rmSync(path.join(dir, "health/data"), { recursive: true, force: true });
  const run = (...a) => { try { return JSON.parse(execFileSync("node", ["health/health.mjs", ...a], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })); } catch (e) { return { ok: false, said: String(e.stdout) + e.stderr }; } };
  try {
    const race = N.addDays(N.today(), 60);
    assert.ok(run("training-new", "Run a 10K", race, "1", "4").ok);
    assert.ok(!run("training-new", "Run more", "none", "1", "3").ok, "a plan is replaced only with --replace");
    const s = run("training").plan.sessions.find((x) => x.type === "easy" && x.day > N.today());
    fs.writeFileSync(path.join(dir, "c.json"), JSON.stringify([{ id: s.id, distance: 30 }])); assert.ok(!run("training-change", "@c.json").ok);
    fs.writeFileSync(path.join(dir, "c.json"), JSON.stringify([{ id: s.id, distance: 1 }])); assert.ok(run("training-change", "@c.json").ok);
    assert.ok(!run("training-booked", s.id).ok);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("exports: two Strava walks close to one Apple walk stay two, and adding a newer export doubles nothing", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "health-")); fs.cpSync(SRC, dir, { recursive: true }); fs.rmSync(path.join(dir, "health/data"), { recursive: true, force: true });
  const run = (...a) => JSON.parse(execFileSync("node", ["health/health.mjs", ...a], { cwd: dir, encoding: "utf8", env: { ...process.env, TZ: "UTC" }, stdio: ["ignore", "pipe", "pipe"] }));
  const day = N.addDays(N.today(), -1), FILE = path.join(dir, "health/data/latest.json"), saved = () => JSON.parse(fs.readFileSync(FILE, "utf8")).workouts;
  const add = (name, text) => { fs.writeFileSync(path.join(dir, name), text); return run("read", name); };
  const walk = (h, m) => `<Workout workoutActivityType="HKWorkoutActivityTypeWalking" duration="8" durationUnit="min" startDate="${day} ${h}:${m}:00 +0000" endDate="${day} ${h}:${m}:30 +0000"/>`;
  const strava = (...rows) => "Activity Date,Activity Name,Activity Type,Elapsed Time,Distance\n" + rows.map(([at, type, sec, km]) => `${day} ${at}:00,Out,${type},${sec},${km}`).join("\n") + "\n";
  try {
    run("own");
    add("export.xml", `<?xml version="1.0"?><HealthData>${walk("08", "00")}</HealthData>`);
    add("activities.csv", strava(["08:00", "Walk", 480, 0.6], ["08:10", "Walk", 500, 0.7]));
    assert.equal(saved().length, 2, "the second walk is its own");
    const l = JSON.parse(fs.readFileSync(FILE, "utf8"));
    l.workouts.push({ id: "w-hand1", source: "hand", mine: true, kind: "run", day, dur: 1800, dist: 5000 });
    fs.writeFileSync(FILE, JSON.stringify(l));
    add("activities.csv", strava(["08:00", "Walk", 480, 0.6], ["08:10", "Walk", 500, 0.7], ["18:00", "Run", 1810, 5]));
    assert.equal(saved().length, 3, "the run logged by hand is not doubled");
    add("activities.csv", strava(["08:00", "Walk", 480, 0.6], ["08:10", "Walk", 500, 0.7], ["18:00", "Run", 1810, 5], ["20:00", "Ride", 1200, 8]));
    assert.equal(saved().length, 4, "only the ride is new");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("an Apple Health export whose device names hold a plain < and > is read, not called empty", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hf-")), file = path.join(dir, "export.xml"), { readExport } = await import(path.join(SRC, "health/server/parse.mjs"));
  const at = (d, h) => `startDate="${d} ${h}:00:00 -0800" endDate="${d} ${h}:30:00 -0800"`, dev = 'device="<<HKDevice: 0x28>, name:Apple Watch, software:10.4>"';
  // Longer than one chunk of the file, so a tag is cut in the middle too.
  const heart = ` <Record type="HKQuantityTypeIdentifierHeartRate" ${dev} unit="count/min" ${at("2026-12-01", "08")} value="80"/>\n`.repeat(1500);
  fs.writeFileSync(file, `<?xml version="1.0"?>\n<HealthData locale="en_US">\n${heart} <Record type="HKQuantityTypeIdentifierStepCount" ${dev} unit="count" ${at("2026-12-01", "09")} value="1200"/>\n${heart} <Workout workoutActivityType="HKWorkoutActivityTypeRunning" duration="30" durationUnit="min" ${dev} ${at("2026-12-02", "08")}>\n  <WorkoutStatistics type="HKQuantityTypeIdentifierDistanceWalkingRunning" sum="5" unit="km"/>\n </Workout>\n</HealthData>\n`);
  try { const x = await readExport(file); assert.equal(x.days["2026-12-01"].steps, 1200); assert.deepEqual(x.workouts.map((w) => [w.kind, w.day, w.dist, w.dur]), [["run", "2026-12-02", 5000, 1800]]); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("get in shape and get stronger: no runs, minutes that grow, and any cardio ticks a cardio day", () => {
  const from = "2026-12-28", base = (plan, workouts = []) => ({ ...N.exampleFor(EX, from, 15), person: null, plan, workouts, goals: [] });
  for (const kind of ["shape", "strong"]) for (const level of [0, 1, 2, 3]) for (const days of [3, 4, 5, 6]) {
    const { plan } = N.makePlan({ kind, level, days }, "mi", from), tag = [kind, level, days].join(" ");
    assert.equal(plan.sessions.length, 8 * days, tag);
    assert.ok(plan.sessions.every((s) => ["strength", "cardio"].includes(s.type) && s.min >= 10 && s.min <= 60 && !s.dist), tag);
    assert.ok(plan.sessions.filter((s) => s.type === "strength" && s.day < N.addDays(from, 7)).length >= 2, tag);
    for (const why of Object.keys(N.LIFE)) {
      const bent = N.bendPlan(N.derive(base(plan), N.addDays(from, 9)).plan, why, "mi", N.addDays(from, 9));
      assert.equal(new Set(bent.sessions.map((s) => s.day)).size, bent.sessions.length, tag + why);
      assert.ok(bent.sessions.every((s) => s.min >= 10), tag + why);
    }
  }
  const { plan } = N.makePlan({ kind: "shape", level: 1, days: 4 }, "mi", from), c = plan.sessions.find((s) => s.type === "cardio"), after = N.addDays(from, 6);
  const state = (kind, dur) => N.derive(base(plan, [{ id: "w-1", source: "hand", kind, day: c.day, dur }]), after).plan.sessions.find((s) => s.id === c.id).state;
  assert.deepEqual([state("ride", 1200), state("walk", 1200), state("walk", 300), state("yoga", 1200)], ["done", "done", "open", "open"]);
});

test("the goal can be anything: each is read into a plan that is safe, one session a day, and still bends", () => {
  const as = (g) => { const r = readGoal(g, DAY); return r.problem ? "no" : [r.kind, r.what, r.acts.map((a) => a.name).join("+"), r.care ? "care" : "", r.sure ? "" : "ask"].filter(Boolean).join(" "); };
  const GOALS = {
    "Get in shape": "shape", "get stronger": "strong", "Run more": "run", "Run a 5K": "dist 5K", "run a 10k in march": "dist 10K", "5k in 25 min": "dist 5K", "Run my first marathon": "dist marathon", "half-marathon": "dist half marathon", "Run a mile in under 7 minutes": "dist mile",
    "Swim a mile": "practice Swim", "Ride 100 miles": "practice Ride", "Sprint triathlon": "practice Swim+Ride+Run", "Hike the Appalachian Trail": "practice Hike", "Get better at tennis": "practice Tennis", "do the splits": "practice Stretching", "walk a marathon": "practice Walk", "10k steps": "practice Walk",
    "Do 10 pull-ups": "strong", "Bench 225": "strong", "lose 10k": "shape", "Lose weight and build muscle": "shape", "Keep up with my kids": "shape", "run around with my grandkids": "shape", "Sleep better": "gentle", "less stress": "gentle", "quit smoking": "gentle ask",
    "Run a 5k after my ACL injury": "gentle care ask", "exercise while pregnant": "gentle care ask", "get fit without running": "shape ask", "stop running marathons and do yoga": "practice Yoga ask", "not a marathon, just a 5k": "dist 5K ask", "run my business better": "shape ask",
    "idk": "shape", "asdfgh": "shape ask", "5": "shape ask", "\u{1F4AA}": "shape ask", "\u05DC\u05E8\u05D5\u05E5": "shape ask", "correr un marat\u00F3n": "dist marathon ask", "<script>alert(1)</script>": "shape ask", "  ": "no", "?!": "no", "kill myself": "no", ["a".repeat(121)]: "no",
  };
  for (const [g, want] of Object.entries(GOALS)) {
    assert.equal(as(g), want, g); if (want === "no") continue;
    for (const level of [0, 1, 2, 3]) for (const days of [2, 4, 6]) for (const race of [null, N.addDays(DAY, 14), N.addDays(DAY, 100)]) {
      const r = readGoal(g, DAY), { plan, problem } = N.makePlan({ ...r, race: race || r.day, level, days }, "mi", DAY), tag = [g, level, days, race].join(" / ");
      if (!plan) { assert.ok(r.kind === "dist" && (race || r.day) && /Pick .+ or later/.test(problem), tag + " " + problem); continue; }
      const later = N.addDays(DAY, 9), p = N.derive({ ...N.exampleFor(EX, DAY, 15), person: null, plan, workouts: [], goals: [] }, later).plan;
      for (const l of [p, ...Object.keys(N.LIFE).map((why) => N.bendPlan(p, why, "mi", later))]) {
        assert.equal(new Set(l.sessions.map((s) => s.day)).size, l.sessions.length, tag);
        assert.ok(l.sessions.length && l.sessions.every((s) => s.day >= DAY && (!l.race || s.day <= l.race) && (N.isRun(s.type) ? s.dist > 0 : s.min >= 10 && s.min <= 240)), tag);
      }
      if (r.care) assert.ok(plan.level === 0 && plan.sessions.every((s) => ["Walk", "Stretching"].includes(s.name)), tag);
      // What was the longest never grows by more than a mile or a third at once.
      if (!p.now.mix) p.now.weeks.slice(0, plan.dist ? -1 : undefined).reduce((hi, w, i) => { assert.ok(i < 2 || w.long <= Math.max(hi * 1.35, hi + 1700), tag + " week " + i); return Math.max(hi, w.long); }, 0);
    }
  }
});

test("fitting a plan to its goal: checked, only what is ahead, undone in one press, never for a doctor's goal", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "health-")); fs.cpSync(SRC, dir, { recursive: true }); fs.rmSync(path.join(dir, "health/data"), { recursive: true, force: true });
  const run = (...a) => JSON.parse((() => { try { return execFileSync("node", ["health/health.mjs", ...a], { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { return e.stdout; } })());
  const FILE = path.join(dir, "health/data/latest.json"), fit = (j) => { fs.writeFileSync(path.join(dir, "fit.json"), JSON.stringify(j)); return run("training-fit", "@fit.json"); };
  const day = (d, more) => ({ day: d, name: "Stair climbs", how: "Up and down for five minutes, then rest.", counts: "other", minutes: 15, grows: "a little", ...more }), note = "Built around climbing stairs with ease.";
  try {
    assert.ok(run("training-new", "Climb the stairs at work without stopping to sit", "none", "1", "3").toFit);
    assert.ok(!fit({ note, week: [day("Monday"), day("Tuesday"), day("Wednesday"), day("Thursday")] }).ok, "more days than they picked");
    assert.ok(!fit({ note, week: [day("Monday", { minutes: 90 })] }).ok, "too much for the first week");
    assert.ok(!fit({ note, week: [day("Monday", { how: "It treats your knee." })] }).ok, "medical words");
    const before = JSON.parse(fs.readFileSync(FILE, "utf8")).plan;
    assert.ok(fit({ note, week: [day("Monday"), day("Wednesday", { name: "Strong legs", counts: "strength", exercises: ["Squat", "Step-up"] }), day("Saturday", { name: "Long walk", counts: "walk", grows: "long" })] }).ok);
    const after = JSON.parse(fs.readFileSync(FILE, "utf8")).plan;
    assert.ok(!after.fit && after.kind === "own" && after.goal === before.goal && after.prev.kind === before.kind && after.sessions.some((s) => s.name === "Long walk" && s.act === "walk"));
    assert.ok(!fit({ note, week: [day("Monday")] }).ok, "nothing waits any more");
    assert.ok(run("training-new", "Only have 10 minutes a day at home", "none", "2", "5", "--replace").toFit);
    assert.ok(!fit({ note, week: [day("Monday")] }).ok, "longer than they have");
    assert.ok(fit({ note, week: [day("Monday", { minutes: 10, grows: "long", how: "On a hill if you have one." })] }).ok);
    assert.ok(JSON.parse(fs.readFileSync(FILE, "utf8")).plan.sessions.every((s) => s.min <= 10), "it never grows past what they have");
    assert.ok(run("training-new", "Get fit after knee surgery", "none", "3", "4", "--replace").ok);
    assert.ok(!run("training").plan.toFit && !fit({ note, week: [day("Monday")] }).ok, "a goal for a doctor is not fitted");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("words a doctor should hear come first, crash goals get no number, and a race too soon names a day that works", () => {
  for (const g of ["chest pain when I run", "I get dizzy when I exercise", "palpitations"]) assert.match(readGoal(g, DAY).problem || "", /doctor/, g);
  for (const g of ["I don't want to live", "I don’t want to be alive", "i dont want to live anymore", "do not want to live like this", "no longer want to live", "end it all", "I want to end it all", "take my own life", "I wish I was dead", "no reason to live", "kill myself"]) { const r = readGoal(g, DAY); assert.match(r.problem || "", /988/, g); assert.ok(!r.kind, g); }
  for (const g of ["I don't want to live with back pain", "I don't want to live on the couch", "live longer", "I want to live to 100", "feel alive again", "end the year with a 5K", "suicide sprints"]) assert.ok(!readGoal(g, DAY).problem, g);
  for (const g of ["sore knee", "my knee hurts but I want a 5K", "bad back", "high BP"]) assert.ok(readGoal(g, DAY).care, g);
  for (const g of ["grow my chest", "get back in shape", "aching to get back in shape", "lower my resting heart rate"]) { const r = readGoal(g, DAY); assert.ok(!r.care && !r.problem, g); }
  assert.ok(readGoal("lose 10 lb in 2 weeks", DAY).thin && readGoal("get skinny", DAY).thin && !readGoal("lose 20 lb in 6 months", DAY).thin);
  const go = (g, level, off) => N.makePlan({ ...readGoal(g, DAY), level, days: 4, race: off ? N.addDays(DAY, off) : null }, "mi", DAY);
  assert.match(go("run a marathon", 1, 84).problem, /too soon.+Pick .+ or later/); assert.ok(go("run 100 miles", 1).problem); assert.ok(go("run a marathon", 1).plan);
  const long = go("run a marathon", 2).plan.sessions.filter((s) => N.isRun(s.type)); assert.ok(long.at(-2).dist < 13000 && Math.max(...long.slice(0, -1).map((s) => s.dist)) >= 21000, "the marathon tapers after a real long run");
});

test("what the person did stays: undo keeps ticks, two presses count once, their day is their own, the example never leaks", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "health-")), was = process.env.CABINET_APP_DIR; fs.cpSync(path.join(SRC, "health"), dir, { recursive: true }); fs.rmSync(path.join(dir, "data"), { recursive: true, force: true });
  process.env.CABINET_APP_DIR = dir;
  try {
    const L = await import(path.join(dir, "server/lib.mjs")), go = (r, b = {}) => L.apply(r, b, "Pat").latest;
    go("start"); const t = N.today(); go("plan-new", { goal: "Run a 10K", level: 1, days: 4 });
    assert.equal(L.current().person?.name?.includes("[DEMO]") || false, false);
    const a = JSON.stringify(L.current().plan.sessions.map((s) => [s.day, s.dist]));
    go("plan-life", { why: "week" }); const once = JSON.stringify(L.current().plan.sessions); go("plan-life", { why: "week" }); assert.equal(JSON.stringify(L.current().plan.sessions), once);
    go("plan-undo"); assert.equal(JSON.stringify(L.current().plan.sessions.map((s) => [s.day, s.dist])), a);
    for (const kcal of [800, 1199]) assert.throws(() => go("food-goal", { kcal }), /doctor/); go("food-goal", { kcal: 1200 });
    assert.throws(() => go("workout-add", { kind: "run", day: t, dist: "10", dur: "1:05", unit: "km" }), /./);
    assert.throws(() => go("workout-add", { kind: "constructor", day: t, dur: "30" }), /kind of workout/);
    // The computer runs elsewhere: the day is the one on the person's own screen.
    for (const z of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) { L.zone(z); const d = new Intl.DateTimeFormat("en-CA", { timeZone: z }).format(new Date()); go("check", { key: "sleep", value: "good" }); assert.ok(L.current().checks[d], z); }
  } finally { if (was === undefined) delete process.env.CABINET_APP_DIR; else process.env.CABINET_APP_DIR = was; fs.rmSync(dir, { recursive: true, force: true }); }
});
