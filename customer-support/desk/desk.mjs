#!/usr/bin/env node
// The agents' door into Customer support. The code lives in desk/server/ (lib.mjs, cli.mjs and one routes file per
// part), shared with the page's own server. Run `node desk/desk.mjs help` for the commands.
import { cli } from "./server/cli.mjs";
cli(process.argv.slice(2));
