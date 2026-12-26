import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

const file = fs.readdirSync('supabase/data-fixes').find((n) => /^\d+-cmf-series-second-file\.sql$/.test(n));
const sync = fs.readFileSync('scripts/sync-cmf-figures.mjs', 'utf8');
const list = fs.readFileSync('scripts/lib/cmf-series.mjs', 'utf8');
const statements = (text: string) => text.split(/\r?\n/).filter((l) => !l.startsWith('--')).join('\n');

describe('second figure data file', () => {
  it('has the file and its rollback', () => {
    expect(file).toBeTruthy();
    expect(fs.existsSync(`docs/data-fix-rollbacks/${file!.replace('.sql', '-rollback.sql')}`)).toBe(true);
  });
  it('writes four hundred and twenty-one figures and never writes a price', () => {
    const rows = fs.readFileSync(`supabase/data-fixes/${file}`, 'utf8').match(/^  \('[^']+', '[^']+', '/gm) ?? [];
    expect(rows.length).toBe(421);
    expect(statements(fs.readFileSync(`supabase/data-fixes/${file}`, 'utf8'))).not.toMatch(/price/i);
  });
  it('removes only row 8803-18, by figure number and name', () => {
    expect(statements(fs.readFileSync(`supabase/data-fixes/${file}`, 'utf8'))).toContain("DELETE FROM public.cmf_figures WHERE figure_number = '8803-18' AND name = '4614581-1';");
  });
  it('the sync drops set rows such as All Sets, and keeps figures with pack or box inside a word', () => {
    expect(sync).toContain('all sets');
    expect(sync).toContain("!/^\\d+-\\d+$/.test(s.name)");
    expect(sync).toContain('\\b(sealed|box|pack|complete|random|all sets)\\b');
  });
  it('the sync list carries the corrected years for the six series', () => {
    expect(list).toContain("{ base: '8684', name: 'Series 2 Minifigures', year: 2010 }");
    expect(list).toContain("{ base: '8805', name: 'Series 5 Minifigures', year: 2011 }");
    expect(list).toContain("{ base: '71002', name: 'Series 11 Minifigures', year: 2013 }");
  });
});
