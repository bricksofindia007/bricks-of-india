import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { buildMetadata } from '@/lib/metadata';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { SaleCountdown } from './SaleCountdown';

// Off until FEATURE_FLAGS.brickmasBashEnabled is true (owner decision D-2026-12-20-05). Off = a 404, not indexed, not in the sitemap.
export const metadata: Metadata = buildMetadata({
  title: 'Brick-Mas Bash, minus the guesswork',
  description: "lego.in's 23 to 27 December sale, with the real price on every set. If we can't see a price, we don't print one.",
  path: '/brickmas-bash',
});

// The page reads prices only through the shared snapshot (G3). Until a LEGO.in source is approved, no price is read and none
// is printed: the list below is an honest empty line (G14). The list is never a guessed or masked price.
export default function BrickmasBashPage() {
  if (!FEATURE_FLAGS.brickmasBashEnabled) notFound();

  return (
    <div className="bg-white min-h-screen">
      <div className="bg-dark py-12 px-4">
        <div className="max-w-site mx-auto">
          <h1 className="font-heading text-primary text-6xl mb-2">BRICK-MAS BASH, MINUS THE GUESSWORK</h1>
          <p className="text-gray-300 font-body text-lg mb-6">
            lego.in&apos;s 23 to 27 December sale, with the real price on every set. If we can&apos;t see a price, we don&apos;t print one.
          </p>
          <SaleCountdown />
        </div>
      </div>

      <div className="max-w-site mx-auto px-4 py-10">
        <p className="font-body text-gray-700 text-lg">
          We don&apos;t have a confirmed lego.in price to show right now, so no sets are listed.
        </p>
      </div>
    </div>
  );
}
