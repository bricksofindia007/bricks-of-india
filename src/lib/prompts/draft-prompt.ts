// Canonical Gemini prompt constants and builders for BOI article generation.
// Source of truth for both the web (generate-body.ts) and GHA batch script.
// The .js batch script is the original canonical source — keep this in sync.
import { g19PromptRule } from '../g19';
import { storeDisplayName } from '../store-display-names';
const TOYCRA = storeDisplayName('toycra');
const LEGO_IN = storeDisplayName('mybrickhouse');


import { INDIA_COMPARISON_EXAMPLES } from '../india-comparisons';
import {
  VOICE_EXAMPLES, OUTPUT_FORMAT, VERDICT_TEMPLATES, WORD_TARGETS, BATCH_OPENING_SHAPES, FORCED_TAKE_INSTRUCTION,
} from './drafting-text';
export { VOICE_EXAMPLES, OUTPUT_FORMAT, VERDICT_TEMPLATES, WORD_TARGETS, BATCH_OPENING_SHAPES };

/**
 * Thrown before any AI service is called, when the private drafting text is not in place (the committed stub has
 * empty values). The message names no private text.
 */
export class DraftingTextEmptyError extends Error {
  constructor() {
    super('Drafting text is empty: the private drafting text was not written in. No draft was made and no AI service was called.');
    this.name = 'DraftingTextEmptyError';
  }
}

/** True when the private drafting text is in place. Pure: reads the module values only. */
export function draftingTextLoaded(): boolean {
  return VOICE_EXAMPLES.trim() !== ''
    && OUTPUT_FORMAT.trim() !== ''
    && Object.keys(WORD_TARGETS).length > 0
    && BATCH_OPENING_SHAPES.length > 0;
}

/** Stops with DraftingTextEmptyError when the private text is missing. Called by both prompt builders. */
export function requireDraftingText(): void {
  if (!draftingTextLoaded()) throw new DraftingTextEmptyError();
}

export const MODEL_CONFIG = {
  model: 'gemini-2.5-flash-lite',
  temperature: 0.7,
  maxOutputTokens: 2000,
} as const;

export type DraftFormat = 'news' | 'review' | 'opinion' | 'guide';

export type BuildUserPromptInput = {
  format: string;
  sourceTitle: string | null;
  sourceUrl: string;
  sourcePublishedAt?: string | null;
  setNumber?: string | null;
  fullBody?: string | null;
  sourceExcerpt: string | null;
  indiaPriceContext: string;
  // Opinion fortnightly cadence, fallback path (Nav & Content Overhaul,
  // 2026-08-09): true only when opinion-cadence.js couldn't find a
  // naturally opinion-shaped candidate on an Opinion day and picked the
  // strongest general News signal instead. The source material itself
  // won't have an obvious angle — tells the model to build one
  // deliberately rather than default into a neutral report.
  forceOpinionTake?: boolean;
};

export type ParsedDraft = {
  title: string;
  body: string;
  verdict: string | null;
  rating: number | null;
  format: string;
  wordCount: number;
};

export type RetailerSourceContext = {
  retailerDisplayName: string;
  priceInrFormatted: string; // pre-formatted (e.g. "12,999") — caller formats, keeps this file free of locale-formatting footguns
  stockStatus: 'in_stock' | 'out_of_stock';
  checkedAt: string;
};

/**
 * India-price prompt context for reviews sourced from the MyBrickHouse/
 * Toycra retailer pipeline (2026-07-30), as opposed to RADAR's RSS/YouTube
 * sourcing — generate-approved-drafts.ts's buildIndiaPriceContext() covers
 * the "estimated"/import-lag cases this pipeline never hits, since a set
 * only enters this pipeline once it already has a real, confirmed retailer
 * listing.
 *
 * Deliberately keeps the model writing a normal-looking INDIA_PARAGRAPH
 * block (price + store + one comparison sentence, same shape as every
 * other article) rather than a stripped-down one: src/lib/lint.ts's Gate 2
 * (indiaParagraphGate) runs against the model's raw draft_body, checking
 * for a ₹ figure and a store mention from the marker onward, BEFORE
 * publish-draft.ts's deterministic splice ever runs — a marker block with
 * no price/store in it would hard-fail that shared gate (which stays
 * unmodified, since it's used by every other format/source too) before
 * this draft could ever reach the splice step. So the model is told to use
 * the confirmed figures (not estimate) and drop the "estimated"/launch-lag
 * framing, but still write the full paragraph shape lint expects.
 * publish-draft.ts then unconditionally REPLACES this block's price/store/
 * stock text with the deterministic version built from the same source_*
 * values given here (keeping only the model's comparison sentence) — so
 * the model's own price/store text, even though correct, never actually
 * reaches the published page; it only exists to satisfy the gate.
 */
