// The upcoming sets page: card states, jokes, a set outside the catalogue, a set landing in India,
// the forward from /calendar, empty and failed reads, the approved words, and no LEGO picture address on the page.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildUpcomingGroups, filterUpcomingGroups, upcomingThemes, UPCOMING_WORDS, LEGO_COMING_SOON_URL, pictureFor, usToday, usBeforeLine, usOutLine, onSaleLine, type UpcomingRow } from '../src/lib/upcoming-sets';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const NOW = Date.parse('2026-12-23T12:00:00Z');
const TODAY = '2026-12-23';
const fresh = new Date(NOW - 3600_000).toISOString();

const rows: UpcomingRow[] = [
  { set_number: '42248', name: 'Ferrari F80 Car', launch_date: '2027-01-01', source_url: 'https://www.lego.com/en-us/product/ferrari-f80-car-42248' },
  { set_number: '11519', name: 'Wild Orchid', launch_date: '2027-01-04', source_url: 'https://www.lego.com/en-us/product/wild-orchid-11519' },
  { set_number: '11516', name: 'Cherry Blossom Branches', launch_date: '2027-01-01', source_url: 'https://www.lego.com/en-us/product/cherry-blossom-branches-11516' },
  { set_number: '77273', name: 'Visa Cash App RB VCARB 03 F1 Race Car', launch_date: '2027-03-01', source_url: 'https://www.lego.com/en-us/product/visa-cash-app-rb-vcarb-03-f1-race-car-77273' },
  { set_number: '11391', name: 'Clock Tower', launch_date: '2026-12-20', source_url: 'https://www.lego.com/en-us/product/clock-tower-11391' },
];
const sets = [
  { set_number: '42248', name: 'Ferrari F80 Car', image_url: 'https://cdn.rebrickable.com/media/sets/42248-1.jpg', rebrickable_id: '42248-1' },
  { set_number: '77273', name: 'Visa Cash App RB VCARB 03 F1 Race Car', image_url: null, rebrickable_id: null },
  { set_number: '11519', name: 'Wild Orchid', image_url: null, rebrickable_id: null },
];
const onSalePrice = { '11519': { best_price_inr: 4999, best_store_ids: ['mybrickhouse'], in_stock_store_count: 1, best_scraped_at: fresh } };

describe('card states and the approved lines', () => {
  const groups = buildUpcomingGroups(rows, sets, onSalePrice, TODAY, NOW);
  const all = groups.flatMap((g) => g.cards);
  const card = (n: string) => all.find((c) => c.set_number === n)!;

  it('before the US release: the US date line and "Not in India yet."', () => {
    expect(card('77273').line).toBe('US release: 1 March 2027. Not in India yet.');
    expect(card('77273').state).toBe('before');
  });
  it('out in the US: the "Out in the US since" line, on or before today', () => {
    expect(card('11391').line).toBe('Out in the US since 20 December 2026. India is still waiting.');
    expect(card('11391').state).toBe('out');
  });
  it('on sale in India: "It\'s here. LEGO.in: ₹4,999." and the card links to the set page', () => {
    expect(card('11519').line).toBe("It's here. LEGO.in: ₹4,999.");
    expect(card('11519').state).toBe('onSale');
    expect(card('11519').setHref).toMatch(/^\/sets\/11519/);
  });
  it('a card not on sale has no link', () => {
    expect(card('42248').setHref).toBeNull();
    expect(card('77273').setHref).toBeNull();
  });
  it('the line helpers produce the approved wording', () => {
    expect(usBeforeLine('1 January 2027')).toBe('US release: 1 January 2027. Not in India yet.');
    expect(usOutLine('1 January 2027')).toBe('Out in the US since 1 January 2027. India is still waiting.');
    expect(onSaleLine('LEGO.in', 4999)).toBe("It's here. LEGO.in: ₹4,999.");
  });
});

