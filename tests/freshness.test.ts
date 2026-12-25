import { describe, it, expect } from 'vitest';
import { freshnessVerdict, freshnessCheck, REVIEW_MAX_DAYS, PRICE_MAX_HOURS, NEWS_MAX_DAYS, GUIDE_MAX_DAYS, NEW_SETS_MAX_DAYS, PRICED_SHARE_MAX, priceShareVerdict, alarmPlan, TARGETS } from '../scripts/lib/freshness.mjs';

const NOW = Date.parse('2026-12-19T12:00:00Z');
const DAY = 86_400_000;
const HOUR = 3_600_000;
const ago = (ms: number) => new Date(NOW - ms).toISOString();

describe('F-N35 reviews freshness (newest published review, limit 9 days)', () => {
  it('limit is 9 days (one review a week)', () => {
    expect(REVIEW_MAX_DAYS).toBe(9);
  });
  it('planted stale value (11 days old) raises the alarm', () => {
    const v = freshnessVerdict({ newestIso: ago(9.5 * DAY), maxAge: REVIEW_MAX_DAYS, unitMs: DAY, now: NOW });
    expect(v.state).toBe('stale');
  });
  it('fresh value (2 days old) does not raise the alarm', () => {
    const v = freshnessVerdict({ newestIso: ago(2 * DAY), maxAge: REVIEW_MAX_DAYS, unitMs: DAY, now: NOW });
    expect(v.state).toBe('fresh');
  });
  it('no published review at all is reported as empty, which the health check treats as an alarm', () => {
    expect(freshnessVerdict({ newestIso: null, maxAge: REVIEW_MAX_DAYS, unitMs: DAY, now: NOW }).state).toBe('empty');
  });
});

describe('F-N35 store prices freshness (newest scrape, limit 30 hours)', () => {
  it('limit is 30 hours', () => {
    expect(PRICE_MAX_HOURS).toBe(30);
  });
  it('planted stale value (31 hours old) raises the alarm', () => {
    expect(freshnessVerdict({ newestIso: ago(31 * HOUR), maxAge: PRICE_MAX_HOURS, unitMs: HOUR, now: NOW }).state).toBe('stale');
  });
  it('fresh value (29 hours old) does not raise the alarm', () => {
    expect(freshnessVerdict({ newestIso: ago(29 * HOUR), maxAge: PRICE_MAX_HOURS, unitMs: HOUR, now: NOW }).state).toBe('fresh');
  });
  it('a value that is not a date is unknown, never fresh', () => {
    expect(freshnessVerdict({ newestIso: 'not a date', maxAge: PRICE_MAX_HOURS, unitMs: HOUR, now: NOW }).state).toBe('unknown');
  });
});

describe('F-N35 a failed read is unknown, never fine (G14)', () => {
  it('a thrown read error returns unknown with the message, not fresh', async () => {
    const r = await freshnessCheck({
      read: async () => { throw new Error('connection refused'); },
      maxAge: PRICE_MAX_HOURS, unitMs: HOUR, now: NOW,
    });
    expect(r.state).toBe('unknown');
    expect(r.error).toBe('connection refused');
  });
  it('a read that succeeds with a fresh value is fresh with no error', async () => {
    const r = await freshnessCheck({ read: async () => ago(HOUR), maxAge: PRICE_MAX_HOURS, unitMs: HOUR, now: NOW });
    expect(r.state).toBe('fresh');
    expect(r.error).toBeNull();
  });
  it('a read that succeeds with a stale value is stale, not unknown', async () => {
    const r = await freshnessCheck({ read: async () => ago(40 * HOUR), maxAge: PRICE_MAX_HOURS, unitMs: HOUR, now: NOW });
    expect(r.state).toBe('stale');
  });
});

describe('freshness targets (owner, 25 Dec 2026)', () => {
  it('the limits match the config file', () => {
    expect(TARGETS.news.maxDays).toBe(3);
    expect(NEWS_MAX_DAYS).toBe(3);
    expect(GUIDE_MAX_DAYS).toBe(9);
    expect(NEW_SETS_MAX_DAYS).toBe(9);
    expect(PRICE_MAX_HOURS).toBe(30);
    expect(PRICED_SHARE_MAX).toBe(0.1);
  });

  it('news: 3 days is fresh, just over 3 days is stale', () => {
    expect(freshnessVerdict({ newestIso: ago(2.9 * DAY), maxAge: NEWS_MAX_DAYS, unitMs: DAY, now: NOW }).state).toBe('fresh');
    expect(freshnessVerdict({ newestIso: ago(3.1 * DAY), maxAge: NEWS_MAX_DAYS, unitMs: DAY, now: NOW }).state).toBe('stale');
  });

  it('guides: 9 days is fresh, just over 9 days is stale', () => {
    expect(freshnessVerdict({ newestIso: ago(8.9 * DAY), maxAge: GUIDE_MAX_DAYS, unitMs: DAY, now: NOW }).state).toBe('fresh');
    expect(freshnessVerdict({ newestIso: ago(9.1 * DAY), maxAge: GUIDE_MAX_DAYS, unitMs: DAY, now: NOW }).state).toBe('stale');
  });

  it('new sets and list prices: 9 days is fresh, just over 9 days is stale', () => {
    expect(freshnessVerdict({ newestIso: ago(8.9 * DAY), maxAge: NEW_SETS_MAX_DAYS, unitMs: DAY, now: NOW }).state).toBe('fresh');
    expect(freshnessVerdict({ newestIso: ago(9.1 * DAY), maxAge: NEW_SETS_MAX_DAYS, unitMs: DAY, now: NOW }).state).toBe('stale');
  });

  it('prices: 29 hours is fresh, 31 hours is stale', () => {
    expect(freshnessVerdict({ newestIso: ago(29 * HOUR), maxAge: PRICE_MAX_HOURS, unitMs: HOUR, now: NOW }).state).toBe('fresh');
    expect(freshnessVerdict({ newestIso: ago(31 * HOUR), maxAge: PRICE_MAX_HOURS, unitMs: HOUR, now: NOW }).state).toBe('stale');
  });

  it('no rows at all is empty, never fresh', () => {
    expect(freshnessVerdict({ newestIso: null, maxAge: NEWS_MAX_DAYS, unitMs: DAY, now: NOW }).state).toBe('empty');
  });
});

describe('priced rows older than the limit, as a share', () => {
  it('exactly 10 percent is fine; 10.1 percent is over', () => {
    expect(priceShareVerdict({ stale: 100, total: 1000 }).state).toBe('fine');
    expect(priceShareVerdict({ stale: 101, total: 1000 }).state).toBe('over');
  });
  it('no priced rows, or a count that is not a number, is unknown (never fine)', () => {
    expect(priceShareVerdict({ stale: 0, total: 0 }).state).toBe('unknown');
    expect(priceShareVerdict({ stale: NaN, total: 10 }).state).toBe('unknown');
  });
});

describe('one mail per cause; none while the cost guard has paused the job', () => {
  it('firing and not paused: the cause mail', () => {
    expect(alarmPlan({ firing: true, paused: false })).toBe('cause');
  });
  it('firing and paused: the paused mail (it says so), not the cause mail', () => {
    expect(alarmPlan({ firing: true, paused: true })).toBe('paused');
  });
  it('firing and the pause state unknown: the cause mail (the mail says the reason is unknown)', () => {
    expect(alarmPlan({ firing: true, paused: null })).toBe('cause');
  });
  it('not firing: nothing', () => {
    expect(alarmPlan({ firing: false, paused: true })).toBe('none');
  });
});
