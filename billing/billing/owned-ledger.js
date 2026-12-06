// Return an owner's records when legacy active data still contains the marked example.
function billingOwnedLedger(ledger, example) {
  const tagged = value => /^\[DEMO\]/.test(value || "");
  const shipped = ledger.example === true;
  const markedBusiness = tagged(ledger.business?.name) || (shipped && ledger.business?.name === example?.business?.name);
  const result = { business: markedBusiness ? {} : ledger.business || {} };
  let marked = shipped || markedBusiness;
  for (const [list, name] of [["invoices", "client"], ["drafts", "client"], ["bills", "vendor"], ["receipts", "vendor"]]) {
    const rows = ledger[list] || [];
    const examples = new Map((shipped ? example?.[list] || [] : []).map(row => [row.id, row]));
    result[list] = rows.filter(row => {
      const match = examples.get(row.id);
      return !tagged(row[name]) && !(match && match[name] === row[name] && match.amount === row.amount);
    });
    marked ||= result[list].length !== rows.length;
  }
  if (!marked) return null;
  // Keep settings changed by the owner. The shipped example identifies the inherited values.
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (markedBusiness) {
    for (const [key, value] of Object.entries(ledger.business)) {
      if (key !== "name" && !same(value, example?.business?.[key])) result.business[key] = value;
    }
  }
  for (const key of ["budgets", "notRecurring"]) {
    if (ledger[key]) result[key] = Object.fromEntries(Object.entries(ledger[key]).filter(([name, value]) =>
      !markedBusiness || !same(value, example?.[key]?.[name])));
  }
  if (ledger.tax && (!markedBusiness || !same(ledger.tax, example?.tax))) result.tax = ledger.tax;
  return result;
}
if (typeof module !== "undefined") module.exports = billingOwnedLedger;
