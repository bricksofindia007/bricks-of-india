import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { CORRECTED_SERIES } from '../scripts/lib/cmf-corrected.mjs';

const sync = fs.readFileSync('scripts/lib/cmf-series.mjs', 'utf8') + fs.readFileSync('scripts/sync-cmf-figures.mjs', 'utf8');
const SERIES = ['71046', '71047', '71048', '71049', '71050'];

describe('series 26, 27 and the 2025 series', () => {
  it('the corrected names and the sync list carry the same name and year', () => {
    for (const base of SERIES) {
      const name = (CORRECTED_SERIES as Record<string, string>)[base];
      expect(name, base).toBeTruthy();
      expect(sync, base).toContain(`name: '${name}'`);
    }
  });
  it('the figure filter drops packs and boxes by whole word, so a figure with pack in its name stays', () => {
    expect(sync).toContain('\\b(sealed|box|pack|complete|random|all sets)\\b');
    expect(/\b(sealed|box|pack|complete|random)\b/i.test('Wolfpack Beastmaster')).toBe(false);
    expect(/\b(sealed|box|pack|complete|random)\b/i.test('Series 27 - Random Box')).toBe(true);
  });
  it('the data file holds sixty figures in the five series', () => {
    const f = fs.readdirSync('supabase/data-fixes').find((n) => /^\d+-cmf-series-26-27-2025\.sql$/.test(n));
    expect(f).toBeTruthy();
    const rows = fs.readFileSync(`supabase/data-fixes/${f}`, 'utf8').match(/^  \('71(046|047|048|049|050)-\d+'/gm) ?? [];
    expect(rows.length).toBe(60);
  });
});
