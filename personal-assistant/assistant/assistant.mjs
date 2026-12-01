#!/usr/bin/env node
// The agents' door into the helper: dates, tasks, habits, projects, subscriptions, and news.
// The code is in assistant/server/lib.mjs, shared with the page's own server.
import { cli } from "./server/lib.mjs";
cli(process.argv.slice(2));
