// Theme sort: an address with ?sort= moves to the sorted address (/themes/<theme>/sort/<sort>), so the list and the
// menu agree. Old links and the form for visitors without script both go through this redirect.
import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { middleware } from '../src/middleware';
import { themeHref } from '../src/lib/theme-paging';

function go(path: string): { status: number; location: string | null } {
  const res = middleware(new NextRequest(`https://bricksofindia.com${path}`));
  return { status: res.status, location: res.headers.get('location') };
}

describe('theme sort addresses', () => {
  it('?sort= on a theme page redirects to the sorted address (308)', () => {
    const r = go('/themes/star-wars?sort=price-asc');
    expect(r.status).toBe(308);
    expect(r.location).toBe('https://bricksofindia.com/themes/star-wars/sort/price-asc');
  });

  it('?sort=&page= keeps the page number on the sorted address', () => {
    expect(go('/themes/star-wars?sort=pieces-desc&page=3').location).toBe('https://bricksofindia.com/themes/star-wars/sort/pieces-desc/page/3');
  });

  it('the default sort in the query goes to the default address', () => {
    expect(go('/themes/star-wars?sort=year-desc').location).toBe('https://bricksofindia.com/themes/star-wars');
  });

  it('an unknown sort is left alone, and so is a theme page without a sort', () => {
    expect(go('/themes/star-wars?sort=nonsense').status).not.toBe(308);
    expect(go('/themes/star-wars').status).not.toBe(308);
  });

  it('the menu address is the same one the middleware sends a query to', () => {
    expect(themeHref('star-wars', { sort: 'price-asc', page: 1 })).toBe('/themes/star-wars/sort/price-asc');
    expect(go('/themes/star-wars?sort=price-asc').location).toBe(`https://bricksofindia.com${themeHref('star-wars', { sort: 'price-asc' })}`);
  });
});
