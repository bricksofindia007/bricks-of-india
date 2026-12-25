// Page rules for every pull request (scripts/ci/page-html-rules.mjs). Each rule is tested with a page that breaks it.
import { describe, it, expect } from 'vitest';
import { pageProblems, h1Count, jsonLdProblems, isDoubled, overLine } from '../scripts/ci/page-html-rules.mjs';

const CLEAN = `<!DOCTYPE html><html><head>
<title>LEGO 10307 Eiffel Tower price in India | Bricks of India</title>
<meta name="description" content="Compare the price of LEGO 10307 Eiffel Tower across Indian stores, checked daily.">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"LEGO 10307"}</script>
</head><body><h1>LEGO 10307 Eiffel Tower</h1><p>Body.</p></body></html>`;

describe('page rules', () => {
  it('a clean page has no problems', () => {
    expect(pageProblems(CLEAN)).toEqual([]);
  });

  it('two h1 elements fail, and none fails', () => {
    expect(pageProblems(CLEAN.replace('</body>', '<h1>Again</h1></body>')).join(' ')).toMatch(/2 <h1> elements/);
    expect(pageProblems(CLEAN.replace('<h1>LEGO 10307 Eiffel Tower</h1>', '')).join(' ')).toMatch(/0 <h1> elements/);
  });

  it('a heading with attributes still counts as an h1', () => {
    expect(h1Count('<h1 class="x">a</h1><h1>b</h1>')).toBe(2);
  });

  it('structured data that does not parse fails', () => {
    const bad = CLEAN.replace('{"@context":"https://schema.org","@type":"Product","name":"LEGO 10307"}', '{"@context": oops}');
    expect(jsonLdProblems(bad).join(' ')).toMatch(/not valid JSON/);
  });

  it('structured data with no @type or @context fails', () => {
    expect(jsonLdProblems('<script type="application/ld+json">{"name":"x"}</script>').join(' ')).toMatch(/no @context or @type/);
  });

  it('a doubled title fails', () => {
    const page = CLEAN.replace('LEGO 10307 Eiffel Tower price in India | Bricks of India', 'Compare prices Compare prices');
    expect(pageProblems(page).join(' ')).toMatch(/title is doubled/);
  });

  it('a title with the brand suffix twice fails', () => {
    const page = CLEAN.replace('| Bricks of India', '| Bricks of India | Bricks of India');
    expect(pageProblems(page).join(' ')).toMatch(/brand suffix twice/);
  });

  it('a doubled description fails, and a missing one fails', () => {
    const doubled = CLEAN.replace(
      'Compare the price of LEGO 10307 Eiffel Tower across Indian stores, checked daily.',
      'Compare the price of LEGO 10307 compare the price of LEGO 10307',
    );
    expect(pageProblems(doubled).join(' ')).toMatch(/description is doubled/);
    expect(pageProblems(CLEAN.replace(/<meta name="description"[^>]*>/, '')).join(' ')).toMatch(/no meta description/);
  });

  it('isDoubled is about the same words twice, not any repeat', () => {
    expect(isDoubled('buy a set buy a set')).toBe(true);
    expect(isDoubled('buy a set and buy a brick')).toBe(false);
  });
});

describe('weight line', () => {
  const lines = { '/': 1000 };

  it('is over the line only above it', () => {
    expect(overLine('/', 1000, lines)).toBeNull();
    expect(overLine('/', 1001, lines)).toMatch(/its line is 1000 bytes/);
  });

  it('a route with no line is not checked', () => {
    expect(overLine('/deals', 999999, lines)).toBeNull();
  });
});
