// Theme pages take each set's lowest in-stock price from the shared price list.
// The pure function must give the same prices as the old per-100-set reads, for three themes.
import { describe, it, expect } from 'vitest';
import { bestPriceFor } from '@/lib/theme-index';
import { keepEnabled } from '@/lib/store-filter';

type Row = { set_id: string; store_id: string; price_inr: number | null; in_stock: boolean; scraped_at: string };

// The old loop, as it was: chunks of 100 sets, each chunk filtered by the set ids, then the same rule.
function oldBestPrice(all: Row[], setNumbers: string[], enabled: Set<string>): Record<string, number> {
  const out: Record<string, number> = {};
  for (let i = 0; i < setNumbers.length; i += 100) {
    const chunk = new Set(setNumbers.slice(i, i + 100));
    const rows = all.filter((r) => chunk.has(r.set_id));
    for (const p of keepEnabled(rows, enabled)) {
      if (!p.in_stock || !p.price_inr) continue;
      const cur = out[p.set_id];
      if (cur === undefined || p.price_inr < cur) out[p.set_id] = p.price_inr;
    }
  }
  return out;
}

// Deterministic fixture: 260 sets, three stores (one switched off), some out of stock, some with no price.
// Every price was scraped an hour ago, so each one is inside the 48-hour bound (order 89, B4).
const FRESH = new Date(Date.now() - 3600 * 1000).toISOString();
const stores = ['mybrickhouse', 'toycra', 'off-store'];
const enabled = new Set(['mybrickhouse', 'toycra']);
const all: Row[] = [];
for (let s = 0; s < 260; s++) {
  const set = `${10000 + s}`;
  stores.forEach((st, k) => {
    const n = (s * 7 + k * 13) % 11;
    all.push({
      set_id: set,
      store_id: st,
      price_inr: n === 0 ? null : 500 + ((s * 37 + k * 91) % 4000),
      in_stock: n % 4 !== 0,
      scraped_at: FRESH,
    });
  });
}

const themes: Record<string, string[]> = {
  city: Array.from({ length: 120 }, (_, i) => `${10000 + i * 2}`),
  star: Array.from({ length: 200 }, (_, i) => `${10000 + i}`),
  small: Array.from({ length: 30 }, (_, i) => `${10100 + i}`),
};

describe('theme best prices from the shared list', () => {
  for (const [name, sets] of Object.entries(themes)) {
    it(`${name}: same prices as the old reads`, () => {
      expect(bestPriceFor(all, sets, enabled)).toEqual(oldBestPrice(all, sets, enabled));
    });
  }

  it('a price past its 48-hour bound counts as no price', () => {
    const stale = [{ set_id: '99999', store_id: 'toycra', price_inr: 100, in_stock: true, scraped_at: new Date(Date.now() - 49 * 3600 * 1000).toISOString() }];
    expect(bestPriceFor(stale, ['99999'], enabled)).toEqual({});
  });

  it('a set with only an off store or out of stock is absent, as before', () => {
    const out = bestPriceFor(all, themes.city, enabled);
    for (const set of themes.city) {
      const shown = all.filter((r) => r.set_id === set && enabled.has(r.store_id) && r.in_stock && r.price_inr);
      expect(out[set] !== undefined).toBe(shown.length > 0);
    }
  });
});
