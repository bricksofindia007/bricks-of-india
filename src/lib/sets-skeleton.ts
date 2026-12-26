// The skeleton of every set (number, year, theme, pieces, no price), kept as one shared copy for /sets and /compare.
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
