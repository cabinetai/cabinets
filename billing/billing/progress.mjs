#!/usr/bin/env node
// The morning routine's lines, shown on the page while it reads. Written only through here. Run it from anywhere:
//   node billing/progress.mjs start            a new data/reading.json, and data/.work/ for what you save on the way
//   node billing/progress.mjs push '<line>'    add one plain line (single quotes), right after the search that found it
//   node billing/progress.mjs done             last, after the board is saved: marks the reading done. Refused while a
//                                              file in incoming/ is not dealt with; --left says you ran out of time
// Never write data/reading.json by hand.
import { progress } from "./family-progress.mjs";
import { unread } from "./server/files-lib.mjs";
import { current, root } from "./server/money-lib.mjs";

const left = process.argv[2] === "done" && !process.argv.includes("--left") ? unread(root, current()) : [];
if (left.length) { console.error(`progress: not done, ${left.length} files in incoming are not dealt with:\n${left.slice(0, 30).map((f) => "- " + f).join("\n")}\nRecord each one, or set it aside with money.mjs file-done.`); process.exit(1); }
progress(import.meta.url, { schema: "billing/reading@1", keepWork: true });
