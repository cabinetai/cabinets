#!/usr/bin/env node
// The Ops Coordinator's door into the desk. The code is in ops/server/, shared with the page's server.
import { cli } from "./server/lib.mjs";
cli(process.argv.slice(2));
