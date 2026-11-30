import { describe, it, expect } from 'vitest';
import { setAddress, canonicalSetSlugFor, queryFromSearchParams } from '../src/lib/set-slug';
import { slugify } from '../src/lib/utils';

const McLaren = { set_number: '10330', name: 'McLaren MP4/4 & Ayrton Senna' };
const canonical = '10330-mclaren-mp44-ayrton-senna';

describe('one address per set', () => {
  it('the canonical slug is number plus the site slug of the name, the same as the sitemap', () => {
    expect(canonicalSetSlugFor(McLaren)).toBe(canonical);
    expect(canonicalSetSlugFor(McLaren)).toBe(`${McLaren.set_number}-${slugify(McLaren.name)}`);
  });

  it('the correct slug is served as the page (200, canonical tag is itself)', () => {
    expect(setAddress(canonical, McLaren)).toEqual({ kind: 'ok' });
  });

  it('a wrong slug is a redirect to the right one', () => {
    expect(setAddress('10330-old-name', McLaren)).toEqual({ kind: 'redirect', location: `/sets/${canonical}` });
  });

  it('the bare number is a redirect to the canonical address', () => {
    expect(setAddress('10330', McLaren)).toEqual({ kind: 'redirect', location: `/sets/${canonical}` });
  });

  it('another letter case is a redirect to the lower-case address', () => {
    expect(setAddress('10330-McLaren-mp44-Ayrton-Senna', McLaren)).toEqual({ kind: 'redirect', location: `/sets/${canonical}` });
  });

  it('an unknown number is 404', () => {
    expect(setAddress('99999999-anything', null)).toEqual({ kind: 'notfound' });
    expect(setAddress('99999999', undefined)).toEqual({ kind: 'notfound' });
  });

  it('the query string is kept on the redirect', () => {
    const q = queryFromSearchParams({ utm_source: 'qr', utm_medium: 'print', a: ['1', '2'] });
    expect(setAddress('10330', McLaren, q)).toEqual({ kind: 'redirect', location: `/sets/${canonical}?utm_source=qr&utm_medium=print&a=1&a=2` });
  });

  it('no query string gives no trailing ?', () => {
    expect(setAddress('10330', McLaren, '')).toEqual({ kind: 'redirect', location: `/sets/${canonical}` });
  });

  it('a set number that contains a dash keeps it in the canonical slug', () => {
    const dashed = { set_number: '71051-6', name: 'Fun Park' };
    expect(canonicalSetSlugFor(dashed)).toBe('71051-6-fun-park');
    expect(setAddress('71051-6-fun-park', dashed)).toEqual({ kind: 'ok' });
    expect(setAddress('71051', dashed)).toEqual({ kind: 'redirect', location: '/sets/71051-6-fun-park' });
  });

  it('an apostrophe is dropped the same way the site slug drops it', () => {
    const pooh = { set_number: '10457', name: "Winnie the Pooh's Birthday Party" };
    expect(canonicalSetSlugFor(pooh)).toBe(`10457-${slugify(pooh.name)}`);
    expect(canonicalSetSlugFor(pooh)).not.toContain("'");
  });
});

