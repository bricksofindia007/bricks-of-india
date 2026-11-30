import { describe, it, expect } from 'vitest';
import { chunkList } from '../scripts/lib/chunk-list';

describe('chunkList', () => {
  it('an empty list gives no chunks', () => {
    expect(chunkList([], 500)).toEqual([]);
  });

  it('a list that fits gives one chunk', () => {
    expect(chunkList([1, 2, 3], 500)).toEqual([[1, 2, 3]]);
  });

  it('an exact multiple gives full chunks only', () => {
    const r = chunkList([1, 2, 3, 4], 2);
    expect(r).toEqual([[1, 2], [3, 4]]);
  });

  it('a remainder gives a short last chunk, and no item is lost or repeated', () => {
    const items = Array.from({ length: 1201 }, (_, i) => i);
    const r = chunkList(items, 500);
    expect(r.map((c) => c.length)).toEqual([500, 500, 201]);
    expect(r.flat()).toEqual(items);
  });

  it('the 30 Nov size (19,545 set numbers) gives chunks of at most 500', () => {
    const items = Array.from({ length: 19545 }, (_, i) => String(i));
    const r = chunkList(items, 500);
    expect(r.length).toBe(40);
    expect(Math.max(...r.map((c) => c.length))).toBe(500);
    expect(r.flat().length).toBe(19545);
  });

  it('rejects a chunk size that is not a positive whole number', () => {
    expect(() => chunkList([1], 0)).toThrow();
    expect(() => chunkList([1], 1.5)).toThrow();
  });
});