// The two price lines on every card: one set of rules for set cards, Deals and the home lists.
import { describe, it, expect } from 'vitest';
import { discountPercent, joinNames, priceLineOne, priceLineTwo, priceMayShow } from '../src/lib/price-lines';

const NOW = Date.parse('2026-12-26T06:00:00Z');
const FRESH = new Date(NOW - 60 * 60 * 1000).toISOString();   // one hour old
const STALE = new Date(NOW - 40 * 60 * 60 * 1000).toISOString(); // past the 26-hour limit

describe('discount percent', () => {
  it('rounds down everywhere', () => {
    expect(discountPercent(45.9)).toBe(45);
    expect(discountPercent(9.99)).toBe(9);
    expect(discountPercent(null)).toBeNull();
    expect(discountPercent(undefined)).toBeNull();
  });
});

describe('line one', () => {
  it('struck-through MRP and percent off when the price is below the MRP by 10% or more', () => {
    expect(priceLineOne({ price: 5500, mrp: 10000, pct: 45 })).toEqual({ price: 5500, strikeMrp: 10000, off: 45, atMrp: false, mrpAbove: null });
  });
  it('the percent is rounded down (45.9 shows 45)', () => {
    expect(priceLineOne({ price: 5410, mrp: 10000, pct: 45.9 })?.off).toBe(45);
  });
  it('no percent when the discount is under 10', () => {
    const one = priceLineOne({ price: 9500, mrp: 10000, pct: 5 });
    expect(one?.strikeMrp).toBe(10000);
    expect(one?.off).toBeNull();
  });
  it('"At MRP" when the price equals the MRP', () => {
    expect(priceLineOne({ price: 8000, mrp: 8000, pct: 0 })).toEqual({ price: 8000, strikeMrp: null, off: null, atMrp: true, mrpAbove: null });
  });
  it('"MRP" and the figure, not struck through, when the price is above the MRP', () => {
    expect(priceLineOne({ price: 12000, mrp: 10000 })).toEqual({ price: 12000, strikeMrp: null, off: null, atMrp: false, mrpAbove: 10000 });
  });
  it('nothing about the MRP when there is no verified MRP', () => {
    expect(priceLineOne({ price: 7000, mrp: null })).toEqual({ price: 7000, strikeMrp: null, off: null, atMrp: false, mrpAbove: null });
  });
  it('no line at all without a price', () => {
    expect(priceLineOne({ price: null, mrp: 10000 })).toBeNull();
  });
});

describe('line two', () => {
  it('"Only at" one store', () => {
    expect(priceLineTwo('only', ['LEGO.in'])).toBe('Only at LEGO.in');
  });
  it('"Cheapest at" one store when another store is higher', () => {
    expect(priceLineTwo('best', ['LEGO.in'])).toBe('Cheapest at LEGO.in');
  });
  it('a tie is never called cheapest: "Same price at" the stores', () => {
    expect(priceLineTwo('tie', ['LEGO.in', 'Toycra'])).toBe('Same price at LEGO.in and Toycra');
    expect(priceLineTwo('tie', ['LEGO.in', 'Toycra'])).not.toMatch(/cheapest/i);
  });
  it('three stores in a tie are listed with commas', () => {
    expect(joinNames(['A', 'B', 'C'])).toBe('A, B and C');
  });
  it('no line without a store name or a case', () => {
    expect(priceLineTwo(null, ['LEGO.in'])).toBeNull();
    expect(priceLineTwo('only', [])).toBeNull();
  });
});

describe('a price past the limit shows no price line', () => {
  it('fresh price with a store is shown', () => {
    expect(priceMayShow(FRESH, true, NOW)).toBe(true);
  });
  it('stale price is not shown', () => {
    expect(priceMayShow(STALE, true, NOW)).toBe(false);
  });
  it('no store is not shown', () => {
    expect(priceMayShow(FRESH, false, NOW)).toBe(false);
  });
});
