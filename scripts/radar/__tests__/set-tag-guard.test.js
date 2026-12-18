import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { setTagFault } = require('../set-tag-guard.js');

describe('setTagFault (12 Dec 2026 fault: a year read as a set tag)', () => {
  it('flags the published case: a year in a set tag with no set number given', () => {
    expect(setTagFault('Bricklink to Relocate to Copenhagen in 2027 (Set 2027)', null)).toBe('(Set 2027)');
  });
  it('flags a set tag that does not match the set number given', () => {
    expect(setTagFault('LEGO Star Wars 75467 (Set 75468) Review', '75467')).toBe('(Set 75468)');
  });
  it('passes a title whose set tag is the given set number', () => {
    expect(setTagFault('LEGO Star Wars 75467 A New Hope Poster (Set 75467)', '75467')).toBeNull();
    expect(setTagFault('Set 75467 Gets a Price Drop', '75467')).toBeNull();
  });
  it('passes a title with no set tag and no set number', () => {
    expect(setTagFault('Bricklink to Relocate to Copenhagen in 2027', null)).toBeNull();
  });
  it('flags a bare "Set" word with a year when no set number was given', () => {
    expect(setTagFault('LEGO Set 2027 Wave Announced', null)).toBe('Set 2027');
  });
});
