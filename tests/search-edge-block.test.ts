// The public search: a provider edge block (403 HTML page) is an empty result with one warning line; every other
// database error stays a 500. The warning carries the status and ray id only, never the query text.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { isEdgeBlockPage, edgeBlockRayId } from '../src/lib/search-edge-block';

const state = vi.hoisted(() => ({
  result: { data: null as unknown, count: null as number | null, error: null as unknown, status: 200 as number },
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => {
    const builder = {
      select() { return builder; },
      order() { return builder; },
      range() { return builder; },
      or() { return builder; },
      ilike() { return builder; },
      gte() { return builder; },
      lte() { return builder; },
      in() { return builder; },
      then(resolve: (v: unknown) => unknown) { return resolve(state.result); },
    };
    return { from: () => builder };
  },
}));

vi.mock('@/lib/rebrickable', () => ({
  searchSets: async () => ({ results: [], count: 0 }),
}));

const EDGE_PAGE = '<!DOCTYPE html><html><head><title>Attention Required! | Cloudflare</title></head>' +
  '<body><p>Sorry, you have been blocked</p><p>Ray ID: a62aa698fac38e97</p></body></html>';

describe('isEdgeBlockPage', () => {
  it('a 403 with an HTML body and no code is the edge block page', () => {
    expect(isEdgeBlockPage(403, { message: EDGE_PAGE })).toBe(true);
  });
  it('a PostgREST 403 (JSON error with a code) is not', () => {
    expect(isEdgeBlockPage(403, { message: 'permission denied for table sets', code: '42501' })).toBe(false);
  });
  it('other statuses with an HTML body are not', () => {
    expect(isEdgeBlockPage(502, { message: EDGE_PAGE })).toBe(false);
    expect(isEdgeBlockPage(500, { message: EDGE_PAGE })).toBe(false);
  });
  it('a 403 with a plain (non-HTML) message is not', () => {
    expect(isEdgeBlockPage(403, { message: 'forbidden' })).toBe(false);
  });
  it('no error, or no status, is not', () => {
    expect(isEdgeBlockPage(403, null)).toBe(false);
    expect(isEdgeBlockPage(undefined, { message: EDGE_PAGE })).toBe(false);
  });
});

describe('edgeBlockRayId', () => {
  it('reads the ray id from the page', () => {
    expect(edgeBlockRayId(EDGE_PAGE)).toBe('a62aa698fac38e97');
  });
  it('returns null when there is none', () => {
    expect(edgeBlockRayId('<html>blocked</html>')).toBeNull();
    expect(edgeBlockRayId(null)).toBeNull();
  });
});

describe('the search route on a database error', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://project.example';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-test-value';
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    error = vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    warn.mockRestore();
    error.mockRestore();
    state.result = { data: [], count: 0, error: null, status: 200 };
  });

  const get = async (q: string) => {
    const { GET } = await import('../src/app/api/sets/search/route');
    return GET(new Request(`https://bricksofindia.com/api/sets/search?q=${encodeURIComponent(q)}`) as never);
  };

  it('the edge block page: 200, an empty result, and one warning with status and ray id only', async () => {
    state.result = { data: null, count: null, error: { message: EDGE_PAGE }, status: 403 };
    const res = await get("' OR 1=1--");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sets: [], total: 0 });
    expect(warn).toHaveBeenCalledTimes(1);
    const line = String(warn.mock.calls[0][0]);
    expect(line).toContain('403');
    expect(line).toContain('a62aa698fac38e97');
    expect(line).not.toContain('1=1');
    expect(line).not.toContain('OR');
    expect(error).not.toHaveBeenCalled();
  });

  it('a PostgREST 403 (JSON, with a code) stays a 500', async () => {
    state.result = { data: null, count: null, error: { message: 'permission denied for table sets', code: '42501' }, status: 403 };
    const res = await get('lego');
    expect(res.status).toBe(500);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a 502 with an HTML body stays a 500', async () => {
    state.result = { data: null, count: null, error: { message: EDGE_PAGE }, status: 502 };
    const res = await get('lego');
    expect(res.status).toBe(500);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a success is unchanged: 200 with the rows', async () => {
    state.result = { data: [{ set_number: '75192', name: 'Falcon', prices: [] }], count: 1, error: null, status: 200 };
    const res = await get('75192');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sets: [{ set_number: '75192', name: 'Falcon' }], total: 1 });
    expect(warn).not.toHaveBeenCalled();
  });
});
