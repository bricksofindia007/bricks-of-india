import Link from 'next/link';
import { PRICE_READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { ToycraDiscountBanner } from '@/components/ui/ToycraDiscountBanner';
import { NewsletterSignup } from '@/components/ui/NewsletterSignup';
import { FreshOnly } from '@/components/ui/FreshOnly';
import { TricolourStripe } from '@/components/ui/TricolourStripe';
import { SetImage } from '@/components/sets/SetImage';
import { HeartSlot } from '@/components/saved/CollectionSlots';
import { SaleBanner } from '@/components/sales/SaleBanner';
import { Brick } from '@/components/home/Brick';
import { HomeSearch } from '@/components/home/HomeSearch';
import { HomeDeals } from '@/components/home/HomeDeals';
import { HomeReads } from '@/components/home/HomeReads';
import { HomeWatch } from '@/components/home/HomeWatch';
import { BRAND, THEMES } from '@/lib/brand';
import { LAB_TOOLS } from '@/lib/lab-tools';
import { STORIES, storyPath } from '@/content/brick-stories';
import { storyLabel } from '@/lib/brick-stories';
import { supabaseRead as supabase, createServerClient } from '@/lib/supabase';
import { getDeals, storeName } from '@/lib/price-summary';
import { cachedList, LIST_CLOCKS } from '@/lib/kv-list-cache';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { pickTodayDeal } from '@/lib/today-strip';
import { getHomeCopy } from '@/lib/home-copy';
import { formatPrice, slugify } from '@/lib/utils';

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
  // PR-B: "LATEST DEALS" shows real deals -- the 8 biggest discounts from
  // public.set_price_summary (locked rules R2/R3), not merely in-stock sets.
  // The homepage must not fail because of this section: on a read error the
  // section is simply hidden (sets.length === 0).
  // #204: the "Active deals" stat is the length of this same list -- the
  // exact source and filters /deals renders (set_price_summary.deal_tier:
  // in stock, fresh, >= 10% below the anchor). On a read error the
  // count is null and the stat is hidden; never a hardcoded fallback number.
  // The same shared deals copy as /deals: the home page does not read the whole list on every build.
  const allDeals = await cachedList('deals', LIST_CLOCKS.deals, () => getDeals(createServerClient({ revalidate: PRICE_READ_REVALIDATE_SECONDS }))).catch((e) => { console.error('[home] deals read failed:', e?.message ?? e); return null; });
  const dealCount = allDeals ? allDeals.length : null;
  const topDeals = (allDeals ?? []).slice(0, 8);
  const dealSummaries = new Map(topDeals.map((d) => [d.set_id, d]));
  const dealSetNums = topDeals.map((d) => d.set_id);

  const readDealSets = async (): Promise<{ data: any[] | null }> => {
    if (dealSetNums.length === 0) return { data: [] };
    try {
      const { data } = await supabase
        .from('sets')
        .select('id, set_number, name, theme, year, pieces, image_url, age_range, lego_mrp_inr, mrp_verified')
        .in('set_number', dealSetNums)
        .limit(8);
      return { data: data ?? [] };
    } catch {
      return { data: null };
    }
  };
  const [setDeals, copy] = await Promise.all([readDealSets(), getHomeCopy()]);

  const sets = (setDeals.data ?? [])
    .sort((a: any, b: any) => dealSetNums.indexOf(a.set_number) - dealSetNums.indexOf(b.set_number));

  return {
    sets,
    dealSummaries,
    todayPick: FEATURE_FLAGS.todayStripHomepage ? pickTodayDeal(topDeals) : null,
    copy,
    dealCount,
  };
}

const H2 = 'font-heading text-boi-navy text-[31px] sm:text-[44px] leading-[1.08]';
const WRAP = 'max-w-site mx-auto min-[1100px]:px-5';
const MORE = 'inline-flex items-center min-h-[44px] font-inter font-semibold text-base sm:text-lg text-[#005a99] hover:underline';
const CTA = 'inline-flex items-center min-h-[50px] px-5 sm:px-6 rounded-xl font-heading text-lg whitespace-nowrap';
const RED_CTA = { background: 'var(--boi-red)', boxShadow: '0 3px 0 var(--boi-red-dark)', color: '#fff' };
const YELLOW_CTA = { background: 'var(--boi-yellow)', boxShadow: '0 3px 0 #b98500', color: 'var(--boi-navy)' };

// The four Lab tools on the home page. The Lab menu and /lab list all of them.
const HOME_LAB: { id: string; color: 'red' | 'blue' | 'yellow' | 'green' }[] = [
  { id: 'biryani-index', color: 'red' },
  { id: 'which-set-are-you', color: 'blue' },
  { id: 'budget-calculator', color: 'yellow' },
  { id: 'retirement-radar', color: 'green' },
];

