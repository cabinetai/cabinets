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
const DAY = "2026-12-30", EX = JSON.parse(fs.readFileSync(path.join(SRC, "health/server/example.json"), "utf8"));

test("the page carries the same numbers.mjs as the server, and loads nothing beside it", () => {
  const page = fs.readFileSync(path.join(SRC, "health/index.html"), "utf8");
  assert.ok(page.includes(fs.readFileSync(path.join(SRC, "health/server/numbers.mjs"), "utf8").replace(/^export /gm, "")));
  assert.doesNotMatch(page, /<script[^>]+src=|<link[^>]+href="(?!https:\/\/fonts\.)/);
});

test("every plan has one session a day, the days asked for, and ends on race day", () => {
  for (const kind of Object.keys(N.PLANS)) for (const level of [0, 1, 2, 3]) for (const days of [3, 4, 5, 6]) for (const off of N.PLANS[kind].dist ? [14, 17, 48, 69, 210] : [0]) {
    const race = off ? N.addDays(DAY, off) : null, tag = [kind, level, days, off].join(" "), { plan, problem } = N.makePlan({ kind, race, level, days }, "mi", DAY);
    assert.ok(plan, tag + " " + problem);
    assert.equal(new Set(plan.sessions.map((s) => s.day)).size, plan.sessions.length, tag);
    assert.ok(plan.sessions.every((s) => s.day >= DAY), tag);
    if (race) assert.deepEqual([plan.sessions.at(-1).type, plan.sessions.at(-1).day], ["race", race], tag);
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
    assert.ok(run("training-new", "10k", race, "1", "4").ok);
    assert.ok(!run("training-new", "run", "none", "1", "3").ok, "a plan is replaced only with --replace");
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
