// The skeleton of every set (number, year, theme, pieces, no price), kept as one shared copy for /sets and /compare.
// Read in pages of 1,000 and cached hourly (the same clock as the price read), so a page view does not scan the table.
// CF-28: the skeleton is also one shared KV copy, refreshed every 6 h (kv-list-cache.ts). The in-memory copy above it
// stays as the second layer. The copy's name changed when pieces joined it: the old copy has no pieces, so it is not read.
import { storedCache } from '@/lib/no-storage-render';
import { createServerClient } from '@/lib/supabase';
import { loadAllSetsOrder, type SetOrderRow } from '@/lib/sets-order';
import { cachedList, LIST_CLOCKS } from '@/lib/kv-list-cache';
import { READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';

export const getSetsSkeleton = storedCache(
  async (): Promise<SetOrderRow[]> => cachedList('sets-order-pieces', LIST_CLOCKS.setsOrder, () => loadAllSetsOrder(createServerClient())),
  ['sets-default-order-pieces'],
  { revalidate: READ_REVALIDATE_SECONDS },
);
