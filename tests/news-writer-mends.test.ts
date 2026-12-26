// Tests for src/lib/news-writer-mends.ts. Made-up texts only; no model, no database.
import { describe, it, expect } from 'vitest';
import {
  WAIT_LINE_OLD, WAIT_LINE_NEW, isWaitLine, hasNoIndiaShopSentence, NO_INDIA_SHOP_SENTENCE, articleOnly,
  isSaleOrProgrammeTopic, verdictForTopic, verdictLineFor, noneVerdictFindings, readerAttributionFindings,
  reviewWaitReason, saleFactsFrom,
} from '../src/lib/news-writer-mends';

describe('WAIT line: the new one is written, the old one is still known', () => {
  it('the new line is the owner-approved words', () => {
    expect(WAIT_LINE_NEW).toBe('Verdict: WAIT. Good set, but the price can do better.');
    expect(verdictLineFor('WAIT')).toBe(WAIT_LINE_NEW);
  });
  it('both lines are recognised as WAIT lines; other verdict lines are not', () => {
    expect(isWaitLine(WAIT_LINE_OLD)).toBe(true);
    expect(isWaitLine(`  ${WAIT_LINE_NEW}  `)).toBe(true);
    expect(isWaitLine('Verdict: BUY NOW. The price is right — grab it.')).toBe(false);
    expect(isWaitLine('Verdict: WAIT. Good set, but the price is high.')).toBe(false);
  });
  it('the other three verdict lines do not change', () => {
    expect(verdictLineFor('BUY NOW')).toBe('Verdict: BUY NOW. The price is right — grab it.');
    expect(verdictLineFor('IMPORT ONLY')).toBe('Verdict: IMPORT ONLY. Not in Indian stores — grey market or wait.');
    expect(verdictLineFor('AVOID')).toBe('Verdict: AVOID. Save your money for something better.');
  });
});

describe('India paragraph: no Indian shop yet is a sentence, not an invented price', () => {
  it('accepts the stand-in sentence', () => {
    expect(hasNoIndiaShopSentence(NO_INDIA_SHOP_SENTENCE)).toBe(true);
    expect(hasNoIndiaShopSentence('No Indian shop has it yet, so there is no rupee price to compare.')).toBe(true);
  });
  it('does not accept a sentence without the claim', () => {
    expect(hasNoIndiaShopSentence('Shops in India sell it at a fair price.')).toBe(false);
    expect(hasNoIndiaShopSentence('No Indian shop has it, and the price is high.')).toBe(false);
  });
});

describe('readers, fans and comments are never news', () => {
  it('cuts the article at a comments heading', () => {
    const page = 'LEGO launches a new set in the UK.\n\nIt has 500 pieces.\n\nComments\nOne Belgian fan pointed out that it is cheaper.';
    expect(articleOnly(page)).toBe('LEGO launches a new set in the UK.\n\nIt has 500 pieces.');
  });
  it('keeps the article when no heading is there, and does not cut a sentence', () => {
    expect(articleOnly('The comments on the sale were mixed.')).toBe('The comments on the sale were mixed.');
  });
  it('a fan report that the article does not hold is a finding', () => {
    const body = 'The set is out now. One Belgian fan pointed out that it costs less. Reports from the UK and Netherlands agree.';
    const article = 'The set is out now in the UK.';
    const f = readerAttributionFindings(body, article);
    expect(f.map((x) => x.sentence)).toEqual(['One Belgian fan pointed out that it costs less.', 'Reports from the UK and Netherlands agree.']);
  });
  it('a fan report that comes from the article itself is not a finding', () => {
    const article = 'Fans say the build is fun.';
    expect(readerAttributionFindings('Fans say the build is fun.', article)).toEqual([]);
  });
  it('a comment under the article is not a source for a claim', () => {
    const article = 'The set is out now.\n\nComments\nOne fan said the set costs less.';
    expect(readerAttributionFindings('One fan said the set costs less.', article)).toHaveLength(1);
  });
});

describe('a sale, a programme or many sets has the verdict NONE and no verdict line', () => {
  it('detects sale, programme and many-set topics', () => {
    expect(isSaleOrProgrammeTopic('LEGO End-of-Year Sale is on at LEGO.in')).toBe(true);
    expect(isSaleOrProgrammeTopic('A new VIP programme for India')).toBe(true);
    expect(isSaleOrProgrammeTopic('12 sets reduced this week')).toBe(true);
    expect(isSaleOrProgrammeTopic('Set 75192 Millennium Falcon is in stock')).toBe(false);
  });
  it('a sale topic gets NONE whatever the writer answered', () => {
    expect(verdictForTopic('LEGO End-of-Year Sale', 'WAIT')).toBe('NONE');
    expect(verdictForTopic('Set 75192 is in stock', 'WAIT')).toBe('WAIT');
  });
  it('NONE with a verdict line is a finding; NONE without one is not', () => {
    expect(verdictLineFor('NONE')).toBeNull();
    const body = 'Sets are reduced across the store.\n\nVerdict: BUY NOW. Grab one.';
    expect(noneVerdictFindings(body, 'NONE')).toHaveLength(1);
    expect(noneVerdictFindings('Sets are reduced across the store.', 'NONE')).toEqual([]);
    expect(noneVerdictFindings(`A review.\n\n${WAIT_LINE_NEW}`, 'WAIT')).toEqual([]);
  });
});

describe('a review whose set no shop lists waits, with the reason', () => {
  it('a listed set is written; an unlisted one waits with the reason', () => {
    expect(reviewWaitReason(true, '80122')).toBeNull();
    expect(reviewWaitReason(false, '80122')).toBe('waiting: no shop we follow lists set 80122 now; re-approve when one does');
    expect(reviewWaitReason(false, null)).toContain('(not identified)');
  });
});

describe('sale facts come from our own stored lists', () => {
  it('counts, the biggest discount and one example', () => {
    const deals = [
      { set_id: '10001', discount_pct: 45, best_store_ids: ['mybrickhouse'] },
      { set_id: '10002', discount_pct: 30, best_store_ids: ['toycra', 'mybrickhouse'] },
      { set_id: '10003', discount_pct: 20, best_store_ids: ['toycra'] },
    ];
    const text = saleFactsFrom(deals)!;
    expect(text).toContain('2 sets have their best price at LEGO.in and 2 at Toycra');
    expect(text).toContain('Biggest discount: 45% on set 10001.');
    expect(text).toContain('Example: set 10002 at 30% off.');
  });
  it('no deals, no facts (nothing is invented)', () => {
    expect(saleFactsFrom([])).toBeNull();
    expect(saleFactsFrom([{ set_id: '1', discount_pct: null, best_store_ids: null }])).toBeNull();
  });
});
