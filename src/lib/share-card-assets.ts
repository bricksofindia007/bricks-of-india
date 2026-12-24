// The browser side of the share card: loads the Fredoka font and the mascot before a card is drawn (23 Dec 2026).
// Never rejects. A font or mascot that does not load comes back as null, and the card is drawn without it.

import type { CardAssets } from '@/lib/share-card';

const LOAD_TIMEOUT_MS = 4000;

function withTimeout<T>(p: Promise<T>, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(fallback), LOAD_TIMEOUT_MS);
    p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(fallback); });
  });
}

function readFontFamily(): string | null {
  try {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--font-fredoka').trim();
    return v || null;
  } catch {
    return null;
  }
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return withTimeout(new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  }), null);
}

const MAX_SET_PICTURES = 4;

/** The site's own picture route. A picture it cannot get redirects to the stand-in picture; that redirect is detected and the picture is left out. */
export const SET_PICTURE_ROUTE = '/api/img?src=';

/**
 * Loads up to four set pictures for the card, through the site's own route. One request per picture: a 200 gives the picture
 * (read as a blob, so it is same-origin and the canvas stays clean); a redirect means the picture is missing and it is left
 * out. Never rejects.
 */
export async function loadSetImages(urls: readonly string[]): Promise<HTMLImageElement[]> {
  try {
    const list = urls.filter((u) => /^https:\/\//.test(u)).slice(0, MAX_SET_PICTURES);
    const loaded = await Promise.all(list.map(loadSetPicture));
    return loaded.filter((x): x is HTMLImageElement => x !== null);
  } catch {
    return [];
  }
}

async function loadSetPicture(url: string): Promise<HTMLImageElement | null> {
  return withTimeout((async () => {
    const res = await fetch(SET_PICTURE_ROUTE + encodeURIComponent(url), { redirect: 'manual', credentials: 'omit' });
    if (res.type === 'opaqueredirect' || !res.ok) return null;
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const img = await new Promise<HTMLImageElement | null>((resolve) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => resolve(null);
      el.src = objectUrl;
    });
    if (!img) URL.revokeObjectURL(objectUrl);
    return img;
  })(), null);
}

/** Loads what the card draws with. Waits for the font and the mascot (or the timeout); never throws. */
export async function loadCardAssets(mascotPath: string | null): Promise<CardAssets> {
  try {
    const family = readFontFamily();
    const fontReady = family && typeof document !== 'undefined' && document.fonts
      ? withTimeout(document.fonts.load(`700 64px ${family}`).then(() => true), false)
      : Promise.resolve(false);
    const [fontOk, img] = await Promise.all([fontReady, mascotPath ? loadImage(mascotPath) : Promise.resolve(null)]);
    return {
      family: fontOk ? family : null,
      mascot: img,
      mascotSize: img ? { width: img.naturalWidth, height: img.naturalHeight } : null,
    };
  } catch {
    return { family: null, mascot: null, mascotSize: null };
  }
}
