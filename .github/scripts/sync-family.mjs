#!/usr/bin/env node
// Copies .github/family/family.css and family.js, byte for byte, into the app folder of each template that uses them,
// and family-b.css and family-b.js (Layout B: top row, strip, Update now) into each template on Layout B.
// Each template installs alone (`npx cabinets add <name>` copies one folder), so each keeps its own copy.
//   node .github/scripts/sync-family.mjs           write the copies
//   node .github/scripts/sync-family.mjs --check   exit 1 if any copy differs from .github/family (CI runs this)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const APPS = [
  "company-brain/brain",
  "sales-desk/desk",
  "marketing-team/week",
  "agency/proof",
  "billing/billing",
  "customer-support/desk",
  "small-business-hiring/hiring",
  "online-store/shop",
  "personal-assistant/assistant",
  "health-fitness/health",
];
const FILES = ["family.css", "family.js"];
// Layout B. A template moves here when it drops its own copy of the strip and Update now (FAMILY-B-API.md).
const B_APPS = [
  "agency/proof",
  "billing/billing",
  "brainstorming/ideas",
  "business-intelligence/numbers",
  "company-brain/brain",
  "competitor-watch/watch",
  "construction/site",
  "customer-support/desk",
  "education/school",
  "health-fitness/health",
  "hr-team/hr",
  "job-hunt/hunt",
  "legal/firm",
  "marketing-team/week",
  "online-store/shop",
  "operations/ops",
  "personal-assistant/assistant",
  "product-manager/product",
  "sales-desk/desk",
  "small-business-hiring/hiring",
  "venture-capital/fund",
];
// family-progress.mjs: the reading lines every Layout B routine writes (progress.mjs calls it).
const B_FILES = ["family-b.css", "family-b.js", "family-progress.mjs"];
// family-kit.css: the styles the newer Layout B pages share (the ones that never loaded family.css).
const KIT_APPS = B_APPS.filter((app) => !APPS.includes(app));
const SETS = [[FILES, APPS], [B_FILES, B_APPS], [["family-kit.css"], KIT_APPS]];

// A template that is not in this checkout yet (its PR has not merged) is skipped.
for (const set of SETS) set[1] = set[1].filter((app) => fs.existsSync(path.join(ROOT, app)));
const check = process.argv.includes("--check");
const drifted = [];
for (const [files, apps] of SETS) for (const file of files) {
  const source = fs.readFileSync(path.join(ROOT, ".github/family", file));
  for (const app of apps) {
    const copy = path.join(ROOT, app, file);
    if (!check) fs.writeFileSync(copy, source);
    else if (!fs.existsSync(copy) || !source.equals(fs.readFileSync(copy))) drifted.push(path.join(app, file));
  }
}
if (drifted.length) {
  console.error(`These copies differ from .github/family:\n  ${drifted.join("\n  ")}\nEdit .github/family, then run node .github/scripts/sync-family.mjs.`);
  process.exit(1);
}
const count = SETS.reduce((n, [files, apps]) => n + files.length * apps.length, 0);
console.log(check ? `All ${count} family copies match .github/family.` : `Copied ${SETS.map(([files, apps]) => `${files.join(" and ")} into ${apps.length} templates`).join(", ")}.`);
