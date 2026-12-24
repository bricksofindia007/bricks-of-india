// Weekly check of saved list prices against the current full price in our own price table.
// Reads only our tables (no request to any shop). A difference of up to 15 percent is corrected; a larger one is
// listed for Chat and not written. Unverified sets and sets with no current full price are skipped.
// store_prices.set_id holds the SET NUMBER (text), not the internal sets.id, so prices are matched by set_number.
export const MAX_CORRECTION = 0.15;
export const MIN_MATCH_SHARE = 0.5;

/** Full price for a store row: compare_at_price_inr, or price_inr when compare_at is empty. */
export function fullPriceOf(row) {
  const c = row?.compare_at_price_inr;
  if (Number.isInteger(c) && c > 0) return c;
  const p = row?.price_inr;
  return Number.isInteger(p) && p > 0 ? p : null;
}

/** Keeps the newest in-stock row per set number: rows are { set_id, compare_at_price_inr, price_inr, scraped_at, in_stock }. */
export function latestFullPrices(rows, nowMs, maxAgeMs) {
  const best = new Map();
  for (const r of rows) {
    if (!r || r.in_stock === false) continue;
    const price = fullPriceOf(r);
    if (price === null) continue;
    const t = Date.parse(r.scraped_at);
    if (!Number.isFinite(t) || nowMs - t > maxAgeMs) continue;
    const key = String(r.set_id);
    const cur = best.get(key);
    if (!cur || t > cur.t) best.set(key, { t, price });
  }
  return new Map([...best].map(([k, v]) => [k, v.price]));
}

/**
 * sets: [{ id, set_number, lego_mrp_inr, mrp_verified }]
 * fullPrices: Map from set number to the current full price.
 * Returns { updates, listed, unchanged, skipped, verifiedWithRow, matched } where
 * updates = [{ id, set_number, old, next, pct }].
 * Throws when fewer than MIN_MATCH_SHARE of the verified sets that have a store row are matched, so an empty match never looks like success.
 */
/**
 * @param {Array<{id: string, set_number: string, lego_mrp_inr: number|null, mrp_verified: boolean}>} sets
 * @param {Map<string, number>} fullPrices
 * @param {{maxCorrection?: number, minShare?: number, storeSetNumbers?: Set<string>|null}} [opts]
 */
export function planListPriceChanges(sets, fullPrices, { maxCorrection = MAX_CORRECTION, minShare = MIN_MATCH_SHARE, storeSetNumbers = null } = {}) {
  const updates = [];
  const listed = [];
  let unchanged = 0;
  let skipped = 0;
  let matched = 0;
  let verifiedWithRow = 0;
  for (const s of sets) {
    const key = String(s.set_number);
    const hasRow = storeSetNumbers ? storeSetNumbers.has(key) : fullPrices.has(key);
    if (s.mrp_verified && hasRow) verifiedWithRow += 1;
    const old = s.lego_mrp_inr;
    const next = fullPrices.get(key);
    if (!s.mrp_verified || !Number.isInteger(old) || old <= 0 || !Number.isInteger(next) || next <= 0) {
      skipped += 1;
      continue;
    }
    matched += 1;
    if (next === old) { unchanged += 1; continue; }
    const pct = Math.abs(next - old) / old;
    const row = { id: s.id, set_number: s.set_number, old, next, pct: Math.round(pct * 10000) / 100 };
    if (pct <= maxCorrection + 1e-12) updates.push(row);
    else listed.push(row);
  }
  if (verifiedWithRow > 0 && matched < minShare * verifiedWithRow) {
    throw new Error(`only ${matched} of ${verifiedWithRow} verified sets with a store row were matched; stopped`);
  }
  return { updates, listed, unchanged, skipped, verifiedWithRow, matched };
}
