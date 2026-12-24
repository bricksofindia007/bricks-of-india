import { keepEnabled } from '@/lib/store-filter';
import { enabledStoreIds } from '@/lib/stores';
import Link from 'next/link';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { createServerClient } from '@/lib/supabase';
import { storedCache } from '@/lib/no-storage-render';
import { LIST_CLOCKS } from '@/lib/kv-list-cache';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
import { CmfTracker } from './CmfTracker';
import { getStores, storeLabels } from '@/lib/stores';

// P10 revalidate audit (29 Sep): this route had no revalidate of its own and was either built
// once per deploy (its data froze between deploys) or refreshed only as a side effect of a shared
// read. Its cadence is now explicit and checked in CI.
export const revalidate = 86400; // = READ_REVALIDATE_SECONDS (src/lib/route-cadence.ts; segment config must be a literal)

export const metadata: Metadata = buildMetadata({
  title: 'CMF Tracker — The Lab',
  description: 'Browse every LEGO Collectible Minifigures series from 2010–2026 and track which figures you own.',
  path: '/lab/cmf-tracker',
});

export type FigureData = {
  set_number: string;
  name:       string;
  image_url:  string | null;
  figure_id?: string;
};

export type PriceData = {
  store_id:  string;
  price_inr: number;
  compare_at_price_inr?: number | null;
};

export type SeriesData = {
  theme:   string;
  year:    number;
  figures: FigureData[];
  prices:  PriceData[];
};

// Names that indicate a bundle/pack, not an individual figure
const BUNDLE_RE = /complete|sealed box|\b6.?pack\b|sealed|\bbox\b/i;

function sortBySetNum(a: FigureData, b: FigureData): number {
  // "71051-10" → 10, "71051-1" → 1, "71051" → 0
  const nA = parseInt(a.set_number.split('-')[1] ?? '0', 10);
  const nB = parseInt(b.set_number.split('-')[1] ?? '0', 10);
  return nA - nB;
}

// The figure list (24 hours, one copy: the catalogue changes rarely) and the series prices (the 4-hour price clock).
const loadCmfTrackerRows = storedCache(async () => {
  const { data } = await createServerClient()
    .from('cmf_figures')
    .select('id, figure_number, series_set_number, name, year, image_url, series_name, figure_index')
    .order('series_set_number', { ascending: true })
    .order('figure_index',       { ascending: true });
  return data ?? [];
}, ['cmf_tracker_rows'], { revalidate: ARTICLE_COPY_SECONDS });

const loadCmfSeriesPrices = storedCache(async (seriesNumbers: string[]) => {
  const { data } = await createServerClient()
    .from('store_prices')
    .select('set_id, store_id, price_inr, compare_at_price_inr')
    .eq('in_stock', true)
    .not('price_inr', 'is', null)
    .in('set_id', seriesNumbers);
  return data ?? [];
}, ['cmf_tracker_series_prices'], { revalidate: LIST_CLOCKS.priceList / 1000 });

export default async function CmfTrackerPage() {
  const enabled = await enabledStoreIds();

  // Figures from cmf_figures (populated by sync-cmf-figures.mjs)
  const rawRows = await loadCmfTrackerRows();

  type CmfRow = { id: string; figure_number: string; series_set_number: string; name: string; year: number | null; image_url: string | null; series_name: string; figure_index: number };

  // Group by series_set_number, preserving figure order
  const bySeriesMap = new Map<string, SeriesData>();
  for (const row of (rawRows ?? []) as CmfRow[]) {
    if (!bySeriesMap.has(row.series_set_number)) {
      bySeriesMap.set(row.series_set_number, {
        theme:   row.series_name,
        year:    row.year ?? 0,
        figures: [],
        prices:  [],
      });
    }
    bySeriesMap.get(row.series_set_number)!.figures.push({
      set_number: row.figure_number,
      name:       row.name,
      image_url:  row.image_url ?? null,
      figure_id:  row.id,
    });
  }

  // Build SeriesData[], newest year first; track series_set_number → index for price mapping
  const seriesSetToIdx = new Map<string, number>();
  const seriesList: SeriesData[] = Array.from(bySeriesMap.entries())
    .sort(([, a], [, b]) => b.year - a.year || b.theme.localeCompare(a.theme))
    .map(([key, val], i) => { seriesSetToIdx.set(key, i); return val; });

  // Fetch store prices by base series set_number (blind-bag level, not individual figures)
  const allSeriesNums = Array.from(bySeriesMap.keys());
  if (allSeriesNums.length > 0) {
    const priceRows = await loadCmfSeriesPrices(allSeriesNums);

    for (const p of keepEnabled((priceRows ?? []) as { set_id: string; store_id: string; price_inr: number; compare_at_price_inr: number | null }[], enabled)) {
      const idx = seriesSetToIdx.get(p.set_id);
      if (idx !== undefined) seriesList[idx].prices.push({ store_id: p.store_id, price_inr: p.price_inr, compare_at_price_inr: p.compare_at_price_inr });
    }
  }

  const totalFigures = seriesList.reduce((sum, s) => sum + s.figures.length, 0);

  return (
    <div style={{ background: '#fff', minHeight: '100vh', fontFamily: 'var(--font-inter), sans-serif', color: 'var(--boi-text)' }}>

      {/* Header — lab tool pattern */}
      <div style={{ padding: '20px 28px 0', borderLeft: '4px solid #F7A800', margin: '8px 24px 0' }}>
        <Link href="/lab" style={{ color: 'var(--boi-blue)', fontSize: '0.78rem', fontWeight: 600, textDecoration: 'none' }}>
          ← The Lab
        </Link>
        <h1 style={{ fontFamily: 'var(--font-fredoka)', fontWeight: 700, fontSize: '1.7rem', color: 'var(--boi-text)', margin: '4px 0 2px' }}>
          CMF Tracker
        </h1>
        <p style={{ color: 'var(--boi-text-secondary)', fontSize: '0.85rem', margin: '0 0 2px' }}>
          Browse every Collectible Minifigures series and track what you own.
        </p>
        <p style={{ color: '#CBD5E0', fontSize: '0.72rem', margin: 0 }}>
          {seriesList.length} series · {totalFigures} figures · 2010–2026
        </p>
      </div>

      <CmfTracker seriesList={seriesList} storeLabels={storeLabels(await getStores())} />
    </div>
  );
}
