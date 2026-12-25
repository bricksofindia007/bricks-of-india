// News restart gate: radar and generate-drafts open below the news stop line and close at it.
// All values here are synthetic test inputs.
import { describe, it, expect } from 'vitest';
import { newsTrafficDecision, newsJobDecisions, usesNewsTraffic, cycleKeyFor } from '../scripts/lib/news-traffic.mjs';
import { latestCalls } from '../scripts/lib/quota-guard.mjs';

const NOW = new Date('2026-12-25T18:00:00Z');
const CALLS0 = 1000000;
const reading = (over: Record<string, unknown> = {}) => ({
  read_at: '2026-12-25T15:15:00Z',
  cycle_start: '2026-12-11',
  egress_used_gb: 10,
  api_calls_at_reading: CALLS0,
  bytes_per_call_upper: 1000000,
  news_stop_gb: 20,
  ...over,
});

describe('news traffic decision', () => {
  it('is open below the stop line', () => {
    const d = newsTrafficDecision({ reading: reading(), apiCallsNow: CALLS0 + 5000, now: NOW });
    expect(d.open).toBe(true);
    expect(d.reason).toBe('under-stop');
    expect(d.usedGb).toBeCloseTo(15, 6);
  });

  it('is closed at the stop line, with the reason and the figure', () => {
    const d = newsTrafficDecision({ reading: reading(), apiCallsNow: CALLS0 + 12000, now: NOW });
    expect(d.open).toBe(false);
    expect(d.reason).toBe('stop');
    expect(d.detail).toMatch(/stop at 20 GB/);
  });

  it('is closed exactly at the stop line', () => {
    const d = newsTrafficDecision({ reading: reading({ egress_used_gb: 20 }), apiCallsNow: CALLS0, now: NOW });
    expect(d.open).toBe(false);
    expect(d.reason).toBe('stop');
  });

  it('is closed when the counter went down (counter reset)', () => {
    const d = newsTrafficDecision({ reading: reading(), apiCallsNow: CALLS0 - 1, now: NOW });
    expect(d.open).toBe(false);
    expect(d.reason).toBe('counter-reset');
  });

  it('is closed when the reading file is missing', () => {
    const d = newsTrafficDecision({ reading: null, apiCallsNow: CALLS0, now: NOW });
    expect(d.open).toBe(false);
    expect(d.reason).toBe('reading-missing');
  });

  it('is closed when a number in the reading is missing', () => {
    const r = reading();
    delete (r as Record<string, unknown>).news_stop_gb;
    const d = newsTrafficDecision({ reading: r, apiCallsNow: CALLS0, now: NOW });
    expect(d.open).toBe(false);
    expect(d.reason).toBe('reading-incomplete');
  });

  it('is closed for a reading of an old cycle', () => {
    const d = newsTrafficDecision({ reading: reading({ cycle_start: '2026-11-11' }), apiCallsNow: CALLS0, now: NOW });
    expect(d.open).toBe(false);
    expect(d.reason).toBe('old-cycle');
  });

  it('is closed for a reading older than 4 days', () => {
    const d = newsTrafficDecision({ reading: reading({ read_at: '2026-12-19T00:00:00Z' }), apiCallsNow: CALLS0, now: NOW });
    expect(d.open).toBe(false);
    expect(d.reason).toBe('reading-old');
  });

  it('is open for a reading exactly 4 days old', () => {
    const d = newsTrafficDecision({ reading: reading({ read_at: '2026-12-21T18:00:00Z' }), apiCallsNow: CALLS0, now: NOW });
    expect(d.open).toBe(true);
  });

  it('is closed when the call count cannot be read', () => {
    const d = newsTrafficDecision({ reading: reading(), apiCallsNow: null, now: NOW });
    expect(d.open).toBe(false);
    expect(d.reason).toBe('calls-unreadable');
  });

  it('is closed for a reading dated in the future', () => {
    const d = newsTrafficDecision({ reading: reading({ read_at: '2026-12-26T00:00:00Z' }), apiCallsNow: CALLS0, now: NOW });
    expect(d.open).toBe(false);
    expect(d.reason).toBe('reading-incomplete');
  });
});

describe('news jobs only', () => {
  it('applies to radar and generate-drafts and to no other job', () => {
    expect(usesNewsTraffic('radar')).toBe(true);
    expect(usesNewsTraffic('generate-drafts')).toBe(true);
    expect(usesNewsTraffic('daily-close')).toBe(false);
    expect(usesNewsTraffic('cost-guard')).toBe(false);
  });

  it('closes both news jobs when storage is at its line, even though upload was not asked for', () => {
    const open = newsTrafficDecision({ reading: reading(), apiCallsNow: CALLS0, now: NOW });
    const d = newsJobDecisions({ needs: ['read', 'write'], usage: { storageMb: 800, dbMb: 100, egressProjectedGb: 1 }, news: open });
    const upload = d.find(([n]) => n === 'upload') as [string, { allowed: boolean }];
    expect(upload[1].allowed).toBe(false);
  });

  it('keeps the database-size question and the traffic question as they are below the lines', () => {
    const open = newsTrafficDecision({ reading: reading(), apiCallsNow: CALLS0, now: NOW });
    const d = newsJobDecisions({ needs: ['read', 'write'], usage: { storageMb: 100, dbMb: 100, egressProjectedGb: 1 }, news: open });
    expect(d.every(([, x]) => (x as { allowed: boolean }).allowed)).toBe(true);
  });
});

describe('call count and cycle key', () => {
  it('takes the newest call count from the snapshots', () => {
    expect(latestCalls([
      { taken_at: '2026-12-24T00:00:00Z', api_calls: 2000 },
      { taken_at: '2026-12-25T09:00:00Z', api_calls: 3000 },
      { taken_at: '2026-12-23T00:00:00Z', api_calls: 1000 },
    ])).toBe(3000);
    expect(latestCalls([])).toBeNull();
  });

  it('keys one mail per cycle by the cycle start', () => {
    expect(cycleKeyFor(NOW)).toBe('2026-12-11');
  });
});
