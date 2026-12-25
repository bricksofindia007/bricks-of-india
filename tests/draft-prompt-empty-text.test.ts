import { describe, it, expect, vi, afterEach } from 'vitest';

// The committed drafting text is a stub (empty values). The prompt builders must stop before any AI service is called.
// Tested with the empty stub, and with filled values through a mock.

afterEach(() => {
  vi.doUnmock('../src/lib/prompts/drafting-text');
  vi.resetModules();
});

import { PRIVATE_DRAFTING_TEXT } from './drafting-private';

// Runs only when the private text is not written in: it checks the committed stub.
(PRIVATE_DRAFTING_TEXT ? describe.skip : describe)('prompt builders with the committed stub', () => {
  it('buildSystemPrompt stops with DraftingTextEmptyError', async () => {
    const draft = await import('../src/lib/prompts/draft-prompt');
    expect(draft.draftingTextLoaded()).toBe(false);
    expect(() => draft.buildSystemPrompt()).toThrow(draft.DraftingTextEmptyError);
  });

  it('buildUserPrompt stops with DraftingTextEmptyError', async () => {
    const draft = await import('../src/lib/prompts/draft-prompt');
    expect(() => draft.buildUserPrompt({
      format: 'news', sourceTitle: 't', sourceUrl: 'https://example.test/a', sourceExcerpt: 'x', indiaPriceContext: '',
    })).toThrow(draft.DraftingTextEmptyError);
  });

  it('the stop message names no private text and says no AI service was called', async () => {
    const draft = await import('../src/lib/prompts/draft-prompt');
    const e = new draft.DraftingTextEmptyError();
    expect(e.message).toContain('no AI service was called');
    expect(e.name).toBe('DraftingTextEmptyError');
  });
});

describe('prompt builders with the text in place', () => {
  it('builds both prompts when the text is loaded', async () => {
    vi.doMock('../src/lib/prompts/drafting-text', () => ({
      VOICE_EXAMPLES: 'VOICE', OUTPUT_FORMAT: 'FORMAT', VERDICT_TEMPLATES: {}, WORD_TARGETS: { news: '300' },
      BATCH_OPENING_SHAPES: ['a shape'], FORCED_TAKE_INSTRUCTION: '',
    }));
    const draft = await import('../src/lib/prompts/draft-prompt');
    expect(draft.draftingTextLoaded()).toBe(true);
    expect(draft.buildSystemPrompt()).toContain('VOICE');
    expect(draft.buildUserPrompt({
      format: 'news', sourceTitle: 't', sourceUrl: 'https://example.test/a', sourceExcerpt: 'x', indiaPriceContext: '',
    })).toContain('Write a BOI-voice news article');
  });
});

describe('the job path stops before any provider is called', () => {
  it.skipIf(PRIVATE_DRAFTING_TEXT)('generateWithFailover rejects with DraftingTextEmptyError and calls no fetch', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const gen = await import('../src/lib/generate-with-failover');
    const brokenSupabase = { from: () => { throw new Error('no database in this test'); } } as any;
    const input = {
      format: 'news', sourceTitle: 't', sourceUrl: 'https://example.test/a', sourceExcerpt: 'x', fullBody: null,
      setNumber: null, indiaPriceContext: '', draftId: 'test',
    } as any;
    await expect(gen.generateWithFailover(input, brokenSupabase, 'key', undefined, undefined))
      .rejects.toThrow(/Drafting text is empty/);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
