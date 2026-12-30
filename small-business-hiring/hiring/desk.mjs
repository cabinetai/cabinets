#!/usr/bin/env node
// The Hiring Assistant's way into the helper. Run it from the cabinet root: node hiring/desk.mjs
import { cli } from "./server/lib.mjs";
cli(process.argv.slice(2));
