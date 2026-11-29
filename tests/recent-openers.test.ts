import { describe, it, expect } from 'vitest';
import { recentOpeners, promptOpeningSentences, PROMPT_OPENER_LINES, GATE8_ROWS_PER_TABLE, type RecentOpeners } from '../src/lib/recent-openers';
import { gateRecentOpener, gateOpenerUniqueness } from '../src/lib/lint';

// One read per generation feeds the prompt, Gate 12 (last 10 published) and Gate 8 (last 30 of each table).
const rows: Record<string, { content: string; published_at: string }[]> = {
  news_articles: [{ content: 'News one opens here. Rest.', published_at: '2026-11-25T00:00:00Z' }],
  reviews: [{ content: 'Review opens here today. Rest.', published_at: '2026-11-27T00:00:00Z' }],
  guides: [{ content: 'Guide opens here first. Rest.', published_at: '2026-11-26T00:00:00Z' }],
};

const fakeSb = (opts: { fail?: boolean; table?: Record<string, { content: string; published_at: string }[]> } = {}) => ({
  from: (t: string) => ({
    select() { return this; }, not() { return this; }, order() { return this; },
    limit: async (n: number) => (opts.fail
      ? { data: null, error: { message: 'boom' } }
      : { data: (opts.table ?? rows)[t]?.slice(0, n) ?? [], error: null }),
  }),
});

const LONG_OLD = 'The quick brown fox jumps over the lazy dog and keeps running far away.';
const list = (over: Partial<RecentOpeners> = {}): RecentOpeners => ({ bodies: [], gate8Bodies: [], error: null, ...over });

describe('recentOpeners', () => {
  it('the Gate 12 list is the newest published bodies across the tables', async () => {
    const r = await recentOpeners(fakeSb() as any);
    expect(r.error).toBeNull();
    expect(r.bodies).toEqual(['Review opens here today. Rest.', 'Guide opens here first. Rest.', 'News one opens here. Rest.']);
  });

  it('the Gate 8 corpus holds up to 30 rows per table, and includes the Gate 12 list', async () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ content: `Body ${i} opens.`, published_at: `2026-10-${String(1 + (i % 28)).padStart(2, '0')}T00:00:00Z` }));
    const r = await recentOpeners(fakeSb({ table: { news_articles: many, reviews: [], guides: [] } }) as any);
    expect(r.gate8Bodies).toHaveLength(GATE8_ROWS_PER_TABLE);
    for (const b of r.bodies) expect(r.gate8Bodies).toContain(b);
  });

  it('a failed read is reported, not thrown, and gives no bodies', async () => {
    const r = await recentOpeners(fakeSb({ fail: true }) as any);
    expect(r.error).toBe('boom');
    expect(r.bodies).toEqual([]);
    expect(r.gate8Bodies).toEqual([]);
  });

  it('a client that throws is reported too', async () => {
    const r = await recentOpeners({} as any);
    expect(r.error).toMatch(/from/);
  });
});

describe('promptOpeningSentences', () => {
  it('lists the batch first, then the recent pieces', () => {
    const p = promptOpeningSentences(['Batch opening sentence here. More.'], list({ bodies: ['Recent opening sentence here. More.'] }));
    expect(p).toEqual(['Batch opening sentence here.', 'Recent opening sentence here.']);
  });

  it('an opening present only in the Gate 8 corpus appears in the prompt list', () => {
    const p = promptOpeningSentences([], list({ bodies: ['Recent one opens here. Rest.'], gate8Bodies: ['Recent one opens here. Rest.', 'Only in gate eight, this opens. Rest.'] }));
    expect(p).toContain('Only in gate eight, this opens.');
  });

  it('drops an opening the Gate 8 test would reject against one already listed', () => {
    const p = promptOpeningSentences([], list({ bodies: [`${LONG_OLD} Rest of it.`], gate8Bodies: [`${LONG_OLD} A slightly different tail.`] }));
    expect(p).toHaveLength(1);
  });

  it('caps the list', () => {
    const word = (i: number) => {
      let x = (i + 1) * 9301 + 49297;
      return Array.from({ length: 12 }, () => { x = (x * 1103515245 + 12345) % 2147483648; return String.fromCharCode(97 + ((x >> 8) % 26)); }).join('');
    };
    const many = Array.from({ length: 80 }, (_, i) => `${word(i)} ${word(i + 40)} ${word(i + 80)} zebra. Rest.`);
    expect(promptOpeningSentences([], list({ gate8Bodies: many })).length).toBe(PROMPT_OPENER_LINES);
  });
});

describe('the gates read the shared list', () => {
  it('Gate 12: a draft repeating a recent opening fails, with no query', async () => {
    const r = await gateRecentOpener('Review opens here today. A new body follows.', {} as any, [], list({ bodies: ['Review opens here today. Rest.'] }));
    expect(r.pass).toBe(false);
  });

  it('Gate 12: a failed read passes with a warning (batch only)', async () => {
    const r = await gateRecentOpener('Anything at all here. More.', {} as any, [], list({ error: 'down' }));
    expect(r.pass).toBe(true);
    expect(r.severity).toBe('warn');
  });

  it('Gate 8: a draft similar to an opening only in the Gate 8 corpus fails', async () => {
    const r = await gateOpenerUniqueness(`${LONG_OLD} Then the body goes on.`, {} as any, [], list({ gate8Bodies: [`${LONG_OLD} Another ending here.`] }));
    expect(r.pass).toBe(false);
  });

  it('Gate 8: a new opening passes', async () => {
    const r = await gateOpenerUniqueness('A completely new opening sentence for this piece. More.', {} as any, [], list({ gate8Bodies: [LONG_OLD] }));
    expect(r.pass).toBe(true);
  });
});
