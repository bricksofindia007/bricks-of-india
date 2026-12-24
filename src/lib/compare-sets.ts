// The sets the compare page shows (24 Dec 2026). A visitor's words and filters are matched in memory against one shared list of
// every set's number, name and year, in display order (newest year, then number), with each theme name stored once. The catalogue
// is about 26,670 sets, so the list is about 2 MB and holds no internal ids. A request only filters the list: it never sorts it.
// The rows of the sets on the page are read by set number, one copy per set number; a set number that does not exist is kept in
// this Worker's memory only (5 minutes), so a made-up number cannot fill the store. A failed read throws.
import { createServerClient } from '@/lib/supabase';
import { storedCache } from '@/lib/no-storage-render';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
import { readAllRows } from '@/lib/kv-list-cache';

/** One set in the shared list. `y` is the year (0 when unknown); `t` is an index into `themes`. */
export type SearchRow = { n: string; nm: string; t: number; y: number };
export type SearchList = { themes: string[]; rows: SearchRow[] };
export type SetFields = { set_number: string; name: string; theme: string; year: number | null };

/** Builds the list from set rows: display order (newest year, then number), each theme name once. */
export function compactSearchList(input: SetFields[]): SearchList {
  const sorted = [...input].sort((a, b) => ((b.year ?? 0) - (a.year ?? 0)) || (a.set_number < b.set_number ? -1 : a.set_number > b.set_number ? 1 : 0));
  const themes: string[] = [];
  const index = new Map<string, number>();
  const rows: SearchRow[] = sorted.map((r) => {
    const theme = r.theme ?? '';
    let t = index.get(theme);
    if (t === undefined) { t = themes.length; themes.push(theme); index.set(theme, t); }
    return { n: r.set_number, nm: r.name ?? '', t, y: r.year ?? 0 };
  });
  return { themes, rows };
}

/** Every set's search fields, read a page at a time: one shared copy for 24 hours. (Key v2: the stored shape changed.) */
export const loadSetSearchList = storedCache(async (): Promise<SearchList> => {
  const supabase = createServerClient();
  const rows = await readAllRows<SetFields>((from, to) =>
    supabase.from('sets').select('set_number, name, theme, year').order('set_number', { ascending: true }).range(from, to));
  return compactSearchList(rows);
}, ['compare_set_list_v2'], { revalidate: ARTICLE_COPY_SECONDS });

/** One set row by its number, as the compare cards show it: one copy per set number (24 hours); a missing number is not stored. */
export const loadSetRowByNumber = storedCache(async (setNumber: string): Promise<any | null> => {
  const { data, error } = await createServerClient().from('sets').select('*').eq('set_number', setNumber).maybeSingle();
  if (error) throw new Error(error.message); // a failed read is never a "not found"
  return data ?? null;
}, ['compare_set_row'], { revalidate: ARTICLE_COPY_SECONDS }, (v) => (v ? ARTICLE_COPY_SECONDS : 0));

/** Case-insensitive substring, as the database's ilike with %text% did. */
const has = (value: string | null | undefined, text: string) => (value ?? '').toLowerCase().includes(text.toLowerCase());

/**
 * The sets that match a text (name, theme or number), a theme and an optional set of numbers, in the list's own order (newest
 * year first, then number). Each theme name is tested once, so a request is one pass over the rows and no sort.
 */
export function matchSets(list: SearchList, opts: { q?: string; theme?: string; numbers?: Set<string> }): SearchRow[] {
  const q = opts.q;
  const theme = opts.theme;
  const themeQ = q ? list.themes.map((th) => has(th, q)) : null;
  const themeOk = theme ? list.themes.map((th) => has(th, theme)) : null;
  const out: SearchRow[] = [];
  for (const r of list.rows) {
    if (opts.numbers && !opts.numbers.has(r.n)) continue;
    if (q && !(has(r.nm, q) || (themeQ as boolean[])[r.t] || has(r.n, q))) continue;
    if (themeOk && !themeOk[r.t]) continue;
    out.push(r);
  }
  return out;
}
