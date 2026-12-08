#!/usr/bin/env node
// The Idea Keeper's door into the ideas. The code is in ideas/server/, shared with the page's server.
import { cli } from "./server/lib.mjs";
cli(process.argv.slice(2));
