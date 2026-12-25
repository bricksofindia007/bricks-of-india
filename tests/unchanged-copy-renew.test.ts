// Stored pages renew an unchanged copy without the database (order 60). Renewal keeps the first reading, is capped at 28 days,
// needs the change list, and never applies to prices.
import { describe, it, expect, vi } from 'vitest';
import { sharedCopyStampedWith, copyKeyFor, COPY_RENEW_AFTER_SECONDS, COPY_FIRST_CAP_SECONDS, type CopyKv, type CopyLoad } from '@/lib/shared-copy';
import { copyChecksFor, changesFrom, currentFor, changeKey, loadChangeRows, CHANGE_UNKNOWN_LIFE_CAP_SECONDS, CHANGE_LIST_MAX_SETS, type ChangeList } from '@/lib/change-list';
import { vi as vitest } from 'vitest';

const H = 3600 * 1000;
const D = 24 * H;
const LIFE = 7 * 24 * 3600;
const NOW = Date.parse('2026-12-25T06:00:00Z');
const NAME = 'set_facts:76337';
// A change list that says when it was read (order 64 D). Renewals are stamped with that time.
const LIST: ChangeList = { changes: {}, readAt: NOW };

function fakeKv(opts: { putFails?: boolean } = {}) {
  const store = new Map<string, { body: string; ttl?: number }>();
  const puts: string[] = [];
  const kv: CopyKv = {
    async get(key) {
      const e = store.get(key);
      return e ? JSON.parse(e.body) : null;
    },
    async put(key, body, options) {
      puts.push(key);
      if (opts.putFails) throw new Error('kv put down');
      store.set(key, { body, ttl: options?.expirationTtl });
    },
  };
  return { kv, store, puts };
}

const loaded = (value = 'v1'): () => Promise<CopyLoad<string>> => vi.fn(async () => ({ value, storable: true, life: LIFE }));
const seed = (store: Map<string, { body: string }>, rec: object) => store.set(copyKeyFor(NAME), { body: JSON.stringify(rec) });

describe('renewal at day 4 makes no database call', () => {
  it('a current copy 4 days old is written back with a new life and returned without a load', async () => {
    const { kv, store, puts } = fakeKv();
    seed(store, { at: NOW - 4 * D, life: LIFE, value: 'v1', first: NOW - 4 * D });
    const load = loaded();
    const list: ChangeList = LIST;
    const r = await sharedCopyStampedWith(kv, NAME, LIFE, load, NOW, { ...copyChecksFor(list, changeKey.set('76337')) });
    expect(load).not.toHaveBeenCalled();
    expect(r.value).toBe('v1');
    expect(puts).toHaveLength(1);
    const after = JSON.parse(store.get(copyKeyFor(NAME))!.body);
    expect(after.at).toBe(NOW);
    expect(after.life).toBe(LIFE);
    expect(after.first).toBe(NOW - 4 * D);
    expect(after.value).toBe('v1');
  });

  it('a copy renewed a day ago is not renewed again (one renewal per 4 days)', async () => {
    const { kv, store, puts } = fakeKv();
    seed(store, { at: NOW - D, life: LIFE, value: 'v1', first: NOW - 9 * D });
    const load = loaded();
    await sharedCopyStampedWith(kv, NAME, LIFE, load, NOW, copyChecksFor(LIST, changeKey.set('76337')));
    expect(load).not.toHaveBeenCalled();
    expect(puts).toHaveLength(0);
  });

  it('a failed write changes nothing for the visitor: the copy is still returned', async () => {
    const { kv, store } = fakeKv({ putFails: true });
    seed(store, { at: NOW - 5 * D, life: LIFE, value: 'v1', first: NOW - 5 * D });
    const load = loaded();
    const r = await sharedCopyStampedWith(kv, NAME, LIFE, load, NOW, copyChecksFor(LIST, changeKey.set('76337')));
    expect(r.value).toBe('v1');
    expect(load).not.toHaveBeenCalled();
    expect(JSON.parse(store.get(copyKeyFor(NAME))!.body).at).toBe(NOW - 5 * D);
  });
});

