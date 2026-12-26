// Corrections page: one shared copy for 24 hours; a read error is an error and stores nothing
import { describe, it, expect, vi } from 'vitest';
import { correctionsThroughCopy, CORRECTIONS_COPY_MS, CORRECTIONS_COPY_NAME } from '../src/lib/corrections-copy';

type Result = { data: unknown[] | null; error: { message: string } | null };

function fakeSb(failing?: string) {
  const reads: string[] = [];
  const sb = {
    from(table: string) {
      return {
        select(_cols: string, opts?: { head?: boolean }) {
          // The fingerprint (a head count and the newest change time) before the full read.
          if (opts?.head) return Promise.resolve({ count: 0, error: null });
          return {
            order() { return { limit(): Promise<Result> { return Promise.resolve({ data: [], error: null }); } }; },
            range(): Promise<Result> {
              reads.push(table);
              if (failing === table) return Promise.resolve({ data: null, error: { message: 'boom' } });
              return Promise.resolve({
                data: [{ slug: `${table}-1`, title: 'A page', content: 'Plain text, no correction note.' }],
                error: null,
              });
            },
          };
        },
      };
    },
  };
  return { sb: sb as never, reads };
}

function fakeKv(initial?: { at: number; value: unknown }) {
  const store = new Map<string, string>();
  if (initial) store.set(`site:value:v1:${CORRECTIONS_COPY_NAME}`, JSON.stringify(initial));
  return {
    store,
    kv: {
      get: vi.fn(async (k: string) => (store.has(k) ? JSON.parse(store.get(k)!) : null)),
      put: vi.fn(async (k: string, v: string) => { store.set(k, v); }),
    },
  };
}

describe('corrections: one shared copy', () => {
  it('a fresh copy is served with no database read', async () => {
    const now = Date.now();
    const value = { rows: [], renameCount: 0, renameDate: null };
    const { kv } = fakeKv({ at: now - 1000, value });
    const { sb, reads } = fakeSb();
    const out = await correctionsThroughCopy(kv as never, sb);
    expect(out).toEqual(value);
    expect(reads).toHaveLength(0);
  });

  it('a copy older than 24 hours is read again and stored', async () => {
    const now = Date.now();
    const { kv, store } = fakeKv({ at: now - CORRECTIONS_COPY_MS - 1000, value: { rows: [], renameCount: 9, renameDate: null } });
    const { sb, reads } = fakeSb();
    await correctionsThroughCopy(kv as never, sb);
    expect(reads.sort()).toEqual(['guides', 'news_articles', 'reviews']);
    expect(store.get(`site:value:v1:${CORRECTIONS_COPY_NAME}`)).toContain('"renameCount":0');
  });

  it('a read error in any of the three tables throws and stores nothing', async () => {
    for (const table of ['news_articles', 'reviews', 'guides']) {
      const { kv } = fakeKv();
      const { sb } = fakeSb(table);
      await expect(correctionsThroughCopy(kv as never, sb)).rejects.toThrow(/read failed/);
      expect(kv.put).not.toHaveBeenCalled();
    }
  });

  it('the copy holds the computed list, not the article text', async () => {
    const { kv, store } = fakeKv();
    const { sb } = fakeSb();
    await correctionsThroughCopy(kv as never, sb);
    expect(store.get(`site:value:v1:${CORRECTIONS_COPY_NAME}`)).not.toContain('Plain text, no correction note.');
  });
});
