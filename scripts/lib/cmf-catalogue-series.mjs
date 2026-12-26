// Series the catalogue holds that the shared list does not name. Pure: the caller passes the fetched themes and sets.
export const COLLECTIBLE_MINIFIGURES_THEME_ID = 535;

/** The series themes: the children of the collectible minifigures theme. */
export function seriesThemes(themes, parentId = COLLECTIBLE_MINIFIGURES_THEME_ID) {
  return themes.filter((t) => t.parent_id === parentId).map((t) => ({ id: t.id, name: t.name }));
}

/** Base set number of a series from the sets of its theme: the most common prefix among the sets. */
export function baseFromSets(sets) {
  const counts = new Map();
  for (const s of sets) {
    const m = /^(\d+)-\d+$/.exec(s.set_num ?? '');
    if (m) counts.set(m[1], (counts.get(m[1]) ?? 0) + 1);
  }
  let best = null;
  for (const [base, n] of counts) if (best === null || n > best[1]) best = [base, n];
  return best ? best[0] : null;
}

/** One line per catalogue series whose base our list does not name. Empty when every catalogue series is listed. */
export function unlistedLines(catalogueSeries, listedBases) {
  return catalogueSeries
    .filter((s) => s.base && !listedBases.has(s.base))
    .map((s) => `cmf coverage: CATALOGUE HAS ${s.name} (${s.base}): not in the series list`);
}
