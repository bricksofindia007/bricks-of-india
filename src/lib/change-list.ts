// The change list (24 Dec 2026): what changed in the last 8 days, read from the database once an hour and shared through KV.
//
// A stored copy older than the change time of its item counts as expired, so an edited set or review shows within the hour,
// and an untouched one is served from its copy. If the list cannot be read, a copy counts for at most 24 hours (see
// lifeCapWhenUnknown). News has no change time of its own: its pages keep a 24-hour copy, cleared by the admin publish and
// edit actions (publish-clear.ts); the news items still mark the sets they name here, so a set page's coverage follows them.
import { createServerClient } from '@/lib/supabase';
import { memoryWindow } from '@/lib/no-storage-render';
import { sharedCopy, sharedCopyStamped, copyName, type CopyOptions } from '@/lib/shared-copy';
import { readAllRows } from '@/lib/kv-list-cache';
import { storedCache } from '@/lib/no-storage-render';
import { NO_STORAGE_BUILD } from '@/lib/price-freshness';

export const CHANGE_WINDOW_MS = 8 * 24 * 3600 * 1000;
/** The list is read at most once an hour (shared copy), and kept in this Worker's memory for the same hour. */
export const CHANGE_LIST_SECONDS = 3600;
/** A copy whose list could not be read counts for at most this long (seconds). */
export const CHANGE_UNKNOWN_LIFE_CAP_SECONDS = 24 * 3600;

/** Above this many changed sets the list names only the newest CHANGE_LIST_NAMED_SETS of them (30 Nov had ~23,000). */
export const CHANGE_LIST_MAX_SETS = 3000;
/** How many of the newest changed sets are named when there are too many. */
export const CHANGE_LIST_NAMED_SETS = 1000;
/** The key of the "all sets changed at" time inside a change list. */
export const ALL_SETS_KEY = '*sets';

export const changeKey = {
  set: (setNumber: string) => `set:${setNumber}`,
  review: (slug: string) => `review:${slug}`,
  guide: (slug: string) => `guide:${slug}`,
  news: (slug: string) => `news:${slug}`,
};

/** The change times, and the time the rows were read from the database (readAt, ms). A list without readAt never renews a copy. */
export type ChangeList = { changes: Record<string, number>; readAt?: number };

export type ChangeRows = {
  /** The set rows changed in the window: the newest CHANGE_LIST_NAMED_SETS when there are too many. */
  sets: { set_number: string; updated_at: string }[];
  /**
   * When there are too many: the OLDEST time of the named sets. Every set not named changed at or before this time, so a copy read
   * after it is still current for them; a set changed later is named.
   */
  setsAllAt?: string | null;
  reviews: { slug: string; set_id: string | null; updated_at: string; published_at: string | null }[];
  setIds: { id: string; set_number: string }[];
  news: { slug: string; set_number: string | null; published_at: string | null; content?: string | null }[];
  guides: { slug: string; updated_at: string | null; content: string | null }[];
};

const SET_LINK = /\/sets\/(\d[\w-]*)/g;

/** The set numbers named by a text's links to set pages (e.g. "/sets/76337-name"). */
export function setNumbersLinkedIn(text: string | null | undefined): string[] {
  const out = new Set<string>();
  for (const m of (text ?? '').matchAll(SET_LINK)) {
    const n = m[1].split('-')[0];
    if (n) out.add(n);
  }
  return [...out];
}

/** Pure: the change times (ms) of every item changed in the window, from already-read rows. */
export function changesFrom(rows: ChangeRows, now: number): ChangeList {
  const since = now - CHANGE_WINDOW_MS;
  const changes: Record<string, number> = {};
  const mark = (key: string, t: number) => { if (t >= since && t > (changes[key] ?? 0)) changes[key] = t; };
  const ms = (s: string | null | undefined) => (s ? Date.parse(s) : 0);

  for (const s of rows.sets) mark(changeKey.set(s.set_number), ms(s.updated_at));
  if (rows.setsAllAt) mark(ALL_SETS_KEY, ms(rows.setsAllAt));

  const numberById = new Map(rows.setIds.map((r) => [r.id, r.set_number]));
  for (const r of rows.reviews) {
    const t = Math.max(ms(r.updated_at), ms(r.published_at));
    mark(changeKey.review(r.slug), t);
    const n = r.set_id ? numberById.get(r.set_id) : undefined;
    if (n) mark(changeKey.set(n), t);
  }
  for (const n of rows.news) {
    const t = ms(n.published_at);
    mark(changeKey.news(n.slug), t);
    const linked = new Set([...(n.set_number ? [n.set_number] : []), ...setNumbersLinkedIn(n.content)]);
    for (const s of linked) mark(changeKey.set(s), t);
  }
  for (const g of rows.guides) {
    const t = ms(g.updated_at);
    mark(changeKey.guide(g.slug), t);
    for (const s of setNumbersLinkedIn(g.content)) mark(changeKey.set(s), t);
  }
  return { changes, readAt: now };
}

