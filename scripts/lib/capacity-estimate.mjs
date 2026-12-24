// Capacity guard (2026-09-26): month-to-date Supabase egress and log-ingest
// estimates from daily snapshots of the API-role call counter (see migration
// 20260926050000_capacity_usage_snapshots.sql for the why and calibration).

// Calibration (2026-09-26, cycle 09-11..09-26): ~740k API-gateway requests
// against the dashboard's 2.05 GB egress and 1.73 GB log ingest; 2.25
// pg_stat_statements API-role calls per gateway request (edge-log windows).
export const CALLS_PER_REQUEST = 2.25;
export const LOG_BYTES_PER_REQUEST = 2340;

// Egress (2026-12-19, row CF-28, decision D-2026-12-19-03): API calls x a per-call
// size, plus storage downloads at a flat daily rate. The per-call size is the
// usage page reading for the cycle to 19 Dec (3.099 GB) minus the storage term,
// divided by the 561,042 in-cycle API calls (snapshots 11 Dec 00:31 to 19 Dec 09:30
// UTC). The storage rate is the four measured days (94.6, 64.4, 31.5, 63.7 MB).
// This fit uses the same total it is checked against, so it proves nothing by
// itself; the proof is the 3-day match with the usage page.
export const EGRESS_BYTES_PER_CALL = 4566;
export const STORAGE_GB_PER_DAY = 0.064;

// Free-plan quotas as shown on this project's usage dashboard.
export const EGRESS_QUOTA_GB = 5;
export const LOG_INGEST_QUOTA_GB = 1;
export const WARN_PCT = 70;
export const CRIT_PCT = 85;

// The billing cycle resets on the 11th (operator, 2026-09-26).
export const CYCLE_ANCHOR_DAY = 11;

/** Start of the billing cycle containing `now` (UTC midnight on the anchor day). */
export function cycleStart(now = new Date(), anchorDay = CYCLE_ANCHOR_DAY) {
  const y = now.getUTCFullYear(), m = now.getUTCMonth();
  const thisMonth = new Date(Date.UTC(y, m, anchorDay));
  return now >= thisMonth ? thisMonth : new Date(Date.UTC(y, m - 1, anchorDay));
}

/** Start of the next cycle after `start`. */
export function cycleEnd(start) {
  return new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, start.getUTCDate()));
}

/**
 * snapshots: [{ taken_at, api_calls }] oldest first (any span). Sums the
 * positive counter growth inside the current cycle; a counter that went DOWN
 * means pg_stat_statements was reset (e.g. a restart), so that interval counts
 * the new value from zero. When the snapshots cover only part of the elapsed
 * cycle, the observed rate is extrapolated to the whole elapsed period and the
 * result is flagged `extrapolated`.
 */
export function estimateCycleUsage(snapshots, now = new Date()) {
  const start = cycleStart(now);
  const end = cycleEnd(start);
  const rows = snapshots
    .map((s) => ({ t: new Date(s.taken_at), calls: Number(s.api_calls) }))
    .filter((s) => Number.isFinite(s.calls))
    .sort((a, b) => a.t - b.t);

  // Keep the last snapshot before the cycle start as the baseline, if any.
  const before = rows.filter((s) => s.t < start);
  const inside = rows.filter((s) => s.t >= start && s.t <= now);
  const series = before.length ? [before[before.length - 1], ...inside] : inside;
  if (series.length < 2) return { ok: false, reason: 'need at least two snapshots in this cycle', start, end };

  let calls = 0;
  for (let i = 1; i < series.length; i++) {
    const d = series[i].calls - series[i - 1].calls;
    calls += d >= 0 ? d : series[i].calls;
  }
  const from = series[0].t < start ? start : series[0].t;
  const observedMs = series[series.length - 1].t - from;
  const elapsedMs = now - start;
  const cycleMs = end - start;
  const extrapolated = from > start || observedMs < elapsedMs * 0.98;
  // If the baseline predates the cycle, scale its interval's calls to the
  // part inside the cycle; covered by the observed/elapsed ratio below.
  const spanMs = series[series.length - 1].t - series[0].t;
  const ratePerMs = spanMs > 0 ? calls / spanMs : 0;
  const mtdCalls = ratePerMs * elapsedMs;
  const requests = mtdCalls / CALLS_PER_REQUEST;
  const logGB = (requests * LOG_BYTES_PER_REQUEST) / 1e9;
  // Egress: calls x per-call size, plus storage downloads at the flat daily rate.
  // The storage term is not scaled by coverage; it is a per-day floor (errs high).
  const elapsedDays = elapsedMs / 86_400_000;
  const cycleDays = cycleMs / 86_400_000;
  const callsEgressGB = (mtdCalls * EGRESS_BYTES_PER_CALL) / 1e9;
  const egressGB = callsEgressGB + STORAGE_GB_PER_DAY * elapsedDays;
  const scale = cycleMs / elapsedMs;
  return {
    ok: true,
    start, end, extrapolated,
    observedDays: observedMs / 86_400_000,
    elapsedDays,
    requests: Math.round(requests),
    egressGB, logGB,
    egressPct: (egressGB / EGRESS_QUOTA_GB) * 100,
    logPct: (logGB / LOG_INGEST_QUOTA_GB) * 100,
    projectedEgressGB: callsEgressGB * scale + STORAGE_GB_PER_DAY * cycleDays,
    projectedLogGB: logGB * scale,
  };
}

