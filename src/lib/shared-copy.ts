// The shared copy store for public pages (permanent traffic fix, 24 Dec 2026).
//
// On the no-storage build a public read is held in three layers, in this order: this Worker's memory (at most one hour),
// then the site's KV namespace (BOI_SNAPSHOTS, shared by every location and kept across releases), then the database.
// A copy is kept with its own life; a KV entry expires a little after that life, so an old copy disappears by itself.
//
// Rules (G14: degrade to the database, never to wrong data):
//  - a copy is returned only while it is younger than its life;
//  - a failed read throws and nothing is stored; a read whose result is not storable (empty, or null where that is not an
//    answer) is returned but not stored;
//  - a KV read or write that fails falls back to the database and is logged;
//  - every key carries the format version, so a new shape never reads an old copy;
//  - a private read (account, admin, sign-in, write) never goes through this module.
import { siteKv, type KvLike } from '@/lib/kv-list-cache';

/** Bump when the stored shape changes: old keys are then never read. */
export const COPY_FORMAT_VERSION = 'v1';
/** The longest life a copy may have (set facts are the longest: 7 days). */
export const COPY_MAX_LIFE_SECONDS = 7 * 24 * 3600;
/** KV keeps an entry this much longer than its life, so an expired copy is removed by the store. */
export const COPY_EXPIRY_MARGIN_SECONDS = 3600;
/** KV's minimum expiry. */
const KV_MIN_TTL_SECONDS = 60;

/** The KV operations this module uses (get, put and delete; delete is used by the clearing script). */
export type CopyKv = Omit<KvLike, 'put'> & {
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete?(key: string): Promise<void>;
};

export type CopyLoad<T> = { value: T; storable: boolean; life?: number };

type Stored<T> = { at: number; life: number; value: T };

export function copyKeyFor(name: string): string {
  return `site:copy:${COPY_FORMAT_VERSION}:${name}`;
}

function clampLife(seconds: number): number {
  return Math.min(Math.max(Math.floor(seconds), 0), COPY_MAX_LIFE_SECONDS);
}

function isStored<T>(v: unknown): v is Stored<T> {
  if (!v || typeof v !== 'object') return false;
  const s = v as Stored<T>;
  return typeof s.at === 'number' && typeof s.life === 'number' && 'value' in s;
}

/**
 * Reads one copy, or loads it. `kv` null means this build has no KV namespace: every call loads.
 * `lifeSeconds` is the life to use when the load does not give its own (`life` in the load result).
 */
export async function sharedCopyWith<T>(
  kv: CopyKv | null,
  name: string,
  lifeSeconds: number,
  load: () => Promise<CopyLoad<T>>,
  now: number = Date.now(),
): Promise<T> {
  const life = clampLife(lifeSeconds);
  if (life === 0) return (await load()).value;
  const key = copyKeyFor(name);
  if (kv) {
    try {
      const hit = await kv.get(key, 'json');
      if (isStored<T>(hit) && now - hit.at >= 0 && now - hit.at < hit.life * 1000) return hit.value;
    } catch (e) {
      console.warn(`[copy] ${name}: KV read failed, loading (${(e as Error).message})`);
    }
  }
  // Throws on a read error: nothing is stored, and the caller sees the error it always saw.
  const loaded = await load();
  const storedLife = clampLife(loaded.life ?? life);
  if (kv && loaded.storable && storedLife > 0) {
    try {
      const body = JSON.stringify({ at: now, life: storedLife, value: loaded.value } satisfies Stored<T>);
      const ttl = Math.max(storedLife + COPY_EXPIRY_MARGIN_SECONDS, KV_MIN_TTL_SECONDS);
      await kv.put(key, body, { expirationTtl: ttl });
    } catch (e) {
      console.warn(`[copy] ${name}: KV write failed (${(e as Error).message})`);
    }
  }
  return loaded.value;
}

/** A stable name for one read: its key parts and its arguments (hashed, so the key stays short). */
export async function copyName(keyParts: string[], args: unknown[]): Promise<string> {
  const raw = JSON.stringify([keyParts, args]);
  const data = new TextEncoder().encode(raw);
  const digest = await crypto.subtle.digest('SHA-256', data);
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${keyParts[0] ?? 'copy'}:${hex.slice(0, 40)}`;
}

/** The shared copy of one read, using the site's KV namespace. */
export async function sharedCopy<T>(name: string, lifeSeconds: number, load: () => Promise<CopyLoad<T>>): Promise<T> {
  return sharedCopyWith(await siteKv() as CopyKv | null, name, lifeSeconds, load);
}

/**
 * Removes the named copies from KV (the clearing script calls this through the Cloudflare API; a Worker can call it here).
 * Returns the number removed. A failed delete is counted as not removed, and the error is returned to the caller.
 */
export async function clearCopies(kv: CopyKv, names: string[]): Promise<number> {
  if (!kv.delete) throw new Error('KV namespace has no delete');
  let removed = 0;
  for (const name of names) {
    await kv.delete(copyKeyFor(name));
    removed += 1;
  }
  return removed;
}
