import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { tabLabel, shortLabel } from '@/lib/cmf-labels';
import { RAW_THEME_MAP } from '@/lib/themeMapping';

// The four collection names from 25 Dec 2026, and the labels the Minifig HQ and CMF tracker pages show for each.
describe('the four new series names show as they are', () => {
  it.each([
    ['Animals Series 28', 2026, 'Animals Series 28 (2026)'],
    ['Series 29', 2026, 'Series 29 (2026)'],
    ['Shrek Series', 2026, 'Shrek Series (2026)'],
    ['Series 30', 2027, 'Series 30 (2027)'],
  ])('%s (%i) shows as %s', (theme, year, label) => {
    expect(tabLabel({ theme, year })).toBe(label);
  });
  it('the old names still shorten for stored rows', () => {
    expect(shortLabel('Series 28 Minifigures')).toBe('Series 28');
    expect(tabLabel({ theme: 'Series 29 Minifigures', year: 2026 })).toBe('Series 29 (2026)');
    expect(shortLabel('Collectible Minifigures')).toBe('Classic');
  });
  it('the mapping knows all four new names and keeps the old ones', () => {
    for (const k of ['Animals Series 28', 'Series 29', 'Shrek Series', 'Series 30', 'Series 28 Minifigures', 'Series 29 Minifigures']) {
      expect(Object.prototype.hasOwnProperty.call(RAW_THEME_MAP, k)).toBe(true);
    }
  });
  it('the pages use the shared label and keep no local copy', () => {
    for (const f of ['src/app/minifig-hq/MinifigHq.tsx', 'src/app/lab/cmf-tracker/CmfTracker.tsx']) {
      const s = readFileSync(f, 'utf8');
      expect(s).toContain("import { tabLabel } from '@/lib/cmf-labels';");
      expect(s).not.toContain('function shortLabel');
    }
  });
  it('the collector list: 71053 is 2026, 71054 is 2027 and carries the new name', () => {
    const s = readFileSync('scripts/sync-cmf-figures.mjs', 'utf8');
    expect(s).toContain("{ base: '71053', name: 'Shrek Series', year: 2026 }");
    expect(s).toContain("{ base: '71054', name: 'Series 30', year: 2027 }");
  });
});
