// Shared copy of the big list reads, in the BOI_SNAPSHOTS KV namespace (CF-28, 15 Dec 2026).
//
// Why: each list page render used to read its whole list from the database, and the edge cache's misses (per location
// and per page variant) each repeated that read. One shared copy per list is read from KV instead, and is refreshed from
// the database when it is older than the list's own clock.
//
// Behaviour (G14: degrade to the database, never to wrong data):
//  - a fresh copy is returned without a database read;
//  - a stale copy is never returned: the database is read, and the copy is replaced;
//  - a KV read that fails, or a value that is not the expected shape, is treated as a miss;
//  - a KV write that fails is logged and the rows are still returned;
//  - a database error throws, nothing is stored, and the caller sees the same error as before;
//  - a list is stored only when it was read in full (readAllRows throws on any error, so a partial list is never stored);
//  - a copy larger than KV_LIST_MAX_VALUE_BYTES is not stored (the database is read every time for that list).
//
// Budget (G2): per list, one KV read per render that asks for it, and one KV write per refresh. Reads that the copy
// replaces: one database read of the whole list per refresh, instead of one per miss.

/** KV values are capped at 25 MiB; keep a margin. */
export const KV_LIST_MAX_VALUE_BYTES = 24 * 1024 * 1024;
/** PostgREST returns at most 1,000 rows a request. */
export const LIST_PAGE_SIZE = 1000;

import { PRICE_SHARED_COPY_HOURS } from '@/lib/price-freshness';

export const HOUR_MS = 60 * 60 * 1000;
/** Refresh clocks (CF-28). News and reviews: owner decision D-2026-12-07-01 (60 minutes). */
export const LIST_CLOCKS = {
  /** The default /sets order: no prices in it, so one day. */
  setsOrder: 24 * HOUR_MS,
  /** The home page's shared copy: reviews, news, guides, videos and counts, the same clock as /news and /reviews. */
  home: HOUR_MS,
  news: HOUR_MS,
  reviews: HOUR_MS,
  stores: 24 * HOUR_MS,
  /** The sitemap's set list. It carries no prices, so it keeps the sitemap's own daily cadence. */
  sitemapSets: 24 * HOUR_MS,
  /** Deals and the whole store price list: capped at 4 h by the 48-hour bound on a shown price (price-freshness.ts). */
  deals: PRICE_SHARED_COPY_HOURS * HOUR_MS,
  priceList: PRICE_SHARED_COPY_HOURS * HOUR_MS,
  /** The upcoming sets list: the table and the prices, read together. */
  upcomingSets: HOUR_MS,
  /** Price drops: the computed result, from the shared price list and the price history. */
  priceDrops: PRICE_SHARED_COPY_HOURS * HOUR_MS,
} as const;

/** The part of the KV namespace this module uses. */
export interface KvLike {
  get(key: string, type: 'json'): Promise<unknown>;
  put(key: string, value: string): Promise<void>;
}

/** One page of a PostgREST read: rows from `from` to `to` (inclusive). */
export type PagedQuery<T> = (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

export function listKey(name: string): string {
  return `site:list:v1:${name}`;
}

type Stored<T> = { at: number; rows: T[] };

function isStored<T>(v: unknown): v is Stored<T> {
  if (!v || typeof v !== 'object') return false;
  const s = v as Stored<T>;
  return typeof s.at === 'number' && Array.isArray(s.rows);
}

/**
 * The cache logic, with the KV namespace and the clock passed in (so it can be tested). `kv` null means no namespace
 * on this build: every call reads the database.
 */
export async function cachedListWith<T>(
  kv: KvLike | null,
  name: string,
  maxAgeMs: number,
  load: () => Promise<T[]>,
  now: number = Date.now(),
): Promise<T[]> {
  const key = listKey(name);
  if (kv) {
    try {
      const hit = await kv.get(key, 'json');
      if (isStored<T>(hit) && now - hit.at >= 0 && now - hit.at < maxAgeMs) return hit.rows;
    } catch (e) {
      console.warn(`[list-cache] ${name}: KV read failed, reading the database (${(e as Error).message})`);
    }
  }
  // Throws on a database error: nothing is stored, and the caller sees the error it always saw.
  const rows = await load();
  if (kv) {
    try {
      const body = JSON.stringify({ at: now, rows } satisfies Stored<T>);
      if (body.length <= KV_LIST_MAX_VALUE_BYTES) await kv.put(key, body);
      else console.warn(`[list-cache] ${name}: copy too large to store (${body.length} bytes); read from the database`);
    } catch (e) {
      console.warn(`[list-cache] ${name}: KV write failed (${(e as Error).message})`);
    }
  }
  return rows;
}

/** The site's KV namespace, or null when this build has none (local development, or a failed lookup). */
export async function siteKv(): Promise<KvLike | null> {
  try {
    const { getCloudflareContext } = await import('@opennextjs/cloudflare');
    const { env } = await getCloudflareContext({ async: true });
    const kv = (env as unknown as { BOI_SNAPSHOTS?: KvLike }).BOI_SNAPSHOTS;
    return kv ?? null;
  } catch (e) {
    // One warning, then the same as before: the copy is read from the database and not stored (24 Dec 2026).
    console.warn(`[kv] site store lookup failed, copies are not stored: ${(e as Error).message}`);
    return null;
  }
}

/** The cache for one list, using the site's KV namespace. */
export async function cachedList<T>(name: string, maxAgeMs: number, load: () => Promise<T[]>): Promise<T[]> {
  return cachedListWith(await siteKv(), name, maxAgeMs, load);
}

/**
 * Reads every row of a query, a page at a time. Throws on any error, so a partial list is never returned.
 * An empty first page returns []. A short page ends the read. `parallel` > 1 reads that many pages at once.
 */
export async function readAllRows<T>(query: PagedQuery<T>, pageSize: number = LIST_PAGE_SIZE, parallel: number = 1): Promise<T[]> {
  const out: T[] = [];
  if (parallel <= 1) {
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await query(from, from + pageSize - 1);
      if (error) throw new Error(error.message);
      const page = data ?? [];
      out.push(...page);
      if (page.length < pageSize) return out;
    }
  }
  // `parallel` pages side by side (the same pages in the same order; a page that fails fails the whole read).
  // A batch may ask for a few pages past the last one (empty answers, at most parallel - 1 requests).
  for (let first = 0; ; first += pageSize * parallel) {
    const batch = await Promise.all(
      Array.from({ length: parallel }, (_, i) => query(first + i * pageSize, first + (i + 1) * pageSize - 1)),
    );
    for (const { error } of batch) if (error) throw new Error(error.message);
    for (const { data } of batch) {
      const page = data ?? [];
      out.push(...page);
      if (page.length < pageSize) return out;
    }
  }
}

