// India release calendar: launch rows, grouping and labels, the page wiring, the migration and the seed file.
import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildLaunchGroups, formatLaunchDate, indiaLine, usLine, usableRows, type LaunchRow, type LaunchSet,
} from '../src/lib/set-launches';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const row = (over: Partial<LaunchRow>): LaunchRow => ({
  set_number: '42248', region: 'US', launch_date: '2027-01-01', status: 'announced',
  source_url: 'https://www.lego.com/en-us/product/x', checked_at: '2026-12-06T00:00:00+05:30', ...over,
});
const set = (n: string, name = `Set ${n}`): LaunchSet => ({ set_number: n, name, image_url: null, rebrickable_id: null });

describe('labels', () => {
  it('formats a date as the site writes it', () => {
    expect(formatLaunchDate('2027-01-01')).toBe('1 January 2027');
    expect(formatLaunchDate('2027-03-14')).toBe('14 March 2027');
    expect(formatLaunchDate('bad')).toBe('');
  });
  it('labels a US date as a US date', () => {
    expect(usLine(row({}))).toBe('US release: 1 January 2027');
  });
  it('shows an India date only when the India row is confirmed', () => {
    expect(indiaLine(row({ region: 'IN', status: 'announced' }))).toBeNull();
    expect(indiaLine(row({ region: 'IN', status: 'confirmed', launch_date: '2027-02-10' }))).toBe('India release: 10 February 2027');
    expect(indiaLine(null)).toBeNull();
  });
});

describe('rows', () => {
  it('keeps only rows with a date, a known region and status, and a source link', () => {
    const kept = usableRows([
      row({}),
      row({ source_url: '   ' }),
      row({ region: 'XX' as 'US' }),
      row({ status: 'maybe' as 'announced' }),
      row({ launch_date: '01/01/2027' }),
    ]);
    expect(kept).toHaveLength(1);
  });
});

