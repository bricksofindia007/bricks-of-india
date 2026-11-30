import { describe, it, expect } from 'vitest';
import { relatedFor, type RelatedCandidate } from '../src/lib/related';

const cur = { kind: 'news', slug: 'this-one', set_numbers: ['10330'], tags: ['Review'] };
const c = (slug: string, over: Partial<RelatedCandidate> = {}): RelatedCandidate => ({ kind: 'news', slug, published_at: '2026-11-20T00:00:00Z', published: true, set_numbers: [], tags: [], ...over });

describe('related items', () => {
  it('a page with no matches gets an empty list (no block)', () => {
    expect(relatedFor(cur, [c('a', { set_numbers: ['99'], tags: ['News'] })])).toEqual([]);
    expect(relatedFor(cur, [])).toEqual([]);
  });

  it('never includes the page itself', () => {
    expect(relatedFor(cur, [c('this-one', { set_numbers: ['10330'] })]).length).toBe(0);
  });

  it('never includes an unpublished or undated item', () => {
    const r = relatedFor(cur, [c('draft', { set_numbers: ['10330'], published: false }), c('undated', { set_numbers: ['10330'], published_at: null })]);
    expect(r).toEqual([]);
  });

  it('matches on a shared set number or a shared topic tag', () => {
    const bySet = c('by-set', { set_numbers: ['10330'] });
    const byTag = c('by-tag', { tags: ['Review'] });
    expect(relatedFor(cur, [bySet, byTag]).map((x) => x.slug).sort()).toEqual(['by-set', 'by-tag']);
  });

  it('newest first, at most four', () => {
    const items = [1, 2, 3, 4, 5].map((i) => c(`s${i}`, { set_numbers: ['10330'], published_at: `2026-11-0${i}T00:00:00Z` }));
    const r = relatedFor(cur, items);
    expect(r.map((x) => x.slug)).toEqual(['s5', 's4', 's3', 's2']);
  });
});