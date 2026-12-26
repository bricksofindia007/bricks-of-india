// The news gate from the database answer to the decision (the path quota-gate runs), not only its parts.
// The fake client answers the two calls readUsage makes. All values are synthetic.
import { describe, it, expect } from 'vitest';
import { readUsage, mayUpload } from '../scripts/lib/quota-guard.mjs';
import { newsTrafficDecision, newsJobDecisions } from '../scripts/lib/news-traffic.mjs';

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

function fakeDb({ snapshots, storageMb = 100, dbMb = 100 }: { snapshots: unknown[]; storageMb?: number; dbMb?: number }) {
  return {
    rpc: async (name: string) => {
      if (name === 'db_usage_report') return { data: { storage_mb: storageMb, db_size_mb: dbMb }, error: null };
      if (name === 'capacity_snapshot') return { data: snapshots, error: null };
      throw new Error(`unexpected rpc ${name}`);
    },
  };
}

async function decide(db: unknown, rd: unknown, needs = ['read', 'write']) {
  const usage = await readUsage(db as never, { now: NOW, simulate: null });
  const news = newsTrafficDecision({ reading: rd, apiCallsNow: usage.apiCallsNow, now: NOW });
  return { usage, news, decisions: newsJobDecisions({ needs, usage, news }) };
}

describe('news gate from the database answer to the decision', () => {
  it('opens when the database answer has a call count below the stop line', async () => {
    const db = fakeDb({ snapshots: [{ taken_at: '2026-12-25T10:00:00Z', api_calls: CALLS0 + 100 }] });
    const { usage, news, decisions } = await decide(db, reading());
    expect(usage.apiCallsNow).toBe(CALLS0 + 100);
    expect(news.open).toBe(true);
    expect(decisions.every(([, d]) => (d as { allowed: boolean }).allowed)).toBe(true);
  });

  it('closes at the stop line when the call count in the database answer is high enough', async () => {
    const db = fakeDb({ snapshots: [{ taken_at: '2026-12-25T10:00:00Z', api_calls: CALLS0 + 12000 }] });
    const { news, decisions } = await decide(db, reading());
    expect(news.open).toBe(false);
    expect(news.reason).toBe('stop');
    expect(decisions.find(([n]) => n === 'read')?.[1]).toMatchObject({ allowed: false });
  });

  it('closes when the database answer has no call count (the failure that kept the first run closed)', async () => {
    const db = fakeDb({ snapshots: [] });
    const { usage, news } = await decide(db, reading());
    expect(usage.apiCallsNow).toBeNull();
    expect(news.open).toBe(false);
    expect(news.reason).toBe('calls-unreadable');
  });

  it('closes storage at its line from the same database answer, for both news jobs', async () => {
    const db = fakeDb({ snapshots: [{ taken_at: '2026-12-25T10:00:00Z', api_calls: CALLS0 + 100 }], storageMb: 800 });
    const { decisions } = await decide(db, reading());
    expect(decisions.find(([n]) => n === 'upload')?.[1]).toMatchObject({ allowed: false });
    expect(mayUpload((await readUsage(db as never, { now: NOW, simulate: null })))).toMatchObject({ allowed: false });
  });
});
