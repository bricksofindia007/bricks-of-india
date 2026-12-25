// Share card for one set: the set's name as the set page shows it, "LEGO <number>" under it, and the set picture when it
// loaded. Pure: no browser, no network. The card is drawn in the visitor's own browser with drawShareCard (share-card.ts).
// It shows no price and no store. A name that is too long for two lines is cut with an ellipsis; a set with no name shows
// its number alone.

import { isSetNumber } from '@/lib/my-collection';
import { CARD_MASCOT, type CardCopy, type CardFormat } from '@/lib/share-card';
import { SHARE_TEXT } from '@/lib/share';

/**
 * Pure: the words on a set card. `name` is the set page's name for the set (null or empty when it has none).
 * Null when the number is not a set number, so no card is drawn for it.
 */
export function setCardCopy(setNumber: string, name?: string | null): CardCopy | null {
  if (!isSetNumber(setNumber)) return null;
  const setName = (name ?? '').trim();
  const base = { kind: 'tool' as const, line: SHARE_TEXT.previewCaption, footer: 'bricksofindia.com', mascot: CARD_MASCOT.tool };
  if (!setName) return { ...base, heading: `LEGO ${setNumber}`, count: '', truncateHeading: false };
  return { ...base, heading: setName, count: `LEGO ${setNumber}`, truncateHeading: true };
}

/** Pure: the saved file name for a set card. Names the set number only. */
export function setCardFileName(setNumber: string, format: CardFormat): string | null {
  if (!isSetNumber(setNumber)) return null;
  return `lego-${setNumber}-${format}.png`;
}
