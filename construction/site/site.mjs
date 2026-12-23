#!/usr/bin/env node
// The agents' door into the site helpers. The code is in site/server/, shared with the page's server.
import { cli } from "./server/lib.mjs";
cli(process.argv.slice(2));
