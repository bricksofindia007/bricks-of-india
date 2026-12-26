// Catalogue lookup and price rule for the wishlist pages (decision 21c and the guest view).
// Server only. Reads through the service-role client that the set pages use, with the same revalidate, and prices only
// through getPriceSummaries() (G3). A price is returned only inside the 26-hour freshness window, checked again here.
// Failure behaviour (G14): a failed set read returns no sets; a failed price read returns sets with no price. Never a stale price.
import { createServerClient } from '@/lib/supabase';
import { storedCache } from '@/lib/no-storage-render';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
import { PRICE_READ_REVALIDATE_SECONDS, isPriceFresh } from '@/lib/price-freshness';
import { getPriceSummaries } from '@/lib/price-summary';
import { parseWishlistSegment } from '@/lib/wishlist-share';

export type WishlistSet = { set_number: string; name: string; image_url: string | null; price: number | null };

// One catalogue row per set number, kept for 24 hours (set names and pictures change rarely). A number that is not in the
// catalogue is kept in this Worker's memory only, so a made-up wishlist cannot fill the store.
const catalogueRow = storedCache(async (setNumber: string) => {
  const { data, error } = await createServerClient({ revalidate: PRICE_READ_REVALIDATE_SECONDS })
    .from('sets')
    .select('set_number, name, image_url')
    .eq('set_number', setNumber)
    .maybeSingle();
  if (error) throw new Error(error.message); // a thrown read is not stored
  return (data as { set_number: string; name: string; image_url: string | null } | null) ?? null;
}, ['wishlist_set'], { revalidate: ARTICLE_COPY_SECONDS }, (v) => (v ? ARTICLE_COPY_SECONDS : 0));

/** The catalogue rows for the given set numbers, in the order given. Unknown numbers are dropped. */
export async function loadWishlistSets(setNumbers: readonly string[]): Promise<WishlistSet[]> {
  const wanted = parseWishlistSegment(setNumbers.join(','));
  if (wanted.length === 0) return [];
  let rows: ({ set_number: string; name: string; image_url: string | null } | null)[];
  try {
    rows = await Promise.all(wanted.map((n) => catalogueRow(n)));
  } catch {
    return []; // a failed set read returns no sets (G14)
  }
  const found = rows.filter((r): r is { set_number: string; name: string; image_url: string | null } => r !== null);
  if (found.length === 0) return [];
  const summaries = await getPriceSummaries(null, found.map((s) => s.set_number));
  return found.map((s) => {
    const summary = summaries.get(s.set_number);
    const price = summary && summary.best_price_inr != null && isPriceFresh(summary.best_scraped_at)
      ? summary.best_price_inr
      : null;
    return { set_number: s.set_number, name: s.name, image_url: s.image_url, price };
  });
}
