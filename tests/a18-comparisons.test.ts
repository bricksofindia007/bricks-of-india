import { describe, it, expect } from 'vitest';
import { INDIA_COMPARISONS, INDIA_COMPARISON_EXAMPLES, INDIA_COMPARISON_PATTERN } from '../src/lib/india-comparisons';
import { INDIA_COMPARISON_RE } from '../src/lib/lint';

// A18: one allow-list of Indian comparisons, read by both the draft prompt and the India Paragraph gate.

describe('one shared list', () => {
  it('the gate uses the shared pattern (no second list)', () => {
    expect(INDIA_COMPARISON_RE.source).toBe(INDIA_COMPARISON_PATTERN.source);
  });

  it('the prompt shows the same seven examples as before, in the same wording', () => {
    expect(INDIA_COMPARISON_EXAMPLES).toBe('biryani/chai/EMI/Spotify/Netflix/petrol/mango');
  });

  it('every entry the prompt could show is accepted by the gate', () => {
    for (const term of INDIA_COMPARISONS) {
      expect(INDIA_COMPARISON_PATTERN.test(`Compare it with ${term} here.`), term).toBe(true);
    }
  });
});

describe('plural and singular forms pass when the prompt allows them', () => {
  const sentences = [
    'At ₹6,499, that is 11kg of decent mangoes.',
    'At ₹1,299, that is a tray of fresh guavas.',
    'At ₹6,499 it costs about the same as a budget smartphone.',
    'At ₹6,499 that is about a month of electricity at home.',
    'At ₹6,499 that is roughly a year of streaming subscriptions.',
    'At ₹6,499 that is about 20kg of rice.',
  ];
  for (const s of sentences) {
    it(s, () => {
      expect(INDIA_COMPARISON_PATTERN.test(s)).toBe(true);
    });
  }

  it('the other entries also take the plural ending (months of, movie tickets)', () => {
    expect(INDIA_COMPARISON_PATTERN.test('About six months of Spotify Premium.')).toBe(true);
    expect(INDIA_COMPARISON_PATTERN.test('Two movie tickets at PVR.')).toBe(true);
  });
});

describe('a draft with no comparison still fails the gate', () => {
  it('a price and a store, and nothing relatable', () => {
    expect(INDIA_COMPARISON_PATTERN.test('The set costs ₹6,499 at Toycra and ships in two days.')).toBe(false);
  });

  it('a word that only contains an entry does not count', () => {
    expect(INDIA_COMPARISON_PATTERN.test('Price is the price of the set.')).toBe(false);
  });
});
