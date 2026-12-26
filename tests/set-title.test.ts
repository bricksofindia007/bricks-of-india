// The set page title: the number and the search words first, no year in it.
import { describe, it, expect } from 'vitest';
import { setPageTitle } from '@/lib/set-title';

const LONGEST = '2 Fast 2 Furious Nissan Skyline GT-R (R34) Race Editions';

describe('setPageTitle', () => {
  it('a short name', () => {
    expect(setPageTitle({ name: 'Mini Bonsai Trees', set_number: '10373' })).toBe('LEGO 10373 Price in India: Mini Bonsai Trees');
  });

  it('the longest name: 56 characters, kept whole after the number and the words', () => {
    expect(LONGEST.length).toBe(56);
    const t = setPageTitle({ name: LONGEST, set_number: '76917' });
    expect(t.startsWith('LEGO 76917 Price in India: ')).toBe(true);
    expect(t.endsWith(LONGEST)).toBe(true);
  });

  it('a name that holds LEGO keeps its name as it is', () => {
    expect(setPageTitle({ name: 'The LEGO Van', set_number: '60500' })).toBe('LEGO 60500 Price in India: The LEGO Van');
  });

  it('no year in any form', () => {
    expect(setPageTitle({ name: 'Mini Bonsai Trees', set_number: '10373' })).not.toMatch(/\b20\d\d\b/);
  });

  it('a set without a number keeps the title of today, with the year of today', () => {
    expect(setPageTitle({ name: 'Old Set', set_number: null })).toMatch(/^Old Set Price in India 20\d\d$/);
  });
});
