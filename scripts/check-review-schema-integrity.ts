/**
 * Review/aggregateRating integrity check for Product JSON-LD on /sets/[slug].
 *
 * Guardrail against the fabricated-rating failure mode (GSC-01 Part C): a
 * set with no matching published review must never end up with a
 * non-empty `review` or `aggregateRating` in its rendered Product schema.
 * Exercises buildProductSchema() directly -- the exact function the live
 * page calls, with the exact review shape page.tsx passes
 * (`set.reviews?.[0] || null`) -- rather than re-implementing the guard
 * logic separately, since a duplicate implementation could pass this check
 * while the real page still leaks a rating.
 *
 * Reads two things: the sets that have reviews (with their reviews), and every
 * set's number and name. Every set is still checked; the check itself is in
 * scripts/ci/review-schema-core.ts.
 *
 * Run: npx tsx scripts/check-review-schema-integrity.ts
 * Wired into: .github/workflows/ci.yml
 */
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { getSecret } from '../src/lib/get-secret';
import { withRetry } from './ci/with-retry';
import { checkSets, type ReviewRow, type SetRow } from './ci/review-schema-core';
import { loadSampleFromEnv, reviewsBySetFromSample } from './ci/content-check-sample';

dotenv.config({ path: '.env.local' });

// Paginate to bypass PostgREST's 1000-row cap (see DATA_SOURCES.md / CLAUDE.md).
const PAGE = 1000;
async function pageAll<T>(query: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any }>): Promise<T[]> {
  const out: T[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await withRetry(() => query(offset, offset + PAGE - 1));
    if (error) throw error;
    if (!data || data.length === 0) break;
    out.push(...(data as T[]));
    if (data.length < PAGE) break;
  }
  return out;
}

async function readProduction(): Promise<{ allSets: SetRow[]; reviewsBySet: Map<string, ReviewRow[]> }> {
  const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const SERVICE_KEY = getSecret('SUPABASE_SERVICE_ROLE_KEY');
  if (!SUPABASE_URL || !SERVICE_KEY) {
    console.error('::error::NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set');
    process.exit(1);
  }
  const sb = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  // Sets that have at least one review: the only rows that can carry a rating (inner join, so no empty sets).
  const withReviews = await pageAll<SetRow & { reviews: ReviewRow[] }>((from, to) => sb
    .from('sets')
    .select('set_number, name, reviews!inner(rating, slug, excerpt, published_at)')
    .range(from, to));
  const reviewsBySet = new Map<string, ReviewRow[]>(withReviews.map((s) => [s.set_number, s.reviews ?? []]));

  // Every set, so a set without a review is still checked for a fabricated rating.
  const allSets = await pageAll<SetRow>((from, to) => sb.from('sets').select('set_number, name').range(from, to));
  return { allSets, reviewsBySet };
}

async function main() {
  // A saved sample (pull requests and pushes) replaces production; unset, production is read in full (weekly run).
  const sample = loadSampleFromEnv();
  const { allSets, reviewsBySet } = sample
    ? { allSets: sample.sets, reviewsBySet: reviewsBySetFromSample(sample) }
    : await readProduction();

  const result = checkSets(allSets, reviewsBySet);
  for (const f of result.failures) console.error(`::error::${f}`);

  console.log(
    `Checked ${result.total} sets (${sample ? 'saved sample' : 'production'}): ${result.noReview} without a review (verified no fabricated rating), ${result.withReview} with a review (verified rating present).`,
  );

  if (result.failures.length > 0) {
    console.error(`\n❌ Review schema integrity check FAILED -- ${result.failures.length} violation(s)`);
    process.exit(1);
  }
  console.log('✅ Review schema integrity check passed');
}

main().catch((err) => {
  console.error('::error::check-review-schema-integrity crashed:', err);
  process.exit(1);
});
