#!/usr/bin/env node
// Write my week's lines, shown on the page while it reads. Written only through here. Run it from anywhere:
//   node health/progress.mjs start            a new data/reading.json, and data/.work/ for what you save on the way
//   node health/progress.mjs push '<line>'    add one plain line (single quotes), right after the search that found it
//   node health/progress.mjs done             last, after the week is saved: marks the reading done, deletes data/.work/
// Never write data/reading.json by hand.
import { progress } from "./family-progress.mjs";

progress(import.meta.url, { schema: "health-fitness/reading@1" });
