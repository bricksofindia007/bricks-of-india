import { titleYear } from '@/lib/title-year';
import Image from 'next/image';
import Link from 'next/link';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { supabase } from '@/lib/supabase';
import { storedCache } from '@/lib/no-storage-render';
import { LIST_PAGE_COPY_SECONDS } from '@/lib/shared-copy';
import { ArticleCard } from '@/components/content/ArticleCard';
import { NEWS_CARD_COLS, toNewsCard } from '@/lib/article-cards';
import { cachedList, readAllRows, LIST_CLOCKS } from '@/lib/kv-list-cache';
import { Badge } from '@/components/ui/Badge';
import { MASCOTS } from '@/lib/brand';

export function generateMetadata(): Metadata {
  return buildMetadata({
    title: `LEGO News India ${titleYear()} — New Sets, Deals & Launches`,
    description: `Latest LEGO news for Indian buyers. New set releases, India price updates, deals, and everything happening in the LEGO world in ${titleYear()}.`,
    path: '/news',
  });
}

const NEWS_CATEGORIES = ['New Sets', 'Deals', 'India Launches', 'Rumours', 'Community'];

// Netlify credit audit (2026-08-29): this page read `searchParams.category`
// directly in the Server Component and ran a fresh Supabase query per
// category click — reading searchParams here is a Next.js Dynamic API,
// which opts the ENTIRE route out of static/ISR rendering regardless of
// any revalidate export (confirmed via a real production build: `ƒ` full
// SSR per request, the only content-listing page in the app without a
// revalidate export at all). Same root pattern already fixed once on this
// site for /lab/price-drops (2026-08-15): the category filter only ever
// sliced an already-fully-fetched result, so the fetch itself is decoupled
// from searchParams and cached here instead. Revalidate window matches
// next.config.mjs's own already-declared Cache-Control intent for this
// exact route (`Content listing pages — 5min fresh`), not copied from an
// unrelated page.
// CF-28: the list is one shared KV copy, refreshed every 60 min (LIST_CLOCKS.news). Read in full, a page at a time.
// A database error is shown as an empty list, as before, and nothing is stored.
const getAllNewsArticles = storedCache(
  async () => {
    try {
      const readNewsPage = (from: number, to: number) =>
        supabase
          .from('news_articles')
          .select(NEWS_CARD_COLS)
          .eq('not_listed', false)
          .order('published_at', { ascending: false })
          .order('id', { ascending: false })
          .range(from, to);
      return await cachedList('news-list', LIST_CLOCKS.news, async () =>
        (await readAllRows<Parameters<typeof toNewsCard>[0]>(readNewsPage)).map(toNewsCard));
    } catch (e) {
      console.error('[news] list read failed:', (e as Error).message);
      return [];
    }
  },
  ['news-page-all-articles-hourly'],
  { revalidate: LIST_PAGE_COPY_SECONDS },
);

export default async function NewsPage(props: { searchParams: Promise<{ category?: string }> }) {
  const searchParams = await props.searchParams;
  const category = searchParams.category || '';
  const allArticles = await getAllNewsArticles();
  const articles = category ? allArticles.filter((a: any) => a.category === category) : allArticles;

  return (
    <div className="bg-white min-h-screen">
      <div className="py-12 px-4" style={{ background: "var(--boi-sky)" }}>
        <div className="max-w-site mx-auto flex items-center gap-6">
          <div className="flex-1">
            <h1 className="font-heading text-6xl mb-2" style={{ color: "var(--boi-navy)" }}>LEGO news</h1>
            <p className="font-body text-lg" style={{ color: "var(--boi-navy)", opacity: 0.75 }}>
              New sets, India launches, deals, and everything happening in the LEGO world.
              Filtered for what actually matters to Indian buyers.
            </p>
          </div>
          <Image src={MASCOTS.red.reading} alt="News" width={160} height={160} className="object-contain shrink-0 hidden md:block" />
        </div>
      </div>

      <div className="max-w-site mx-auto px-4 py-10">
        {/* Category filter */}
        <div className="flex flex-wrap gap-2 mb-8">
          <Link
            href="/news"
            className={`px-4 py-2 rounded-full text-sm font-bold border-2 transition-colors ${!category ? 'bg-dark text-white border-dark' : 'bg-white text-dark border-border hover:border-dark'}`}
          >
            All
          </Link>
          {NEWS_CATEGORIES.map((cat) => (
            <a
              key={cat}
              href={`/news?category=${encodeURIComponent(cat)}`}
              className={`px-4 py-2 rounded-full text-sm font-bold border-2 transition-colors ${category === cat ? 'bg-dark text-white border-dark' : 'bg-white text-dark border-border hover:border-dark'}`}
            >
              {cat}
            </a>
          ))}
        </div>

        {!articles || articles.length === 0 ? (
          <div className="text-center py-20">
            <Image src={MASCOTS.blue.confused} alt="No articles" width={150} height={150} className="mx-auto mb-4 object-contain" />
            <h2 className="font-heading text-dark text-3xl mb-2">News loading</h2>
            <p className="text-gray-400 font-body">Articles are on their way. Faster than LEGO shipping, hopefully.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {articles.map((article: any) => <ArticleCard key={article.id} article={article} type="news" />)}
          </div>
        )}
      </div>
    </div>
  );
}
