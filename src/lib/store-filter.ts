// Keeps only the rows whose store is in the enabled set (public.stores.display_enabled = true, read by
// enabledStoreIds in ./stores). A row with no store, or a store that is not enabled, is dropped.
export function keepEnabled<T extends { store_id?: string | null }>(rows: T[], enabled: ReadonlySet<string>): T[] {
  return rows.filter((r) => r.store_id != null && enabled.has(r.store_id));
}
