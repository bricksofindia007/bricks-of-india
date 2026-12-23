// Draft projection (A-8, 23 Dec 2026): usage so far plus the last two days' rate. The stop line is not in this file.
import { describe, it, expect } from 'vitest';
// @ts-expect-error plain .mjs module
import { projectRecentEgressGB, EGRESS_BYTES_PER_CALL, STORAGE_GB_PER_DAY, cycleStart } from '../scripts/lib/capacity-estimate.mjs';

const DAY = 86_400_000;

describe('projectRecentEgressGB', () => {
  it('a quiet spell: the recent rate, not the average since the cycle start, drives the projection', () => {
    // Cycle starts 11 Dec 00:00 UTC. Ten days of heavy calls, then two quiet days.
    const start = cycleStart(new Date(Date.UTC(2026, 11, 23)));
    const snaps: { taken_at: string; api_calls: number }[] = [];
    let calls = 0;
    for (let d = 0; d <= 12; d++) {
      const t = new Date(start.getTime() + d * DAY);
      snaps.push({ taken_at: t.toISOString(), api_calls: calls });
      calls += d < 10 ? 100_000 : 1_000;  // ten heavy days, then two quiet days
    }
    const now = new Date(start.getTime() + 12 * DAY);
    const r = projectRecentEgressGB(snaps, now);
    expect(r.ok).toBe(true);
    // Quiet rate: 1,000 calls a day for two days (+ storage) is far below the heavy average.
    expect(r.recentGBPerDay).toBeLessThan(r.averageProjectedEgressGB / 10);
    expect(r.projectedEgressGB).toBeLessThan(r.averageProjectedEgressGB);
  });

  it('with steady use the two methods agree', () => {
    const start = cycleStart(new Date(Date.UTC(2026, 11, 23)));
    const snaps = [];
    for (let d = 0; d <= 12; d++) snaps.push({ taken_at: new Date(start.getTime() + d * DAY).toISOString(), api_calls: d * 50_000 });
    const now = new Date(start.getTime() + 12 * DAY);
    const r = projectRecentEgressGB(snaps, now);
    expect(Math.abs(r.projectedEgressGB - r.averageProjectedEgressGB)).toBeLessThan(0.2);
  });

  it('the storage term is a flat daily rate on top', () => {
    const start = cycleStart(new Date(Date.UTC(2026, 11, 23)));
    const snaps = [];
    for (let d = 0; d <= 12; d++) snaps.push({ taken_at: new Date(start.getTime() + d * DAY).toISOString(), api_calls: 0 });
    const r = projectRecentEgressGB(snaps, new Date(start.getTime() + 12 * DAY));
    expect(r.recentGBPerDay).toBeCloseTo(STORAGE_GB_PER_DAY, 6);
    expect(EGRESS_BYTES_PER_CALL).toBeGreaterThan(0);
  });

  it('too few snapshots: not ok, never a guess', () => {
    const start = cycleStart(new Date(Date.UTC(2026, 11, 23)));
    const r = projectRecentEgressGB([{ taken_at: start.toISOString(), api_calls: 1 }], new Date(start.getTime() + DAY));
    expect(r.ok).toBe(false);
  });
});
