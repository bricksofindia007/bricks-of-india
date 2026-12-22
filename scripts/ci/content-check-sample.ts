// Saved sample for the content checks on pull requests and pushes to main (ORDER 35 A1).
// When CONTENT_CHECK_SAMPLE names a file, the two checks read that file instead of production.
// Unset (the weekly full run), they read production exactly as before.
import { readFileSync } from 'node:fs';
import type { ReviewRow, SetRow } from './review-schema-core';

export type ArticleRow = { slug: string; content: string };
export type SampleData = {
  sets: SetRow[];
  reviews: Record<string, ReviewRow[]>;
  articles: { news_articles: ArticleRow[]; blog_posts: ArticleRow[]; reviews: ArticleRow[] };
};

const ARTICLE_TABLES = ['news_articles', 'blog_posts', 'reviews'] as const;

export function parseSample(raw: unknown): SampleData {
  const r = raw as Partial<SampleData>;
  if (!r || !Array.isArray(r.sets) || typeof r.reviews !== 'object' || r.reviews === null || typeof r.articles !== 'object' || r.articles === null) {
    throw new Error('content check sample: sets, reviews and articles are required');
  }
  for (const s of r.sets) {
    if (typeof s.set_number !== 'string' || typeof s.name !== 'string') throw new Error('content check sample: every set needs set_number and name');
  }
  for (const table of ARTICLE_TABLES) {
    const rows = (r.articles as Record<string, unknown>)[table];
    if (!Array.isArray(rows)) throw new Error(`content check sample: articles.${table} must be a list`);
    for (const row of rows as ArticleRow[]) {
      if (typeof row.slug !== 'string' || typeof row.content !== 'string') throw new Error(`content check sample: every ${table} row needs slug and content`);
    }
  }
  return r as SampleData;
}

/** The sample when CONTENT_CHECK_SAMPLE is set, otherwise null (production is read). */
export function loadSampleFromEnv(): SampleData | null {
  const path = process.env.CONTENT_CHECK_SAMPLE;
  if (!path) return null;
  return parseSample(JSON.parse(readFileSync(path, 'utf8')));
}

/** Reviews grouped by set number, as the production query returns them. */
export function reviewsBySetFromSample(sample: SampleData): Map<string, ReviewRow[]> {
  return new Map(sample.sets.map((s) => [s.set_number, sample.reviews[s.set_number] ?? []]));
}

/** Article rows that contain a set link, the same rows the server-side filter `%](/sets/%` returns. */
export function articleRowsWithSetLinks(sample: SampleData, table: (typeof ARTICLE_TABLES)[number]): ArticleRow[] {
  return sample.articles[table].filter((row) => row.content.includes('](/sets/'));
}

export { ARTICLE_TABLES };
