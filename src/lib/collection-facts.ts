// Catalogue facts for My Collection (C1): US price, list price, verified mark, retired, year. Server only.
// One catalogue row per set number, kept 24 hours, read with the same service client the set pages use (as in wishlist-sets.ts).
// A number that is not in the catalogue is not kept, so a made-up collection cannot fill the store. Prices are not read here:
// they come from getPriceSummaries() (the shared price list), so this file never returns a price of its own.
import { createServerClient } from '@/lib/supabase';
import { storedCache } from '@/lib/no-storage-render';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
import { PRICE_READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';

export type CollectionFacts = {
  set_number: string;
  us_price_usd: number | null;
  lego_mrp_inr: number | null;
  mrp_verified: boolean | null;
  retired: boolean;
  year: number | null;
};

type Row = {
  set_number: string;
  us_price_usd: number | string | null;
  lego_mrp_inr: number | string | null;
  mrp_verified: boolean | null;
  retired: boolean | null;
  year: number | string | null;
};

const factRow = storedCache(async (setNumber: string): Promise<CollectionFacts | null> => {
  const { data, error } = await createServerClient({ revalidate: PRICE_READ_REVALIDATE_SECONDS })
    .from('sets')
    .select('set_number, us_price_usd, lego_mrp_inr, mrp_verified, retired, year')
    .eq('set_number', setNumber)
    .maybeSingle();
  if (error) throw new Error(error.message); // a thrown read is not stored
  const r = data as Row | null;
  if (!r) return null;
  return {
    set_number: r.set_number,
    us_price_usd: r.us_price_usd == null ? null : Number(r.us_price_usd),
    lego_mrp_inr: r.lego_mrp_inr == null ? null : Number(r.lego_mrp_inr),
    mrp_verified: r.mrp_verified ?? null,
    retired: r.retired === true,
    year: r.year == null ? null : Number(r.year),
  };
}, ['collection_fact'], { revalidate: ARTICLE_COPY_SECONDS }, (v) => (v ? ARTICLE_COPY_SECONDS : 0));

/** The facts for the given set numbers, keyed by set number. Unknown numbers are left out. Throws if a read fails. */
export async function collectionFacts(setNumbers: readonly string[]): Promise<Map<string, CollectionFacts>> {
  const out = new Map<string, CollectionFacts>();
  if (setNumbers.length === 0) return out;
  const rows = await Promise.all(setNumbers.map((n) => factRow(n)));
  rows.forEach((f) => { if (f) out.set(f.set_number, f); });
  return out;
}
