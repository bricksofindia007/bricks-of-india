// Freshness alarms for reviews and store prices (F-N35). Pure: the caller supplies the read.
// Verdicts: 'fresh' (newest value within the limit), 'stale' (older than the limit), 'empty' (no rows at all),
// 'unknown' (the read failed or the value is not a date). 'unknown' is never reported as fine (G14).

export const REVIEW_MAX_DAYS = 10;
export const PRICE_MAX_HOURS = 30;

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
