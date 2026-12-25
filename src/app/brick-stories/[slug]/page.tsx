import { staticParamsForBuild } from '@/lib/no-storage-render';
import Image from 'next/image';
import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { buildMetadata } from '@/lib/metadata';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { JsonLd } from '@/components/JsonLd';
import { buildArticleSchema, buildFAQSchema } from '@/lib/schemas';
import { authorHref, DEFAULT_AUTHOR_SLUG } from '@/lib/author';
import { formatDate, readingTime } from '@/lib/utils';
import { splitForTimeline, storyFaqItems, storyHeadings, storyLabel, storyNeighbours, youtubeId } from '@/lib/brick-stories';
import { STORIES, storyBySlug, storyPath } from '@/content/brick-stories';
import { StoryMarkdown } from '@/components/stories/StoryMarkdown';
import { ZoomPicture } from '@/components/stories/ZoomPicture';

// Built once per deploy from the code, no database read. An unknown slug is not found.
interface Props { params: Promise<{ slug: string }> }

export function generateStaticParams() {
  return staticParamsForBuild<{ slug: string }>(STORIES.map((s) => ({ slug: s.slug })), { slug: 'no-storage-build-probe' });
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const story = storyBySlug((await props.params).slug);
  if (!FEATURE_FLAGS.brickStories || !story) return { title: 'Story Not Found' };
  return buildMetadata({
    title: story.title,
    description: story.description,
    path: storyPath(story.slug),
    image: story.hero?.src,
    ogTitle: story.title,
    ogType: 'article',
  });
}

const PROSE =
  'prose prose-gray max-w-none font-body leading-relaxed text-gray-700 prose-p:mb-5 prose-p:leading-relaxed prose-headings:mt-10 prose-headings:mb-3 prose-h2:text-2xl prose-h3:text-xl';

export default async function BrickStoryPage(props: Props) {
  const story = storyBySlug((await props.params).slug);
  if (!FEATURE_FLAGS.brickStories || !story) notFound();

  const url = `https://bricksofindia.com${storyPath(story.slug)}`;
  const [before, after] = splitForTimeline(story.body, story.timeline?.beforeHeading ?? null);
  const { previous, next } = storyNeighbours(STORIES, story.slug);
  const video = youtubeId(story.videoUrl);
  const headings = [
    ...storyHeadings(story.body),
    ...(story.faq.length ? [{ id: 'faq', text: 'Frequently Asked Questions' }] : []),
    { id: 'sources', text: 'Sources' },
  ];

  return (
    <div className="bg-white min-h-screen">
      {story.publishedOn && (
        <JsonLd data={buildArticleSchema({ title: story.title, excerpt: story.description, published_at: story.publishedOn, hero_image: story.hero ? `https://bricksofindia.com${story.hero.src}` : null, url }, 'Article')} />
      )}
      {story.faq.length > 0 && <JsonLd data={buildFAQSchema(storyFaqItems(story))} />}

      <div className="max-w-3xl mx-auto px-4 pt-6 pb-12">
        <nav aria-label="Breadcrumb" className="text-sm text-text-secondary flex items-center gap-2 mb-6">
          <Link href="/" className="hover:text-accent-blue">Home</Link>
          <span>/</span>
          <Link href="/brick-stories" className="hover:text-accent-blue whitespace-nowrap">Brick Stories</Link>
          <span>/</span>
          <span className="text-dark font-bold truncate min-w-0 flex-1">{story.title}</span>
        </nav>

        <p className="text-sm font-bold text-primary mb-3">
          {storyLabel(story.number)} · {story.series}
        </p>
        <h1 className="font-heading text-dark text-4xl md:text-5xl mb-4">{story.title}</h1>
        <p className="text-sm text-text-secondary mb-6">
          <Link href={authorHref(DEFAULT_AUTHOR_SLUG)} className="underline">Abhinav Bhargav</Link>
          {story.publishedOn && <> · {formatDate(story.publishedOn)}</>} · {readingTime(story.body)}
        </p>

        {story.hero && (
          <figure className="mb-8">
            <Image src={story.hero.src} alt={story.hero.alt} width={story.hero.width} height={story.hero.height} className="w-full h-auto rounded-2xl" priority unoptimized />
            <figcaption className="text-xs text-text-secondary mt-2">Illustration</figcaption>
          </figure>
        )}

        <details className="mb-8 rounded-xl p-4" style={{ background: '#FBF3DF' }}>
          <summary className="font-bold text-dark cursor-pointer">In this story</summary>
          <ul className="mt-3 space-y-2">
            {headings.map((h) => (
              <li key={h.id}>
                <a href={`#${h.id}`} className="text-primary underline">{h.text}</a>
              </li>
            ))}
          </ul>
        </details>

        <div className={PROSE}>
          <StoryMarkdown>{before}</StoryMarkdown>
        </div>
        {story.timeline && <ZoomPicture picture={story.timeline} />}
        {after && (
          <div className={PROSE}>
            <StoryMarkdown>{after}</StoryMarkdown>
          </div>
        )}

        {video && (
          <div className="mx-auto my-10 max-w-xs" style={{ aspectRatio: '9/16' }}>
            <iframe src={`https://www.youtube-nocookie.com/embed/${video}`} title={`Video: ${story.title}`} loading="lazy" allowFullScreen className="w-full h-full rounded-2xl" />
          </div>
        )}

        {story.faq.length > 0 && (
          <section aria-labelledby="faq" className="mt-12">
            <h2 id="faq" className="scroll-mt-24 font-heading text-dark text-3xl mb-4">Frequently Asked Questions</h2>
            {story.faq.map((f) => (
              <div key={f.question} className="mb-6">
                <h3 className="font-semibold text-dark text-lg mb-1">{f.question}</h3>
                <div className={PROSE}>
                  <StoryMarkdown>{f.answer}</StoryMarkdown>
                </div>
              </div>
            ))}
          </section>
        )}

        <section aria-labelledby="sources" className="mt-10 rounded-xl border border-border p-5">
          <h2 id="sources" className="scroll-mt-24 font-heading text-dark text-2xl mb-3">Sources</h2>
          <ul className="space-y-2 text-sm">
            {story.sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-primary underline">{s.title}</a>
              </li>
            ))}
          </ul>
        </section>

        {(previous || next) && (
          <nav aria-label="More stories" className="mt-10 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {previous && (
              <Link href={storyPath(previous.slug)} className="block p-4 rounded-xl border border-border hover:border-primary">
                <span className="text-xs font-bold text-primary">← Previous story</span>
                <span className="block font-bold text-dark mt-1">{previous.title}</span>
              </Link>
            )}
            {next && (
              <Link href={storyPath(next.slug)} className="block p-4 rounded-xl border border-border hover:border-primary sm:col-start-2 sm:text-right">
                <span className="text-xs font-bold text-primary">Next story →</span>
                <span className="block font-bold text-dark mt-1">{next.title}</span>
              </Link>
            )}
          </nav>
        )}
      </div>
    </div>
  );
}
