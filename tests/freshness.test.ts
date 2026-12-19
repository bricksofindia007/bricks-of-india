import { describe, it, expect } from 'vitest';
import { freshnessVerdict, freshnessCheck, REVIEW_MAX_DAYS, PRICE_MAX_HOURS } from '../scripts/lib/freshness.mjs';

const NOW = Date.parse('2026-12-19T12:00:00Z');
const DAY = 86_400_000;
const HOUR = 3_600_000;
const ago = (ms: number) => new Date(NOW - ms).toISOString();

describe('F-N35 reviews freshness (newest published review, limit 10 days)', () => {
  it('limit is 10 days', () => {
    expect(REVIEW_MAX_DAYS).toBe(10);
  });
  it('planted stale value (11 days old) raises the alarm', () => {
    const v = freshnessVerdict({ newestIso: ago(11 * DAY), maxAge: REVIEW_MAX_DAYS, unitMs: DAY, now: NOW });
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