describe('grouping', () => {
  it('is empty for an empty table', () => {
    expect(buildLaunchGroups([], [], new Set())).toEqual([]);
  });
  it('groups by month, oldest month first, sets sorted by date then number', () => {
    const groups = buildLaunchGroups(
      [row({ set_number: '75476', launch_date: '2027-01-01' }), row({ set_number: '11519', launch_date: '2027-01-04' }), row({ set_number: '42248', launch_date: '2027-03-01' })],
      [set('75476'), set('11519'), set('42248')],
      new Set(),
    );
    expect(groups.map((g) => g.label)).toEqual(['January 2027', 'March 2027']);
    expect(groups[0].entries.map((e) => e.set_number)).toEqual(['75476', '11519']);
  });
  it('leaves out a set that is not in the sets list (no name or picture to show)', () => {
    const groups = buildLaunchGroups([row({ set_number: '99999' })], [set('42248')], new Set());
    expect(groups).toEqual([]);
  });
  it('an unconfirmed India row never shows and never creates an entry', () => {
    const groups = buildLaunchGroups([row({ set_number: '42248', region: 'IN', status: 'announced', launch_date: '2026-12-25' })], [set('42248')], new Set());
    expect(groups).toEqual([]);
  });
  it('one set with a US row and a confirmed India row is one entry, and the India date does not change its month', () => {
    const groups = buildLaunchGroups(
      [row({ set_number: '42248', launch_date: '2027-03-01' }), row({ set_number: '42248', region: 'IN', status: 'confirmed', launch_date: '2027-02-10' })],
      [set('42248')],
      new Set(),
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe('February 2027');
    expect(groups[0].entries[0].us?.launch_date).toBe('2027-03-01');
    expect(groups[0].entries[0].india?.launch_date).toBe('2027-02-10');
  });
  it('a set on sale at a store links to its set page; a set not on sale does not', () => {
    const groups = buildLaunchGroups(
      [row({ set_number: '42248' }), row({ set_number: '75476' })],
      [set('42248', 'Ferrari F80 Car'), set('75476', 'Endor Battle Pack')],
      new Set(['42248']),
    );
    const byNum = Object.fromEntries(groups[0].entries.map((e) => [e.set_number, e.setHref]));
    expect(byNum['42248']).toBe('/sets/42248-ferrari-f80-car');
    expect(byNum['75476']).toBeNull();
  });
});

describe('calendar page wiring', () => {
  const page = read('src/app/calendar/page.tsx');
  it('keeps the Brick-Mas Bash entry and the existing words', () => {
    expect(page).toContain("title: 'Brick-Mas Bash'");
    expect(page).toContain("note: \"lego.in's sale, 23 to 27 December\"");
    expect(page).toContain('Updated 20 December 2026: this calendar now lists only dates we have confirmed.');
  });
  it('reads the table on the server and shows nothing extra when there are no rows', () => {
    expect(page).toMatch(/from\('set_launches'\)/);
    expect(page).toMatch(/if \(rows\.length === 0\) return NO_LAUNCHES;/);
    expect(page).toMatch(/launchGroups\.length > 0 &&/);
  });
  it('the read error path gives no launch sections, and a read error throws (nothing stored)', () => {
    expect(page).toMatch(/if \(error\) throw new Error\(`calendar: set_launches read failed/);
    expect(page).toMatch(/if \(res\.error\) throw new Error/);
    expect(page).toMatch(/\} catch \(e\) \{\n\s*console\.error\('\[calendar\]'[^\n]*\n\s*return NO_LAUNCHES;\n\s*\}/);
  });
  it('shows no price timestamp', () => {
    // The page reads scraped_at to decide on sale, but never renders a timestamp.
    expect(page).not.toMatch(/\{[^}]*(checked_at|scraped_at)[^}]*\}/);
    expect(page).not.toMatch(/price.*updated/i);
  });
});

describe('migration and seed', () => {
  const mig = read('supabase/migrations/20261222120000_set_launches.sql');
  it('creates the table with the agreed columns and key', () => {
    for (const col of ['set_number  text', 'region      text', 'launch_date date', 'status      text', 'source_url  text', 'checked_at  timestamptz']) {
      expect(mig).toContain(col);
    }
    expect(mig).toMatch(/PRIMARY KEY \(set_number, region\)/);
    expect(mig).toMatch(/CHECK \(region IN \('US', 'IN'\)\)/);
    expect(mig).toMatch(/CHECK \(status IN \('announced', 'confirmed'\)\)/);
  });
  it('turns row security on, adds no client policy, and gives backup_reader the same read policy pattern', () => {
    expect(mig).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(mig).not.toMatch(/TO anon|TO authenticated|TO public/);
    expect(mig).toMatch(/GRANT SELECT ON TABLE public\.set_launches TO backup_reader/);
    expect(mig).toMatch(/CREATE POLICY "backup_reader read" ON public\.set_launches FOR SELECT TO backup_reader USING \(true\)/);
  });
  it('a row needs a source link', () => {
    expect(mig).toMatch(/source_url  text        NOT NULL CHECK \(length\(btrim\(source_url\)\) > 0\)/);
  });
  it('has a rollback file', () => {
    expect(existsSync(join(root, 'supabase/rollbacks/20261222120000_set_launches.rollback.sql'))).toBe(true);
  });
  it('the seed is not in the repository (it lives in the private records), and the migration names its issue', () => {
    expect(existsSync(join(root, 'supabase/seeds/set_launches_seed.sql'))).toBe(false);
    expect(mig.split('\n')[0]).toBe('-- boi:issue 1156');
    expect(mig).not.toMatch(/ISSUE_NUMBER_TO_CONFIRM/);
  });
});

import { indiaStatus, indiaStatusLine, verdictLine } from '../src/lib/set-launches';
import { LIST_CLOCKS, HOUR_MS } from '../src/lib/kv-list-cache';

describe('India launch tracker (order 35, amendment 12, item 4e)', () => {
  const NOW = Date.parse('2026-12-23T06:00:00Z');
  const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();
  const base = { best_price_inr: 1299, best_store_ids: ['mybrickhouse'], in_stock_store_count: 1, best_scraped_at: hoursAgo(5) };

  it('on sale only when a shown store has it in stock with a price read within 48 hours', () => {
    const s = indiaStatus(base, NOW);
    expect(s.onSale).toBe(true);
    expect(s.price).toBe(1299);
    expect(s.store).toBeTruthy();
    expect(indiaStatusLine(s)).toMatch(/^On sale in India from .+: ₹1,299$/);
  });
  it('a price older than 48 hours is not on sale', () => {
    expect(indiaStatus({ ...base, best_scraped_at: hoursAgo(49) }, NOW).onSale).toBe(false);
  });
  it('the summary count alone is not proof: no shown store, or no price, or nothing in stock, is not on sale', () => {
    expect(indiaStatus({ ...base, best_store_ids: ['not_a_shop'] }, NOW).onSale).toBe(false);
    expect(indiaStatus({ ...base, best_price_inr: null }, NOW).onSale).toBe(false);
    expect(indiaStatus({ ...base, in_stock_store_count: 0 }, NOW).onSale).toBe(false);
    expect(indiaStatus(null, NOW).onSale).toBe(false);
  });
  it('the line says "Not seen in India yet" when not on sale', () => {
    expect(indiaStatusLine(indiaStatus(null, NOW))).toBe('Not seen in India yet');
  });
  it('a buy, wait or skip line only from a published verdict; no verdict, no line', () => {
    expect(verdictLine('BUY NOW')).toBe('Our verdict: buy now');
    expect(verdictLine('WAIT')).toBe('Our verdict: wait');
    expect(verdictLine('AVOID')).toBe('Our verdict: skip');
    expect(verdictLine(null)).toBeNull();
    expect(verdictLine('IMPORT ONLY')).toBeNull();
  });
});

describe('calendar page wiring (order 35, amendment 12, items 4c and 4d)', () => {
  const page = readFileSync(join(root, 'src/app/calendar/page.tsx'), 'utf8');
  it('refreshes by itself every hour (a literal)', () => {
    expect(page).toMatch(/export const revalidate = 3600;/);
  });
  it('shows "No other launch dates are listed yet." only when there are no dates', () => {
    expect(page).toMatch(/launchGroups\.length === 0 && ' No other launch dates are listed yet\.'/);
  });
  it('reads through the server client only, and a read error stores nothing', () => {
    expect(page).toMatch(/cachedValue<LaunchesCopy>\('calendar-launches', LIST_CLOCKS\.calendar/);
    expect(page).not.toMatch(/catch \{\s*return none;/);
  });
  it('the shared copy is 60 minutes, and the calendar is on the hourly edge class', () => {
    expect(LIST_CLOCKS.calendar).toBe(HOUR_MS);
    expect(read('worker/edge-cache.ts')).toMatch(/const LIST_PAGE = \/\^\\\/\(news\|reviews\|calendar\)/);
  });
  it('verdicts: the newest published review wins (ordered by published_at, newest first)', () => {
    expect(page).toMatch(/\.order\('published_at', \{ ascending: false \}\)/);
  });
  it('a failed price, set or review read is an error, not a missing price', () => {
    expect(page).toMatch(/for \(const \[name, res\] of \[\['sets', setsRes\], \['set_price_summary', priceRes\], \['reviews', reviewRes\]\]/);
  });
});