export default async function HomePage() {
  const { sets, dealSummaries, todayPick, copy, dealCount } = await getHomepageData();
  const story = FEATURE_FLAGS.brickStories ? STORIES[0] : undefined;
  const collectionOn = FEATURE_FLAGS.myCollectionPage;
  const newest = copy.stripVideos.find((v) => v.external_id);

  return (
    <div className="bg-white">
      <SaleBanner />

      {/* Who we are, and the search */}
      <section className="bg-boi-yellow">
        <div className="grid grid-cols-1 min-[700px]:grid-cols-2 min-[1921px]:grid-cols-[minmax(0,1fr)_960px]">
          <div className="order-2 min-[700px]:order-1 flex flex-col justify-center px-4 pt-6 pb-8 min-[700px]:px-7 min-[700px]:py-7 min-[1161px]:py-12 min-[1161px]:pr-12 min-[1161px]:pl-[max(28px,calc((100vw-1240px)/2))]">
            <h1 className="font-heading text-boi-navy text-[36px] min-[700px]:text-[34px] min-[900px]:text-[42px] min-[1161px]:text-[clamp(48px,4.3vw,64px)] leading-[1.04] text-balance">
              India&apos;s first LEGO® price comparison
            </h1>
            <p className="font-inter font-medium text-boi-navy text-lg min-[1161px]:text-[23px] mt-2 min-[1161px]:mt-3 mb-5 min-[1161px]:mb-7">Every set. Every store.</p>
            <h2 className="font-heading text-boi-navy text-[21px] min-[1161px]:text-2xl leading-tight mb-2.5">Find the cheapest price in India</h2>
            <HomeSearch />
            <p className="font-inter font-medium text-boi-navy text-base mt-4">
              Type a set name or number. We&apos;ll find it across multiple websites. We never sleep. Unlike your wallet.
            </p>
            <p className="font-inter text-boi-navy text-sm mt-2">
              {copy.setsCount >= 1000 && <><strong>{Math.floor(copy.setsCount / 1000)},000+ sets tracked.</strong>{' '}</>}
              Prices may vary. Always verify on store website before purchase.
            </p>
          </div>
          <div className="order-1 min-[700px]:order-2 relative">
            <picture>
            <source media="(max-width: 699px)" srcSet="/home/banner-phone.webp" />
            {/* eslint-disable-next-line @next/next/no-img-element -- ready sizes, no resizing service */}
            <img
              src="/home/banner-1200.webp"
              srcSet="/home/banner-800.webp 800w, /home/banner-1200.webp 1200w, /home/banner-1536.webp 1536w"
              sizes="(min-width: 1921px) 960px, 50vw"
              alt="Bricks of India: our two minifigures in a LEGO street with the Gateway of India"
              width={1536}
              height={1024}
              fetchPriority="high"
              className="block w-full h-auto min-[700px]:h-full min-[700px]:object-cover"
              style={{ objectPosition: '50% 40%' }}
            />
            </picture>
          </div>
        </div>
        <TricolourStripe height={12} />
      </section>

      {/* Where to go */}
      <nav aria-label="Explore" className="px-4 pt-9 sm:pt-14">
        <div className={`${WRAP} grid grid-cols-2 min-[700px]:grid-cols-3 min-[1161px]:grid-cols-6 gap-3.5 sm:gap-[18px]`}>
          <Brick href="/deals" color="red" title="Deals" sub={dealCount ? `${dealCount} active deals` : 'See all deals'} />
          <Brick href="/themes" color="blue" title="Themes" sub="Technic to Botanical" />
          <Brick href="/upcoming-sets" color="green" title="Upcoming" sub="Hide your wallet accordingly." />
          <Brick href="/minifig-hq" color="yellow" title="Minifig HQ" sub={copy.cmfCount ? `${copy.cmfCount} CMF minifigures, figure by figure` : 'CMF minifigures, figure by figure'} />
          <Brick href="/reviews" color="navy" title="Reviews" sub="Honest. Opinionated. Wallet-aware." />
          {FEATURE_FLAGS.brickStories && <Brick href="/brick-stories" color="saffron" title="Brick Stories" sub="Where every brick tells a story." />}
        </div>
      </nav>

      {/* The day's biggest deal, from the deals above. No fresh price: no strip. */}
      {todayPick && (() => {
        const s = sets.find((x: any) => x.set_number === todayPick.set_id);
        if (!s) return null;
        const href = `/sets/${s.set_number}-${slugify(s.name)}`;
        const stores = todayPick.store_ids.map((id: string) => storeName(id));
        return (
          <FreshOnly scrapedAt={dealSummaries.get(todayPick.set_id)?.best_scraped_at}>
            <section className="px-4 pt-10 sm:pt-[72px]">
              <div className={`${WRAP}`}>
                <div className="relative overflow-hidden rounded-2xl bg-boi-sky-light grid grid-cols-1 min-[700px]:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] min-[1000px]:grid-cols-[190px_minmax(0,1fr)_minmax(0,420px)] items-center gap-x-7 px-5 min-[1000px]:pl-7 min-[1000px]:pr-7">
                  {/* eslint-disable-next-line @next/next/no-img-element -- already at the shown size */}
                  <img src="/home/blue-fig-pointing.webp" alt="" width={190} height={269} loading="lazy" decoding="async" className="hidden min-[1000px]:block self-end mt-7 -mb-5" />
                  <div className="pt-6 min-[700px]:py-9">
                    <p className="font-heading text-lg sm:text-xl text-boi-red-dark">Today in LEGO India</p>
                    <h2 className="font-heading text-boi-navy text-[31px] sm:text-[40px] leading-[1.06] mt-0.5 mb-1.5">{s.name}</h2>
                    <p className="font-inter text-boi-navy text-lg"><strong className="font-heading text-[30px] sm:text-[34px] leading-none">{formatPrice(todayPick.price_inr)}</strong> at {stores.join(' and ')}</p>
                    <p className="font-inter text-boi-navy text-base mb-4">{Math.round(todayPick.discount_pct)}% under its MRP of {formatPrice(todayPick.mrp_inr)}</p>
                    <div className="flex items-center gap-3">
                      <Link href={href} className={CTA} style={RED_CTA}>See the price</Link>
                      {FEATURE_FLAGS.myCollectionHearts && (
                        <HeartSlot enabled size="lg" set={s.set_number} name={s.name} image_url={s.image_url} pieces={s.pieces} theme={s.theme} year={s.year} />
                      )}
                    </div>
                  </div>
                  <Link href={href} tabIndex={-1} aria-hidden="true" className="relative block bg-white rounded-2xl my-5 min-[700px]:my-7 h-56 min-[700px]:h-72">
                    <SetImage set={s} variant="large" className="object-contain p-4" sizes="(min-width: 1000px) 420px, (min-width: 700px) 45vw, 90vw" />
                  </Link>
                </div>
              </div>
            </section>
          </FreshOnly>
        );
      })()}

      {/* Deals, and the code */}
      <section className="px-4 pt-14 sm:pt-[88px]">
        <div className={WRAP}>
          {sets.length > 0 && (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-x-6 mb-4 sm:mb-6">
                <h2 className={H2}>Latest deals</h2>
                <Link href="/deals" className={MORE}>See all deals →</Link>
              </div>
              <HomeDeals sets={sets as any} summaries={dealSummaries} />
            </>
          )}
          <div className="mt-6 rounded-2xl overflow-hidden"><ToycraDiscountBanner variant="full" /></div>
        </div>
      </section>

      {/* Themes */}
      <section className="px-4 pt-14 sm:pt-[88px]">
        <div className={WRAP}>
          <h2 className={H2}>Browse by theme</h2>
          <p className="font-inter text-lg text-[#4a5568] mt-1.5 mb-4">From Technic to Botanical — whatever destroys your wallet, we&apos;ve got it.</p>
          <ul className="flex flex-wrap gap-2.5">
            {THEMES.map((t) => (
              <li key={t.slug}>
                <Link href={`/themes/${t.slug}`} className="inline-flex items-center min-h-[44px] px-3.5 sm:px-4 rounded-[10px] bg-[#eaf3fa] hover:bg-boi-sky-light font-inter font-semibold text-[15px] sm:text-base text-boi-navy transition-colors">{t.name}</Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* The visitor's own lists */}
      <section className="px-4 pt-14 sm:pt-24">
        <div className={WRAP}>
          <h2 className={H2}>Your LEGO, all in one place</h2>
          <p className="font-inter text-[17px] sm:text-xl text-[#4a5568] mt-1.5 mb-5 sm:mb-6">{collectionOn ? 'Heart what you want. Add what you own. We do the sums.' : 'Heart what you want.'}</p>
          <div className={`grid grid-cols-1 gap-3 sm:gap-5 ${collectionOn ? 'min-[800px]:grid-cols-2' : ''}`}>
            <div className="relative overflow-hidden rounded-2xl text-white px-5 py-6 pr-[145px] sm:p-9 sm:pr-[220px] min-h-[180px] sm:min-h-[260px]" style={{ background: '#d9000a' }}>
              <h3 className="font-heading text-white text-[27px] sm:text-4xl leading-tight">My Wishlist</h3>
              <p className="font-inter text-base sm:text-[19px] mt-1.5 mb-5 sm:mb-6">Saved. Your wallet has been notified.</p>
              <Link href="/wishlist" className={CTA} style={YELLOW_CTA}>Open my wishlist</Link>
              {/* eslint-disable-next-line @next/next/no-img-element -- already at the shown size */}
              <img src="/home/red-fig-trophy.webp" alt="" width={224} height={300} loading="lazy" decoding="async" className="absolute right-1.5 sm:right-5 -bottom-6 sm:-bottom-9 h-[185px] sm:h-[300px] w-auto" />
            </div>
            {collectionOn && (
              <div className="relative overflow-hidden rounded-2xl text-white px-5 py-6 pr-[145px] sm:p-9 sm:pr-[220px] min-h-[180px] sm:min-h-[260px] bg-primary">
                <h3 className="font-heading text-white text-[27px] sm:text-4xl leading-tight">My Collection</h3>
                <p className="font-inter text-base sm:text-[19px] mt-1.5 mb-5 sm:mb-6">Track your collection&apos;s value. Show your CA. Or don&apos;t.</p>
                <Link href="/my" className={CTA} style={YELLOW_CTA}>Start my collection</Link>
                {/* eslint-disable-next-line @next/next/no-img-element -- already at the shown size */}
                <img src="/home/blue-fig-celebrate.webp" alt="" width={178} height={316} loading="lazy" decoding="async" className="absolute right-4 sm:right-9 -bottom-6 sm:-bottom-10 h-[185px] sm:h-[316px] w-auto" />
              </div>
            )}
          </div>
        </div>
      </section>

      {/* The newest Brick Story */}
      {story && (
        <section className="mt-14 sm:mt-24 bg-boi-navy text-white">
          <div className="grid grid-cols-1 min-[800px]:grid-cols-2 min-[1921px]:grid-cols-[minmax(0,1fr)_960px]">
            <div className="order-2 min-[800px]:order-1 flex flex-col items-start justify-center px-4 pt-7 pb-10 min-[800px]:py-14 min-[800px]:pr-12 min-[800px]:pl-[max(28px,calc((100vw-1240px)/2))]">
              <h2 className="font-heading text-boi-yellow text-[35px] sm:text-[52px] leading-[1.05]">Brick Stories</h2>
              <p className="font-inter text-lg sm:text-[21px] leading-normal mt-2.5 mb-5">Where every brick tells a story. And for once, it&apos;s NOT going to cost you any money.</p>
              <h3 className="font-heading text-white text-[21px] sm:text-[25px] leading-snug mb-6">{story.title}</h3>
              <Link href={storyPath(story.slug)} className={CTA} style={RED_CTA}>Read {storyLabel(story.number)}</Link>
            </div>
            {story.hero && (
              <div className="order-1 min-[800px]:order-2 relative min-h-[220px] min-[800px]:min-h-[380px]">
                {/* eslint-disable-next-line @next/next/no-img-element -- the story's own picture */}
                <img src={story.hero.src} alt={story.hero.alt} width={story.hero.width} height={story.hero.height} loading="lazy" decoding="async" className="absolute inset-0 w-full h-full object-cover" />
              </div>
            )}
          </div>
        </section>
      )}

      {/* Reviews, news, guides, left out when there are none */}
      {copy.reviews.length + copy.news.length + copy.guides.length > 0 && (
      <section className="px-4 pt-14 sm:pt-24 pb-14 sm:pb-24">
        <div className={WRAP}>
          <h2 className={`${H2} mb-5 sm:mb-6`}>Honest. Opinionated. Wallet-aware.</h2>
          <HomeReads copy={copy} />
        </div>
      </section>
      )}

      <HomeWatch
        newest={newest ? { id: newest.external_id as string, title: newest.title } : null}
        picks={copy.featuredVideos.map((v: any) => ({ id: v.youtube_video_id, title: v.title }))}
      />

      {/* The Lab */}
      <section className="px-4 py-14 sm:py-24">
        <div className={WRAP}>
          <h2 className={H2}>The Lab</h2>
          <p className="font-inter text-[17px] sm:text-xl text-[#4a5568] mt-1 mb-5 sm:mb-7">Where we overthink LEGO so you don&apos;t have to.</p>
          <div className="grid grid-cols-1 min-[600px]:grid-cols-2 min-[1024px]:grid-cols-4 gap-4 sm:gap-5">
            {HOME_LAB.map(({ id, color }) => {
              const tool = LAB_TOOLS.find((t) => t.id === id);
              return tool?.href ? <Brick key={id} href={tool.href} color={color} title={tool.name} sub={tool.tagline} studs={5} /> : null;
            })}
          </div>
          <p className="mt-4"><Link href="/lab" className={MORE}>See all Lab tools →</Link></p>
        </div>
      </section>

      <NewsletterSignup />
    </div>
  );
}
