// The shared copy store for public pages (permanent traffic fix, 24 Dec 2026).
//
// On the no-storage build a public read is held in three layers, in this order: this Worker's memory (at most one hour),
// then the site's KV namespace (BOI_SNAPSHOTS, shared by every location and kept across releases), then the database.
// A copy is kept with its own life; a KV entry expires a little after that life, so an old copy disappears by itself.
//
// Rules (G14: degrade to the database, never to wrong data):
//  - a copy is returned only while it is younger than its life, and while the caller's freshness check accepts it;
//  - a failed read throws and nothing is stored; a read whose result is not storable (empty, or not found) is returned but
//    not stored, so a made-up address cannot fill the store;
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

/** The KV operations this module uses (get, put and delete; delete is used when a publish clears copies). */
export type CopyKv = Omit<KvLike, 'put'> & {
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>;
  delete?(key: string): Promise<void>;
};

export type CopyLoad<T> = { value: T; storable: boolean; life?: number };

export type CopyOptions = {
  /** A stored copy counts as stale when this returns false for the time it was read (ms). Used with change lists. */
  isCurrent?: (readAt: number) => boolean;
  /** Caps the life (seconds) of this read, e.g. 24 h when the change list cannot be read. */
  lifeCap?: number;
  /**
   * Set only when the change list was read (so isCurrent is checked against it). A current copy older than COPY_RENEW_AFTER_SECONDS
   * is written back with a new life and no load. Prices never pass this option.
   */
  renewable?: boolean;
  /**
   * The time the change list used for the check was READ from the database. A renewed copy is stamped with it, never with now:
   * an edit made after that read is not in the list yet, so a copy stamped later would hide it until its 28-day cap.
   */
  renewAt?: number;
};

/** A current copy is written back with a new life once its last check is this old (one renewal per 4 days at most). */
export const COPY_RENEW_AFTER_SECONDS = 4 * 24 * 3600;
/** A copy is read afresh this long after its first reading, since links and related sets can change without the set changing. */
export const COPY_FIRST_CAP_SECONDS = 28 * 24 * 3600;

/**
 * `at` is the time the value was last checked against the change list (its read time, or its last renewal). `first` is the first
 * reading time; a copy without it counts `at` as its first reading.
 */
type Stored<T> = { at: number; life: number; value: T; first?: number };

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
 * Reads one copy with the time it was read, or loads it. `kv` null means this build has no KV namespace: every call loads.
 * `lifeSeconds` is the life to use when the load does not give its own (`life` in the load result).
 */
export async function sharedCopyStampedWith<T>(
  kv: CopyKv | null,
  name: string,
  lifeSeconds: number,
  load: () => Promise<CopyLoad<T>>,
  now: number = Date.now(),
  options: CopyOptions = {},
): Promise<{ value: T; at: number }> {
  const life = clampLife(options.lifeCap === undefined ? lifeSeconds : Math.min(lifeSeconds, options.lifeCap));
  if (life === 0) return { value: (await load()).value, at: now };
  const key = copyKeyFor(name);
  if (kv) {
    try {
      const hit = await kv.get(key, 'json');
      // The cap is applied on read too (24 Dec 2026): a copy older than lifeCap is not used, even when it was stored with a longer life.
      if (isStored<T>(hit)) {
        const readLife = options.lifeCap === undefined ? hit.life : Math.min(hit.life, options.lifeCap);
        const first = hit.first ?? hit.at;
        if (
          now - hit.at >= 0 && now - hit.at < readLife * 1000 && now - first < COPY_FIRST_CAP_SECONDS * 1000 &&
          (!options.isCurrent || options.isCurrent(hit.at))
        ) {
          const stamp = options.renewAt;
          if (options.renewable && options.isCurrent && stamp !== undefined && stamp > hit.at && now - hit.at >= COPY_RENEW_AFTER_SECONDS * 1000) {
            // Written back with the same value and a new life, stamped with the time the list was read (see renewAt).
            // A failed write changes nothing.
            await renewStored(kv, key, name, hit.value, first, life, stamp);
          }
          return { value: hit.value, at: hit.at };
        }
      }
    } catch (e) {
      console.warn(`[copy] ${name}: KV read failed, loading (${(e as Error).message})`);
    }
  }
  // Throws on a read error: nothing is stored, and the caller sees the error it always saw.
  const loaded = await load();
  const storedLife = clampLife(Math.min(loaded.life ?? life, options.lifeCap ?? Infinity));
  if (kv && loaded.storable && storedLife > 0) {
    try {
      const body = JSON.stringify({ at: now, life: storedLife, value: loaded.value, first: now } satisfies Stored<T>);
      const ttl = Math.max(storedLife + COPY_EXPIRY_MARGIN_SECONDS, KV_MIN_TTL_SECONDS);
      await kv.put(key, body, { expirationTtl: ttl });
    } catch (e) {
      console.warn(`[copy] ${name}: KV write failed (${(e as Error).message})`);
    }
  }
  return { value: loaded.value, at: now };
}

async function renewStored<T>(kv: CopyKv, key: string, name: string, value: T, first: number, life: number, stamp: number): Promise<void> {
  try {
    const body = JSON.stringify({ at: stamp, life, value, first } satisfies Stored<T>);
    await kv.put(key, body, { expirationTtl: Math.max(life + COPY_EXPIRY_MARGIN_SECONDS, KV_MIN_TTL_SECONDS) });
  } catch (e) {
    console.warn(`[copy] ${name}: renewal write failed (${(e as Error).message})`);
  }
}

/** Reads one copy, or loads it (see sharedCopyStampedWith). */
export async function sharedCopyWith<T>(
  kv: CopyKv | null,
  name: string,
  lifeSeconds: number,
  load: () => Promise<CopyLoad<T>>,
  now: number = Date.now(),
  options: CopyOptions = {},
): Promise<T> {
  return (await sharedCopyStampedWith(kv, name, lifeSeconds, load, now, options)).value;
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
export async function sharedCopy<T>(name: string, lifeSeconds: number, load: () => Promise<CopyLoad<T>>, options: CopyOptions = {}): Promise<T> {
  return sharedCopyWith(await siteKv() as CopyKv | null, name, lifeSeconds, load, Date.now(), options);
}

/** The shared copy of one read with the time it was read, using the site's KV namespace. */
export async function sharedCopyStamped<T>(name: string, lifeSeconds: number, load: () => Promise<CopyLoad<T>>, options: CopyOptions = {}): Promise<{ value: T; at: number }> {
  return sharedCopyStampedWith(await siteKv() as CopyKv | null, name, lifeSeconds, load, Date.now(), options);
}

/**
 * Removes the named copies from KV, through the Worker's own binding (no new permission). A publish or edit calls this.
 * Returns the number removed. A failed delete throws to the caller.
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

/** Article pages (news, reviews, guides, blog, opinion, author, community): one copy per address for 24 hours. */
export const ARTICLE_COPY_SECONDS = 24 * 3600;
/** List pages of the articles: the list clock (one hour), as before. */
export const LIST_PAGE_COPY_SECONDS = 3600;
