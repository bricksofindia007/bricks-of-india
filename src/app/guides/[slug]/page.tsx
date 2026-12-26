import { changeCheckedCache, changeKey } from '@/lib/change-list';
import { must, mustOne } from '@/lib/read-result';
import { staticParamsForBuild, storedCache } from '@/lib/no-storage-render';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
import { visitorPictureSrcs } from '@/lib/visitor-pictures';
import Image from 'next/image';
import Link from 'next/link';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { notFound } from 'next/navigation';
import { ArticleMarkdown } from '@/components/content/ArticleMarkdown';
import { supabase } from '@/lib/supabase';
import { formatDate } from '@/lib/utils';
import { JsonLd } from '@/components/JsonLd';
import { answerBlockToShow, buildFaqSchema } from '@/lib/answer-block';
import { AnswerBlockView } from '@/components/content/AnswerBlock';
import { relatedFor, type RelatedCandidate } from '@/lib/related';
import { buildArticleSchema } from '@/lib/schemas';
import { ToycraDiscountBanner } from '@/components/ui/ToycraDiscountBanner';
import { FootRow } from '@/components/layout/FootRow';

// P10 revalidate audit (29 Sep): this route had no revalidate of its own and was either built
// once per deploy (its data froze between deploys) or refreshed only as a side effect of a shared
// read. Its cadence is now explicit and checked in CI.
export const revalidate = 86400; // = READ_REVALIDATE_SECONDS (src/lib/route-cadence.ts; segment config must be a literal)

interface Props { params: Promise<{ slug: string }> }

// Guide copies (24 hours, one per address; cleared when a guide is published or edited). A missing guide is kept in this
// Worker's memory only.
const loadGuideSlugs = storedCache(async () => {
  const data = must(await supabase.from('guides').select('slug'));
  return ((data ?? []) as { slug: string }[]).map((g) => g.slug);
}, ['guide_slugs'], { revalidate: ARTICLE_COPY_SECONDS });

const loadGuideMeta = changeCheckedCache(async (slug: string) => {
  const data = mustOne(await supabase.from('guides').select('title, excerpt, featured_image_url, seo_title, seo_description').eq('slug', slug).single());
  return data ?? null;
}, ['guide_meta_search'], { revalidate: ARTICLE_COPY_SECONDS }, (slug: string) => changeKey.guide(slug), (v) => (v ? ARTICLE_COPY_SECONDS : 0));

const loadGuidePage = changeCheckedCache(async (slug: string) => {
  const guide = mustOne(await supabase.from('guides').select('*').eq('slug', slug).single());
  if (!guide) return { guide: null, relatedRows: [] as any[] };
  // Step 4 (D-2026-11-30-03): up to four published guides in the same category, newest first, never this guide.
  const relatedRows = must(await supabase
    .from('guides')
    .select('id, slug, title, excerpt, category, read_time_minutes, published_at')
    .eq('category', guide.category)
    .not('published_at', 'is', null)
    .neq('slug', slug)
    .order('published_at', { ascending: false })
    .limit(8));
  return { guide, relatedRows: relatedRows ?? [] };
}, ['guide_page'], { revalidate: ARTICLE_COPY_SECONDS }, (slug: string) => changeKey.guide(slug), (v) => (v.guide ? ARTICLE_COPY_SECONDS : 0));

export async function generateStaticParams() {
  const slugs = await loadGuideSlugs();
  return staticParamsForBuild<{ slug: string }>(slugs.map((slug) => ({ slug })), { slug: 'no-storage-build-probe' });
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params;
  const guide = await loadGuideMeta(params.slug);
  if (!guide) return { title: 'Guide Not Found' };
  // The search title and description when the guide has them; otherwise its title and excerpt, as before.
  const pageTitle = guide.seo_title || guide.title;
  return buildMetadata({
    title: pageTitle,
    description: guide.seo_description || guide.excerpt || `${guide.title}: a LEGO buying guide for India from Bricks of India.`,
    path: `/guides/${params.slug}`,
    image: visitorPictureSrcs([guide.featured_image_url])[0],
    ogTitle: pageTitle,
    ogType: 'article',
  });
}

