// The recently published article bodies, read once per generation and used in three places:
//   - the draft prompt shows the model the openings it must not repeat;
//   - Gate 12 rejects an opening used in the last RECENT_OPENERS_WINDOW published pieces (news, reviews and guides);
//   - Gate 8 rejects an opening at least 85% similar to one in the last 30 rows of each table (gate8Bodies).
// A failed read is reported, never thrown, so generation carries on with the batch only.
import type { SupabaseClient } from '@supabase/supabase-js';
import { RECENT_OPENERS_WINDOW, openingSentence, normalizeOpenerForSimilarity, openersSimilar } from './opener-pattern';

/** Rows read from each table for the Gate 8 corpus. */
export const GATE8_ROWS_PER_TABLE = 30;
/** The prompt lists at most this many openings. */
export const PROMPT_OPENER_LINES = 40;

export type RecentOpeners = {
  /** Newest RECENT_OPENERS_WINDOW bodies across the three tables (the Gate 12 list). */
  bodies: string[];
  /** Newest GATE8_ROWS_PER_TABLE bodies of each table (the Gate 8 corpus; includes `bodies`). */
  gate8Bodies: string[];
  error: string | null;
};

export async function recentOpeners(sb: SupabaseClient, perTable: number = GATE8_ROWS_PER_TABLE): Promise<RecentOpeners> {
  try {
    const res = await Promise.all(['news_articles', 'reviews', 'guides'].map((t) =>
      sb.from(t).select('content, published_at').not('published_at', 'is', null).order('published_at', { ascending: false }).limit(perTable)));
    const err = res.find((r) => r.error)?.error;
    if (err) return { bodies: [], gate8Bodies: [], error: err.message };
    const rows = res.flatMap((r) => (r.data ?? []) as { content: string | null; published_at: string }[]);
    const gate8Bodies = rows.map((r) => r.content ?? '');
    const bodies = [...rows]
      .sort((a, b) => b.published_at.localeCompare(a.published_at))
      .slice(0, RECENT_OPENERS_WINDOW)
      .map((r) => r.content ?? '');
    return { bodies, gate8Bodies, error: null };
  } catch (e) {
    return { bodies: [], gate8Bodies: [], error: (e as Error).message };
  }
}

/** Feedback for the one regeneration when the opener repeats a recent one: names the openings to avoid. */
export function openerReuseFeedback(avoid: string[]): string {
  const list = avoid.map((s) => `"${s}"`).join(' ');
  return `Your opening sentence is too close to one of these recent openings, so it is not allowed: ${list} Write a new opening that uses none of these sentences, and not their shape or wording.`;
}

/**
 * The openings the prompt shows: the batch's accepted drafts first, then the recent published pieces, then the Gate 8
 * corpus. An opening the Gate 8 test would reject against one already listed is dropped, and the list is capped.
 */
export function promptOpeningSentences(batchBodies: string[], recent: RecentOpeners): string[] {
  const kept: { key: string; sentence: string }[] = [];
  const candidates = [...batchBodies, ...recent.bodies, ...recent.gate8Bodies];
  for (const body of candidates) {
    if (kept.length >= PROMPT_OPENER_LINES) break;
    const key = normalizeOpenerForSimilarity(body ?? '');
    if (key.length < 20) continue;
    if (kept.some((k) => openersSimilar(k.key, key))) continue;
    const sentence = openingSentence(body ?? '');
    if (sentence) kept.push({ key, sentence });
  }
  return kept.map((k) => k.sentence);
}
