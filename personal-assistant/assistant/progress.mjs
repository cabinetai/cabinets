#!/usr/bin/env node
// The morning routine's lines, shown on the page while it reads. Written only through here. Run it from anywhere:
//   node assistant/progress.mjs start            a new data/reading.json, and data/.work/ for what you save on the way
//   node assistant/progress.mjs push '<line>'    add one plain line (single quotes), right after the search that found it
//   node assistant/progress.mjs done             last, after the board is saved: marks the reading done
// Never write data/reading.json by hand.
import { progress } from "./family-progress.mjs";

progress(import.meta.url, { schema: "personal-assistant/reading@1", keepWork: true });
