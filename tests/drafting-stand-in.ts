// Test-only stand-in for the private drafting text. Used by tests that run the real generation path with no private
// text present; the prompt builders stop on the empty committed stub (draft-prompt.ts, DraftingTextEmptyError).
// Placeholder words only. Nothing here is drafting text.
export const STAND_IN = {
  VOICE_EXAMPLES: 'STAND-IN VOICE',
  OUTPUT_FORMAT: 'STAND-IN FORMAT',
  VERDICT_TEMPLATES: {},
  WORD_TARGETS: { news: '300', review: '500', opinion: '500', guide: '800' },
  BATCH_OPENING_SHAPES: ['STAND-IN SHAPE A', 'STAND-IN SHAPE B'],
  FORCED_TAKE_INSTRUCTION: 'STAND-IN TAKE',
};
