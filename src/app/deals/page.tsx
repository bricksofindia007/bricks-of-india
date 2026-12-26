import { must } from '@/lib/read-result';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
import Image from 'next/image';
import Link from 'next/link';
import { PRICE_READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';
import { storedCache } from '@/lib/no-storage-render';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { createServerClient } from '@/lib/supabase';
import { priceLabel, storeName } from '@/lib/price-summary';
import { toycraCodeLine } from '@/lib/code-line';
import { freshDeals } from '@/lib/fresh-deals';
import { inStockPriceRows } from '@/lib/price-index';
import { keepEnabled } from '@/lib/store-filter';
import { enabledStoreIds, getStores, storeLabels } from '@/lib/stores';
import { ToycraDiscountBanner } from '@/components/ui/ToycraDiscountBanner';
import { MASCOTS } from '@/lib/brand';
import { TaglineWink } from '@/components/ui/Taglines';
import { SaleBanner } from '@/components/sales/SaleBanner';
import { DealsList, type DealGroup, type DealRow } from '@/components/deals/DealsList';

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
  // Deals with a fresh price, from the shared copy (lib/fresh-deals.ts). A read error throws, nothing is stored.
  const deals = await freshDeals();
  // Store names come from the retailer registry; the Buy links come from the one shared in-stock price list.
  const STORE_LABELS = storeLabels(await getStores());
  const enabled = await enabledStoreIds();

  const ids = deals.map((d) => d.set_id);
  const setsById = new Map<string, any>((await loadDealSets(ids)).map((row: any) => [row.set_number, row]));
  const urlMap = new Map<string, string>();
  // The same in-stock rows also give each deal its Toycra row, for the code line (no second read).
  const toycraBySet = new Map<string, (typeof stockRows)[number]>();
  const stockRows = keepEnabled(await inStockPriceRows(ids), enabled);
  for (const r of stockRows) {
    urlMap.set(`${r.set_id}:${r.store_id}`, r.product_url ?? '');
    if (r.store_id === 'toycra') toycraBySet.set(r.set_id, r);
  }
  const withSet = deals.filter((d) => setsById.has(d.set_id) && d.best_price_inr != null);

  // One short row per deal. The Buy link opens the first store listed; the line above names every store at that price.
  const row = (d: (typeof withSet)[number]): DealRow => {
    const set = setsById.get(d.set_id);
    const stores = d.best_store_ids ?? [];
    const prim = stores[0] ?? null;
    const lab = priceLabel(d);
    return {
      n: set.set_number,
      nm: set.name,
      th: set.theme ?? null,
      y: set.year ?? null,
      pc: set.pieces ?? null,
      iu: set.image_url ?? null,
      price: d.best_price_inr as number,
      mrp: d.anchor_mrp_inr,
      pct: Math.floor(d.discount_pct ?? 0),
      tier: d.deal_tier === 'hot' ? 'hot' : 'deal',
      lab: lab?.kind ?? null,
      stores: stores.map((id) => STORE_LABELS[id] ?? id).join(' & '),
      sn: stores.map((id) => STORE_LABELS[id] ?? id),
      code: toycraCodeLine({ row: toycraBySet.get(d.set_id), listedLowest: d.best_price_inr, names: stores.map((id) => storeName(id)), mrp: d.anchor_mrp_inr }),
      prim: prim ? (STORE_LABELS[prim] ?? prim) : null,
      pid: prim,
      buy: prim ? urlMap.get(`${d.set_id}:${prim}`) || null : null,
      at: d.best_scraped_at ?? null,
    };
  };
  const hotRows = withSet.filter((d) => d.deal_tier === 'hot').map(row);
  const plainRows = withSet.filter((d) => d.deal_tier === 'deal').map(row);
  const groups: DealGroup[] = [
    { title: 'HOT DEALS', sub: 'Hot deal: 20% or more below MRP', rows: hotRows },
    { title: 'DEALS', sub: 'Deal: 10–20% below MRP', rows: plainRows },
  ].filter((g) => g.rows.length > 0);

  return (
    <div className="bg-white min-h-screen">
      <SaleBanner />
      {/* Header */}
      <div className="bg-primary-dark py-12 px-4">
        <div className="max-w-site mx-auto flex items-center gap-6">
          <div className="flex-1">
            <h1 className="font-heading text-white text-6xl mb-2">Best LEGO deals in India</h1>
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
            <p className="text-dark/70 text-xs font-bold tracking-widest mb-1">Exclusive Discount Code</p>
            <h2 className="font-heading text-dark text-3xl mb-2">12% off at Toycra</h2>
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

        {groups.length === 0 ? (
          <div className="text-center py-16">
            <Image
              src={MASCOTS.blue.phone}
              alt="No deals"
              width={150}
              height={150}
              className="mx-auto mb-4 object-contain"
            />
            <h2 className="font-heading text-dark text-3xl mb-2">No deals right now</h2>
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
          <DealsList groups={groups} />
        )}

        <p className="text-xs text-gray-400 text-center mt-8 border-t border-border pt-4">
          Always check the final price on the store&apos;s website before you buy.
          LEGO® is a trademark of The LEGO Group which does not sponsor or endorse this site.
        </p>
      </div>
    </div>
  );
}
