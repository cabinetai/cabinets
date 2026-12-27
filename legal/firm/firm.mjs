#!/usr/bin/env node
// The Legal Assistant's door into the desk. The code is in firm/server/, shared with the page's server.
import { cli } from "./server/lib.mjs";
cli(process.argv.slice(2));
