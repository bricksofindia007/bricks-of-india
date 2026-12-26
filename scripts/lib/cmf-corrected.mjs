// The series names that have been corrected by hand (a database fix). A sync may not write a different name over them,
// and it never writes a price: prices live on the sets rows, which this sync does not touch.
export const CORRECTED_SERIES = {
  '71046': 'Series 26 Minifigures',
  '71047': 'Dungeons & Dragons',
  '71048': 'Series 27 Minifigures',
  '71049': 'F1 Collectible Race Cars',
  '71050': 'Spider-Man: Across the Spider-Verse',
  '71051': 'Animals Series 28',
  '71052': 'Series 29',
  '71053': 'Shrek Series',
  '71054': 'Series 30',
};

/**
 * Pure. Returns the figure rows with the corrected series name put back wherever a sync would write another one. A figure
 * of a series not in the list is returned as it is. Price fields are removed from every row.
 */
export function protectCorrected(figures, corrected = CORRECTED_SERIES) {
  return figures.map((f) => {
    const { price_inr, lego_mrp_inr, ...rest } = f;
    const fixed = corrected[rest.series_set_number];
    return fixed ? { ...rest, series_name: fixed } : rest;
  });
}
