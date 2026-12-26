import { inStockPriceRows } from '@/lib/price-index';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
import { must } from '@/lib/read-result';
import { keepEnabled } from '@/lib/store-filter';
import { storedCache } from '@/lib/no-storage-render';
import { LIST_CLOCKS } from '@/lib/kv-list-cache';
import { visitorPictureSrcs } from '@/lib/visitor-pictures';
import { enabledStoreIds } from '@/lib/stores';
import Link from 'next/link';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { createServerClient } from '@/lib/supabase';
import { slugify } from '@/lib/utils';
import { BudgetForm } from './BudgetForm';
import { getStores, storeLabels } from '@/lib/stores';
import { abhinav12Price } from '@/lib/abhinav12';
import { shownTheme } from '@/lib/theme-display';
import { SetFilterBar } from '@/components/sets/SetFilterBar';

export const metadata: Metadata = buildMetadata({
  title: 'Budget Calculator — The Lab',
  description: 'Find the best LEGO sets for your budget — live Indian store prices across Toycra and LEGO.in.',
  path: '/lab/budget-calculator',
});

interface SetResult {
  set_number: string;
  name:       string;
  theme:      string | null;
  pieces:     number | null;
  image_url:  string | null;
  best_price: number;
  store_id:   string;
  compare_at: number | null;
}

function fmtInr(n: number) {
  return `₹${Math.round(n).toLocaleString('en-IN')}`;
}

// The set rows of the budget calculator (no prices in these copies). Read only for the sets that have an in-stock price in an
// enabled store: their numbers, sorted, 150 at a time, because a request returns at most 1,000 rows and the catalogue has 26,670
// sets. Each chunk is one shared copy for 24 hours, keyed by its own numbers.
const BUDGET_CHUNK = 150;
function loadBudgetChunk(numbers: string[]) {
  return storedCache(async () => {
    const data = must(await createServerClient().from('sets').select('set_number, name, theme, pieces, image_url').in('set_number', numbers));
    return data ?? [];
  }, ['budget_sets_chunk', ...numbers], { revalidate: ARTICLE_COPY_SECONDS })();
}
async function loadBudgetSets(numbers: string[]) {
  const sorted = [...numbers].sort();
  const out: any[] = [];
  for (let i = 0; i < sorted.length; i += BUDGET_CHUNK) out.push(...(await loadBudgetChunk(sorted.slice(i, i + BUDGET_CHUNK))));
  return out;
}

// The best in-stock price of every set, from the one shared price list (price-index), then the sets of those prices.
async function loadBudgetBase() {
  const enabled = await enabledStoreIds();
  const allPrices = (await inStockPriceRows()).filter((p) => p.price_inr != null).map((p) => ({ ...p, price_inr: Number(p.price_inr) }));
  const enabledPrices = keepEnabled(allPrices as typeof allPrices, enabled);
  // Best price per set (lowest across all stores)
  const bestBySet = new Map<string, { price: number; store_id: string; compare_at: number | null }>();
  for (const p of enabledPrices) {
    const cur = bestBySet.get(p.set_id);
    if (!cur || p.price_inr < cur.price) {
      bestBySet.set(p.set_id, { price: p.price_inr, store_id: p.store_id, compare_at: p.compare_at_price_inr ?? null });
    }
  }
  const best = Array.from(bestBySet.entries()).map(([set_id, v]) => ({ set_id, ...v }));
  const bestIds = new Set(best.map((b) => b.set_id));
  const sets = await loadBudgetSets([...bestIds]);
  return { best, sets };
}