export function buildRetailerSourcePriceContext(ctx: RetailerSourceContext): string {
  return `INDIA PRICE DATA — CONFIRMED LIVE RETAILER LISTING (not an estimate, not a RADAR guess):
  Price: ₹${ctx.priceInrFormatted}
  Retailer: ${ctx.retailerDisplayName}
  Stock: ${ctx.stockStatus === 'in_stock' ? 'confirmed in stock' : 'confirmed out of stock'}
  Checked: ${ctx.checkedAt}

Use this price to decide your verdict (BUY NOW / WAIT / AVOID only for this article — IMPORT ONLY is not valid here, this set is confirmed listed in an Indian store right now) and to set the article's tone. Do NOT invent, round, or use a different price figure anywhere in the body — use exactly ₹${ctx.priceInrFormatted}.

INDIA PARAGRAPH FOR THIS ARTICLE: write the usual India Paragraph inside <!-- INDIA_PARAGRAPH --> ... <!-- /INDIA_PARAGRAPH --> — the confirmed price, "${ctx.retailerDisplayName}" as the store, and one relatable Indian comparison sentence (a number and an Indian reference, e.g. Spotify, Netflix, Amul, EMI). This set is already confirmed in stock at an Indian retailer right now — do NOT use "estimated", "expect to land around", or any 4–6 week India availability lag language; it's not an estimate and it's not launching later, it's on sale today.`;
}

// Opener variety. The model is shown the openings it must not repeat: earlier drafts in the same run, and the last
/**
 * The system prompt. earlierOpenings: opening sentences of drafts accepted earlier in this run.
 * recentOpenings: opening sentences of the last published pieces. With neither, it is the unchanged prompt.
 */
export function buildSystemPrompt(earlierOpenings: string[] = [], recentOpenings: string[] = []): string {
  requireDraftingText();
  const base = VOICE_EXAMPLES + OUTPUT_FORMAT;
  const batch = earlierOpenings.map((s) => s.trim()).filter(Boolean);
  const used = [...new Set([...batch, ...recentOpenings.map((s) => s.trim()).filter(Boolean)])];
  if (used.length === 0) return base;
  const shapeLine = batch.length
    ? ` For this piece, open with ${BATCH_OPENING_SHAPES[batch.length % BATCH_OPENING_SHAPES.length]}.`
    : '';
  return `${base}

OPENING VARIETY: these opening sentences are already used (earlier pieces in this run, and the last published pieces):
${used.map((s) => `- "${s}"`).join('\n')}
Do not open with any of them, and do not reuse their shape or wording.${shapeLine} BOI voice openers and wallet lines are still welcome; only the repetition is ruled out.`;
}

export function buildUserPrompt(input: BuildUserPromptInput): string {
  requireDraftingText();
  const {
    format, sourceTitle, sourceUrl, sourcePublishedAt,
    setNumber, fullBody, sourceExcerpt, indiaPriceContext, forceOpinionTake,
  } = input;
  const wordTarget = WORD_TARGETS[format] ?? WORD_TARGETS.news;
  const content    = fullBody || sourceExcerpt || sourceTitle || '(no content available)';
  const setLine    = setNumber
    ? `Set number: ${setNumber} (include in title)`
    : 'Set number: NOT FOUND — use India context in title instead';

  return `Write a BOI-voice ${format} article about the source below. Target: ${wordTarget} words in body.

Your entire response must be wrapped in the BOI_DRAFT markers exactly as specified in your instructions. No text before or after the markers.
${format === 'opinion' && forceOpinionTake ? FORCED_TAKE_INSTRUCTION : ''}
${indiaPriceContext}

SOURCE:
Title     : ${sourceTitle}
URL       : ${sourceUrl}
Published : ${sourcePublishedAt || 'unknown'}
${setLine}
${fullBody ? 'Full article body' : 'Excerpt'}: ${content}`;
}

export function parseDraftResponse(rawText: string, format?: string): ParsedDraft {
  if (!rawText?.trim()) throw new Error('LLM returned empty response');

  const si = rawText.indexOf('--- BOI_DRAFT_START ---');
  const ei = rawText.indexOf('--- BOI_DRAFT_END ---');
  if (si === -1 || ei === -1) throw new Error('Response missing BOI_DRAFT markers');

  const inner = rawText.slice(si + '--- BOI_DRAFT_START ---'.length, ei).trim();
  let title = '', parsedFormat = '', verdict: string | null = null, rating: number | null = null, inBody = false;
  const bodyLines: string[] = [];

  for (const line of inner.split('\n')) {
    if (!inBody) {
      if (line.startsWith('FORMAT:'))  parsedFormat = line.slice(7).trim();
      if (line.startsWith('TITLE:'))   title         = line.slice(6).trim();
      if (line.startsWith('VERDICT:')) {
        const v = line.slice(8).trim();
        verdict = ['BUY NOW', 'WAIT', 'IMPORT ONLY', 'AVOID'].includes(v) ? v : null;
      }
      if (line.startsWith('RATING:')) {
        const r = parseInt(line.slice(7).trim(), 10);
        rating = (Number.isInteger(r) && r >= 1 && r <= 5) ? r : null;
      }
      if (line.trim() === 'BODY:') inBody = true;
    } else { bodyLines.push(line); }
  }

  let body = bodyLines.join('\n').trim();
  if (!title || !body) throw new Error('Response missing TITLE or BODY');

  const resolvedFormat = format || parsedFormat || 'news';
  if (verdict && !body.toLowerCase().includes('verdict:')) {
    body += '\n\n' + (VERDICT_TEMPLATES[verdict] ?? '');
  }

  return { title, body, verdict, rating, format: resolvedFormat, wordCount: body.split(/\s+/).filter(Boolean).length };
}
