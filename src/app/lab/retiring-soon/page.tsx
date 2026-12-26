import { inStockPriceRows } from '@/lib/price-index';
import { must } from '@/lib/read-result';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
import { keepEnabled } from '@/lib/store-filter';
import { visitorPicture } from '@/lib/visitor-pictures';
import { enabledStoreIds } from '@/lib/stores';
import Link from 'next/link';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { createServerClient } from '@/lib/supabase';
import { storedCache } from '@/lib/no-storage-render';
import { LIST_CLOCKS } from '@/lib/kv-list-cache';
import { slugify } from '@/lib/utils';
import { getStores, storeLabels } from '@/lib/stores';
import { abhinav12Price } from '@/lib/abhinav12';
import { shownTheme } from '@/lib/theme-display';
import { SetFilterBar } from '@/components/sets/SetFilterBar';
import { SETS_PRICE_BANDS } from '@/lib/price-bands';

// P10 revalidate audit (29 Sep): this route had no revalidate of its own and was either built
// once per deploy (its data froze between deploys) or refreshed only as a side effect of a shared
// read. Its cadence is now explicit and checked in CI.
// No revalidate: the shared bar reads the address (searchParams), so the page renders on each request. The list comes from the
// cached copies, so a request makes no database read. This replaces the P10 cadence of 86400 s; the owner should confirm it.

export const metadata: Metadata = buildMetadata({
  title: 'Retirement Radar — The Lab',
  description: 'LEGO sets retiring soon in India — 90-day window. Buy before they\'re gone.',
  path: '/lab/retiring-soon',
});

function fmtInr(n: number) {
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

function daysUntil(dateStr: string): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(dateStr + 'T00:00:00');
  return Math.ceil((target.getTime() - today.getTime()) / 86400000);
}

