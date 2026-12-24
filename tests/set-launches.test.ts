// The launch helpers (India status) and the migration. The page itself is tested in upcoming-sets.test.ts.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { indiaStatus } from '../src/lib/set-launches';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

describe('migration and seed', () => {
  const mig = read('supabase/migrations/20261222120000_set_launches.sql');
  it('creates the table with the agreed columns and key', () => {
    for (const col of ['set_number  text', 'region      text', 'launch_date date', 'status      text', 'source_url  text', 'checked_at  timestamptz']) {
      expect(mig).toContain(col);
    }
    expect(mig).toMatch(/PRIMARY KEY \(set_number, region\)/);
    expect(mig).toMatch(/CHECK \(region IN \('US', 'IN'\)\)/);
    expect(mig).toMatch(/CHECK \(status IN \('announced', 'confirmed'\)\)/);
  });
  it('turns row security on, adds no client policy, and gives backup_reader the same read policy pattern', () => {
    expect(mig).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(mig).toMatch(/GRANT SELECT ON TABLE public\.set_launches TO service_role;/);
    expect(mig).not.toMatch(/TO anon|TO authenticated|TO public/);
    expect(mig).not.toMatch(/TO (anon|authenticated|public)\b/);
    expect(mig).toMatch(/GRANT SELECT ON TABLE public\.set_launches TO backup_reader/);
    expect(mig).toMatch(/CREATE POLICY "backup_reader read" ON public\.set_launches FOR SELECT TO backup_reader USING \(true\)/);
  });
  it('a row needs a source link', () => {
    expect(mig).toMatch(/source_url  text        NOT NULL CHECK \(length\(btrim\(source_url\)\) > 0\)/);
  });
  it('has a rollback file', () => {
    expect(existsSync(join(root, 'supabase/rollbacks/20261222120000_set_launches.rollback.sql'))).toBe(true);
  });
  it('the seed is not in the repository (it lives in the private records), and the migration names its issue', () => {
    expect(existsSync(join(root, 'supabase/seeds/set_launches_seed.sql'))).toBe(false);
    expect(mig.split('\n')[0]).toBe('-- boi:issue 1156');
    expect(mig).not.toMatch(/ISSUE_NUMBER_TO_CONFIRM/);
  });
});


describe('India launch tracker status', () => {
  const NOW = Date.parse('2026-12-23T06:00:00Z');
  const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
  const base = { best_price_inr: 1299, best_store_ids: ['mybrickhouse'], in_stock_store_count: 1, best_scraped_at: hoursAgo(5) };

  it('on sale only when a shown store has it in stock with a price read within 48 hours', () => {
    const s = indiaStatus(base, NOW);
    expect(s.onSale).toBe(true);
    expect(s.price).toBe(1299);
    expect(s.store).toBeTruthy();
    expect(s.store).toBeTruthy();
    expect(s.price).toBe(1299);
  });
  it('a price older than 48 hours is not on sale', () => {
    expect(indiaStatus({ ...base, best_scraped_at: hoursAgo(49) }, NOW).onSale).toBe(false);
  });
  it('the summary count alone is not proof: no shown store, or no price, or nothing in stock, is not on sale', () => {
    expect(indiaStatus({ ...base, best_store_ids: ['not_a_shop'] }, NOW).onSale).toBe(false);
    expect(indiaStatus({ ...base, best_price_inr: null }, NOW).onSale).toBe(false);
    expect(indiaStatus({ ...base, in_stock_store_count: 0 }, NOW).onSale).toBe(false);
    expect(indiaStatus(null, NOW).onSale).toBe(false);
  });
});

