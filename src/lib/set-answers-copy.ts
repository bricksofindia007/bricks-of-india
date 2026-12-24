// The facts behind the two answers on a set page (24 Dec 2026): one shared list, rebuilt once a day (24 hours). It holds, per set,
// the lowest and highest price recorded in stock, the lowest older price with no stock record and the first day watched; and the
// theme middles. A page reads this list and the current price index only; nothing is read per page.
import { createServerClient } from '@/lib/supabase';
import { storedCache } from '@/lib/no-storage-render';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
import { readAllRows } from '@/lib/kv-list-cache';
import { requireEnabledStoreIds } from '@/lib/stores';
import { keepEnabled } from '@/lib/store-filter';
import { readPriceIndex } from '@/lib/price-index';
import { historyFacts, themeMedians, answerOne, answerTwo, inr, type HistoryRow, type AnswerFacts, type Answer } from '@/lib/set-answers';

export type AnswerList = {
  built: string;
  sets: Record<string, { lo: number | null; hi: number | null; lu: number | null; firstAt: string | null }>;
  medians: Record<string, number>;
  left: string[];
};

const HOUR_MS = 3_600_000;
/** A best price older than this hides both questions. */
export const ANSWER_PRICE_MAX_AGE_MS = 30 * HOUR_MS;

/** Builds the list from the database and the price index, once a day. A failed read throws; nothing is stored. */
export const loadAnswerList = storedCache(async (): Promise<AnswerList> => {
  const sb = createServerClient();
  const enabled = await requireEnabledStoreIds();
  const history = await readAllRows<HistoryRow>((from, to) =>
    sb.from('price_history').select('set_id, store_id, price_inr, in_stock, recorded_at').order('id', { ascending: true }).range(from, to));
  const sets = await readAllRows<{ set_number: string; pieces: number | null; theme: string; is_gwp: boolean | null }>((from, to) =>
    sb.from('sets').select('set_number, pieces, theme, is_gwp').order('set_number', { ascending: true }).range(from, to));
  const idx = await readPriceIndex();
  const bestOf = (n: string): number | null => {
    const rows = keepEnabled(idx.bySet.get(n) ?? [], enabled).filter((r) => r.in_stock && r.price_inr != null);
    return rows.length ? Math.min(...rows.map((r) => Number(r.price_inr))) : null;
  };
  const { medians, left } = themeMedians(sets.map((s) => ({ theme: s.theme, pieces: s.pieces, gwp: !!s.is_gwp, best: bestOf(s.set_number) })));
  return {
    built: new Date().toISOString().slice(0, 10),
    sets: Object.fromEntries(historyFacts(history, enabled)),
    medians,
    left,
  };
}, ['set_answer_list'], { revalidate: ARTICLE_COPY_SECONDS });

/**
 * The two questions for one set page, in the order they show (the first two items of its questions box). Empty when a fact is
 * missing, the best price is older than 30 hours, or the set has no question to show. Words come from set-answers.ts.
 */
export function answerFaqs(
  set: { set_number: string; name: string; theme: string; pieces: number | null; is_gwp?: boolean | null },
  summary: { best_price_inr: number | null; best_scraped_at: string | null } | null,
  storePrices: { store_id: string; compare_at_price_inr: number | null }[],
  list: AnswerList,
  now: Date = new Date(),
): { q: string; a: string }[] {
  if (!summary || summary.best_price_inr == null || !summary.best_scraped_at) return [];
  if (now.getTime() - Date.parse(summary.best_scraped_at) > ANSWER_PRICE_MAX_AGE_MS) return [];
  const facts = list.sets[set.set_number];
  if (!facts) return [];
  const mb = storePrices.find((p) => p.store_id === 'mybrickhouse');
  const f: AnswerFacts = {
    best: Number(summary.best_price_inr),
    lo: facts.lo,
    hi: facts.hi,
    lu: facts.lu,
    full: mb?.compare_at_price_inr ?? null,
    firstAt: facts.firstAt,
    pieces: set.pieces,
    theme: set.theme,
    gwp: !!set.is_gwp,
  };
  const today = now.toISOString().slice(0, 10);
  const out: { q: string; a: string }[] = [];
  const one: Answer = answerOne(f, today);
  if (one) out.push({ q: `Is ₹${inr(f.best)} a good price for ${set.name}?`, a: one.text });
  const two: Answer = answerTwo(f, list.medians);
  if (two) out.push({ q: 'What are you paying per brick?', a: two.text });
  return out;
}
