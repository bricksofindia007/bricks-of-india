import { describe, it, expect } from 'vitest';
import { authorHref, authorIsShown, bioToShow, DEFAULT_AUTHOR_SLUG, type AuthorRow } from '../src/lib/author';

const base: AuthorRow = { slug: 'abhinav-bhargav', name: 'Abhinav Bhargav', role: 'Founder', bio: 'Some words.', published: true };

describe('author page helpers', () => {
  it('the author address is /author/<slug>', () => {
    expect(authorHref('abhinav-bhargav')).toBe('/author/abhinav-bhargav');
    expect(DEFAULT_AUTHOR_SLUG).toBe('abhinav-bhargav');
  });

  it('a bio with text is shown, trimmed', () => {
    expect(bioToShow({ bio: '  Some words.  ' })).toBe('Some words.');
  });

  it('an empty, blank or missing bio hides the block', () => {
    expect(bioToShow({ bio: '' })).toBeNull();
    expect(bioToShow({ bio: '   ' })).toBeNull();
    expect(bioToShow({ bio: null })).toBeNull();
  });

  it('a published, named author is shown', () => {
    expect(authorIsShown(base)).toBe(true);
  });

  it('an unpublished author, a missing author, or a nameless author is not shown (404)', () => {
    expect(authorIsShown({ ...base, published: false })).toBe(false);
    expect(authorIsShown(null)).toBe(false);
    expect(authorIsShown({ ...base, name: '   ' })).toBe(false);
  });
});