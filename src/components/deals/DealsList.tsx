'use client';

import Link from 'next/link';
import { formatPrice, slugify } from '@/lib/utils';
import { BestPriceBadge, OnlyAtBadge, DealBadge } from '@/components/ui/Badge';
import { FreshOnly } from '@/components/ui/FreshOnly';
import { TrackedLink } from '@/components/analytics/TrackedLink';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { visitorPicture } from '@/lib/visitor-pictures';
import { shownTheme } from '@/lib/theme-display';
import { HeartSlot } from '@/components/saved/CollectionSlots';

// One short row per deal, sent once for the whole list: only the fields the card shows.
export type DealRow = {
  n: string;             // set number
  nm: string;            // set name
  th: string | null;     // theme (raw)
  y: number | null;      // year
  pc: number | null;     // pieces
  iu: string | null;     // picture address (raw)
  price: number;         // best fresh in-stock price
  mrp: number | null;    // MRP anchor
  pct: number;           // discount, whole percent
  tier: 'hot' | 'deal';
  lab: 'best' | 'tie' | 'only' | null;
  stores: string;        // every store at the best price, names joined
  prim: string | null;   // the one store the Buy link opens
  pid: string | null;    // its id, for the click record
  buy: string | null;    // the store listing address, or none
  at: string | null;     // when the price was scraped
};

export type DealGroup = { title: string; sub: string; rows: DealRow[] };

export function DealsList({ groups }: { groups: DealGroup[] }) {
  return (
    <>
      {groups.map((g) => (
        <section key={g.title} className="mb-10">
          <h2 className="font-heading text-dark text-3xl mb-1">{g.title} ({g.rows.length} sets)</h2>
          <p className="text-sm text-gray-500 mb-6">{g.sub}</p>
          <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {g.rows.map((r) => <Card key={r.n} r={r} />)}
          </ul>
        </section>
      ))}
    </>
  );
}

function Card({ r }: { r: DealRow }) {
  const href = `/sets/${r.n}-${slugify(r.nm)}`;
  const pic = visitorPicture(r.iu);
  const theme = shownTheme(r.th);
  const meta = [r.n, theme, r.y, r.pc ? `${r.pc.toLocaleString('en-IN')} pcs` : null].filter(Boolean).join(' · ');
  return (
    <FreshOnly scrapedAt={r.at}>
    <li className="relative flex flex-col bg-white rounded-xl border border-border overflow-hidden">
      <div className="bg-surface aspect-square">
        {pic ? (
          <img src={pic} alt={r.nm} loading="lazy" width={200} height={200} className="object-contain w-full h-full p-3" />
        ) : (
          <span className="flex h-full items-center justify-center text-4xl">🧱</span>
        )}
        {FEATURE_FLAGS.myCollectionHearts && (
          <div className="absolute z-10 top-2 right-2">
            <HeartSlot enabled set={r.n} name={r.nm} image_url={r.iu} pieces={r.pc} theme={r.th} year={r.y} />
          </div>
        )}
      </div>
      <div className="p-3 flex flex-col gap-2 flex-1">
        <h3 className="font-semibold text-dark text-sm leading-tight line-clamp-2">
          <Link href={href} className="hover:text-primary after:absolute after:inset-0">{r.nm}</Link>
        </h3>
        <p className="text-xs text-gray-600 font-price">{meta}</p>
        <>
          <div className="flex items-center gap-1.5 flex-wrap">
            {(r.lab === 'best' || r.lab === 'tie') && <BestPriceBadge />}
            {r.lab === 'only' && <OnlyAtBadge store={r.stores} />}
            <span className="font-price font-bold text-sm text-deal-green">{formatPrice(r.price)}</span>
            {r.mrp != null && <span className="text-xs text-gray-400 line-through">{formatPrice(r.mrp)}</span>}
          </div>
          <div className="mt-1"><DealBadge tier={r.tier} pct={r.pct} /></div>
          <p className="text-xs text-gray-500">{r.stores}</p>
          {r.buy && r.prim && (
            <TrackedLink
              event="click_store_listing"
              params={{ page_type: 'deals', store: r.pid ?? undefined, store_name: r.prim, set_number: r.n }}
              href={r.buy}
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="relative z-10 mt-2 flex min-h-[44px] items-center justify-center rounded-lg bg-primary-dark px-3 text-center text-xs font-bold text-white"
            >
              Buy on {r.prim} →
            </TrackedLink>
          )}
        </>
        <span className="text-xs font-bold text-primary" aria-hidden="true">Compare →</span>
      </div>
    </li>
    </FreshOnly>
  );
}
