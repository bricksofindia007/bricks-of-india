import { describe, expect, it } from 'vitest';
import { readAllRows } from '../src/lib/kv-list-cache';

// A fake table of n rows served in pages of `size`, as the database does.
function table(n: number, failAt?: number) {
  const calls: number[] = [];
  const query = async (from: number, to: number) => {
    calls.push(from);
    if (failAt !== undefined && from === failAt) return { data: null, error: { message: 'boom' } };
    const rows = Array.from({ length: Math.max(0, Math.min(n, to + 1) - from) }, (_, i) => from + i);
    return { data: rows, error: null };
  };
  return { query, calls };
}

describe('readAllRows with parallel pages', () => {
  it('returns the same rows in the same order as a serial read', async () => {
    const serial = await readAllRows(table(2500).query, 1000);
    const parallel = await readAllRows(table(2500).query, 1000, 5);
    expect(parallel).toEqual(serial);
    expect(parallel).toHaveLength(2500);
  });

  it('stops after a short page', async () => {
    const t = table(2000);
    const rows = await readAllRows(t.query, 1000, 5);
    expect(rows).toHaveLength(2000);
    // pages 0, 1 and the empty pages 2 to 4 of the first batch: five requests, no more
    expect(t.calls.sort((a, b) => a - b)).toEqual([0, 1000, 2000, 3000, 4000]);
  });

  it('returns [] for an empty table', async () => {
    expect(await readAllRows(table(0).query, 1000, 5)).toEqual([]);
  });

  it('fails the whole read when one page fails', async () => {
    await expect(readAllRows(table(9000, 3000).query, 1000, 5)).rejects.toThrow('boom');
  });
});
