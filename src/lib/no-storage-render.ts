// Order 0620: prices on the no-storage build come from the database on each render, with no data cache in between.
//
// Why: on that build the data cache (unstable_cache, and the Supabase fetch cache) keeps a read until its window passes, and
// then tries a background refresh through the revalidation queue. That queue is OpenNext's dummy on the no-storage build and
// always fails, so the stored price is served again and again in that Worker and never refreshed (measured locally, t2-r59).
// The edge copy (worker/edge-cache.ts) and a one-hour in-memory copy (memoryWindow below, added 12 Dec 2026 to cut database
// egress) are the only caches on that build: a price is then at most the edge copy time plus one hour, which is what the
// bound needs.
//
// The current production build is unchanged: storedCache() there is unstable_cache with the same arguments.
import { unstable_cache } from 'next/cache';
import { unstable_noStore } from 'next/cache';
import { NO_STORAGE_BUILD, NO_STORAGE_PRICE_MEMORY_SECONDS } from './price-freshness';
import { copyName, sharedCopy } from './shared-copy';

/** Renders the page on each request on the no-storage build (the edge copy is the only cache). A no-op elsewhere. */
export function renderPerRequestOnNoStorageBuild(): void {
  if (NO_STORAGE_BUILD) unstable_noStore();
}

/**
 * Wraps a read. On the no-storage build the result is kept in memory for the read's window, at most one hour (memoryWindow).
 * Elsewhere it is unstable_cache with the given keys and options, exactly as before.
 */
export function storedCache<A extends unknown[], R>(
  fn: (...args: A) => Promise<R>,
  keyParts: string[],
  options: { revalidate: number; tags?: string[] },
  lifeFor?: (value: R) => number,
): (...args: A) => Promise<R> {
  if (NO_STORAGE_BUILD) return memoryWindow(sharedLayer(fn, keyParts, options.revalidate, lifeFor), keyParts, options.revalidate, Date.now, (v) => isNotFound(v, lifeFor));
  return unstable_cache(fn, keyParts, options);
}

/**
 * The shared copy layer under the memory window (24 Dec 2026): KV, shared by every location, kept across releases. A copy
 * lives for `revalidate` seconds (or what `lifeFor` gives for the result, such as one hour for a not-found answer). An empty
 * or missing result is returned but not stored.
 */
function sharedLayer<A extends unknown[], R>(
  fn: (...args: A) => Promise<R>,
  keyParts: string[],
  revalidate: number,
  lifeFor?: (value: R) => number,
): (...args: A) => Promise<R> {
  return async (...args: A): Promise<R> => {
    const name = await copyName(keyParts, args);
    return sharedCopy<R>(name, revalidate, async () => {
      const value = await fn(...args); // a thrown read is not stored
      return { value, storable: isStorable(value), life: lifeFor ? lifeFor(value) : undefined };
    });
  };
}

function isStorable(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  return !(Array.isArray(value) && value.length === 0);
}

/**
 * The no-storage build's only data cache: a copy kept in this Worker's memory, never longer than
 * NO_STORAGE_PRICE_MEMORY_SECONDS (one hour), the in-memory window the price bound already allows (price-freshness.ts:
 * 1 h edge copy + 1 h in memory + 24 h scrape = 26 h, under 48 h). It needs no refresh queue: an expired copy is simply read
 * again on the next request. A window of 0 keeps nothing (reads that must be fresh on each render). A failed read is never
 * kept, so an error is retried on the next request rather than served for an hour (G14). Only finished values are kept, never
 * a running read: Workers do not let one request wait on another request's I/O. The number of copies is capped; the oldest
 * goes first.
 */
export const MEMORY_WINDOW_MAX_ENTRIES = 400;
/** A real "not found" answer is kept in memory for at most this long (5 minutes). */
export const NOT_FOUND_MEMORY_SECONDS = 300;

/** A not-found answer: null, or a result the page gives a zero life (its lifeFor returns 0). */
function isNotFound<R>(value: R, lifeFor?: (value: R) => number): boolean {
  if (value === null || value === undefined) return true;
  return lifeFor ? lifeFor(value) === 0 : false;
}
type MemoryEntry = { until: number; value: unknown };
const memory = new Map<string, MemoryEntry>();

export function memoryWindow<A extends unknown[], R>(
  fn: (...args: A) => Promise<R>,
  keyParts: string[],
  revalidateSeconds: number,
  now: () => number = Date.now,
  notFound?: (value: R) => boolean,
): (...args: A) => Promise<R> {
  const windowMs = Math.min(Math.max(revalidateSeconds, 0), NO_STORAGE_PRICE_MEMORY_SECONDS) * 1000;
  if (windowMs === 0) return fn;
  // A real "not found" is kept for at most NOT_FOUND_MEMORY_SECONDS, so a new page shows quickly.
  const notFoundMs = Math.min(windowMs, NOT_FOUND_MEMORY_SECONDS * 1000);
  return async (...args: A): Promise<R> => {
    const key = JSON.stringify([keyParts, args]);
    const hit = memory.get(key);
    if (hit && hit.until > now()) return hit.value as R;
    if (hit) memory.delete(key);
    const value = await fn(...args); // a thrown read is not kept
    const life = notFound?.(value) ? notFoundMs : windowMs;
    memory.set(key, { until: now() + life, value });
    while (memory.size > MEMORY_WINDOW_MAX_ENTRIES) memory.delete(memory.keys().next().value as string);
    return value;
  };
}

/** Test hook: empties the in-memory copies. */
export function clearMemoryWindow(): void {
  memory.clear();
}

/**
 * Order 0710: generateStaticParams for a route. On the no-storage build it returns one probe param and nothing else, so no
 * page is prerendered (build-time data is never served) and the build marks the route dynamic. Elsewhere: the real list.
 */
export function staticParamsForBuild<T>(real: T[], probe: T): T[] {
  return NO_STORAGE_BUILD ? [probe] : real;
}
