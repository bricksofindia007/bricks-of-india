// Coverage of the figure list: a series whose year has come must have rows in cmf_figures.
// Pure: the caller passes the series list, the current year and the row counts per base set number.

/** One line per series whose year has come and that has no rows. Empty when every due series has rows. */
export function coverageLines(series, currentYear, countsByBase) {
  const lines = [];
  for (const s of series) {
    if (s.year > currentYear) continue;
    const n = countsByBase.get(s.base) ?? 0;
    if (n === 0) lines.push(`cmf coverage: MISSING ${s.name} (${s.base}, year ${s.year}): no rows in cmf_figures`);
  }
  return lines;
}
