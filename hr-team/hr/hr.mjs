#!/usr/bin/env node
// The HR Partner's door into the desk. The code is in hr/server/, shared with the page's server.
import { cli } from "./server/lib.mjs";
cli(process.argv.slice(2));
