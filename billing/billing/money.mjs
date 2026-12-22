#!/usr/bin/env node
// The agents' door into the helper: invoices, payments, reminders, invoices for a job, bills, receipts and profit.
// The code is in billing/server/ (money-lib.mjs, invoice-lib.mjs, spend-lib.mjs), shared with the page's own server.
import { cli } from "./server/invoice-lib.mjs";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import ownedLedger from "./owned-ledger.js";
import { dataDir, build, commit } from "./server/money-lib.mjs";

if (process.argv[2] === "prepare-owned") {
  const file = path.join(dataDir, "latest.json");
  if (fs.existsSync(file)) {
    const saved = fs.readFileSync(file), ledger = JSON.parse(saved);
    if (ownedLedger(ledger)) {
      const example = JSON.parse(fs.readFileSync(path.join(dataDir, "EXAMPLE-latest.json"), "utf8"));
      const owned = ownedLedger(ledger, example);
      const { l, problems } = build(owned);
      if (problems.length) throw Error(problems.join("\n"));
      const archive = path.join(dataDir, ".work");
      fs.mkdirSync(archive, { recursive: true });
      const backup = path.join(archive, "before-example-separation-" + createHash("sha256").update(saved).digest("hex") + ".json");
      if (!fs.existsSync(backup)) fs.writeFileSync(backup, saved, {flag: "wx", mode: 0o600});
      if (!fs.readFileSync(file).equals(saved)) throw Error("The ledger changed during import. Run prepare-owned again.");
      commit(l);
    }
  }
} else cli(process.argv.slice(2));
