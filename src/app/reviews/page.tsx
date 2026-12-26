import Image from 'next/image';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { supabase } from '@/lib/supabase';
import { ReviewCard } from '@/components/content/ArticleCard';
import { REVIEW_CARD_COLS } from '@/lib/article-cards';
import { cachedList, readAllRows, LIST_CLOCKS } from '@/lib/kv-list-cache';

type ReviewRow = Parameters<typeof ReviewCard>[0]['review'];
import { MASCOTS } from '@/lib/brand';

// P10 revalidate audit (29 Sep): this route had no revalidate of its own and was either built
// once per deploy (its data froze between deploys) or refreshed only as a side effect of a shared
// read. Its cadence is now explicit and checked in CI.
export const revalidate = 3600; // = LIST_PAGE_REVALIDATE_SECONDS (src/lib/route-cadence.ts; segment config must be a literal)

export const metadata: Metadata = buildMetadata({
  title: 'LEGO Reviews India — Honest Verdicts',
  description: 'Honest, opinionated LEGO set reviews for Indian buyers. We tell you exactly what to buy and what to skip. No corporate speak. No fence-sitting.',
  path: '/reviews',
});

// CF-28: the list is one shared KV copy, refreshed every 60 min (LIST_CLOCKS.reviews). Read in full, a page at a time.
// A database error shows the "loading" state, as before (reviews stays null), and nothing is stored.
export default async function ReviewsPage() {
  let reviews: ReviewRow[] | null = null;
  try {
    const readReviewsPage = (from: number, to: number) =>
      supabase
        .from('reviews')
        .select(REVIEW_CARD_COLS)
        .not('published_at', 'is', null)
        .order('published_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to);
    reviews = await cachedList('reviews-list', LIST_CLOCKS.reviews, () => readAllRows<ReviewRow>(readReviewsPage));
  } catch (e) {
    console.error('[reviews] list read failed:', (e as Error).message);
  }

  return (
    <div className="bg-white min-h-screen">
      <div className="py-12 px-4" style={{ background: "var(--boi-sky)" }}>
        <div className="max-w-site mx-auto flex items-center gap-6">
          <div className="flex-1">
            <h1 className="font-heading text-6xl mb-2" style={{ color: "var(--boi-navy)" }}>LEGO reviews</h1>
            <p className="font-body text-lg" style={{ color: "var(--boi-navy)", opacity: 0.75 }}>
              Honest. Opinionated. Wallet-aware. We tell you exactly what&apos;s worth buying in India — and what isn&apos;t.
              No corporate speak. No fence-sitting. On that note, let&apos;s begin.
            </p>
          </div>
          <Image src={MASCOTS.red.reading} alt="Reviews" width={160} height={160} className="object-contain shrink-0 hidden md:block" />
        </div>
      </div>

      <div className="max-w-site mx-auto px-4 py-10">
        {!reviews || reviews.length === 0 ? (
          <div className="text-center py-20">
            <Image src={MASCOTS.blue.phone} alt="Coming soon" width={150} height={150} className="mx-auto mb-4 object-contain" />
            <h2 className="font-heading text-dark text-3xl mb-2">Reviews loading</h2>
            <p className="text-gray-400 font-body">We&apos;re building sets as fast as our wallets allow. Reviews coming soon.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {reviews.map((review) => <ReviewCard key={review.id} review={review} />)}
          </div>
        )}
      </div>
    </div>
  );
}
