import { describe, it, expect } from 'vitest';
import { checkSets, defaultBuilder, type SchemaBuilder } from '../scripts/ci/review-schema-core';
import { LINK_RE, SET_LINK_FILTER } from '../scripts/ci/set-link-pattern';

// Fixture: four sets with the shapes that matter. Sets come with their reviews nested, as the old query returned them.
const nested = [
  { name: 'Lion Knights Castle', set_number: '10305', image_url: 'https://img.example/a.jpg', theme: 'Castle', pieces: 4514, reviews: [] as any[] },
  { name: 'Sagrada Familia', set_number: '21065', image_url: 'https://img.example/b.jpg', theme: 'Architecture', pieces: 2000,
    reviews: [{ rating: 4, slug: 'lego-sagrada-21065', excerpt: 'Good.', published_at: '2026-11-01' }] },
  { name: 'Downton Abbey', set_number: '21373', image_url: null, theme: 'Ideas', pieces: 2000,
    reviews: [{ rating: 3, slug: 'downton-draft', excerpt: 'Draft.', published_at: null }] },
  { name: 'Autumn Cottage', set_number: '11372', image_url: 'https://img.example/c.jpg', theme: 'Garden', pieces: 1000,
    reviews: [{ rating: 5, slug: 'autumn-draft', excerpt: 'Draft.', published_at: null },
              { rating: 4, slug: 'autumn-live', excerpt: 'Live.', published_at: '2026-10-01' }] },
];

// The loop exactly as it was before this change (nested reviews, every set).
function legacy(sets: any[], build: SchemaBuilder) {
  let failures = 0, noReview = 0, withReview = 0;
  const messages: string[] = [];
  for (const set of sets) {
    const publishedReviews = (set.reviews ?? []).filter((r: any) => r.published_at != null);
    const review = publishedReviews[0] ?? null;
    const schema = build(set, review);
    if (!review) {
      noReview++;
      if ('aggregateRating' in schema || 'review' in schema) { failures++; messages.push(`FABRICATED ${set.set_number}`); }
    } else {
      withReview++;
      if (!('aggregateRating' in schema) || !('review' in schema)) { failures++; messages.push(`MISSING ${set.set_number}`); }
    }
  }
  return { total: sets.length, noReview, withReview, failures, messages };
}

// The new path: the two reads the script makes, then checkSets().
const flat = nested.map(({ reviews, ...s }) => s);
const reviewsBySet = new Map(nested.map((s) => [s.set_number, s.reviews]));
const withReviewsOnly = nested.filter((s) => s.reviews.length > 0);

describe('review schema check: before and after on the same fixture', () => {
  it('the default builder gives the same counts and no failures', () => {
    const before = legacy(nested, defaultBuilder);
    const after = checkSets(flat, reviewsBySet);
    expect({ total: after.total, noReview: after.noReview, withReview: after.withReview, failures: after.failures.length })
      .toEqual({ total: before.total, noReview: before.noReview, withReview: before.withReview, failures: before.failures });
    expect(before.failures).toBe(0);
  });

  it('a builder that leaks a rating is caught in both, for the same sets', () => {
    const leaky: SchemaBuilder = (set, review) => ({ ...defaultBuilder(set, review), aggregateRating: { ratingValue: '5' } });
    const before = legacy(nested, leaky);
    const after = checkSets(flat, reviewsBySet, leaky);
    expect(after.failures.length).toBe(before.failures);
    expect(after.failures.length).toBeGreaterThan(0);
    expect(after.failures.join('\n')).toContain('FABRICATED RATING -- set 10305');
  });

  it('a set with a rating but no aggregateRating is caught as missing', () => {
    const dropsRating: SchemaBuilder = (set, review) => {
      const s = { ...defaultBuilder(set, review) };
      if (review) delete (s as any).aggregateRating;
      return s;
    };
    const before = legacy(nested, dropsRating);
    const after = checkSets(flat, reviewsBySet, dropsRating);
    expect(after.failures.length).toBe(before.failures);
    expect(after.failures.join('\n')).toContain('MISSING RATING -- set 21065');
  });
});

describe('what the inner join alone would have dropped', () => {
  it('the inner join keeps only sets with reviews; the full check needs every set', () => {
    const withOnly = checkSets(withReviewsOnly.map(({ reviews, ...s }) => s), reviewsBySet);
    const full = checkSets(flat, reviewsBySet);
    expect(withOnly.total).toBe(3);
    expect(full.total).toBe(4);
    expect(full.noReview - withOnly.noReview).toBe(1); // the set with no reviews at all is only checked in the full run
  });
});

describe('set-mention filter matches every row the link regex can match', () => {
  const samples = [
    'Read [the set](/sets/10305-lion-knights-castle) today.',
    'Plain text with no link.',
    'A bare number 10305-lion-knights-castle in text.',
    'Two links [a](/sets/21065-sagrada) and [b](/sets/11372-autumn).',
    'A link with the wrong shape (/sets/21065-sagrada) and [c](/sets/abc-bad).',
  ];
  it('the LIKE pattern is a necessary condition of the regex', () => {
    const like = (content: string) => content.includes('](/sets/');
    for (const s of samples) {
      LINK_RE.lastIndex = 0;
      const matched = LINK_RE.test(s);
      if (matched) expect(like(s), s).toBe(true);
    }
    expect(SET_LINK_FILTER).toBe('%](/sets/%');
  });
});
