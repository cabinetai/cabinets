#!/usr/bin/env node
// The morning routine's lines, shown on the page while it reads. Written only through here. Run it from anywhere:
//   node brain/progress.mjs start            a new data/reading.json, and data/.work/ for what you save on the way
//   node brain/progress.mjs push '<line>'    add one plain line (single quotes), right after the search that found it
//   node brain/progress.mjs done             last, after the board is saved: marks the reading done
// Never write data/reading.json by hand.
import { progress } from "./family-progress.mjs";

progress(import.meta.url, { schema: "company-brain/reading@1", keepWork: true });
