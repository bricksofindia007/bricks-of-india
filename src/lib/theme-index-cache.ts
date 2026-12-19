// One shared copy per theme of the theme index (its sets and their lowest in-stock prices), in the BOI_SNAPSHOTS KV
// namespace (CF-28, 19 Dec 2026). The same pattern as kv-list-cache.ts, for one object per theme instead of one list.
//
// Why: each theme page render that misses the edge cache re-read every set and every store price of the theme from the
// database (src/lib/theme-index.ts). One shared copy per theme is read from KV instead, refreshed from the database when it
// is older than 6 hours.
//
// Behaviour (G14: degrade to the database, never to wrong data):
//  - a fresh copy is returned without a database read;
//  - a stale copy is never returned: the database is read, and the copy is replaced;
//  - a KV read that fails, or a value that is not the expected shape, is treated as a miss;
//  - a KV write that fails is logged and the index is still returned;
//  - a database error throws, nothing is stored, and the caller sees the same error as before;
//  - an index is stored only when it was read in full (the loader throws on any page error);
//  - a copy larger than KV_LIST_MAX_VALUE_BYTES is not stored (the database is read every time for that theme).
//
// Budget (G2): per theme, one KV read per render that asks for it, and one KV write per refresh (at most four a day per
// theme). The database reads that the copy replaces: the theme's set pages and price pages, once per refresh instead of
// once per render.
import { HOUR_MS, KV_LIST_MAX_VALUE_BYTES, siteKv, type KvLike } from '@/lib/kv-list-cache';
import type { ThemeIndex } from '@/lib/theme-index';

/** Refresh clock for a theme's copy: six hours (decision for CF-28 release 5 part 1, D-2026-12-19-01). */
export const THEME_INDEX_MAX_AGE_MS = 6 * HOUR_MS;

export function themeIndexKey(slug: string): string {
  return `site:theme-index:v1:${slug}`;
}

type Stored = { at: number; index: ThemeIndex };

function isStored(v: unknown): v is Stored {
  if (!v || typeof v !== 'object') return false;
  const s = v as { at?: unknown; index?: unknown };
  if (typeof s.at !== 'number' || !s.index || typeof s.index !== 'object') return false;
  const idx = s.index as { rows?: unknown; bestPrice?: unknown };
  return Array.isArray(idx.rows) && !!idx.bestPrice && typeof idx.bestPrice === 'object';
}

/**
 * The cache logic, with the KV namespace and the clock passed in (so it can be tested). `kv` null means no namespace on
 * this build: every call reads the database.
 */
export async function cachedThemeIndexWith(
  kv: KvLike | null,
  slug: string,
  maxAgeMs: number,
  load: () => Promise<ThemeIndex>,
  now: number = Date.now(),
): Promise<ThemeIndex> {
  const key = themeIndexKey(slug);
  if (kv) {
    try {
      const hit = await kv.get(key, 'json');
      if (isStored(hit) && now - hit.at >= 0 && now - hit.at < maxAgeMs) return hit.index;
    } catch (e) {
      console.warn(`[theme-index-cache] ${slug}: KV read failed, reading the database (${(e as Error).message})`);
    }
  }
  // Throws on a database error: nothing is stored, and the caller sees the error it always saw.
  const index = await load();
  if (kv) {
    try {
      const body = JSON.stringify({ at: now, index } satisfies Stored);
      if (body.length <= KV_LIST_MAX_VALUE_BYTES) await kv.put(key, body);
      else console.warn(`[theme-index-cache] ${slug}: copy too large to store (${body.length} bytes); read from the database`);
    } catch (e) {
      console.warn(`[theme-index-cache] ${slug}: KV write failed (${(e as Error).message})`);
    }
  }
  return index;
}

/** The cache for one theme, using the site's KV namespace. */
export async function cachedThemeIndex(slug: string, load: () => Promise<ThemeIndex>): Promise<ThemeIndex> {
  return cachedThemeIndexWith(await siteKv(), slug, THEME_INDEX_MAX_AGE_MS, load);
}
