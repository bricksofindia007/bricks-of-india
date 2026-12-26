import { describe, it, expect } from 'vitest';
import { seriesThemes, baseFromSets, unlistedLines } from '../scripts/lib/cmf-catalogue-series.mjs';

describe('catalogue series check', () => {
  it('takes the series themes under the collectible minifigures theme', () => {
    const themes = [
      { id: 535, name: 'Collectible Minifigures', parent_id: null },
      { id: 536, name: 'Series 1 Minifigures', parent_id: 535 },
      { id: 557, name: 'DFB Minifigures', parent_id: 535 },
      { id: 52, name: 'City', parent_id: null },
    ];
    expect(seriesThemes(themes)).toEqual([{ id: 536, name: 'Series 1 Minifigures' }, { id: 557, name: 'DFB Minifigures' }]);
  });
  it('takes the base of a series from its sets, the most common prefix', () => {
    expect(baseFromSets([{ set_num: '71046-1' }, { set_num: '71046-2' }, { set_num: '99999-1' }])).toBe('71046');
    expect(baseFromSets([])).toBeNull();
  });
  it('reports a catalogue series the list does not name, and only that one', () => {
    const lines = unlistedLines([{ base: '71046', name: 'Series 26' }, { base: '99001', name: 'Series 99 Minifigures' }], new Set(['71046']));
    expect(lines).toEqual(['cmf coverage: CATALOGUE HAS Series 99 Minifigures (99001): not in the series list']);
  });
  it('prints nothing when every catalogue series is listed', () => {
    expect(unlistedLines([{ base: '71046', name: 'Series 26' }], new Set(['71046']))).toEqual([]);
  });
});
