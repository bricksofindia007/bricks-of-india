// The home page's guide cards: the reading time comes from the text when the copy loads, and the page looks the same
// with a guide that has no stored reading time (23 Dec 2026).
import { describe, it, expect } from 'vitest';
import { guideCardFromRow, guideReadingTime } from '@/lib/home-copy';
import { readingTime } from '@/lib/utils';

const text = Array.from({ length: 430 }, (_, i) => `word${i}`).join(' ');

describe('home guide cards', () => {
  it('a guide with no stored reading time shows the time computed from its text, as the card did before', () => {
    const card = guideCardFromRow({ slug: 'g', title: 'T', category: 'Buying', excerpt: 'E', content: text, featured_image_url: null, published_at: '2026-12-01', read_time_minutes: null });
    expect(card.reading_time).toBe(readingTime(text));
    expect(card.reading_time).toBe('3 min read');
  });

  it('the stored reading time is not used (it is empty on most guides)', () => {
    const card = guideCardFromRow({ slug: 'g', title: 'T', content: text, read_time_minutes: 99, published_at: '2026-12-01' });
    expect(card.reading_time).toBe('3 min read');
  });

  it('no text, no reading time (the card then shows none, as before)', () => {
    expect(guideReadingTime(null)).toBeUndefined();
    expect(guideReadingTime('')).toBeUndefined();
    const card = guideCardFromRow({ slug: 'g', title: 'T', content: null, published_at: '2026-12-01' });
    expect(card.reading_time).toBeUndefined();
    expect(card.category).toBe('Guide');
    expect(card.excerpt).toBe('');
  });

  it('the card carries no full text', () => {
    const card = guideCardFromRow({ slug: 'g', title: 'T', content: text, published_at: '2026-12-01' });
    expect(JSON.stringify(card)).not.toContain('word5');
  });
});
