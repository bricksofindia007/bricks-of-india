// CF-28: the shared KV copy of the big list reads, the full-list read, and the YouTube strip's read.
// Every case uses an in-memory KV stand-in and a fake database read; nothing touches the network.
import { describe, it, expect, vi } from 'vitest';
import { cachedListWith, readAllRows, listKey, KV_LIST_MAX_VALUE_BYTES, LIST_CLOCKS, type KvLike } from '../src/lib/kv-list-cache';
import { readStripVideos, STRIP_ROW_CAP, STRIP_VIDEO_COUNT } from '../src/lib/youtube-strip-videos';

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
const rows = (n: number, tag = 'r') => Array.from({ length: n }, (_, i) => ({ id: `${tag}${i}` }));

describe('cachedListWith: one shared copy per list, refreshed on read when older than its clock', () => {
  it('a fresh copy is used and the database is not read', async () => {
    const kv = new MemKv();
    const load = vi.fn(async () => rows(3));
    await cachedListWith(kv, 'news-list', HOUR, load, 1_000_000);
    const again = await cachedListWith(kv, 'news-list', HOUR, load, 1_000_000 + HOUR - 1);
    expect(load).toHaveBeenCalledTimes(1);
    expect(again).toEqual(rows(3));
  });

  it('a stale copy is not returned: the database is read and the copy is replaced with the new time', async () => {
    const kv = new MemKv();
    await cachedListWith(kv, 'reviews-list', HOUR, async () => rows(2, 'old'), 1_000_000);
    const load = vi.fn(async () => rows(4, 'new'));
    const out = await cachedListWith(kv, 'reviews-list', HOUR, load, 1_000_000 + HOUR);
    expect(load).toHaveBeenCalledTimes(1);
    expect(out).toEqual(rows(4, 'new'));
    const stored = JSON.parse(kv.store.get(listKey('reviews-list'))!);
    expect(stored.at).toBe(1_000_000 + HOUR);
    expect(stored.rows).toHaveLength(4);
  });

  it('a KV read that fails is treated as a miss: the database is read and the rows are returned', async () => {
    const kv = new MemKv();
    kv.failGet = true;
    const load = vi.fn(async () => rows(5));
    expect(await cachedListWith(kv, 'stores-registry', 24 * HOUR, load, 0)).toEqual(rows(5));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('a KV value of the wrong shape is treated as a miss', async () => {
    const kv = new MemKv();
    kv.store.set(listKey('sets-order'), JSON.stringify({ at: 'yesterday', rows: 'not a list' }));
    const load = vi.fn(async () => rows(1));
    expect(await cachedListWith(kv, 'sets-order', LIST_CLOCKS.setsOrder, load, 0)).toEqual(rows(1));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('a KV write that fails does not lose the rows', async () => {
    const kv = new MemKv();
    kv.failPut = true;
    expect(await cachedListWith(kv, 'news-list', HOUR, async () => rows(2), 0)).toEqual(rows(2));
  });

  it('a database error propagates, and nothing is stored', async () => {
    const kv = new MemKv();
    await expect(cachedListWith(kv, 'news-list', HOUR, async () => { throw new Error('db down'); }, 0)).rejects.toThrow('db down');
    expect(kv.putCalls).toBe(0);
    expect(kv.store.has(listKey('news-list'))).toBe(false);
  });

  it('with no KV namespace on the build, every call reads the database and nothing is written', async () => {
    const load = vi.fn(async () => rows(1));
    await cachedListWith(null, 'news-list', HOUR, load, 0);
    await cachedListWith(null, 'news-list', HOUR, load, 1);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a copy larger than the KV value limit is not stored, and the rows are still returned in full', async () => {
    const kv = new MemKv();
    const big = Array.from({ length: 25_000 }, (_, i) => ({ id: `${i}`, body: 'x'.repeat(1100) }));
    expect(big.length * 1100).toBeGreaterThan(KV_LIST_MAX_VALUE_BYTES);
    const out = await cachedListWith(kv, 'reviews-list', HOUR, async () => big, 0);
    expect(out).toHaveLength(25_000);
    expect(kv.putCalls).toBe(0);
  });

  it('keys are namespaced under site:list:v1 and the list clocks match the owner decisions', () => {
    expect(listKey('news-list')).toBe('site:list:v1:news-list');
    expect(LIST_CLOCKS.news).toBe(HOUR);
    expect(LIST_CLOCKS.reviews).toBe(HOUR);
    expect(LIST_CLOCKS.setsOrder).toBe(24 * HOUR); // A-5: no prices in it
    expect(LIST_CLOCKS.stores).toBe(24 * HOUR);
  });
});

describe('readAllRows: the full list, never a truncated one', () => {
  const pager = (all: { id: number }[]) => async (from: number, to: number) => ({
    data: all.slice(from, to + 1),
    error: null,
  });

  it('reads every row across pages, including an exact multiple of the page size', async () => {
    const all = Array.from({ length: 2000 }, (_, i) => ({ id: i }));
    expect(await readAllRows(pager(all), 1000)).toHaveLength(2000);
    const short = Array.from({ length: 2500 }, (_, i) => ({ id: i }));
    expect(await readAllRows(pager(short), 1000)).toEqual(short);
  });

  it('an empty table gives an empty list', async () => {
    expect(await readAllRows(pager([]), 1000)).toEqual([]);
  });

  it('an error on a later page throws, so no partial list comes back', async () => {
    let call = 0;
    const query = async () => (++call === 1
      ? { data: Array.from({ length: 1000 }, (_, i) => ({ id: i })), error: null }
      : { data: null, error: { message: 'timeout' } });
    await expect(readAllRows(query, 1000)).rejects.toThrow('timeout');
  });
});

describe('readStripVideos: the strip reads only the rows it shows', () => {
  const pageOf = (all: { external_id: string | null }[]) => async (from: number, to: number) => ({
    data: all.slice(from, to + 1),
    error: null,
  });

  it('a strip of distinct videos reads exactly STRIP_VIDEO_COUNT rows', async () => {
    const all = Array.from({ length: 20 }, (_, i) => ({ external_id: `v${i}` }));
    const { videos, rowsRead } = await readStripVideos(pageOf(all));
    expect(videos.map((v) => v.external_id)).toEqual(['v0', 'v1', 'v2', 'v3', 'v4']);
    expect(rowsRead).toBe(STRIP_VIDEO_COUNT);
  });

  it('duplicates are skipped (the newest occurrence is kept) and the read goes on until the strip is full', async () => {
    const all = [
      { external_id: 'a' }, { external_id: 'a' }, { external_id: 'b' }, { external_id: 'b' }, { external_id: 'c' },
      { external_id: 'd' }, { external_id: 'e' }, { external_id: 'f' }, { external_id: 'g' }, { external_id: 'h' },
    ];
    const { videos } = await readStripVideos(pageOf(all));
    expect(videos.map((v) => v.external_id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('never reads past the old 50-row cap', async () => {
    const all = Array.from({ length: 80 }, () => ({ external_id: 'same' }));
    const { videos, rowsRead } = await readStripVideos(pageOf(all));
    expect(videos).toHaveLength(1);
    expect(rowsRead).toBe(STRIP_ROW_CAP);
  });

  it('a short last page ends the read', async () => {
    const all = [{ external_id: 'x' }, { external_id: 'y' }];
    const { videos, rowsRead } = await readStripVideos(pageOf(all));
    expect(videos).toHaveLength(2);
    expect(rowsRead).toBe(2);
  });

  it('a read error throws (the strip is then hidden, as before)', async () => {
    await expect(readStripVideos(async () => ({ data: null, error: { message: 'boom' } }))).rejects.toThrow('boom');
  });
});
