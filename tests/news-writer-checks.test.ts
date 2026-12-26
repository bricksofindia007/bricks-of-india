// News writer checks (order 65, piece A). Fixtures: the two refused drafts' failure modes, with synthetic text.
import { describe, it, expect } from 'vitest';
import { foreignPriceFindings, forecastFindings, refuseTopic, writerSourceText, otherSubjectFindings } from '../src/lib/news-writer-checks';

const SOURCE = 'The set is listed at 29.99 dollars in the US by the retailer. Released in 2026.';

describe('foreign prices', () => {
  it('a foreign price with its source named and in the source text passes', () => {
    expect(foreignPriceFindings('LEGO lists it at $29.99 in the US.', SOURCE)).toEqual([]);
  });
  it('a foreign price with no source named is a finding', () => {
    const f = foreignPriceFindings('It costs $29.99 in the US.', SOURCE);
    expect(f.map((x) => x.rule)).toEqual(['foreign-source']);
    expect(f[0].detail).toMatch(/without a named source/);
  });
  it('a named source that does not hold the number is a finding', () => {
    const f = foreignPriceFindings('LEGO lists it at $49.99 in the US.', SOURCE);
    expect(f[0].detail).toMatch(/not in the source text/);
  });
});

describe('forecasts', () => {
  it('"will drop" with no source is a finding', () => {
    const f = forecastFindings('The price will drop after the holidays.', SOURCE);
    expect(f.map((x) => x.rule)).toEqual(['forecast']);
  });
  it('"will stock it 4 to 6 weeks after" with no source is a finding', () => {
    const f = forecastFindings('Stores will stock it 4 to 6 weeks after the launch.', SOURCE);
    expect(f.map((x) => x.rule)).toEqual(['forecast']);
  });
  it('a forecast the source text itself states passes', () => {
    expect(forecastFindings('The price will drop after the holidays.', 'Retailer note: the price will drop after the holidays.')).toEqual([]);
  });
  it('the same words in a different claim are not supported: the sentence is a finding', () => {
    // "will drop" is in the source, but the claim (to 2999, after the holidays) is not.
    const f = forecastFindings('The price will drop to 2999 after the holidays.', 'The price will drop after the holidays.');
    expect(f.map((x) => x.rule)).toEqual(['forecast']);
  });
  it('a launch date with "will be available" is not a forecast', () => {
    expect(forecastFindings('The set will be available in shops from 1 January.', SOURCE)).toEqual([]);
  });
});

describe('topic entrance', () => {
  it('refuses the greeting, the site listing, the press release and the programme', () => {
    expect(refuseTopic({ title: 'Merry Christmas!' })).toBe('greeting');
    expect(refuseTopic({ title: 'Recent reviews' })).toBe('site listing');
    expect(refuseTopic({ title: 'LEGO press release: new theme' })).toBe('press release');
    expect(refuseTopic({ title: 'Their own programme of offers' })).toBe('another site’s own programme');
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
    expect(writerSourceText({ body: 'The article text.', comments: ['A reader says the price will drop.'] })).toBe('The article text.');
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
