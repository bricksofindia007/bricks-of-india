// Short links for video captions (release 4, B4). /v/<n> is a VID-P4 story number and /q/<n> a Quiet Panic
// sequence number. The route looks up the video's set and sends the visitor on (302, never cached), to that set's
// page with four UTM tags. An unknown number goes to the home page, still tagged. A resolved hit adds 1 to the
// counter, keyed by code and Indian calendar day; no IP address and no personal data is stored.

import { canonicalSetSlug } from './set-identity';

export const SHORT_LINK_KINDS = {
  v: { table: 'video_posts', numberColumn: 'story_number', campaign: 'vidp4' },
  q: { table: 'quiet_panic_posts', numberColumn: 'sequence_number', campaign: 'qp' },
} as const;

export type ShortLinkKind = keyof typeof SHORT_LINK_KINDS;

export const SHORT_LINK_SOURCE = 'instagram_or_youtube_caption';

/** A positive whole number up to nine digits, or null. Anything else (letters, signs, decimals) is not a link. */
export function parseShortNumber(raw: string): number | null {
  if (!/^\d{1,9}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 ? n : null;
}

/** The four UTM tags. utm_content is the number, and is left out when the number is not a valid link. */
export function shortLinkTags(kind: ShortLinkKind, n: number | null): URLSearchParams {
  const p = new URLSearchParams({
    utm_source: SHORT_LINK_SOURCE,
    utm_medium: 'social',
    utm_campaign: SHORT_LINK_KINDS[kind].campaign,
  });
  if (n !== null) p.set('utm_content', String(n));
  return p;
}

/** The counter code for a resolved link, e.g. "v/88" or "q/12". */
export function shortLinkCode(kind: ShortLinkKind, n: number): string {
  return `${kind}/${n}`;
}

/** The Indian calendar day (YYYY-MM-DD) for the counter. */
export function istDay(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export type ShortLinkDeps = {
  /** The set a video's number points to, or null when no video has that number. */
  findSet: (kind: ShortLinkKind, n: number) => Promise<{ set_number: string; name: string } | null>;
  /** Adds 1 to the counter. Takes only the code and the day: nothing that identifies a visitor. */
  recordHit: (code: string, day: string) => Promise<void>;
  warn?: (msg: string) => void;
};

export type ShortLinkResult = { location: string; hit: boolean };

/**
 * Where a short link sends the visitor. Pure apart from the two injected lookups.
 * A resolved number redirects to its set page and is counted; anything else goes home, tagged, and is not counted.
 */
export async function resolveShortLink(kind: ShortLinkKind, raw: string, deps: ShortLinkDeps, now: Date = new Date()): Promise<ShortLinkResult> {
  const n = parseShortNumber(raw);
  if (n === null) return { location: `/?${shortLinkTags(kind, null)}`, hit: false };

  const set = await deps.findSet(kind, n);
  if (!set) return { location: `/?${shortLinkTags(kind, n)}`, hit: false };

  let counted = true;
  try {
    await deps.recordHit(shortLinkCode(kind, n), istDay(now));
  } catch (err) {
    counted = false;
    deps.warn?.(`short link hit not counted (${shortLinkCode(kind, n)}): ${(err as Error).message}`);
  }
  const path = `/sets/${canonicalSetSlug(set.set_number, set.name)}`;
  return { location: `${path}?${shortLinkTags(kind, n)}`, hit: counted };
}
