// Retailer registry read (FP5.1 part 2, 27 Sep 2026). G4: retailers are
// data -- every page that names, orders or links a store gets it from
// public.stores (display_enabled rows, display_order), not from a
// hand-written map. Replaces 9 copies (TRACKED_STORES x2, STORE_NAMES,
// STORE_LABELS x6, which-set STORES).
//
// Cost (G2): one tiny PostgREST read per 24 h, kept as one shared copy in KV
// (kv-list-cache.ts, CF-28), plus React cache() dedupe within a render.
//
// Failure (G14): a read error returns [] -- pages then show no store rows or
// labels fall back to the raw store id. Never a stale hardcoded list.

import { cache } from 'react';
import { createServerClient } from './supabase';
import { READ_REVALIDATE_SECONDS } from './price-freshness';
import { cachedList, LIST_CLOCKS } from './kv-list-cache';

export type Store = {
  id: string;
  name: string;
  site_url: string;
  display_order: number;
  affiliate_note: string | null;
  price_precision: number;
};

// revalidate: a page passes its own clock. In a render Next takes the LOWEST
// fetch revalidate as the page's interval, so a 1 h registry read made every
// set page regenerate hourly whatever its segment said (found 29 Sep, FP1.6).
// The registry changes rarely; a store turned off shows as "No listing found
// at {store}" until the page's own TTL, which is true, never wrong.
// CF-28: one shared copy in KV for LIST_CLOCKS.stores (24 h). A read error is not stored, and returns [] as before.
export const getStores = cache(async (revalidate: number = READ_REVALIDATE_SECONDS): Promise<Store[]> => {
  try {
    return await cachedList('stores', LIST_CLOCKS.stores, async () => {
      const sb = createServerClient({ revalidate });
      const { data, error } = await sb
        .from('stores')
        .select('id, name, site_url, display_order, affiliate_note, price_precision')
        .eq('display_enabled', true)
        .order('display_order', { ascending: true });
      if (error) throw new Error(error.message);
      // An empty answer is a failed read here (order 90 E2): it is not stored, so the page is not left on [] for 24 hours.
      if (!data || data.length === 0) throw new Error('store registry returned no enabled stores');
      return data as Store[];
    });
  } catch (e) {
    console.error('[stores] registry read failed:', (e as Error).message);
    return [];
  }
});

/** id -> display name, for labelling rows that carry a store_id. */
export function storeLabels(stores: Store[]): Record<string, string> {
  return Object.fromEntries(stores.map((s) => [s.id, s.name]));
}

/** Label for a store id; unknown ids show as-is (never a guessed name). */
export function storeLabel(labels: Record<string, string>, id: string): string {
  return labels[id] ?? id;
}

/** Ids of the stores with display_enabled = true, for filtering price rows (see keepEnabled in ./store-filter). Empty when the registry read fails, so nothing is shown (fails closed). */
export async function enabledStoreIds(revalidate?: number): Promise<Set<string>> {
  return new Set((await getStores(revalidate)).map((s) => s.id));
}

/**
 * Same ids, for the pages that build a cached list. A failed or empty store list is an error here, so
 * the list is never stored as "no prices" or as an empty sitemap; the last good copy keeps serving.
 */
export async function requireEnabledStoreIds(revalidate?: number): Promise<Set<string>> {
  const ids = await enabledStoreIds(revalidate);
  if (ids.size === 0) throw new Error('store list unavailable: no enabled stores read');
  return ids;
}
