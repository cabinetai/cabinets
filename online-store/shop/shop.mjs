#!/usr/bin/env node
// The agent's door into the Online Store helper (shop/server/lib.mjs), shared with the page's own server.
import { cli } from "./server/lib.mjs";
cli(process.argv.slice(2));