function fmtDate(dateStr: string): string {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

interface RetSet {
  set_number: string;
  name:       string;
  theme:      string | null;
  pieces:     number | null;
  image_url:  string | null;
  lego_mrp_inr: number | null;
  retirement_date: string;
  best_price: number | null;
  store_id:   string | null;
  compare_at: number | null;
}

// The retiring sets and their in-stock prices: one shared copy on the price clock (4 h).
// The retiring sets (no prices in this copy): one shared copy for 24 hours.
const loadRetiringBase = storedCache(async () => {
  const supabase = createServerClient();
  const setsRaw = must(await supabase
    .from('sets')
    .select('set_number, name, theme, pieces, image_url, lego_mrp_inr, retirement_date')
    .eq('is_retiring_soon', true)
    .not('retirement_date', 'is', null)
    .order('retirement_date', { ascending: true }));
  return { setsRaw: setsRaw ?? [] };
}, ['retiring_base'], { revalidate: ARTICLE_COPY_SECONDS }, () => LIST_CLOCKS.priceList / 1000);

export default async function RetiringSoonPage(props: { searchParams: Promise<{ theme?: string; price?: string }> }) {
  // FP5.1: store names come from the retailer registry (src/lib/stores.ts).
  const STORE_LABELS = storeLabels(await getStores());
  const enabled = await enabledStoreIds();
  const { setsRaw } = await loadRetiringBase();
  // The prices of these sets, from the one shared price list (in stock, with a price).
  const pricesData = await inStockPriceRows((setsRaw as { set_number: string }[]).map((x) => x.set_number));

  const sets = (setsRaw ?? []) as {
    set_number: string; name: string; theme: string | null; pieces: number | null;
    image_url: string | null; lego_mrp_inr: number | null; retirement_date: string;
  }[];

  const setNumbers = sets.map(s => s.set_number);

  const bestPrices = new Map<string, { price: number; store_id: string; compare_at: number | null }>();
  if (setNumbers.length > 0) {
    for (const p of keepEnabled((pricesData ?? []) as { set_id: string; store_id: string; price_inr: number; compare_at_price_inr: number | null }[], enabled)) {
      const cur = bestPrices.get(p.set_id);
      if (!cur || p.price_inr < cur.price) {
        bestPrices.set(p.set_id, { price: p.price_inr, store_id: p.store_id, compare_at: p.compare_at_price_inr });
      }
    }
  }

  const allResults: RetSet[] = sets.map(s => {
    const bp = bestPrices.get(s.set_number);
    return {
      set_number:      s.set_number,
      name:            s.name,
      theme:           s.theme,
      pieces:          s.pieces,
      image_url:       s.image_url,
      lego_mrp_inr:    s.lego_mrp_inr,
      retirement_date: s.retirement_date,
      best_price:      bp?.price ?? null,
      store_id:        bp?.store_id ?? null,
      compare_at:      bp?.compare_at ?? null,
    };
  });

  // The shared bar's Theme and Price boxes, applied to the list held in the cached copies (no read per click).
  const searchParams = await props.searchParams;
  const themeFilter = searchParams.theme || '';
  const priceBand = (searchParams.price && Object.prototype.hasOwnProperty.call(SETS_PRICE_BANDS, searchParams.price) ? SETS_PRICE_BANDS[searchParams.price] : null);
  const results = allResults.filter((r) =>
    (!themeFilter || r.theme === themeFilter) &&
    (!priceBand || (r.best_price != null && r.best_price >= priceBand.min && r.best_price <= priceBand.max)));
  // The chosen theme stays in the Theme box even when nothing matches (the box would otherwise jump to All themes).
  const themeNames = Array.from(new Set([...allResults.map((r) => r.theme), themeFilter || null].filter((t): t is string => !!t))).sort();

  // Group by retirement date
  const dateGroups = new Map<string, RetSet[]>();
  for (const r of results) {
    const group = dateGroups.get(r.retirement_date) ?? [];
    group.push(r);
    dateGroups.set(r.retirement_date, group);
  }

  return (
    <div style={{ background: '#fff', minHeight: '100vh', fontFamily: 'var(--font-inter), sans-serif', color: 'var(--boi-text)' }}>

      {/* Header — lab tool pattern */}
      <div style={{ padding: '20px 28px 0', borderLeft: '4px solid #F7A800', margin: '8px 24px 0' }}>
        <Link href="/lab" style={{ color: 'var(--boi-blue)', fontSize: '0.875rem', fontWeight: 600, textDecoration: 'none' }}>
          ← The Lab
        </Link>
        <h1 style={{ fontFamily: 'var(--font-fredoka)', fontWeight: 700, fontSize: '1.75rem', color: 'var(--boi-text)', margin: '4px 0 2px' }}>
          Retirement Radar
        </h1>
        <p style={{ color: 'var(--boi-text-secondary)', fontSize: '0.875rem', margin: '0 0 2px' }}>
          {results.length} LEGO set{results.length !== 1 ? 's' : ''} retiring in the next 90 days. Buy before they&apos;re gone.
        </p>
        <p style={{ color: '#CBD5E0', fontSize: '0.875rem', margin: 0 }}>
          Sorted by retirement date
        </p>
      </div>

      <div style={{ padding: '16px 24px 0' }}>
        <SetFilterBar
          state={{ theme: themeFilter, sort: 'none', price: searchParams.price && SETS_PRICE_BANDS[searchParams.price] ? searchParams.price : '', instock: false }}
          themeOptions={themeNames.map((t) => ({ value: t, label: t }))}
          sortOptions={[]}
          defaultSort="none"
          priceOptions={Object.entries(SETS_PRICE_BANDS).map(([k, v]) => ({ value: k, label: v.label }))}
          hideSort
          submitTo="/lab/retiring-soon"
          clearTo="/lab/retiring-soon"
        />
      </div>

      {/* Grouped by date */}
      <div style={{ padding: '24px 24px 48px' }}>
        {results.length === 0 ? (
          <p style={{ color: '#9AA5B4', fontSize: '0.875rem' }}>
            {themeFilter || priceBand ? 'No sets match your filters.' : 'No sets retiring in the next 90 days. Check back soon.'}
          </p>
        ) : (
          Array.from(dateGroups.entries()).map(([date, group]) => {
            const days = daysUntil(date);
            const urgencyColor = days <= 30 ? '#dc2626' : days <= 60 ? '#F7A800' : '#64748b';

            return (
              <div key={date} style={{ marginBottom: 36 }}>
                {/* Date header */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--boi-text)' }}>
                    Retiring {fmtDate(date)}
                  </span>
                  <span style={{
                    background: urgencyColor, color: '#fff',
                    borderRadius: 20, padding: '2px 10px',
                    fontSize: '0.875rem', fontWeight: 700,
                  }}>
                    {days} day{days !== 1 ? 's' : ''} left
                  </span>
                  <span style={{ color: '#CBD5E0', fontSize: '0.875rem' }}>
                    {group.length} set{group.length !== 1 ? 's' : ''}
                  </span>
                </div>

                {/* Set grid */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 14 }}>
                  {group.map(r => {
                    const slug      = `${r.set_number}-${slugify(r.name)}`;
                    const storeName = r.store_id ? (STORE_LABELS[r.store_id] ?? r.store_id) : null;
                    // ABHINAV12 only on full-price Toycra listings (src/lib/abhinav12.ts).
                    const discounted = r.store_id ? abhinav12Price({ store_id: r.store_id, price_inr: r.best_price, compare_at_price_inr: r.compare_at, mrp_inr: r.lego_mrp_inr }) : null;

                    return (
                      <div key={r.set_number} style={{
                        border: '1px solid rgba(0,0,0,0.08)', borderRadius: 12, overflow: 'hidden',
                        background: '#fff', display: 'flex', flexDirection: 'column',
                        boxShadow: '0 1px 4px rgba(0,0,0,0.05)',
                      }}>
                        {/* Urgency stripe */}
                        <div style={{ height: 3, background: urgencyColor }} />

                        {/* Image */}
                        <div style={{ background: '#F8F9FA', display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 110 }}>
                          {visitorPicture(r.image_url)
                            ? <img src={visitorPicture(r.image_url)!} alt={r.name} style={{ maxHeight: 90, maxWidth: '90%', objectFit: 'contain' }} />
                            : <span style={{ fontSize: '2rem' }}>🧱</span>}
                        </div>

                        {/* Body */}
                        <div style={{ padding: '10px 12px 12px', flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div>
                            <Link
                              href={`/sets/${slug}`}
                              style={{ fontWeight: 700, fontSize: '0.875rem', color: 'var(--boi-text)', textDecoration: 'none', lineHeight: 1.3, display: 'block' }}
                            >
                              {r.name}
                            </Link>
                            <div style={{ fontSize: '0.875rem', color: '#9AA5B4', marginTop: 2 }}>
                              #{r.set_number}
                              {shownTheme(r.theme) ? ` · ${shownTheme(r.theme)}` : ''}
                              {r.pieces ? ` · ${r.pieces.toLocaleString('en-IN')} pcs` : ''}
                            </div>
                          </div>

                          {/* Price */}
                          <div style={{ marginTop: 'auto', paddingTop: 6 }}>
                            {r.best_price ? (
                              <>
                                {storeName && (
                                  <div style={{ display: 'inline-flex', alignItems: 'center', background: '#EEF2FF', borderRadius: 6, padding: '1px 7px', marginBottom: 4 }}>
                                    <span style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--color-primary-dark)' }}>{storeName}</span>
                                  </div>
                                )}
                                <div>
                                  <span style={{ fontFamily: 'var(--font-fredoka)', fontWeight: 700, fontSize: '1.25rem', color: 'var(--color-primary-dark)', lineHeight: 1 }}>
                                    {fmtInr(r.best_price)}
                                  </span>
                                </div>
                                {discounted && (
                                  <div style={{ fontSize: '0.875rem', color: '#16a34a', fontWeight: 700 }}>
                                    {fmtInr(discounted)} with ABHINAV12
                                  </div>
                                )}
                              </>
                            ) : r.lego_mrp_inr ? (
                              <div style={{ fontSize: '0.875rem', color: '#9AA5B4' }}>
                                MRP {fmtInr(r.lego_mrp_inr)}
                                <div style={{ fontSize: '0.875rem', color: '#CBD5E0' }}>Not in stock online</div>
                              </div>
                            ) : (
                              <div style={{ fontSize: '0.875rem', color: '#CBD5E0' }}>Price unavailable</div>
                            )}
                          </div>

                          <Link
                            href={`/sets/${slug}`}
                            style={{
                              marginTop: 6, display: 'block', textAlign: 'center',
                              background: 'var(--color-primary-dark)', color: '#fff',
                              fontWeight: 700, fontSize: '0.875rem',
                              padding: '7px 12px', borderRadius: 8, textDecoration: 'none',
                              boxShadow: '0 2px 0 rgba(0,0,0,0.18)',
                            }}
                          >
                            View Set →
                          </Link>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
