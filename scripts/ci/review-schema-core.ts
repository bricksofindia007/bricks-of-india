// Pure core of the review/aggregateRating schema check. The script (scripts/check-review-schema-integrity.ts) reads the
// rows and calls checkSets(); the tests call it with fixtures. Every set is checked, with or without a review.
import { buildProductSchema } from '../../src/lib/schemas';

export type ReviewRow = { rating: number | null; slug: string; excerpt: string | null; published_at: string | null };
export type SetRow = { set_number: string; name: string };
export type SchemaBuilder = (set: SetRow, review: ReviewRow | null) => Record<string, unknown>;

export const defaultBuilder: SchemaBuilder = (set, review) =>
  buildProductSchema(set as any, [], set.set_number, {}, 'integrity-check', review as any) as Record<string, unknown>;

export type CheckResult = { total: number; noReview: number; withReview: number; failures: string[] };

/**
 * For each set: take its first published review (or none), build the schema the page would render, and check that
 * a set with no published review carries no review or aggregateRating, and a set with one carries both.
 */
export function checkSets(
  sets: SetRow[],
  reviewsBySet: Map<string, ReviewRow[]>,
  build: SchemaBuilder = defaultBuilder,
): CheckResult {
  let noReview = 0;
  let withReview = 0;
  const failures: string[] = [];
  for (const set of sets) {
    const published = (reviewsBySet.get(set.set_number) ?? []).filter((r) => r.published_at != null);
    const review = published[0] ?? null;
    const schema = build(set, review);
    if (!review) {
      noReview++;
      if ('aggregateRating' in schema || 'review' in schema) {
        failures.push(
          `FABRICATED RATING -- set ${set.set_number} (${set.name}) has no published review but the rendered schema includes ${'aggregateRating' in schema ? 'aggregateRating' : ''}${'review' in schema ? ' review' : ''}`,
        );
      }
    } else {
      withReview++;
      if (!('aggregateRating' in schema) || !('review' in schema)) {
        failures.push(
          `MISSING RATING -- set ${set.set_number} (${set.name}) has a published review but the rendered schema is missing aggregateRating/review`,
        );
      }
    }
  }
  return { total: sets.length, noReview, withReview, failures };
}
