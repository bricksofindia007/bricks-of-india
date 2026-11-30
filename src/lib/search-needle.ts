// Search text for the public set search (api/sets/search). Pure: no database access here.
//
// The search builds a PostgREST `or()` filter from this text. Characters that mean something inside that filter
// (commas, parentheses, quotes, equals signs, repeated dashes) make the database reject the filter, and the route
// then returned HTTP 500 for a search a visitor could type. Only letters, digits, spaces and single hyphens are kept
// (hyphens matter: set numbers such as 71051-6 contain them).

/** The search text to use, or null when nothing usable is left (the route then returns an empty result, not an error). */
export function searchNeedle(q: string): string | null {
  const cleaned = q
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')   // drop everything except letters, digits, spaces and hyphens
    .replace(/-{2,}/g, '-')                 // collapse repeated hyphens
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^-+|-+$/g, '')
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}
