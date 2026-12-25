import { describe, it, expect } from 'vitest';
import { groupsOf, readGroupsSideBySide, CARD_GROUP_SIZE } from '../src/lib/compare-sets';

// 1,250 set numbers, the case that once made one address of about 10,000 characters.
const numbers = Array.from({ length: 1250 }, (_, i) => `${70000 + i}-1`);

describe('card reads go in groups', () => {
  it('splits 1,250 numbers into groups of at most 200, and keeps every number in order', () => {
    const groups = groupsOf(numbers);
    expect(groups.every((g) => g.length <= CARD_GROUP_SIZE)).toBe(true);
    expect(groups).toHaveLength(7);
    expect(groups.flat()).toEqual(numbers);
  });

  it('the longest request address stays under 2,000 characters', () => {
    const longest = Math.max(...groupsOf(numbers).map((g) => encodeURIComponent(`(${g.join(',')})`).length));
    expect(longest).toBeLessThan(2000);
  });

  it('reads the groups side by side and returns every row, in group order', async () => {
    const rows = await readGroupsSideBySide(groupsOf(numbers), async (g) => g.map((n) => ({ set_number: n }) as any));
    expect(rows.map((r) => r.set_number)).toEqual(numbers);
  });

  it('a failed group fails the whole read (nothing is returned as if it were complete)', async () => {
    const groups = groupsOf(numbers);
    await expect(readGroupsSideBySide(groups, async (g) => {
      if (g[0] === numbers[400]) throw new Error('group failed');
      return g.map((n) => ({ set_number: n }) as any);
    })).rejects.toThrow('group failed');
  });

  it('no numbers give no groups', () => {
    expect(groupsOf([])).toEqual([]);
  });
});