describe('grouping and jokes', () => {
  const groups = buildUpcomingGroups(rows, sets, onSalePrice, TODAY, NOW);

  it('groups by the month of the US date, oldest first, with the month label', () => {
    expect(groups.map((g) => g.label)).toEqual(['December 2026', 'January 2027', 'March 2027']);
  });
  it('the state joke shows on the first card of each month only', () => {
 // January: the on-sale set sorts first, so its on-sale joke shows; the other two cards get no state joke.
    const jan = groups.find((g) => g.month === '2027-01')!;
    expect(jan.cards[0].joke).toBe(UPCOMING_WORDS.jokeOnSale);
    expect(jan.cards[1].joke).toBeNull();
    expect(jan.cards[2].joke).toBeNull();
 // March: its first card is a "before" card, so it carries the before joke.
    const mar = groups.find((g) => g.month === '2027-03')!;
    expect(mar.cards[0].joke).toBe(UPCOMING_WORDS.jokeBefore);
 // December: an "out" card carries the out joke.
    const dec = groups.find((g) => g.month === '2026-12')!;
    expect(dec.cards[0].joke).toBe(UPCOMING_WORDS.jokeOut);
  });
  it('the on-sale joke shows on every on-sale card, not only the first of a month', () => {
    const multi = buildUpcomingGroups(
      [
        { set_number: '11519', name: 'Wild Orchid', launch_date: '2027-01-04', source_url: 'https://x' },
        { set_number: '11516', name: 'Cherry Blossom Branches', launch_date: '2027-01-01', source_url: 'https://x' },
      ],
      [],
      { '11519': onSalePrice['11519'], '11516': { best_price_inr: 3000, best_store_ids: ['toycra'], in_stock_store_count: 1, best_scraped_at: fresh } },
      TODAY,
      NOW,
    )[0];
    expect(multi.cards.every((c) => c.joke === UPCOMING_WORDS.jokeOnSale)).toBe(true);
  });
  it('a set landing in India moves to the top of its month', () => {
    const jan = groups.find((g) => g.month === '2027-01')!;
    expect(jan.cards[0].set_number).toBe('11519');
  });
});

describe('a set outside the catalogue', () => {
  it('shows its name from the table and the Rebrickable picture address', () => {
    const g = buildUpcomingGroups([{ set_number: '11519', name: 'Wild Orchid', launch_date: '2027-01-04', source_url: 'https://x' }], [], {}, TODAY, NOW);
    const c = g[0].cards[0];
    expect(c.name).toBe('Wild Orchid');
    expect(c.image_url).toBe('https://cdn.rebrickable.com/media/sets/11519-1.jpg');
    expect(pictureFor('11519', null)).toBe('https://cdn.rebrickable.com/media/sets/11519-1.jpg');
  });
  it('a catalogue picture is used when there is one', () => {
    expect(pictureFor('42248', 'https://cdn.rebrickable.com/media/sets/42248-1.jpg')).toBe('https://cdn.rebrickable.com/media/sets/42248-1.jpg');
  });
  it('a row without a date, a name or a source link is left out', () => {
    const g = buildUpcomingGroups([
      { set_number: '1', name: '', launch_date: '2027-01-01', source_url: 'https://x' },
      { set_number: '2', name: 'Two', launch_date: 'soon', source_url: 'https://x' },
      { set_number: '3', name: 'Three', launch_date: '2027-01-01', source_url: '' },
    ], [], {}, TODAY, NOW);
    expect(g).toEqual([]);
  });
});

describe('dates are compared with New York\'s date', () => {
  const row: UpcomingRow = { set_number: '11516', name: 'Cherry Blossom Branches', launch_date: '2027-01-01', source_url: 'https://x' };
  it('today in New York is the New York calendar date', () => {
    expect(usToday(Date.parse('2027-01-01T02:30:00Z'))).toBe('2026-12-31');
  });
  it('1 January 08:00 India time: still "US release" (it is 31 December in New York)', () => {
    const at = Date.parse('2027-01-01T02:30:00Z'); // 08:00 IST on 1 January
    const g = buildUpcomingGroups([row], [], {}, usToday(at), at);
    expect(g[0].cards[0].state).toBe('before');
    expect(g[0].cards[0].line).toBe('US release: 1 January 2027. Not in India yet.');
  });
  it('1 January 12:00 India time: "Out in the US since" (it is 1 January in New York)', () => {
    const at = Date.parse('2027-01-01T06:30:00Z'); // 12:00 IST on 1 January
    const g = buildUpcomingGroups([row], [], {}, usToday(at), at);
    expect(g[0].cards[0].state).toBe('out');
    expect(g[0].cards[0].line).toBe('Out in the US since 1 January 2027. India is still waiting.');
  });
});

