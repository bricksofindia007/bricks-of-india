// A news article is "about one set" only when exactly one set number is in its titles (23 Dec 2026).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { singleTitleSetNumber } from '@/lib/publish-draft';

describe('singleTitleSetNumber', () => {
  it('one set number in the title: that set', () => {
    expect(singleTitleSetNumber('LEGO 10243 Parisian Restaurant: Best Modular Building?', null)).toBe('10243');
  });
  it('two set numbers in the title: no set (the article is about more than one)', () => {
    expect(singleTitleSetNumber('Compare 10243 and 10251 side by side', null)).toBeNull();
  });
  it('a number only in the text is not used (the function never sees the body)', () => {
    expect(singleTitleSetNumber('A general article about modular buildings', null)).toBeNull();
  });
  it('years are ignored', () => {
    expect(singleTitleSetNumber('BrickLink Designer Program 2028 Wave 1 Sets Revealed', null)).toBeNull();
    expect(singleTitleSetNumber('LEGO 10365 Pirate Ship in 2026', null)).toBe('10365');
  });
  it('NCC-1701 is not a set number', () => {
    expect(singleTitleSetNumber('NCC-1701 model and LEGO 10305 build', null)).toBe('10305');
    expect(singleTitleSetNumber('The NCC-1701 starship', null)).toBeNull();
  });
  it('the source title counts as a title: a number there and a different one in the draft title means two sets', () => {
    expect(singleTitleSetNumber('LEGO 10243 review', 'Set 10251 news')).toBeNull();
    expect(singleTitleSetNumber('LEGO 10243 review', 'Set 10243 news')).toBe('10243');
  });
  it('the final picture rule uses this function, not the first number found in the text', () => {
    const src = fs.readFileSync(new URL('../src/lib/publish-draft.ts', import.meta.url), 'utf8');
    expect(src).toMatch(/const setNum = singleTitleSetNumber\(draftTitle, sourceTitle\);/);
    expect(src).not.toMatch(/extractSetNumberCandidates\(`\$\{draftTitle \?\? ''\} \$\{sourceTitle \?\? ''\} \$\{draftBody/);
  });
});
