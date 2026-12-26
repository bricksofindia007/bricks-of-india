// The upcoming sets page: sets LEGO has announced for the US and that are not in India yet.
// Pure helpers only: no database calls here, so they can be tested directly. The words are the owner's approved block.
import { setPagePath } from '@/lib/wishlist-share';
import { formatLaunchDate, indiaStatus, type TrackerPrice } from '@/lib/set-launches';

export const LEGO_COMING_SOON_URL = 'https://www.lego.com/en-us/categories/coming-soon';

/** The approved words. Change none and add none here without the owner's approval. */
export const UPCOMING_WORDS = {
  menu: 'Upcoming',
  heading: 'UPCOMING LEGO SETS',
  tagline: 'A sneak peek at what your salary will be doing next year. Coming soon to a shelf near you. Leaving soon: your savings.',
  line: 'Announced in the US, not in India yet. The sets are still on their way. Your excuses should be too.',
  note: 'These are US release dates, straight from LEGO. Nobody has told us the India dates, and we don\'t do astrology. The day a set lands at a shop we track, its price shows up here. Hide your wallet accordingly.',
  noteLink: 'LEGO',
  jokeBefore: 'Your savings are safe. For now.',
  jokeOut: 'So is your bank balance.',
  jokeOnSale: 'Your wallet has been notified.',
  foot: 'Announced by LEGO, not guessed by us. LEGO® is a trademark of The LEGO Group which does not sponsor or endorse this site.',
  newsletterHeading: '🔔 GET NOTIFIED ABOUT NEW RELEASES',
  newsletterText: 'Sign up for the newsletter and we\'ll tell you when new sets hit Indian stores. Before your wallet even knows what\'s happening.',
  newsletterLink: 'Subscribe to Deals Newsletter →',
} as const;

export const usBeforeLine = (date: string) => `US release: ${date}. Not in India yet.`;
export const usOutLine = (date: string) => `Out in the US since ${date}. India is still waiting.`;
export const onSaleLine = (store: string, price: number) => `It's here. ${store}: ₹${price.toLocaleString('en-IN')}.`;

export type UpcomingRow = {
  set_number: string;
  name: string;
  launch_date: string; // YYYY-MM-DD, the US date
  source_url: string;
};

export type UpcomingSet = {
  set_number: string;
  name: string;
  image_url: string | null;
  rebrickable_id: string | null;
  theme?: string | null;
};

export type UpcomingState = 'onSale' | 'before' | 'out';

export type UpcomingCard = {
  set_number: string;
  name: string;
  image_url: string;
  rebrickable_id: string | null;
  setHref: string | null;   // whole card links here only when on sale
  state: UpcomingState;
  line: string;             // the state line, from the approved words
  joke: string | null;
  usDate: string;           // the US date, for ordering
  theme: string | null;     // the set's theme, for the Theme box; null when the catalogue has none
};

export type UpcomingGroup = { month: string; label: string; cards: UpcomingCard[] };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * Today's date in New York (YYYY-MM-DD). A set is "out in the US" once its US date has come in US time, so the
 * comparison uses New York's date, not India's (a 1 January in India is still 31 December in New York).
 */
export function usToday(now: number = Date.now()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
}

/** The picture address for a set: the catalogue's, otherwise Rebrickable's standard address for the set number. */
export function pictureFor(set_number: string, catalogueImage: string | null): string {
  return catalogueImage && catalogueImage.trim() ? catalogueImage : `https://cdn.rebrickable.com/media/sets/${set_number}-1.jpg`;
}

/**
 * Builds the groups. Rows without a date, a name or a source link are left out. Each set is in the month of its US date.
 * Inside a month, sets on sale in India come first, then by date, then by set number. The state joke shows on the first
 * card of each month only; the on-sale joke shows on every on-sale card.
 */
export function buildUpcomingGroups(
  rows: UpcomingRow[],
  sets: UpcomingSet[],
  prices: Record<string, TrackerPrice>,
  today: string,
  now: number = Date.now(),
): UpcomingGroup[] {
  const setBy = new Map(sets.map((s) => [s.set_number, s]));
  const seen = new Set<string>();
  const cards: UpcomingCard[] = [];
  for (const r of rows) {
    if (!DATE_RE.test(r.launch_date) || !r.name?.trim() || !r.source_url?.trim() || seen.has(r.set_number)) continue;
    seen.add(r.set_number);
    const s = setBy.get(r.set_number);
    const status = indiaStatus(prices[r.set_number], now);
    const date = formatLaunchDate(r.launch_date);
    let state: UpcomingState;
    let line: string;
    if (status.onSale && status.store && status.price != null) {
      state = 'onSale';
      line = onSaleLine(status.store, status.price);
    } else if (r.launch_date <= today) {
      state = 'out';
      line = usOutLine(date);
    } else {
      state = 'before';
      line = usBeforeLine(date);
    }
    cards.push({
      set_number: r.set_number,
      name: s?.name?.trim() || r.name.trim(),
      image_url: pictureFor(r.set_number, s?.image_url ?? null),
      rebrickable_id: s?.rebrickable_id ?? null,
      setHref: state === 'onSale' && s ? setPagePath(s.set_number, s.name) : null,
      state,
      line,
      joke: null,
      usDate: r.launch_date,
      theme: s?.theme?.trim() || null,
    });
  }

  cards.sort((a, b) => {
    const aSale = a.state === 'onSale' ? 0 : 1, bSale = b.state === 'onSale' ? 0 : 1;
    if (a.usDate.slice(0, 7) !== b.usDate.slice(0, 7)) return a.usDate < b.usDate ? -1 : 1;
    if (aSale !== bSale) return aSale - bSale;
    if (a.usDate !== b.usDate) return a.usDate < b.usDate ? -1 : 1;
    return a.set_number.localeCompare(b.set_number);
  });

  return groupCards(cards);
}

/** Groups already-sorted cards by the month of their US date, and sets the jokes: one per month, on its first card. */
function groupCards(cards: UpcomingCard[]): UpcomingGroup[] {
  const groups = new Map<string, UpcomingGroup>();
  for (const c of cards) {
    const month = c.usDate.slice(0, 7);
    let g = groups.get(month);
    if (!g) {
      const [y, m] = month.split('-').map(Number);
      g = { month, label: `${MONTHS[m - 1]} ${y}`, cards: [] };
      groups.set(month, g);
    }
    c.joke = null;
    if (c.state === 'onSale') c.joke = UPCOMING_WORDS.jokeOnSale;
    else if (g.cards.length === 0) c.joke = c.state === 'out' ? UPCOMING_WORDS.jokeOut : UPCOMING_WORDS.jokeBefore;
    g.cards.push(c);
  }
  return [...groups.values()];
}

/** The themes on the list, sorted. A set without a theme adds none. */
export function upcomingThemes(groups: UpcomingGroup[]): string[] {
  return [...new Set(groups.flatMap((g) => g.cards.map((c) => c.theme).filter((t): t is string => !!t)))].sort();
}

/**
 * The list for one theme: only its cards, grouped again, so the jokes and the months follow the filtered list. An empty
 * month leaves out its heading. A set without a theme shows under "All themes" only (no theme chosen).
 */
export function filterUpcomingGroups(groups: UpcomingGroup[], theme: string): UpcomingGroup[] {
  if (!theme) return groups;
  const cards = groups.flatMap((g) => g.cards).filter((c) => c.theme === theme);
  return groupCards(cards);
}