describe('the full list of 167 sets', () => {
  const many: UpcomingRow[] = Array.from({ length: 167 }, (_, i) => ({
    set_number: String(11000 + i),
    name: `Set ${i}`,
    launch_date: i % 2 ? '2027-01-01' : '2027-03-01',
    source_url: 'https://www.lego.com/en-us/categories/coming-soon',
  }));
  const groups = buildUpcomingGroups(many, [], {}, '2026-12-31', Date.parse('2026-12-31T12:00:00Z'));
  it('builds one card for each of the 167 sets', () => {
    expect(groups.flatMap((g) => g.cards)).toHaveLength(167);
  });
  it('a set outside the catalogue shows the Rebrickable picture address, never a lego.com picture', () => {
    for (const c of groups.flatMap((g) => g.cards)) {
      expect(c.image_url).toBe(`https://cdn.rebrickable.com/media/sets/${c.set_number}-1.jpg`);
    }
  });
  it('pictures load only as they are scrolled to, and a missing picture falls back to the site placeholder', () => {
    const setImage = read('src/components/sets/SetImage.tsx');
    expect(setImage).toMatch(/loading=\{hero \? undefined : 'lazy'\}/);
    expect(setImage).toMatch(/chain\.push\(PLACEHOLDER\);/);
    expect(setImage).toMatch(/onError=\{handleError\}/);
  });
});

describe('the forward, the empty and failed reads, and the page text', () => {
  const page = read('src/app/upcoming-sets/page.tsx');
  const loader = read('src/lib/upcoming-sets-copy.ts');
  const config = read('next.config.mjs');

  it('/calendar forwards to /upcoming-sets for good (308)', () => {
    expect(config).toMatch(/source: '\/calendar', destination: '\/upcoming-sets', permanent: true/);
  });
  it('the old calendar page is gone', () => {
    expect(() => read('src/app/calendar/page.tsx')).toThrow();
  });
  it('the menu has "Upcoming" beside "Themes"', () => {
    const nav = read('src/components/layout/Navbar.tsx');
    expect(nav).toMatch(/href: '\/themes', label: 'Themes' \},\n\s*\{ href: '\/upcoming-sets', label: 'Upcoming' \}/);
  });
  it('an empty or failed read: the loader throws inside the shared copy and shows no list', () => {
    expect(loader).toMatch(/if \(error\) throw new Error\(`upcoming: set_launches read failed/);
    expect(loader).toMatch(/if \(rows\.length === 0\) return EMPTY;/);
    expect(loader).toMatch(/\} catch \(e\) \{\n\s*console\.error\('\[upcoming-sets\]'[^\n]*\n\s*return \{ groups: \[\], failed: true \};/);
  });
  it('the failed read answers without caching: the page calls connection() only on a failed read', () => {
    expect(page).toMatch(/if \(failed\) await connection\(\);/);
    expect(page).toMatch(/import \{ connection \} from 'next\/server';/);
    expect(read('src/lib/upcoming-sets-copy.ts')).toMatch(/failed: true/);
  });
  it('the line sits under the tagline in the dark header, smaller than the tagline', () => {
    const header = page.slice(page.indexOf('bg-dark'), page.indexOf('max-w-site mx-auto px-4 py-10'));
    expect(header).toContain('{UPCOMING_WORDS.line}');
    expect(header.indexOf('UPCOMING_WORDS.tagline')).toBeLessThan(header.indexOf('UPCOMING_WORDS.line'));
    expect(header).toMatch(/text-sm/);
  });
  it('public comments carry no decision numbers and no "calendar" in the migration', () => {
    const files = ['src/lib/upcoming-sets.ts', 'src/lib/upcoming-sets-copy.ts', 'src/lib/set-launches.ts', 'src/app/upcoming-sets/page.tsx', 'supabase/migrations/20261222120000_set_launches.sql'];
    for (const f of files) {
      expect(read(f), f).not.toMatch(/D-2026-12-/);
    }
    expect(read('supabase/migrations/20261222120000_set_launches.sql')).not.toMatch(/calendar/i);
  });
  it('the heading, tagline, line, note, newsletter box and foot show even with no list', () => {
    expect(page).toMatch(/groups\.length > 0 &&/);
    for (const k of ['heading', 'tagline', 'line', 'foot', 'newsletterHeading', 'newsletterText', 'newsletterLink']) {
      expect(page).toContain(`UPCOMING_WORDS.${k}`);
    }
    expect(page).toMatch(/UPCOMING_WORDS\.note/);
  });
  it('the note\'s word "LEGO" links to lego.com\'s US coming soon page, new tab, nofollow', () => {
    expect(page).toMatch(/href=\{LEGO_COMING_SOON_URL\} target="_blank" rel="nofollow noopener"/);
    expect(LEGO_COMING_SOON_URL).toBe('https://www.lego.com/en-us/categories/coming-soon');
  });
  it('the words equal the approved block exactly', () => {
    expect(UPCOMING_WORDS).toEqual({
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
    });
  });
  it('no LEGO picture address on the page: the only lego.com address is the link', () => {
    const lib = read('src/lib/upcoming-sets.ts');
    for (const text of [page, lib]) {
      const addresses = text.match(/https?:\/\/[a-z0-9.-]*lego\.com[^'"\s`)]*/gi) ?? [];
      expect(addresses.every((a) => a === LEGO_COMING_SOON_URL)).toBe(true);
    }
  });
  it('the sitemap lists the new address', () => {
    expect(read('src/app/sitemap.ts')).toContain('/upcoming-sets');
  });
});

