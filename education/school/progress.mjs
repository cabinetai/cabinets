#!/usr/bin/env node
// The morning routine's lines, shown on the page while it reads. Written only through here. Run it from anywhere:
//   node school/progress.mjs start            a new data/reading.json, and data/.work/ for what you save on the way
//   node school/progress.mjs push '<line>'    add one plain line (single quotes), right after the search that found it
//   node school/progress.mjs done             last, after the desk is saved: marks the reading done, deletes data/.work/
// Never write data/reading.json by hand.
import { progress } from "./family-progress.mjs";

progress(import.meta.url, { schema: "education/reading@1", owner: "student's" });
