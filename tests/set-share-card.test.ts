// The set card carries the set's name (as the set page shows it), "LEGO <number>" and the approved line. No price, no store.
import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { setCardCopy, setCardFileName } from '@/lib/set-share-card';
import { SHARE_TEXT } from '@/lib/share';

describe('set share card', () => {
  it('shows the set name as the heading and the number under it', () => {
    const copy = setCardCopy('10307', 'Eiffel Tower');
    expect(copy).not.toBeNull();
    expect(copy?.heading).toBe('Eiffel Tower');
    expect(copy?.count).toBe('LEGO 10307');
    expect(copy?.line).toBe(SHARE_TEXT.previewCaption);
    expect(copy?.footer).toBe('bricksofindia.com');
    expect(copy?.truncateHeading).toBe(true);
  });

  it('keeps the name exactly as the set page shows it (no change of case or wording)', () => {
    expect(setCardCopy('10353', 'Williams Racing FW14B & Nigel Mansell')?.heading).toBe('Williams Racing FW14B & Nigel Mansell');
  });

  it('shows the number alone when a set has no name', () => {
    for (const name of [null, undefined, '', '   ']) {
      const copy = setCardCopy('10307', name);
      expect(copy?.heading).toBe('LEGO 10307');
      expect(copy?.count).toBe('');
    }
  });

  it('carries no rupee value, no price word and no store name', () => {
    const words = JSON.stringify(setCardCopy('10307', 'Eiffel Tower'));
    expect(words).not.toMatch(/₹|Rs\.?|price|Toycra|LEGO\.in|Mybrickhouse|store/i);
  });

  it('draws no card for a value that is not a set number', () => {
    expect(setCardCopy('', 'Eiffel Tower')).toBeNull();
    expect(setCardCopy('10307; drop table', 'Eiffel Tower')).toBeNull();
    expect(setCardCopy('1', null)).toBeNull();
  });

  it('names the file by the set number and format only', () => {
    expect(setCardFileName('75192', 'square')).toBe('lego-75192-square.png');
    expect(setCardFileName('75192-1', 'story')).toBe('lego-75192-1-story.png');
    expect(setCardFileName('nope', 'square')).toBeNull();
  });
});

// A fake canvas: each character is 10 px wide, so a 100 px line holds ten characters.
import { headingSize } from '@/lib/share-card';
const fakeCtx = { font: '', measureText: (t: string) => ({ width: t.length * 10 }) };

describe('set card heading fit', () => {
  it('keeps a short name on one line, with no ellipsis', () => {
    const r = headingSize(fakeCtx, 'Eiffel Tower', 100, null, [96], true);
    expect(r.lines).toEqual(['Eiffel', 'Tower']);
  });

  it('cuts a long name to two lines with an ellipsis, and every line fits the width', () => {
    const name = 'Williams Racing FW14B and Nigel Mansell Tribute Edition Collectors Build';
    const r = headingSize(fakeCtx, name, 100, null, [96], true);
    expect(r.lines).toHaveLength(2);
    expect(r.lines[1].endsWith('…')).toBe(true);
    for (const l of r.lines) expect(fakeCtx.measureText(l).width).toBeLessThanOrEqual(100);
  });

  it('cuts a single word that is wider than the line', () => {
    const r = headingSize(fakeCtx, 'Supercalifragilisticexpialidocious', 100, null, [96], true);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0].endsWith('…')).toBe(true);
    expect(fakeCtx.measureText(r.lines[0]).width).toBeLessThanOrEqual(100);
  });

  it('leaves list and tool headings as they are when truncation is off', () => {
    const name = 'Williams Racing FW14B and Nigel Mansell Tribute Edition Collectors Build';
    const r = headingSize(fakeCtx, name, 100, null, [96]);
    expect(r.lines.some((l) => l.endsWith('…'))).toBe(false);
  });
});

describe('the shareable-pages comment appears once, above the targets', () => {
  it('one copy, directly above SHARE_TARGETS', () => {
    const src = readFileSync('src/lib/share.ts', 'utf8');
    const line = 'Every shareable page: live Lab tools with a page, and Minifig HQ.';
    expect(src.split(line).length - 1).toBe(1);
    expect(src.indexOf(line)).toBeLessThan(src.indexOf('export const SHARE_TARGETS'));
  });
});
