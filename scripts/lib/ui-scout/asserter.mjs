/** Evaluate independent evidence strings from one observation. */
export function assertObservation({ evidence, complete }, step) {
  const normalize = value => {
    const text = value.replace(/\s+/gu, ' ').trim();
    return step.caseInsensitive ? text.toLowerCase() : text;
  };
  const sources = evidence.map(normalize);
  let incomplete = false;
  for (const [field, positive] of [['expectContains', true], ['expectNotContains', false]]) {
    for (const term of step[field] ?? []) {
      const needle = normalize(term);
      const found = sources.some(text => step.match === 'exact' ? text === needle : text.includes(needle));
      if (!found && !complete) incomplete = true;
      else if (found !== positive) return 'ASSERTION_FAILED';
    }
  }
  return incomplete ? 'OBSERVATION_INCONCLUSIVE' : 'PASS';
}
