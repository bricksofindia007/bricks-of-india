// Launch dates for the India release calendar. Rows come from public.set_launches (read on the server only).
// Pure helpers: no database calls here, so they can be tested directly.
import { setPagePath } from '@/lib/wishlist-share';
import { PRICE_BOUND_HOURS } from '@/lib/price-freshness';
import { STORE_DISPLAY_NAMES, storeDisplayName } from '@/lib/store-display-names';

export type LaunchRegion = 'US' | 'IN';
export type LaunchStatus = 'announced' | 'confirmed';

export type LaunchRow = {
  set_number: string;
  region: LaunchRegion;
  launch_date: string; // YYYY-MM-DD
  status: LaunchStatus;
  source_url: string;
  checked_at: string;
};

export type LaunchSet = {
  set_number: string;
  name: string;
  image_url: string | null;
  rebrickable_id: string | null;
};

export type LaunchEntry = {
  set_number: string;
  name: string;
  image_url: string | null;
  rebrickable_id: string | null;
  setHref: string | null;
  us: LaunchRow | null;
  india: LaunchRow | null;
};

export type LaunchGroup = {
  month: string; // YYYY-MM
  label: string; // "January 2027"
  entries: LaunchEntry[];
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A date as the site writes it, for example 1 January 2027. Uses the calendar date only, never a time zone shift. */
export function formatLaunchDate(iso: string): string {
  if (!DATE_RE.test(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "US release: 1 January 2027". A US date is always labelled as a US date. */
export function usLine(row: LaunchRow): string {
  return `US release: ${formatLaunchDate(row.launch_date)}`;
}

/** "India release: 3 March 2027". Shown only when the India row is confirmed; otherwise null. */
export function indiaLine(row: LaunchRow | null): string | null {
  if (!row || row.status !== 'confirmed') return null;
  return `India release: ${formatLaunchDate(row.launch_date)}`;
}

/** Keeps only rows that can be shown: a date, a known region and status, and a source link. */
export function usableRows(rows: LaunchRow[]): LaunchRow[] {
  return rows.filter((r) =>
    DATE_RE.test(r.launch_date)
    && (r.region === 'US' || r.region === 'IN')
    && (r.status === 'announced' || r.status === 'confirmed')
    && typeof r.source_url === 'string' && r.source_url.trim().length > 0,
  );
}

/**
 * Groups launches by the month of their earliest date. A set with a US and an India row is one entry.
 * A set not in the sets list is left out (there is no name or picture to show). A set on sale at a
 * store (onSale) gets a link to its set page.
 */
export function buildLaunchGroups(rows: LaunchRow[], sets: LaunchSet[], onSale: ReadonlySet<string>): LaunchGroup[] {
  const setByNumber = new Map(sets.map((s) => [s.set_number, s]));
  const bySet = new Map<string, LaunchEntry>();
  for (const r of usableRows(rows)) {
    if (r.region === 'IN' && r.status !== 'confirmed') continue;
    const s = setByNumber.get(r.set_number);
    if (!s) continue;
    let e = bySet.get(r.set_number);
    if (!e) {
      e = {
        set_number: s.set_number,
        name: s.name,
        image_url: s.image_url,
        rebrickable_id: s.rebrickable_id,
        setHref: onSale.has(s.set_number) ? setPagePath(s.set_number, s.name) : null,
        us: null,
        india: null,
      };
      bySet.set(r.set_number, e);
    }
    if (r.region === 'US') e.us = r;
    // An India date is used only when it is confirmed. An unconfirmed one never reaches the page, not even for grouping.
    else if (r.status === 'confirmed') e.india = r;
  }

  const groups = new Map<string, LaunchGroup>();
  const entries = [...bySet.values()].sort((a, b) => {
    const da = firstDate(a), db = firstDate(b);
    return da === db ? a.set_number.localeCompare(b.set_number) : da < db ? -1 : 1;
  });
  for (const e of entries) {
    const d = firstDate(e);
    const month = d.slice(0, 7);
    let g = groups.get(month);
    if (!g) {
      const [y, m] = month.split('-').map(Number);
      g = { month, label: `${MONTHS[m - 1]} ${y}`, entries: [] };
      groups.set(month, g);
    }
    g.entries.push(e);
  }
  return [...groups.values()].sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
}

function firstDate(e: LaunchEntry): string {
  const dates = [e.us?.launch_date, e.india?.launch_date].filter((d): d is string => !!d).sort();
  return dates[0] ?? '';
}

// ---- India launch tracker (D-2026-12-18-01) ----
// What we hold, and nothing more: the price summary for the set and an existing published review's verdict.
// "On sale in India" needs a shown store that has the set in stock at a price read within the 48-hour bound;
// the summary's own count alone is not enough (no store name, no age check).

export type TrackerPrice = {
  best_price_inr: number | null;
  best_store_ids: string[] | null;
  in_stock_store_count: number;
  best_scraped_at: string | null;
};

export type IndiaStatus = {
  onSale: boolean;
  price: number | null;   // the cheapest in-stock price at a shown store, when onSale
  store: string | null;   // the display name of that store, when onSale
};

/** Pure: India status for one set. Not on sale unless a shown store, in stock, priced, read within the bound. */
export function indiaStatus(p: TrackerPrice | null | undefined, now = Date.now()): IndiaStatus {
  const none: IndiaStatus = { onSale: false, price: null, store: null };
  if (!p || p.best_price_inr == null || p.in_stock_store_count <= 0 || !p.best_scraped_at) return none;
  const age = (now - Date.parse(p.best_scraped_at)) / 3_600_000;
  if (!Number.isFinite(age) || age < 0 || age > PRICE_BOUND_HOURS) return none;
  const shown = (p.best_store_ids ?? []).filter((id) => id in STORE_DISPLAY_NAMES);
  if (shown.length === 0) return none;
  return { onSale: true, price: p.best_price_inr, store: storeDisplayName(shown[0]) };
}

/** Pure: "Not seen in India yet" or the on-sale line with the cheapest shop. */
export function indiaStatusLine(s: IndiaStatus): string {
  if (!s.onSale || s.price == null || !s.store) return 'Not seen in India yet';
  return `On sale in India from ${s.store}: ₹${s.price.toLocaleString('en-IN')}`;
}

const VERDICT_LINES: Record<string, string> = {
  'BUY NOW': 'Our verdict: buy now',
  'WAIT': 'Our verdict: wait',
  'AVOID': 'Our verdict: skip',
};

/** Pure: the buy, wait or skip line from a published review's verdict. Null when there is no review or no such verdict. */
export function verdictLine(verdict: string | null | undefined): string | null {
  return verdict ? (VERDICT_LINES[verdict] ?? null) : null;
}
