// The last RECENT_OPENERS_WINDOW published article bodies (news, reviews and guides together, newest first).
// One helper, one list: the draft prompt shows the model these openings, and the Gate 12 check rejects a draft
// that repeats one of them. A failed read is reported, never thrown, so generation carries on with the batch only.
import type { SupabaseClient } from '@supabase/supabase-js';
import { RECENT_OPENERS_WINDOW, openingSentence } from './opener-pattern';

export type RecentOpeners = { bodies: string[]; error: string | null };

export async function recentOpeners(sb: SupabaseClient, n: number = RECENT_OPENERS_WINDOW): Promise<RecentOpeners> {
  try {
    const res = await Promise.all(['news_articles', 'reviews', 'guides'].map((t) =>
      sb.from(t).select('content, published_at').not('published_at', 'is', null).order('published_at', { ascending: false }).limit(n)));
    const err = res.find((r) => r.error)?.error;
    if (err) return { bodies: [], error: err.message };
    const bodies = res
      .flatMap((r) => (r.data ?? []) as { content: string | null; published_at: string }[])
      .sort((a, b) => b.published_at.localeCompare(a.published_at))
      .slice(0, n)
      .map((r) => r.content ?? '');
    return { bodies, error: null };
  } catch (e) {
    return { bodies: [], error: (e as Error).message };
  }
}

/** The opening sentence of each recent body, in the same order: what the prompt shows and the gate compares. */
export function recentOpeningSentences(bodies: string[]): string[] {
  return bodies.map((b) => openingSentence(b ?? ''));
}
