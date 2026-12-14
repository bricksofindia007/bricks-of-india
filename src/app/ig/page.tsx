import Image from 'next/image';
import posts from '@/content/ig-bio-posts.json';
import { igBioTiles, type IgBioPost } from '@/lib/ig-bio';
import { buildMetadata } from '@/lib/metadata';

// Cache: the same daily cadence as the other public read pages (= READ_REVALIDATE_SECONDS in src/lib/price-freshness.ts;
// route-cadence.ts lists this route). Segment config must be a literal.
export const revalidate = 86400;

// Canonical /ig and og:url /ig come from buildMetadata. Not indexed, but followed, so the set pages the tiles link to
// are still reached from here.
export const metadata = buildMetadata({
  title: 'Latest on Instagram',
  description: 'The LEGO sets we have posted lately on Instagram, newest first, with what each one really costs in India.',
  path: '/ig',
  robots: { index: false, follow: true },
});

// DRAFT COPY for Chat's approval before merge. Heading and one line of intro only.
const HEADING = 'Before your wallet finds out';
const INTRO = 'Every set we have posted lately, newest first. Tap one to see what it really costs.';

export default function InstagramBioPage() {
  const tiles = igBioTiles(posts as IgBioPost[]);
  return (
    <main className="mx-auto max-w-5xl px-4 py-12">
      <h1 className="font-heading text-dark text-4xl mb-3">{HEADING}</h1>
      <p className="text-dark/70 mb-8">{INTRO}</p>
      <ul className="grid grid-cols-2 md:grid-cols-3 gap-4">
        {tiles.map((t) => (
          <li key={t.id}>
            <a href={t.href} className="block">
              <Image src={t.image} alt={t.title} width={600} height={600} className="w-full h-auto rounded" />
              <span className="block mt-2 text-dark font-medium">{t.title}</span>
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
