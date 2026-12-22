/** Any client with a from(): the full Supabase client, or the narrow one the article pipelines use. */
type StoreReader = { from: (table: string) => any };

/**
 * Ids of the enabled stores, read with the caller's client (for the article pipelines, which are not Next pages).
 * A read error or an empty list throws, so nothing is written from a missing store list (ORDER 35 C1).
 */
export async function requireEnabledStoreIdsFrom(sb: StoreReader): Promise<string[]> {
  const { data, error } = await sb.from('stores').select('id').eq('display_enabled', true);
  if (error) throw new Error(`store list read failed: ${error.message}`);
  const ids = (data ?? []).map((r: { id: string }) => r.id);
  if (ids.length === 0) throw new Error('store list unavailable: no enabled stores read');
  return ids;
}

// Keeps only the rows whose store is in the enabled set (public.stores.display_enabled = true, read by
// enabledStoreIds in ./stores). A row with no store, or a store that is not enabled, is dropped.
export function keepEnabled<T extends { store_id?: string | null }>(rows: T[], enabled: ReadonlySet<string>): T[] {
  return rows.filter((r) => r.store_id != null && enabled.has(r.store_id));
}
