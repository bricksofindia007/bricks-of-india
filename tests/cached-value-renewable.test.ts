// The renewable copy: renewed while the fingerprint is unchanged, read again when it moves or after 4 days.
import { describe, it, expect, vi } from 'vitest';
import { cachedValueRenewable, RENEW_CAP_MS, type KvLike } from '@/lib/kv-list-cache';

const H = 3600 * 1000;
const MAX_AGE = 24 * H;

function fakeKv() {
  const store = new Map<string, string>();
  const kv = {
    get: vi.fn(async (k: string) => (store.has(k) ? JSON.parse(store.get(k) as string) : null)),
    put: vi.fn(async (k: string, body: string) => { store.set(k, body); }),
  } as unknown as KvLike;
  return { kv, store };
}

describe('cachedValueRenewable', () => {
  it('reads on the first call and stores the value with its full-read time and fingerprint', async () => {
    const { kv, store } = fakeKv();
    const load = vi.fn(async () => ({ value: 'v1', storable: true }));
    const t0 = 1_000_000_000_000;
    expect(await cachedValueRenewable(kv, 'x', MAX_AGE, async () => 'fp1', load, t0)).toBe('v1');
    expect(load).toHaveBeenCalledTimes(1);
    expect(JSON.parse(store.get('site:value:v1:x') as string)).toMatchObject({ at: t0, full: t0, fp: 'fp1', value: 'v1' });
  });

  it('after the copy expires, an unchanged fingerprint renews it without a full read', async () => {
    const { kv, store } = fakeKv();
    const load = vi.fn(async () => ({ value: 'v2', storable: true }));
    const t0 = 1_000_000_000_000;
    await cachedValueRenewable(kv, 'x', MAX_AGE, async () => 'fp1', async () => ({ value: 'v1', storable: true }), t0);
    const t1 = t0 + MAX_AGE + H;
    expect(await cachedValueRenewable(kv, 'x', MAX_AGE, async () => 'fp1', load, t1)).toBe('v1');
    expect(load).not.toHaveBeenCalled();
    expect(JSON.parse(store.get('site:value:v1:x') as string)).toMatchObject({ at: t1, full: t0, value: 'v1' });
  });

  it('a changed fingerprint is read again', async () => {
    const { kv } = fakeKv();
    const load = vi.fn(async () => ({ value: 'v2', storable: true }));
    const t0 = 1_000_000_000_000;
    await cachedValueRenewable(kv, 'x', MAX_AGE, async () => 'fp1', async () => ({ value: 'v1', storable: true }), t0);
    expect(await cachedValueRenewable(kv, 'x', MAX_AGE, async () => 'fp2', load, t0 + MAX_AGE + H)).toBe('v2');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('after 4 days since the last full read, an unchanged fingerprint is still read again', async () => {
    const { kv } = fakeKv();
    const load = vi.fn(async () => ({ value: 'v2', storable: true }));
    const t0 = 1_000_000_000_000;
    await cachedValueRenewable(kv, 'x', MAX_AGE, async () => 'fp1', async () => ({ value: 'v1', storable: true }), t0);
    // Renew daily inside the cap, then one call past it.
    for (let d = 1; d <= 3; d++) await cachedValueRenewable(kv, 'x', MAX_AGE, async () => 'fp1', load, t0 + d * (MAX_AGE + H));
    expect(load).not.toHaveBeenCalled();
    expect(await cachedValueRenewable(kv, 'x', MAX_AGE, async () => 'fp1', load, t0 + RENEW_CAP_MS + MAX_AGE + H)).toBe('v2');
    expect(load).toHaveBeenCalledTimes(1);
  });
});
