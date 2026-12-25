import { describe, it, expect } from 'vitest';

// The report's text check. The planted text is a test string, not private text.
const mod = await import('../scripts/ci/private-leak-report.mjs');
const { fingerprintHits, fingerprintOf, loadFingerprints, normalizeText, FP_WINDOW } = mod as unknown as {
  fingerprintHits: (added: { file: string; text: string }[], set: Set<string>) => { file: string; windows: number }[];
  fingerprintOf: (w: string) => string;
  loadFingerprints: (t: string) => Set<string>;
  normalizeText: (t: string) => string;
  FP_WINDOW: number;
};

const PLANTED = 'Planted test sentence that stands in for a private drafting rule, long enough to hold several windows of sixty characters each.';

function listFor(text: string): Set<string> {
  const s = normalizeText(text);
  const lines = ['# comment line, ignored'];
  for (let i = 0; i + FP_WINDOW <= s.length; i++) lines.push(fingerprintOf(s.slice(i, i + FP_WINDOW)));
  return loadFingerprints(lines.join('\n'));
}

describe('the text check finds a copied run of private text at any position', () => {
  const set = listFor(PLANTED);

  it('a copied run at an offset that is not a multiple of 60 is found', () => {
    const hits = fingerprintHits([{ file: 'docs/new.md', text: 'intro words ' + PLANTED.slice(7, 97) + ' tail' }], set);
    expect(hits.length).toBe(1);
    expect(hits[0].file).toBe('docs/new.md');
    expect(hits[0].windows).toBeGreaterThan(0);
  });

  it('unrelated text is not reported', () => {
    const hits = fingerprintHits([{ file: 'docs/other.md', text: 'An ordinary sentence about LEGO sets and Indian prices, nothing from the private list at all.' }], set);
    expect(hits.length).toBe(0);
  });

  it('comment lines in the list are ignored and never match', () => {
    expect(loadFingerprints('# head\n\nabc\n').has('# head')).toBe(false);
    expect(loadFingerprints('# head\n\nabc\n').has('abc')).toBe(true);
  });
});
