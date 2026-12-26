'use client';

import Link from 'next/link';
import { formatPrice, slugify } from '@/lib/utils';
import { PriceLines } from '@/components/ui/PriceLines';
import { FreshOnly } from '@/components/ui/FreshOnly';
import { TrackedLink } from '@/components/analytics/TrackedLink';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { visitorPicture } from '@/lib/visitor-pictures';
import { shownTheme } from '@/lib/theme-display';
import { HeartSlot } from '@/components/saved/CollectionSlots';
import { useEffect, useMemo, useState } from 'react';
import { orderSets, parseSetSort, SET_SORT_LABELS, SET_SORT_VALUES, type SetSort } from '@/lib/set-sort';
import { SETS_PRICE_BANDS } from '@/lib/price-bands';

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
  sn: string[];          // the same stores, as a list (for the second price line)
  code: string | null;   // the Toycra price with ABHINAV12, when it applies (the third line)
  prim: string | null;   // the one store the Buy link opens
  pid: string | null;    // its id, for the click record
  buy: string | null;    // the store listing address, or none
  at: string | null;     // when the price was scraped
};

export type DealGroup = { title: string; sub: string; rows: DealRow[] };

type DealFilters = { sort: SetSort; theme: string; price: string; instock: boolean };
const DEFAULT_FILTERS: DealFilters = { sort: 'discount', theme: '', price: '', instock: false };

/** The choice lives behind a "#" in the address The page is the same stored page for everyone. */
function readDealFilters(hash: string): DealFilters {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  const sort = parseSetSort(p.get('sort'), 'discount');
  const price = p.get('price') ?? '';
  return {
    sort: sort === 'oldest' ? 'discount' : sort,
    theme: p.get('theme') ?? '',
    price: Object.prototype.hasOwnProperty.call(SETS_PRICE_BANDS, price) ? price : '',
    instock: p.get('instock') === '1',
  };
}

function writeDealFilters(f: DealFilters): string {
  const p = new URLSearchParams();
  if (f.sort !== 'discount') p.set('sort', f.sort);
  if (f.theme) p.set('theme', f.theme);
  if (f.price) p.set('price', f.price);
  if (f.instock) p.set('instock', '1');
  const s = p.toString();
  return s ? `#${s}` : '';
}

/**
 * The deals with one filter bar (sort, theme, price, stock). Biggest discount keeps the two groups; any other sort, or a filter,
 * gives one list with the hot deals marked Every row is already on the page: nothing here reads the server.
 */
export function DealsList({ rows }: { rows: DealRow[] }) {
  const [f, setF] = useState<DealFilters>(DEFAULT_FILTERS);

  // The boxes follow the address: read it on load, and again on Back and Forward.
  useEffect(() => {
    const read = () => setF(readDealFilters(window.location.hash));
    read();
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);

  const choose = (next: DealFilters) => {
    setF(next);
    // pushState, so Back returns to the previous choice.
    window.history.pushState(null, '', `${window.location.pathname}${window.location.search}${writeDealFilters(next)}`);
  };

  const themes = useMemo(() => Array.from(new Set(rows.map((r) => r.th).filter((t): t is string => !!t))).sort(), [rows]);

  const shown = useMemo(() => {
    const band = f.price ? SETS_PRICE_BANDS[f.price] : null;
    // Every deal row is in stock by rule, so "In stock only" keeps them all; the box is here for the same bar as /sets.
    const kept = rows.filter((r) => (!f.theme || r.th === f.theme) && (!band || (r.price >= band.min && r.price <= band.max)));
    return orderSets(
      kept.map((r) => ({ set_number: r.n, year: r.y, pieces: r.pc, price: r.price, discount: r.pct, row: r })),
      f.sort,
    ).map((x) => x.row);
  }, [rows, f]);

  const groups: DealGroup[] = f.sort === 'discount' && !f.theme && !f.price
    ? [
        { title: 'HOT DEALS', sub: 'Hot deal: 20% or more below MRP', rows: shown.filter((r) => r.tier === 'hot') },
        { title: 'DEALS', sub: 'Deal: 10–20% below MRP', rows: shown.filter((r) => r.tier === 'deal') },
      ].filter((g) => g.rows.length > 0)
    : [{ title: 'DEALS', sub: 'Every deal in the order chosen above. Hot deals are marked.', rows: shown }];

  const active = (f.sort !== 'discount' ? 1 : 0) + (f.theme ? 1 : 0) + (f.price ? 1 : 0) + (f.instock ? 1 : 0);
  const selectClass = 'border border-border rounded-lg px-3 py-2 text-sm bg-white font-body';

  return (
    <>
      <div className="bg-gray-50 border border-border rounded-xl p-4 mb-8">
        <div className="flex flex-wrap gap-3 items-end">
          <div className="flex flex-col gap-1">
            <label htmlFor="deals-theme" className="text-xs font-bold text-gray-500 tracking-wide">Theme</label>
            <select id="deals-theme" value={f.theme} onChange={(e) => choose({ ...f, theme: e.target.value })} className={`${selectClass} min-w-[150px]`}>
              <option value="">All themes</option>
              {themes.map((t) => <option key={t} value={t}>{shownTheme(t) ?? t}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="deals-sort" className="text-xs font-bold text-gray-500 tracking-wide">Sort by</label>
            <select id="deals-sort" value={f.sort} onChange={(e) => choose({ ...f, sort: e.target.value as SetSort })} className={`${selectClass} min-w-[170px]`}>
              {SET_SORT_VALUES.map((v) => <option key={v} value={v}>{SET_SORT_LABELS[v]}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="deals-price" className="text-xs font-bold text-gray-500 tracking-wide">Price</label>
            <select id="deals-price" value={f.price} onChange={(e) => choose({ ...f, price: e.target.value })} className={`${selectClass} min-w-[160px]`}>
              <option value="">Any price</option>
              {Object.entries(SETS_PRICE_BANDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-bold text-gray-500 tracking-wide">Stock</span>
            <label className="flex items-center gap-2 border border-border rounded-lg px-3 bg-white cursor-pointer text-sm font-body h-[38px]">
              <input type="checkbox" checked={f.instock} onChange={(e) => choose({ ...f, instock: e.target.checked })} className="accent-[#F7A800] w-4 h-4" />
              In stock only
            </label>
          </div>
          {active > 0 && (
            <button type="button" onClick={() => choose(DEFAULT_FILTERS)} className="px-4 py-2 border border-border rounded-lg text-sm text-gray-500 hover:bg-gray-100 transition-colors font-body">
              Clear{active > 1 ? ` (${active})` : ''}
            </button>
          )}
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="text-center text-gray-500 font-body py-10">No deals match these filters.</p>
      ) : (
        <DealGroups groups={groups} />
      )}
    </>
  );
}

function DealGroups({ groups }: { groups: DealGroup[] }) {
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
          <PriceLines codeLine={r.code} price={r.price} mrp={r.mrp} pct={r.pct} kind={r.lab === 'best' ? 'best' : r.lab === 'tie' ? 'tie' : r.lab === 'only' ? 'only' : null} names={r.sn} scrapedAt={r.at} />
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
        {r.tier === 'hot' && <span className="w-fit text-xs font-bold text-white bg-primary-dark rounded px-1.5 py-0.5">Hot deal</span>}
        <span className="text-xs font-bold text-primary" aria-hidden="true">Compare →</span>
      </div>
    </li>
    </FreshOnly>
  );
}
