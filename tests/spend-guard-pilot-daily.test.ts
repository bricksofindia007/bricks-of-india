// The daily AI call guard (src/lib/spend-guard-pilot.ts) with a fake database. No network, no real keys.
import { describe, it, expect, vi, beforeEach } from 'vitest';

type Row = { day: string; provider: string; calls: number; input_tokens: number; output_tokens: number; rupees: number };
let rows: Row[] = [];
let readError: string | null = null;
const rpcs: Array<Record<string, unknown>> = [];

// A fake of the one read the guard makes (.from().select().eq('day', d)) and the one write (.rpc()).
const fake = {
  from: () => ({
    select: () => ({
      eq: async (_col: string, day: string) =>
        readError ? { data: null, error: { message: readError } } : { data: rows.filter((r) => r.day === day), error: null },
    }),
  }),
  rpc: async (_name: string, args: Record<string, unknown>) => { rpcs.push(args); return { error: null }; },
};

vi.mock('../src/lib/supabase', () => ({ createServerClient: () => fake }));

import { guardAiCall, recordAiCall, usageDay } from '../src/lib/spend-guard-pilot';
import { FEATURE_FLAGS } from '../src/lib/feature-flags';
import { config } from '../src/lib/spend-limits';

const NOW = new Date('2026-12-25T10:00:00Z');
const DAY = '2026-12-25';
const gem = config.ai.providers.gemini;
const r = (provider: string, over: Partial<Row> = {}): Row => ({ day: DAY, provider, calls: 0, input_tokens: 0, output_tokens: 0, rupees: 0, ...over });

beforeEach(() => { rows = []; readError = null; rpcs.length = 0; });

describe('daily AI call guard', () => {
  it('the flag is on, so the guard is live', () => {
    expect(FEATURE_FLAGS.aiSpendGuardPilot).toBe(true);
  });
  it('under warn: the call is allowed', async () => {
    rows = [r('gemini', { calls: 10 })];
    expect(await guardAiCall('gemini', NOW)).toEqual({ allowed: true, reason: null });
  });
  it('at warn (60% of the call cap): still allowed', async () => {
    rows = [r('gemini', { calls: Math.ceil(gem.daily_calls * 0.6) })];
    expect((await guardAiCall('gemini', NOW)).allowed).toBe(true);
  });
  it('at stop: the call is refused with a reason', async () => {
    rows = [r('gemini', { calls: gem.daily_calls })];
    expect(await guardAiCall('gemini', NOW)).toEqual({ allowed: false, reason: 'gemini daily limit reached' });
  });
  it('unreadable count: refused, fails closed', async () => {
    readError = 'connection reset';
    expect(await guardAiCall('groq', NOW)).toEqual({ allowed: false, reason: 'usage unreadable' });
  });
  it('two services together: the shared rupee stop refuses a provider that is itself far under its calls', async () => {
    rows = [r('groq', { calls: 5, rupees: 7 }), r('cerebras', { calls: 5, rupees: 6.5 })];
    const g = await guardAiCall('gemini', NOW);
    expect(g.allowed).toBe(false);
  });
  it('two services together: one provider\'s calls do not count against another\'s cap', async () => {
    rows = [r('groq', { calls: config.ai.providers.groq.daily_calls })];
    expect((await guardAiCall('gemini', NOW)).allowed).toBe(true);
  });
  it('a new day starts from zero: yesterday\'s stop does not refuse today', async () => {
    rows = [{ ...r('gemini', { calls: gem.daily_calls }), day: '2026-12-24' }];
    expect((await guardAiCall('gemini', NOW)).allowed).toBe(true);
    expect(usageDay(NOW)).toBe(DAY);
  });
  it('every recorded call is one write for the day and the provider', async () => {
    await recordAiCall('gemini', 'gemini-2.5-flash', 100, 20, NOW);
    expect(rpcs).toHaveLength(1);
    expect(rpcs[0]).toMatchObject({ p_day: DAY, p_provider: 'gemini', p_input: 100, p_output: 20 });
  });
});
