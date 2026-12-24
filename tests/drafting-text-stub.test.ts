import { describe, it, expect } from 'vitest';
import * as stub from '../src/lib/prompts/drafting-text';
import * as draft from '../src/lib/prompts/draft-prompt';

describe('committed drafting text is a stub', () => {
  it('holds no real rule text (short values only)', () => {
    expect(stub.VOICE_EXAMPLES.length).toBeLessThan(200);
    expect(stub.OUTPUT_FORMAT.length).toBeLessThan(200);
    expect(stub.FORCED_TAKE_INSTRUCTION.length).toBeLessThan(200);
  });

  it('exports the same names the drafting prompt uses', () => {
    for (const name of ['VOICE_EXAMPLES', 'OUTPUT_FORMAT', 'VERDICT_TEMPLATES', 'WORD_TARGETS', 'BATCH_OPENING_SHAPES', 'FORCED_TAKE_INSTRUCTION'] as const) {
      expect(name in stub).toBe(true);
    }
    expect(draft.VOICE_EXAMPLES).toBe(stub.VOICE_EXAMPLES);
    expect(draft.BATCH_OPENING_SHAPES).toEqual(stub.BATCH_OPENING_SHAPES);
  });
});
