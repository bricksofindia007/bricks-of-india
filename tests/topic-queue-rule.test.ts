import { describe, it, expect } from 'vitest';
import {
  setNumberFromTitle, isStaleNews, isUnlistedReview, planChanges, listedSetNumbers,
  REASON_NEWS, REASON_UNLISTED,
} from '../scripts/ci/topic-queue-rule.mjs';

const NOW = new Date('2026-11-29T04:00:00Z');
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

describe('set number from the title', () => {
  it('reads the number written in brackets', () => {
    expect(setNumberFromTitle('Star Wars Razor Crest [75331] review')).toBe('75331');
    expect(setNumberFromTitle('Dune (10327) worth it?')).toBe('10327');
  });
  it('returns null when there is no bracketed number', () => {
    expect(setNumberFromTitle('A general LEGO news story')).toBeNull();
    expect(setNumberFromTitle('Built in 2025 [a year]')).toBeNull();
  });
});

describe('news older than 14 days', () => {
  it('a news draft 15 days old is stale', () => {
    expect(isStaleNews({ format: 'news', created_at: daysAgo(15) }, NOW)).toBe(true);
  });
  it('a news draft 13 days old is kept', () => {
    expect(isStaleNews({ format: 'news', created_at: daysAgo(13) }, NOW)).toBe(false);
  });
  it('a review is never a stale-news case', () => {
    expect(isStaleNews({ format: 'review', created_at: daysAgo(40) }, NOW)).toBe(false);
  });
});

describe('review with no in-stock Indian listing', () => {
  const listed = new Set(['75331']);
  it('a review whose set has no in-stock listing is unlisted', () => {
    expect(isUnlistedReview({ format: 'review', title: 'Thing [10327] review' }, listed)).toBe(true);
  });
  it('a review whose set has an in-stock listing is kept', () => {
    expect(isUnlistedReview({ format: 'review', title: 'Razor Crest [75331]' }, listed)).toBe(false);
  });
  it('a review with no set number in its title is left alone', () => {
    expect(isUnlistedReview({ format: 'review', title: 'Quick take' }, listed)).toBe(false);
  });
  it('a news draft is not an unlisted-review case', () => {
    expect(isUnlistedReview({ format: 'news', title: 'Thing [10327]' }, listed)).toBe(false);
  });
});

describe('listed set numbers: in stock and priced above zero', () => {
  it('counts only in-stock rows with a price above zero', () => {
    const s = listedSetNumbers([
      { set_id: '75331', in_stock: true, price_inr: 4999 },
      { set_id: '10327', in_stock: false, price_inr: 3999 },
      { set_id: '42000', in_stock: true, price_inr: 0 },
      { set_id: '21000', in_stock: true, price_inr: null },
    ]);
    expect([...s].sort()).toEqual(['75331']);
  });
});

describe('plan and reasons', () => {
  it('each planned change carries the rule that produced it', () => {
    const drafts = [
      { id: 'n1', format: 'news', created_at: daysAgo(20), title: 'News' },
      { id: 'r1', format: 'review', created_at: daysAgo(1), title: 'Thing [10327]' },
      { id: 'r2', format: 'review', created_at: daysAgo(1), title: 'Razor [75331]' },
    ];
    const plan = planChanges(drafts, new Set(['75331']), NOW);
    expect(plan.map(c => [c.id, c.reason])).toEqual([['n1', REASON_NEWS], ['r1', REASON_UNLISTED]]);
  });
  it('a row that matches neither rule is not planned', () => {
    expect(planChanges([{ id: 'k', format: 'news', created_at: daysAgo(2), title: 'x' }], new Set(), NOW)).toEqual([]);
  });
});

// The table's own column names (draft_format, draft_title), and prices that name their set by id.
describe('the rule reads the table columns, and maps price set ids to set numbers', () => {
  it('a news row with the table column names is stale after 14 days', () => {
    expect(isStaleNews({ draft_format: 'news', created_at: daysAgo(15) }, NOW)).toBe(true);
    expect(isStaleNews({ draft_format: 'news', created_at: daysAgo(13) }, NOW)).toBe(false);
  });
  it('a review row with the table column names and no in-stock listing is unlisted', () => {
    expect(isUnlistedReview({ draft_format: 'review', draft_title: 'Thing [10327] review' }, new Set(['75331']))).toBe(true);
  });
  it('a review whose set has a listing by set id is kept: the id is mapped to its number', () => {
    const numberById = new Map([['uuid-1', '75331']]);
    const listed = listedSetNumbers([{ set_id: 'uuid-1', in_stock: true, price_inr: 5000 }], numberById);
    expect([...listed]).toEqual(['75331']);
    expect(isUnlistedReview({ draft_format: 'review', draft_title: 'Razor Crest [75331]' }, listed)).toBe(false);
  });
  it('a price with no in-stock state or no price does not list the set', () => {
    const numberById = new Map([['uuid-2', '10327']]);
    expect([...listedSetNumbers([{ set_id: 'uuid-2', in_stock: false, price_inr: 900 }, { set_id: 'uuid-2', in_stock: true, price_inr: 0 }], numberById)]).toEqual([]);
  });
});