export default async function GuideArticlePage(props: Props) {
  const params = await props.params;
  const { guide, relatedRows } = await loadGuidePage(params.slug);
  if (!guide) notFound();

  const guideCandidates: Array<RelatedCandidate & { row: any }> = (relatedRows ?? []).map((r: any) => ({
    kind: 'guide',
    slug: r.slug,
    published: true,
    published_at: r.published_at,
    set_numbers: [],
    tags: r.category ? [r.category] : [],
    row: r,
  }));
  const related = relatedFor(
    { kind: 'guide', slug: params.slug, set_numbers: [], tags: guide.category ? [guide.category] : [] },
    guideCandidates,
    4,
  ).map((x) => x.row);

  return (
    <div className="bg-white min-h-screen">
      {buildFaqSchema(answerBlockToShow(guide), `https://bricksofindia.com/guides/${params.slug}`) && <JsonLd data={buildFaqSchema(answerBlockToShow(guide), `https://bricksofindia.com/guides/${params.slug}`)!} />}
      <JsonLd data={buildArticleSchema({ title: guide.title, excerpt: guide.excerpt, published_at: guide.published_at, updated_at: guide.updated_at, hero_image: guide.featured_image_url, url: `https://bricksofindia.com/guides/${params.slug}` }, 'Article')} />

      {/* Breadcrumb */}
      <div className="max-w-site mx-auto px-4 py-6">
        <nav className="text-sm text-gray-400 flex items-center gap-2 mb-4">
          <Link href="/" className="hover:text-accent-blue">Home</Link>
          <span>/</span>
          <Link href="/guides" className="hover:text-accent-blue">Guides</Link>
          <span>/</span>
          <span className="text-dark font-bold truncate min-w-0 flex-1">{guide.title}</span>
        </nav>
      </div>

      <div className="max-w-3xl mx-auto px-4 pb-12">
        {visitorPictureSrcs([guide.featured_image_url])[0] && (
          <div className="relative h-64 md:h-96 rounded-2xl overflow-hidden mb-6">
            <Image src={visitorPictureSrcs([guide.featured_image_url])[0]!} alt={guide.title} fill className="object-cover" unoptimized />
          </div>
        )}

        <div className="flex items-center gap-3 mb-4">
          {guide.category && (
            <span className="inline-block bg-white text-dark text-xs font-bold px-3 py-1 rounded-full border-2 border-dark">
              {guide.category}
            </span>
          )}
          <span className="text-gray-400 text-sm">{formatDate(guide.published_at)}</span>
          {guide.read_time_minutes && (
            <span className="text-gray-400 text-sm">{guide.read_time_minutes} min read</span>
          )}
        </div>

        <h1 className="font-heading text-dark text-5xl mb-6">{guide.title}</h1>

        <AnswerBlockView block={answerBlockToShow(guide)} />

        <div className="prose prose-gray max-w-none font-body leading-relaxed text-gray-700 mb-8 prose-p:mb-5 prose-p:leading-relaxed prose-headings:mt-8 prose-headings:mb-3 prose-h2:text-2xl prose-h3:text-xl">
          <ArticleMarkdown>{guide.content}</ArticleMarkdown>
        </div>

        {!/ABHINAV12/.test(String(guide.content ?? '')) && <ToycraDiscountBanner variant="compact" />}

        {/* Related guides */}
        {related && related.length > 0 && (
          <div className="mt-10">
            <h2 className="font-heading text-dark text-3xl mb-4">More guides</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {related.map((g: any) => (
                <Link
                  key={g.id}
                  href={`/guides/${g.slug}`}
                  className="block p-4 rounded-xl border border-border hover:border-primary transition-all hover:shadow-md"
                >
                  {g.category && (
                    <span className="inline-block text-xs font-bold text-primary mb-2">{g.category}</span>
                  )}
                  <h3 className="font-semibold text-dark text-sm leading-tight line-clamp-2 mb-1">{g.title}</h3>
                  <div className="flex items-center gap-2 text-xs text-gray-400">
                    <span>{formatDate(g.published_at)}</span>
                    {g.read_time_minutes && <span>· {g.read_time_minutes} min</span>}
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
      <FootRow links={[{ href: '/reviews', label: 'Reviews' }, { href: '/news', label: 'News' }]} />
    </div>
  );
}
