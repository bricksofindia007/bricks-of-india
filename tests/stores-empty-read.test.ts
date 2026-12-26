// An empty store registry answer is a failed read inside the stored copy (order 90 E2): nothing is stored for 24 hours,
// and getStores still gives [] to the page.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const cachedList = vi.fn();
const query = { data: null as unknown, error: null as unknown };

vi.mock('react', () => ({ cache: <T extends (...a: any[]) => any>(fn: T) => fn }));
vi.mock('../src/lib/kv-list-cache', () => ({
  cachedList: (...args: unknown[]) => cachedList(...args),
  LIST_CLOCKS: { stores: 24 * 60 * 60 * 1000 },
}));
vi.mock('../src/lib/price-freshness', () => ({ READ_REVALIDATE_SECONDS: 3600 }));
vi.mock('../src/lib/supabase', () => ({
  createServerClient: () => ({
    from: () => ({
      select: () => ({ eq: () => ({ order: () => Promise.resolve(query) }) }),
    }),
  }),
}));

import { getStores } from '../src/lib/stores';

// Runs the loader that getStores hands to the cache, the way kv-list-cache would.
async function runLoader() {
  const loader = cachedList.mock.calls[0][2] as () => Promise<unknown[]>;
  return loader();
}

describe('getStores: an empty answer is not stored', () => {
  beforeEach(() => {
    cachedList.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('an empty registry makes the loader throw, so the copy is not stored, and the page gets []', async () => {
    query.data = []; query.error = null;
    cachedList.mockImplementation(async (_name: string, _age: number, load: () => Promise<unknown[]>) => load());
    expect(await getStores()).toEqual([]);
    expect(cachedList).toHaveBeenCalledTimes(1);
  });

  it('an empty answer throws inside the loader (so the cache keeps nothing)', async () => {
    query.data = []; query.error = null;
    cachedList.mockImplementation(async () => undefined);
    await getStores();
    await expect(runLoader()).rejects.toThrow(/no enabled stores/);
  });

  it('a non-empty answer is returned and stored as before', async () => {
    const rows = [{ id: 'toycra', name: 'Toycra', site_url: 'https://www.toycra.com', display_order: 20, affiliate_note: null, price_precision: 0 }];
    query.data = rows; query.error = null;
    cachedList.mockImplementation(async (_n: string, _a: number, load: () => Promise<unknown[]>) => load());
    expect(await getStores()).toEqual(rows);
  });

  it('a read error still gives [] to the page', async () => {
    query.data = null; query.error = { message: 'boom' };
    cachedList.mockImplementation(async (_n: string, _a: number, load: () => Promise<unknown[]>) => load());
    expect(await getStores()).toEqual([]);
  });
});
