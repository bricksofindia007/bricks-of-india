// Weekly check of saved list prices against the main store's full price in our own price table.
// Reads only our tables (no request to any shop). A difference of up to 15 percent is corrected; a larger one is
// listed for Chat and not written. Unverified sets and sets with no current full price are skipped.
export const MAX_CORRECTION = 0.15;

/**
 * sets: [{ id, set_number, lego_mrp_inr, mrp_verified }]
 * fullPrices: Map from set id to the current main-store full price (number), from store_prices.compare_at_price_inr.
 * Returns { updates, listed, unchanged, skipped } where updates = [{ id, set_number, old, next, pct }].
 */
export function planListPriceChanges(sets, fullPrices, { maxCorrection = MAX_CORRECTION } = {}) {
  const updates = [];
  const listed = [];
  let unchanged = 0;
  let skipped = 0;
  for (const s of sets) {
    const old = s.lego_mrp_inr;
    const next = fullPrices.get(s.id);
    if (!s.mrp_verified || !Number.isInteger(old) || old <= 0 || !Number.isInteger(next) || next <= 0) {
      skipped += 1;
      continue;
    }
    if (next === old) { unchanged += 1; continue; }
    const pct = Math.abs(next - old) / old;
    const row = { id: s.id, set_number: s.set_number, old, next, pct: Math.round(pct * 10000) / 100 };
    if (pct <= maxCorrection + 1e-12) updates.push(row);
    else listed.push(row);
  }
  return { updates, listed, unchanged, skipped };
}

/** Keeps the newest in-stock the main store row per set: rows are { set_id, compare_at_price_inr, scraped_at }. */
export function latestFullPrices(rows, nowMs, maxAgeMs) {
  const best = new Map();
  for (const r of rows) {
    if (!r || !Number.isInteger(r.compare_at_price_inr)) continue;
    const t = Date.parse(r.scraped_at);
    if (!Number.isFinite(t) || nowMs - t > maxAgeMs) continue;
    const cur = best.get(r.set_id);
    if (!cur || t > cur.t) best.set(r.set_id, { t, price: r.compare_at_price_inr });
  }
  return new Map([...best].map(([id, v]) => [id, v.price]));
}
