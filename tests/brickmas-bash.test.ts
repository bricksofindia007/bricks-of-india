// Brick-Mas Bash (D-2026-12-20-05): the sale phases, the rows (real LEGO.in prices only), the copy, the switch and its cache class.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { salePhase, saleRows, getSaleRows, SALE_START_MS, SALE_END_MS } from '../src/lib/brickmas-bash';
import { readFileSync as readPy } from 'node:fs';
import { routeClass } from '../worker/edge-cache';

const root = join(__dirname, '..');
const src = (f: string) => readFileSync(join(root, f), 'utf8');
const IST = (s: string) => Date.parse(s + '+05:30');
const NOW = IST('2026-12-24T12:00:00');
const FRESH = new Date(NOW - 60 * 60_000).toISOString();

describe('sale phases (IST)', () => {
  it('before 23 Dec 00:00, during 23 to 27 Dec, after 27 Dec', () => {
    expect(salePhase(IST('2026-12-22T23:59:59'))).toBe('before');
    expect(salePhase(IST('2026-12-23T00:00:00'))).toBe('during');
    expect(salePhase(IST('2026-12-27T23:59:59'))).toBe('during');
    expect(salePhase(IST('2026-12-28T00:00:00'))).toBe('after');
    expect(SALE_START_MS).toBe(IST('2026-12-23T00:00:00'));
    expect(SALE_END_MS).toBe(IST('2026-12-28T00:00:00'));
  });
});

describe('saleRows', () => {
  const names = new Map([['10001', 'Alpha Set'], ['10002', 'Beta Set'], ['10003', 'Gamma Set'], ['10004', 'Delta Set']]);
  const LISTED = new Set(['10001', '10002', '10003', '10004']);
  it('keeps in-stock sets below the list price, sorted by discount, with the percent', () => {
    const rows = saleRows([
      { set_id: '10001', price_inr: 900, compare_at_price_inr: 1000, in_stock: true, scraped_at: FRESH },   // 10%
      { set_id: '10002', price_inr: 500, compare_at_price_inr: 1000, in_stock: true, scraped_at: FRESH },   // 50%
      { set_id: '10003', price_inr: 1000, compare_at_price_inr: 1000, in_stock: true, scraped_at: FRESH },  // not below list
      { set_id: '10004', price_inr: 400, compare_at_price_inr: 1000, in_stock: false, scraped_at: FRESH },  // out of stock
    ], names, NOW, LISTED);
    expect(rows.map((r) => r.setNumber)).toEqual(['10002', '10001']);
    expect(rows[0].discountPct).toBe(50);
    expect(rows[1].discountPct).toBe(10);
    expect(rows[0].slug).toBe('10002-beta-set');
  });
  it('a LEGO.in price scraped 47 hours ago is shown, and one scraped 49 hours ago is not', () => {
    const at = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
    const rows = saleRows([
      { set_id: '10001', price_inr: 500, compare_at_price_inr: 1000, in_stock: true, scraped_at: at(47) },
      { set_id: '10002', price_inr: 500, compare_at_price_inr: 1000, in_stock: true, scraped_at: at(49) },
    ], names, NOW, LISTED);
    expect(rows.map((r) => r.setNumber)).toEqual(['10001']);
  });
  it('a set not on the sale list is never shown, even if it is discounted and fresh', () => {
    const rows = saleRows([
      { set_id: '10001', price_inr: 500, compare_at_price_inr: 1000, in_stock: true, scraped_at: FRESH },
      { set_id: '10002', price_inr: 100, compare_at_price_inr: 1000, in_stock: true, scraped_at: FRESH },
    ], names, NOW, new Set(['10001']));
    expect(rows.map((r) => r.setNumber)).toEqual(['10001']);
  });
  it('the shipped sale list is a plain list of set numbers', () => {
    const list = JSON.parse(src('config/brickmas-sale-sets.json'));
    expect(Array.isArray(list)).toBe(true);
    expect(list.every((x: unknown) => typeof x === 'string' && /^\d+$/.test(x))).toBe(true);
    expect(new Set(list).size).toBe(list.length);
    expect(list).toHaveLength(499);
  });
  it('a row with no scrape time is not shown', () => {
    expect(saleRows([{ set_id: '10001', price_inr: 500, compare_at_price_inr: 1000, in_stock: true, scraped_at: null }], names, NOW, LISTED)).toEqual([]);
  });
  it('never shows a price without a set name, or with a zero or missing price', () => {
    const rows = saleRows([
      { set_id: '99999', price_inr: 500, compare_at_price_inr: 1000, in_stock: true, scraped_at: FRESH },  // no name in sets
      { set_id: '10001', price_inr: 0, compare_at_price_inr: 1000, in_stock: true, scraped_at: FRESH },    // zero price
      { set_id: '10002', price_inr: null, compare_at_price_inr: 1000, in_stock: true, scraped_at: FRESH }, // no price
    ], names, NOW, LISTED);
    expect(rows).toEqual([]);
  });
  it('ties on discount sort by name', () => {
    const rows = saleRows([
      { set_id: '10002', price_inr: 500, compare_at_price_inr: 1000, in_stock: true, scraped_at: FRESH },
      { set_id: '10001', price_inr: 500, compare_at_price_inr: 1000, in_stock: true, scraped_at: FRESH },
    ], names, NOW, LISTED);
    expect(rows.map((r) => r.name)).toEqual(['Alpha Set', 'Beta Set']);
  });
});

