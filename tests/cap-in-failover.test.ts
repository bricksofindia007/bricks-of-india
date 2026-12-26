vi.mock('../src/lib/prompts/drafting-text', async () => (await import('./drafting-stand-in')).STAND_IN);
import { describe, it, expect, vi } from 'vitest';

// Order 71, point 5e: the daily cap is never a failed topic. When it is reached in the fallback, the failover
// passes PaidCallCapReached up instead of reporting "both providers failed".
vi.mock('../src/lib/providers', () => {
  class Gemini { name = 'gemini'; constructor(_k?: string) {} async call(): Promise<{ text: string }> { throw new Error('[503 Service Unavailable] (test)'); } }
  class Groq {
    name = 'groq';
    constructor(_k?: string) {}
    async call(): Promise<{ text: string }> {
      const { countPaidCall } = await import('../src/lib/paid-calls');
      countPaidCall(); // the real provider counts before it sends
      return { text: 'unreachable in this test' };
    }
  }
  return { GeminiProvider: Gemini, GroqProvider: Groq, CerebrasProvider: Groq };
});

const { generateWithFailover } = await import('../src/lib/generate-with-failover');
const { PaidCallCapReached, setPaidCallCap, paidCallCount } = await import('../src/lib/paid-calls');
const { BothProvidersFailedError } = await import('../src/lib/generate-with-failover');
const input = { format: 'review', sourceTitle: 't', sourceUrl: 'https://x/y', sourceExcerpt: 'A long enough source excerpt. '.repeat(12), indiaPriceContext: 'P' };

describe('the daily cap in the failover (order 71, point 5e)', () => {
  it('the cap is hit in the fallback: the cap error passes up, it is not "both providers failed"', async () => {
    setPaidCallCap(paidCallCount()); // the next request is refused before it is sent
    const err = await generateWithFailover(input as any, {} as any, 'k', 'g', undefined).then(() => null, (e) => e);
    expect(err).toBeInstanceOf(PaidCallCapReached);
    expect(err).not.toBeInstanceOf(BothProvidersFailedError);
  });
});
