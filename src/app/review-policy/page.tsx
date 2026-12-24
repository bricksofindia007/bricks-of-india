import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { buildMetadata } from '@/lib/metadata';

// Approved wording (owner, 22 Dec 2026; D-2026-12-22-15). The heading of each section is the text before its colon in
// the approved block; nothing else on the page is copy. Indexed and listed in the sitemap while the switch is on.
export const metadata: Metadata = buildMetadata({
  title: 'Review policy',
  description: 'Every review answers one question: is this set worth your rupees, in India, today?',
  path: '/review-policy',
});

const SECTIONS = [
  {
    id: 'how-we-review',
    heading: 'How we review',
    body: 'Every review answers one question: is this set worth your rupees, in India, today? We look at what is in the box, what it costs here and what else that money could buy. If a review says we built it, we built it.',
  },
  {
    id: 'prices-and-stock',
    heading: 'Prices and stock',
    body: "We check shop prices every day. Prices move, stock vanishes, and somewhere a wallet weeps. The shop's own page always has the final word.",
  },
  {
    id: 'affiliate-links',
    heading: 'Affiliate links',
    body: 'Some links earn us a small commission. It costs you nothing extra, and it never gets a set a better review. If a set is overpriced, we say so.',
  },
  {
    id: 'corrections',
    heading: 'Corrections',
    body: 'We get things wrong sometimes. When we do, we fix the page and note it on our Corrections page, in public, like adults.',
  },
  {
    id: 'disclaimer',
    heading: 'Disclaimer',
    body: 'LEGO is a trademark of the LEGO Group, which does not sponsor, authorise or endorse this site. The opinions are ours. The credit card bill is yours.',
  },
] as const;

// The Corrections paragraph, with its one link (same words as the approved block).
function CorrectionsBody() {
  return (
    <>
      We get things wrong sometimes. When we do, we fix the page and note it on our{' '}
      <Link href="/corrections" className="underline">Corrections page</Link>, in public, like adults.
    </>
  );
}

export default function ReviewPolicyPage() {
  if (!FEATURE_FLAGS.reviewPolicyPage) notFound();
  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="font-heading text-dark text-4xl mb-6">Review policy</h1>
      {SECTIONS.map((s) => (
        <section key={s.id} id={s.id} className="mb-8">
          <h2 className="font-heading text-dark text-2xl mb-2">{s.heading}</h2>
          <p className="text-dark/70">
            {s.id === 'corrections' ? <CorrectionsBody /> : s.body}
          </p>
        </section>
      ))}
    </main>
  );
}
