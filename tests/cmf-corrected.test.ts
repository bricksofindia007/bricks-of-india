import { describe, it, expect } from 'vitest';
import { protectCorrected, CORRECTED_SERIES } from '../scripts/lib/cmf-corrected.mjs';

const row = (series_set_number: string, series_name: string, extra: Record<string, unknown> = {}) => ({
  figure_number: `${series_set_number}-1`, series_set_number, series_name, name: 'Figure', year: 2026, ...extra,
});

describe('the minifigure sync does not overwrite a corrected row', () => {
  it('a sync that writes another series name for 71052 is put back to the corrected name', () => {
    const out = protectCorrected([row('71052', 'Series 28 Minifigures')]);
    expect(out[0].series_name).toBe('Series 29');
  });
  it('the three corrected names and 71054 come out as corrected', () => {
    const out = protectCorrected(['71051', '71052', '71053', '71054'].map((n: string) => row(n, 'wrong')));
    expect(out.map((r: { series_name: string }) => r.series_name)).toEqual(['Animals Series 28', 'Series 29', 'Shrek Series', 'Series 30']);
  });
  it('no row carries a price, whatever the sync brings', () => {
    const out = protectCorrected([row('71052', 'Series 29', { price_inr: 1596, lego_mrp_inr: 1 })]);
    expect(out[0]).not.toHaveProperty('price_inr');
    expect(out[0]).not.toHaveProperty('lego_mrp_inr');
  });
  it('a series that is not corrected keeps the name the sync wrote', () => {
    const out = protectCorrected([row('71048', 'Series 27 Minifigures')]);
    expect(out[0].series_name).toBe('Series 27 Minifigures');
  });
  it('the list holds the approved names', () => {
    expect(CORRECTED_SERIES).toEqual({ '71046': 'Series 26 Minifigures', '71047': 'Dungeons & Dragons', '71048': 'Series 27 Minifigures', '71049': 'F1 Collectible Race Cars', '71050': 'Spider-Man: Across the Spider-Verse', '71051': 'Animals Series 28', '71052': 'Series 29', '71053': 'Shrek Series', '71054': 'Series 30' });
  });
});
