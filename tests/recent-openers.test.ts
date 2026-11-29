import { describe, it, expect } from 'vitest';
import { recentOpeners, recentOpeningSentences } from '../src/lib/recent-openers';
import { gateRecentOpener } from '../src/lib/lint';

// One list for the prompt and the Gate 12 check: read once, compared the same way.
const rows = (t: string) => ({
  news_articles: [{ content: 'News one opens here. Rest.', published_at: '2026-11-25T00:00:00Z' }],
  reviews: [{ content: 'Review opens here today. Rest.', published_at: '2026-11-27T00:00:00Z' }],
  guides: [{ content: 'Guide opens here first. Rest.', published_at: '2026-11-26T00:00:00Z' }],
} as Record<string, any[]>)[t] ?? [];

const fakeSb = (fail = false) => ({
  from: (t: string) => ({
    select() { return this; }, not() { return this; }, order() { return this; },
    limit: async () => (fail ? { data: null, error: { message: 'boom' } } : { data: rows(t), error: null }),
  }),
});

describe('recentOpeners', () => {
  it('merges the three tables newest first, limited to n', async () => {
    const r = await recentOpeners(fakeSb() as any, 2);
    expect(r.error).toBeNull();
    expect(r.bodies).toEqual(['Review opens here today. Rest.', 'Guide opens here first. Rest.']);
  });

  it('a failed read is reported, not thrown, and gives no bodies', async () => {
    const r = await recentOpeners(fakeSb(true) as any);
    expect(r.error).toBe('boom');
    expect(r.bodies).toEqual([]);
  });

  it('a client that throws is reported too', async () => {
    const r = await recentOpeners({} as any);
    expect(r.error).toMatch(/from/);
    expect(r.bodies).toEqual([]);
  });

  it('the prompt and the gate use the same opening sentences', () => {
    expect(recentOpeningSentences(['Review opens here today. Rest.'])).toEqual(['Review opens here today.']);
  });
});

describe('gateRecentOpener reads the shared list', () => {
  const recent = { bodies: ['Review opens here today. Rest.'], error: null };

  it('a draft that repeats a recent opening fails, with no query made', async () => {
    const r = await gateRecentOpener('Review opens here today. A new body follows.', {} as any, [], recent);
    expect(r.pass).toBe(false);
  });

  it('a new opening passes', async () => {
    const r = await gateRecentOpener('A completely new opening sentence. Then more.', {} as any, [], recent);
    expect(r.pass).toBe(true);
  });

  it('a failed read passes with a warning (batch only), as before', async () => {
    const r = await gateRecentOpener('Anything at all here. More.', {} as any, [], { bodies: [], error: 'down' });
    expect(r.pass).toBe(true);
    expect(r.severity).toBe('warn');
  });
});
