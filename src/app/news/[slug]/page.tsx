import { must, mustOne } from '@/lib/read-result';
import { staticParamsForBuild, storedCache } from '@/lib/no-storage-render';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
import { visitorPictureSrcs, NEWS_FALLBACK_PICTURE } from '@/lib/visitor-pictures';
import { canonicalSetSlugFor } from '@/lib/set-slug';
import { ImageWithFallback } from '@/components/ui/ImageWithFallback';
import Link from 'next/link';
import { rebrickableResized } from '@/lib/set-image';
import { AFFILIATE_NOTE } from '@/lib/affiliate-disclosure';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { notFound } from 'next/navigation';
import { ArticleMarkdown } from '@/components/content/ArticleMarkdown';
import { relatedFor, type RelatedCandidate } from '@/lib/related';
import { supabaseRead as supabase } from '@/lib/supabase';
import { READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';
import { formatDate, whatsappShareUrl, twitterShareUrl, socialCardImage } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';
import { ToycraDiscountBanner } from '@/components/ui/ToycraDiscountBanner';
import { ArticleCard } from '@/components/content/ArticleCard';
import { Byline } from '@/components/content/Byline';
import { CopyLinkButton } from '@/components/ui/CopyLinkButton';
import { JsonLd } from '@/components/JsonLd';
import { buildArticleSchema, buildFAQSchema, buildReviewSchema, verdictToRating } from '@/lib/schemas';
import { PriceAsOfNote } from '@/components/content/PriceAsOfNote';
import { hasTypedStorePrice } from '@/lib/price-as-of';
import { FootRow } from '@/components/layout/FootRow';
// Durable-cache guard (2026-07-02): Netlify's Next runtime persists rendered
// pages ACROSS deploys when no revalidate is set — d25c73b deployed green but
// served stale for hours. Hourly ISR caps staleness at 60 min, permanently.
export const revalidate = 86400;
// Supabase reads here expire hourly via per-read `next.revalidate`
// (supabaseRead / createServerClient({ revalidate }) -- src/lib/supabase.ts),
// NOT fetchCache='default-cache', which cached them until the next deploy.

// Netlify credit audit (2026-08-29): this route had `revalidate` but no
// `generateStaticParams` at all, which per Next.js's own rule means "no
// static params known -> render fully dynamically on every request" --
// the revalidate export above was silently inert. Confirmed via a real
// production build: showed up as `ƒ` (full SSR per request), not `●`
// (ISR), unlike /sets/[slug] and /guides/[slug] which both already had
// this. Empty array, not the full slug list -- same reasoning as
// /sets/[slug] (383 news_articles rows, no per-article traffic-ranking
// data exists to justify a bounded static list; guides' 24-row full-list
// approach doesn't fit here). dynamicParams stays true (default), so the
// first request for any slug still renders on demand and gets cached for
// `revalidate` seconds after that -- real ISR, not a behavior change for
// visitors, just for the Function invocation count.
export async function generateStaticParams() {
  return staticParamsForBuild<{ slug: string }>([], { slug: 'no-storage-build-probe' });
}

interface Props { params: Promise<{ slug: string }> }

// The article, its set and its related rows: one copy per address for 24 hours (cleared when the article is published or
// edited). A missing article is kept in this Worker's memory only.
const loadNewsPage = storedCache(async (slug: string) => {
  const article = mustOne(await supabase.from('news_articles').select('*').eq('slug', slug).single());
  if (!article) return { article: null, reviewSet: null, relatedRows: [] as any[] };
  const reviewSet = article.set_number
    ? must(await supabase.from('sets').select('name, set_number').eq('set_number', article.set_number).maybeSingle())
    : null;
  // P6 Step 2a (egress): only the columns the three related cards show. `content` was ~3 KB of
  // every related row and was used only for "N min read"; without it the card omits reading time
  // (never a made-up value, G14).
  // Step 4 (D-2026-11-30-03): up to four published items that share a set number or the category, newest first.
  const orFilter = article.set_number
    ? `set_number.eq.${article.set_number},category.eq.${article.category}`
    : `category.eq.${article.category}`;
  const relatedRows = must(await supabase.from('news_articles')
    .select('id, slug, title, category, excerpt, hero_image, published_at, set_number')
    .eq('not_listed', false)
    .not('published_at', 'is', null)
    .or(orFilter)
    .neq('slug', slug)
    .order('published_at', { ascending: false })
    .limit(8));
  return { article, reviewSet, relatedRows: relatedRows ?? [] };
}, ['news_article_page'], { revalidate: ARTICLE_COPY_SECONDS }, (v) => (v.article ? ARTICLE_COPY_SECONDS : 0));

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params;
  const { article } = await loadNewsPage(params.slug);
  if (!article) return { title: 'Article Not Found' };
  const meta = buildMetadata({
    title: article.seo_title || article.title,
    description: article.seo_description || article.excerpt,
    path: `/news/${params.slug}`,
    image: socialCardImage(article.hero_image, NEWS_FALLBACK_PICTURE),
    ogTitle: article.title,
    ogDescription: article.excerpt,
    ogType: 'article',
  });
  // Old news kept at its address: open, but not indexed.
  return article.not_listed === true ? { ...meta, robots: { index: false, follow: true } } : meta;
}

