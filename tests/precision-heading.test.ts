import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

describe('the precision page has one main heading, with the same words and look', () => {
  const src = readFileSync('src/app/precision/page.tsx', 'utf8');
  it('the first sentence is the h1', () => {
    expect(src).toMatch(/<h1 className="font-serif text-2xl font-extrabold leading-snug text-neutral-900 sm:text-3xl">\s*Thank you/);
    expect(src).not.toMatch(/<p className="font-serif text-2xl font-extrabold[^"]*">\s*Thank you/);
  });
  it('the page has exactly one h1', () => {
    expect((src.match(/<h1[\s>]/g) ?? []).length).toBe(1);
  });
});
