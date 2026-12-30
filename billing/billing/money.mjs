#!/usr/bin/env node
// The agents' door into the helper: invoices, payments, reminders, finished jobs, bills, receipts and profit.
// The code is in billing/server/, shared with the page's own server.
import { cli } from "./server/cli.mjs";
cli(process.argv.slice(2));