describe('a changed set is read again within the hour', () => {
  it('a change after the copy was checked makes it stale at the next hourly list', async () => {
    const { kv, store } = fakeKv();
    seed(store, { at: NOW - 4 * D, life: LIFE, value: 'v1', first: NOW - 4 * D });
    const changedAt = NOW - 30 * 60 * 1000;
    const list = changesFrom({ sets: [{ set_number: '76337', updated_at: new Date(changedAt).toISOString() }], reviews: [], setIds: [], news: [], guides: [] }, NOW);
    const load = loaded('v2');
    const r = await sharedCopyStampedWith(kv, NAME, LIFE, load, NOW, copyChecksFor(list, changeKey.set('76337')));
    expect(load).toHaveBeenCalledTimes(1);
    expect(r.value).toBe('v2');
  });
});

describe('the change list missing: no renewal, 24-hour cap as today', () => {
  it('with no list the copy is capped at 24 hours and never renewed', async () => {
    expect(copyChecksFor(null, changeKey.set('76337'))).toEqual({ lifeCap: CHANGE_UNKNOWN_LIFE_CAP_SECONDS });
    const { kv, store, puts } = fakeKv();
    seed(store, { at: NOW - 4 * D, life: LIFE, value: 'v1', first: NOW - 4 * D });
    const load = loaded('v2');
    await sharedCopyStampedWith(kv, NAME, LIFE, load, NOW, copyChecksFor(null, changeKey.set('76337')));
    expect(load).toHaveBeenCalledTimes(1);
    expect(puts).toHaveLength(1); // the fresh load is stored, not a renewal
    expect(JSON.parse(store.get(copyKeyFor(NAME))!.body).value).toBe('v2');
  });
});

describe('the 28-day cap from the first reading', () => {
  it('a copy first read 28 days ago is read afresh even when renewed recently', async () => {
    const { kv, store } = fakeKv();
    seed(store, { at: NOW - D, life: LIFE, value: 'v1', first: NOW - COPY_FIRST_CAP_SECONDS * 1000 });
    const load = loaded('v2');
    const r = await sharedCopyStampedWith(kv, NAME, LIFE, load, NOW, copyChecksFor(LIST, changeKey.set('76337')));
    expect(load).toHaveBeenCalledTimes(1);
    expect(r.value).toBe('v2');
  });

  it('a copy 27 days from its first reading is still served and renewed', async () => {
    const { kv, store, puts } = fakeKv();
    seed(store, { at: NOW - 5 * D, life: LIFE, value: 'v1', first: NOW - 27 * D });
    const load = loaded('v2');
    const r = await sharedCopyStampedWith(kv, NAME, LIFE, load, NOW, copyChecksFor(LIST, changeKey.set('76337')));
    expect(load).not.toHaveBeenCalled();
    expect(r.value).toBe('v1');
    expect(puts).toHaveLength(1);
  });
});

