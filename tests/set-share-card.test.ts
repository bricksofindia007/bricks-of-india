// The set card carries the set number, the approved line and the picture only: no name, no price, no store.
import { describe, it, expect } from 'vitest';
import { setCardCopy, setCardFileName } from '@/lib/set-share-card';
import { SHARE_TEXT } from '@/lib/share';

describe('set share card', () => {
  it('shows the set number and the approved line, with no count pill', () => {
    const copy = setCardCopy('10307');
    expect(copy).not.toBeNull();
    expect(copy?.heading).toBe('LEGO 10307');
    expect(copy?.line).toBe(SHARE_TEXT.previewCaption);
    expect(copy?.count).toBe('');
    expect(copy?.footer).toBe('bricksofindia.com');
  });

  it('carries no rupee value, no price word and no store name', () => {
    const copy = setCardCopy('10307');
    const words = JSON.stringify(copy);
    expect(words).not.toMatch(/₹|Rs\.?|price|Toycra|LEGO\.in|Mybrickhouse|store/i);
  });

  it('draws no card for a value that is not a set number', () => {
    expect(setCardCopy('')).toBeNull();
    expect(setCardCopy('10307; drop table')).toBeNull();
    expect(setCardCopy('1')).toBeNull();
  });

  it('names the file by the set number and format only', () => {
    expect(setCardFileName('75192', 'square')).toBe('lego-75192-square.png');
    expect(setCardFileName('75192-1', 'story')).toBe('lego-75192-1-story.png');
    expect(setCardFileName('nope', 'square')).toBeNull();
  });
});
