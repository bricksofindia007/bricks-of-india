// The shared copy store (24 Dec 2026): memory, then KV, then the database, with each copy's own life and expiry.
import { describe, it, expect, vi } from 'vitest';
import { sharedCopyWith, copyKeyFor, copyName, clearCopies, COPY_FORMAT_VERSION, COPY_EXPIRY_MARGIN_SECONDS, COPY_MAX_LIFE_SECONDS, type CopyKv } from '@/lib/shared-copy';

function fakeKv(opts: { getFails?: boolean; putFails?: boolean } = {}) {
  const store = new Map<string, { body: string; ttl?: number }>();
  const kv: CopyKv = {
    async get(key) {
      if (opts.getFails) throw new Error('kv get down');
      const e = store.get(key);
      return e ? JSON.parse(e.body) : null;
    },
    async put(key, body, options) {
      if (opts.putFails) throw new Error('kv put down');
      store.set(key, { body, ttl: options?.expirationTtl });
    },
    async delete(key) {
      store.delete(key);
    },
  };
  return { kv, store };
}

const H = 3600 * 1000;
const S = 1000;

describe('a copy inside its life is returned without a load', () => {
  it('reads the stored copy', async () => {
    const { kv } = fakeKv();
    const load = vi.fn(async () => ({ value: 'fresh', storable: true }));
    const first = await sharedCopyWith(kv, 'a', 3600, load, 0);
    const second = await sharedCopyWith(kv, 'a', 3600, load, 10 * S);
    expect(first).toBe('fresh');
    expect(second).toBe('fresh');
    expect(load).toHaveBeenCalledTimes(1);
  });
  it('an expired copy is loaded again and replaced', async () => {
    const { kv } = fakeKv();
    let n = 0;
    const load = async () => ({ value: `v${++n}`, storable: true });
    await sharedCopyWith(kv, 'a', 3600, load, 0);
    expect(await sharedCopyWith(kv, 'a', 3600, load, 3601 * S)).toBe('v2');
  });
  it('a copy written with a life is not read after that life', async () => {
    const { kv } = fakeKv();
    await sharedCopyWith(kv, 'b', 60, async () => ({ value: 'old', storable: true }), 0);
    expect(await sharedCopyWith(kv, 'b', 60, async () => ({ value: 'new', storable: true }), 61 * S)).toBe('new');
  });
});

describe('each copy carries its own life, and the store expires it a little later', () => {
  it('the KV entry expires after the life plus the margin', async () => {
    const { kv, store } = fakeKv();
    await sharedCopyWith(kv, 'facts', 7 * 24 * 3600, async () => ({ value: 1, storable: true }), 0);
    const e = store.get(copyKeyFor('facts'))!;
    expect(e.ttl).toBe(7 * 24 * 3600 + COPY_EXPIRY_MARGIN_SECONDS);
  });
  it('a load can give its own life (a not-found answer is kept for one hour only)', async () => {
    const { kv, store } = fakeKv();
    await sharedCopyWith(kv, 'nf', 7 * 24 * 3600, async () => ({ value: null, storable: true, life: 3600 }), 0);
    expect(store.get(copyKeyFor('nf'))!.ttl).toBe(3600 + COPY_EXPIRY_MARGIN_SECONDS);
    expect(await sharedCopyWith(kv, 'nf', 7 * 24 * 3600, async () => ({ value: 'found', storable: true }), 3601 * S)).toBe('found');
  });
  it('a life is capped at seven days', async () => {
    const { kv, store } = fakeKv();
    await sharedCopyWith(kv, 'long', 99 * 24 * 3600, async () => ({ value: 1, storable: true }), 0);
    expect(store.get(copyKeyFor('long'))!.ttl).toBe(COPY_MAX_LIFE_SECONDS + COPY_EXPIRY_MARGIN_SECONDS);
  });
});

describe('failed and empty reads are never stored', () => {
  it('a thrown load is not stored, and the error reaches the caller', async () => {
    const { kv, store } = fakeKv();
    await expect(sharedCopyWith(kv, 'err', 3600, async () => { throw new Error('db down'); }, 0)).rejects.toThrow('db down');
    expect(store.has(copyKeyFor('err'))).toBe(false);
  });
  it('a result that is not storable is returned but not stored', async () => {
    const { kv, store } = fakeKv();
    expect(await sharedCopyWith(kv, 'empty', 3600, async () => ({ value: [], storable: false }), 0)).toEqual([]);
    expect(store.has(copyKeyFor('empty'))).toBe(false);
  });
});

describe('a KV failure falls back to the database', () => {
  it('a failed KV read loads the value', async () => {
    const { kv } = fakeKv({ getFails: true });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await sharedCopyWith(kv, 'g', 3600, async () => ({ value: 'db', storable: true }), 0)).toBe('db');
    warn.mockRestore();
  });
  it('a failed KV write still returns the value', async () => {
    const { kv } = fakeKv({ putFails: true });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await sharedCopyWith(kv, 'p', 3600, async () => ({ value: 'db', storable: true }), 0)).toBe('db');
    warn.mockRestore();
  });
  it('no KV namespace on this build: every call loads', async () => {
    let n = 0;
    const load = async () => ({ value: ++n, storable: true });
    expect(await sharedCopyWith(null, 'x', 3600, load, 0)).toBe(1);
    expect(await sharedCopyWith(null, 'x', 3600, load, 1 * S)).toBe(2);
  });
});

describe('keys', () => {
  it('every key carries the format version', () => {
    expect(copyKeyFor('thing')).toBe(`site:copy:${COPY_FORMAT_VERSION}:thing`);
    expect(COPY_FORMAT_VERSION).toBe('v1');
  });
  it('a name depends on the key parts and the arguments, and is short', async () => {
    const a = await copyName(['set_page_data'], ['76337', 'slug']);
    const b = await copyName(['set_page_data'], ['76337', 'other']);
    expect(a).not.toBe(b);
    expect(a).toBe(await copyName(['set_page_data'], ['76337', 'slug']));
    expect(a.length).toBeLessThan(64);
  });
});

describe('clearing copies removes their keys', () => {
  it('removes the named copies', async () => {
    const { kv, store } = fakeKv();
    await sharedCopyWith(kv, 'one', 3600, async () => ({ value: 1, storable: true }), 0);
    await sharedCopyWith(kv, 'two', 3600, async () => ({ value: 2, storable: true }), 0);
    expect(await clearCopies(kv, ['one'])).toBe(1);
    expect(store.has(copyKeyFor('one'))).toBe(false);
    expect(store.has(copyKeyFor('two'))).toBe(true);
  });
});
