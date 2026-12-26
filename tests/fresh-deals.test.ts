// freshDeals: the home page and Deals show only deals with a fresh price. A copy holding an old price is read again at most
// once in 15 minutes, and a failed second read keeps the first answer.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const NOW = Date.parse('2026-12-26T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3600_000).toISOString();

type Deal = { set_id: string; best_price_inr: number | null; best_store_ids: string[] | null; best_scraped_at: string | null };
const fresh = (id: string): Deal => ({ set_id: id, best_price_inr: 1000, best_store_ids: ['lego_in'], best_scraped_at: hoursAgo(2) });
const old = (id: string): Deal => ({ set_id: id, best_price_inr: 1000, best_store_ids: ['lego_in'], best_scraped_at: hoursAgo(30) });
const noPrice = (id: string): Deal => ({ set_id: id, best_price_inr: null, best_store_ids: null, best_scraped_at: hoursAgo(1) });

const copyCalls: { lifeCap?: number }[] = [];
let firstCopy: { value: Deal[]; at: number };
let secondResult: Deal[] | Error;

vi.mock('../src/lib/shared-copy', () => ({
  sharedCopyStamped: vi.fn(async (_name: string, _life: number, _load: unknown, options: { lifeCap?: number } = {}) => {
    copyCalls.push(options);
    if (options.lifeCap !== undefined) {
      if (secondResult instanceof Error) throw secondResult;
      return { value: secondResult, at: NOW };
    }
    return firstCopy;
  }),
}));
vi.mock('../src/lib/price-summary', () => ({ dealsFromSummaries: (rows: unknown) => [...(rows as Iterable<unknown>)] }));
vi.mock('../src/lib/price-summary-copy', () => ({ loadSummaryRows: async () => [] }));

import { freshDeals, OLD_PRICE_REREAD_SECONDS } from '../src/lib/fresh-deals';

beforeEach(() => {
  copyCalls.length = 0;
  firstCopy = { value: [], at: NOW - 60_000 };
  secondResult = [];
});

describe('freshDeals', () => {
  it('a copy with old and fresh deals gives only the fresh ones', async () => {
    firstCopy = { value: [fresh('a'), old('b'), fresh('c')], at: NOW - 60_000 };
    const rows = await freshDeals(NOW);
    expect(rows.map((d) => d.set_id)).toEqual(['a', 'c']);
  });

  it('a deal with no price or no store is never returned', async () => {
    firstCopy = { value: [noPrice('x'), fresh('a')], at: NOW - 60_000 };
    expect((await freshDeals(NOW)).map((d) => d.set_id)).toEqual(['a']);
  });

  it('the database is not read again before 15 minutes have passed', async () => {
    firstCopy = { value: [fresh('a'), old('b')], at: NOW - (OLD_PRICE_REREAD_SECONDS - 60) * 1000 };
    await freshDeals(NOW);
    expect(copyCalls.filter((c) => c.lifeCap !== undefined)).toHaveLength(0);
  });

  it('after 15 minutes, a copy with an old price is read again once, with the 15-minute cap', async () => {
    firstCopy = { value: [fresh('a'), old('b')], at: NOW - (OLD_PRICE_REREAD_SECONDS + 60) * 1000 };
    secondResult = [fresh('a'), fresh('c')];
    const rows = await freshDeals(NOW);
    expect(copyCalls.filter((c) => c.lifeCap === OLD_PRICE_REREAD_SECONDS)).toHaveLength(1);
    expect(rows.map((d) => d.set_id)).toEqual(['a', 'c']);
  });

  it('an old copy with no old price is not read again', async () => {
    firstCopy = { value: [fresh('a')], at: NOW - (OLD_PRICE_REREAD_SECONDS + 600) * 1000 };
    await freshDeals(NOW);
    expect(copyCalls.filter((c) => c.lifeCap !== undefined)).toHaveLength(0);
  });

  it('a failed second read does not empty the page: the first answer, filtered, stands', async () => {
    firstCopy = { value: [fresh('a'), old('b'), fresh('c')], at: NOW - (OLD_PRICE_REREAD_SECONDS + 60) * 1000 };
    secondResult = new Error('database down');
    const rows = await freshDeals(NOW);
    expect(rows.map((d) => d.set_id)).toEqual(['a', 'c']);
  });
});
