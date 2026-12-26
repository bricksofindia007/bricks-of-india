import { titleYear } from '@/lib/title-year';
import { must } from '@/lib/read-result';
import Image from 'next/image';
import Link from 'next/link';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { supabase } from '@/lib/supabase';
import { storedCache } from '@/lib/no-storage-render';
import { LIST_PAGE_COPY_SECONDS } from '@/lib/shared-copy';
import { ArticleCard } from '@/components/content/ArticleCard';
import { MASCOTS } from '@/lib/brand';

export function generateMetadata(): Metadata {
  return buildMetadata({
    title: `LEGO Guides & Blog India ${titleYear()}`,
    description: 'Buying guides, opinion pieces, and honest advice for LEGO fans in India. Where to buy, what to get, and what to avoid. In plain English.',
    path: '/blog',
  });
}

const BLOG_CATEGORIES = ['Buying Guides', 'How-To', 'Gift Guides', 'Value Picks'];

// The post list for one category ('' = all), one copy per filter for an hour (the list clock).
const loadBlogPosts = storedCache(async (category: string) => {
  let query = supabase.from('blog_posts').select('*').neq('category', 'Opinion').order('published_at', { ascending: false });
  if (category) query = query.eq('category', category);
  const data = must(await query);
  return data ?? [];
}, ['blog_list'], { revalidate: LIST_PAGE_COPY_SECONDS });

export default async function BlogPage(props: { searchParams: Promise<{ category?: string }> }) {
  const searchParams = await props.searchParams;
  const category = searchParams.category || '';
  const posts = await loadBlogPosts(category);

  return (
    <div className="bg-white min-h-screen">
      <div className="py-12 px-4" style={{ background: "var(--boi-sky)" }}>
        <div className="max-w-site mx-auto flex items-center gap-6">
          <div className="flex-1">
            <h1 className="font-heading text-6xl mb-2" style={{ color: "var(--boi-navy)" }}>Blog</h1>
            <p className="font-body text-lg" style={{ color: "var(--boi-navy)", opacity: 0.75 }}>
              Buying guides, hot takes, and LEGO wisdom for the Indian market.
              We&apos;ve spent the money so you can decide whether to spend yours.
            </p>
          </div>
          <Image src={MASCOTS.blue.pointing} alt="Blog" width={160} height={160} className="object-contain shrink-0 hidden md:block" />
        </div>
      </div>

      <div className="max-w-site mx-auto px-4 py-10">
        {/* Category filter */}
        <div className="flex flex-wrap gap-2 mb-8">
          <Link href="/blog" className={`px-4 py-2 rounded-full text-sm font-bold border-2 transition-colors ${!category ? 'bg-dark text-white border-dark' : 'bg-white text-dark border-border hover:border-dark'}`}>All</Link>
          {BLOG_CATEGORIES.map((cat) => (
            <a key={cat} href={`/blog?category=${encodeURIComponent(cat)}`} className={`px-4 py-2 rounded-full text-sm font-bold border-2 transition-colors ${category === cat ? 'bg-dark text-white border-dark' : 'bg-white text-dark border-border hover:border-dark'}`}>{cat}</a>
          ))}
        </div>

        {!posts || posts.length === 0 ? (
          <div className="text-center py-20">
            <Image src={MASCOTS.blue.confused} alt="No posts" width={150} height={150} className="mx-auto mb-4 object-contain" />
            <h2 className="font-heading text-dark text-3xl mb-2">Articles loading</h2>
            <p className="text-gray-400 font-body">Content incoming. We&apos;re typing as fast as we can.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {posts.map((post: any) => <ArticleCard key={post.id} article={post} type="blog" />)}
          </div>
        )}
      </div>
    </div>
  );
}
