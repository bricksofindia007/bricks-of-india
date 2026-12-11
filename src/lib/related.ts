// Related items for a content page (search step 4, decision D-2026-11-30-03). Pure: no database access here.

export interface RelatedCurrent {
  kind: string;
  slug: string;
  set_numbers: string[];
  tags: string[];
}

export interface RelatedCandidate {
  kind: string;
  slug: string;
  published_at: string | null;
  published: boolean;
  set_numbers: string[];
  tags: string[];
}

/**
 * Up to `limit` related items: published, not the page itself, sharing a set number or a topic tag,
 * newest first. A page with no matches gets an empty list, so no block is shown.
 */
export function relatedFor<T extends RelatedCandidate>(current: RelatedCurrent, candidates: T[], limit = 4): T[] {
  return candidates
    .filter((c) => c.published && !!c.published_at)
    .filter((c) => !(c.kind === current.kind && c.slug === current.slug))
    .filter((c) => c.set_numbers.some((n) => current.set_numbers.includes(n)) || c.tags.some((t) => current.tags.includes(t)))
    .sort((a, b) => (b.published_at as string).localeCompare(a.published_at as string))
    .slice(0, limit);
}