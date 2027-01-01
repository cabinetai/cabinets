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
export const unitOf = (s) => [...new Set(String(s || "").toLowerCase().replace(/monthly/g, "month").replace(/yearly|annually|annual/g, "year").replace(/\b(users?|employees?|agents?|teammates?|members?|person|people|seats)\b/g, "seat").match(/[\p{L}\p{N}]+/gu) || [])].filter((w) => !/^(a|an|per|each|every|the|for|of|and|one)$/.test(w)).sort().join(" ");
// What a price is for stays short, "a month". The rest of it ("up to 10k pageviews") belongs to that one price, never to the whole row.
export function tidyPrices(rows) {
  const cut = (per) => { const m = /^(.*?)(?:,\s+|\s+\(|\s+(?=for (?:up to )?\d))(.+?)\)?$/.exec(per || ""); return m && m[1] ? [m[1], m[2].replace(/^for /, "")] : [per, ""]; };
  for (const row of rows || []) {
    const [unit, rest] = cut(row.per); if (rest) row.per = unit;
    for (const c of [row.mine, ...Object.values(row.theirs || {})]) {
      if (!c) continue; const [own, more] = c.per ? cut(c.per) : ["", c.heard ? "" : rest];
      if (c.per) { if (row.per && unitOf(own) === unitOf(row.per)) delete c.per; else c.per = own; }
      if (more && !String(c.seats || "").toLowerCase().includes(more.toLowerCase())) c.seats = [more[0].toUpperCase() + more.slice(1), c.seats].filter(Boolean).join(". ");
    }
  }
  return rows;
}
