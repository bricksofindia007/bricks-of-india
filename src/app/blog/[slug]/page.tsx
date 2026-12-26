import { must, mustOne } from '@/lib/read-result';
import { ImageWithFallback } from '@/components/ui/ImageWithFallback';
import { visitorPictureSrcs, HERO_FALLBACK_PICTURE } from '@/lib/visitor-pictures';
import Link from 'next/link';
import { rebrickableResized } from '@/lib/set-image';
import { AFFILIATE_NOTE } from '@/lib/affiliate-disclosure';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { notFound } from 'next/navigation';
import { supabaseRead as supabase } from '@/lib/supabase';
import { storedCache } from '@/lib/no-storage-render';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
import { READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';
import { ArticleMarkdown } from '@/components/content/ArticleMarkdown';
import { formatDate, readingTime, whatsappShareUrl, twitterShareUrl, socialCardImage } from '@/lib/utils';
import { Badge } from '@/components/ui/Badge';
import { ToycraDiscountBanner } from '@/components/ui/ToycraDiscountBanner';
import { ArticleCard } from '@/components/content/ArticleCard';
import { Byline } from '@/components/content/Byline';
import { JsonLd } from '@/components/JsonLd';
import { buildArticleSchema, buildFAQSchema } from '@/lib/schemas';
// Durable-cache guard (2026-07-02): Netlify's Next runtime persists rendered
// pages ACROSS deploys when no revalidate is set — d25c73b deployed green but
// served stale for hours. Hourly ISR caps staleness at 60 min, permanently.
export const revalidate = 86400;
// Supabase reads here expire hourly via per-read `next.revalidate`
// (supabaseRead / createServerClient({ revalidate }) -- src/lib/supabase.ts),
// NOT fetchCache='default-cache', which cached them until the next deploy.


interface Props { params: Promise<{ slug: string }> }

// The post and its related posts: one copy per address for 24 hours (cleared when the post is published or edited). A missing
// post is kept in this Worker's memory only.
const loadBlogPost = storedCache(async (slug: string) => {
  const post = mustOne(await supabase.from('blog_posts').select('*').eq('slug', slug).neq('category', 'Opinion').single());
  if (!post) return { post: null, related: [] as any[] };
  const related = must(await supabase.from('blog_posts').select('*').eq('category', post.category).neq('slug', slug).limit(3));
  return { post, related: related ?? [] };
}, ['blog_post'], { revalidate: ARTICLE_COPY_SECONDS }, (v) => (v.post ? ARTICLE_COPY_SECONDS : 0));

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params;
  const { post } = await loadBlogPost(params.slug);
  if (!post) return { title: 'Post Not Found' };
  return buildMetadata({
    title: post.seo_title || post.title,
    description: post.seo_description || post.excerpt,
    path: `/blog/${params.slug}`,
    image: socialCardImage(post.hero_image, HERO_FALLBACK_PICTURE),
    ogTitle: post.title,
    ogDescription: post.excerpt,
    ogType: 'article',
  });
}

