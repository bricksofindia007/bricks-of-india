// Paging and sorting for a theme page. The rules are the ones the theme grid used on the client (sort order, the
// two-query merge), moved to the server so every set in the theme is reachable, not just the first 200.
// The page reads ?page=N and ?sort=… the same way /sets does.
import { orderSets, SET_SORT_LABELS, type SetSort } from './set-sort';

export const THEME_PAGE_SIZE = 48;

// The same words as /sets, with "Oldest first" added. The path values stay as they were, so old addresses work;
// "discount" is the new one. The labels come from set-sort.ts, so every page says the same thing.
export const THEME_SORT_OPTIONS = [
  { value: 'discount', label: SET_SORT_LABELS.discount },
  { value: 'price-asc', label: SET_SORT_LABELS.price_asc },
  { value: 'price-desc', label: SET_SORT_LABELS.price_desc },
  { value: 'year-desc', label: SET_SORT_LABELS.newest },
  { value: 'pieces-desc', label: SET_SORT_LABELS.pieces },
  { value: 'year-asc', label: SET_SORT_LABELS.oldest },
] as const;

export type ThemeSort = (typeof THEME_SORT_OPTIONS)[number]['value'];

const SORT_VALUES = new Set<string>(THEME_SORT_OPTIONS.map((o) => o.value));

/** Unknown or missing sort values fall back to the default, Newest First. */
export function parseThemeSort(raw: string | undefined): ThemeSort {
  return raw && SORT_VALUES.has(raw) ? (raw as ThemeSort) : 'year-desc';
}

/** The page number as /sets reads it: below 1, or not a number, is page 1. */
export function parseThemePage(raw: string | undefined): number {
  return Math.max(1, parseInt(raw || '1', 10) || 1);
}

/** Number of pages for a total. An empty theme still has one (empty) page. */
export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / THEME_PAGE_SIZE));
}

export type ThemePageResolution =
  | { ok: true; page: number; pages: number; from: number; to: number }
  | { ok: false; pages: number };

/** The slice of the sorted list a page shows, or a refusal when the page is past the last one (a 404 on the page). */
export function resolveThemePage(total: number, rawPage: string | undefined): ThemePageResolution {
  const page = parseThemePage(rawPage);
  const pages = pageCount(total);
  if (page > pages) return { ok: false, pages };
  const from = (page - 1) * THEME_PAGE_SIZE;
  return { ok: true, page, pages, from, to: Math.min(total, from + THEME_PAGE_SIZE) };
}

type IndexRow = { set_number: string; year: number | null; pieces?: number | null };

/**
 * The two populations, merged as before: the rows matching the theme name first, then the rows mapped to the theme.
 * A set appears once, at its first occurrence. The result is ordered newest first.
 */
export function mergeThemeRows<T extends IndexRow>(byName: T[], mapped: T[]): T[] {
  const seen = new Set<string>();
  const merged = [...byName, ...mapped].filter((r) => (seen.has(r.set_number) ? false : (seen.add(r.set_number), true)));
  return merged.sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
}

const THEME_TO_SET_SORT: Record<ThemeSort, SetSort> = {
  discount: 'discount',
  'price-asc': 'price_asc',
  'price-desc': 'price_desc',
  'year-desc': 'newest',
  'year-asc': 'oldest',
  'pieces-desc': 'pieces',
};

/**
 * Sort the merged list by the shared rule (set-sort.ts): a set with no price comes last on every sort.
 * `bestPriceOf` is each set's shared price, `discountOf` its shared discount. Equal keys keep the shared tiebreak.
 */
export function sortThemeRows<T extends IndexRow>(
  rows: T[],
  sort: ThemeSort,
  bestPriceOf: (row: T) => number | null,
  discountOf: (row: T) => number | null = () => null,
  mrpOf: (row: T) => number | null = () => null,
): T[] {
  const keyed = rows.map((row) => ({
    row,
    set_number: row.set_number,
    year: row.year,
    pieces: row.pieces ?? null,
    price: bestPriceOf(row),
    discount: discountOf(row),
    mrp: mrpOf(row),
  }));
  return orderSets(keyed, THEME_TO_SET_SORT[sort]).map((k) => k.row);
}

/**
 * The address of a theme page, in path form. The default sort is /themes/<slug>/page/<n> (page 1 is /themes/<slug>);
 * any other sort is /themes/<slug>/sort/<sort>, with the same /page/<n> suffix for pages 2 and up.
 */
export function themeHref(slug: string, opts: { page?: number; sort?: ThemeSort } = {}): string {
  const page = opts.page && opts.page > 1 ? opts.page : 1;
  const base = opts.sort && opts.sort !== 'year-desc' ? `/themes/${slug}/sort/${opts.sort}` : `/themes/${slug}`;
  return page > 1 ? `${base}/page/${page}` : base;
}

/**
 * The canonical address of a page: the page number only, never the sort. Each page is its own canonical, so pages
 * 2 and up are not duplicates of page 1.
 */
export function canonicalThemePath(slug: string, page: number): string {
  return page > 1 ? `/themes/${slug}/page/${page}` : `/themes/${slug}`;
}

/**
 * Read every row a query matches, a thousand at a time (the database returns at most 1000 rows per request). A failed
 * read throws: the page must not show "no sets" when the read failed.
 */
export async function fetchAllRows<T>(
  run: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await run(offset, offset + 999);
    if (error) throw new Error('theme read failed');
    if (!data || data.length === 0) break;
    out.push(...data);
    if (data.length < 1000) break;
  }
  return out;
}

/** Whether a raw path segment is one of the theme sort options (the sorted routes answer only these). */
export function isThemeSort(raw: string): raw is ThemeSort {
  return SORT_VALUES.has(raw);
}
