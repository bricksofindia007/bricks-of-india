import { enabledStoreIds } from '@/lib/stores';
import { keepEnabled } from '@/lib/store-filter';
import { readPriceIndex } from '@/lib/price-index';
import { changeCheckedCache, changeKey } from '@/lib/change-list';
import { must, mustOne } from '@/lib/read-result';
import { staticParamsForBuild, storedCache } from '@/lib/no-storage-render';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
import { LIST_CLOCKS } from '@/lib/kv-list-cache';
import { canonicalSetSlugFor } from '@/lib/set-slug';
import Image from 'next/image';
import Link from 'next/link';
import { ReviewCard } from '@/components/content/ArticleCard';
import { relatedFor, type RelatedCandidate } from '@/lib/related';
import { PRICE_READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';
import { AFFILIATE_NOTE } from '@/lib/affiliate-disclosure';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { notFound } from 'next/navigation';
import { ArticleMarkdown } from '@/components/content/ArticleMarkdown';
import { createServerClient, supabaseRead as supabase } from '@/lib/supabase';
import { READ_REVALIDATE_SECONDS, bestInStock, badgeEligible } from '@/lib/price-freshness';
import { formatDate, formatPrice, whatsappShareUrl, twitterShareUrl, socialCardImage } from '@/lib/utils';
import { HERO_FALLBACK_PICTURE } from '@/lib/visitor-pictures';
import { MASCOTS } from '@/lib/brand';
import { ToycraDiscountBanner } from '@/components/ui/ToycraDiscountBanner';
import { Byline } from '@/components/content/Byline';
import { JsonLd } from '@/components/JsonLd';
import { buildReviewSchema } from '@/lib/schemas';
import { getStores, storeLabels } from '@/lib/stores';
import { TrackedLink } from '@/components/analytics/TrackedLink';
import { computeIndiaStatus, indiaStatusLine, RETIRED_IN_INDIA_DAYS, HUNT_IT_LINE } from '@/lib/india-status';
import { type ReviewDealSummary } from '@/lib/price-summary';
import { waitDiscountLine } from '@/lib/verdict-notes';
import { PriceAsOfNote } from '@/components/content/PriceAsOfNote';
import { hasTypedStorePrice } from '@/lib/price-as-of';
import { isKnownMissingImage } from '@/lib/missing-images';
// Durable-cache guard (2026-07-02): Netlify's Next runtime persists rendered
// pages ACROSS deploys when no revalidate is set — d25c73b deployed green but
// served stale for hours. Hourly ISR caps staleness at 60 min, permanently.
export const revalidate = 86400;
// Supabase reads here expire hourly via per-read `next.revalidate`
// (supabaseRead / createServerClient({ revalidate }) -- src/lib/supabase.ts),
// NOT fetchCache='default-cache', which cached them until the next deploy.

// Netlify credit audit (2026-08-29): same missing-generateStaticParams gap
// as /news/[slug] — see that file's comment for the full explanation.
// Confirmed via a real production build: this route showed `ƒ` (full SSR
// per request) despite the revalidate export above. Empty array: 177
// reviews rows, no per-review traffic-ranking data to justify a bounded
// static list (same reasoning as /sets/[slug]).
export async function generateStaticParams() {
  return staticParamsForBuild<{ slug: string }>([], { slug: 'no-storage-build-probe' });
}

interface Props { params: Promise<{ slug: string }> }

// Stores come from the retailer registry (FP5.1, src/lib/stores.ts).

// Verdict-driven badge — NOT rating-driven. A null rating (IMPORT ONLY: an
// availability call, not a quality score) still needs a badge that reflects
// what the review actually says. WAIT is deliberately neutral (no badge) —
// it's neither a recommendation nor a rejection.
function verdictBadge(verdict: string | null): { emoji: string; label: string; className: string } | null {
  switch ((verdict || '').trim().toUpperCase()) {
    case 'BUY NOW':      return { emoji: '👍', label: 'Recommended', className: 'bg-deal-green text-white' };
    case 'AVOID':        return { emoji: '👎', label: 'Skip It',     className: 'bg-warning-orange text-white' };
    case 'IMPORT ONLY':  return { emoji: '🌍', label: 'Import Only', className: 'bg-accent text-dark' };
    case 'HUNT IT':      return { emoji: '🔎', label: 'Hunt It',     className: 'bg-primary text-white' };
    case 'SKIP':         return { emoji: '👎', label: 'Skip It',     className: 'bg-warning-orange text-white' };
    default:              return null; // WAIT, or anything unrecognized — neutral, no badge
  }
}

// Review copies (24 hours, one per address; cleared when the review is published or edited). A missing review is kept in this
// Worker's memory only. The prices are a separate copy per set, on the 4-hour price clock (loadReviewPrices below).
const loadReviewMeta = changeCheckedCache(async (slug: string) => {
  const data = mustOne(await supabase.from('reviews').select('*, sets(name)').eq('slug', slug).not('published_at', 'is', null).single());
  return data ?? null;
}, ['review_meta'], { revalidate: ARTICLE_COPY_SECONDS }, (slug: string) => changeKey.review(slug), (v) => (v ? ARTICLE_COPY_SECONDS : 0));

const loadReviewPage = changeCheckedCache(async (slug: string) => {
  const review = mustOne(await supabase
    .from('reviews')
    .select('*, sets(*)')
    .eq('slug', slug)
    .single());
  if (!review) return { review: null, relatedReviews: [] as any[] };

  // Step 4 (D-2026-11-30-03): up to four published reviews of the same theme, newest first, never this one.
  const reviewTheme: string | null = review.sets?.theme ?? null;
  let relatedReviews: any[] = [];
  if (reviewTheme) {
    const themeRows = must(await supabase
      .from('reviews')
      .select('id, slug, title, rating, excerpt, published_at, sets!inner(name, set_number, theme, image_url, rebrickable_id)')
      .eq('sets.theme', reviewTheme)
      .not('published_at', 'is', null)
      .neq('slug', slug)
      .order('published_at', { ascending: false })
      .limit(8));
    const reviewCandidates: Array<RelatedCandidate & { row: any }> = (themeRows ?? []).map((r: any) => ({
      kind: 'review',
      slug: r.slug,
      published: true,
      published_at: r.published_at,
      set_numbers: [],
      tags: [reviewTheme],
      row: { ...r, set: r.sets },
    }));
    relatedReviews = relatedFor(
      { kind: 'review', slug, set_numbers: [], tags: [reviewTheme] },
      reviewCandidates,
      4,
    ).map((x) => x.row);
  }
  return { review, relatedReviews };
}, ['review_page'], { revalidate: ARTICLE_COPY_SECONDS }, (slug: string) => changeKey.review(slug), (v) => (v.review ? ARTICLE_COPY_SECONDS : 0));

const loadSetRef = storedCache(async (setNumber: string) => {
  const data = mustOne(await supabase.from('sets').select('set_number, name').eq('set_number', setNumber).single());
  return data ?? null;
}, ['set_ref'], { revalidate: ARTICLE_COPY_SECONDS }, (v) => (v ? ARTICLE_COPY_SECONDS : 0));

// The review's prices for one set: the store prices, the recent stock events and the deal tier. One copy per set on the 4-hour
// price clock, so a shown price is never older than the price bound allows.
// The stock history of the set (last 14 days, for the India status line): the only copy here, 4 hours on the price clock.
// Prices are not in it: the store prices and the deal tier come from the one shared price list (price-index).
const loadReviewStockHistory = storedCache(async (setNumber: string, trackedIds: string[]) => {
  const priceClient = createServerClient({ revalidate: PRICE_READ_REVALIDATE_SECONDS });
  const since = new Date(Date.now() - RETIRED_IN_INDIA_DAYS * 864e5).toISOString();
  // Item 0: stock activity in the last 14 days (India status input). The function returns the
  // newest 200 rows for the set (the function's cap); the window is applied here.
  const historyRows = must(await priceClient.rpc('get_price_history', { p_set_number: setNumber, p_limit: 200 }));
  const history = ((historyRows ?? []) as { store_id: string; recorded_at: string }[]).filter((h) => h.recorded_at >= since);
  const tracked = new Set(trackedIds);
  return history.filter((h) => tracked.has(h.store_id)).map((h) => h.recorded_at);
}, ['review_stock_history'], { revalidate: LIST_CLOCKS.priceList / 1000 });

/** The review's price data: store prices and the deal tier from the shared price list (by set number), and the stock history. */
export async function loadReviewPrices(setNumber: string, trackedIds: string[]) {
  const idx = await readPriceIndex();
  const enabled = await enabledStoreIds();
  return {
    storePrices: keepEnabled(idx.bySet.get(setNumber) ?? [], enabled) as any[],
    summary: ((sum) => (sum ? { deal_tier: (sum.deal_tier ?? null) as ReviewDealSummary['deal_tier'] } : null))(idx.summaries.get(setNumber)),
    recentStockEventsAt: await loadReviewStockHistory(setNumber, trackedIds),
  };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params;
  const review = await loadReviewMeta(params.slug);
  if (!review) return { title: 'Review Not Found' };
  const ratingBlurb = review.rating != null ? `${review.rating}/5 stars. ` : '';
  // issue #109: review.sets is null whenever a review has no matched catalog
  // set, and review.title (the fallback) is often already a full, pre-written
  // title that starts with "LEGO" itself -- unconditionally prepending "LEGO "
  // then doubled it ("LEGO LEGO ..."). setName is the single source of truth
  // for both the title fields below and the description (which previously
  // read review.sets?.name directly with no fallback at all, producing the
  // literal string "the LEGO undefined." whenever sets was null -- same root
  // cause, fixed in the same pass since it's the same missing-fallback bug).
  const setName = review.sets?.name || review.title;
  const productName = /^lego\b/i.test(setName) ? setName : `LEGO ${setName}`;
  return buildMetadata({
    title: `${productName} Review — Is It Worth Buying in India?`,
    description: `Our honest verdict on the ${productName}. ${ratingBlurb}Read the full review including price comparison and buying advice for India.`,
    path: `/reviews/${params.slug}`,
    image: socialCardImage(review.hero_image, HERO_FALLBACK_PICTURE),
    ogTitle: `${productName} Review — Bricks of India`,
    ogDescription: `${ratingBlurb}Honest verdict with live India price comparison.`,
    ogType: 'article',
  });
}

export default async function ReviewPage(props: Props) {
  const stores = await getStores();
  const TRACKED_STORES = stores.map((st) => ({ id: st.id, name: st.name }));
  const STORE_NAMES = storeLabels(stores);
  const params = await props.params;
  const { review, relatedReviews } = await loadReviewPage(params.slug);
  if (!review) notFound();

  const set = review.sets;
  const cleanContent = review.content
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^THE [A-Z\s]+$/gm, '')
    .trim();

  // Store prices — full map for all tracked stores (mirrors sets/[slug]/page.tsx pattern)
  const storePriceMap = new Map<string, { store_id: string; price_inr: number | null; in_stock: boolean; product_url: string; scraped_at: string }>();
  let recentStockEventsAt: string[] = [];
  let priceSummary: ReviewDealSummary | null = null;
  if (set?.set_number) {
    const p = await loadReviewPrices(set.set_number, TRACKED_STORES.map((t) => t.id));
    priceSummary = p.summary;
    for (const sp of p.storePrices) storePriceMap.set(sp.store_id, sp);
    recentStockEventsAt = p.recentStockEventsAt;
  }
  const activePrices = TRACKED_STORES
    .map(s => storePriceMap.get(s.id))
    .filter((sp): sp is { store_id: string; price_inr: number; in_stock: boolean; product_url: string; scraped_at: string } =>
      sp != null && sp.price_inr != null);
  const hasPrices = activePrices.length > 0;
  // PR-A: best price = cheapest in-stock row only (no sold-out fallback);
  // highlighted only while fresh (<= PRICE_STALE_HOURS).
  const bestStorePrice = bestInStock(activePrices);
  const bestIsBadged = badgeEligible(bestStorePrice);

  // GWP pricing rule (BOI Fix Brief issue #78, decided by Abhinav): the
  // store_prices check above is ALWAYS the first and only source of truth
  // for whether to show a price — is_gwp never suppresses a real listed
  // price (see 40896/40891, both GWP-origin sets a tracked store sells
  // standalone). is_gwp + gwp_parent_set_number only kick in here, as a
  // fallback explanation, when store_prices genuinely has nothing.
  let gwpParentSet: { set_number: string; name: string } | null = null;
  if (!hasPrices && set?.is_gwp && set?.gwp_parent_set_number) {
    gwpParentSet = await loadSetRef(set.gwp_parent_set_number);
  }

  const stars = review.rating != null ? '★'.repeat(review.rating) + '☆'.repeat(5 - review.rating) : null;
  const badge = verdictBadge(review.verdict);
  // Item 0 (India-only rule): availability wording comes only from the India
  // status. "Retired" is never a verdict; a legacy RETIRED verdict is not shown.
  const indiaStatus = computeIndiaStatus({
    legoRetired: set?.retired === true,
    listings: TRACKED_STORES.flatMap((t) => {
      const sp = storePriceMap.get(t.id);
      return sp ? [{ storeName: t.name, inStock: sp.in_stock === true }] : [];
    }),
    recentStockEventsAt,
  });
  const availabilityLine = indiaStatusLine(indiaStatus);
  const isLegacyRetiredVerdict = (review.verdict || '').trim().toUpperCase() === 'RETIRED';
  const discountLine = waitDiscountLine(review.verdict, priceSummary);
  const shownVerdict = isLegacyRetiredVerdict
    ? (availabilityLine ?? 'Sold in India: see prices below (we check them daily).')
    : review.verdict;
  const shareUrl = `https://bricksofindia.com/reviews/${params.slug}`;
  const waText = `Just read this LEGO review on Bricks of India — use ABHINAV12 for 12% off full-price sets at Toycra!`;

  return (
    <div className="bg-white min-h-screen">
      <JsonLd data={buildReviewSchema(review, review.title, set, activePrices, STORE_NAMES, params.slug)} />
      {/* Hero */}
      <div className="bg-dark py-12 px-4">
        <div className="max-w-site mx-auto">
          <nav className="text-sm text-gray-400 flex items-center gap-2 mb-4">
            <Link href="/" className="hover:text-primary">Home</Link>
            <span>/</span>
            <Link href="/reviews" className="hover:text-primary">Reviews</Link>
            <span>/</span>
            <span className="text-gray-200">{review.title}</span>
          </nav>
          <div className="flex items-center gap-3 mb-3">
            {stars != null && (
              <>
                <span className="text-primary text-2xl">{stars}</span>
                <span className="text-gray-400">{`(${review.rating}/5)`}</span>
              </>
            )}
            {badge && (
              <span className={`font-bold text-sm px-3 py-1 rounded-full ${badge.className}`}>
                {badge.emoji} {badge.label}
              </span>
            )}
          </div>
          <h1 className="font-heading text-white text-5xl md:text-6xl mb-2">{review.title}</h1>
          <Byline publishedAt={review.published_at} updatedAt={review.updated_at} onDark />
        </div>
      </div>

      <div className="max-w-site mx-auto px-4 py-10">
        <div className="grid lg:grid-cols-3 gap-10">
          <div className="lg:col-span-2">
            {/* YouTube embed */}
            {review.youtube_url && (
              <div className="aspect-video rounded-2xl overflow-hidden mb-8 shadow-xl">
                <iframe
                  src={review.youtube_url.replace('watch?v=', 'embed/')}
                  title={review.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full"
                />
              </div>
            )}

            {/* Review content */}
            {hasTypedStorePrice(cleanContent) && (
              <PriceAsOfNote date={formatDate(review.published_at)} href={set?.set_number && set.name ? `/sets/${canonicalSetSlugFor(set)}` : '/deals'} />
            )}
            <div className="prose prose-gray max-w-none font-body leading-relaxed text-gray-700 mb-8 prose-p:mb-5 prose-p:leading-relaxed prose-headings:mt-8 prose-headings:mb-3 prose-h2:text-2xl prose-h3:text-xl">
              <ArticleMarkdown>{cleanContent}</ArticleMarkdown>
            </div>

            {/* Verdict */}
            <div className="border-2 border-dark rounded-2xl p-6 mb-8">
              <div className="flex items-start gap-4">
                <Image
                  src={
                    badge?.label === 'Recommended' ? MASCOTS.red.thumbsUp
                    : badge?.label === 'Skip It'    ? MASCOTS.red.thumbsDown
                    : MASCOTS.red.judging // WAIT, IMPORT ONLY, or no rating — neutral/evaluating pose, not a thumbs verdict
                  }
                  alt="Verdict"
                  width={80}
                  height={80}
                  className="object-contain shrink-0"
                />
                <div>
                  <h3 className="font-heading text-dark text-2xl mb-1">BRICKS OF INDIA SAYS:</h3>
                  <p className="font-bold text-lg text-dark">{shownVerdict}</p>
                  {discountLine && <p className="text-sm text-dark mt-1">{discountLine}</p>}
                  {stars != null && (
                    <div className="mt-2 flex items-center gap-2">
                      <span className="text-primary text-xl">{stars}</span>
                      <span className="font-price font-bold text-dark">{`${review.rating}/5`}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Share */}
            <div className="flex gap-3 mb-8">
              <a href={whatsappShareUrl(waText, shareUrl)} target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-2 bg-[#25D366] text-white font-bold px-4 py-2 rounded-lg text-sm">
                <span>📱</span> WhatsApp
              </a>
              <a href={twitterShareUrl(review.title, shareUrl)} target="_blank" rel="noopener noreferrer"
                className="flex items-center gap-2 bg-dark text-white font-bold px-4 py-2 rounded-lg text-sm">
                <span>🐦</span> Twitter
              </a>
            </div>

            <ToycraDiscountBanner variant="compact" />
          </div>

          {/* Sidebar */}
          <div>
            {set && (
              <div className="sticky top-20">
                <div className="bg-light-grey rounded-2xl p-4 border-2 border-border mb-6">
                  <Image
                    src={(() => {
                      const u = set.image_url ??
                        (set.rebrickable_id ? `https://cdn.rebrickable.com/media/sets/${set.rebrickable_id}.jpg` : null);
                      return !u ? '/mascots/blue-fig-confused.png' : isKnownMissingImage(u) ? '/images/lego-placeholder.svg' : u;
                    })()}
                    alt={set.name}
                    width={300}
                    height={300}
                    className="w-full object-contain mb-3"
                    unoptimized
                  />
                  <h3 className="font-heading text-dark text-xl mb-1">{set.name}</h3>
                  <p className="font-price text-gray-600 text-sm mb-3">Set #{set.set_number}</p>

                  {/* Store prices — always checked first (issue #78: store_prices
                      is the sole source of truth for whether a price shows, GWP
                      status never overrides a real listing). Only when no tracked
                      store has this set's own set_id AND it's a confirmed GWP do
                      we replace the per-store grid with an explanation instead of
                      a bare "Not listed" for every row. */}
                  <div className="border-t border-border pt-3 mb-3">
                    <p className="text-xs text-gray-400 uppercase tracking-wide font-bold mb-2">Prices in India</p>
                    {!hasPrices && set.is_gwp ? (
                      <p className="text-sm text-dark">
                        This is a Gift-with-Purchase
                        {gwpParentSet ? (
                          <>
                            {' '}— LEGO includes it free with a qualifying purchase of{' '}
                            <Link
                              href={`/sets/${canonicalSetSlugFor(gwpParentSet)}`}
                              className="text-primary font-bold hover:underline"
                            >
                              {gwpParentSet.name} (#{gwpParentSet.set_number})
                            </Link>.
                          </>
                        ) : (
                          ', included free above a LEGO.com spend threshold during a promotional period.'
                        )}{' '}
                        It isn&apos;t sold on its own, so there&apos;s no store price to compare.
                      </p>
                    ) : (
                    <div className="space-y-2">
                      {/* 3 Oct 2026: a plain line when no store we compare sells the set. */}
                      {!hasPrices && (
                        <p className="text-sm text-dark">
                          Not sold by {TRACKED_STORES.map((s) => s.name).join(' or ')} right now. Your wallet gets the day off; the price shows up here once either store lists it.
                        </p>
                      )}
                      {TRACKED_STORES.map((store) => {
                        const sp = storePriceMap.get(store.id);
                        if (!sp?.price_inr) {
                          return (
                            <div key={store.id} className="flex items-center justify-between">
                              <span className="text-sm text-dark">{store.name}</span>
                              <span className="text-xs text-gray-400">Not listed</span>
                            </div>
                          );
                        }
                        const isBest = bestIsBadged && sp.store_id === bestStorePrice?.store_id;
                        return (
                          <div key={store.id} className="flex items-center justify-between">
                            <span className="text-sm text-dark">{store.name}</span>
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-price text-sm font-bold ${isBest ? 'text-deal-green' : 'text-dark'}`}
                                data-best-price={isBest ? sp.price_inr : undefined}
                              >
                                {formatPrice(sp.price_inr)}
                              </span>
                              {sp.in_stock ? (
                                <TrackedLink
                                  event="click_store_listing"
                                  params={{ page_type: 'review', store: sp.store_id, store_name: storeLabels(stores)[sp.store_id] ?? sp.store_id, set_number: set.set_number }}
                                  href={sp.product_url}
                                  target="_blank"
                                  rel="noopener noreferrer sponsored"
                                  className="text-xs font-bold text-primary hover:underline"
                                >
                                  Buy →
                                </TrackedLink>
                              ) : (
                                <span className="text-xs text-gray-400">OOS</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    )}
                    {bestStorePrice?.in_stock && (
                      <TrackedLink
                        event="click_store_listing"
                        params={{ page_type: 'review', store: bestStorePrice.store_id, store_name: storeLabels(stores)[bestStorePrice.store_id] ?? bestStorePrice.store_id, set_number: set.set_number }}
                        href={bestStorePrice.product_url}
                        target="_blank"
                        rel="noopener noreferrer sponsored"
                        className="block w-full text-center bg-deal-green text-white font-bold py-2 rounded-lg hover:opacity-90 transition-opacity text-sm mt-3"
                      >
                        Buy Now →
                      </TrackedLink>
                    )}
                  </div>

                  <Link href={`/sets/${canonicalSetSlugFor({ set_number: set.set_number, name: set.name ?? '' })}`}
                    className="block w-full text-center bg-primary text-white font-bold py-2.5 rounded-lg hover:bg-yellow-400 hover:text-dark transition-colors text-sm">
                    Compare Prices →
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* FAQ */}
        <div className="max-w-2xl mt-8">
          <h2 className="font-heading text-dark text-3xl mb-4">FREQUENTLY ASKED QUESTIONS</h2>
          <div className="space-y-3">
            {[
              {
                q: `Is ${set?.name || 'this set'} worth buying in India in 2026?`,
                a: [
                  isLegacyRetiredVerdict ? null : review.verdict,
                  review.rating != null ? `Our rating: ${review.rating}/5.` : null,
                  badge?.label === 'Recommended' ? "Yes, we think it's a solid purchase."
                    : badge?.label === 'Skip It' ? "We'd recommend waiting for a better deal or considering alternatives."
                    : badge?.label === 'Hunt It' ? (indiaStatus.kind === 'retired' ? `${HUNT_IT_LINE} No Indian store has it in stock right now.` : 'An Indian store lists it again: compare the prices on this page (we check them daily).')
                    : badge?.label === 'Import Only' ? "It's not officially sold in India yet, so factor in import costs and timelines before buying."
                    : availabilityLine ?? (isLegacyRetiredVerdict
                      ? 'It is sold in India: compare the prices on this page (we check them daily).'
                      : "We'd suggest waiting for a better price before buying."),
                ].filter(Boolean).join(' '),
              },
              {
                q: `Where can I buy ${set?.name || 'this set'} cheapest in India?`,
                a: bestStorePrice
                  ? `Based on our latest tracking, ${TRACKED_STORES.find(s => s.id === bestStorePrice?.store_id)?.name ?? 'a tracked store'} has the best price. ${AFFILIATE_NOTE}`
                  : `Check Toycra and LEGO.in for current prices. ${AFFILIATE_NOTE}`,
              },
              {
                q: `What is the price of ${set?.name || 'this set'} in India?`,
                a: set?.lego_mrp_inr && set.mrp_verified
                  ? `The confirmed LEGO India MRP is ₹${set.lego_mrp_inr.toLocaleString('en-IN')}. Some stores may sell at a discount. Compare prices above.`
                  : hasPrices
                  ? `LEGO's official MRP for ${set?.name || 'this set'} isn't confirmed. The current store price is shown on this page.`
                  : set?.lego_mrp_inr
                  ? `Official Indian pricing hasn't been announced yet.`
                  : 'Check our price comparison tool for current prices across Indian stores.',
              },
              {
                q: `How many pieces does ${set?.name || 'this set'} have?`,
                a: set?.pieces
                  ? `${set.name} has ${set.pieces.toLocaleString()} pieces. ${set.pieces > 1000 ? "That's a serious build — budget at least a weekend." : 'A manageable build for most experience levels.'}`
                  : 'Check the product listing for piece count details.',
              },
              {
                q: `Is ${set?.name || 'this set'} suitable for adults?`,
                a: `${set?.age_range ? `The official age range is ${set.age_range}, but` : ''} LEGO is genuinely for all ages. We think adults arguably enjoy it more — no one judges you for reading the instructions.`,
              },
            ].map((faq, i) => (
              <details key={i} className="border-2 border-border rounded-xl overflow-hidden">
                <summary className="px-4 py-3 font-bold text-dark cursor-pointer hover:bg-light-grey transition-colors">{faq.q}</summary>
                <div className="px-4 py-3 bg-light-grey text-gray-600 font-body text-sm">{faq.a}</div>
              </details>
            ))}
          </div>
        </div>
      </div>
      {relatedReviews.length > 0 && (
        <section className="max-w-site mx-auto px-4 pb-10">
          <h2 className="font-heading text-dark text-2xl mb-4">Related reviews</h2>
          <div className="grid gap-4 md:grid-cols-2">
            {relatedReviews.map((r: any) => <ReviewCard key={r.id} review={r} />)}
          </div>
        </section>
      )}
    </div>
  );
}
