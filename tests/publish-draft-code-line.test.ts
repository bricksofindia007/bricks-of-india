// The affiliate code line goes after the real end of the sentence. A dot inside LEGO.in, LEGO.com, a web address or a price
// such as ₹500.in is not an end.
import { describe, it, expect } from 'vitest';
import { prePublishAutoFix, sentenceEndFrom, insertAfterSentence, looksLikeBrokenCodeLine } from '../src/lib/publish-draft';

const CODE = 'Code ABHINAV12 takes 12% off full-price sets at Toycra, minimum order ₹500.';

// A text with the code line inside the LEGO.in sentence.
const PUBLISHED_BROKEN = 'The sample set costs ₹10,000 on Toycra (₹9,500 on LEGO. Code ABHINAV12 takes 12% off full-price sets at Toycra, minimum order ₹500.in, sold out).\nVerdict: WAIT.';
// The same sentence before the break: LEGO.in is one word, so the sentence ends at "stock).".
const CLEAN_SOURCE = 'The sample set costs ₹10,000 on Toycra (₹9,500 on LEGO.in, sold out).\nVerdict: WAIT.';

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

describe('the code line in a sentence', () => {
  it('a text with the code line joined to LEGO.in is recognised as broken', () => {
    expect(looksLikeBrokenCodeLine(PUBLISHED_BROKEN)).toBe(true);
    expect(looksLikeBrokenCodeLine(CLEAN_SOURCE)).toBe(false);
  });

  it('the code line goes after the real end of the sentence, word for word, and the text stays otherwise the same', () => {
    const out = prePublishAutoFix(CLEAN_SOURCE, { source_title: 'Lego Eiffel Tower 10307', draft_title: null }, '10307');
    expect(out).toContain('sold out). ' + CODE + '\nVerdict: WAIT.');
    expect(out).toContain('LEGO.in, sold out)');
    expect(looksLikeBrokenCodeLine(out)).toBe(false);
  });

  it('the price-only branch puts the line after the sentence that holds the price, not after a dot in a store name', () => {
    const src = 'Priced at ₹10,000 for three weeks. The build is good.';
    const out = insertAfterSentence(src, /₹[\d,]+/, 'Available at LEGO.in and Toycra (code ABHINAV12 takes 12% off full-price sets at Toycra, minimum order ₹500).');
    expect(out).toBe('Priced at ₹10,000 for three weeks. Available at LEGO.in and Toycra (code ABHINAV12 takes 12% off full-price sets at Toycra, minimum order ₹500). The build is good.');
  });

  it('a text with no sentence end after the match is left unchanged', () => {
    expect(insertAfterSentence('Toycra with no end', /Toycra\b/i, CODE)).toBe('Toycra with no end');
  });

  it('a sentence that ends at LEGO. before the offer sentence is not the broken shape', () => {
    expect(looksLikeBrokenCodeLine('Sold at LEGO. Code ABHINAV12 takes 12% off full-price sets at Toycra, minimum order ₹500.')).toBe(false);
  });

  it('the price line still ends with the offer sentence, word for word', () => {
    const out = prePublishAutoFix('The sample set costs ₹10,000.', { source_title: 'Lego Sample 10001', draft_title: null }, '10001');
    expect(out).toContain('(code ABHINAV12 takes 12% off full-price sets at Toycra, minimum order ₹500).');
  });
});

