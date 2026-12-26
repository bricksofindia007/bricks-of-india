import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { RECORD_TRIP_SQL, STOP_AFTER_CONSECUTIVE_TRIPS, recordCleanRun } from '../scripts/lib/circuit-breaker.mjs';

// The second consecutive trip switches a store off; a clean run resets the count.
describe('stop after repeated failures', () => {
  it('the stop count is two consecutive trips', () => {
    expect(STOP_AFTER_CONSECUTIVE_TRIPS).toBe(2);
  });
  it('the trip statement switches the store off at that count, and not before', () => {
    expect(RECORD_TRIP_SQL).toContain('breaker_trips + 1 >= 2 THEN false');
    expect(RECORD_TRIP_SQL).toContain('breaker_trips + 1 >= 2 THEN $2');
  });
  it('the database function uses the same count', () => {
    const dir = 'supabase/migrations';
    const file = readdirSync(dir).find((f) => readFileSync(`${dir}/${f}`, 'utf8').includes('stores_record_breaker_trip'));
    expect(file).toBeDefined();
    expect(readFileSync(`${dir}/${file}`, 'utf8')).toContain('s.breaker_trips + 1 >= 2 THEN false');
  });
  it('a clean run resets the count to zero (the display is not switched back on)', async () => {
    const calls: { table?: string; update?: unknown; eq?: unknown; gt?: unknown }[] = [];
    const sb = {
      from: (table: string) => ({
        update: (u: unknown) => ({
          eq: (k: unknown, v: unknown) => ({
            gt: (k2: unknown, v2: unknown) => { calls.push({ table, update: u, eq: [k, v], gt: [k2, v2] }); return Promise.resolve({ error: null }); },
          }),
        }),
      }),
    };
    await recordCleanRun(sb, 'mybrickhouse');
    expect(calls[0].update).toEqual({ breaker_trips: 0 });
    expect(calls[0].table).toBe('stores');
    expect(JSON.stringify(calls[0].update)).not.toContain('display_enabled');
  });
});
