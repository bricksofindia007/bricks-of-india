import { describe, expect, it } from 'vitest';
import { answerOne, answerTwo, historyFacts, inr, quartiles, themeMedians, type AnswerFacts, type HistoryRow } from '@/lib/set-answers';
import { answerFaqs, answerFaqsSafe, type AnswerList } from '@/lib/set-answers-copy';

const TODAY = '2026-12-24';
const base: AnswerFacts = { best: 1000, lo: null, hi: null, lu: null, full: 1200, firstAt: '2026-06-01', pieces: 500, theme: 'City', gwp: false };
const f = (p: Partial<AnswerFacts>) => ({ ...base, ...p });

describe('inr', () => {
  it('groups digits the Indian way', () => {
    expect(inr(999)).toBe('999');
    expect(inr(2997)).toBe('2,997');
    expect(inr(124999)).toBe('1,24,999');
    expect(inr(1234567)).toBe('12,34,567');
  });
});

describe('quartiles', () => {
  it('matches Python statistics.quantiles(n=4) exclusive', () => {
    expect(quartiles([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toEqual([2.75, 5.5, 8.25]);
  });
});

describe('question one: each case', () => {
  it('above lego.in full price', () => {
    const a = answerOne(f({ best: 1300, full: 1200, lo: 1100, legoOut: true }), TODAY);
    expect(a?.kase).toBe('above LEGO');
    expect(a?.text).toBe("Not really. It's ₹100 over lego.in's full price of ₹1,200, and lego.in is out of stock. That's the price of not waiting. Patience is free. We checked.");
  });
  it('above lego.in full price is no question when lego.in\'s own row is in stock', () => {
    expect(answerOne(f({ best: 1300, full: 1200, lo: 1100, legoOut: false }), TODAY)).toBeNull();
  });
  it('an empty sale column makes the full price the price itself: never cheaper', () => {
    expect(answerOne(f({ best: 1200, full: 1200, lo: 1200, hi: 1200 }), TODAY)?.kase).toBe('never cheaper');
  });
  it('too new hides the question', () => {
    expect(answerOne(f({ firstAt: '2026-12-01', lo: 900 }), TODAY)).toBeNull();
  });
  it('older low price with no stock record, 5% or more under', () => {
    const a = answerOne(f({ best: 1000, full: 1200, lu: 950, lo: 1000 }), TODAY);
    expect(a?.kase).toBe('older low, stock unknown');
    expect(a?.text).toBe("It's 16% under lego.in's full price of ₹1,200. We'll take it.");
  });
  it('lowest in stock, 10% or more under', () => {
    const a = answerOne(f({ best: 1000, full: 1200, lo: 1000, hi: 1000 }), TODAY);
    expect(a?.kase).toBe('lowest, 10%+ off');
    expect(a?.text).toBe("Yes. It's the lowest in-stock price we've recorded, and 16% under lego.in's full price of ₹1,200. Your wallet can stop pretending to think about it.");
  });
  it('lowest in stock, 1 to 9% under', () => {
    const a = answerOne(f({ best: 1100, full: 1200, lo: 1100, hi: 1100 }), TODAY);
    expect(a?.kase).toBe('lowest, small cut');
    expect(a?.text).toBe("It's the lowest in-stock price we've recorded, 8% under lego.in's full price of ₹1,200. Not a heist. Still a win.");
  });
  it('lowest in stock, no cut, has cost more', () => {
    const a = answerOne(f({ best: 1200, full: 1201, lo: 1200, hi: 1400 }), TODAY);
    expect(a?.kase).toBe('lowest, no cut');
    expect(a?.text).toBe("It's the lowest in-stock price we've recorded. It has cost more. Your timing is excellent, for once.");
  });
  it('full price, never less in stock', () => {
    const a = answerOne(f({ best: 1200, full: 1200, lo: 1200, hi: 1200 }), TODAY);
    expect(a?.kase).toBe('never cheaper');
    expect(a?.text).toBe("It's lego.in's full price, and we've never recorded it in stock for less. If you're waiting for a discount, bring a book.");
  });
  it('10% or more under, but has been lower', () => {
    const a = answerOne(f({ best: 1000, full: 1200, lo: 900, hi: 1000 }), TODAY);
    expect(a?.kase).toBe('good, been lower');
    expect(a?.text).toBe("Good, not legendary. It's 16% under lego.in's full price of ₹1,200. But we've recorded it in stock at ₹900, and your wallet deserves to know that.");
  });
  it('less than 10% under, has been lower', () => {
    const a = answerOne(f({ best: 1000, full: 1050, lo: 900, hi: 1000 }), TODAY);
    expect(a?.kase).toBe('been lower');
    expect(a?.text).toBe("You can do better, if you can wait. We've recorded it in stock at ₹900. No promises it goes back there.");
  });
  it('within 5% of the lowest', () => {
    const a = answerOne(f({ best: 1020, full: 1200, lo: 1000, hi: 1020 }), TODAY);
    expect(a?.kase).toBe('close to lowest');
    expect(a?.text).toBe("Close to the best. The lowest in-stock price we've recorded is ₹1,000, so you're ₹20 away from perfect. We'd let it go. Probably.");
  });
});

describe('question two: each case', () => {
  const medians = { City: 2.0 };
  it('below, above and normal, and left out cases', () => {
    expect(answerTwo(f({ best: 800, pieces: 500 }), medians)?.kase).toBe('below');
    expect(answerTwo(f({ best: 1000, pieces: 500 }), medians)?.kase).toBe('normal');
    expect(answerTwo(f({ best: 1200, pieces: 500 }), medians)?.kase).toBe('above');
    expect(answerTwo(f({ pieces: 99 }), medians)).toBeNull();
    expect(answerTwo(f({ gwp: true }), medians)).toBeNull();
    expect(answerTwo(f({ theme: 'Trains' }), medians)).toBeNull();
  });
  it('uses the approved wording', () => {
    expect(answerTwo(f({ best: 1000, pieces: 500 }), medians)?.text).toBe('₹2.00. The City sets we track usually sit around ₹2.00, so this one is perfectly normal. No drama. Rare, for LEGO.');
  });
});

describe('the sets this must never show', () => {
  it('75404 is never shown at 2,997 as an in-stock price', () => {
    const rows = [{ set_id: '75404', store_id: 'mybrickhouse', price_inr: 2997, in_stock: false, recorded_at: '2026-06-01T10:00:00Z' }];
    const facts = historyFacts(rows, new Set(['mybrickhouse']));
    expect(facts.get('75404')?.lo).toBeNull();
    expect(facts.get('75404')?.hi).toBeNull();
    expect(facts.get('75404')?.lu).toBeNull();
  });
  it('uses lego.in\'s current full price, not an outdated stored MRP', () => {
    const list: AnswerList = { built: TODAY, sets: { '99001': { lo: 1000, hi: 1000, lu: null, firstAt: '2026-06-01' } }, medians: {}, left: [] };
    const faqs = answerFaqs(
      { set_number: '99001', name: 'Test Set', theme: 'City', pieces: 500 },
      { best_price_inr: 1000, best_scraped_at: '2026-12-24T06:00:00Z' },
      [{ set_id: '99001', store_id: 'mybrickhouse', price_inr: 1000, compare_at_price_inr: 1200, in_stock: true, product_url: null, scraped_at: '2026-12-24T06:00:00Z' }],
      list,
      new Date('2026-12-24T08:00:00Z'),
    );
    expect(faqs[0].a).toContain("16% under lego.in's full price of ₹1,200");
  });
  it('a best price older than 30 hours hides both questions', () => {
    const list: AnswerList = { built: TODAY, sets: { '99001': { lo: 1000, hi: 1000, lu: null, firstAt: '2026-06-01' } }, medians: { City: 2 }, left: [] };
    const faqs = answerFaqs(
      { set_number: '99001', name: 'Test Set', theme: 'City', pieces: 500 },
      { best_price_inr: 1000, best_scraped_at: '2026-12-22T00:00:00Z' },
      [{ set_id: '99001', store_id: 'mybrickhouse', price_inr: 1000, compare_at_price_inr: 1200, in_stock: true, product_url: null, scraped_at: '2026-12-24T06:00:00Z' }],
      list,
      new Date('2026-12-24T08:00:00Z'),
    );
    expect(faqs).toEqual([]);
  });
  it('an empty sale column on lego.in gives its price as the full price, and an out-of-stock lego.in row only then says so', () => {
    const list: AnswerList = { built: TODAY, sets: { '99001': { lo: 1000, hi: 1000, lu: null, firstAt: '2026-06-01' } }, medians: { City: 2 }, left: [] };
    const base = { set_number: '99001', name: 'Test Set', theme: 'City', pieces: 500 };
    const summary = { best_price_inr: 1100, best_scraped_at: '2026-12-24T06:00:00Z' };
    const now = new Date('2026-12-24T08:00:00Z');
    const legoRow = (inStock: boolean) => [{ set_id: '99001', store_id: 'mybrickhouse', price_inr: 1000, compare_at_price_inr: null, in_stock: inStock, product_url: null, scraped_at: '2026-12-24T06:00:00Z' }];
    // lego.in is out of stock at 1000 and our best is 1100: above its full price, and lego.in's own row says it is out of stock.
    const outQ = answerFaqs(base, summary, legoRow(false), list, now);
    expect(outQ[0]?.a).toContain('lego.in is out of stock');
    // The same numbers with lego.in in stock: no above-LEGO question.
    const inQ = answerFaqs(base, summary, legoRow(true), list, now);
    expect(inQ.some((q) => q.a.includes('lego.in is out of stock'))).toBe(false);
  });
});

describe('a failed list read hides the two questions and never throws', () => {
  const base = { set_number: '99001', name: 'Test Set', theme: 'City', pieces: 500 };
  const summary = { best_price_inr: 1000, best_scraped_at: '2026-12-24T06:00:00Z' };
  const row = [{ set_id: '99001', store_id: 'mybrickhouse', price_inr: 1000, compare_at_price_inr: 1200, in_stock: true, product_url: null, scraped_at: '2026-12-24T06:00:00Z' }];
  const now = new Date('2026-12-24T08:00:00Z');
  it('returns no questions when the loader throws', async () => {
    expect(await answerFaqsSafe(base, summary, row, () => Promise.reject(new Error('read failed')), now)).toEqual([]);
  });
  it('returns the questions when the loader works', async () => {
    const list: AnswerList = { built: TODAY, sets: { '99001': { lo: 1000, hi: 1000, lu: null, firstAt: '2026-06-01' } }, medians: { City: 2 }, left: [] };
    expect((await answerFaqsSafe(base, summary, row, async () => list, now)).length).toBeGreaterThan(0);
  });
});

describe('fixture of 40 sets: every number recomputed from the raw rows', () => {
  // Deterministic fixture: 44 sets over 3 themes, with lows, highs, older prices and full prices.
  const themes = ['City', 'Creator', 'Technic'];
  const sets = Array.from({ length: 44 }, (_, i) => ({
    set_number: String(70000 + i),
    name: `Set ${i}`,
    theme: themes[i % 3],
    pieces: 120 + ((i * 37) % 900),
    best: 500 + ((i * 113) % 4000),
    full: 600 + ((i * 131) % 4200),
    lo: 400 + ((i * 97) % 4000),
    hi: 900 + ((i * 53) % 4500),
    lu: i % 5 === 0 ? 350 + i * 7 : null,
    first: `2026-${String(1 + (i % 6)).padStart(2, '0')}-0${1 + (i % 8)}`,
  }));
  const rowsFor = (s: (typeof sets)[number]) => {
    const r: HistoryRow[] = [
      { set_id: s.set_number, store_id: 'mybrickhouse', price_inr: s.lo, in_stock: true, recorded_at: `${s.first}T08:00:00Z` },
      { set_id: s.set_number, store_id: 'mybrickhouse', price_inr: s.hi, in_stock: true, recorded_at: `${s.first}T09:00:00Z` },
    ];
    if (s.lu !== null) r.push({ set_id: s.set_number, store_id: 'mybrickhouse', price_inr: s.lu, in_stock: null, recorded_at: `${s.first}T10:00:00Z` });
    return r;
  };
  const rows = sets.flatMap(rowsFor);
  const facts = historyFacts(rows, new Set(['mybrickhouse']));
  const medianInput = sets.map((s) => ({ theme: s.theme, pieces: s.pieces, gwp: false, best: s.best }));
  const { medians } = themeMedians(medianInput);

  it('recomputes every sentence number from the raw rows', () => {
    let checked = 0;
    for (const s of sets) {
      const fa = facts.get(s.set_number)!;
      const af: AnswerFacts = { best: s.best, lo: fa.lo, hi: fa.hi, lu: fa.lu, full: s.full, firstAt: fa.firstAt, pieces: s.pieces, theme: s.theme, gwp: false };
      const one = answerOne(af, TODAY);
      if (one) {
        checked++;
        const lo = Math.min(fa.lo ?? s.best, s.best);
        for (const p of one.text.matchAll(/(\d+)% under/g)) {
          expect(Math.floor((1 - s.best / s.full) * 100 + 1e-9)).toBe(Number(p[1]));
        }
        if (one.text.includes('lowest in-stock price we\'ve recorded is')) {
          expect(one.text).toContain(`₹${inr(lo)}`);
        }
        if (one.text.includes('over lego.in')) {
          expect(one.text).toContain(`₹${inr(s.best - s.full)}`);
        }
      }
      const two = answerTwo(af, medians);
      if (two) {
        checked++;
        expect(two.text.startsWith(`₹${(s.best / s.pieces).toFixed(2)}.`)).toBe(true);
      }
    }
    expect(checked).toBeGreaterThan(40);
  });
});

describe('themeMedians', () => {
  it('leaves out a theme with fewer than 10 priced sets and one too mixed', () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({ theme: 'Small', pieces: 200, gwp: false, best: 1000 + i }));
    expect(themeMedians(rows).medians.Small).toBeUndefined();
    const wide = Array.from({ length: 12 }, (_, i) => ({ theme: 'Wide', pieces: 200, gwp: false, best: 100 * (i + 1) * (i + 1) }));
    expect(themeMedians(wide).left).toContain('Wide');
  });
});