export default async function BudgetCalculatorPage(
  props: {
    searchParams: Promise<{ min?: string; max?: string; theme?: string }>;
  }
) {
  // FP5.1: store names come from the retailer registry (src/lib/stores.ts).
  const STORE_LABELS = storeLabels(await getStores());
  const searchParams = await props.searchParams;
  const min = Math.max(0, parseInt(searchParams.min ?? '1000', 10) || 0);
  const max = Math.max(min, parseInt(searchParams.max ?? '5000', 10) || 5000);
  const themeFilter = searchParams.theme || '';

  // The best in-stock price of every set, from the shared copy (the price clock). The budget range is applied after it.
  const base = await loadBudgetBase();
  const inBudget = base.best
    .filter((v) => v.price >= min && v.price <= max)
    .map((v) => ({ set_id: v.set_id, price: v.price, store_id: v.store_id, compare_at: v.compare_at }));

  let results: SetResult[] = [];

  if (inBudget.length > 0) {
    const setMap = new Map(base.sets.map((s: any) => [s.set_number, s]));

    results = inBudget
      .map(({ set_id, price, store_id, compare_at }) => {
        const s = setMap.get(set_id);
        if (!s) return null;
        return {
          set_number: s.set_number as string,
          name:       s.name as string,
          theme:      (s.theme as string | null) ?? null,
          pieces:     (s.pieces as number | null) ?? null,
          image_url:  (s.image_url as string | null) ?? null,
          best_price: price,
          store_id,
          compare_at,
        };
      })
      .filter((r): r is SetResult => r !== null)
      .sort((a, b) => (b.pieces ?? 0) - (a.pieces ?? 0));
  }

  const fmtRange =
    min === 0
      ? `under ${fmtInr(max)}`
      : max >= 999999
      ? `above ${fmtInr(min)}`
      : `between ${fmtInr(min)} and ${fmtInr(max)}`;

  // The Theme box lists the themes that have a set in the chosen budget, plus the chosen one (so it always shows).
  const budgetThemes = new Set(results.map((r) => r.theme).filter((t): t is string => !!t));
  if (themeFilter) budgetThemes.add(themeFilter);
  const themeNames = [...budgetThemes].sort();

  // The shared bar's Theme box, applied to the results (already in memory).
  results = themeFilter ? results.filter((r) => r.theme === themeFilter) : results;

  return (
    <div style={{ background: '#fff', minHeight: '100vh', fontFamily: 'var(--font-inter), sans-serif', color: 'var(--boi-text)' }}>

      {/* Header — lab tool pattern */}
      <div style={{ padding: '20px 28px 0', borderLeft: '4px solid #F7A800', margin: '8px 24px 0' }}>
        <Link href="/lab" style={{ color: 'var(--boi-blue)', fontSize: '0.875rem', fontWeight: 600, textDecoration: 'none' }}>
          ← The Lab
        </Link>
        <h1 style={{ fontFamily: 'var(--font-fredoka)', fontWeight: 700, fontSize: '1.75rem', color: 'var(--boi-text)', margin: '4px 0 2px' }}>
          Budget Calculator
        </h1>
        <p style={{ color: 'var(--boi-text-secondary)', fontSize: '0.875rem', margin: '0 0 2px' }}>
          Find the best LEGO sets for your budget — live Indian store prices.
        </p>
        <p style={{ color: '#CBD5E0', fontSize: '0.875rem', margin: 0 }}>
          Toycra, LEGO.in · Sorted by piece count
        </p>
      </div>

      {/* Input section */}
      <div style={{ padding: '24px 28px 8px' }}>
        <BudgetForm defaultMin={min} defaultMax={max} />
      </div>

      {/* Result count */}
      <div style={{ padding: '8px 28px 0' }}>
        <SetFilterBar
          state={{ theme: themeFilter, sort: 'none', price: '', instock: false }}
          themeOptions={themeNames.map((t) => ({ value: t, label: t }))}
          sortOptions={[]}
          defaultSort="none"
          priceOptions={[]}
          hideSort
          hidePrice
          submitTo="/lab/budget-calculator"
          clearTo={`/lab/budget-calculator?min=${min}&max=${max}`}
          hidden={{ min: String(min), max: String(max) }}
        />
      </div>

      <div style={{ padding: '8px 28px 0', fontSize: '0.875rem', fontWeight: 700, color: results.length > 0 ? 'var(--boi-saffron)' : '#9AA5B4' }}>
        {results.length > 0
          ? `${results.length} set${results.length !== 1 ? 's' : ''} available ${fmtRange} right now`
          : themeFilter
            ? 'No sets match your filters.'
            : `No sets currently in stock ${fmtRange} — try widening your budget`}
      </div>

      {/* Results grid */}
      <div style={{ padding: '14px 24px 48px' }}>
        {results.length > 0 ? (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', gap: 16 }}>
            {results.map((r) => {
              const slug        = `${r.set_number}-${slugify(r.name)}`;
              const storeName   = STORE_LABELS[r.store_id] ?? r.store_id;
              // ABHINAV12 only on full-price Toycra listings (src/lib/abhinav12.ts).
              const discounted  = abhinav12Price({ store_id: r.store_id, price_inr: r.best_price, compare_at_price_inr: r.compare_at });

              return (
                <div key={r.set_number} style={{
                  border: '1px solid rgba(0,0,0,0.08)', borderRadius: 14, overflow: 'hidden',
                  background: '#fff', display: 'flex', flexDirection: 'column',
                  boxShadow: '0 1px 4px rgba(0,0,0,0.05)',
                }}>
                  {/* Image */}
                  <div style={{ background: '#F8F9FA', display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 130 }}>
                    {visitorPictureSrcs([r.image_url])[0]
                      ? <img src={visitorPictureSrcs([r.image_url])[0]!} alt={r.name} style={{ maxHeight: 110, maxWidth: '90%', objectFit: 'contain' }} />
                      : <span style={{ fontSize: '2.75rem' }}>🧱</span>}
                  </div>

                  {/* Body */}
                  <div style={{ padding: '12px 14px 14px', flex: 1, display: 'flex', flexDirection: 'column', gap: 5 }}>
                    <div>
                      <Link
                        href={`/sets/${slug}`}
                        style={{ fontWeight: 700, fontSize: '0.875rem', color: 'var(--boi-text)', textDecoration: 'none', lineHeight: 1.35, display: 'block' }}
                      >
                        {r.name}
                      </Link>
                      <div style={{ fontSize: '0.875rem', color: '#9AA5B4', marginTop: 2 }}>
                        #{r.set_number}
                        {shownTheme(r.theme) ? ` · ${shownTheme(r.theme)}` : ''}
                        {r.pieces ? ` · ${r.pieces.toLocaleString('en-IN')} pcs` : ''}
                      </div>
                    </div>

                    {/* Store badge */}
                    <div style={{ display: 'inline-flex', alignItems: 'center', background: '#EEF2FF', borderRadius: 6, padding: '2px 8px', width: 'fit-content' }}>
                      <span style={{ fontSize: '0.875rem', fontWeight: 700, color: 'var(--color-primary-dark)' }}>
                        {storeName}
                      </span>
                    </div>

                    {/* Price */}
                    <div>
                      <span style={{ fontFamily: 'var(--font-fredoka)', fontWeight: 700, fontSize: '1.5rem', color: 'var(--color-primary-dark)', lineHeight: 1 }}>
                        {fmtInr(r.best_price)}
                      </span>
                      {discounted && (
                        <div style={{ fontSize: '0.875rem', marginTop: 3 }}>
                          <span style={{ color: '#16a34a', fontWeight: 700 }}>
                            {fmtInr(discounted)} with ABHINAV12
                          </span>
                          <span style={{ color: '#CBD5E0', marginLeft: 4 }}>· 12% off above ₹500</span>
                        </div>
                      )}
                    </div>

                    {/* CTA */}
                    <Link
                      href={`/sets/${slug}`}
                      style={{
                        marginTop: 'auto', display: 'block', textAlign: 'center',
                        background: 'var(--color-primary-dark)', color: '#fff',
                        fontWeight: 700, fontSize: '0.875rem',
                        padding: '9px 16px', borderRadius: 10, textDecoration: 'none',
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
        ) : null}
      </div>
    </div>
  );
}
