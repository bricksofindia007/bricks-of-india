import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { buildMetadata } from '@/lib/metadata';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { HERO_FALLBACK_PICTURE } from '@/lib/visitor-pictures';
import { readingTime } from '@/lib/utils';
import { storyLabel } from '@/lib/brick-stories';
import { STORIES, storyPath } from '@/content/brick-stories';
import { StoryGrid } from '@/components/stories/StoryGrid';

export const metadata: Metadata = buildMetadata({
  title: 'Brick Stories: LEGO History and Stories',
  description: 'LEGO history and stories from Bricks of India: how the brick began, how it is made and the people behind it. Every brick tells a story.',
  path: '/brick-stories',
});

export default function BrickStoriesPage() {
  if (!FEATURE_FLAGS.brickStories) notFound();
  return (
    <div className="bg-white min-h-screen">
      <div className="py-12 px-4" style={{ background: '#FBF3DF' }}>
        <div className="max-w-site mx-auto">
          <h1 className="font-heading text-5xl md:text-6xl mb-3" style={{ color: 'var(--boi-navy)' }}>
            Brick Stories
          </h1>
          <p className="font-body text-xl italic mb-4" style={{ color: 'var(--boi-navy)' }}>
            Where every brick tells a story. And for once, it&apos;s NOT going to cost you any money.
          </p>
          <p className="font-body text-base max-w-2xl" style={{ color: 'var(--boi-navy)' }}>
            LEGO® history and stories, from a carpenter&apos;s workshop in Denmark to the shelf you swore was the last one. Real facts, proper sources and no bill at the end.
          </p>
        </div>
      </div>

      <div className="max-w-site mx-auto px-4 py-10">
        <StoryGrid
          cards={STORIES.map((s) => ({
            slug: s.slug,
            href: storyPath(s.slug),
            label: storyLabel(s.number),
            series: s.series,
            title: s.title,
            description: s.description,
            readTime: readingTime(s.body),
            picture: s.hero ?? { src: HERO_FALLBACK_PICTURE, alt: '' },
          }))}
        />
        <p className="mt-12 text-center font-body text-dark">
          Story time over, wallet still intact?{' '}
          <Link href="/sets" className="font-bold text-primary underline">
            We can fix that. See LEGO prices in India →
          </Link>
        </p>
      </div>
    </div>
  );
}
