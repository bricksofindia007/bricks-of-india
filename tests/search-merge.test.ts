// Search results: variants of one set are one entry, with one price. Rebrickable's "<number>-<n>" variants share a number once
// the suffix is cut; the catalogue's name, pieces and picture win when the number is in our catalogue.
import { describe, it, expect } from 'vitest';
import { mergeRebrickableHits, mergedTotal, stripVariantSuffix, type RebrickableHit } from '../src/lib/search-merge';

const hit = (set_num: string, name: string, num_parts: number | null = 100): RebrickableHit => ({
  set_num, name, year: 2026, num_parts, set_img_url: `https://img/${set_num}.jpg`,
});

const shrek: RebrickableHit[] = [
  hit('71053-1', 'Shrek Series - Complete - All Sets'),
  hit('71053-2', 'Shrek Series - Sealed Box'),
  hit('71053-3', 'Shrek Series - Tower Box'),
  hit('71053-4', 'Shrek Series - Random Box'),
  hit('71053-5', 'Shrek Series - One Figure'),
];

describe('stripVariantSuffix', () => {
  it('cuts the Rebrickable variant suffix only', () => {
    expect(stripVariantSuffix('71053-3')).toBe('71053');
    expect(stripVariantSuffix('75192')).toBe('75192');
  });
});

describe('mergeRebrickableHits', () => {
  it('the five 71053 variants become one entry, named from the catalogue', () => {
    const catalogue = new Map([['71053', { name: 'Shrek Series', pieces: 1200, image_url: 'https://ours/71053.jpg', year: 2026 }]]);
    const merged = mergeRebrickableHits(shrek, catalogue);
    expect(merged).toHaveLength(1);
    expect(merged[0].set_number).toBe('71053');
    expect(merged[0].name).toBe('Shrek Series');
    expect(merged[0].pieces).toBe(1200);
    expect(merged[0].image_url).toBe('https://ours/71053.jpg');
    expect(merged[0].rebrickable_id).toBe('71053-1');
  });

  it('without a catalogue row, the entry keeps the first variant’s name and picture', () => {
    const merged = mergeRebrickableHits(shrek, new Map());
    expect(merged).toHaveLength(1);
    expect(merged[0].name).toBe('Shrek Series - Complete - All Sets');
    expect(merged[0].image_url).toBe('https://img/71053-1.jpg');
    expect(merged[0].pieces).toBe(100);
  });

  it('an ordinary set is unchanged', () => {
    const merged = mergeRebrickableHits([hit('75192-1', 'UCS Millennium Falcon', 7541)], new Map());
    expect(merged).toEqual([expect.objectContaining({
      set_number: '75192', rebrickable_id: '75192-1', name: 'UCS Millennium Falcon', pieces: 7541, image_url: 'https://img/75192-1.jpg',
    })]);
  });

  it('two different sets stay two, in the order of their first variant', () => {
    const merged = mergeRebrickableHits([hit('75192-1', 'Falcon'), hit('71053-1', 'Shrek'), hit('75192-2', 'Falcon again')], new Map());
    expect(merged.map((m) => m.set_number)).toEqual(['75192', '71053']);
  });

  it('every number appears once, so each entry has one price', () => {
    const merged = mergeRebrickableHits([...shrek, hit('75192-1', 'Falcon'), hit('75192-2', 'Falcon 2')], new Map());
    const numbers = merged.map((m) => m.set_number);
    expect(new Set(numbers).size).toBe(numbers.length);
  });
});

describe('mergedTotal', () => {
  it('lowers the total by the variants merged away on this page, never below the entries shown', () => {
    expect(mergedTotal(100, 48, 44)).toBe(96);
    expect(mergedTotal(100, 48, 48)).toBe(100);
    expect(mergedTotal(3, 3, 1)).toBe(1);
  });

  it('never goes above the raw total', () => {
    expect(mergedTotal(10, 5, 5)).toBeLessThanOrEqual(10);
  });
});
