#!/usr/bin/env node
// The Training Partner's door into the week. The code is in health/server/, shared with the page's server.
import { cli } from "./server/lib.mjs";
await cli(process.argv.slice(2));
