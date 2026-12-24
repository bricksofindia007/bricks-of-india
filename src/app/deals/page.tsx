import { must } from '@/lib/read-result';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
import Image from 'next/image';
import Link from 'next/link';
import { PRICE_READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';
import { storedCache } from '@/lib/no-storage-render';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { createServerClient } from '@/lib/supabase';
import { getDeals } from '@/lib/price-summary';
import { cachedList, LIST_CLOCKS } from '@/lib/kv-list-cache';
import { inStockPriceRows } from '@/lib/price-index';
import { keepEnabled } from '@/lib/store-filter';
import { enabledStoreIds, getStores, storeLabels } from '@/lib/stores';
import { visitorPicture } from '@/lib/visitor-pictures';
import { formatPrice, slugify } from '@/lib/utils';
import { shownTheme } from '@/lib/theme-display';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { HeartSlot } from '@/components/saved/CollectionSlots';
import { TrackedLink } from '@/components/analytics/TrackedLink';
import { FreshOnly } from '@/components/ui/FreshOnly';
import { ToycraDiscountBanner } from '@/components/ui/ToycraDiscountBanner';
import { MASCOTS } from '@/lib/brand';
import { TaglineWink } from '@/components/ui/Taglines';
import { SaleBanner } from '@/components/sales/SaleBanner';

export const metadata: Metadata = buildMetadata({
  title: 'Best LEGO Deals in India Right Now',
  description: 'Current best LEGO prices across all Indian stores. Price drops, exclusive codes, and the sets worth buying right now.',
  path: '/deals',
});

export const revalidate = 86400; // = READ_REVALIDATE_SECONDS (segment config must be a literal)
// Supabase reads here expire hourly via per-read `next.revalidate`
// (supabaseRead / createServerClient({ revalidate }) -- src/lib/supabase.ts),
// NOT fetchCache='default-cache', which cached them until the next deploy.

// PR-B (2026-09-26): deals follow the locked rules, computed once in the
// public.set_price_summary view (see src/lib/price-summary.ts):
//   R2 MRP anchor: MyBrickHouse displayed MRP -> Toycra displayed MRP ->
//      verified catalogue MRP -> none (never a deal).
//   R3 deal = fresh (inside the freshness window) in-stock listed price >= 10% below the anchor;
//      hot deal >= 20%. No coupon (ABHINAV12 or any other) is ever applied.
// The set rows of the deal list, one copy for the deal ids on the price clock (4 h).
const loadDealSets = storedCache(async (ids: string[]) => {
  const supabase = createServerClient({ revalidate: PRICE_READ_REVALIDATE_SECONDS });
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const data = must(await supabase
      .from('sets')
      .select('id, set_number, name, theme, year, pieces, image_url, age_range, lego_mrp_inr, mrp_verified')
      .in('set_number', ids.slice(i, i + 150)));
    out.push(...(data ?? []));
  }
  return out;
}, ['deal_sets'], { revalidate: ARTICLE_COPY_SECONDS }); // set rows hold no price: 24 h