describe('the Theme box on the list', () => {
  const themed = [
    { set_number: '42248', name: 'Ferrari F80 Car', image_url: null, rebrickable_id: null, theme: 'Speed Champions' },
    { set_number: '11519', name: 'Wild Orchid', image_url: null, rebrickable_id: null, theme: 'Botanical' },
    { set_number: '11516', name: 'Cherry Blossom Branches', image_url: null, rebrickable_id: null, theme: null },
  ];
  const groups = () => buildUpcomingGroups(rows, themed, onSalePrice, TODAY, NOW);

  it('each card carries its theme; a set without one carries null', () => {
    const cards = groups().flatMap((g) => g.cards);
    expect(cards.find((c) => c.set_number === '42248')?.theme).toBe('Speed Champions');
    expect(cards.find((c) => c.set_number === '11516')?.theme).toBeNull();
  });
  it('the Theme box lists the themes on the list, sorted, without the empty ones', () => {
    expect(upcomingThemes(groups())).toEqual(['Botanical', 'Speed Champions']);
  });
  it('no theme chosen: the whole list, a set without a theme included', () => {
    expect(filterUpcomingGroups(groups(), '').flatMap((g) => g.cards).length).toBe(groups().flatMap((g) => g.cards).length);
  });
  it('a theme chosen: only its cards, and an empty month shows no heading', () => {
    const out = filterUpcomingGroups(groups(), 'Speed Champions');
    expect(out.flatMap((g) => g.cards).map((c) => c.set_number)).toEqual(['42248']);
    expect(out.every((g) => g.cards.length > 0)).toBe(true);
    expect(out.map((g) => g.month)).toEqual(['2027-01']);
  });
  it('the state joke moves to the first card of the filtered month', () => {
    const out = filterUpcomingGroups(groups(), 'Speed Champions');
    expect(out.length).toBe(1);
    expect(out[0].cards[0].joke).toBe(UPCOMING_WORDS.jokeBefore);
  });
  it('the page reads the theme column and uses the renamed copy key (the stored shape changed)', () => {
    const copy = read('src/lib/upcoming-sets-copy.ts');
    expect(copy).toContain('rebrickable_id, theme');
    expect(copy).toContain("'upcoming-sets-v2'");
    expect(read('src/app/upcoming-sets/page.tsx')).toContain('<SetFilterBar');
  });
});
