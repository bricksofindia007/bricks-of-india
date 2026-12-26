import { describe, it, expect } from 'vitest';
import { readUsage } from '../scripts/lib/quota-guard.mjs';

// The news jobs decide on the newest call count. readUsage must hand it on, not only read it.
const client = (snaps: unknown[]) => ({
  rpc: async (name: string) => (name === 'db_usage_report'
    ? { data: { storage_mb: 100, db_size_mb: 100 }, error: null }
    : { data: snaps, error: null }),
});

describe('readUsage hands on the newest call count', () => {
  it('returns the count of the newest snapshot', async () => {
    const u = await readUsage(client([
      { taken_at: '2026-12-25T10:00:00Z', api_calls: 200 },
      { taken_at: '2026-12-24T10:00:00Z', api_calls: 100 },
    ]) as never, { now: new Date('2026-12-25T12:00:00Z'), simulate: null });
    expect((u as unknown as { apiCallsNow: number }).apiCallsNow).toBe(200);
  });
  it('is null when there is no snapshot', async () => {
    const u = await readUsage(client([]) as never, { now: new Date('2026-12-25T12:00:00Z'), simulate: null });
    expect((u as unknown as { apiCallsNow: number | null }).apiCallsNow).toBeNull();
  });
});
