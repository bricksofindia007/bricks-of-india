import { must } from '@/lib/read-result';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { staticParamsForBuild } from '@/lib/no-storage-render';
import { supabaseRead as supabase } from '@/lib/supabase';
import { storedCache } from '@/lib/no-storage-render';
import { ARTICLE_COPY_SECONDS, LIST_PAGE_COPY_SECONDS } from '@/lib/shared-copy';
import { authorIsShown, bioToShow, type AuthorRow } from '@/lib/author';
import { buildMetadata } from '@/lib/metadata';

// Author pages change rarely: once a day, like the other content pages (a literal, as segment config requires).
export const revalidate = 3600; // = LIST_PAGE_REVALIDATE_SECONDS: the news list on this page is hourly

// Published authors are prerendered at build (the same pattern as the other content pages).
// Author copies: 24 hours, one per address (cleared when the author is edited). A missing author is kept in memory only.
const loadAuthorSlugs = storedCache(async () => {
  const data = must(await supabase.from('authors').select('slug').eq('published', true));
  return ((data ?? []) as { slug: string }[]).map((a) => a.slug);
}, ['author_slugs'], { revalidate: ARTICLE_COPY_SECONDS });

export async function generateStaticParams() {
  const slugs = await loadAuthorSlugs();
  return staticParamsForBuild<{ slug: string }>(slugs.map((slug) => ({ slug })), { slug: 'no-storage-build-probe' });
}

type Props = { params: Promise<{ slug: string }> };

const loadAuthor = storedCache(async (slug: string): Promise<AuthorRow | null> => {
  const data = must(await supabase.from('authors')
    .select('slug, name, role, bio, published')
    .eq('slug', slug)
    .maybeSingle());
  return (data as AuthorRow | null) ?? null;
}, ['author'], { revalidate: ARTICLE_COPY_SECONDS }, (v) => (v ? ARTICLE_COPY_SECONDS : 0));

// The author's latest news: one copy for an hour (the list clock).
const loadAuthorNews = storedCache(async () => {
  const data = must(await supabase.from('news_articles')
    .select('slug, title, published_at')
    .eq('not_listed', false)
    .not('published_at', 'is', null)
    .order('published_at', { ascending: false })
    .limit(10));
  return data ?? [];
}, ['author_news'], { revalidate: ARTICLE_COPY_SECONDS }, () => LIST_PAGE_COPY_SECONDS);

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { slug } = await props.params;
  const author = await loadAuthor(slug);
  if (!authorIsShown(author)) return { title: 'Author Not Found', robots: { index: false, follow: false } };
  // Built with buildMetadata, as the guide pages are: the brand suffix is added once, by buildMetadata.
  return buildMetadata({
    title: `${author.name}, ${author.role}`,
    description: bioToShow(author) ?? `${author.name} writes for Bricks of India.`,
    path: `/author/${author.slug}`,
  });
}

export default async function AuthorPage(props: Props) {
  const { slug } = await props.params;
  const author = await loadAuthor(slug);
  if (!authorIsShown(author)) notFound();
  const bio = bioToShow(author);
  const news = await loadAuthorNews();

  return (
    <div className="max-w-site mx-auto px-4 py-10">
      <h1 className="font-heading text-dark text-5xl mb-2">{author.name}</h1>
      {author.role && <p className="text-gray-600 mb-6">{author.role}, Bricks of India</p>}
      {bio && <p className="text-gray-800 leading-relaxed mb-10 max-w-prose">{bio}</p>}
      {news && news.length > 0 && (
        <section>
          <h2 className="font-heading text-dark text-2xl mb-4">Latest news</h2>
          <ul className="space-y-2">
            {news.map((n: { slug: string; title: string }) => (
              <li key={n.slug}><Link href={`/news/${n.slug}`} className="text-primary hover:underline">{n.title}</Link></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}