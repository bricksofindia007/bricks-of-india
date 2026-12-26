import { inStockPriceRows } from '@/lib/price-index';
import { compareSeries, totalWords, unitOf, yearRange } from '@/lib/cmf-units';
import { must } from '@/lib/read-result';
import { keepEnabled } from '@/lib/store-filter';
import { enabledStoreIds } from '@/lib/stores';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { createServerClient } from '@/lib/supabase';
import { storedCache } from '@/lib/no-storage-render';
import { LIST_CLOCKS } from '@/lib/kv-list-cache';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
import { MinifigHq } from './MinifigHq';
import { getStores, storeLabels } from '@/lib/stores';

// P10 revalidate audit (29 Sep): this route had no revalidate of its own and was either built
// once per deploy (its data froze between deploys) or refreshed only as a side effect of a shared
// read. Its cadence is now explicit and checked in CI.
export const revalidate = 86400; // = READ_REVALIDATE_SECONDS (src/lib/route-cadence.ts; segment config must be a literal)

// Nav label is "Minifig HQ" (2026-08-11 rebuild — promoted from a /lab
// tool to its own top-nav slot, replacing Community there). Title, meta
// description, and the on-page H1 deliberately keep "CMF" / "Collectible
// Minifigures" explicit for search — the nav rename doesn't change what
// people actually search for.
//
// No trailing "| Bricks of India" here — the root layout's
// title.template ("%s | Bricks of India") appends it automatically.
// Confirmed live (2026-08-11): several existing pages (e.g. /deals,
// /reviews) already double it up by including their own suffix on top
// of the template — a real, pre-existing, site-wide title bug, flagged
// separately rather than fixed here (18 files affected, out of scope for
// this build).
export const metadata: Metadata = buildMetadata({
  title: 'Minifig HQ — LEGO CMF Collectible Minifigures Guide',
  description: 'Browse every LEGO Collectible Minifigures (CMF) series from 2010–2026 — every figure, every series, with enlargeable images.',
  path: '/minifig-hq',
});

export type FigureData = {
  set_number: string;
  name:       string;
  image_url:  string | null;
};

export type PriceData = {
  store_id:  string;
  price_inr: number;
  compare_at_price_inr?: number | null;
};

export type SeriesData = {
  setNumber: string;
  theme:   string;
  year:    number;
  figures: FigureData[];
  prices:  PriceData[];
};

// The figure list (24 hours, one copy: the catalogue changes rarely) and the series prices (the 4-hour price clock).
const loadMinifigRows = storedCache(async () => {
  const data = must(await createServerClient()
    .from('cmf_figures')
    .select('figure_number, series_set_number, name, year, image_url, series_name, figure_index')
    .order('series_set_number', { ascending: true })
    .order('figure_index',       { ascending: true }));
  return data ?? [];
}, ['minifig_rows_v2'], { revalidate: ARTICLE_COPY_SECONDS });


export default async function MinifigHqPage() {
  const enabled = await enabledStoreIds();

  // Figures from cmf_figures (populated by sync-cmf-figures.mjs, images backfilled from Brickset where available
  // (the brickset backfill script is retired; see image_source column)
  const rawRows = await loadMinifigRows();

  type CmfRow = { figure_number: string; series_set_number: string; name: string; year: number | null; image_url: string | null; series_name: string; figure_index: number };

  // Group by series_set_number, preserving figure order
  const bySeriesMap = new Map<string, SeriesData>();
  for (const row of (rawRows ?? []) as CmfRow[]) {
    if (!bySeriesMap.has(row.series_set_number)) {
      bySeriesMap.set(row.series_set_number, {
        setNumber: row.series_set_number,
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
    });
  }

  // Build SeriesData[], newest year first; track series_set_number → index for price mapping
  const seriesSetToIdx = new Map<string, number>();
  const seriesList: SeriesData[] = Array.from(bySeriesMap.entries())
    .sort(([, a], [, b]) => compareSeries(a, b))
    .map(([key, val], i) => { seriesSetToIdx.set(key, i); return val; });

  // Fetch store prices by base series set_number (blind-bag level, not individual figures)
  const allSeriesNums = Array.from(bySeriesMap.keys());
  if (allSeriesNums.length > 0) {
    const priceRows = await inStockPriceRows(allSeriesNums);

    for (const p of keepEnabled((priceRows ?? []) as { set_id: string; store_id: string; price_inr: number; compare_at_price_inr: number | null }[], enabled)) {
      const idx = seriesSetToIdx.get(p.set_id);
      if (idx !== undefined) seriesList[idx].prices.push({ store_id: p.store_id, price_inr: p.price_inr, compare_at_price_inr: p.compare_at_price_inr });
    }
  }

  const totalFigures = seriesList.reduce((sum, s) => sum + (unitOf(s.setNumber) === 'figures' ? s.figures.length : 0), 0);
  const totalCars = seriesList.reduce((sum, s) => sum + (unitOf(s.setNumber) === 'cars' ? s.figures.length : 0), 0);

  return (
    <div style={{ background: '#fff', minHeight: '100vh', fontFamily: 'var(--font-inter), sans-serif', color: 'var(--boi-text)' }}>

      {/* Header — top-level page pattern (no longer a /lab tool) */}
      <div style={{ padding: '20px 28px 0', borderLeft: '4px solid #F7A800', margin: '8px 24px 0' }}>
        <h1 style={{ fontFamily: 'var(--font-fredoka)', fontWeight: 700, fontSize: '1.75rem', color: 'var(--boi-text)', margin: '4px 0 2px' }}>
          Minifig HQ — LEGO CMF Collectible Minifigures
        </h1>
        <p style={{ color: 'var(--boi-text-secondary)', fontSize: '0.875rem', margin: '0 0 2px' }}>
          Every Collectible Minifigures (CMF) series, browsable by figure. Click any figure to see it larger.
        </p>
        <p style={{ color: '#CBD5E0', fontSize: '0.875rem', margin: 0 }}>
          {seriesList.length} series · {totalWords(totalFigures, totalCars)} · {yearRange(seriesList)}
        </p>
      </div>

      <MinifigHq seriesList={seriesList} storeLabels={storeLabels(await getStores())} />
    </div>
  );
}
