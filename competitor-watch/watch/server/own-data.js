/* Keep the owner's records when an older installation contains both examples and live work. */
function ownWatch(data, example) {
  const tagged = value => typeof value === "string" && /\[DEMO\]/i.test(value);
  const competitors = (data.competitors || []).filter(c => !tagged(c.name));
  const demoIds = new Set((data.competitors || []).filter(c => tagged(c.name)).map(c => c.id));
  const suggestions = (data.suggestions || []).filter(s => !tagged(s.name));
  if (!demoIds.size && suggestions.length === (data.suggestions || []).length && !tagged(data.business?.name)) return null;
  const keep = row => !demoIds.has(row.competitor);
  const entries = (dict, allowed) => Object.fromEntries(Object.entries(dict || {}).filter(([key]) => allowed(key)));
  const live = rows => (rows || []).map(row => {
    const theirs = entries(row.theirs, id => !demoIds.has(id));
    const mine = row.mine && !tagged(row.mine.by) ? row.mine : null;
    if (!mine && !Object.keys(theirs).length && (!row.addedBy || tagged(row.addedBy))) return null;
    const result = { ...row, theirs };
    if (!mine) delete result.mine;
    return result;
  }).filter(Boolean);
  const prices = live(data.prices), facts = live(data.facts);
  const examples = new Set((example.briefings || []).map(b => b.headline));
  const numbers = {};
  for (const [key, row] of Object.entries(data.numbers || {})) {
    const theirs = entries(row.theirs, id => !demoIds.has(id)), mine = row.mine && !tagged(row.mine.by) ? row.mine : null;
    if (mine || Object.keys(theirs).length) numbers[key] = mine ? { theirs, mine } : { theirs };
  }
  const own = { ...data, numbers, business: tagged(data.business?.name) ? null : data.business,
    intake: tagged(data.intake?.by) ? null : data.intake, competitors, suggestions, prices, facts,
    files: (data.files || []).filter(f => !tagged(f.by)),
    checks: (data.checks || []).filter(keep), changes: (data.changes || []).filter(keep), news: (data.news || []).filter(keep),
    reviews: entries(data.reviews, id => !demoIds.has(id) && !(id === "you" && tagged(data.business?.name))), last: entries(data.last, key => !demoIds.has(key.split("/")[0]) && !(key === "you/reviews" && tagged(data.business?.name))),
    briefings: (data.briefings || []).filter(b => !examples.has(b.headline)) };
  delete own.totals; delete own.sample;
  return own;
}
if (typeof module !== "undefined") module.exports = ownWatch;
