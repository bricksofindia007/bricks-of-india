import { describe, it, expect } from 'vitest';
import { pickPages, internalLinks, pageProblems, walkTable, shouldMail, requestBudget, WALK_PAGES_PER_WEEK } from '../scripts/walk/walk-lib.mjs';

describe('the weekly walk: which pages', () => {
  const fixed = ['/', '/sets', '/deals'];
  const sitemap = Array.from({ length: 200 }, (_, i) => `/sets/${i}`);
  it('takes at most 60 pages, the fixed ones first', () => {
    const pages = pickPages(fixed, sitemap, 1);
    expect(pages.length).toBe(WALK_PAGES_PER_WEEK);
    expect(pages.slice(0, 3)).toEqual(fixed);
  });
  it('a different part of the rest each week', () => {
    const a = pickPages(fixed, sitemap, 1);
    const b = pickPages(fixed, sitemap, 2);
    expect(a.slice(3)).not.toEqual(b.slice(3));
  });
  it('no page twice in one week', () => {
    const pages = pickPages(fixed, sitemap, 5);
    expect(new Set(pages).size).toBe(pages.length);
  });
});

describe('the weekly walk: one page', () => {
  it('a 200 page with one main heading and valid structured data is fine', () => {
    expect(pageProblems({ status: 200, html: '<h1>x</h1><script type="application/ld+json">{"a":1}</script>' })).toEqual([]);
  });
  it('an answer other than 200 is a problem', () => {
    expect(pageProblems({ status: 404, html: '' })).toEqual(['answers 404']);
  });
  it('zero or two main headings are problems', () => {
    expect(pageProblems({ status: 200, html: '<p>no heading</p>' })).toEqual(['0 main headings (want 1)']);
    expect(pageProblems({ status: 200, html: '<h1>a</h1><h1>b</h1>' })).toEqual(['2 main headings (want 1)']);
  });
  it('structured data that does not parse is a problem', () => {
    expect(pageProblems({ status: 200, html: '<h1>x</h1><script type="application/ld+json">{bad</script>' })).toEqual(['structured data does not parse']);
  });
  it('a dead internal link is a problem', () => {
    expect(pageProblems({ status: 200, html: '<h1>x</h1>', linkStatuses: { '/gone': 404, '/ok': 200 } })).toEqual(['link /gone answers 404']);
  });
  it('internal links: only our paths, unique, capped', () => {
    const html = '<a href="/a">1</a><a href="/a">2</a><a href="https://x.test/">3</a><a href="//cdn.test/">4</a><a href="/b#c">5</a>';
    expect(internalLinks(html, 10)).toEqual(['/a', '/b']);
    expect(internalLinks('<a href="/1"></a><a href="/2"></a><a href="/3"></a>', 2)).toEqual(['/1', '/2']);
  });
});

describe('the weekly walk: the table and the mail', () => {
  it('one row per page', () => {
    const t = walkTable([{ path: '/a', status: 200, problems: [] }, { path: '/b', status: 404, problems: ['answers 404'] }]);
    expect(t.split('\n').length).toBe(4);
    expect(t).toContain('| /b | 404 | answers 404 |');
  });
  it('mail only when something is broken', () => {
    expect(shouldMail([{ path: '/a', status: 200, problems: [] }])).toBe(false);
    expect(shouldMail([{ path: '/a', status: 200, problems: [] }, { path: '/b', status: 500, problems: ['answers 500'] }])).toBe(true);
  });
  it('the request budget is stated: 60 pages, each with at most 10 link checks', () => {
    expect(requestBudget()).toBe(660);
  });
});

describe('the weekly walk: header and footer links are not read', () => {
  it('a link in the header or footer is left out; a link in the page body is kept', () => {
    const html = '<header><a href="/menu-a">m</a></header><main><a href="/body-a">b</a></main><footer><a href="/foot">f</a></footer>';
    expect(internalLinks(html, 10)).toEqual(['/body-a']);
  });
});
