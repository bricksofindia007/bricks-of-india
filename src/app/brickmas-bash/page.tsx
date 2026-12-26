import { storedCache } from '@/lib/no-storage-render';
import { LIST_PAGE_COPY_SECONDS } from '@/lib/shared-copy';
import { enabledStoreIds } from '@/lib/stores';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { createServerClient } from '@/lib/supabase';
import { PRICE_READ_REVALIDATE_SECONDS } from '@/lib/price-freshness';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { formatPrice } from '@/lib/utils';
import { SALE_START_MS, SALE_END_MS, BRICKMAS_STORE_ID, getSaleRows, salePhase } from '@/lib/brickmas-bash';
import { SaleCountdown } from './SaleCountdown';

export const metadata: Metadata = buildMetadata({
  title: 'Brick-Mas Bash sale prices',
  description: "lego.in's 23 to 27 December sale, with the real price on every set. If we can't see a price, we don't print one.",
  path: '/brickmas-bash',
});

// Cached like the other price pages: at most one read of LEGO.in's prices per window, shared by every visitor.
export const revalidate = 300; // = PUBLISH_REVALIDATE_SECONDS (segment config must be a literal)

const HOUR_MS = 3600 * 1000;

// An empty result (no sale rows, or a failed read) is not stored, so a failed read is retried on the next request.
const loadSaleRowsForHour = storedCache(
  (hour: number) => getSaleRows(createServerClient({ revalidate: PRICE_READ_REVALIDATE_SECONDS }), hour * HOUR_MS),
  ['brickmas_sale_rows'],
  { revalidate: LIST_PAGE_COPY_SECONDS },
);

export default async function BrickmasBashPage() {
  // Off until the owner approves the copy in staging (D-2026-12-20-05). Off = not found.
  if (!FEATURE_FLAGS.brickmasBashPage) notFound();

  const now = Date.now();
  const phase = salePhase(now);
  const enabled = await enabledStoreIds();
  // The sale rows of the current clock hour: one shared copy per hour, so the price window never lags by more than an hour.
  const rows = phase === 'before' || !enabled.has(BRICKMAS_STORE_ID) ? [] : await loadSaleRowsForHour(Math.floor(now / HOUR_MS));

  return (
    <div className="bg-white min-h-screen">
      <div className="bg-dark py-12 px-4">
        <div className="max-w-site mx-auto">
          <h1 className="font-heading text-primary text-6xl mb-2">Brick-Mas Bash, minus the guesswork</h1>
          <p className="text-gray-300 font-body text-lg mb-4">
            lego.in&apos;s 23 to 27 December sale, with the real price on every set. If we can&apos;t see a price, we don&apos;t print one.
          </p>
          {phase === 'before' && <SaleCountdown targetMs={SALE_START_MS} label="Starts in" />}
          {phase === 'during' && <SaleCountdown targetMs={SALE_END_MS} label="Ends in" />}
          {phase === 'after' && <p className="text-gray-300 font-body text-lg">The Brick-Mas Bash is closed for this year.</p>}
        </div>
      </div>

      <div className="max-w-site mx-auto px-4 py-8">
        {phase === 'before' && (
          <p className="font-body text-lg text-gray-700">Prices appear when the sale starts.</p>
        )}
        {phase !== 'before' && rows.length === 0 && (
          <p className="font-body text-lg text-gray-700">No sets are listed below lego.in&apos;s list price in stock right now.</p>
        )}
        {phase !== 'before' && rows.length > 0 && (
          <ul className="divide-y divide-gray-200">
            {rows.map((r) => (
              <li key={r.setNumber} className="py-3 flex flex-wrap items-baseline gap-x-6 gap-y-1">
                <Link href={`/sets/${r.slug}`} className="font-heading text-lg text-dark hover:underline flex-1 min-w-[12rem]">
                  {r.name} <span className="font-body text-sm text-gray-500">({r.setNumber})</span>
                </Link>
                <span className="font-body text-xl text-dark">{formatPrice(r.priceInr)}</span>
                <span className="font-body text-sm text-gray-500 line-through">{formatPrice(r.listPriceInr)}</span>
                <span className="font-body text-sm text-green-700">{r.discountPct}% off</span>
                <span className="font-body text-sm text-gray-600">In stock</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
