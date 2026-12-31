// Shared helpers for the Launch Supporters scripts: where the cabinet is, what the person
// told it in setup.md, the scoring rules in scripts/rules.json, and small text helpers.
// Plain node, no dependencies.

import { readFileSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The cabinet root: --root <dir>, then LAUNCH_CRM_ROOT, then the folder above scripts/. */
export function cabinetRoot(argv = process.argv.slice(2)) {
  const i = argv.indexOf("--root");
  if (i >= 0 && argv[i + 1]) return resolve(argv[i + 1]);
  if (process.env.LAUNCH_CRM_ROOT) return resolve(process.env.LAUNCH_CRM_ROOT);
  return join(dirname(fileURLToPath(import.meta.url)), "..");
}

/**
 * The answers in setup.md: every line `**Label:** answer`, keyed by the label in lower case.
 * An answer still in brackets, like "(not set yet, for example: ...)", is not an answer.
 */
export function readSetup(root) {
  let text = "";
  try {
    text = readFileSync(join(root, "setup.md"), "utf8");
  } catch {
    return {};
  }
  const out = {};
  for (const line of text.split("\n")) {
    const m = line.match(/^\*\*([^*]+?):\*\*\s*(.*)$/);
    if (!m) continue;
    const value = m[2].trim();
    if (!value || value.startsWith("(")) continue;
    out[m[1].trim().toLowerCase()] = value;
  }
  return out;
}

/** A comma-separated answer as a list, each item trimmed, a leading @ removed. */
function listOf(value) {
  return String(value ?? "")
    .split(",")
    .map((item) => item.trim().replace(/^@/, ""))
    .filter(Boolean);
}

/** A dollar answer like "$3" or "3 dollars" as a number, or null. */
function dollarsOf(value) {
  const m = String(value ?? "").match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

/**
 * Everything the scripts need: the scoring rules from scripts/rules.json, with the
 * person's own answers from setup.md on top.
 */
export function loadConfig(root) {
  let rules = {};
  try {
    rules = JSON.parse(readFileSync(join(root, "scripts", "rules.json"), "utf8"));
  } catch {
    rules = {};
  }
  const setup = readSetup(root);
  const cap = dollarsOf(setup["most to spend on x per run"]);
  return {
    ...rules,
    setup,
    match: { terms: listOf(setup["words that mark a post as about it"]) },
    ignore: { handles: listOf(setup["accounts to leave out"]) },
    x: { ...(rules.x ?? {}), ...(cap !== null ? { maxDollarsPerRun: cap } : {}) },
  };
}

export function argValue(argv, name) {
  const i = argv.indexOf(name);
  return i >= 0 ? (argv[i + 1] ?? null) : null;
}

/** One line, no control characters, at most `max` characters. */
export function oneLine(value, max = 500) {
  const text = String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const chars = [...text];
  return chars.length > max ? chars.slice(0, max - 1).join("") + "…" : text;
}

/** Lower-case words and digits joined by dashes. */
export function slugify(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/**
 * True when `text` contains `term` as a whole word (letters and digits around it do
 * not count), so "ai" matches "AI tools" but not "said". A term with no letters or
 * digits (like "?") matches anywhere.
 */
export function hasTerm(text, term) {
  const hay = String(text ?? "").toLowerCase();
  const needle = String(term ?? "").toLowerCase();
  if (!needle) return false;
  if (!/[a-z0-9]/.test(needle)) return hay.includes(needle);
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`).test(hay);
}

export function hasAny(text, terms) {
  return (terms ?? []).some((term) => hasTerm(text, term));
}
