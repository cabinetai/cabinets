#!/usr/bin/env node
// The agent's door into the helper. The code is in watch/server/lib.mjs, shared with the page's own server
// (watch/server/main.mjs). Run `node watch/watch.mjs help` for the commands.
import { cli } from "./server/lib.mjs";
cli(process.argv.slice(2));
