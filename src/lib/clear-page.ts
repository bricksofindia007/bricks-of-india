// "Clear this page": after an admin edit, clears the stored copies of one address of our own site and the copy the
// site's edge holds for it, so a corrected text shows within minutes. Visitors see no change. Pure parts first.
import { clearCopiesForPath } from './copy-clear';

const OWN_HOSTS = new Set(['bricksofindia.com', 'www.bricksofindia.com']);

/**
 * The path of an address of our own site, or null. Accepts a path ("/news/slug") or an address on our own host.
 * Refuses anything else: another site, a protocol-relative address, a non-web scheme, or an empty value.
 */
export function ownPagePath(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = raw.startsWith('/') ? new URL(raw, 'https://bricksofindia.com') : new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (!OWN_HOSTS.has(url.hostname)) return null;
  if (raw.startsWith('//')) return null;
  return url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : '/';
}

/** The edge copy's addresses for a path: the address with and without a trailing slash. */
export function edgeAddresses(path: string): string[] {
  const bare = path === '/' ? '/' : path.replace(/\/+$/, '');
  const alt = bare === '/' ? '/' : `${bare}/`;
  return [...new Set([`https://bricksofindia.com${bare}`, `https://bricksofindia.com${alt}`])];
}

/** Clears the stored copies and the edge copy of one page. Returns what was cleared; a failed step is reported, not hidden. */
export async function clearThisPage(path: string): Promise<{ storeCopies: number; edgeCopies: number; edgeOk: boolean }> {
  const storeCopies = await clearCopiesForPath(path);
  let edgeCopies = 0;
  let edgeOk = true;
  try {
    const cache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
    if (cache) {
      for (const a of edgeAddresses(path)) if (await cache.delete(new Request(a))) edgeCopies += 1;
    } else {
      edgeOk = false;
    }
  } catch {
    edgeOk = false;
  }
  return { storeCopies, edgeCopies, edgeOk };
}
