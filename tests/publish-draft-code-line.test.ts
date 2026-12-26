// The affiliate code line goes after the real end of the sentence. A dot inside LEGO.in, LEGO.com, a web address or a price
// such as ₹500.in is not an end. The real broken texts (live reviews and news, found by a read-only query) are the cases.
import { describe, it, expect } from 'vitest';
import { prePublishAutoFix, sentenceEndFrom, insertAfterSentence, looksLikeBrokenCodeLine } from '../src/lib/publish-draft';

const CODE = 'Code ABHINAV12 takes 12% off full-price sets at Toycra, minimum order ₹500.';

// The text as it was published (the review of one set, live). The code line sits inside the LEGO.in sentence.
const PUBLISHED_BROKEN = 'At review, it was priced at ₹12,499 on Toycra (₹11,399 on LEGO. Code ABHINAV12 takes 12% off full-price sets at Toycra, minimum order ₹500.in, out of stock).\nVerdict: WAIT.';
// The same sentence before the break: LEGO.in is one word, so the sentence ends at "stock).".
const CLEAN_SOURCE = 'At review, it was priced at ₹12,499 on Toycra (₹11,399 on LEGO.in, out of stock).\nVerdict: WAIT.';

describe('sentenceEndFrom', () => {
  it('a dot inside LEGO.in or LEGO.com is not the end of a sentence', () => {
    const t = 'sold on LEGO.in and LEGO.com. Done.';
    expect(t.slice(0, sentenceEndFrom(t, 0))).toBe('sold on LEGO.in and LEGO.com.');
  });

  it('a dot inside a price such as ₹500.in is not an end; a decimal is not an end', () => {
    const t = 'minimum ₹500.in, then 1.5 kg. End';
    expect(t.slice(0, sentenceEndFrom(t, 0))).toBe('minimum ₹500.in, then 1.5 kg.');
  });

  it('a dot at the end of the text is an end; a line break ends the search', () => {
    expect(sentenceEndFrom('ends here.', 0)).toBe(10);
    expect(sentenceEndFrom('no end here\nnext.', 0)).toBe(-1);
  });
});

describe('the code line on the real broken text', () => {
  it('a text with the code line joined to LEGO.in is recognised as broken', () => {
    expect(looksLikeBrokenCodeLine(PUBLISHED_BROKEN)).toBe(true);
    expect(looksLikeBrokenCodeLine(CLEAN_SOURCE)).toBe(false);
  });

  it('the code line goes after the real end of the sentence, word for word, and the text stays otherwise the same', () => {
    const out = prePublishAutoFix(CLEAN_SOURCE, { source_title: 'Lego Eiffel Tower 10307', draft_title: null }, '10307');
    expect(out).toContain('out of stock). ' + CODE + '\nVerdict: WAIT.');
    expect(out).toContain('LEGO.in, out of stock)');
    expect(looksLikeBrokenCodeLine(out)).toBe(false);
  });

  it('the price-only branch puts the line after the sentence that holds the price, not after a dot in a store name', () => {
    const src = 'Priced at ₹12,499 for three weeks. The build is good.';
    const out = insertAfterSentence(src, /₹[\d,]+/, 'Available at LEGO.in and Toycra (code ABHINAV12 takes 12% off full-price sets at Toycra, minimum order ₹500).');
    expect(out).toBe('Priced at ₹12,499 for three weeks. Available at LEGO.in and Toycra (code ABHINAV12 takes 12% off full-price sets at Toycra, minimum order ₹500). The build is good.');
  });

  it('a text with no sentence end after the match is left unchanged', () => {
    expect(insertAfterSentence('Toycra with no end', /Toycra\b/i, CODE)).toBe('Toycra with no end');
  });
});

