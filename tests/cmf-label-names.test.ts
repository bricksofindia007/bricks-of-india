// The tab label of every CMF series name in the collector list. Only the " Minifigures" ending may go; no other word changes.
import { describe, it, expect } from 'vitest';
import { shortLabel, tabLabel } from '@/lib/cmf-labels';
import { CMF_SERIES } from '../scripts/lib/cmf-series.mjs';

// The names come from the shared series list that the sync and the coverage check both read (on main since #1261).
const NAMES = CMF_SERIES.map((s) => s.name);
const ENDING = ' Minifigures';

describe('tab labels of the collector list', () => {
  it('reads every series name from the list', () => {
    expect(NAMES.length).toBeGreaterThanOrEqual(52);
  });

  it('the " Minifigures" ending is the only thing removed', () => {
    for (const name of NAMES) {
      const label = shortLabel(name);
      if (name.endsWith(ENDING)) {
        expect(label + ENDING).toBe(name);
      } else {
        expect(label).toBe(name);
      }
    }
  });

  it('only names ending in " Minifigures" change at all', () => {
    const changed = NAMES.filter((n) => shortLabel(n) !== n);
    expect(changed.every((n) => n.endsWith(ENDING))).toBe(true);
    expect(changed.length).toBe(NAMES.filter((n) => n.endsWith(ENDING)).length);
  });

  it('the race cars keep their word: F1 Collectible Race Cars', () => {
    expect(NAMES).toContain('F1 Collectible Race Cars');
    expect(shortLabel('F1 Collectible Race Cars')).toBe('F1 Collectible Race Cars');
    expect(tabLabel({ theme: 'F1 Collectible Race Cars', year: 2025 })).toBe('F1 Collectible Race Cars (2025)');
  });

  it('the whole old name "Collectible Minifigures" still shows as Classic', () => {
    expect(shortLabel('Collectible Minifigures')).toBe('Classic');
  });

  it('a name that only contains the word Collectible in the middle is not touched', () => {
    expect(shortLabel('Collectible Minifigures Set')).toBe('Collectible Minifigures Set');
    expect(shortLabel('Some Collectible Minifigures')).toBe('Some Collectible');
  });
});
