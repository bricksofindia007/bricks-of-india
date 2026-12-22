import Image from 'next/image';
import Link from 'next/link';
import { PRICE_READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { SearchBar } from '@/components/ui/SearchBar';
import { ToycraDiscountBanner } from '@/components/ui/ToycraDiscountBanner';
import { NewsletterSignup } from '@/components/ui/NewsletterSignup';
import { YouTubeSection } from '@/components/ui/YouTubeSection';
import { SetCard } from '@/components/sets/SetCard';
import { ArticleCard, ReviewCard } from '@/components/content/ArticleCard';
import { NEWS_CARD_COLS, REVIEW_CARD_COLS, toNewsCard } from '@/lib/article-cards';
import { YoutubeStrip } from '@/components/content/YoutubeStrip';
import { ImageWithFallback } from '@/components/ui/ImageWithFallback';
import { TricolourStripe } from '@/components/ui/TricolourStripe';
import { TaglineChip } from '@/components/ui/Taglines';
import { LabStrip } from '@/components/ui/LabStrip';
import { BRAND, MASCOTS, THEMES } from '@/lib/brand';
import { supabaseRead as supabase, createServerClient } from '@/lib/supabase';
import { READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';
import { getDeals, storeName } from '@/lib/price-summary';
import { SaleBanner } from '@/components/sales/SaleBanner';
import { TrackedLink } from '@/components/analytics/TrackedLink';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { pickTodayDeal, todayLine } from '@/lib/today-strip';

export const revalidate = 86400; // re-fetch from Supabase at most once a day
// Supabase reads here expire hourly via per-read `next.revalidate`
// (supabaseRead / createServerClient({ revalidate }) -- src/lib/supabase.ts),
// NOT fetchCache='default-cache', which cached them until the next deploy.

export const metadata: Metadata = buildMetadata({
  title: 'Bricks of India — LEGO Price Comparison & Reviews in India 2026',
  description: `Compare LEGO prices across India's top stores. Plus honest reviews and guides. ${BRAND.tagline}.`,
  path: '/',
  absoluteTitle: true,
});

async function getHomepageData() {
  const svc = createServerClient({ revalidate: PRICE_READ_REVALIDATE_SECONDS });

  // PR-B: "LATEST DEALS" shows real deals -- the 8 biggest discounts from
  // public.set_price_summary (locked rules R2/R3), not merely in-stock sets.
  // The homepage must not fail because of this section: on a read error the
  // section is simply hidden (sets.length === 0).
  // #204: the "Active deals" stat is the length of this same list -- the
  // exact source and filters /deals renders (set_price_summary.deal_tier:
  // in stock, fresh, >= 10% below the anchor). On a read error the
  // count is null and the stat is hidden; never a hardcoded fallback number.
  const allDeals = await getDeals(svc).catch((e) => { console.error('[home] deals read failed:', e?.message ?? e); return null; });
  const dealCount = allDeals ? allDeals.length : null;
  const topDeals = (allDeals ?? []).slice(0, 8);
  const dealSummaries = new Map(topDeals.map((d) => [d.set_id, d]));
  const dealSetNums = topDeals.map((d) => d.set_id);

  const [setsRes, reviewsRes, newsRes, guidesRes, featuredVideosRes, setsCountRes, newsCountRes, reviewsCountRes, cmfCountRes] = await Promise.allSettled([
    dealSetNums.length > 0
      ? supabase
          .from('sets')
          .select('id, set_number, name, theme, year, pieces, image_url, age_range, lego_mrp_inr, mrp_verified')
          .in('set_number', dealSetNums)
          .limit(8)
      : Promise.resolve({ data: [] }),
    supabase
      .from('reviews')
      .select(REVIEW_CARD_COLS)
      .not('published_at', 'is', null)
      .order('published_at', { ascending: false })
      .limit(3),
    supabase
      .from('news_articles')
      .select(NEWS_CARD_COLS)
      .order('published_at', { ascending: false })
      .limit(3),
    // Nav & Content Overhaul (2026-08-09): "GUIDES & OPINION" replaced with
    // a genuine Latest Guides section pulling the merged guides table (was:
    // blog_posts, unfiltered -- never actually guaranteed Opinion content,
    // and none of guides' own 9 rows ever appeared here). Opinion no longer
    // gets a dedicated homepage block -- it surfaces inline in Latest News
    // below (news_articles is queried unfiltered by category already, so
    // Opinion rows appear there automatically once migrated).
    supabase
      .from('guides')
      .select('slug, title, category, excerpt, featured_image_url, published_at, read_time_minutes') // no full text
      .order('published_at', { ascending: false })
      .limit(3),
    supabase
      .from('featured_videos')
      .select('youtube_video_id, title')
      .eq('is_active', true)
      .order('display_order', { ascending: true })
      .limit(3),
    supabase.from('sets').select('*', { count: 'exact', head: true }),
    supabase.from('news_articles').select('id', { count: 'exact', head: true }),
    supabase.from('reviews').select('id', { count: 'exact', head: true }),
    // #379: same table /minifig-hq renders (every cmf_figures row).
    supabase.from('cmf_figures').select('*', { count: 'exact', head: true }),
  ]);

  const setsCount = setsCountRes.status === 'fulfilled' ? (setsCountRes.value.count ?? 0) : 0;
  const newsCount = newsCountRes.status === 'fulfilled' ? (newsCountRes.value.count ?? 0) : 0;
  const reviewsCount = reviewsCountRes.status === 'fulfilled' ? (reviewsCountRes.value.count ?? 0) : 0;
  // #379: live CMF figure count; null (tile hidden) if the read fails --
  // never a hardcoded fallback number.
  const cmfCount = cmfCountRes.status === 'fulfilled' && !cmfCountRes.value.error && cmfCountRes.value.count != null
    ? cmfCountRes.value.count : null;
  const sets = (setsRes.status === 'fulfilled' ? ((setsRes.value as any).data || []) : [])
    .sort((a: any, b: any) => dealSetNums.indexOf(a.set_number) - dealSetNums.indexOf(b.set_number));

  const guides = guidesRes.status === 'fulfilled' ? ((guidesRes.value as any).data || []) : [];
  // Normalize to ArticleCard's CardArticle shape: featured_image_url ->
  // hero_image (the field guides pages actually render, see
  // src/app/guides/page.tsx), nullable content/excerpt coalesced to '' —
  // readingTime()/stripMarkdown() both call string methods directly with
  // no null guard.
  const guideCards = guides.map((g: any) => ({
    slug: g.slug,
    title: g.title,
    category: g.category ?? 'Guide',
    excerpt: g.excerpt ?? '',
    // the stored reading time, as the guides page shows it (the full text is no longer read here).
    reading_time: g.read_time_minutes ? `${g.read_time_minutes} min read` : undefined,
    hero_image: g.featured_image_url ?? null,
    published_at: g.published_at,
  }));

  return {
    sets,
    dealSummaries,
    todayPick: FEATURE_FLAGS.todayStripHomepage ? pickTodayDeal(topDeals) : null,
    reviews: reviewsRes.status === 'fulfilled' ? (reviewsRes.value.data || []) : [],
    news: newsRes.status === 'fulfilled' ? ((newsRes.value.data as any[]) || []).map(toNewsCard) : [],
    guides: guideCards,
    featuredVideos: featuredVideosRes.status === 'fulfilled' ? ((featuredVideosRes.value as any).data || []) : [],
    setsCount,
    newsCount,
    reviewsCount,
    dealCount,
    cmfCount,
  };
}

export default async function HomePage() {
  const { sets, dealSummaries, todayPick, reviews, news, guides, featuredVideos, setsCount, newsCount, reviewsCount, dealCount, cmfCount } = await getHomepageData();

  return (
    <div className="bg-white">
      <SaleBanner />
      {/* ── HERO ─────────────────────────────────────────────────────────────── */}
      <section
        className="relative overflow-hidden"
        style={{
          background: 'linear-gradient(180deg, var(--boi-sky) 0%, var(--boi-sky-light) 100%)',
          minHeight: 'clamp(420px, 50vw, 560px)',
        }}
      >
        {/* Banner image — object-fit cover, anchored to top so logo text is always visible */}
        <div className="absolute inset-0">
          <Image
            src="/brand/hero-banner.png"
            alt="Bricks of India — LEGO price comparison India"
            fill
            priority
            sizes="100vw"
            className="object-cover"
            style={{ objectPosition: '50% 0%' }}
          />
        </div>

        {/* Bottom-fade overlay so navy text stays readable */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(to top, rgba(168,216,237,0.92) 0%, rgba(168,216,237,0.55) 45%, transparent 75%)',
          }}
        />

        {/* Text + CTAs — anchored to bottom of section */}
        <div
          className="relative z-10 flex flex-col items-center justify-end px-4 pb-12 text-center w-full"
          style={{ minHeight: 'clamp(420px, 50vw, 560px)' }}
        >
          <TaglineChip className="mb-3" />
          <h1
            className="mb-2 leading-tight"
            style={{
              fontFamily: 'var(--font-fredoka)',
              fontWeight: 700,
              fontSize: 'clamp(1.75rem, 5vw, 3rem)',
              color: 'var(--boi-navy)',
            }}
          >
            India&apos;s first LEGO® price comparison
          </h1>
          <p
            className="mb-6 font-body"
            style={{
              fontSize: 'clamp(1rem, 2.5vw, 1.25rem)',
              color: 'var(--boi-navy)',
              opacity: 0.85,
            }}
          >
            Every set. Every store.
          </p>

          {/* CTAs */}
          <div className="flex flex-col xs:flex-row gap-3 justify-center">
            <Link
              href="/sets"
              style={{
                background: 'var(--boi-red)',
                color: '#fff',
                boxShadow: '0 3px 0 var(--boi-red-dark)',
                fontFamily: 'var(--font-fredoka)',
                fontWeight: 700,
                fontSize: '1rem',
              }}
              className="px-7 py-3 rounded-xl transition-opacity hover:opacity-90 whitespace-nowrap"
            >
              Find cheapest price →
            </Link>
            <Link
              href="/sets"
              style={{
                background: '#fff',
                color: 'var(--boi-navy)',
                border: '2px solid var(--boi-navy)',
                boxShadow: '0 3px 0 var(--boi-navy)',
                fontFamily: 'var(--font-fredoka)',
                fontWeight: 700,
                fontSize: '1rem',
              }}
              className="px-7 py-3 rounded-xl transition-opacity hover:opacity-90 whitespace-nowrap"
            >
              Browse 2026 sets
            </Link>
          </div>
        </div>

        {/* Tricolour stripe — bottom edge of hero */}
        <TricolourStripe height={12} className="absolute bottom-0 left-0 right-0" />
      </section>

      {/* ── THE LAB STRIP ────────────────────────────────────────────────────── */}
      <LabStrip />

      {/* ── STATS BAND ───────────────────────────────────────────────────────── */}
      <section className="py-6 px-4 bg-white border-b border-border">
        <div className="max-w-site mx-auto">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {/* Live set count */}
            <Link
              href="/sets"
              className="rounded-xl px-4 py-4 text-center transition-opacity hover:opacity-80"
              style={{ border: '2px solid #FFC72C', background: 'rgba(255,199,44,0.12)' }}
            >
              <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--boi-navy)', fontFamily: 'var(--font-fredoka)', lineHeight: 1.2 }}>
                {Math.floor(setsCount / 1000)},000+
              </div>
              <div style={{ fontSize: '11px', fontWeight: 600, color: '#666', fontFamily: 'var(--font-inter)', textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: '2px' }}>
                Sets tracked
              </div>
            </Link>


            {/* News — clickable */}
            <Link
              href="/news"
              className="rounded-xl px-4 py-4 text-center transition-opacity hover:opacity-80"
              style={{ border: '2px solid #138808', background: 'rgba(19,136,8,0.10)' }}
            >
              <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--boi-navy)', fontFamily: 'var(--font-fredoka)', lineHeight: 1.2 }}>
                {newsCount}+
              </div>
              <div style={{ fontSize: '11px', fontWeight: 600, color: '#666', fontFamily: 'var(--font-inter)', textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: '2px' }}>
                News articles
              </div>
            </Link>

            {/* Deals — clickable; live count, hidden when unavailable (#204) */}
            {dealCount != null && (
            <Link
              href="/deals"
              className="rounded-xl px-4 py-4 text-center transition-opacity hover:opacity-80"
              style={{ border: '2px solid #E30613', background: 'rgba(227,6,19,0.10)' }}
            >
              <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--boi-navy)', fontFamily: 'var(--font-fredoka)', lineHeight: 1.2 }}>
                {dealCount}
              </div>
              <div style={{ fontSize: '11px', fontWeight: 600, color: '#666', fontFamily: 'var(--font-inter)', textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: '2px' }}>
                Active deals
              </div>
            </Link>
            )}

            {/* CMF tracker — clickable; live count, hidden when unavailable (#379) */}
            {cmfCount != null && (
            <Link
              href="/minifig-hq"
              className="rounded-xl px-4 py-4 text-center transition-opacity hover:opacity-80"
              style={{ border: '2px solid #1a2332', background: 'rgba(26,35,50,0.10)' }}
            >
              <div style={{ fontSize: '22px', fontWeight: 800, color: 'var(--boi-navy)', fontFamily: 'var(--font-fredoka)', lineHeight: 1.2 }}>
                {cmfCount}
              </div>
              <div style={{ fontSize: '11px', fontWeight: 600, color: '#666', fontFamily: 'var(--font-inter)', textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: '2px' }}>
                CMF minifigures
              </div>
            </Link>
            )}
          </div>
        </div>
      </section>

      {/* TOYCRA DEAL BANNER */}
      <ToycraDiscountBanner variant="full" />

      {/* PRICE COMPARISON SEARCH */}
      <section className="py-12 px-4 bg-primary-light">
        <div className="max-w-site mx-auto">
          <div className="flex flex-col md:flex-row items-center gap-8">
            <div className="flex-1 text-center md:text-left">
              <h2 className="font-heading text-dark text-5xl mb-3">FIND THE CHEAPEST PRICE IN INDIA</h2>
              <p className="text-text-secondary mb-6 font-body">
                Type a set name or number. We&apos;ll find it across Toycra and LEGO.in.
                We never sleep. Unlike your wallet.
              </p>
              <div className="max-w-xl">
                <SearchBar pageType="home" size="lg" placeholder="Search by name or set number... go on then." />
              </div>
              <p className="text-xs text-gray-400 mt-3">
                Prices may vary. Always verify on store website before purchase.
              </p>
            </div>
            <div className="shrink-0">
              <Image
                src={MASCOTS.blue.pointing}
                alt="Find the best LEGO price"
                width={200}
                height={200}
                className="object-contain"
              />
            </div>
          </div>
        </div>
      </section>

      {todayPick && (() => {
        const s = sets.find((x: any) => x.set_number === todayPick.set_id);
        if (!s) return null;
        return (
          <section className="pt-10 px-4">
            <div className="max-w-site mx-auto">
              <p className="font-body text-dark text-lg">{todayLine(todayPick, s.name, todayPick.store_ids.map((id: string) => storeName(id)))}</p>
            </div>
          </section>
        );
      })()}

      {/* LATEST DEALS */}
      {sets.length > 0 && (
        <section className="py-12 px-4">
          <div className="max-w-site mx-auto">
            <div className="flex items-center justify-between mb-6">
              <h2 className="font-heading text-dark text-4xl">LATEST DEALS</h2>
              <Link href="/deals" className="text-primary font-bold hover:underline text-sm">
                See all deals →
              </Link>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {sets.slice(0, 8).map((set: any) => {
                const summary = dealSummaries.get(set.set_number) ?? null;
                return (
                  <SetCard
                    key={set.id}
                    set={set}
                    bestPrice={summary ? { price_inr: summary.best_price_inr, in_stock: true, scraped_at: summary.best_scraped_at } : null}
                    summary={summary}
                  />
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* BROWSE BY THEME */}
      <section className="py-12 px-4 bg-surface">
        <div className="max-w-site mx-auto">
          <h2 className="font-heading text-dark text-4xl mb-2">BROWSE BY THEME</h2>
          <p className="text-text-secondary mb-6">From Technic to Botanical — whatever destroys your wallet, we&apos;ve got it.</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {THEMES.map((theme) => (
              <Link
                key={theme.slug}
                href={`/themes/${theme.slug}`}
                className="group block bg-white rounded-xl border border-border overflow-hidden hover:shadow-lg transition-all duration-200"
                style={{ '--theme-accent': theme.accentColor } as React.CSSProperties}
              >
                {/* Cover image */}
                <div className="relative overflow-hidden" style={{ aspectRatio: '4/3' }}>
                  <ImageWithFallback
                    srcs={[theme.image, '/theme-cards/_default.webp']}
                    alt={theme.name}
                    fill
                    className="object-cover group-hover:scale-105 transition-transform duration-300"
                    sizes="(max-width: 640px) 50vw, (max-width: 1024px) 33vw, 20vw"
                  />
                  <div
                    className="absolute inset-x-0 bottom-0 h-1"
                    style={{ backgroundColor: theme.accentColor }}
                  />
                </div>
                {/* Label */}
                <div className="px-3 py-2.5">
                  <span className="font-bold text-dark group-hover:text-primary text-sm transition-colors block truncate">
                    {theme.name}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* LATEST REVIEWS */}
      {reviews.length > 0 && (
        <section className="py-12 px-4">
          <div className="max-w-site mx-auto">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="font-heading text-dark text-4xl">LATEST REVIEWS</h2>
                <p className="text-text-secondary text-sm mt-1">Honest. Opinionated. Wallet-aware.</p>
              </div>
              <Link href="/reviews" className="text-primary font-bold hover:underline text-sm">
                All reviews →
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              {reviews.map((review: any) => (
                <ReviewCard key={review.id} review={review} />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* LATEST NEWS */}
      {news.length > 0 && (
        <section className="py-12 px-4 bg-primary-light">
          <div className="max-w-site mx-auto">
            <div className="flex items-center justify-between mb-6">
              <h2 className="font-heading text-dark text-4xl">LATEST NEWS</h2>
              <Link href="/news" className="text-primary font-bold hover:underline text-sm">
                All news →
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              {news.map((article: any) => (
                <ArticleCard key={article.id} article={article} type="news" />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* LATEST GUIDES */}
      {guides.length > 0 && (
        <section className="py-12 px-4">
          <div className="max-w-site mx-auto">
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="font-heading text-dark text-4xl">LATEST GUIDES</h2>
                <p className="text-text-secondary text-sm mt-1">Buying guides, how-tos, and LEGO wisdom.</p>
              </div>
              <Link href="/guides" className="text-primary font-bold hover:underline text-sm">
                All guides →
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              {guides.map((guide: any) => (
                <ArticleCard key={guide.slug} article={guide} type="guides" />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* YOUTUBE STRIP — live videos from RADAR-monitored channels */}
      <YoutubeStrip />

      {/* YOUTUBE */}
      <YouTubeSection videos={featuredVideos} />

      {/* INSTAGRAM */}
      <section className="py-10 px-4 bg-surface">
        <div className="max-w-site mx-auto flex flex-col sm:flex-row items-center justify-between gap-6">
          <div>
            <h2 className="font-heading text-dark text-4xl mb-2">FOLLOW ON INSTAGRAM</h2>
            <p className="text-text-secondary font-body">Set photos, building updates, and unhinged LEGO opinions at 2am.</p>
          </div>
          <TrackedLink
            event="click_instagram"
            params={{ location: 'home_instagram_block' }}
            href={BRAND.instagram}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 inline-flex items-center gap-3 bg-gradient-to-r from-purple-500 via-pink-500 to-orange-400 text-white font-bold px-6 py-3 rounded-xl hover:opacity-90 transition-opacity"
          >
            <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M12 2.2c3.2 0 3.6 0 4.8.1 3.2.1 4.7 1.7 4.8 4.8.1 1.2.1 1.6.1 4.8s0 3.6-.1 4.8c-.1 3.1-1.6 4.7-4.8 4.8-1.2.1-1.6.1-4.8.1s-3.6 0-4.8-.1C3.9 21.4 2.4 19.8 2.3 16.7 2.2 15.5 2.2 15.1 2.2 12s0-3.6.1-4.8C2.4 4.1 3.9 2.5 7.2 2.3 8.4 2.2 8.8 2.2 12 2.2zM12 0C8.7 0 8.3 0 7.1.1 2.7.3.3 2.7.1 7.1 0 8.3 0 8.7 0 12s0 3.7.1 4.9c.2 4.4 2.6 6.8 7 7 1.2.1 1.6.1 4.9.1s3.7 0 4.9-.1c4.4-.2 6.8-2.6 7-7 .1-1.2.1-1.6.1-4.9s0-3.7-.1-4.9C23.7 2.7 21.3.3 16.9.1 15.7 0 15.3 0 12 0zm0 5.8a6.2 6.2 0 100 12.4A6.2 6.2 0 0012 5.8zm0 10.2a4 4 0 110-8 4 4 0 010 8zm6.4-11.8a1.4 1.4 0 100 2.8 1.4 1.4 0 000-2.8z"/>
            </svg>
            @BricksofIndia
          </TrackedLink>
        </div>
      </section>

      {/* NEWSLETTER */}
      <NewsletterSignup />
    </div>
  );
}
