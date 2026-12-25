import { describe, it, expect } from 'vitest';
import { ownPagePath, edgeAddresses } from '../src/lib/clear-page';

describe('clear this page: the address must be our own', () => {
  it('a path of our site is accepted', () => {
    expect(ownPagePath('/news/some-story')).toBe('/news/some-story');
    expect(ownPagePath('/news/some-story/')).toBe('/news/some-story');
    expect(ownPagePath('/')).toBe('/');
  });
  it('the full address on our own host is accepted and reduced to its path', () => {
    expect(ownPagePath('https://bricksofindia.com/reviews/x')).toBe('/reviews/x');
    expect(ownPagePath('https://www.bricksofindia.com/guides/y')).toBe('/guides/y');
  });
  it('a foreign address is refused', () => {
    expect(ownPagePath('https://example.com/news/x')).toBeNull();
    expect(ownPagePath('https://bricksofindia.com.evil.test/news/x')).toBeNull();
    expect(ownPagePath('//example.com/news/x')).toBeNull();
    expect(ownPagePath('javascript:alert(1)')).toBeNull();
    expect(ownPagePath('')).toBeNull();
    expect(ownPagePath('   ')).toBeNull();
  });
  it('the edge copy has the address with and without a trailing slash, once each', () => {
    expect(edgeAddresses('/news/x')).toEqual(['https://bricksofindia.com/news/x', 'https://bricksofindia.com/news/x/']);
    expect(edgeAddresses('/')).toEqual(['https://bricksofindia.com/']);
  });
});

import { handleWithEdgeCache, edgeCopyKey, EDGE_LONGEST_SECONDS, type EdgeStore } from '../worker/edge-cache';
import { clearEdgeCopies, clearThisPage, otherPlacesNotice } from '../src/lib/clear-page';

// An in-memory copy of the Cache API: keys by URL, as the Worker's store does.
function memoryStore(): EdgeStore & { keys(): string[] } {
  const m = new Map<string, Response>();
  return {
    async match(key) { const r = m.get(key.url); return r ? r.clone() : undefined; },
    async put(key, response) { m.set(key.url, response); },
    async delete(key) { return m.delete(key.url); },
    keys: () => [...m.keys()],
  };
}

describe('clear this page: the edge copy is the one the Worker stores', () => {
  const VERSION = 'v-test-1';
  const address = 'https://bricksofindia.com/news/some-story';
  const page = () => new Response('<html><body>page</body></html>', {
    status: 200,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=60' },
  });

  it('store through the Worker handler, clear, read again: a miss', async () => {
    const store = memoryStore();
    const pending: Promise<unknown>[] = [];
    const waitUntil = (p: Promise<unknown>) => { pending.push(p); };
    const opts = { enabled: true, cacheVersion: VERSION };
    const first = await handleWithEdgeCache(new Request(address), async () => page(), store, waitUntil, opts);
    await Promise.all(pending);
    expect(first.headers.get('x-boi-edge-cache')).toBe('miss');
    const second = await handleWithEdgeCache(new Request(address), async () => page(), store, waitUntil, opts);
    expect(second.headers.get('x-boi-edge-cache')).toBe('hit');

    const r = await clearThisPage('/news/some-story', { store, version: VERSION });
    expect(r.edgeOk).toBe(true);
    expect(r.edgeCopies).toBe(1);

    const after = await handleWithEdgeCache(new Request(address), async () => page(), store, waitUntil, opts);
    expect(after.headers.get('x-boi-edge-cache')).toBe('miss');
  });

  it('the key is the Worker key for the running version, not the plain address', () => {
    expect(edgeCopyKey(address, VERSION).url).toContain('__boi_v=' + VERSION);
    expect(edgeCopyKey(address, VERSION).url).not.toBe(address);
  });

  it('without a version the clear cannot match, and the result says so', async () => {
    const store = memoryStore();
    const r = await clearEdgeCopies('/news/some-story', store, undefined);
    expect(r).toEqual({ edgeCopies: 0, edgeOk: false });
  });

  it('a store without delete cannot be cleared, and the result says so', async () => {
    const r = await clearEdgeCopies('/news/some-story', { match: async () => undefined, put: async () => {} }, VERSION);
    expect(r.edgeOk).toBe(false);
  });

  it('the notice gives the longest time from the code (the sets list with its stale window: 18 hours)', () => {
    expect(EDGE_LONGEST_SECONDS).toBe(18 * 3600);
    expect(otherPlacesNotice()).toContain('Other places follow when their copy runs out');
    expect(otherPlacesNotice()).toContain('18 hours');
  });
});
