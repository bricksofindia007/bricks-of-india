import { TrackedNextLink } from '@/components/analytics/TrackedNextLink';
import { formatPrice, slugify } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';
import { PriceLines } from '@/components/ui/PriceLines';
import { toycraCodeLine } from '@/lib/code-line';
import { SetImage } from '@/components/sets/SetImage';
import { FreshOnly } from '@/components/ui/FreshOnly';
import type { LegoSet } from '@/lib/supabase';
import { cardPrice, priceLabel, storeName, type SetPriceSummary } from '@/lib/price-summary';
import { shownTheme } from '@/lib/theme-display';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { HeartSlot } from '@/components/saved/CollectionSlots';

interface SetCardProps {
  set: LegoSet;
  // Accepted from callers but not shown: a price on the card must name a store, and this fallback does not.
  bestPrice?: { price_inr: number | null; in_stock?: boolean | null; scraped_at?: string | null } | null;
  priceCount?: number;
  // PR-B: public.set_price_summary row. Carries the fresh in-stock best price,
  // the MRP anchor (R2), deal tier (R3) and the R5/R6 label. Badges come ONLY
  // from here, so every card on the site applies the same rules.
  summary?: SetPriceSummary | null;
  // Optional: when a page passes this, the card link records a click with the
  // best-price store (registry id and display name) and the card position.
  trackAs?: { pageType: string; storeId?: string | null; storeName?: string | null; position?: number };
}

export function SetCard({ set, priceCount, summary, trackAs }: SetCardProps) {
  const slug = `${set.set_number}-${slugify(set.name)}`;
  // The one card price (cardPrice): a store named and the price fresh. Otherwise the MRP line stands in.
  const shownPrice = cardPrice(summary);
  const label = priceLabel(summary);
  // R2: the anchor wins over any other MRP.
  const mrp = summary?.anchor_mrp_inr ?? set.lego_mrp_inr;
  const mrpVerified = summary?.anchor_mrp_inr != null || set.mrp_verified;

  return (
    <TrackedNextLink
      href={`/sets/${slug}`}
      event={trackAs ? 'click_related_set' : undefined}
      params={trackAs ? { page_type: trackAs.pageType, store: trackAs.storeId ?? undefined, store_name: trackAs.storeName ?? undefined, set_number: set.set_number, position: trackAs.position } : undefined}
      className="group block bg-white rounded-xl border border-border hover:border-primary transition-all duration-200 hover:shadow-lg hover:-translate-y-0.5 overflow-hidden"
    >
      {/* Image */}
      <div className="relative bg-surface aspect-square overflow-hidden">
        <SetImage
          set={set}
          className="object-contain p-3 group-hover:scale-105 transition-transform duration-300"
        />
        {/* Theme badge overlay */}
        {/* Ends before the heart (32px at 8px from the edge, so 48px is kept clear); a long name wraps onto a second line. */}
        <div className={`absolute top-2 left-2 min-w-0 ${FEATURE_FLAGS.myCollectionHearts ? 'right-12' : 'right-2'}`}>
          <Badge variant="grey" className="max-w-full break-words">{shownTheme(set.theme) || 'LEGO'}</Badge>
        </div>
        {FEATURE_FLAGS.myCollectionHearts && (
          <div className="absolute top-2 right-2">
            <HeartSlot enabled set={set.set_number} name={set.name} image_url={set.image_url} pieces={set.pieces} theme={set.theme} year={set.year} />
          </div>
        )}
      </div>

      {/* Info */}
      <div className="p-3">
        <p className="text-xs text-gray-600 font-price mb-1">{set.set_number}</p>
        <h3 className="font-semibold text-dark text-sm leading-tight line-clamp-2 group-hover:text-primary transition-colors mb-2">
          {set.name}
        </h3>

        {/* Meta */}
        <div className="flex items-center gap-2 text-xs text-gray-400 mb-3">
          {set.pieces != null && set.pieces > 0 ? <span>{set.pieces.toLocaleString()} pcs</span> : null}
          {set.year && <span>· {set.year}</span>}
          {set.age_range && <span>· {set.age_range}</span>}
        </div>

        {/* Price */}
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
          <div className="min-w-0 max-w-full">
            {shownPrice != null ? (
              <PriceLines
                price={shownPrice}
                mrp={mrpVerified ? mrp : null}
                pct={summary?.discount_pct}
                kind={label?.kind ?? null}
                names={(label?.stores ?? []).map(storeName)}
                scrapedAt={summary?.best_scraped_at}
                codeLine={toycraCodeLine({
                  row: (set as any).prices?.find((p: any) => p.store_id === 'toycra') ?? null,
                  listedLowest: summary?.best_price_inr,
                  names: (label?.stores ?? []).map(storeName),
                  mrp: mrpVerified ? mrp : null,
                })}
              />
            ) : mrp && mrpVerified ? (
              <span className="font-price text-sm text-dark font-bold">
                MRP: {formatPrice(mrp)}
              </span>
            ) : (
              <span className="text-xs text-gray-400 italic">Price TBD</span>
            )}

          </div>
          <span className="text-xs font-bold text-primary group-hover:underline shrink-0 whitespace-nowrap">Compare →</span>
        </div>
      </div>
    </TrackedNextLink>
  );
}
