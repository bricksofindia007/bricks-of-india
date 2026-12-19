import { describe, it, expect } from 'vitest';
// @ts-ignore -- plain .mjs module
import { cycleStart, cycleEnd, estimateCycleUsage, level, CALLS_PER_REQUEST, EGRESS_BYTES_PER_CALL, STORAGE_GB_PER_DAY } from '../scripts/lib/capacity-estimate.mjs';

const d = (s: string) => new Date(s);

describe('billing cycle', () => {
  it('anchors on the 11th', () => {
    expect(cycleStart(d('2026-09-26T12:00:00Z')).toISOString()).toBe('2026-09-11T00:00:00.000Z');
    expect(cycleStart(d('2026-10-05T12:00:00Z')).toISOString()).toBe('2026-09-11T00:00:00.000Z');
    expect(cycleStart(d('2026-01-03T00:00:00Z')).toISOString()).toBe('2025-12-11T00:00:00.000Z');
    expect(cycleEnd(d('2026-09-11T00:00:00Z')).toISOString()).toBe('2026-10-11T00:00:00.000Z');
  });
});

describe('estimateCycleUsage', () => {
  const now = d('2026-09-21T00:00:00Z'); // 10 days into the cycle
  it('needs two snapshots', () => {
    expect(estimateCycleUsage([{ taken_at: '2026-09-20T00:00:00Z', api_calls: 5 }], now).ok).toBe(false);
  });
  it('full coverage: sums growth and converts to bytes', () => {
    const calls = 1_000_000 * CALLS_PER_REQUEST;
    const e: any = estimateCycleUsage([
      { taken_at: '2026-09-11T00:00:00Z', api_calls: 0 },
      { taken_at: '2026-09-21T00:00:00Z', api_calls: calls },
    ], now);
    expect(e.ok).toBe(true);
    expect(e.extrapolated).toBe(false);
    expect(e.requests).toBe(1_000_000);
    // 2.25e6 API calls x per-call size, plus storage for 10 elapsed days.
    const callsGB = (calls * EGRESS_BYTES_PER_CALL) / 1e9;
    expect(e.egressGB).toBeCloseTo(callsGB + STORAGE_GB_PER_DAY * 10, 6);
    // Projection: calls scale to the 30-day cycle; storage is a flat daily rate over the whole cycle.
    expect(e.projectedEgressGB).toBeCloseTo(callsGB * 3 + STORAGE_GB_PER_DAY * 30, 6);
  });
  it('counter reset counts the new value from zero', () => {
    const e: any = estimateCycleUsage([
      { taken_at: '2026-09-11T00:00:00Z', api_calls: 900 },
      { taken_at: '2026-09-16T00:00:00Z', api_calls: 1_000 },
      { taken_at: '2026-09-21T00:00:00Z', api_calls: 50 }, // reset in between
    ], now);
    expect(e.requests).toBe(Math.round(150 / CALLS_PER_REQUEST));
  });
  it('partial coverage extrapolates the observed rate', () => {
    const e: any = estimateCycleUsage([
      { taken_at: '2026-09-20T00:00:00Z', api_calls: 0 },
      { taken_at: '2026-09-21T00:00:00Z', api_calls: 22_500 },
    ], now);
    expect(e.extrapolated).toBe(true);
    expect(e.requests).toBe(100_000); // 10k/day observed x 10 elapsed days
  });
});

describe('level', () => {
  it('70/85 thresholds', () => {
    expect(level(69.9)).toBeNull();
    expect(level(70)).toBe('warning');
    expect(level(85)).toBe('critical');
  });
});
