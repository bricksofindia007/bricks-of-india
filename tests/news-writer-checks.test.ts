// News writer checks, tested against a synthetic rules file (tests/fixtures/news-writer-rules-test.json).
// The real rules are private: the build copies them in (src/lib/news-writer-rules.ts). Never in this test.
import { describe, it, expect, vi } from 'vitest';
import { foreignPriceFindings, forecastFindings, refuseTopic, writerSourceText, otherSubjectFindings } from '../src/lib/news-writer-checks';

vi.mock('../src/lib/news-writer-rules', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const here = path.dirname(fileURLToPath(import.meta.url));
  return { RULES_JSON: fs.readFileSync(path.resolve(here, 'fixtures/news-writer-rules-test.json'), 'utf8') };
});

const SOURCE = 'The set is listed at ZZ29.99 by the TestShop. Released in 2026.';

describe('foreign prices', () => {
  it('a foreign price with its source named and in the source text passes', () => {
    expect(foreignPriceFindings('TestShop lists it at ZZ29.99.', SOURCE)).toEqual([]);
  });
  it('a foreign price with no source named is a finding', () => {
    const f = foreignPriceFindings('It costs ZZ29.99 here.', SOURCE);
    expect(f.map((x) => x.rule)).toEqual(['foreign-source']);
    expect(f[0].detail).toMatch(/without a named source/);
  });
  it('a named source that does not hold the number is a finding', () => {
    const f = foreignPriceFindings('TestShop lists it at ZZ49.99.', SOURCE);
    expect(f[0].detail).toMatch(/not in the source text/);
  });
});

describe('forecasts', () => {
  it('"will zorp" with no source is a finding', () => {
    const f = forecastFindings('The price will zorp after the holidays.', SOURCE);
    expect(f.map((x) => x.rule)).toEqual(['forecast']);
  });
  it('a forecast the source text itself states passes', () => {
    expect(forecastFindings('The price will zorp after the holidays.', 'Retailer note: the price will zorp after the holidays.')).toEqual([]);
  });
  it('the same words in a different claim are not supported: the sentence is a finding', () => {
    // "will zorp" is in the source, but the claim (to 2999, after the holidays) is not.
    const f = forecastFindings('The price will zorp to 2999 after the holidays.', 'The price will zorp after the holidays.');
    expect(f.map((x) => x.rule)).toEqual(['forecast']);
  });
  it('a sentence that does not match the forecast rule is not a finding', () => {
    expect(forecastFindings('The set arrives on 1 January.', SOURCE)).toEqual([]);
  });
});

describe('topic entrance', () => {
  it('refuses each listed kind of topic with its reason', () => {
    expect(refuseTopic({ title: 'Greet party for readers' })).toBe('greeting');
    expect(refuseTopic({ title: 'Recent listing page' })).toBe('site listing');
    expect(refuseTopic({ title: 'A press drop: new theme' })).toBe('press release');
    expect(refuseTopic({ title: 'Their own scheme of offers' })).toBe('another site’s own programme');
  });
  it('refuses the same set twice', () => {
    expect(refuseTopic({ title: 'Lamine Yamal set', setNumber: '43036' }, ['43036'])).toBe('the same set twice');
  });
  it('lets a real set story through', () => {
    expect(refuseTopic({ title: 'Doctor Doom vs Thor new set', setNumber: '67003' }, ['43036'])).toBeNull();
  });
});

describe('the writer gets only the article', () => {
  it('comments under the article are never passed on', () => {
    expect(writerSourceText({ body: 'The article text.', comments: ['A reader says the price will zorp.'] })).toBe('The article text.');
  });
});

describe('other articles’ subjects', () => {
  it('an Advent opening for a set that is not Advent is a finding', () => {
    const f = otherSubjectFindings('Day 21 of the Advent calendar opens with a new set.', 'Doctor Doom vs Thor', ['Advent calendar']);
    expect(f.map((x) => x.rule)).toEqual(['other-subject']);
  });
  it('the same phrase is fine when the set really is that subject', () => {
    expect(otherSubjectFindings('An Advent calendar set.', 'LEGO Advent calendar 2026', ['Advent calendar'])).toEqual([]);
  });
});