/**
 * One shared copy of an object (23 Dec 2026): the same rules as cachedListWith. `load` says whether its result may be
 * stored (`storable` false after a read error: nothing is stored, and the result is still returned for this render).
 */
export async function cachedValueWith<T>(
  kv: KvLike | null,
  name: string,
  maxAgeMs: number,
  load: () => Promise<{ value: T; storable: boolean }>,
  now: number = Date.now(),
): Promise<T> {
  const key = `site:value:v1:${name}`;
  if (kv) {
    try {
      const hit = await kv.get(key, 'json') as { at?: unknown; value?: unknown } | null;
      if (hit && typeof hit.at === 'number' && hit.value !== undefined && now - hit.at >= 0 && now - hit.at < maxAgeMs) {
        return hit.value as T;
      }
    } catch (e) {
      console.warn(`[value-cache] ${name}: KV read failed, loading (${(e as Error).message})`);
    }
  }
  const { value, storable } = await load();
  if (kv && storable) {
    try {
      const body = JSON.stringify({ at: now, value });
      if (body.length <= KV_LIST_MAX_VALUE_BYTES) await kv.put(key, body);
    } catch (e) {
      console.warn(`[value-cache] ${name}: KV write failed (${(e as Error).message})`);
    }
  }
  return value;
}

/** The shared copy of one object, using the site's KV namespace. */
/** A stored value is renewed without a full read only this long after its last full read (a 4-day cap): see cachedValueRenewable. */
export const RENEW_CAP_MS = 4 * 24 * HOUR_MS;

/**
 * A value kept in KV that is renewed, not re-read, while its fingerprint is unchanged. The fingerprint is a few cheap
 * reads (a row count and the newest change time per table), read BEFORE the full read and stored with the value, so the copy is
 * never stamped later than the data it holds. Renewal stops after RENEW_CAP_MS since the last full read: an edit to an older row
 * that moves neither count nor newest time is then read again within 4 days. A failed read throws; nothing partial is stored.
 */
export async function cachedValueRenewable<T>(
  kv: KvLike | null,
  name: string,
  maxAgeMs: number,
  fingerprint: () => Promise<string>,
  load: () => Promise<{ value: T; storable: boolean }>,
  now: number = Date.now(),
): Promise<T> {
  const key = `site:value:v1:${name}`;
  const stored = kv ? await kv.get(key, 'json').catch(() => null) as { at?: number; full?: number; fp?: string; value?: unknown } | null : null;
  if (stored && typeof stored.at === 'number' && stored.value !== undefined && now - stored.at >= 0 && now - stored.at < maxAgeMs) {
    return stored.value as T;
  }
  const fp = await fingerprint();
  if (kv && stored && stored.value !== undefined && stored.fp === fp && typeof stored.full === 'number'
      && now - stored.full < RENEW_CAP_MS && now - stored.full >= 0) {
    // Unchanged since the last full read: renew the copy (same value, same full-read time, new stamp).
    await kv.put(key, JSON.stringify({ at: now, full: stored.full, fp, value: stored.value })).catch(() => undefined);
    return stored.value as T;
  }
  const { value, storable } = await load();
  if (kv && storable) {
    const body = JSON.stringify({ at: now, full: now, fp, value });
    if (body.length <= KV_LIST_MAX_VALUE_BYTES) await kv.put(key, body).catch(() => undefined);
  }
  return value;
}

export async function cachedValue<T>(name: string, maxAgeMs: number, load: () => Promise<{ value: T; storable: boolean }>): Promise<T> {
  return cachedValueWith(await siteKv(), name, maxAgeMs, load);
}
