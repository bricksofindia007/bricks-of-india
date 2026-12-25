import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

// Item 4a of order 46: a date in the page list is given only when it is true.
const src = readFileSync('src/app/sitemap.ts', 'utf8');

describe('sitemap dates are true (4a)', () => {
  it('fixed and theme pages carry no date of today', () => {
    expect(src).not.toMatch(/lastModified: new Date\(\),/);
  });
  it('reviews read the correction date and use the later of the two', () => {
    expect(src).toMatch(/select\('slug, published_at, updated_at'\)/);
    expect(src).toMatch(/Math\.max\(Date\.parse\(r\.published_at\), Date\.parse\(r\.updated_at \?\? r\.published_at\)\)/);
  });
  it('news keeps the publish date (the table has no correction date in the baseline)', () => {
    expect(src).toMatch(/lastModified: new Date\(n\.published_at\)/);
  });
});
