#!/usr/bin/env node
// The agents' door into the product helpers. The code is in product/server/, shared with the page's server.
import { cli } from "./server/lib.mjs";
cli(process.argv.slice(2));
