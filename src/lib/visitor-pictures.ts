// Picture addresses a visitor's browser may ask for. brickset.com now puts a bot check in front of its picture files, so
// no visitor's browser asks for one (23 Dec 2026). Every page or card that shows a stored address passes it through here.

const BRICKSET_HOST = /(^|\.)brickset\.com$/i;

export function isBricksetUrl(src: string | null | undefined): boolean {
  if (!src) return false;
  try {
    return BRICKSET_HOST.test(new URL(src, 'https://bricksofindia.com').hostname);
  } catch {
    return false;
  }
}

/** The fallback picture's old address, still held in stored rows. Read as the current one; no data fix needed. */
const OLD_HERO_FALLBACK = '/fallback-hero.png';

/** The address to request for a stored one: the old fallback address becomes the current one, others are unchanged. */
export function currentPictureAddress(src: string): string {
  return src === OLD_HERO_FALLBACK ? HERO_FALLBACK_PICTURE : src;
}

/** The addresses a visitor's browser may request: empty and brickset.com addresses are dropped, order kept. */
export function visitorPictureSrcs(srcs: (string | null | undefined)[]): string[] {
  return srcs.filter((s): s is string => !!s && !isBricksetUrl(s)).map(currentPictureAddress);
}

/** The one picture a visitor's browser may request, or null (no picture, or a brickset.com address). */
export function visitorPicture(src: string | null | undefined): string | null {
  return visitorPictureSrcs([src])[0] ?? null;
}

/** The news pictures' local fallback, and the guides' and blog posts' local fallback. */
export const NEWS_FALLBACK_PICTURE = '/lego-news-fallback.png';
export const HERO_FALLBACK_PICTURE = '/no-picture-yet.jpg';
