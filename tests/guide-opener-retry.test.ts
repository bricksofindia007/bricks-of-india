vi.mock('../src/lib/prompts/drafting-text', async () => (await import('./drafting-stand-in')).STAND_IN);
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { guideOpenerAlert } from '../scripts/lib/guide-opener-alert';

// Shared state for the fakes below (hoisted so the mocked modules can use it).
const state = vi.hoisted(() => ({ lintCalls: 0, sent: [] as string[], replies: [] as string[] }));

vi.mock('../src/lib/providers', () => {
  class Fake {
    name = 'gemini';
    async call({ userPrompt }: { userPrompt: string }) {
      state.sent.push(userPrompt);
      return { text: state.replies.shift()! };
    }
  }
  return { GeminiProvider: Fake, GroqProvider: Fake, CerebrasProvider: Fake };
});

// The first lint fails the opener-reuse gate (Gate 8); the second passes everything.
vi.mock('../src/lib/lint', () => {
  const ok = { pass: true, severity: 'ok' };
  return {
    lintDraft: async () => {
      state.lintCalls++;
      const first = state.lintCalls === 1;
      const uniq = first ? { pass: false, severity: 'fail', reason: 'opener template reuse detected' } : ok;
      return {
        overallPass: !first, warnings: [],
        gates: {
          wordCount: ok, indiaParagraph: ok, verdict: ok, factuality: ok, sourceFidelity: ok,
          openerUniqueness: uniq, duplicateContent: ok, citationIdentity: ok, openerPattern: ok, affiliateDisclosure: ok,
        },
      };
    },
  };
});

const { generateWithFailover } = await import('../src/lib/generate-with-failover');

const RECENT = 'Your wallet just asked if it is okay to buy this one. More text follows here.';
const guideReply = `--- BOI_DRAFT_START ---\nFORMAT: guide\nTITLE: Best LEGO sets for a budget in India\nBODY:\nA short guide body for the test. It says nothing about any set.\n--- BOI_DRAFT_END ---`;
const guideInput = { format: 'guide', sourceTitle: 'Budget LEGO guide', sourceUrl: 'https://example.test/guide', sourceExcerpt: null, indiaPriceContext: 'P' };
// The recent-openers read: one guide, published, whose opening the draft must not repeat.
const recentSb = {
  from: (table: string) => ({
    select() { return this; }, not() { return this; }, order() { return this; },
    limit: async () => ({ data: table === 'guides' ? [{ content: RECENT, published_at: '2026-11-20T00:00:00Z' }] : [], error: null }),
  }),
};

describe('a guide rejected for opener reuse is regenerated once, naming the recent openings', () => {
  beforeEach(() => { state.lintCalls = 0; state.sent = []; state.replies = [guideReply, guideReply]; });

  it('the second attempt is told to avoid the recent opening, and is the one used', async () => {
    const out = await generateWithFailover(guideInput as any, recentSb as any, 'k', undefined, undefined, []);
    expect(state.lintCalls).toBe(2);
    expect(state.sent.length).toBe(2);
    expect(state.sent[1]).toContain('REVISION REQUIRED');
    expect(state.sent[1]).toContain('too close to one of these recent openings');
    expect(state.sent[1]).toContain(`"Your wallet just asked if it is okay to buy this one."`);
    expect(out.provider).toBe('gemini');
  });
});

describe('the opener alert for a guide', () => {
  it('a guide rejected at the opener gate gets one alert naming the draft', () => {
    const a = guideOpenerAlert({ format: 'guide', title: 'Best LEGO sets', draftId: 'd-1', reasons: 'openerUniqueness: opener template reuse detected' });
    expect(a).not.toBeNull();
    expect(a!.body).toContain('d-1');
    expect(a!.body).toContain('Best LEGO sets');
  });

  it('the Gate 12 opener rule counts too', () => {
    expect(guideOpenerAlert({ format: 'guide', title: 't', draftId: 'd', reasons: 'openerPattern: used in a recent article' })).not.toBeNull();
  });

  it('a news draft, or a guide rejected for another gate, gets no alert', () => {
    expect(guideOpenerAlert({ format: 'news', title: 't', draftId: 'd', reasons: 'openerUniqueness: x' })).toBeNull();
    expect(guideOpenerAlert({ format: 'guide', title: 't', draftId: 'd', reasons: 'factuality: x' })).toBeNull();
  });
});
