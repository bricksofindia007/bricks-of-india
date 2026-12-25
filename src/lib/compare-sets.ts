// The sets the compare page shows (24 Dec 2026). A visitor's words and filters are matched in memory against one shared list of
// every set's number, name and year, in display order (newest year, then number), with each theme name stored once. The catalogue
// is about 26,670 sets, so the list is about 2 MB and holds no internal ids. A request only filters the list: it never sorts it.
// The rows of the sets on the page are read by set number, one copy per set number; a set number that does not exist is kept in
// this Worker's memory only (5 minutes), so a made-up number cannot fill the store. A failed read throws.
import { createServerClient } from '@/lib/supabase';
import { storedCache } from '@/lib/no-storage-render';
import { ARTICLE_COPY_SECONDS, copyName, sharedCopyStampedWith, type CopyKv, type CopyLoad } from '@/lib/shared-copy';
import { cachedValueRenewable, readAllRows, siteKv } from '@/lib/kv-list-cache';
import { NO_STORAGE_BUILD } from '@/lib/price-freshness';
import { changeKey, copyChecksFor, readChangeList } from '@/lib/change-list';

/** The life of a compare set row: the set facts' life. */
const SET_ROW_LIFE_SECONDS = 7 * 24 * 3600;
import { inStockPriceRows } from '@/lib/price-index';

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
const loadSetSearchListFull = async (): Promise<SearchList> => {
  const supabase = createServerClient();
  const rows = await readAllRows<SetFields>((from, to) =>
    supabase.from('sets').select('set_number, name, theme, year').order('set_number', { ascending: true }).range(from, to), undefined, 5);
  return compactSearchList(rows);
};
const loadSetSearchListCached = storedCache(loadSetSearchListFull, ['compare_set_list_v2'], { revalidate: ARTICLE_COPY_SECONDS });

/**
 * The fingerprint of the sets: the row count and the newest change time, read before the full read. Unchanged, the
 * stored list is renewed instead of read again (a 4-day cap, see cachedValueRenewable). A failed read throws.
 */
async function setsFingerprint(): Promise<string> {
  const supabase = createServerClient();
  const { count, error } = await supabase.from('sets').select('set_number', { count: 'exact', head: true });
  if (error) throw new Error(`compare list: sets count failed: ${error.message}`);
  const { data, error: newestError } = await supabase.from('sets').select('updated_at').order('updated_at', { ascending: false }).limit(1);
  if (newestError) throw new Error(`compare list: sets newest failed: ${newestError.message}`);
  return `${count ?? 0}:${(data?.[0] as { updated_at?: string } | undefined)?.updated_at ?? ''}`;
}

/** Every set's search fields: one shared copy for 24 hours, renewed while the sets are unchanged. */
export async function loadSetSearchList(): Promise<SearchList> {
  const kv = await siteKv();
  if (!kv) return loadSetSearchListCached();
  return cachedValueRenewable<SearchList>(kv, 'compare_set_list_v2', ARTICLE_COPY_SECONDS * 1000, setsFingerprint,
    async () => ({ value: await loadSetSearchListFull(), storable: true }));
}

/** The fields a compare card shows (SetCard). No price here: prices stay in the shared price list with its own clock. */
export const CARD_FIELDS = 'id, set_number, name, theme, year, pieces, image_url, age_range, lego_mrp_inr, mrp_verified';
export type CardRow = {
  id: string; set_number: string; name: string; theme: string; year: number | null; pieces: number | null;
  image_url: string | null; age_range: string | null; lego_mrp_inr: number | null; mrp_verified: boolean | null;
};

/** The card rows of the given set numbers, in one query per 1,000 rows (not one query per set). */
/** Set numbers per request: a long list in one address can be refused by the server, so the numbers go in groups. */
export const CARD_GROUP_SIZE = 200;

/** Splits the numbers into groups of at most `size`, keeping their order. Nothing is dropped. */
export function groupsOf<T>(items: T[], size: number = CARD_GROUP_SIZE): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Reads every group side by side and joins the results in group order. A failed group fails the whole read. */
export async function readGroupsSideBySide<T>(groups: T[][], readGroup: (group: T[]) => Promise<CardRow[]>): Promise<CardRow[]> {
  const parts = await Promise.all(groups.map((g) => readGroup(g)));
  return parts.flat();
}

async function readCardRows(numbers: string[]): Promise<CardRow[]> {
  if (numbers.length === 0) return [];
  const supabase = createServerClient();
  return readGroupsSideBySide(groupsOf(numbers), (group) => readAllRows<CardRow>((from, to) =>
    supabase.from('sets').select(CARD_FIELDS).in('set_number', group).order('set_number', { ascending: true }).range(from, to)));
}

/** One shared copy (24 hours) of the card rows of every set that has an in-stock shop price: read once, not per set. */
export const loadPricedCardRows = storedCache(async (): Promise<CardRow[]> => {
  const numbers = [...new Set((await inStockPriceRows()).map((r) => r.set_id as string))];
  return readCardRows(numbers);
}, ['compare_priced_cards_v1'], { revalidate: ARTICLE_COPY_SECONDS });

/** Card rows of the sets without a shop price on a page: one query for the whole page, cached per list of numbers (24 hours). */
export const loadCardRowsByNumber = storedCache(async (numbers: string[]): Promise<CardRow[]> => readCardRows(numbers),
  ['compare_cards_by_number_v1'], { revalidate: ARTICLE_COPY_SECONDS });

/** The card rows for these set numbers, in the same order (sets that do not exist are left out). */
export async function loadCardsFor(numbers: string[]): Promise<CardRow[]> {
  if (numbers.length === 0) return [];
  const priced = new Map((await loadPricedCardRows()).map((r) => [r.set_number, r] as const));
  const missing = numbers.filter((n) => !priced.has(n));
  const extra = missing.length ? await loadCardRowsByNumber(missing) : [];
  const all = new Map([...priced, ...extra.map((r) => [r.set_number, r] as const)]);
  return numbers.map((n) => all.get(n)).filter((x): x is CardRow => x != null);
}

/** The compare row of one set: a read the database answers (a failed read throws, a missing set is null). */
async function loadSetRow(setNumber: string): Promise<CopyLoad<any | null>> {
  const { data, error } = await createServerClient().from('sets').select('*').eq('set_number', setNumber).maybeSingle();
  if (error) throw new Error(error.message); // a failed read is never a "not found"
  return { value: data ?? null, storable: Boolean(data), life: SET_ROW_LIFE_SECONDS };
}

/** The same read on builds without storage: kept by the 24-hour cache as before. */
const setRowFromDb = storedCache(async (setNumber: string): Promise<any | null> => (await loadSetRow(setNumber)).value,
  ['compare_set_row'], { revalidate: ARTICLE_COPY_SECONDS }, (v) => (v ? ARTICLE_COPY_SECONDS : 0));

/**
 * One set row by its number, as the compare cards show it. On the no-storage build it is one copy per set number, with the set
 * facts' life, change list and renewal; a missing set is not stored.
 */
export async function loadSetRowByNumber(setNumber: string): Promise<any | null> {
  if (!NO_STORAGE_BUILD) return setRowFromDb(setNumber);
  const changes = await readChangeList();
  const name = await copyName(['compare_set_row'], [setNumber]);
  const { value } = await sharedCopyStampedWith<any | null>(await siteKv() as CopyKv | null, name, SET_ROW_LIFE_SECONDS,
    () => loadSetRow(setNumber), Date.now(), copyChecksFor(changes, changeKey.set(setNumber)));
  return value;
}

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
