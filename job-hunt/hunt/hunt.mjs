#!/usr/bin/env node
// The Job Coach's door into the job hunt. The code is in hunt/server/, shared with the page's server.
import { cli } from "./server/lib.mjs";
cli(process.argv.slice(2));
