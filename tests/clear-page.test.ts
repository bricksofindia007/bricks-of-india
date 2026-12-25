import { describe, it, expect } from 'vitest';
import { ownPagePath, edgeAddresses } from '../src/lib/clear-page';

describe('clear this page: the address must be our own', () => {
  it('a path of our site is accepted', () => {
    expect(ownPagePath('/news/some-story')).toBe('/news/some-story');
    expect(ownPagePath('/news/some-story/')).toBe('/news/some-story');
    expect(ownPagePath('/')).toBe('/');
  });
  it('the full address on our own host is accepted and reduced to its path', () => {
    expect(ownPagePath('https://bricksofindia.com/reviews/x')).toBe('/reviews/x');
    expect(ownPagePath('https://www.bricksofindia.com/guides/y')).toBe('/guides/y');
  });
  it('a foreign address is refused', () => {
    expect(ownPagePath('https://example.com/news/x')).toBeNull();
    expect(ownPagePath('https://bricksofindia.com.evil.test/news/x')).toBeNull();
    expect(ownPagePath('//example.com/news/x')).toBeNull();
    expect(ownPagePath('javascript:alert(1)')).toBeNull();
    expect(ownPagePath('')).toBeNull();
    expect(ownPagePath('   ')).toBeNull();
  });
  it('the edge copy has the address with and without a trailing slash, once each', () => {
    expect(edgeAddresses('/news/x')).toEqual(['https://bricksofindia.com/news/x', 'https://bricksofindia.com/news/x/']);
    expect(edgeAddresses('/')).toEqual(['https://bricksofindia.com/']);
  });
});
