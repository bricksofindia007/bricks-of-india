// Pinned output for every generated line that carries a store name. The expected text is what those lines produced
// before they read the shared display-name file. These tests check the output, not the source.
import { describe, it, expect, vi } from 'vitest';
// With the private text in place, the real module is used (the pins are checked against the text the site uses).
// Without it, the stand-in stands in and the text checks below are skipped.
vi.mock('../src/lib/prompts/drafting-text', async (importOriginal) => {
  const priv = (await import('./drafting-private')).PRIVATE_DRAFTING_TEXT;
  return priv ? await importOriginal() : (await import('./drafting-stand-in')).STAND_IN;
});
import { buildSystemPrompt, buildUserPrompt } from '../src/lib/prompts/draft-prompt';
import { setMetaDescription } from '../src/lib/utils';
import { buildIndiaPriceContext } from '../src/lib/generate-body';
import { STORE_NAMES } from '../src/lib/price-summary';
import { PRIVATE_DRAFTING_TEXT } from './drafting-private';
import { AFFILIATE_NOTE } from '../src/lib/affiliate-disclosure';
const describeText = PRIVATE_DRAFTING_TEXT ? describe : describe.skip;

// Fake client: the store registry read (enabled ids) and price rows read with .in() on the enabled store ids.
export function storeDb(rows: Record<string, unknown>[], enabled: string[]) {
  return {
    from(table: string) {
      let data: any[] = table === 'stores' ? enabled.map((id) => ({ id })) : rows;
      const q: any = {
        select: () => q,
        eq: () => q,
        in: (col: string, vals: string[]) => { data = data.filter((r) => vals.includes(r[col] as string)); return q; },
        then: (res: (v: unknown) => void) => res({ data, error: null }),
      };
      return q;
    },
  };
}

// The prompt lines are in the system prompt (the voice examples and the output rules). buildUserPrompt does not
// include them; its store text comes in through the price context, which the caller builds.
describeText('draft prompt lines that carry store names (system prompt output)', () => {
  const sys = buildSystemPrompt();
  const pins = [
    '2. Indian stores (Toycra, LEGO.in, Amazon India, Flipkart) OR "import only"',
    'Toycra and LEGO.in will likely stock it 4–6 weeks after global launch.',
    'At ₹X,XXX, that\'s 18 months of Netflix. Toycra/lego.in will list it...',
    '"In India, the LEGO Eiffel Tower (10307) is available at LEGO.in for ₹65,999. Toycra has it for ₹61,500.',
    'LEGO.in and Toycra are the stores to watch',
    '- Always mention both stores: LEGO.in and Toycra — even if only one has a current price.',
    `- Always include the Toycra code line exactly: "${AFFILIATE_NOTE}"`,
  ];
  for (const p of pins) {
    it(`contains: ${p.slice(0, 60)}…`, () => {
      expect(sys).toContain(p);
    });
  }
  it('the user prompt carries no store-name line from these constants', () => {
    const user = buildUserPrompt({
      format: 'news', sourceTitle: 'T', sourceUrl: 'https://x', sourcePublishedAt: null,
      setNumber: '10307', fullBody: null, sourceExcerpt: null, indiaPriceContext: '', forceOpinionTake: false,
    } as never);
    expect(user).not.toMatch(/LEGO\.in|Toycra/);
  });
});

describeText('meta description', () => {
  it('pinned text for a set name', () => {
    expect(setMetaDescription('Creative Brick Box')).toBe('Find the best price for Creative Brick Box in India. Compare prices across Toycra and LEGO.in.');
  });
});

describeText('India price context lines', () => {
  it('pinned lines, mybrickhouse (LEGO.in) first, then toycra, with the stock note', async () => {
    const rows = [
      { store_id: 'toycra', price_inr: 41199, in_stock: true },
      { store_id: 'mybrickhouse', price_inr: 41500, in_stock: false },
    ];
    const out = await buildIndiaPriceContext(storeDb(rows, ['mybrickhouse', 'toycra']) as never, '10307', 'Eiffel Tower');
    expect(out).toContain('INDIA PRICE DATA — use these exact figures, do not calculate:\n  LEGO.in: ₹41,500 (may be out of stock)\n  Toycra: ₹41,199');
  });
});

describeText('the store names constant', () => {
  it('pinned display names', () => {
    expect(STORE_NAMES).toEqual({ mybrickhouse: 'LEGO.in', toycra: 'Toycra' });
  });
});
