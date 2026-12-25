import { describe, expect, it } from 'vitest';
import { worthTotal, type StoredRate, type WorthItem } from '@/lib/collection-worth';

const RATE: StoredRate = { rate: 88, asOf: '2026-10-18' };
const item = (over: Partial<WorthItem> = {}): WorthItem => ({ set: '10307', indianPriceInr: null, usPriceUsd: null, qty: 1, ...over });

describe('shelf sentence reads 1 set, not 1 sets', () => {
  it('uses the singular for one set and the plural otherwise', () => {
    expect(worthTotal([item({ set: 'a', indianPriceInr: 1000 })], RATE, () => false).line.startsWith('1 set on your shelf.')).toBe(true);
    expect(worthTotal([item({ set: 'a', indianPriceInr: 1000 }), item({ set: 'b', indianPriceInr: 1000 })], RATE, () => false).line.startsWith('2 sets on your shelf.')).toBe(true);
  });
});