export default async function NewsArticlePage(props: Props) {
  const params = await props.params;
  const { article, reviewSet, relatedRows } = await loadNewsPage(params.slug);
  if (!article) notFound();

  const reviewRating = verdictToRating(article.verdict);

  const cleanContent = article.content
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^THE [A-Z\s]+$/gm, '')
    .trim();

  const relatedCandidates: Array<RelatedCandidate & { row: any }> = (relatedRows ?? []).map((r: any) => ({
    kind: 'news',
    slug: r.slug,
    published: true,
    published_at: r.published_at,
    set_numbers: r.set_number ? [r.set_number] : [],
    tags: r.category ? [r.category] : [],
    row: r,
  }));
  const related = relatedFor(
    {
      kind: 'news',
      slug: params.slug,
      set_numbers: article.set_number ? [article.set_number] : [],
      tags: article.category ? [article.category] : [],
    },
    relatedCandidates,
    4,
  ).map((x) => x.row);

  const shareUrl = `https://bricksofindia.com/news/${params.slug}`;
  const waText = `${article.title} — via Bricks of India. Use code ABHINAV12 for 12% off full-price sets at Toycra!`;

  return (
    <div className="bg-white min-h-screen">
      <JsonLd data={buildArticleSchema({ ...article, url: `https://bricksofindia.com/news/${params.slug}` })} />
      {article.category === 'Review' && reviewRating && reviewSet && (
        <JsonLd data={buildReviewSchema({ published_at: article.published_at, rating: reviewRating }, article.title, reviewSet)} />
      )}

      <div className="max-w-site mx-auto px-4 py-6">
        <nav className="text-sm text-gray-400 flex items-center gap-2 mb-4">
          <Link href="/" className="hover:text-accent-blue">Home</Link>
          <span>/</span>
          <Link href="/news" className="hover:text-accent-blue">News</Link>
          <span>/</span>
          <span className="text-dark font-bold truncate min-w-0 flex-1">{article.title}</span>
        </nav>
      </div>

      <div className="max-w-3xl mx-auto px-4 pb-12">
        <div className="relative h-64 md:h-96 rounded-2xl overflow-hidden mb-6">
          <ImageWithFallback
            // LCP (round 2, 2 Oct): Rebrickable's 1000x800 resize first (the Brick Rush hero original is 3.8 MB,
            // 24 s LCP on mobile); the original, then the local fallback, if the resize 404s. Eager + high priority.
            srcs={visitorPictureSrcs([article.hero_image && rebrickableResized(article.hero_image, '1000x800'), article.hero_image, NEWS_FALLBACK_PICTURE])}
            priority
            alt={article.title}
            fill
            className="object-cover"
            sizes="(max-width: 768px) 100vw, 768px"
          />
        </div>

        <div className="flex items-center gap-3 mb-4">
          <Badge variant="secondary">{article.category}</Badge>
          <span className="text-gray-400 text-sm">{formatDate(article.published_at)}</span>
        </div>

        <h1 className="font-heading text-dark text-5xl md:text-6xl mb-3">{article.title}</h1>
        <Byline publishedAt={article.published_at} updatedAt={article.updated_at} />
        {hasTypedStorePrice(cleanContent) && (
          <PriceAsOfNote date={formatDate(article.published_at)} href={reviewSet ? `/sets/${canonicalSetSlugFor(reviewSet)}` : '/deals'} />
        )}
        <div className="prose prose-gray max-w-none font-body leading-relaxed text-gray-700 mb-8 prose-p:mb-5 prose-p:leading-relaxed prose-headings:mt-8 prose-headings:mb-3 prose-h2:text-2xl prose-h3:text-xl">
          <ArticleMarkdown>{cleanContent}</ArticleMarkdown>
        </div>

        {/* Share */}
        <div className="flex flex-wrap gap-3 mb-8 pb-8 border-b-2 border-border">
          <a href={whatsappShareUrl(waText, shareUrl)} target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-2 bg-[#25D366] text-white font-bold px-4 py-2 rounded-lg text-sm">📱 WhatsApp</a>
          <a href={twitterShareUrl(article.title, shareUrl)} target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-2 bg-dark text-white font-bold px-4 py-2 rounded-lg text-sm">🐦 Twitter</a>
          <CopyLinkButton url={shareUrl} />
        </div>

        <ToycraDiscountBanner variant="compact" />

        {/* FAQ */}
        <div className="mt-10">
          <h2 className="font-heading text-dark text-3xl mb-4">Frequently asked questions</h2>
          <div className="space-y-3">
            {(() => { const faqs = [
              { q: 'Where can I buy the latest LEGO sets in India?', a: 'We check prices daily at Toycra and LEGO.in; Amazon India and Flipkart also sell LEGO. ' + AFFILIATE_NOTE },
              { q: 'What is the best LEGO deal in India right now?', a: 'Check our deals page for the current best prices. ' + AFFILIATE_NOTE.replace('takes 12% off', 'takes an exclusive 12% off') },
              { q: 'Are LEGO sets available in India?', a: 'Yes — most major LEGO sets are available in India through stores like Toycra, LEGO.in, Amazon India, and Flipkart.' },
              { q: 'Why are LEGO sets expensive in India?', a: 'Import duties, GST, and currency conversion all contribute to LEGO prices in India being higher than in the US or UK. We cover this in detail in our guide on why Indian LEGO prices are what they are.' },
              { q: 'Is there a discount code for LEGO in India?', a: `Yes. ${AFFILIATE_NOTE} This is an exclusive Bricks of India deal.` },
            ]; return (<><JsonLd data={buildFAQSchema(faqs)} />{faqs.map((faq, i) => (
              <details key={i} className="border-2 border-border rounded-xl overflow-hidden">
                <summary className="px-4 py-3 font-bold text-dark cursor-pointer hover:bg-light-grey transition-colors">{faq.q}</summary>
                <div className="px-4 py-3 bg-light-grey text-gray-600 font-body text-sm">{faq.a}</div>
              </details>
            ))}</>);})()}
          </div>
        </div>

        {/* Related */}
        {related && related.length > 0 && (
          <div className="mt-10">
            <h2 className="font-heading text-dark text-3xl mb-4">MORE NEWS</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {related.map((a: any) => <ArticleCard key={a.id} article={a} type="news" />)}
            </div>
          </div>
        )}
      </div>
      <FootRow links={[{ href: '/reviews', label: 'Reviews' }, { href: '/guides', label: 'Guides' }]} />
    </div>
  );
}
