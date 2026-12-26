import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { lintFile } from '../scripts/ci/db-migrate.mjs';

// The wording fix for one review: six sentences, each checked before it changes, and the job's lint passes.
const NAME = '1041-autumn-cottage-garden-wording.sql';
const sql = fs.readFileSync(new URL(`../supabase/data-fixes/${NAME}`, import.meta.url), 'utf8');

const PAIRS: [string, string][] = [
  ["Toycra has it listed at a much more palatable ₹8,999, which is a significant difference from LEGO.in's ₹11,999.", "Toycra has it listed at a much more palatable ₹8,999, which is a significant difference from LEGO.in's ₹11,999 MRP."],
  ["The ₹8,999 price point feels much more in line with the set's size and piece count.", "The ₹8,999 Toycra price point feels much more in line with the set's size and piece count."],
  ["The ₹11,999 price, on the other hand, feels like a stretch for what is essentially a diorama-style build.", "The ₹11,999 MRP, on the other hand, feels like a stretch for what is essentially a diorama-style build."],
  ["If you can snag it at the ₹8,999 price point, it's a good buy.", "If you can snag it at Toycra's ₹8,999 price point, it's a good buy."],
  ["LEGO.in lists it for ₹11,999.", "LEGO.in lists it at the ₹11,999 MRP."],
  ["At review, it was priced at ₹8,999 on Toycra (₹11,999 on LEGO.in).", "On 30 Sep 2026, it was priced at ₹8,999 on Toycra (₹11,999 on LEGO.in)."],
];

// The SQL quotes apostrophes by doubling them; compare on the doubled form.
const q = (s: string) => s.replace(/'/g, "''");

describe('wording fix for one review', () => {
  it('the job lint passes (issue header matches the file number)', () => {
    expect(lintFile('fix', NAME, sql)).toEqual([]);
  });

  it('carries each before-sentence and after-sentence exactly', () => {
    for (const [before, after] of PAIRS) {
      expect(sql, before).toContain(q(before));
      expect(sql, after).toContain(q(after));
    }
  });

  it('changes that one review only', () => {
    expect(sql).toMatch(/WHERE slug = 'lego-autumn-cottage-garden-11372-worth-8999';/);
    expect(sql).not.toMatch(/\btitle\s*=/);
  });
});
