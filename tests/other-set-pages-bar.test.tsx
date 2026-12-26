// The shared bar on the other pages that show sets (amendment 9, item 5): only the boxes that work on each page.
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { SetFilterBar } from '../src/components/sets/SetFilterBar';

const read = (p: string) => readFileSync(`${process.cwd()}/${p}`, 'utf8');
const base = {
  state: { theme: '', sort: 'none', price: '', instock: false },
  themeOptions: [{ value: 'Technic', label: 'Technic' }],
  sortOptions: [],
  defaultSort: 'none',
  priceOptions: [{ value: 'under2k', label: 'Under ₹2,000' }],
  submitTo: '/lab/x',
};

describe('the bar draws only the boxes a page asks for', () => {
  it('all three boxes by default, with the shared words', () => {
    const html = renderToStaticMarkup(<SetFilterBar {...base} />);
    expect(html).toContain('All themes');
    expect(html).toContain('Any price');
    expect(html).toContain('sfb-theme');
    expect(html).toContain('sfb-price');
  });
  it('hideSort and hidePrice leave the Sort and Price boxes out', () => {
    const html = renderToStaticMarkup(<SetFilterBar {...base} hideSort hidePrice />);
    expect(html).not.toContain('sfb-sort');
    expect(html).not.toContain('sfb-price');
    expect(html).toContain('sfb-theme');
  });
  it('hideTheme leaves the Theme box out', () => {
    const html = renderToStaticMarkup(<SetFilterBar {...base} hideTheme />);
    expect(html).not.toContain('sfb-theme');
  });
});

describe('the pages', () => {
  it('Upcoming has no bar: a Theme box would read the database on each click', () => {
    expect(read('src/app/upcoming-sets/page.tsx')).not.toContain('SetFilterBar');
  });
  it('Price Drops: Theme and Price boxes, no Sort or Stock box, its own Store and drop boxes kept', () => {
    const src = read('src/app/lab/price-drops/page.tsx');
    expect(src).toContain('<SetFilterBar');
    expect(src).toContain('hideSort');
    expect(src).not.toMatch(/showStock/);
    expect(src).toContain('name="store"');
    expect(src).toContain('name="pct"');
    expect(src).toContain('r.new_price >= priceBand.min');
  });
  it('Retiring Soon: Theme and Price boxes, no Sort or Stock box, filtered on the cached list', () => {
    const src = read('src/app/lab/retiring-soon/page.tsx');
    expect(src).toContain('<SetFilterBar');
    expect(src).toContain('hideSort');
    expect(src).not.toMatch(/showStock/);
    expect(src).toContain('allResults.filter(');
    expect(src).toContain('r.best_price >= priceBand.min');
  });
  it('Budget Calculator: Theme box only; its own Min and Max box stays', () => {
    const src = read('src/app/lab/budget-calculator/page.tsx');
    expect(src).toContain('<SetFilterBar');
    expect(src).toContain('hidePrice');
    expect(src).toContain('hideSort');
    expect(src).not.toMatch(/showStock/);
    expect(src).toContain('<BudgetForm');
    expect(src).toContain('r.theme === themeFilter');
  });
});
