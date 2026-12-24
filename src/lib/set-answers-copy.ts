// The facts behind the two answers on a set page: one shared list, rebuilt once a day (24 hours). It holds, for each set with a
// price today, the lowest and highest price recorded in stock, the lowest older price with no stock record and the first day
// watched; and the theme middles. A page reads this list and the current price index only.
import { createServerClient } from '@/lib/supabase';
import { storedCache } from '@/lib/no-storage-render';
import { ARTICLE_COPY_SECONDS } from '@/lib/shared-copy';
import { readAllRows } from '@/lib/kv-list-cache';
import { must } from '@/lib/read-result';
import { requireEnabledStoreIds } from '@/lib/stores';
import { keepEnabled } from '@/lib/store-filter';
import { readPriceIndex } from '@/lib/price-index';
import { historyFacts, themeMedians, answerOne, answerTwo, inr, type HistoryRow, type AnswerFacts, type Answer, type MedianInput } from '@/lib/set-answers';
import type { PriceListRow } from '@/lib/set-page-prices';

export type AnswerList = {
  built: string;
  sets: Record<string, { lo: number | null; hi: number | null; lu: number | null; firstAt: string | null }>;
  medians: Record<string, number>;
  left: string[];
};

const HOUR_MS = 3_600_000;
/** A best price, and lego.in's own row, older than this hides the answers that use them. */
export const ANSWER_PRICE_MAX_AGE_MS = 30 * HOUR_MS;
/** Sets read per request when the list is built. */
export const LIST_CHUNK_SETS = 150;

type SetRow = { set_number: string; pieces: number | null; theme: string; is_gwp: boolean | null };

/**
 * Builds the list from the database and the price index, once a day. Reads the sets, pieces, theme and gift flag, and the
 * history, only for sets that have an in-stock price today, in chunks of LIST_CHUNK_SETS. A failed read throws; nothing is stored.
 */
export const loadAnswerList = storedCache(async (): Promise<AnswerList> => {
  const sb = createServerClient();
  const enabled = await requireEnabledStoreIds();
  const idx = await readPriceIndex();
  const bestOf = (n: string): number | null => {
    const rows = keepEnabled(idx.bySet.get(n) ?? [], enabled).filter((r) => r.in_stock && r.price_inr != null);
    return rows.length ? Math.min(...rows.map((r) => Number(r.price_inr))) : null;
  };
  const priced = [...idx.bySet.keys()].filter((n) => bestOf(n) !== null).sort();
  const storeIds = [...enabled];
  const setRows: SetRow[] = [];
  const history: HistoryRow[] = [];
  for (let i = 0; i < priced.length; i += LIST_CHUNK_SETS) {
    const chunk = priced.slice(i, i + LIST_CHUNK_SETS);
    const sets = must(await sb.from('sets').select('set_number, pieces, theme, is_gwp').in('set_number', chunk));
    setRows.push(...(sets as SetRow[]));
    const rows = await readAllRows<HistoryRow>((from, to) =>
      sb.from('price_history').select('set_id, store_id, price_inr, in_stock, recorded_at').in('set_id', chunk).in('store_id', storeIds).order('id', { ascending: true }).range(from, to));
    history.push(...rows);
  }
  const medianRows: MedianInput[] = setRows.map((s) => ({ theme: s.theme, pieces: s.pieces, gwp: !!s.is_gwp, best: bestOf(s.set_number) }));
  const { medians, left } = themeMedians(medianRows);
  return {
    built: new Date().toISOString().slice(0, 10),
    sets: Object.fromEntries(historyFacts(history, enabled)),
    medians,
    left,
  };
}, ['set_answer_list'], { revalidate: ARTICLE_COPY_SECONDS });

/**
 * The two questions for one set page, in the order they show (the first two items of its questions box). Empty when a fact is
 * missing, the best price is older than 30 hours, or the set has no question to show.
 *
 * lego.in's full price is its sale column when that column is higher than its price, otherwise its price (an empty sale column
 * means nothing is on sale). lego.in's row is used whether in stock or not, when it is at most 30 hours old.
 */
export function answerFaqs(
  set: { set_number: string; name: string; theme: string; pieces: number | null; is_gwp?: boolean | null },
  summary: { best_price_inr: number | null; best_scraped_at: string | null } | null,
  storePrices: PriceListRow[],
  list: AnswerList,
  now: Date = new Date(),
): { q: string; a: string }[] {
  if (!summary || summary.best_price_inr == null || !summary.best_scraped_at) return [];
  if (now.getTime() - Date.parse(summary.best_scraped_at) > ANSWER_PRICE_MAX_AGE_MS) return [];
  const facts = list.sets[set.set_number];
  if (!facts) return [];
  const mb = storePrices.find((p) => p.store_id === 'mybrickhouse');
  const legoFresh = !!mb && mb.price_inr != null && now.getTime() - Date.parse(mb.scraped_at) <= ANSWER_PRICE_MAX_AGE_MS;
  const legoPrice = legoFresh ? Number(mb!.price_inr) : null;
  const legoSale = legoFresh && mb!.compare_at_price_inr != null ? Number(mb!.compare_at_price_inr) : null;
  const full = legoPrice === null ? null : legoSale !== null && legoSale > legoPrice ? legoSale : legoPrice;
  const f: AnswerFacts = {
    best: Number(summary.best_price_inr),
    lo: facts.lo,
    hi: facts.hi,
    lu: facts.lu,
    full,
    firstAt: facts.firstAt,
    pieces: set.pieces,
    theme: set.theme,
    gwp: !!set.is_gwp,
    legoOut: legoFresh && mb!.in_stock === false,
  };
  const today = now.toISOString().slice(0, 10);
  const out: { q: string; a: string }[] = [];
  const one: Answer = answerOne(f, today);
  if (one) out.push({ q: `Is ₹${inr(f.best)} a good price for ${set.name}?`, a: one.text });
  const two: Answer = answerTwo(f, list.medians);
  if (two) out.push({ q: 'What are you paying per brick?', a: two.text });
  return out;
}

/**
 * The page's two questions, or none when the list cannot be read: a failed read hides both questions and the page renders as
 * it always did. Never throws.
 */
export async function answerFaqsSafe(
  set: { set_number: string; name: string; theme: string; pieces: number | null; is_gwp?: boolean | null },
  summary: { best_price_inr: number | null; best_scraped_at: string | null } | null,
  storePrices: PriceListRow[],
  load: () => Promise<AnswerList>,
  now: Date = new Date(),
): Promise<{ q: string; a: string }[]> {
  try {
    return answerFaqs(set, summary, storePrices, await load(), now);
  } catch {
    return [];
  }
}
