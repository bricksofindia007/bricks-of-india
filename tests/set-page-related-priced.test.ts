// The related sets on a set page: the next four PRICED, listed sets of the theme in set-number order, in a circle.
// The database function is checked as text (the migration changes only the related block); the rule itself is checked on
// a small sample with the same ordering the SQL uses (20-character zero-padded set numbers).
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const MIG = '20261226230000_set_page_data_priced_related.sql';
const migration = read(`supabase/migrations/${MIG}`);
const rollback = read(`supabase/rollbacks/20261226230000_set_page_data_priced_related.rollback.sql`);
const previous = read('supabase/migrations/20261222110000_set_page_data_enabled_stores.sql');

const relBlock = (sql: string) => sql.slice(sql.indexOf('  rel AS ('), sql.indexOf('  pat AS ('));

describe('the database function', () => {
  it('is the newest migration in the folder and sits after the live definition', () => {
    const names = readdirSync(join(root, 'supabase/migrations')).filter((f) => f.endsWith('.sql')).sort();
    expect(names[names.length - 1]).toBe(MIG);
  });
  it('the related block takes only priced, listed sets, in set-number order, from this set, four at most', () => {
    const rel = relBlock(migration);
    expect(rel).toContain("COALESCE(r.index_tier, '') <> 'tier3'");
    expect(rel).toContain('NOT COALESCE(r.noindex_override, false)');
    expect(rel).toContain('sp.price_inr > 0');
    expect(rel).toContain('st.display_enabled');
    expect(rel).toContain('v.best_price_inr > 0');
    expect(rel).toContain("lpad(r.set_number, 20, '0') > lpad(s.set_number, 20, '0')) DESC");
    expect(rel).toContain('LIMIT 4');
    expect(rel).not.toContain('ORDER BY r.year DESC');
  });
  it('only the related block changes: every other part of the live definition is the same text', () => {
    const live = previous.slice(previous.indexOf('CREATE OR REPLACE FUNCTION'));
    const draft = migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION'));
    expect(draft.replace(relBlock(draft), '')).toBe(live.replace(relBlock(live), ''));
  });
  it('the rollback restores the four-newest definition exactly', () => {
    const live = previous.slice(previous.indexOf('CREATE OR REPLACE FUNCTION'));
    expect(rollback.slice(rollback.indexOf('CREATE OR REPLACE FUNCTION'))).toBe(live);
  });
  it('the facts copy has a new name, because its related list changes shape in meaning', () => {
    expect(read('src/lib/set-facts-copy.ts')).toContain("copyName(['set_facts_v2']");
  });
});

// The rule, as the SQL states it: candidates are priced, listed sets of the theme except this one; take those after this
// set's number, then wrap to the start; four at most.
type Row = { set_number: string; theme: string; priced: boolean; listed?: boolean };
const pad = (n: string) => n.padStart(20, '0');
function related(setNumber: string, rows: Row[]): string[] {
  const me = rows.find((r) => r.set_number === setNumber);
  if (!me) return [];
  const cands = rows
    .filter((r) => r.theme === me.theme && r.set_number !== setNumber && r.priced && r.listed !== false)
    .sort((a, b) => (pad(a.set_number) < pad(b.set_number) ? -1 : pad(a.set_number) > pad(b.set_number) ? 1 : 0));
  const after = cands.filter((r) => pad(r.set_number) > pad(setNumber));
  const before = cands.filter((r) => pad(r.set_number) < pad(setNumber));
  return [...after, ...before].slice(0, 4).map((r) => r.set_number);
}

const sample: Row[] = [
  { set_number: '10001', theme: 'Icons', priced: true },
  { set_number: '10002', theme: 'Icons', priced: true },
  { set_number: '10009', theme: 'Icons', priced: false },
  { set_number: '10010', theme: 'Icons', priced: true },
  { set_number: '10011', theme: 'Icons', priced: true },
  { set_number: '10012', theme: 'Icons', priced: true },
  { set_number: '10013', theme: 'Icons', priced: true },
  { set_number: '10014', theme: 'Icons', priced: true, listed: false },
  { set_number: '20001', theme: 'Ninjago', priced: true },
  { set_number: '20002', theme: 'Ninjago', priced: false },
];

describe('the rule on a sample', () => {
  it('a priced set of a theme with five or more gets four links out, in a circle', () => {
    expect(related('10010', sample)).toEqual(['10011', '10012', '10013', '10001']);
    expect(related('10013', sample)).toEqual(['10001', '10002', '10010', '10011']);
  });
  it('an unpriced set gets the four priced sets that follow its number', () => {
    expect(related('10009', sample)).toEqual(['10010', '10011', '10012', '10013']);
  });
  it('a set in a theme with fewer than five priced sets shows what it has', () => {
    expect(related('20001', sample)).toEqual([]);
    expect(related('10002', sample.filter((r) => r.theme === 'Icons' && r.set_number !== '10010'))).toEqual(['10011', '10012', '10013', '10001']);
  });
  it('an unlisted set is never a link, and a set never links to itself', () => {
    const out = related('10001', sample);
    expect(out).not.toContain('10014');
    expect(out).not.toContain('10001');
  });
  it('every priced set of a theme with five or more gets four links in', () => {
    const priced = sample.filter((r) => r.theme === 'Icons' && r.priced && r.listed !== false).map((r) => r.set_number);
    const inCount = new Map(priced.map((n) => [n, 0]));
    for (const n of priced) for (const t of related(n, sample)) inCount.set(t, (inCount.get(t) ?? 0) + 1);
    for (const n of priced) expect(inCount.get(n)).toBe(4);
  });
});
