// Order 31, item 1: a store that is not enabled (display_enabled = false) must not reach a visitor through the
// set-page function or the page reads listed below. Behaviour of the SQL was run in an in-memory Postgres on the
// stub tables (before: the disabled store appears; after: it does not; with every store enabled: identical output).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { keepEnabled } from '../src/lib/store-filter';

const root = join(__dirname, '..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');

describe('keepEnabled', () => {
  const rows = [
    { store_id: 'enabled-a', price: 1 },
    { store_id: 'disabled-x', price: 2 },
    { store_id: null, price: 3 },
  ];
  it('keeps only rows whose store is enabled', () => {
    expect(keepEnabled(rows, new Set(['enabled-a']))).toEqual([{ store_id: 'enabled-a', price: 1 }]);
  });
  it('an empty enabled set (registry read failed) keeps nothing', () => {
    expect(keepEnabled(rows, new Set())).toEqual([]);
  });
});

const fnText = (sql: string) => {
  const i = sql.lastIndexOf('CREATE', sql.indexOf('FUNCTION public.set_page_data('));
  const j = sql.indexOf('\n$$;', i);
  return sql.slice(i, j + 5);
};

describe('set_page_data migration', () => {
  const live = fnText(read('supabase/migrations/20260927140000_baseline.sql'));
  const migration = read('supabase/migrations/20261222110000_set_page_data_enabled_stores.sql');
  const rollback = read('supabase/rollbacks/20261222110000_set_page_data_enabled_stores.rollback.sql');
  const newFn = fnText(migration);

  it('differs from the live definition only by the two store_prices reads, which now join stores', () => {
    const expected = live
      .replace('FROM public.store_prices sp WHERE sp.set_id = p_set_number)', 'FROM public.store_prices sp JOIN public.stores st ON st.id = sp.store_id AND st.display_enabled WHERE sp.set_id = p_set_number)')
      .replace('FROM public.store_prices rp WHERE rp.set_id IN (SELECT set_number FROM rel))', 'FROM public.store_prices rp JOIN public.stores st ON st.id = rp.store_id AND st.display_enabled WHERE rp.set_id IN (SELECT set_number FROM rel))')
      .replace('CREATE FUNCTION public.set_page_data(', 'CREATE OR REPLACE FUNCTION public.set_page_data(');
    expect(newFn).toBe(expected);
  });
  it('the rollback restores the live definition exactly', () => {
    expect(fnText(rollback)).toBe(live.replace('CREATE FUNCTION public.set_page_data(', 'CREATE OR REPLACE FUNCTION public.set_page_data('));
  });
  it('carries its issue header', () => {
    expect(migration.split('\n')[0]).toBe('-- boi:issue 280');
  });
});

// Every page read that reaches a visitor (order 29 item 1 list, plus the Brick-Mas page check).
const READ_SITES = [
  'src/app/sets/page.tsx',
  'src/app/compare/page.tsx',
  'src/app/lab/deals/page.tsx',
  'src/app/lab/price-drops/page.tsx',
  'src/app/lab/retiring-soon/page.tsx',
  'src/app/lab/cmf-tracker/page.tsx',
  'src/app/lab/budget-calculator/page.tsx',
  'src/app/minifig-hq/page.tsx',
  'src/app/sitemap.ts',
  'src/lib/theme-index.ts',
  'src/lib/theme-page-data.ts',
  'src/app/brickmas-bash/page.tsx',
];
describe('visitor price reads keep only enabled stores', () => {
  for (const f of READ_SITES) {
    it(f, () => {
      const s = read(f);
      // brickmas-bash checks its one store directly (enabled.has) and imports no filter (ORDER 35 C1 d).
      if (f !== 'src/app/brickmas-bash/page.tsx') expect(s).toContain("from '@/lib/store-filter'");
      expect(s).toMatch(/(requireEnabledStoreIds|enabledStoreIds)\(\)/);
      expect(s).toMatch(/keepEnabled\(|enabled\.has\(BRICKMAS_STORE_ID\)/);
    });
  }
});