/** Reads the rows the change list needs, every row of each (paged, 1,000 at a time). Throws on a read error (nothing partial). */
export async function loadChangeRows(now: number): Promise<ChangeRows> {
  const sb = createServerClient();
  const since = new Date(now - CHANGE_WINDOW_MS).toISOString();
  // Ask for the count first (a head request, no rows). Above the limit, read one row (the newest) instead of every changed set.
  const { count, error: countError } = await sb.from('sets').select('set_number', { count: 'exact', head: true }).gte('updated_at', since);
  if (countError) throw new Error(countError.message); // a failed count throws, like the other reads: nothing partial
  let sets: ChangeRows['sets'] = [];
  let setsAllAt: string | null = null;
  if ((count ?? 0) > CHANGE_LIST_MAX_SETS) {
    // The newest changed sets, named; the oldest of them is the "all sets changed at" time (see setsAllAt).
    const { data, error } = await sb.from('sets').select('set_number, updated_at').gte('updated_at', since)
      .order('updated_at', { ascending: false }).limit(CHANGE_LIST_NAMED_SETS);
    if (error) throw new Error(error.message);
    sets = (data ?? []) as ChangeRows['sets'];
    const times = sets.map((s) => Date.parse(s.updated_at)).filter((t) => Number.isFinite(t));
    setsAllAt = times.length ? new Date(Math.min(...times)).toISOString() : null;
  } else {
    sets = await readAllRows<ChangeRows['sets'][number]>((from, to) =>
      sb.from('sets').select('set_number, updated_at').gte('updated_at', since).order('set_number').range(from, to));
  }
  const reviews = await readAllRows<ChangeRows['reviews'][number]>((from, to) =>
    sb.from('reviews').select('slug, set_id, updated_at, published_at').or(`updated_at.gte.${since},published_at.gte.${since}`).order('slug').range(from, to));
  const news = await readAllRows<ChangeRows['news'][number]>((from, to) =>
    sb.from('news_articles').select('slug, set_number, published_at, content').gte('published_at', since).order('slug').range(from, to));
  const guides = await readAllRows<ChangeRows['guides'][number]>((from, to) =>
    sb.from('guides').select('slug, updated_at, content').gte('updated_at', since).order('slug').range(from, to));
  const ids = [...new Set(reviews.map((r) => r.set_id).filter((x): x is string => Boolean(x)))];
  const setIds: ChangeRows['setIds'] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const chunk = ids.slice(i, i + 150);
    setIds.push(...await readAllRows<ChangeRows['setIds'][number]>((from, to) =>
      sb.from('sets').select('id, set_number').in('id', chunk).order('id').range(from, to)));
  }
  return { sets, setsAllAt, reviews, setIds, news, guides };
}

async function loadChangeList(now: number): Promise<ChangeList> {
  return changesFrom(await loadChangeRows(now), now);
}

// Once an hour per Worker (memory), and once an hour across locations (shared copy). A failed read throws and is not kept.
const memoChangeList = memoryWindow(
  () => sharedCopy<ChangeList>('change-list', CHANGE_LIST_SECONDS, async () => ({ value: await loadChangeList(Date.now()), storable: true })),
  ['change-list'],
  CHANGE_LIST_SECONDS,
);

/** The change list, or null when it cannot be read (the caller then caps each copy at 24 hours). */
export async function readChangeList(): Promise<ChangeList | null> {
  try {
    return await memoChangeList();
  } catch (e) {
    console.warn(`[change-list] not read (${(e as Error).message}); copies capped at 24 h`);
    return null;
  }
}

/**
 * The freshness check for one item: a copy read at `readAt` is current while no change to the item came after it.
 * With no list, the caller passes lifeCap = CHANGE_UNKNOWN_LIFE_CAP_SECONDS instead.
 */
export function currentFor(list: ChangeList | null, key: string): (readAt: number) => boolean {
  if (!list) return () => true;
  const changed = changedAt(list, key);
  return (readAt) => readAt >= changed;
}

/** The last change time of an item; a set also counts the "all sets changed at" time. */
function changedAt(list: ChangeList, key: string): number {
  const own = list.changes[key] ?? 0;
  return key.startsWith('set:') ? Math.max(own, list.changes[ALL_SETS_KEY] ?? 0) : own;
}

/**
 * The copy checks for one item (24 Dec 2026): a copy read before the item's last change is stale, and with no list (it could not
 * be read) a copy counts for at most 24 hours, applied when the copy is read.
 */
export function copyChecksFor(list: ChangeList | null, key: string): CopyOptions {
  if (!list) return { lifeCap: CHANGE_UNKNOWN_LIFE_CAP_SECONDS };
  const changed = changedAt(list, key);
  // Renewal is allowed only with a list that says when it was read; an older list (no readAt) keeps the 24-hour cap and no renewal.
  return list.readAt === undefined
    ? { isCurrent: (readAt) => readAt >= changed }
    : { isCurrent: (readAt) => readAt >= changed, renewable: true, renewAt: list.readAt };
}

/**
 * A cached read for one address (review or guide pages): on the no-storage build the copy is kept per address and checked
 * against the change list for that address (an edited review shows after the next hourly list). Elsewhere it is storedCache.
 */
export function changeCheckedCache<A extends unknown[], R>(
  fn: (...args: A) => Promise<R>,
  keyParts: string[],
  options: { revalidate: number },
  itemKey: (...args: A) => string,
  lifeFor?: (value: R) => number,
): (...args: A) => Promise<R> {
  if (!NO_STORAGE_BUILD) return storedCache(fn, keyParts, options, lifeFor);
  const checked = async (...args: A): Promise<R> => {
    const name = await copyName(keyParts, args);
    const list = await readChangeList();
    const life = lifeFor ? undefined : options.revalidate;
    const { value } = await sharedCopyStamped<R>(name, options.revalidate, async () => {
      const value = await fn(...args); // a thrown read is not stored
      const storable = value !== null && value !== undefined;
      return { value, storable, life: lifeFor ? lifeFor(value) : life };
    }, copyChecksFor(list, itemKey(...args)));
    return value;
  };
  return memoryWindow(checked, keyParts, options.revalidate, Date.now, (v) => v === null || v === undefined);
}