describe('getSaleRows', () => {
  it('reads nothing before the sale starts (no prices, no database call)', async () => {
    const sb = { from: () => { throw new Error('must not read'); } } as any;
    expect(await getSaleRows(sb, IST('2026-12-22T12:00:00'))).toEqual([]);
  });
  it('an error on the read gives an empty list and one logged line, never a wrong number (G14)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failing = {
      from: () => ({
        select() { return this; }, eq() { return this; }, not() { return this; }, order() { return this; },
        range: async () => ({ data: null, error: { message: 'down' } }),
      }),
    } as any;
    expect(await getSaleRows(failing, IST('2026-12-24T12:00:00'))).toEqual([]);
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('sale read failed'))).toHaveLength(1);
    warn.mockRestore();
  });
});

describe('page copy, switch and cache class', () => {
  it('the page carries the approved heading and intro word for word', () => {
    const page = src('src/app/brickmas-bash/page.tsx');
    expect(page).toContain('Brick-Mas Bash, minus the guesswork');
    expect(page).toContain("lego.in&apos;s 23 to 27 December sale, with the real price on every set. If we can&apos;t see a price, we don&apos;t print one.");
  });
  it('the Python mirror of the switch is on and matches the TypeScript value', () => {
    const py = readPy(join(root, 'config/feature_flags.py'), 'utf8');
    expect(py).toMatch(/"brickmas_bash_page": True,/);
    expect(src('src/lib/feature-flags.ts')).toMatch(/brickmasBashPage: true,/);
  });
  it('the switch is on (approved D-2026-12-20-10) and the page is found while it is on', () => {
    expect(src('src/lib/feature-flags.ts')).toMatch(/brickmasBashPage: true,/);
    expect(src('src/app/brickmas-bash/page.tsx')).toContain('if (!FEATURE_FLAGS.brickmasBashPage) notFound();');
  });
  it('the sitemap lists the page only while the switch is on', () => {
    expect(src('src/app/sitemap.ts')).toContain('...(FEATURE_FLAGS.brickmasBashPage ? [{ url: `${base}/brickmas-bash`, priority: 0.8 }] : [])');
  });
  it('the page is in the 5 minute publish class', () => {
    expect(routeClass('/brickmas-bash').ttl).toBe(5 * 60);
    expect(routeClass('/brickmas-bash').name).toBe('publish');
  });
});
