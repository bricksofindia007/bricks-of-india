// The facts copy of a set page (24 Dec 2026): one copy per set number, read with the set's own address, not stored when the
// set does not exist, judged against the change list, and capped at 24 hours when the list cannot be read.
import { describe, it, expect } from 'vitest';
import { readSetFactsWith, withoutPrices, SET_FACTS_LIFE_SECONDS, type RpcClient } from '@/lib/set-facts-copy';
import { copyKeyFor, copyName, type CopyKv } from '@/lib/shared-copy';
import { changesFrom, changeKey, type ChangeList } from '@/lib/change-list';

const H = 3600 * 1000;
const NOW = Date.parse('2026-12-24T06:00:00Z');

function fakeKv() {
  const store = new Map<string, { body: string; ttl?: number }>();
  const kv: CopyKv = {
    async get(key) {
      const e = store.get(key);
      return e ? JSON.parse(e.body) : null;
    },
    async put(key, body, options) {
      store.set(key, { body, ttl: options?.expirationTtl });
    },
  };
  return { kv, store };
}

/** A fake RPC: returns the set for its number; `calls` records every address it was asked with. */
function fakeRpc(opts: { set?: { set_number: string; name: string } | null; fail?: boolean } = {}) {
  const calls: { setNumber: string; slug: string }[] = [];
  const set = opts.set === undefined ? { set_number: '76337', name: 'Lego Falcon' } : opts.set;
  const rpc: RpcClient = {
    async rpc(_fn, args) {
      calls.push({ setNumber: String(args.p_set_number), slug: String(args.p_slug) });
      if (opts.fail) return { data: null, error: { message: 'db down' } };
      return { data: { set, store_prices: [{ price_inr: 1 }], related: [], related_prices: [], summary: { best_price_inr: 1 }, related_summaries: [], coverage: { news: [], guides: [], reviews: [] } }, error: null };
    },
  };
  return { rpc, calls };
}

const NO_CHANGES: ChangeList = { changes: {} };

describe('one copy per set number', () => {
  it('a set is stored under its number alone, with no prices', async () => {
    const { kv, store } = fakeKv();
    const { rpc } = fakeRpc();
    const facts = await readSetFactsWith(kv, rpc, '76337', '76337-lego-falcon', NO_CHANGES, NOW);
    expect(facts.set?.set_number).toBe('76337');
    expect('store_prices' in facts).toBe(false);
    expect(store.size).toBe(1);
    expect(store.has(copyKeyFor(await copyName(['set_facts_v2'], ['76337'])))).toBe(true);
  });
  it('an alias address reads the same copy and fills nothing new', async () => {
    const { kv, store } = fakeKv();
    const { rpc, calls } = fakeRpc();
    await readSetFactsWith(kv, rpc, '76337', '76337-lego-falcon', NO_CHANGES, NOW);
    const after = calls.length;
    await readSetFactsWith(kv, rpc, '76337', 'some-made-up-name', NO_CHANGES, NOW + H);
    expect(calls.length).toBe(after); // served from the copy
    expect(store.size).toBe(1);
  });
  it('a copy is read with the set\'s own address (links use it), even for an alias', async () => {
    const { kv } = fakeKv();
    const { rpc, calls } = fakeRpc();
    await readSetFactsWith(kv, rpc, '76337', 'wrong-name', NO_CHANGES, NOW);
    expect(calls.map((c) => c.slug)).toEqual(['wrong-name', '76337-lego-falcon']);
  });
});

describe('a set that does not exist is never stored', () => {
  it('returns the answer but keeps nothing in the store', async () => {
    const { kv, store } = fakeKv();
    const { rpc } = fakeRpc({ set: null });
    const facts = await readSetFactsWith(kv, rpc, '99999', 'made-up', NO_CHANGES, NOW);
    expect(facts.set).toBeNull();
    expect(store.size).toBe(0);
  });
});

describe('the change list and the 24-hour cap', () => {
  it('a set edited after its copy was read is reloaded (within the hour list)', async () => {
    const { kv } = fakeKv();
    const { rpc, calls } = fakeRpc();
    await readSetFactsWith(kv, rpc, '76337', '76337-lego-falcon', NO_CHANGES, NOW);
    const editedAt = NOW + 30 * 60 * 1000;
    const list = changesFrom({ sets: [{ set_number: '76337', updated_at: new Date(editedAt).toISOString() }], reviews: [], setIds: [], news: [], guides: [] }, editedAt + 1);
    const before = calls.length;
    await readSetFactsWith(kv, rpc, '76337', '76337-lego-falcon', list, editedAt + 1);
    expect(calls.length).toBe(before + 1);
  });
  it('an untouched set is served from its copy', async () => {
    const { kv } = fakeKv();
    const { rpc, calls } = fakeRpc();
    await readSetFactsWith(kv, rpc, '76337', '76337-lego-falcon', NO_CHANGES, NOW);
    const before = calls.length;
    await readSetFactsWith(kv, rpc, '76337', '76337-lego-falcon', NO_CHANGES, NOW + 5 * H);
    expect(calls.length).toBe(before);
  });
  it('with the list unreadable, a copy counts for at most 24 hours', async () => {
    const { kv } = fakeKv();
    const { rpc, calls } = fakeRpc();
    await readSetFactsWith(kv, rpc, '76337', '76337-lego-falcon', null, NOW);
    const before = calls.length;
    await readSetFactsWith(kv, rpc, '76337', '76337-lego-falcon', null, NOW + 23 * H);
    expect(calls.length).toBe(before); // still served
    await readSetFactsWith(kv, rpc, '76337', '76337-lego-falcon', null, NOW + 25 * H);
    expect(calls.length).toBe(before + 1); // expired
  });
  it('the life of a facts copy is seven days when the list is readable', () => {
    expect(SET_FACTS_LIFE_SECONDS).toBe(7 * 24 * 3600);
  });
});

describe('a failed read is not stored', () => {
  it('the error reaches the caller and nothing is kept', async () => {
    const { kv, store } = fakeKv();
    const { rpc } = fakeRpc({ fail: true });
    await expect(readSetFactsWith(kv, rpc, '76337', '76337-lego-falcon', NO_CHANGES, NOW)).rejects.toThrow('db down');
    expect(store.size).toBe(0);
  });
});

describe('withoutPrices', () => {
  it('drops every price field and keeps the facts', () => {
    const f = withoutPrices({ set: { set_number: '1' }, store_prices: [1], related_prices: [2], summary: {}, related_summaries: [], related: [] });
    expect(Object.keys(f).sort()).toEqual(['related', 'set']);
  });
});
