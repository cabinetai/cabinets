// How a price is read, for the helper and for the page (the page's build pastes this file in, so both read alike).
// "$79", "79 €", "£1,299.00 a month", "1.299,00 €", "$0.005", "$1.2k", "120 kr", "A$69"
const SIGN = "(?:US\\$|[A-Z]{1,2}\\$|\\p{Sc})", CODE = "(?:USD|EUR|GBP|CHF|SEK|NOK|DKK|ILS|CAD|AUD|NZD|JPY|INR|PLN|CZK|HUF|RON|TRY|BRL|MXN|ZAR|SGD|HKD|AED|KRW|CNY)", WORD = "(?:kr|zł|Kč|Ft|lei|Rs|RM|Rp)";
const BEFORE = new RegExp(`(${SIGN}|${CODE}|${WORD})\\.?\\s*$`, "u"), AFTER = new RegExp(`^\\s*(${SIGN}|${CODE}(?![A-Za-z])|${WORD}(?!\\p{L}))`, "u");
export function parsePrice(s) {
  s = String(s || ""); const m = /\d(?:[\d.,\s'’]*\d)?/.exec(s); if (!m) return null;
  let d = m[0].replace(/[\s'’]/g, ""), rest = s.slice(m.index + m[0].length);
  if (/^[1-9]\d{0,2}([.,]\d{3})+$/.test(d) && new Set(d.replace(/\d/g, "")).size === 1) d = d.replace(/[.,]/g, ""); // 1,299 and 1.299.000
  else if (/,\d+$/.test(d) && (!/,\d{3}$/.test(d) || /^0,/.test(d))) d = d.replace(/\./g, "").replace(",", "."); // 1.299,00 and 0,005
  else d = d.replace(/,/g, "");
  const k = /^\s?(k|K|M)(?!\p{L})/u.exec(rest); if (k) rest = rest.slice(k[0].length);
  const v = parseFloat(d) * (k ? (k[1] === "M" ? 1e6 : 1e3) : 1), c = BEFORE.exec(s.slice(0, m.index)) || AFTER.exec(rest), cur = c ? c[1].replace("US$", "$") : "";
  return Number.isFinite(v) ? { v: +v.toFixed(6), cur: { USD: "$", EUR: "€", GBP: "£" }[cur] || cur } : null;
}
// What a price is for, so "a seat each month" and "per user / month" are one thing, and "per 100 answers" is not.
export const unitOf = (s) => [...new Set(String(s || "").toLowerCase().replace(/monthly/g, "month").replace(/yearly|annually|annual/g, "year").replace(/\b(users?|agents?|teammates?|members?|person|people|seats)\b/g, "seat").match(/[\p{L}\p{N}]+/gu) || [])].filter((w) => !/^(a|an|per|each|every|the|for|of|and|one)$/.test(w)).sort().join(" ");
