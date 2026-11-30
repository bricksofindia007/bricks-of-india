// The database filter for the public set search (api/sets/search). Pure: no database access here.
//
// The filter is a PostgREST or() string. A value in double quotes is read as plain text, so commas, parentheses,
// quotes, equals signs and dashes in what a visitor types reach the database unchanged. Inside double quotes only a
// backslash and a double quote need escaping, so the escaping is applied to those two characters and nothing else.

/** The value for one ilike condition: the visitor's text, quoted and escaped, with the search wildcards around it. */
export function quoteFilterValue(text: string): string {
  const escaped = text.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `"%${escaped}%"`;
}

/** The whole or() filter for a name or set-number search. */
export function setSearchFilter(text: string): string {
  const value = quoteFilterValue(text);
  return `name.ilike.${value},set_number.ilike.${value}`;
}
