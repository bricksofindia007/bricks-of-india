// CF-28: the shared KV copy of a theme's index (sets and lowest prices). Every case uses an in-memory KV stand-in and a
// fake database read; nothing touches the network.
import { describe, it, expect, vi } from 'vitest';
import {
  cachedThemeIndexWith,
  themeIndexKey,
  THEME_INDEX_MAX_AGE_MS,
} from '../src/lib/theme-index-cache';
import { KV_LIST_MAX_VALUE_BYTES, type KvLike } from '../src/lib/kv-list-cache';
import type { ThemeIndex } from '../src/lib/theme-index';

class MemKv implements KvLike {
  store = new Map<string, string>();
  getCalls = 0;
  putCalls = 0;
  failGet = false;
  failPut = false;
  async get(key: string, type: 'json') {
    this.getCalls++;
    if (this.failGet) throw new Error('kv unavailable');
    const v = this.store.get(key);
    if (v === undefined) return null;
    return type === 'json' ? JSON.parse(v) : v;
  }
  async put(key: string, value: string) {
    this.putCalls++;
    if (this.failPut) throw new Error('kv write unavailable');
    this.store.set(key, value);
  }
}

const HOUR = 3600_000;
const index = (n: number, tag = 's', price = 1000): ThemeIndex => ({
  rows: Array.from({ length: n }, (_, i) => ({ set_number: `${tag}${i}`, year: 2020, pieces: 100 })),
  bestPrice: Object.fromEntries(Array.from({ length: n }, (_, i) => [`${tag}${i}`, price + i])),
});

describe('cachedThemeIndexWith: one shared copy per theme, refreshed on read when older than six hours', () => {
  it('a fresh copy is used and the database is not read', async () => {
    const kv = new MemKv();
    const load = vi.fn(async () => index(3));
    await cachedThemeIndexWith(kv, 'star-wars', THEME_INDEX_MAX_AGE_MS, load, 1_000_000);
    const again = await cachedThemeIndexWith(kv, 'star-wars', THEME_INDEX_MAX_AGE_MS, load, 1_000_000 + 6 * HOUR - 1);
    expect(load).toHaveBeenCalledTimes(1);
    expect(again).toEqual(index(3));
  });

  it('a stale copy is not returned: the database is read and the copy is replaced with the new time', async () => {
    const kv = new MemKv();
    await cachedThemeIndexWith(kv, 'technic', THEME_INDEX_MAX_AGE_MS, async () => index(2, 'old'), 1_000_000);
    const load = vi.fn(async () => index(4, 'new'));
    const out = await cachedThemeIndexWith(kv, 'technic', THEME_INDEX_MAX_AGE_MS, load, 1_000_000 + 6 * HOUR);
    expect(load).toHaveBeenCalledTimes(1);
    expect(out).toEqual(index(4, 'new'));
    const stored = JSON.parse(kv.store.get(themeIndexKey('technic'))!);
    expect(stored.at).toBe(1_000_000 + 6 * HOUR);
    expect(stored.index.rows).toHaveLength(4);
  });

  it('a copy written with a time in the future is not trusted (the database is read)', async () => {
    const kv = new MemKv();
    await cachedThemeIndexWith(kv, 'technic', THEME_INDEX_MAX_AGE_MS, async () => index(2, 'future'), 5_000_000);
    const load = vi.fn(async () => index(1, 'now'));
    const out = await cachedThemeIndexWith(kv, 'technic', THEME_INDEX_MAX_AGE_MS, load, 1_000_000);
    expect(load).toHaveBeenCalledTimes(1);
    expect(out).toEqual(index(1, 'now'));
  });

  it('a KV read that fails is treated as a miss: the database is read and the index is returned', async () => {
    const kv = new MemKv();
    kv.failGet = true;
    const load = vi.fn(async () => index(5));
    expect(await cachedThemeIndexWith(kv, 'star-wars', THEME_INDEX_MAX_AGE_MS, load, 0)).toEqual(index(5));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('a KV value of the wrong shape is treated as a miss', async () => {
    const kv = new MemKv();
    kv.store.set(themeIndexKey('star-wars'), JSON.stringify({ at: 0, index: { rows: 'nope', bestPrice: {} } }));
    const load = vi.fn(async () => index(2));
    expect(await cachedThemeIndexWith(kv, 'star-wars', THEME_INDEX_MAX_AGE_MS, load, 0)).toEqual(index(2));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('a KV write that fails does not lose the index', async () => {
    const kv = new MemKv();
    kv.failPut = true;
    expect(await cachedThemeIndexWith(kv, 'star-wars', THEME_INDEX_MAX_AGE_MS, async () => index(6), 0)).toEqual(index(6));
  });

  it('a database error propagates, and nothing is stored', async () => {
    const kv = new MemKv();
    await expect(
      cachedThemeIndexWith(kv, 'star-wars', THEME_INDEX_MAX_AGE_MS, async () => {
        throw new Error('page 2 failed');
      }, 0),
    ).rejects.toThrow('page 2 failed');
    expect(kv.putCalls).toBe(0);
  });

  it('with no KV namespace on the build, every call reads the database and nothing is written', async () => {
    const load = vi.fn(async () => index(2));
    await cachedThemeIndexWith(null, 'star-wars', THEME_INDEX_MAX_AGE_MS, load, 0);
    await cachedThemeIndexWith(null, 'star-wars', THEME_INDEX_MAX_AGE_MS, load, 1);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a copy larger than the KV value limit is not stored, and the index is still returned in full', async () => {
    const kv = new MemKv();
    const big = index(1);
    big.rows[0].set_number = 'x'.repeat(KV_LIST_MAX_VALUE_BYTES + 10);
    const out = await cachedThemeIndexWith(kv, 'star-wars', THEME_INDEX_MAX_AGE_MS, async () => big, 0);
    expect(out).toEqual(big);
    expect(kv.putCalls).toBe(0);
  });

  it('keys are namespaced per theme under site:theme-index:v1, and the clock is six hours', () => {
    expect(themeIndexKey('star-wars')).toBe('site:theme-index:v1:star-wars');
    expect(themeIndexKey('star-wars')).not.toBe(themeIndexKey('technic'));
    expect(THEME_INDEX_MAX_AGE_MS).toBe(6 * HOUR);
  });
});
