import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

const hc = readFileSync('scripts/health-check.mjs', 'utf8');
const migrations = readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort()
  .map((f) => readFileSync(`supabase/migrations/${f}`, 'utf8')).join('\n');

// Does the table have the column? Its CREATE TABLE block, or an ALTER TABLE on it that adds the column.
function tableHasColumn(table: string, column: string): boolean {
  const create = new RegExp(`CREATE TABLE (?:IF NOT EXISTS )?public\\.${table} \\(([\\s\\S]*?)\\n\\);`).exec(migrations);
  if (create && new RegExp(`^\\s+${column}\\s`, 'm').test(create[1])) return true;
  const alter = new RegExp(`ALTER TABLE public\\.${table}\\s+ADD COLUMN (?:IF NOT EXISTS )?${column}\\b`);
  return alter.test(migrations);
}

describe('the health check reads only columns that exist', () => {
  // Every .from('table').select('cols') the health check makes (not counts with '*').
  const reads = [...hc.matchAll(/\.from\('(\w+)'\)\s*\.select\('([^']*)'/g)]
    .map((m) => ({ table: m[1], cols: m[2].split(',').map((c) => c.trim()).filter((c) => c && c !== '*') }))
    .filter((r) => r.cols.length > 0);

  it('the health check makes reads (the scan is not empty)', () => {
    expect(reads.length).toBeGreaterThan(5);
  });

  it('every selected column exists in the migrations for its table', () => {
    const missing: string[] = [];
    for (const { table, cols } of reads) for (const c of cols) if (!tableHasColumn(table, c)) missing.push(`${table}.${c}`);
    expect(missing).toEqual([]);
  });

  it('the new-sets check reads created_at, the column sets has', () => {
    expect(hc).toContain(".from('sets').select('created_at')");
    expect(hc).not.toContain(".from('sets').select('published_at')");
    expect(tableHasColumn('sets', 'created_at')).toBe(true);
    expect(tableHasColumn('sets', 'published_at')).toBe(false);
  });

  it('the named columns of the stores and store_prices reads exist', () => {
    expect(tableHasColumn('stores', 'display_enabled')).toBe(true);
    expect(tableHasColumn('store_prices', 'scraped_at')).toBe(true);
    expect(tableHasColumn('store_prices', 'price_inr')).toBe(true);
  });
});

describe('the priced-row check: the site\'s own bound, enabled shops, unknown never mails "current again"', () => {
  it('the bound in the health check is the site\'s 48 hours (price-freshness.ts)', () => {
    const pf = readFileSync('src/lib/price-freshness.ts', 'utf8');
    expect(pf).toMatch(/export const PRICE_BOUND_HOURS = 48;/);
    expect(hc).toMatch(/const PRICED_ROW_BOUND_HOURS = 48;/);
  });
  it('the count is for enabled shops only', () => {
    const block = hc.slice(hc.indexOf('// ── Check 2d:'), hc.indexOf('// ── Check 3: RADAR'));
    expect(block).toContain(".eq('display_enabled', true)");
    expect(block).toContain('.in(\'store_id\', enabledIds)');
  });
  it('an unknown count is a failed check: no causeAlert call on that branch', () => {
    const block = hc.slice(hc.indexOf('// ── Check 2d:'), hc.indexOf('// ── Check 3: RADAR'));
    const unknown = block.slice(block.indexOf("if (share.state === 'unknown')"), block.indexOf('} else {'));
    expect(unknown).toContain("priced-share-check-error");
    expect(unknown).not.toContain('causeAlert');
    expect(unknown).not.toContain('current again');
  });
});
