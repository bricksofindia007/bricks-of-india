// The two answers on a set page (D-2026-12-24-04). The words and the order of the cases are the approved ones in
// docs/specs/set-page-answers.md; these functions are pure. Facts come from the daily list (set-answers-copy.ts) and the
// current price index. Any missing fact hides the question; nothing is guessed.

export type AnswerFacts = {
  /** Today's best in-stock price, rupees. */
  best: number;
  /** Lowest price recorded while in stock (the list), or null. Today's price is always counted in. */
  lo: number | null;
  /** Highest price recorded while in stock, or null. */
  hi: number | null;
  /** Lowest older price that has no stock record, or null. */
  lu: number | null;
  /** lego.in's current full price (its own compare-at price), or null. Never the stored MRP. */
  full: number | null;
  /** First day the set was watched (YYYY-MM-DD), or null. */
  firstAt: string | null;
  /** Piece count, or null. */
  pieces: number | null;
  theme: string;
  /** A gift with purchase (not used for the per-brick answer). */
  gwp: boolean;
  /** True when lego.in's own row (not any other store) says the set is out of stock. */
  legoOut?: boolean;
};

export type Answer = { kase: string; text: string } | null;

/** Indian digit grouping (1,23,456), as the approved sentences print prices. */
export function inr(v: number): string {
  const s = String(Math.round(v));
  if (s.length <= 3) return s;
  const head = s.slice(0, -3).replace(/(?<=\d)(?=(\d\d)+$)/g, ',');
  return `${head},${s.slice(-3)}`;
}

const DAY_MS = 86_400_000;
const LONG_WATCH_DAYS = 60;

/** Question 1: "Is [price] a good price for [set name]?" Returns the case and the sentence, or null when no question is shown. */
export function answerOne(f: AnswerFacts, today: string): Answer {
  const b = f.best;
  const L = f.full;
  if (L && b > L) {
    // The sentence says lego.in is out of stock only when its own row says so; otherwise there is no question.
    if (!f.legoOut) return null;
    return { kase: 'above LEGO', text: `Not really. It's ₹${inr(b - L)} over lego.in's full price of ₹${inr(L)}, and lego.in is out of stock. That's the price of not waiting. Patience is free. We checked.` };
  }
  const watchedDays = f.firstAt ? Math.floor((Date.parse(today) - Date.parse(f.firstAt)) / DAY_MS) : null;
  if (watchedDays === null || watchedDays < LONG_WATCH_DAYS) return null; // too new: no question
  const lo = Math.min(...[f.lo, b].filter((x): x is number => x !== null));
  const hi = Math.max(...[f.hi, b].filter((x): x is number => x !== null));
  const d = L ? Math.floor((1 - b / L) * 100 + 1e-9) : null;
  if (f.lu !== null && f.lu < lo) {
    // An older, lower price whose stock we do not know.
    return d !== null && d >= 5 ? { kase: 'older low, stock unknown', text: `It's ${d}% under lego.in's full price of ₹${inr(L as number)}. We'll take it.` } : null;
  }
  if (b <= lo) {
    if (d !== null && d >= 10) return { kase: 'lowest, 10%+ off', text: `Yes. It's the lowest in-stock price we've recorded, and ${d}% under lego.in's full price of ₹${inr(L as number)}. Your wallet can stop pretending to think about it.` };
    if (d !== null && d >= 1) return { kase: 'lowest, small cut', text: `It's the lowest in-stock price we've recorded, ${d}% under lego.in's full price of ₹${inr(L as number)}. Not a heist. Still a win.` };
    if (hi > b) return { kase: 'lowest, no cut', text: "It's the lowest in-stock price we've recorded. It has cost more. Your timing is excellent, for once." };
    if (L && b === L) return { kase: 'never cheaper', text: "It's lego.in's full price, and we've never recorded it in stock for less. If you're waiting for a discount, bring a book." };
    return null;
  }
  const gap = (b - lo) / lo;
  if (gap < 0.05) return { kase: 'close to lowest', text: `Close to the best. The lowest in-stock price we've recorded is ₹${inr(lo)}, so you're ₹${inr(b - lo)} away from perfect. We'd let it go. Probably.` };
  if (d !== null && d >= 10) return { kase: 'good, been lower', text: `Good, not legendary. It's ${d}% under lego.in's full price of ₹${inr(L as number)}. But we've recorded it in stock at ₹${inr(lo)}, and your wallet deserves to know that.` };
  return { kase: 'been lower', text: `You can do better, if you can wait. We've recorded it in stock at ₹${inr(lo)}. No promises it goes back there.` };
}

