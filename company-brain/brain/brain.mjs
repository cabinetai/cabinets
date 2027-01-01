#!/usr/bin/env node
// The agent's door into the Brain's helper. The code is in brain/server/lib.mjs, shared with the page's
// own server (brain/server/main.mjs). Run `node brain/brain.mjs help` for the commands.
import { cli } from "./server/lib.mjs";
cli(process.argv.slice(2));
