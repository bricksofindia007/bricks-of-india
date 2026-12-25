/**
 * The visitor's search text as one quoted LIKE pattern for a PostgREST `or` filter.
 * Commas, brackets and quotes stay inside the value; % and _ are matched as plain characters.
 * Returns null when there is nothing left to search for.
 */
export function likeContains(text: string): string | null {
  const t = text.trim();
  if (!t) return null;
  const escaped = t.replace(/[\\%_]/g, (m) => '\\' + m).replace(/"/g, '\\"');
  return `"%${escaped}%"`;
}
