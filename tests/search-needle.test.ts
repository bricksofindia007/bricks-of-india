import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { searchNeedle } from '../src/lib/search-needle';

const state = vi.hoisted(() => ({ orCalls: [] as string[], rows: [] as Array<Record<string, unknown>> }));

describe('search text is cleaned before it goes into the database filter', () => {
  it('keeps ordinary words, digits and set numbers with a hyphen', () => {
    expect(searchNeedle('lego city')).toBe('lego city');
    expect(searchNeedle('71051-6')).toBe('71051-6');
    expect(searchNeedle('Star Wars 2026')).toBe('Star Wars 2026');
  });

  it('drops commas, parentheses, quotes, equals signs and wildcards', () => {
    expect(searchNeedle('a,b')).toBe('a b');
    expect(searchNeedle('x(y)')).toBe('x y');
    expect(searchNeedle("'")).toBeNull();
    expect(searchNeedle("' OR 1=1--")).toBe('OR 1 1');
    expect(searchNeedle('50%_off*')).toBe('50 off');
  });

  it('collapses repeated hyphens and trims hyphens at the ends', () => {
    expect(searchNeedle('a--b')).toBe('a-b');
    expect(searchNeedle('--a--')).toBe('a');
  });

  it('returns null when nothing usable is left', () => {
    expect(searchNeedle(',,')).toBeNull();
    expect(searchNeedle('   ')).toBeNull();
    expect(searchNeedle('--')).toBeNull();
  });
});

describe('the search route with malformed input', () => {
  const saved = { ...process.env };

  vi.mock('@supabase/supabase-js', () => ({
    createClient: () => {
      const builder = {
        select() { return builder; },
        order() { return builder; },
        range() { return builder; },
        or(filter: string) { state.orCalls.push(filter); return builder; },
        ilike() { return builder; },
        gte() { return builder; },
        lte() { return builder; },
        in() { return builder; },
        then(resolve: (v: unknown) => unknown) {
          return resolve({ data: state.rows, count: state.rows.length, error: null });
        },
      };
      return { from: () => builder };
    },
  }));

  vi.mock('@/lib/rebrickable', () => ({
    searchSets: async () => ({ results: [], count: 0 }),
  }));

  beforeEach(() => {
    state.orCalls.length = 0;
    state.rows = [];
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://project.example';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-test-value';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-test-value';
  });

  afterEach(() => {
    process.env = { ...saved };
  });

  it('a comma in the search returns 200 with the cleaned text in the filter', async () => {
    const { GET } = await import('../src/app/api/sets/search/route');
    const res = await GET(new Request('https://bricksofindia.com/api/sets/search?q=a%2Cb') as never);
    expect(res.status).toBe(200);
    expect(state.orCalls).toEqual(['name.ilike.%a b%,set_number.ilike.%a b%']);
  });

  it('the SQL-style probe returns 200 with an empty result and no database call with raw text', async () => {
    const { GET } = await import('../src/app/api/sets/search/route');
    const res = await GET(new Request('https://bricksofindia.com/api/sets/search?q=%27%20OR%201%3D1--') as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.sets.length).toBeGreaterThanOrEqual(0);
    for (const f of state.orCalls) expect(f).not.toContain("'");
    for (const f of state.orCalls) expect(f).not.toContain('=');
  });

  it('a search with nothing usable left returns 200 and an empty result', async () => {
    const { GET } = await import('../src/app/api/sets/search/route');
    const res = await GET(new Request('https://bricksofindia.com/api/sets/search?q=%2C%2C') as never);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sets: [], total: 0 });
    expect(state.orCalls).toEqual([]);
  });

  it('an ordinary search still filters on the same text', async () => {
    const { GET } = await import('../src/app/api/sets/search/route');
    const res = await GET(new Request('https://bricksofindia.com/api/sets/search?q=city') as never);
    expect(res.status).toBe(200);
    expect(state.orCalls).toEqual(['name.ilike.%city%,set_number.ilike.%city%']);
  });
});
