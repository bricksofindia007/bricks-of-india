import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { quoteFilterValue, setSearchFilter } from '../src/lib/search-filter';

const state = vi.hoisted(() => ({ orCalls: [] as string[], rows: [] as Array<Record<string, unknown>> }));

describe('the set search filter quotes the visitor text', () => {
  it('quotes and escapes only backslash and double quote', () => {
    expect(quoteFilterValue('a\\b')).toBe('"%a\\\\b%"');
    expect(quoteFilterValue('a "quoted" word')).toBe('"%a \\"quoted\\" word%"');
  });

  it('builds the exact name and set-number filter', () => {
    expect(setSearchFilter('71051-6')).toBe('name.ilike."%71051-6%",set_number.ilike."%71051-6%"');
  });
});

describe('the search route with the visitor text', () => {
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

  const cases: Array<[string, string, string]> = [
    // [name, query string as sent, the exact value inside each or() condition]
    ['a,b', 'a%2Cb', '"%a,b%"'],
    ['(x)', '%28x%29', '"%(x)%"'],
    ["Harry Potter's", 'Harry%20Potter%27s', '"%Harry Potter\'s%"'],
    ['7.5', '7.5', '"%7.5%"'],
    ['a "quoted" word', 'a%20%22quoted%22%20word', '"%a \\"quoted\\" word%"'],
    ['71051-6', '71051-6', '"%71051-6%"'],
    ['the earlier SQL-style probe', '%27%20OR%201%3D1--', '"%\' OR 1=1--%"'],
    ['café', 'caf%C3%A9', '"%café%"'],
  ];

  for (const [name, qs, value] of cases) {
    it(`${name}: 200, and the exact filter`, async () => {
      const { GET } = await import('../src/app/api/sets/search/route');
      const res = await GET(new Request(`https://bricksofindia.com/api/sets/search?q=${qs}`) as never);
      expect(res.status).toBe(200);
      expect(state.orCalls).toEqual([`name.ilike.${value},set_number.ilike.${value}`]);
    });
  }

  it('spaces only: 200, an empty result, and no database call', async () => {
    const { GET } = await import('../src/app/api/sets/search/route');
    const res = await GET(new Request('https://bricksofindia.com/api/sets/search?q=%20%20') as never);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sets: [], total: 0 });
    expect(state.orCalls).toEqual([]);
  });

  it('empty (no text): 200 and the normal listing, with no name filter', async () => {
    const { GET } = await import('../src/app/api/sets/search/route');
    const res = await GET(new Request('https://bricksofindia.com/api/sets/search?q=') as never);
    expect(res.status).toBe(200);
    expect(state.orCalls).toEqual([]);
  });
});