export default async function BlogPostPage(props: Props) {
  const params = await props.params;
  const { post, related } = await loadBlogPost(params.slug);
  if (!post) notFound();
  const cleanContent = post.content
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^THE [A-Z\s]+$/gm, '')
    .trim();

  const shareUrl = `https://bricksofindia.com/blog/${params.slug}`;
  const waText = `${post.title} — via Bricks of India. Use code ABHINAV12 for 12% off full-price sets at Toycra!`;

  return (
    <div className="bg-white min-h-screen">
      <JsonLd data={buildArticleSchema({ ...post, url: `https://bricksofindia.com/blog/${params.slug}` }, 'Article')} />

      <div className="max-w-site mx-auto px-4 py-6">
        <nav className="text-sm text-gray-400 flex items-center gap-2 mb-4">
          <Link href="/" className="hover:text-accent-blue">Home</Link>
          <span>/</span>
          <Link href="/blog" className="hover:text-accent-blue">Blog</Link>
          <span>/</span>
          <span className="text-dark font-bold truncate min-w-0 flex-1">{post.title}</span>
        </nav>
      </div>

      <div className="max-w-3xl mx-auto px-4 pb-12">
        <div className="relative h-64 md:h-96 rounded-2xl overflow-hidden mb-6">
          <ImageWithFallback
            // LCP (round 2, 2 Oct): Rebrickable's 1000x800 resize first (the Brick Rush hero original is 3.8 MB,
            // 24 s LCP on mobile); the original, then the local fallback, if the resize 404s. Eager + high priority.
            srcs={visitorPictureSrcs([post.hero_image && rebrickableResized(post.hero_image, '1000x800'), post.hero_image, HERO_FALLBACK_PICTURE])}
            priority
            alt={post.title}
            fill
            className="object-cover"
            sizes="(max-width: 768px) 100vw, 768px"
          />
        </div>

        <div className="flex items-center gap-3 mb-4">
          <Badge variant="blue">{post.category}</Badge>
          <span className="text-gray-400 text-sm">{formatDate(post.published_at)}</span>
          <span className="text-gray-400 text-sm">·</span>
          <span className="text-gray-400 text-sm">{readingTime(post.content)}</span>
        </div>

        <h1 className="font-heading text-dark text-5xl mb-3">{post.title}</h1>
        <Byline publishedAt={post.published_at} updatedAt={post.updated_at} />
        <div className="prose prose-gray max-w-none font-body leading-relaxed text-gray-700 mb-8 prose-p:mb-5 prose-p:leading-relaxed prose-headings:mt-8 prose-headings:mb-3 prose-h2:text-2xl prose-h3:text-xl">
          <ArticleMarkdown>{cleanContent}</ArticleMarkdown>
        </div>

        {/* Share */}
        <div className="flex flex-wrap gap-3 mb-8 pb-8 border-b-2 border-border">
          <a href={whatsappShareUrl(waText, shareUrl)} target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-2 bg-[#25D366] text-white font-bold px-4 py-2 rounded-lg text-sm">📱 WhatsApp</a>
          <a href={twitterShareUrl(post.title, shareUrl)} target="_blank" rel="noopener noreferrer"
            className="flex items-center gap-2 bg-dark text-white font-bold px-4 py-2 rounded-lg text-sm">🐦 Twitter</a>
        </div>

        {!/ABHINAV12/.test(String(post.content ?? '')) && <ToycraDiscountBanner variant="compact" />}

        {/* FAQ — always minimum 5 */}
        <div className="mt-10">
          <h2 className="font-heading text-dark text-3xl mb-4">Frequently asked questions</h2>
          <div className="space-y-3">
            {(() => { const faqs = [
              { q: 'Where is the cheapest place to buy LEGO in India?', a: `It depends on the set — each set page compares prices at Toycra and LEGO.in (we check prices daily). ${AFFILIATE_NOTE} Amazon India and Flipkart also sell LEGO.` },
              { q: 'Are LEGO sets worth buying in India in 2026?', a: 'Absolutely — if you buy from the right stores at the right price. Use our price comparison tool to ensure you\'re not overpaying. The sets are genuine and the builds are genuinely enjoyable.' },
              { q: 'Is there a LEGO discount code for India?', a: `Yes. ${AFFILIATE_NOTE} This is an exclusive Bricks of India deal.` },
              { q: 'Can I trust the prices on Bricks of India?', a: 'Prices shown are what each store lists. We always recommend verifying on the store website before purchase, as prices can change. We\'re accurate, not psychic.' },
              { q: 'How do I know if a LEGO set is genuine in India?', a: 'Buy from authorised retailers: Toycra, LEGO.in, Amazon India, and Flipkart. If a price looks too good to be true, it probably is.' },
            ]; return (<><JsonLd data={buildFAQSchema(faqs)} />{faqs.map((faq, i) => (
              <details key={i} className="border-2 border-border rounded-xl overflow-hidden">
                <summary className="px-4 py-3 font-bold text-dark cursor-pointer hover:bg-light-grey transition-colors">{faq.q}</summary>
                <div className="px-4 py-3 bg-light-grey text-gray-600 font-body text-sm">{faq.a}</div>
              </details>
            ))}</>);})()}
          </div>
        </div>

        {related && related.length > 0 && (
          <div className="mt-10">
            <h2 className="font-heading text-dark text-3xl mb-4">More guides</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {related.map((p: any) => <ArticleCard key={p.id} article={p} type="blog" />)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