export default async function DealsPage() {
  // one shared KV copy (LIST_CLOCKS.deals, 4 h). The load uses the price routes' data-cache lifetime; a read error throws, nothing is stored.
  const deals = await cachedList('deals', LIST_CLOCKS.deals, () => getDeals(createServerClient({ revalidate: PRICE_READ_REVALIDATE_SECONDS })));
  // Store names come from the retailer registry; the Buy links come from the one shared in-stock price list.
  const STORE_LABELS = storeLabels(await getStores());
  const enabled = await enabledStoreIds();

  const ids = deals.map((d) => d.set_id);
  const setsById = new Map<string, any>((await loadDealSets(ids)).map((row: any) => [row.set_number, row]));
  const urlMap = new Map<string, string>();
  for (const r of keepEnabled(await inStockPriceRows(ids), enabled)) urlMap.set(`${r.set_id}:${r.store_id}`, r.product_url ?? '');
  const withSet = deals.filter((d) => setsById.has(d.set_id) && d.best_price_inr != null);
  const hotDeals = withSet.filter((d) => d.deal_tier === 'hot');
  const plainDeals = withSet.filter((d) => d.deal_tier === 'deal');

  return (
    <div className="bg-white min-h-screen">
      <SaleBanner />
      {/* Header */}
      <div className="bg-primary-dark py-12 px-4">
        <div className="max-w-site mx-auto flex items-center gap-6">
          <div className="flex-1">
            <h1 className="font-heading text-white text-6xl mb-2">BEST LEGO DEALS IN INDIA</h1>
            <p className="text-white/70 font-body text-lg mb-2">
              Every set at least 10% below its MRP right now, at the price the store lists — no coupon applied.
              Your wallet is about to have a very complicated day.
            </p>
            <p className="mt-1">
              <TaglineWink />
            </p>
          </div>
          <Image
            src={MASCOTS.blue.celebrate}
            alt="Deals"
            width={180}
            height={180}
            className="object-contain shrink-0 hidden md:block"
          />
        </div>
      </div>

      {/* Toycra exclusive: the one place the code is shown */}
      <ToycraDiscountBanner variant="full" />

      <div className="max-w-site mx-auto px-4 py-10">
        {/* Spotlight: points to the code in the banner above, so the code shows once */}
        <div className="bg-accent rounded-2xl p-6 mb-10 flex flex-col md:flex-row items-center gap-6 border-2 border-amber-600">
          <div className="flex-1">
            <p className="text-dark/70 text-xs font-bold uppercase tracking-widest mb-1">Exclusive Discount Code</p>
            <h2 className="font-heading text-dark text-3xl mb-2">12% OFF AT TOYCRA</h2>
            <p className="text-dark/80 font-body mb-4">
              Use the code in the Toycra offer above. It takes 12% off full-price sets at Toycra, minimum order ₹500.
            </p>
            <a
              href="https://www.toycra.com"
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="inline-block bg-dark text-white font-bold px-6 py-2.5 rounded-xl hover:bg-gray-800 transition-colors text-sm"
            >
              Shop Toycra Now →
            </a>
          </div>
          <Image
            src={MASCOTS.red.trophy}
            alt="Best deal"
            width={130}
            height={130}
            className="object-contain shrink-0"
          />
        </div>

        {withSet.length === 0 ? (
          <div className="text-center py-16">
            <Image
              src={MASCOTS.blue.phone}
              alt="No deals"
              width={150}
              height={150}
              className="mx-auto mb-4 object-contain"
            />
            <h2 className="font-heading text-dark text-3xl mb-2">NO DEALS RIGHT NOW</h2>
            <p className="text-gray-400 font-body mb-4">
              No set is currently 10% or more below its MRP at a store that has it in stock.
              Check back soon.
            </p>
            <Link
              href="/compare"
              className="inline-block bg-dark text-white font-bold px-6 py-2.5 rounded-xl hover:bg-gray-800 transition-colors text-sm"
            >
              Browse all sets →
            </Link>
          </div>
        ) : (
          <>
            {[
              { title: 'HOT DEALS', sub: 'Hot deal: 20% or more below MRP', list: hotDeals },
              { title: 'DEALS', sub: 'Deal: 10–20% below MRP', list: plainDeals },
            ].filter((g) => g.list.length > 0).map((g) => (
              <section key={g.title} className="mb-10">
                <h2 className="font-heading text-dark text-3xl mb-1">
                  {g.title} ({g.list.length} sets)
                </h2>
                <p className="text-sm text-gray-500 mb-6">{g.sub}</p>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                  {g.list.map((d) => {
                    const set = setsById.get(d.set_id);
                    const store = d.best_store_ids?.[0];
                    return (
                      <DealCard
                        key={d.set_id}
                        d={d}
                        set={set}
                        labels={STORE_LABELS}
                        productUrl={store ? urlMap.get(`${d.set_id}:${store}`) ?? '' : ''}
                      />
                    );
                  })}
                </div>
              </section>
            ))}
          </>
        )}

        <p className="text-xs text-gray-400 text-center mt-8 border-t border-border pt-4">
          Always check the final price on the store&apos;s website before you buy.
          LEGO® is a trademark of The LEGO Group which does not sponsor or endorse this site.
        </p>
      </div>
    </div>
  );
}

// One deal card: picture, name and number, the best price with its MRP and discount, and a direct Buy button.
// Only the fields the card shows are passed on, to keep the page small.
function DealCard({ d, set, labels, productUrl }: {
  d: { best_price_inr: number | null; anchor_mrp_inr: number | null; discount_pct: number | null; best_store_ids: string[] | null; best_scraped_at: string | null };
  set: any;
  labels: Record<string, string>;
  productUrl: string;
}) {
  const stores = d.best_store_ids ?? [];
  const primary = stores[0];
  const storeName = stores.map((id) => labels[id] ?? id).join(' & ');
  const slug = `${set.set_number}-${slugify(set.name)}`;
  const picture = visitorPicture(set.image_url);
  const theme = shownTheme(set.theme);

  return (
    <article className="flex flex-col bg-white rounded-xl border border-border overflow-hidden">
      <div className="relative bg-surface aspect-square">
        {picture ? (
          <img src={picture} alt={set.name} loading="lazy" width={200} height={200} className="object-contain w-full h-full p-3" />
        ) : (
          <span className="flex h-full items-center justify-center text-4xl">🧱</span>
        )}
        {FEATURE_FLAGS.myCollectionHearts && (
          <div className="absolute top-2 right-2">
            <HeartSlot enabled set={set.set_number} name={set.name} image_url={set.image_url} pieces={set.pieces} theme={set.theme} year={set.year} />
          </div>
        )}
      </div>
      <div className="p-3 flex flex-col gap-2 flex-1">
        <Link href={`/sets/${slug}`} className="font-bold text-dark text-sm leading-tight line-clamp-2 hover:text-primary">
          {set.name}
        </Link>
        <p className="text-xs text-gray-600 font-price">
          {set.set_number}{theme ? ` · ${theme}` : ''}
        </p>
        <FreshOnly scrapedAt={d.best_scraped_at}>
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="font-price font-bold text-deal-green text-sm">{formatPrice(d.best_price_inr ?? 0)}</span>
            {d.anchor_mrp_inr != null && <span className="text-xs text-gray-400 line-through">{formatPrice(d.anchor_mrp_inr)}</span>}
            <span className="text-xs font-bold text-primary">{Math.floor(d.discount_pct ?? 0)}% off</span>
          </div>
          <p className="text-xs text-gray-500">{storeName}</p>
        </FreshOnly>
        {productUrl && primary && (
          <TrackedLink
            event="click_store_listing"
            params={{ page_type: 'deals', store: primary, store_name: labels[primary], set_number: set.set_number }}
            href={productUrl}
            target="_blank"
            rel="noopener noreferrer sponsored"
            className="mt-auto block text-center bg-primary-dark text-white font-bold text-xs px-3 py-2 rounded-lg"
          >
            Buy on {storeName} →
          </TrackedLink>
        )}
      </div>
    </article>
  );
}
