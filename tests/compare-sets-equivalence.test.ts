// the compact list gives the same results, in the same order, as the matcher it replaced,
// on the full catalogue size (26,670 sets). The old matcher is kept here as the reference. Sizes and times go to MEASURE_OUT2.
import { describe, it, expect } from 'vitest';
import { writeFileSync } from 'node:fs';
import { compactSearchList, matchSets, type SetFields } from '../src/lib/compare-sets';

type OldRow = SetFields & { id: string };
const has = (value: string | null | undefined, text: string) => (value ?? '').toLowerCase().includes(text.toLowerCase());
function oldMatchSets(list: OldRow[], opts: { q?: string; theme?: string; numbers?: Set<string> }): OldRow[] {
  return list
    .filter((r) => (!opts.numbers || opts.numbers.has(r.set_number)))
    .filter((r) => !opts.q || has(r.name, opts.q) || has(r.theme, opts.q) || has(r.set_number, opts.q))
    .filter((r) => !opts.theme || has(r.theme, opts.theme))
    .sort((a, b) => ((b.year ?? 0) - (a.year ?? 0)) || (a.set_number < b.set_number ? -1 : a.set_number > b.set_number ? 1 : 0));
}

const WORDS = ['Castle', 'Space', 'Ninja', 'Friends', 'Star', 'Wars', 'City', 'Train', 'Dragon', 'Ocean', 'Garden', 'Technic', 'Speed', 'Brick', 'Mini', 'Hero'];
const THEMES = Array.from({ length: 150 }, (_, i) => `${WORDS[i % WORDS.length]} ${['Series', 'Collection', 'Line', 'World'][i % 4]} ${i}`);
const N = 26670;
function catalogue(): OldRow[] {
  const out: OldRow[] = [];
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  for (let i = 0; i < N; i++) {
    const number = String(1000 + i * 3 + (i % 7)); // unique, 4-5 digits
    const theme = rnd() < 0.01 ? '' : THEMES[Math.floor(rnd() * THEMES.length)];
    const year = rnd() < 0.02 ? null : 1958 + Math.floor(rnd() * 69);
    const name = `${WORDS[Math.floor(rnd() * WORDS.length)]} ${WORDS[Math.floor(rnd() * WORDS.length)]} ${i}`;
    out.push({ id: `uuid-${i}`, set_number: number, name, theme, year });
  }
  return out;
}

describe('compare list: the compact matcher agrees with the old one on 26,670 sets', () => {
  const rows = catalogue();
  const compact = compactSearchList(rows);
  const priced = new Set(rows.filter((_, i) => i % 29 === 0).map((r) => r.set_number)); // stands in for a price range
  const cases: { label: string; opts: { q?: string; theme?: string; numbers?: Set<string> } }[] = [
    { label: 'text', opts: { q: 'castle' } },
    { label: 'theme', opts: { theme: 'Speed Series' } },
    { label: 'number', opts: { q: '1003' } },
    { label: 'price range (set numbers)', opts: { numbers: priced } },
    { label: 'no filter', opts: {} },
    { label: 'text and theme', opts: { q: 'star', theme: 'World' } },
  ];
  const report: Record<string, unknown> = { sets: N, compactBytes: JSON.stringify(compact).length, cases: {} as Record<string, unknown> };

  for (const c of cases) {
    it(`same results and order: ${c.label}`, () => {
      const t0 = performance.now();
      const want = oldMatchSets(rows, c.opts).map((r) => r.set_number);
      const t1 = performance.now();
      const got = matchSets(compact, c.opts).map((r) => r.n);
      const t2 = performance.now();
      expect(got.length).toBe(want.length);
      expect(got).toEqual(want);
      (report.cases as Record<string, unknown>)[c.label] = { matched: got.length, oldMs: +(t1 - t0).toFixed(1), newMs: +(t2 - t1).toFixed(1) };
    });
  }

  it('stores the list in display order, each theme once, with no internal id', () => {
    expect(compact.themes.length).toBe(new Set(rows.map((r) => r.theme)).size);
    const body = JSON.stringify(compact);
    expect(body).not.toContain('uuid-');
    const t0 = performance.now();
    const back = JSON.parse(body) as typeof compact;
    const readMs = performance.now() - t0;
    report.readParseMs = +readMs.toFixed(1);
    report.themesStored = compact.themes.length;
    if (process.env.MEASURE_OUT2) writeFileSync(process.env.MEASURE_OUT2, JSON.stringify(report, null, 2));
    expect(back.rows.length).toBe(N);
  });
});
