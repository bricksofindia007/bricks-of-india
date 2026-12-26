import Link from 'next/link';
import { SetImage } from '@/components/sets/SetImage';
import { FreshOnly } from '@/components/ui/FreshOnly';
import { HeartSlot } from '@/components/saved/CollectionSlots';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { storeName, type SetPriceSummary } from '@/lib/price-summary';
import { shownTheme } from '@/lib/theme-display';
import { formatPrice, slugify } from '@/lib/utils';

type DealSet = {
  id: string; set_number: string; name: string; theme: string; year: number | null; pieces: number | null; image_url: string | null;
};

const hrefOf = (s: DealSet) => `/sets/${s.set_number}-${slugify(s.name)}`;

/**
 * One price line: price, MRP struck through, and percent off. Shown when the store is known. It wraps on a narrow card, so
 * nothing runs over at 360 or 390 px. The whole card (or list line) is hidden in the browser when its price goes stale (FreshOnly).
 */
function Price({ sum, big }: { sum: SetPriceSummary | null; big?: boolean }) {
  if (!sum || sum.best_price_inr == null || !sum.best_store_ids?.length) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
      <strong className={`font-heading text-boi-navy ${big ? 'text-2xl sm:text-3xl' : 'text-lg'} leading-none`}>{formatPrice(sum.best_price_inr)}</strong>
      {sum.anchor_mrp_inr != null && sum.anchor_mrp_inr > sum.best_price_inr && (
        <s className="text-sm sm:text-base text-gray-600">{formatPrice(sum.anchor_mrp_inr)}</s>
      )}
      {sum.deal_tier && sum.discount_pct != null && (
        <span className="ml-auto rounded-md px-2 py-0.5 text-white text-sm font-semibold whitespace-nowrap" style={{ background: '#117a07' }}>
          {Math.round(sum.discount_pct)}% off
        </span>
      )}
    </span>
  );
}

/** The biggest deals: four as cards, the rest as a short list. */
export function HomeDeals({ sets, summaries }: { sets: DealSet[]; summaries: Map<string, SetPriceSummary> }) {
  const cards = sets.slice(0, 4);
  const rest = sets.slice(4, 8);
  return (
    <>
      <div className="grid grid-cols-2 min-[1024px]:grid-cols-4 gap-3 sm:gap-5">
        {cards.map((s) => {
          const sum = summaries.get(s.set_number) ?? null;
          const stores = (sum?.best_store_ids ?? []).map((id) => storeName(id)).join(', ');
          return (
            <FreshOnly key={s.id} scrapedAt={sum?.best_scraped_at}>
            <article className="relative flex flex-col bg-white rounded-2xl border-2 border-[#e3e8ed] hover:border-primary transition-colors p-3 sm:p-5">
              {FEATURE_FLAGS.myCollectionHearts && (
                <div className="absolute top-2 right-2 sm:top-3 sm:right-3 z-10">
                  <HeartSlot enabled set={s.set_number} name={s.name} image_url={s.image_url} pieces={s.pieces} theme={s.theme} year={s.year} />
                </div>
              )}
              <div className="relative h-32 sm:h-48 mt-7 sm:mt-5">
                <SetImage set={s} className="object-contain" />
              </div>
              <h3 className="font-heading text-boi-navy text-lg sm:text-xl leading-tight mt-3 mb-1">
                <Link href={hrefOf(s)} className="after:absolute after:inset-0 after:rounded-2xl hover:underline">{s.name}</Link>
              </h3>
              <p className="font-inter text-sm sm:text-base text-[#4a5568] mb-3">
                {[shownTheme(s.theme), s.pieces ? `${s.pieces} pieces` : null, stores || null].filter(Boolean).join(', ')}
              </p>
              <div className="mt-auto"><Price sum={sum} big /></div>
            </article>
            </FreshOnly>
          );
        })}
      </div>
      {rest.length > 0 && (
        <ul className="mt-3 sm:mt-5 grid grid-cols-1 min-[700px]:grid-cols-2 gap-x-8">
          {rest.map((s) => {
            const sum = summaries.get(s.set_number) ?? null;
            return (
              <FreshOnly key={s.id} scrapedAt={sum?.best_scraped_at} fallback={null}>
                <li className="border-b border-[#d5dce3]">
                  <Link href={hrefOf(s)} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 min-h-[52px] py-2 font-inter font-semibold text-boi-navy hover:underline">
                    <span className="min-w-0">{s.name}</span>
                    <span className="min-w-0"><Price sum={sum} /></span>
                  </Link>
                </li>
              </FreshOnly>
            );
          })}
        </ul>
      )}
    </>
  );
}
