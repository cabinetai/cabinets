#!/usr/bin/env node
// The Numbers Analyst's door into the numbers. The code is in numbers/server/, shared with the page's server.
import { cli } from "./server/lib.mjs";
cli(process.argv.slice(2));
