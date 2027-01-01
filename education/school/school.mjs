#!/usr/bin/env node
// The Study Buddy's door into the study helpers. The code is in school/server/, shared with the page's server.
import { cli } from "./server/lib.mjs";
cli(process.argv.slice(2));
