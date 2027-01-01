#!/usr/bin/env node
// The daily check's lines, shown on the page while it reads. Written only through here. Run it from anywhere:
//   node watch/progress.mjs start            a new data/reading.json, and data/.work/ for what you save on the way
//   node watch/progress.mjs push '<line>'    add one plain line (single quotes), right after the search that found it
//   node watch/progress.mjs done             last, after the watch is saved: marks the reading done, deletes data/.work/
// Never write data/reading.json by hand.
import { progress } from "./family-progress.mjs";

progress(import.meta.url, { schema: "competitor-watch/reading@1" });
