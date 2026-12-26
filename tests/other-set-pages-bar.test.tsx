// The shared bar on the other pages that show sets: only the boxes that work on each page.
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
  it('Upcoming has the Theme box only, filtered on the shared copy (no read per click)', () => {
    const src = read('src/app/upcoming-sets/page.tsx');
    expect(src).toContain('<SetFilterBar');
    expect(src).toContain('hidePrice');
    expect(src).toContain('hideSort');
    expect(src).toContain('filterUpcomingGroups(allGroups, themeFilter)');
    expect(src).not.toMatch(/showStock/);
  });
  it('Price Drops: Theme and Price boxes, no Sort or Stock box, its own Store and drop boxes kept', () => {
    const src = read('src/app/lab/price-drops/page.tsx');
    expect(src).toContain('<SetFilterBar');
    expect(src).toContain('hideSort');
    expect(src).not.toMatch(/showStock/);
    expect(src).toContain("name: 'store'");
    expect(src).toContain("name: 'pct'");
    expect(src).toContain('extraSelects');
    expect(src).not.toContain('>Filter<');
    expect(src).not.toMatch(/<form method="get"/);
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
    expect(src).not.toContain('SETS_PRICE_BANDS');
    expect(src).toContain('No sets match your filters.');
  });
});

describe('extra boxes and the empty lists', () => {
  it('extraSelects draws the page\'s own boxes after Price, in the same bar, with their own options', () => {
    const html = renderToStaticMarkup(
      <SetFilterBar
        {...base}
        extraSelects={[{ name: 'store', label: 'Store', value: '', options: [{ value: '', label: 'All Stores' }, { value: 'toycra', label: 'Toycra' }] }]}
      />,
    );
    expect(html).toContain('name="store"');
    expect(html).toContain('All Stores');
    expect(html).toContain('Toycra');
    expect(html.indexOf('sfb-price')).toBeLessThan(html.indexOf('name="store"'));
  });
  it('Clear shows when showClear is set, even with no shared box chosen', () => {
    const html = renderToStaticMarkup(<SetFilterBar {...base} showClear clearTo="/lab/price-drops" />);
    expect(html).toContain('Clear');
    expect(html).toContain('href="/lab/price-drops"');
  });
  it('Retiring Soon: with a filter chosen an empty list says what Sets says; without one it keeps its own line', () => {
    const src = read('src/app/lab/retiring-soon/page.tsx');
    expect(src).toContain('themeFilter || priceBand ? \'No sets match your filters.\'');
    expect(src).toContain('No sets retiring in the next 90 days. Check back soon.');
  });
  it('Budget Calculator: the Theme box lists the themes of the chosen budget, plus the chosen one', () => {
    const src = read('src/app/lab/budget-calculator/page.tsx');
    expect(src).toContain('const budgetThemes = new Set(results.map');
    expect(src).toContain('budgetThemes.add(themeFilter)');
  });
});

describe('the chosen theme stays in the Theme box', () => {
  it('Retiring Soon and Price Drops add the chosen theme to the options when nothing matches', () => {
    expect(read('src/app/lab/retiring-soon/page.tsx')).toContain('themeFilter || null');
    expect(read('src/app/lab/price-drops/page.tsx')).toContain('[...allThemes, themeFilter]');
  });
});
