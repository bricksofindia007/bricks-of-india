import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { staticParamsForBuild } from '@/lib/no-storage-render';
import { createServerClient } from '@/lib/supabase';
import { authorIsShown, bioToShow, type AuthorRow } from '@/lib/author';
import { buildMetadata } from '@/lib/metadata';

// Author pages change rarely: once a day, like the other content pages (a literal, as segment config requires).
export const revalidate = 86400;

// Published authors are prerendered at build (the same pattern as the other content pages).
export async function generateStaticParams() {
  const { data } = await createServerClient().from('authors').select('slug').eq('published', true);
  return staticParamsForBuild<{ slug: string }>((data ?? []).map((a: { slug: string }) => ({ slug: a.slug })), { slug: 'no-storage-build-probe' });
}

type Props = { params: Promise<{ slug: string }> };

async function loadAuthor(slug: string): Promise<AuthorRow | null> {
  const { data } = await createServerClient().from('authors')
    .select('slug, name, role, bio, published')
    .eq('slug', slug)
    .maybeSingle();
  return (data as AuthorRow | null) ?? null;
}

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
  const { data: news } = await createServerClient().from('news_articles')
    .select('slug, title, published_at')
    .not('published_at', 'is', null)
    .order('published_at', { ascending: false })
    .limit(10);

  return (
    <main className="max-w-site mx-auto px-4 py-10">
      <h1 className="font-heading text-dark text-4xl mb-2">{author.name}</h1>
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
    </main>
  );
}