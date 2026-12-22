// Brick-Mas Bash (D-2026-12-20-05): lego.in's sale, 23 to 27 December 2026, shown with real prices only.
// Prices come from the store_prices rows BOI already keeps for LEGO.in (store id mybrickhouse; stores.name 'LEGO.in').
// The list price is the store's own compare-at price on the same row. A set with no compare-at price, or no price, is
// never shown. Before the sale starts the page shows no prices at all.
import type { SupabaseClient } from '@supabase/supabase-js';
import { slugify } from './utils';
import saleSetList from '../../config/brickmas-sale-sets.json';

export const BRICKMAS_STORE_ID = 'mybrickhouse';
/** The lego.in sale-tagged set numbers (config/brickmas-sale-sets.json, refreshed from the feed before the deploy). */
export const SALE_SET_NUMBERS: ReadonlySet<string> = new Set(saleSetList as string[]);
/** 00:00 IST on 23 December 2026. */
export const SALE_START_MS = Date.parse('2026-12-23T00:00:00+05:30');
/** 00:00 IST on 28 December 2026: the end of 27 December. */
export const SALE_END_MS = Date.parse('2026-12-28T00:00:00+05:30');

export type SalePhase = 'before' | 'during' | 'after';

/** A LEGO.in price is shown only if it was scraped within this many hours (D-2026-12-20-08: a 48 h price-age limit). */
export const PRICE_AGE_LIMIT_HOURS = 48;
export const PRICE_AGE_LIMIT_MS = PRICE_AGE_LIMIT_HOURS * 3_600_000;

export function salePhase(nowMs: number): SalePhase {
  if (nowMs < SALE_START_MS) return 'before';
  if (nowMs < SALE_END_MS) return 'during';
  return 'after';
}

export type SaleRow = {
  setNumber: string;
  name: string;
  slug: string;
  priceInr: number;
  listPriceInr: number;
  discountPct: number;
};

export type SalePriceInput = {
  set_id: string;
  price_inr: number | string | null;
  compare_at_price_inr: number | null;
  in_stock: boolean | null;
  scraped_at: string | null;
};

/**
 * Pure. Sets on the sale list, in stock at LEGO.in, listed below their compare-at price, and scraped within the 48 h
 * price-age limit, sorted by discount (largest first, then name). A set not on the list is never shown, even if discounted.
 * A row with no name in the sets table is skipped: a price is never shown without the set it belongs to. A row with no
 * scrape time is skipped.
 */
export function saleRows(
  prices: SalePriceInput[],
  names: Map<string, string>,
  nowMs: number,
  listed: ReadonlySet<string>,
): SaleRow[] {
  const out: SaleRow[] = [];
  for (const r of prices) {
    if (!listed.has(r.set_id)) continue;
    if (r.in_stock !== true) continue;
    const scraped = r.scraped_at ? Date.parse(r.scraped_at) : NaN;
    if (!Number.isFinite(scraped) || nowMs - scraped > PRICE_AGE_LIMIT_MS) continue;
    const price = Number(r.price_inr);
    const list = Number(r.compare_at_price_inr);
    if (!(price > 0) || !(list > price)) continue;
    const name = names.get(r.set_id);
    if (!name) continue;
    out.push({
      setNumber: r.set_id,
      name,
      slug: `${r.set_id}-${slugify(name)}`,
      priceInr: price,
      listPriceInr: list,
      discountPct: Math.round(((list - price) / list) * 100),
    });
  }
  return out.sort((a, b) => b.discountPct - a.discountPct || a.name.localeCompare(b.name));
}

const PAGE = 1000;
const NAME_CHUNK = 150;

/**
 * The sale rows for the page. Before the sale no database read happens at all. On any read error the result is empty and
 * one line is logged (G14): the page then says there are no sets to show, never a wrong number.
 */
export async function getSaleRows(sb: SupabaseClient, nowMs: number): Promise<SaleRow[]> {
  if (salePhase(nowMs) === 'before') return [];
  try {
    const prices: SalePriceInput[] = [];
    for (let offset = 0; ; offset += PAGE) {
      const { data, error } = await sb
        .from('store_prices')
        .select('set_id, price_inr, compare_at_price_inr, in_stock, scraped_at')
        .eq('store_id', BRICKMAS_STORE_ID)
        .eq('in_stock', true)
        .not('compare_at_price_inr', 'is', null)
        .gte('scraped_at', new Date(nowMs - PRICE_AGE_LIMIT_MS).toISOString())
        .order('set_id')
        .range(offset, offset + PAGE - 1);
      if (error) throw new Error(error.message);
      if (!data || data.length === 0) break;
      prices.push(...(data as SalePriceInput[]));
      if (data.length < PAGE) break;
    }
    const ids = [...new Set(prices.map((p) => p.set_id))];
    const names = new Map<string, string>();
    for (let i = 0; i < ids.length; i += NAME_CHUNK) {
      const { data, error } = await sb.from('sets').select('set_number, name').in('set_number', ids.slice(i, i + NAME_CHUNK));
      if (error) throw new Error(error.message);
      for (const s of data ?? []) names.set(s.set_number, s.name);
    }
    return saleRows(prices, names, nowMs, SALE_SET_NUMBERS);
  } catch (e) {
    console.warn(`[brickmas-bash] sale read failed: ${e instanceof Error ? e.message : String(e)}`);
    return [];
  }
}