/** 'critical' | 'warning' | null for a percentage of quota. */
export function level(pct) {
  if (pct >= CRIT_PCT) return 'critical';
  if (pct >= WARN_PCT) return 'warning';
  return null;
}

// Draft (A-8, 23 Dec 2026, not wired into the guard): the cycle's egress projected from the usage so far plus the
// last two days' rate, to the cycle end. The guard above projects from the average since the cycle start, which stays
// closed for weeks after a quiet spell; this one follows the recent rate. The per-call size and the storage term are the
// same as above. The stop line is unchanged (quota-guard.mjs LIMITS).
export const RECENT_WINDOW_DAYS = 2;

/**
 * snapshots: [{ taken_at, api_calls }] oldest first. Returns { ok, egressSoFarGB, recentGBPerDay, projectedEgressGB, ... }.
 * egressSoFarGB: the cycle so far (the same figure as egressGB above). recentGBPerDay: the last RECENT_WINDOW_DAYS days.
 * A counter that went DOWN counts its new value from zero, as above.
 */
export function projectRecentEgressGB(snapshots, now = new Date()) {
  const base = estimateCycleUsage(snapshots, now);
  if (!base.ok) return { ok: false, reason: base.reason };
  const rows = snapshots
    .map((s) => ({ t: new Date(s.taken_at), calls: Number(s.api_calls) }))
    .filter((s) => Number.isFinite(s.calls) && s.t <= now)
    .sort((a, b) => a.t - b.t);
  const since = new Date(now.getTime() - RECENT_WINDOW_DAYS * 86_400_000);
  const last = rows[rows.length - 1];
  // The last snapshot at or before the window start; if none, the earliest one in the window.
  const earlier = rows.filter((s) => s.t <= since);
  const startRow = earlier.length ? earlier[earlier.length - 1] : rows.find((s) => s.t >= since);
  if (!last || !startRow || startRow === last) return { ok: false, reason: 'need snapshots across the recent window' };
  let calls = 0;
  const inWindow = rows.filter((s) => s.t >= startRow.t);
  for (let i = 1; i < inWindow.length; i++) {
    const d = inWindow[i].calls - inWindow[i - 1].calls;
    calls += d >= 0 ? d : inWindow[i].calls;
  }
  const days = (last.t - startRow.t) / 86_400_000;
  const recentGBPerDay = (calls * EGRESS_BYTES_PER_CALL) / 1e9 / days + STORAGE_GB_PER_DAY;
  const remainingDays = (base.end - now) / 86_400_000;
  return {
    ok: true,
    start: base.start, end: base.end,
    egressSoFarGB: base.egressGB,
    recentGBPerDay,
    remainingDays,
    projectedEgressGB: base.egressGB + recentGBPerDay * remainingDays,
    averageProjectedEgressGB: base.projectedEgressGB,
  };
}
