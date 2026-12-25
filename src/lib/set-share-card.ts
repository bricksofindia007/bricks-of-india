// Share card for one set, and for a deal on that set: the set picture, its number and the approved line. Pure: no browser,
// no network. The card is drawn in the visitor's own browser with drawShareCard (share-card.ts), as the list cards are.
// It shows no set name, no price and no store: those are not approved on a shared card (share-card.ts header).

import { isSetNumber } from '@/lib/my-collection';
import { CARD_MASCOT, type CardCopy, type CardFormat } from '@/lib/share-card';
import { SHARE_TEXT } from '@/lib/share';

/** Pure: the words on a set card. Null when the number is not a set number, so no card is drawn for it. */
export function setCardCopy(setNumber: string): CardCopy | null {
  if (!isSetNumber(setNumber)) return null;
  return {
    kind: 'tool',
    heading: `LEGO ${setNumber}`,
    count: '',
    line: SHARE_TEXT.previewCaption,
    footer: 'bricksofindia.com',
    mascot: CARD_MASCOT.tool,
  };
}

/** Pure: the saved file name for a set card. Names the set number only. */
export function setCardFileName(setNumber: string, format: CardFormat): string | null {
  if (!isSetNumber(setNumber)) return null;
  return `lego-${setNumber}-${format}.png`;
}
