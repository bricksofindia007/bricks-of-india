// The sets the compare page shows (24 Dec 2026). A visitor's words and filters are matched in memory against one shared list of
// the catalogue's names, themes and years (one copy for 24 hours, ~1,500 short rows), so a search reads no database rows. The
// rows of the sets on the page are read by set number, one copy per set number; a set number that does not exist is kept in
// this Worker's memory only (5 minutes), so a made-up number cannot fill the store. A failed read throws.
import { createServerClient } from '@/lib/supabase';
import { storedCache } from '@/lib/no-storage-render';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
import { readAllRows } from '@/lib/kv-list-cache';

export type SetSearchRow = { id: string; set_number: string; name: string; theme: string; year: number | null };

/** Every set's search fields, read a page at a time: one shared copy for 24 hours. */
export const loadSetSearchList = storedCache(async (): Promise<SetSearchRow[]> => {
  const supabase = createServerClient();
  return readAllRows<SetSearchRow>((from, to) =>
    supabase.from('sets').select('id, set_number, name, theme, year').order('set_number', { ascending: true }).range(from, to));
}, ['compare_set_list'], { revalidate: ARTICLE_COPY_SECONDS });

/** One set row by its number, as the compare cards show it: one copy per set number (24 hours); a missing number is not stored. */
export const loadSetRowByNumber = storedCache(async (setNumber: string): Promise<any | null> => {
  const { data, error } = await createServerClient().from('sets').select('*').eq('set_number', setNumber).maybeSingle();
  if (error) throw new Error(error.message); // a failed read is never a "not found"
  return data ?? null;
}, ['compare_set_row'], { revalidate: ARTICLE_COPY_SECONDS }, (v) => (v ? ARTICLE_COPY_SECONDS : 0));

/** Case-insensitive substring, as the database's ilike with %text% did. */
const has = (value: string | null | undefined, text: string) => (value ?? '').toLowerCase().includes(text.toLowerCase());

/** The sets that match a text (name, theme or number) and a theme, newest year first then number. */
export function matchSets(list: SetSearchRow[], opts: { q?: string; theme?: string; numbers?: Set<string> }): SetSearchRow[] {
  return list
    .filter((r) => (!opts.numbers || opts.numbers.has(r.set_number)))
    .filter((r) => !opts.q || has(r.name, opts.q) || has(r.theme, opts.q) || has(r.set_number, opts.q))
    .filter((r) => !opts.theme || has(r.theme, opts.theme))
    .sort((a, b) => ((b.year ?? 0) - (a.year ?? 0)) || (a.set_number < b.set_number ? -1 : a.set_number > b.set_number ? 1 : 0));
}
