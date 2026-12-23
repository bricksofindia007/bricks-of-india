import { describe, it, expect } from 'vitest';
import { igBioHref, igBioTiles, igBioProblems, type IgBioPost } from '../src/lib/ig-bio';
import { ROUTE_CADENCE } from '../src/lib/route-cadence';
import { READ_REVALIDATE_SECONDS } from '../src/lib/price-freshness';
import * as page from '../src/app/ig/page';

const POSTS: IgBioPost[] = [
  { id: 'p-001', title: 'Lion Knights Castle', image: '/images/ig/p-001.jpg', sitePath: '/sets/10305-lions-castle', postedAt: '2026-12-10' },
  { id: 'p-002', title: 'Santa Post Office', image: '/images/ig/p-002.jpg', sitePath: '/sets/10339-santas-post-office', postedAt: '2026-12-13' },
  { id: 'p-003', title: 'Trevi Fountain', image: '/images/ig/p-003.jpg', sitePath: '/news/trevi-fountain-review', postedAt: '2026-12-11' },
  { id: 'p-004', title: 'Stranger Things Creel House', image: '/images/ig/p-004.jpg', sitePath: '/sets/11370-creel-house', postedAt: '2026-12-12' },
];

describe('every tile carries its own tracking tag', () => {
  const tiles = igBioTiles(POSTS);

  it('has one tile per usable post', () => {
    expect(tiles).toHaveLength(POSTS.length);
  });

  for (const post of POSTS) {
    it(`tile ${post.id} has utm_source, utm_medium, utm_campaign and its own utm_content`, () => {
      const tile = tiles.find((t) => t.id === post.id);
      expect(tile).toBeDefined();
      const url = new URL(tile!.href, 'https://bricksofindia.com');
      expect(url.searchParams.get('utm_source')).toBe('instagram');
      expect(url.searchParams.get('utm_medium')).toBe('social');
      expect(url.searchParams.get('utm_campaign')).toBe('ig_bio');
      expect(url.searchParams.get('utm_content')).toBe(post.id);
      expect(url.pathname).toBe(post.sitePath.split('?')[0]);
    });
  }

  it('no two tiles share a utm_content', () => {
    const ids = tiles.map((t) => new URL(t.href, 'https://bricksofindia.com').searchParams.get('utm_content'));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('order and filtering', () => {
  it('sorts newest first', () => {
    expect(igBioTiles(POSTS).map((t) => t.id)).toEqual(['p-002', 'p-004', 'p-003', 'p-001']);
  });

  it('leaves out an entry with a bad id, date, image or path', () => {
    const bad: IgBioPost[] = [
      { ...POSTS[0], id: 'bad id!' },
      { ...POSTS[1], postedAt: '13/12/2026' },
      { ...POSTS[2], image: 'images/no-slash.jpg' },
      { ...POSTS[3], sitePath: '//evil.example/x' },
    ];
    expect(igBioTiles(bad)).toEqual([]);
    expect(igBioProblems(bad[0])).toEqual(['id "bad id!" is not a plain id']);
  });

  it('an empty data file gives no tiles', () => {
    expect(igBioTiles([])).toEqual([]);
  });
});

describe('link building', () => {
  it('keeps an existing query on the site path and adds the tags', () => {
    const href = igBioHref('/sets/10305-lions-castle?ref=home', 'p-009');
    const url = new URL(href, 'https://bricksofindia.com');
    expect(url.searchParams.get('ref')).toBe('home');
    expect(url.searchParams.get('utm_content')).toBe('p-009');
  });

  it('refuses a post id that is not a plain id', () => {
    expect(() => igBioHref('/sets/1-x', 'a b')).toThrow();
  });

  it('refuses a site path that is not one slash deep', () => {
    expect(() => igBioHref('//other.example', 'p-1')).toThrow();
  });
});

describe('cache cadence', () => {
  it('the /ig route is listed at the read cadence', () => {
    expect(ROUTE_CADENCE['/ig']).toBe(READ_REVALIDATE_SECONDS);
  });

  it('the page exports the same literal revalidate value as the cadence', () => {
    expect(page.revalidate).toBe(86400);
  });
});

describe('page metadata', () => {
  const md = page.metadata as { alternates?: { canonical?: string }; openGraph?: { url?: string }; description?: string; robots?: unknown };

  it('canonical is /ig and og:url matches it', () => {
    expect(md.alternates?.canonical).toMatch(/\/ig$/);
    expect(md.openGraph?.url).toBe(md.alternates?.canonical);
  });

  it('has its own description, not the site default', () => {
    expect(md.description).toBeTruthy();
    expect(md.description).not.toMatch(/^Compare LEGO prices across India/);
  });

  it('is not indexed but is followed', () => {
    expect(md.robots).toEqual({ index: false, follow: true });
  });
});
