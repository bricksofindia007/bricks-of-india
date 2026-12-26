// Freshness alarms for reviews and store prices (F-N35). Pure: the caller supplies the read.
// Verdicts: 'fresh' (newest value within the limit), 'stale' (older than the limit), 'empty' (no rows at all),
// 'unknown' (the read failed or the value is not a date). 'unknown' is never reported as fine (G14).

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The targets are in config/freshness-targets.json (owner, 25 Dec 2026). Read once.
export const TARGETS = JSON.parse(readFileSync(fileURLToPath(new URL('../../config/freshness-targets.json', import.meta.url)), 'utf8'));
export const REVIEW_MAX_DAYS = TARGETS.reviews.maxDays;
export const PRICE_MAX_HOURS = TARGETS.prices.maxHours;
export const NEWS_MAX_DAYS = TARGETS.news.maxDays;
export const GUIDE_MAX_DAYS = TARGETS.guides.maxDays;
export const NEW_SETS_MAX_DAYS = TARGETS.newSets.maxDays;
export const PRICED_SHARE_MAX = TARGETS.pricedShare.maxShare;

/**
 * Pure. The price-row alarm: the share of priced rows older than the price limit, over all priced rows.
 * Over the line (strictly above the share) is 'over'; at or under is 'fine'; no rows or a bad count is 'unknown'.
 */
export function priceShareVerdict({ stale, total, maxShare = PRICED_SHARE_MAX }) {
  if (!Number.isFinite(stale) || !Number.isFinite(total) || total <= 0) return { state: 'unknown', share: null };
  const share = stale / total;
  return { state: share > maxShare ? 'over' : 'fine', share };
}

/**
 * Pure. What to send for one cause. 'paused': the cost guard has paused the job, so its own mail says so and no cause mail goes.
 * 'cause': the normal cause mail (one per cause, through the state rule). 'none': nothing to send.
 */
export function alarmPlan({ firing, paused }) {
  if (!firing) return 'none';
  return paused === true ? 'paused' : 'cause';
}

/** Pure. newestIso: the newest timestamp (ISO string) or null when there are no rows. */
export function freshnessVerdict({ newestIso, maxAge, unitMs, now }) {
  if (newestIso == null) return { state: 'empty', age: null };
  const age = (now - new Date(newestIso).getTime()) / unitMs;
  if (!Number.isFinite(age)) return { state: 'unknown', age: null };
  return { state: age > maxAge ? 'stale' : 'fresh', age };
}

/** Runs the read once. A thrown read error returns 'unknown' with its message; it never returns 'fresh'. */
export async function freshnessCheck({ read, maxAge, unitMs, now = Date.now() }) {
  let newestIso;
  try {
    newestIso = await read();
  } catch (e) {
    return { state: 'unknown', age: null, error: e.message };
  }
  return { ...freshnessVerdict({ newestIso, maxAge, unitMs, now }), error: null };
}
