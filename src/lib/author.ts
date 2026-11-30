// Author page helpers (search step 7, decision D-2026-11-30-01). Pure: no database access here.

export const DEFAULT_AUTHOR_SLUG = 'abhinav-bhargav';

export interface AuthorRow {
  slug: string;
  name: string;
  role: string;
  bio: string | null;
  published: boolean;
}

/** The author page address for a slug. */
export function authorHref(slug: string): string {
  return `/author/${slug}`;
}

/** The bio to show, or null. The page shows the bio only once it has text; an empty bio hides the block. */
export function bioToShow(author: Pick<AuthorRow, 'bio'>): string | null {
  const bio = author.bio?.trim();
  return bio ? bio : null;
}

/** An author page exists only for a published author with a name. */
export function authorIsShown(author: AuthorRow | null): author is AuthorRow {
  return !!author && author.published === true && author.name.trim().length > 0;
}