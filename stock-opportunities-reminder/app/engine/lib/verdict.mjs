// What a setup's record allows, in one word, so the Scout does not have to weigh the
// numbers itself. A record is a slice of setups.json: a setup overall, or under one stance
// of the market. It is judged beside the yardstick's record for the same slice.
//
// The record is small and leans one way: about 14 months of about 100 companies picked in
// November 2026 because they are large now, so the ones that shrank or failed are missing.
// It can rule a setup out, never in. A setup `fails` once it has MIN_CLOSED finished calls
// and an average result under the yardstick's: a reason to act that did worse than no
// reason is not worth acting on. Every other setup is `unproven`: not ruled out, and no more.
const MIN_CLOSED = 30;

/** `fails` or `unproven`, for one slice `own` beside the yardstick's slice `base` (both as `tally` counts them). */
export function verdictOf(own, base) {
  if (own.closed < MIN_CLOSED || base.avgR == null) return "unproven";
  // Both averages are kept to two decimals, so the difference is taken in hundredths.
  return Math.round((own.avgR - base.avgR) * 100) < 0 ? "fails" : "unproven";
}

/**
 * The verdict a call of `setup` is judged by when the market's stance is `stance`: that
 * stance's own when it has failed, the setup's overall when the stance's is unproven
 * (or `stance` is not known). `record` is setups.json. Carries the numbers behind it:
 * `{ verdict, verdictFrom: "stance" | "overall", closed, avgR, anyAvgR }`. Null for a name
 * that is not a setup.
 */
export function verdictFor(record, setup, stance) {
  // A model writes the name, so only an own key counts: "constructor" is on every object.
  if (!Object.hasOwn(record.setups, setup)) return null;
  const own = record.setups[setup];
  const at = own.byStance[stance];
  const [slice, base, verdictFrom] = at && at.verdict !== "unproven" ? [at, record.any.byStance[stance], "stance"] : [own, record.any, "overall"];
  return { verdict: slice.verdict, verdictFrom, closed: slice.closed, avgR: slice.avgR, anyAvgR: base.avgR };
}
