// Short links for video captions. /v/<n> is a video story number and /q/<n> a Quiet Panic
// sequence number. When the links are switched on, the route looks up the video's set and sends the visitor on
// (302, never cached) to that set's page with four UTM tags. Visits are counted by the analytics tool from those tags,
// so a click makes no database write. When the links are switched off, the route sends every visitor to the home page,
// tagged, with no lookup at all. An unknown number also goes to the home page, still tagged.

import { FEATURE_FLAGS } from './feature-flags';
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

export type ShortLinkDeps = {
  /** The set a video's number points to, or null when no video has that number. Read only. */
  findSet: (kind: ShortLinkKind, n: number) => Promise<{ set_number: string; name: string } | null>;
};

/**
 * Where a short link sends the visitor. Pure apart from the injected read.
 * Switched off: home, tagged, no read. Switched on: a resolved number goes to its set page; anything else goes home, tagged.
 */
export async function resolveShortLink(kind: ShortLinkKind, raw: string, deps: ShortLinkDeps, enabled: boolean = FEATURE_FLAGS.shortLinksEnabled): Promise<{ location: string }> {
  const n = parseShortNumber(raw);
  if (!enabled || n === null) return { location: `/?${shortLinkTags(kind, n)}` };

  const set = await deps.findSet(kind, n);
  if (!set) return { location: `/?${shortLinkTags(kind, n)}` };
  return { location: `/sets/${canonicalSetSlug(set.set_number, set.name)}?${shortLinkTags(kind, n)}` };
}
