// BOI_DRAFT marker handling for the draft generator (A17).
// A reply with no BOI_DRAFT markers is retried once on the same provider; if that reply also has no markers,
// the caller fails over to the next provider. Every call goes through the provider, so the per-run call and
// token caps (config/ai-limits.json, scripts/lib/ai-guard.mjs) apply to the retry too. AiLimitError is never caught here.
// Every parse failure logs the reply length and the finish reason.

import { parseDraftResponse } from './prompts/draft-prompt';
import type { Provider, ProviderCallInput } from './providers/types';

export const DRAFT_START = '--- BOI_DRAFT_START ---';
export const DRAFT_END = '--- BOI_DRAFT_END ---';

export class MarkersMissingError extends Error {
  constructor(
    readonly label: string,
    readonly replyLength: number,
    readonly finishReason: string | undefined,
  ) {
    super(`${label}: reply has no BOI_DRAFT markers (reply ${replyLength} chars, finish reason ${finishReason ?? 'unknown'})`);
    this.name = 'MarkersMissingError';
  }
}

/** Pure. True when both markers are present, in the same places the parser looks for them. */
export function hasDraftMarkers(text: string): boolean {
  return text.indexOf(DRAFT_START) !== -1 && text.indexOf(DRAFT_END) !== -1;
}

/**
 * One call, plus one retry on the same provider if the reply has no markers.
 * A cap refusal (AiLimitError) or any provider error propagates unchanged.
 */
export async function callWithMarkerRetry(
  provider: Provider,
  input: ProviderCallInput,
  label: string,
): Promise<{ text: string; finishReason: string | undefined }> {
  let last: { text: string; finishReason?: string } | undefined;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await provider.call(input);
    if (hasDraftMarkers(res.text)) return { text: res.text, finishReason: res.finishReason };
    console.warn(
      `[draft-parse] ${label}: BOI_DRAFT markers missing (attempt ${attempt} of 2); ` +
      `reply ${res.text.length} chars; finish reason ${res.finishReason ?? 'unknown'}`,
    );
    last = res;
  }
  throw new MarkersMissingError(label, last!.text.length, last!.finishReason);
}

/** Parses a reply; on any parse failure logs the reply length and finish reason, then rethrows. */
export function parseLogged(text: string, finishReason: string | undefined, format: string | undefined, label: string) {
  try {
    return parseDraftResponse(text, format);
  } catch (err) {
    console.warn(
      `[draft-parse] ${label}: parse failed (${(err as Error).message}); ` +
      `reply ${text.length} chars; finish reason ${finishReason ?? 'unknown'}`,
    );
    throw err;
  }
}
