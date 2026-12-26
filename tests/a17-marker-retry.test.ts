vi.mock('../src/lib/prompts/drafting-text', async () => (await import('./drafting-stand-in')).STAND_IN);
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AiLimitError } from '../scripts/lib/ai-guard.mjs';

// A reply without BOI_DRAFT markers is retried once on the same provider, then fails over to Groq.
// Providers are faked with a per-provider reply queue (a string-or-result, or an Error to throw). Lint is faked.
type Reply = { text: string; finishReason?: string } | Error;
const queue: Record<string, Reply[]> = { gemini: [], groq: [], cerebras: [] };
const calls: Record<string, number> = { gemini: 0, groq: 0, cerebras: 0 };
vi.mock('../src/lib/providers', () => {
  const make = (name: string) => class {
    name = name;
    async call() {
      calls[name]++;
      const next = queue[name].shift();
      if (next === undefined) throw new Error(`no scripted reply for ${name}`);
      if (next instanceof Error) throw next;
      return next;
    }
  };
  return { GeminiProvider: make('gemini'), GroqProvider: make('groq'), CerebrasProvider: make('cerebras') };
});
vi.mock('../src/lib/lint', () => {
  const ok = { pass: true, severity: 'ok' };
  return { lintDraft: async () => ({ overallPass: true, warnings: [], gates: { wordCount: ok, indiaParagraph: ok, verdict: ok, factuality: ok, sourceFidelity: ok, openerUniqueness: ok, duplicateContent: ok, citationIdentity: ok, openerPattern: ok, affiliateDisclosure: ok } }) };
});

const { generateWithFailover, BothProvidersFailedError } = await import('../src/lib/generate-with-failover');
const { callWithMarkerRetry, MarkersMissingError, hasDraftMarkers } = await import('../src/lib/draft-markers');

const GOOD: Reply = { text: `--- BOI_DRAFT_START ---\nFORMAT: review\nTITLE: Lion Knights' Castle review\nVERDICT: WAIT\nBODY:\n${'This castle is a solid build for the price and the minifigures are good. '.repeat(8)}\n--- BOI_DRAFT_END ---` };
const NO_MARKERS = (finishReason = 'STOP'): Reply => ({ text: 'Here is a draft without the markers, cut off', finishReason });
const input = { format: 'review', sourceTitle: 't', sourceUrl: 'https://example.com/a', sourceExcerpt: null, fullBody: 'x'.repeat(400), indiaPriceContext: 'P' } as any;

describe('marker check', () => {
  it('detects both markers and not one', () => {
    expect(hasDraftMarkers(GOOD.text as string)).toBe(true);
    expect(hasDraftMarkers('--- BOI_DRAFT_START --- only')).toBe(false);
  });
});

describe('callWithMarkerRetry (one retry on the same provider)', () => {
  beforeEach(() => { calls.gemini = 0; queue.gemini = []; });

  it('missing once, present on the retry: two calls, returns the marked reply', async () => {
    queue.gemini = [NO_MARKERS(), GOOD];
    const p = new (class { name = 'gemini'; async call() { calls.gemini++; return queue.gemini.shift()!; } })() as any;
    const out = await callWithMarkerRetry(p, { systemPrompt: 's', userPrompt: 'u' }, 'gemini');
    expect(calls.gemini).toBe(2);
    expect(out.text).toContain('BOI_DRAFT_START');
  });

  it('missing twice: throws MarkersMissingError after exactly two calls', async () => {
    queue.gemini = [NO_MARKERS('MAX_TOKENS'), NO_MARKERS('MAX_TOKENS')];
    const p = new (class { name = 'gemini'; async call() { calls.gemini++; return queue.gemini.shift()!; } })() as any;
    await expect(callWithMarkerRetry(p, { systemPrompt: 's', userPrompt: 'u' }, 'gemini')).rejects.toBeInstanceOf(MarkersMissingError);
    expect(calls.gemini).toBe(2);
  });

  it('a cap refusal on the retry propagates unchanged and is not retried', async () => {
    queue.gemini = [NO_MARKERS(), new AiLimitError('per-run call cap reached')];
    const p = new (class { name = 'gemini'; async call() { calls.gemini++; const n = queue.gemini.shift()!; if (n instanceof Error) throw n; return n; } })() as any;
    await expect(callWithMarkerRetry(p, { systemPrompt: 's', userPrompt: 'u' }, 'gemini')).rejects.toBeInstanceOf(AiLimitError);
    expect(calls.gemini).toBe(2);
  });
});

describe('generateWithFailover: missing markers -> one retry -> failover', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    for (const k of Object.keys(calls)) calls[k] = 0;
    for (const k of Object.keys(queue)) queue[k] = [];
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => warn.mockRestore());

  it('a marked reply on the first try: no retry, no failover', async () => {
    queue.gemini = [GOOD];
    const o = await generateWithFailover(input, {} as any, 'k', 'g', undefined);
    expect(calls).toMatchObject({ gemini: 1, groq: 0 });
    expect(o.provider).toBe('gemini');
    expect(o.failoverUsed).toBe(false);
  });

  it('missing once, marked on retry: Gemini twice, Groq not called', async () => {
    queue.gemini = [NO_MARKERS(), GOOD];
    const o = await generateWithFailover(input, {} as any, 'k', 'g', undefined);
    expect(calls).toMatchObject({ gemini: 2, groq: 0 });
    expect(o.provider).toBe('gemini');
  });

  it('missing on both Gemini tries: fails over to Groq, which returns a marked reply', async () => {
    queue.gemini = [NO_MARKERS(), NO_MARKERS('MAX_TOKENS')];
    queue.groq = [GOOD];
    const o = await generateWithFailover(input, {} as any, 'k', 'g', undefined);
    expect(calls).toMatchObject({ gemini: 2, groq: 1 });
    expect(o.provider).toBe('groq');
    expect(o.failoverUsed).toBe(true);
  });

  it('missing on every provider: both failed, Groq retried once', async () => {
    queue.gemini = [NO_MARKERS(), NO_MARKERS()];
    queue.groq = [NO_MARKERS(), NO_MARKERS()];
    await expect(generateWithFailover(input, {} as any, 'k', 'g', undefined)).rejects.toBeInstanceOf(BothProvidersFailedError);
    expect(calls).toMatchObject({ gemini: 2, groq: 2 });
  });

  it('a cap refusal on Groq stops the run; it is not treated as a failed provider', async () => {
    queue.gemini = [NO_MARKERS(), NO_MARKERS()];
    queue.groq = [new AiLimitError('per-run token cap reached')];
    await expect(generateWithFailover(input, {} as any, 'k', 'g', undefined)).rejects.toBeInstanceOf(AiLimitError);
    expect(calls.groq).toBe(1);
  });

  it('every missing-marker reply logs its length and finish reason', async () => {
    queue.gemini = [NO_MARKERS('MAX_TOKENS'), GOOD];
    await generateWithFailover(input, {} as any, 'k', 'g', undefined);
    const lines = warn.mock.calls.map((c: unknown[]) => String(c[0]));
    const hit = lines.find((l: string) => l.includes('[draft-parse] gemini: BOI_DRAFT markers missing (attempt 1 of 2)'));
    expect(hit).toBeDefined();
    expect(hit).toContain('finish reason MAX_TOKENS');
    expect(hit).toMatch(/reply \d+ chars/);
  });
});
