// "Clear this page": after an admin edit, clears the stored copies of one address of our own site and the copies the
// edge keeps for it under the running deploy's version, so a corrected text shows within minutes.
import { clearCopiesForPath } from './copy-clear';
import { edgeCopyKey, EDGE_LONGEST_SECONDS, type EdgeStore } from '../../worker/edge-cache';

const OWN_HOSTS = new Set(['bricksofindia.com', 'www.bricksofindia.com']);

/**
 * The path of an address of our own site, or null. Accepts a path ("/news/slug") or an address on our own host.
 * Refuses anything else: another site, a protocol-relative address, a non-web scheme, or an empty value.
 */
export function ownPagePath(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  if (raw.startsWith('//')) return null;
  let url: URL;
  try {
    url = raw.startsWith('/') ? new URL(raw, 'https://bricksofindia.com') : new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (!OWN_HOSTS.has(url.hostname)) return null;
  return url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : '/';
}

/** The addresses the edge may hold for a path: with and without a trailing slash, each once. */
export function edgeAddresses(path: string): string[] {
  const bare = path === '/' ? '/' : path.replace(/\/+$/, '');
  const alt = bare === '/' ? '/' : `${bare}/`;
  return [...new Set([`https://bricksofindia.com${bare}`, `https://bricksofindia.com${alt}`])];
}

/**
 * Removes the edge copies of one path for one deploy version. Returns how many copies were removed and whether the
 * clear could be made at all (a store with delete, and a known version). Without the version the keys cannot match.
 */
export async function clearEdgeCopies(
  path: string,
  store: EdgeStore | undefined,
  version: string | undefined,
): Promise<{ edgeCopies: number; edgeOk: boolean }> {
  if (!store || typeof store.delete !== 'function' || !version) return { edgeCopies: 0, edgeOk: false };
  let edgeCopies = 0;
  try {
    for (const address of edgeAddresses(path)) {
      if (await store.delete(edgeCopyKey(address, version))) edgeCopies += 1;
    }
  } catch {
    return { edgeCopies, edgeOk: false };
  }
  return { edgeCopies, edgeOk: true };
}

/** Clears the stored copies and the edge copies of one page. A step that cannot run is reported, never hidden. */
export async function clearThisPage(
  path: string,
  deps: { store?: EdgeStore; version?: string } = {},
): Promise<{ storeCopies: number; edgeCopies: number; edgeOk: boolean }> {
  const storeCopies = await clearCopiesForPath(path);
  const edge = await clearEdgeCopies(path, deps.store, deps.version);
  return { storeCopies, edgeCopies: edge.edgeCopies, edgeOk: edge.edgeOk };
}

/** The sentence the staff page shows: other places follow when their own copy runs out, with the longest time from the code. */
export function otherPlacesNotice(): string {
  const hours = Math.round(EDGE_LONGEST_SECONDS / 3600);
  return `Other places follow when their copy runs out (at most ${hours} hours).`;
}
