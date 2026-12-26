// The upcoming sets list, kept as one shared copy for 60 minutes (LIST_CLOCKS.upcomingSets).
// Server only. A read error in any of the three tables throws, so nothing partial is stored and no list is shown.
import { createServerClient } from '@/lib/supabase';
import { cachedValue, LIST_CLOCKS } from '@/lib/kv-list-cache';
import { buildUpcomingGroups, usToday, type UpcomingGroup, type UpcomingRow, type UpcomingSet } from '@/lib/upcoming-sets';
import type { TrackerPrice } from '@/lib/set-launches';

export type UpcomingCopy = { groups: UpcomingGroup[]; failed: boolean };

const EMPTY: UpcomingCopy = { groups: [], failed: false };

async function loadFromDatabase(): Promise<UpcomingCopy> {
  const sb = createServerClient();
  const { data: rows, error } = await sb
    .from('set_launches')
    .select('set_number, name, launch_date, source_url')
    .eq('region', 'US');
  if (error) throw new Error(`upcoming: set_launches read failed: ${error.message}`);
  if (!rows) throw new Error('upcoming: set_launches read returned no data');
  if (rows.length === 0) return EMPTY;
  const numbers = [...new Set((rows as UpcomingRow[]).map((r) => r.set_number))];
  const [setsRes, priceRes] = await Promise.all([
    sb.from('sets').select('set_number, name, image_url, rebrickable_id, theme').in('set_number', numbers),
    sb.from('set_price_summary')
      .select('set_id, best_price_inr, best_store_ids, in_stock_store_count, best_scraped_at')
      .in('set_id', numbers),
  ]);
  for (const [name, res] of [['sets', setsRes], ['set_price_summary', priceRes]] as const) {
    if (res.error) throw new Error(`upcoming: ${name} read failed: ${res.error.message}`);
    if (!res.data) throw new Error(`upcoming: ${name} read returned no data`);
  }
  const sets = (setsRes.data ?? []) as UpcomingSet[];
  const prices: Record<string, TrackerPrice> = {};
  for (const p of (priceRes.data ?? []) as ({ set_id: string } & TrackerPrice)[]) prices[p.set_id] = p;
  return { groups: buildUpcomingGroups(rows as UpcomingRow[], sets, prices, usToday()), failed: false };
}

/**
 * The list through its shared copy. A read error is logged, shows no list and is not stored. `failed` tells the page to
 * answer without caching, so the edge does not keep an empty list for an hour.
 */
export async function loadUpcomingSets(): Promise<UpcomingCopy> {
  try {
    return await cachedValue<UpcomingCopy>('upcoming-sets-v2', LIST_CLOCKS.upcomingSets, async () => ({
      value: await loadFromDatabase(),
      storable: true,
    }));
  } catch (e) {
    console.error('[upcoming-sets]', (e as Error).message);
    return { groups: [], failed: true };
  }
}