/** Question 2: "What are you paying per brick?" `medians` holds each theme's middle price per piece. */
export function answerTwo(f: AnswerFacts, medians: Record<string, number>): Answer {
  if (!(f.pieces && f.pieces >= 100 && !f.gwp && f.theme in medians)) return null;
  const p = f.best / f.pieces;
  const m = medians[f.theme];
  const x = p / m;
  const start = `₹${p.toFixed(2)}. The ${f.theme} sets we track usually sit around ₹${m.toFixed(2)}, so `;
  if (x <= 0.9) return { kase: 'below', text: start + 'every piece in here is quietly a bargain.' };
  if (x < 1.1) return { kase: 'normal', text: start + 'this one is perfectly normal. No drama. Rare, for LEGO.' };
  return { kase: 'above', text: start + "you're paying for something other than brick count. Minifigures? A licence? Pure vibes? Your call." };
}

/** Python's statistics.quantiles(n=4) with the default 'exclusive' method. */
export function quartiles(values: number[]): [number, number, number] {
  const d = [...values].sort((a, b) => a - b);
  const m = d.length + 1;
  const at = (i: number) => {
    const j = Math.floor((i * m) / 4);
    const delta = i * m - j * 4;
    return (d[j - 1] * (4 - delta) + d[j] * delta) / 4;
  };
  return [at(1), at(2), at(3)];
}

function median(values: number[]): number {
  const d = [...values].sort((a, b) => a - b);
  const mid = Math.floor(d.length / 2);
  return d.length % 2 ? d[mid] : (d[mid - 1] + d[mid]) / 2;
}

export type MedianInput = { theme: string; pieces: number | null; gwp: boolean; best: number | null };

/**
 * The middle price per piece of each theme: sets with at least 100 pieces, not a gift with purchase, at least 10 per theme,
 * and a theme whose middle half is at most 1.8 times wide. `left` names the themes left out as too mixed.
 */
export function themeMedians(rows: MedianInput[]): { medians: Record<string, number>; left: string[] } {
  const groups = new Map<string, number[]>();
  for (const r of rows) {
    if (r.best === null || !r.pieces || r.pieces < 100 || r.gwp) continue;
    const list = groups.get(r.theme) ?? [];
    list.push(r.best / r.pieces);
    groups.set(r.theme, list);
  }
  const medians: Record<string, number> = {};
  const left: string[] = [];
  for (const [theme, list] of groups) {
    if (list.length < 10) continue;
    const [q1, , q3] = quartiles(list);
    if (q3 / q1 <= 1.8) medians[theme] = median(list);
    else left.push(theme);
  }
  return { medians, left };
}

export type HistoryRow = { set_id: string; store_id: string; price_inr: number | null; in_stock: boolean | null; recorded_at: string };

/** Lowest in stock, highest in stock, lowest older price with no stock record, and first day watched, per set (enabled stores only). */
export function historyFacts(rows: HistoryRow[], enabled: Set<string>): Map<string, { lo: number | null; hi: number | null; lu: number | null; firstAt: string | null }> {
  const out = new Map<string, { lo: number | null; hi: number | null; lu: number | null; firstAt: string | null }>();
  for (const r of rows) {
    if (!enabled.has(r.store_id) || r.price_inr === null) continue;
    const f = out.get(r.set_id) ?? { lo: null, hi: null, lu: null, firstAt: null };
    const day = r.recorded_at.slice(0, 10);
    if (f.firstAt === null || day < f.firstAt) f.firstAt = day;
    if (r.in_stock === true) {
      f.lo = f.lo === null ? r.price_inr : Math.min(f.lo, r.price_inr);
      f.hi = f.hi === null ? r.price_inr : Math.max(f.hi, r.price_inr);
    } else if (r.in_stock === null) {
      f.lu = f.lu === null ? r.price_inr : Math.min(f.lu, r.price_inr);
    }
    out.set(r.set_id, f);
  }
  return out;
}