describe('a mass update', () => {
  it('above the limit the list stores one time, and every older set copy is not current', () => {
    const many = Array.from({ length: CHANGE_LIST_MAX_SETS + 1 }, (_, i) => ({ set_number: String(10000 + i), updated_at: new Date(NOW - H).toISOString() }));
    const newest = new Date(NOW - 2 * H).toISOString();
    const list = changesFrom({ sets: [], setsAllAt: newest, reviews: [], setIds: [], news: [], guides: [] }, NOW);
    expect(Object.keys(list.changes)).toEqual(['*sets']);
    expect(currentFor(list, changeKey.set('76337'))(NOW - 3 * H)).toBe(false);
    expect(currentFor(list, changeKey.set('76337'))(NOW - H)).toBe(true);
    expect(many.length).toBeGreaterThan(CHANGE_LIST_MAX_SETS);
  });

  it('a set copy older than the mass update is read afresh, and renewal does not run', async () => {
    const newest = Date.parse(new Date(NOW - 2 * H).toISOString());
    const list = changesFrom({ sets: [], setsAllAt: new Date(newest).toISOString(), reviews: [], setIds: [], news: [], guides: [] }, NOW);
    const { kv, store } = fakeKv();
    seed(store, { at: NOW - 4 * D, life: LIFE, value: 'v1', first: NOW - 4 * D });
    const load = loaded('v2');
    await sharedCopyStampedWith(kv, NAME, LIFE, load, NOW, copyChecksFor(list, changeKey.set('76337')));
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('old copies without a first reading work', () => {
  it('a copy with no first counts its check time as its first reading', async () => {
    const { kv, store } = fakeKv();
    seed(store, { at: NOW - 4 * D, life: LIFE, value: 'v1' });
    const load = loaded('v2');
    const r = await sharedCopyStampedWith(kv, NAME, LIFE, load, NOW, copyChecksFor(LIST, changeKey.set('76337')));
    expect(load).not.toHaveBeenCalled();
    expect(r.value).toBe('v1');
    expect(JSON.parse(store.get(copyKeyFor(NAME))!.body).first).toBe(NOW - 4 * D);
  });
});

describe('prices keep their clocks', () => {
  it('a copy with no renewable option is never renewed', async () => {
    const { kv, store, puts } = fakeKv();
    seed(store, { at: NOW - 5 * D, life: LIFE, value: 'price', first: NOW - 5 * D });
    const load = loaded('new');
    const r = await sharedCopyStampedWith(kv, NAME, LIFE, load, NOW, {});
    expect(r.value).toBe('price');
    expect(load).not.toHaveBeenCalled();
    expect(puts).toHaveLength(0); // served as stored, never written back
  });
  it('the renewal interval is 4 days and the first cap is 28 days', () => {
    expect(COPY_RENEW_AFTER_SECONDS).toBe(4 * 24 * 3600);
    expect(COPY_FIRST_CAP_SECONDS).toBe(28 * 24 * 3600);
    expect(currentFor(null, 'set:1')(0)).toBe(true);
  });
});

describe('the renewed copy is stamped with the time the list was read (order 64 D)', () => {
  it('an edit 30 minutes after the list was read is seen by the next list, though the copy was renewed 10 minutes after the edit', async () => {
    const T0 = NOW;
    const list1: ChangeList = { changes: {}, readAt: T0 };
    const { kv, store } = fakeKv();
    seed(store, { at: T0 - 4 * D, life: LIFE, value: 'v1', first: T0 - 4 * D });
    // Renewal at T0 + 40 min: the copy is stamped with the list's read time (T0), not with now.
    const load = loaded('v2');
    await sharedCopyStampedWith(kv, NAME, LIFE, load, T0 + 40 * 60 * 1000, copyChecksFor(list1, changeKey.set('76337')));
    expect(load).not.toHaveBeenCalled();
    expect(JSON.parse(store.get(copyKeyFor(NAME))!.body).at).toBe(T0);
    // The edit was made at T0 + 30 min, after the list was read: the next list (read at T0 + 1 h) holds it.
    const editedAt = T0 + 30 * 60 * 1000;
    const list2 = changesFrom({ sets: [{ set_number: '76337', updated_at: new Date(editedAt).toISOString() }], reviews: [], setIds: [], news: [], guides: [] }, T0 + H);
    list2.readAt = T0 + H;
    const load2 = loaded('v3');
    const r = await sharedCopyStampedWith(kv, NAME, LIFE, load2, T0 + 2 * H, copyChecksFor(list2, changeKey.set('76337')));
    expect(load2).toHaveBeenCalledTimes(1);
    expect(r.value).toBe('v3');
  });

  it('a list without a read time renews nothing', async () => {
    const { kv, store, puts } = fakeKv();
    seed(store, { at: NOW - 4 * D, life: LIFE, value: 'v1', first: NOW - 4 * D });
    await sharedCopyStampedWith(kv, NAME, LIFE, loaded('v2'), NOW, copyChecksFor({ changes: {} }, changeKey.set('76337')));
    expect(puts).toHaveLength(0);
  });

  it('a failed count of the changed sets throws, like the other reads', async () => {
    vitest.resetModules();
    vitest.doMock('@/lib/supabase', () => ({
      createServerClient: () => ({
        from: () => ({
          select: () => ({ gte: async () => ({ count: null, error: { message: 'count down' } }) }),
        }),
      }),
    }));
    const mod = await import('@/lib/change-list');
    await expect(mod.loadChangeRows(NOW)).rejects.toThrow('count down');
    vitest.doUnmock('@/lib/supabase');
  });
});
