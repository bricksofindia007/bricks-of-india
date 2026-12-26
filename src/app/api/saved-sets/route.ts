import { NextRequest, NextResponse } from 'next/server';
import { FEATURE_FLAGS } from '@/lib/feature-flags';
import { isSetNumber, PRICE_READ_CAP } from '@/lib/my-collection';
import { loadStoredRate } from '@/lib/usd-rate-server';
import { getPriceSummaries } from '@/lib/price-summary';
import { readPriceIndex } from '@/lib/price-index';
import { isPriceFresh } from '@/lib/price-freshness';
import { collectionFacts } from '@/lib/collection-facts';
import { getStores, storeLabels } from '@/lib/stores';

// Today's best price and store for the sets in a visitor's My Collection, one call per page view.
// Prices come from the shared price list (fresh prices only); catalogue facts from one row per set, kept 24 hours.
// No key of its own. Off while the My Collection flag is off (404). At most PRICE_READ_CAP sets per call.
// If the catalogue cannot be read, the prices still come back and the facts are left empty; the page keeps names and pieces from the browser.

const SITE_HOSTS = new Set(['bricksofindia.com', 'www.bricksofindia.com']);

/** Only requests from the site itself. */
function siteOnly(req: NextRequest): boolean {
  const sfs = req.headers.get('sec-fetch-site');
  if (sfs) return sfs === 'same-origin';
  const ref = req.headers.get('referer');
  if (!ref) return false;
  try {
    const host = new URL(ref).host;
    return SITE_HOSTS.has(host) || host === req.nextUrl.host;
  } catch {
    return false;
  }
}

export async function GET(request: NextRequest) {
  if (!FEATURE_FLAGS.myCollectionPage) return new NextResponse(null, { status: 404 });
  if (!siteOnly(request)) return new NextResponse(null, { status: 403 });

  const raw = (request.nextUrl.searchParams.get('ids') ?? '').split(',').map((s) => s.trim());
  const ids = [...new Set(raw.filter(isSetNumber))].sort();
  if (ids.length > PRICE_READ_CAP) return NextResponse.json({ error: 'too many sets' }, { status: 400 });

  // A failed catalogue read is logged and leaves the facts empty: the prices still come back, and nothing is guessed.
  let facts: Awaited<ReturnType<typeof collectionFacts>> = new Map();
  try {
    facts = await collectionFacts(ids);
  } catch (e) {
    console.error('[my-collection] catalogue read failed:', (e as Error).message);
  }
  // The shared price list. If it cannot be read the route answers unavailable, so the page shows the prices-unavailable line
  // rather than an empty success. A price is returned only inside the freshness window.
  let priceIndex: Awaited<ReturnType<typeof readPriceIndex>>;
  try {
    priceIndex = await readPriceIndex();
  } catch (e) {
    console.error('[my-collection] price list read failed:', (e as Error).message);
    return NextResponse.json({ error: 'unavailable' }, { status: 503 });
  }
  const summaries = await getPriceSummaries(null, ids);
  const sets = ids.map((set) => {
    const f = facts.get(set);
    const s = summaries.get(set);
    const fresh = s && s.best_price_inr != null && isPriceFresh(s.best_scraped_at) ? s : null;
    // Sold out in India: the shared list has Indian listings for the set, every one out of stock, and each read is fresh. No extra read.
    const listings = priceIndex.bySet.get(set) ?? [];
    const soldOut = !fresh && listings.length > 0 && listings.every((r) => r.in_stock === false && isPriceFresh(r.scraped_at));
    return {
      set_number: set,
      best_price_inr: fresh ? Number(fresh.best_price_inr) : null,
      best_store_ids: fresh ? fresh.best_store_ids ?? null : null,
      sold_out_in_india: soldOut,
      // The set's own MRP, only when it is verified (an unverified figure is an estimate, never shown as an MRP).
      mrp_inr: f && f.mrp_verified === true ? f.lego_mrp_inr ?? null : null,
      us_price_usd: f?.us_price_usd ?? null,
      // The stored rupee figure is an estimate worked out from the US price: used only for rows that are not verified.
      stored_estimate_inr: f && f.mrp_verified === false ? f.lego_mrp_inr : null,
      list_price_inr: f?.lego_mrp_inr ?? null,
      retired: f ? f.retired : null,
      year: f?.year ?? null,
    };
  });

  // Store names come from the store registry. A failed read gives none, and the ids are shown as they are.
  let storeNames: Record<string, string> = {};
  try { storeNames = storeLabels(await getStores()); } catch (e) { console.error('[my-collection] store names unavailable:', (e as Error).message); }

  // The stored USD to INR rate, for estimates only. A failed or unset read is null: the page then shows no estimate.
  let usdInr: Awaited<ReturnType<typeof loadStoredRate>> = null;
  if (ids.length) {
    try { usdInr = await loadStoredRate(); } catch (e) { console.error('[my-collection] rate read unavailable:', (e as Error).message); }
  }
  return NextResponse.json({ sets, store_names: storeNames, usd_inr: usdInr }, { headers: { 'Cache-Control': 'private, max-age=300', Vary: 'Sec-Fetch-Site, Referer' } });
}
