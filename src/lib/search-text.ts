/**
 * The visitor's search text as one quoted LIKE pattern for a PostgREST `or` filter.
 * Step 1 escapes the LIKE wildcards and the backslash (so % and _ match as plain characters).
 * Step 2 escapes the backslash and the quote for the quoted value, so a comma, bracket or quote stays inside it.
 * Returns null when there is nothing left to search for.
 */
export function likeContains(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  const pattern = t.replace(/[\\%_]/g, (m) => '\\' + m);
  const quoted = pattern.replace(/[\\"]/g, (m) => '\\' + m);
  return `"%${quoted}%"`;
}
