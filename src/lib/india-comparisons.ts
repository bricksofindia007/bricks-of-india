// The one list of Indian comparisons (A18). The draft prompt shows the first seven as examples, and the India
// Paragraph gate (lint.ts, Gate 2) accepts any entry, singular or plural. Add a comparison here only: the prompt
// and the gate both read this list, so there is no second list to keep in step.

export const INDIA_COMPARISONS = [
  'biryani', 'chai', 'EMI', 'Spotify', 'Netflix', 'petrol', 'mango',
  'samosa', 'litre', 'liter', 'movie ticket', 'PVR', 'butter chicken', 'Swiggy', 'Zomato', 'iPhone',
  'month of', 'week of', 'auto rickshaw', 'guava', 'smartphone', 'electricity', 'streaming', 'rice',
] as const;

/** The prompt shows this many entries as examples (the first seven, as before). */
export const PROMPT_EXAMPLE_COUNT = 7;

/** The examples text for the draft prompt, e.g. "biryani/chai/EMI/Spotify/Netflix/petrol/mango". */
export const INDIA_COMPARISON_EXAMPLES = INDIA_COMPARISONS.slice(0, PROMPT_EXAMPLE_COUNT).join('/');

const escapeRegex = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Every word of a term may take a plural ending (mango -> mangoes, guava -> guavas, month -> months), and the
// words may be joined by a space, hyphen, dot or nothing (movie ticket, movie-ticket, movieticket).
function termPattern(term: string): string {
  return term.split(' ').map((w) => `${escapeRegex(w)}(?:e?s)?`).join('[ .-]?');
}

/** The gate's pattern, built from the list above. */
export const INDIA_COMPARISON_PATTERN = new RegExp(
  `\\b(?:${INDIA_COMPARISONS.map(termPattern).join('|')})\\b`,
  'i',
);
