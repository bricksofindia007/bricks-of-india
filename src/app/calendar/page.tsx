import Image from 'next/image';
import Link from 'next/link';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { MASCOTS } from '@/lib/brand';
import { createServerClient } from '@/lib/supabase';
import { cachedValue, LIST_CLOCKS } from '@/lib/kv-list-cache';
import { SetImage } from '@/components/sets/SetImage';
import {
  buildLaunchGroups, indiaLine, indiaStatus, indiaStatusLine, usLine, verdictLine,
  type LaunchGroup, type LaunchRow, type LaunchSet, type TrackerPrice,
} from '@/lib/set-launches';

// The page refreshes itself every hour (literal, as segment config requires), like the sale page's list reads.
export const revalidate = 3600;

export const metadata: Metadata = buildMetadata({
  title: 'LEGO India Release Calendar — Confirmed Dates Only',
  description: 'Confirmed LEGO dates for India, including lego.in\'s Brick-Mas Bash sale, 23 to 27 December 2026.',
  path: '/calendar',
});

// Option A (owner, 20 Dec 2026, decision D-2026-12-20-03): only entries we can prove are listed. The Brick-Mas Bash dates
// come from lego.in's own sale banner. BOI's data has no new-arrival marker (sets.created_at is when a row was added, not
// when a set reached India), so no set is listed with a launch date. Dated launches are added one at a time from a confirmed source.
const CONFIRMED_EVENTS = [
  {
    month: '23 to 27 December 2026',
    entries: [{ title: 'Brick-Mas Bash', note: "lego.in's sale, 23 to 27 December" }],
  },
];

// Launches from public.set_launches, read on the server and kept as one shared copy for 60 minutes (LIST_CLOCKS.calendar).
// An empty table gives no launch sections. A read error in any of the four tables throws: no launch sections are shown
// and nothing is stored, so a failed price or review read can never print "Not seen in India yet" for a set on sale.
type Tracker = { india: string; verdict: string | null };
type LaunchesCopy = { groups: LaunchGroup[]; trackers: Record<string, Tracker> };

const NO_LAUNCHES: LaunchesCopy = { groups: [], trackers: {} };

async function loadLaunchesFromDatabase(): Promise<LaunchesCopy> {
  const sb = createServerClient();
  const { data: rows, error } = await sb
    .from('set_launches')
    .select('set_number, region, launch_date, status, source_url');
  if (error) throw new Error(`calendar: set_launches read failed: ${error.message}`);
  if (!rows) throw new Error('calendar: set_launches read returned no data');
  if (rows.length === 0) return NO_LAUNCHES;
  const numbers = [...new Set((rows as LaunchRow[]).map((r) => r.set_number))];
  const [setsRes, priceRes, reviewRes] = await Promise.all([
    sb.from('sets').select('set_number, name, image_url, rebrickable_id').in('set_number', numbers),
    sb.from('set_price_summary')
      .select('set_id, best_price_inr, best_store_ids, in_stock_store_count, best_scraped_at')
      .in('set_id', numbers),
    sb.from('reviews')
      .select('verdict, published_at, sets!inner(set_number)')
      .not('published_at', 'is', null)
      .in('sets.set_number', numbers)
      .order('published_at', { ascending: false }),
  ]);
  for (const [name, res] of [['sets', setsRes], ['set_price_summary', priceRes], ['reviews', reviewRes]] as const) {
    if (res.error) throw new Error(`calendar: ${name} read failed: ${res.error.message}`);
    if (!res.data) throw new Error(`calendar: ${name} read returned no data`);
  }
  const sets = (setsRes.data ?? []) as LaunchSet[];
  const prices = new Map(((priceRes.data ?? []) as ({ set_id: string } & TrackerPrice)[]).map((p) => [p.set_id, p]));
  const onSale = new Set([...prices.values()].filter((p) => p.best_price_inr != null).map((p) => p.set_id));
  // The newest published review with a verdict wins (ordered by published_at, newest first).
  const verdicts = new Map<string, string>();
  for (const r of (reviewRes.data ?? []) as unknown as { verdict: string | null; sets: { set_number: string } }[]) {
    if (r.sets && r.verdict && !verdicts.has(r.sets.set_number)) verdicts.set(r.sets.set_number, r.verdict);
  }
  const trackers: Record<string, Tracker> = {};
  for (const n of numbers) {
    trackers[n] = {
      india: indiaStatusLine(indiaStatus(prices.get(n))),
      verdict: verdictLine(verdicts.get(n)),
    };
  }
  return { groups: buildLaunchGroups(rows as LaunchRow[], sets, onSale), trackers };
}

async function loadLaunches(): Promise<LaunchesCopy> {
  try {
    return await cachedValue<LaunchesCopy>('calendar-launches', LIST_CLOCKS.calendar, async () => ({
      value: await loadLaunchesFromDatabase(),
      storable: true,
    }));
  } catch (e) {
    console.error('[calendar]', (e as Error).message);
    return NO_LAUNCHES;
  }
}

export default async function CalendarPage() {
  const { groups: launchGroups, trackers: trackerRecord } = await loadLaunches();
  const trackers = new Map(Object.entries(trackerRecord));
  return (
    <div className="bg-white min-h-screen">
      <div className="bg-dark py-12 px-4">
        <div className="max-w-site mx-auto flex items-center gap-6">
          <div className="flex-1">
            <h1 className="font-heading text-primary text-6xl mb-2">INDIA RELEASE CALENDAR</h1>
            <p className="text-gray-300 font-body text-lg">
              When are new LEGO sets arriving in India? We only list dates we've confirmed, so this calendar is short but honest.
              Plan your spending. Or don&apos;t. Your wallet, your problem.
            </p>
          </div>
          <Image src={MASCOTS.blue.phone} alt="Release Calendar" width={160} height={160} className="object-contain shrink-0 hidden md:block" />
        </div>
      </div>

      <div className="max-w-site mx-auto px-4 py-10">
        <p className="bg-yellow-50 border border-yellow-300 rounded-xl p-4 mb-8 text-gray-700 font-body">
          Updated 20 December 2026: this calendar now lists only dates we have confirmed.{launchGroups.length === 0 && ' No other launch dates are listed yet.'}
        </p>
        <div className="bg-primary/10 border-2 border-primary rounded-2xl p-6 mb-8">
          <h2 className="font-heading text-dark text-2xl mb-2">🔔 GET NOTIFIED ABOUT NEW RELEASES</h2>
          <p className="text-gray-600 font-body mb-4">
            Sign up for the newsletter and we&apos;ll tell you when new sets hit Indian stores.
            Before your wallet even knows what&apos;s happening.
          </p>
          <Link href="/#newsletter" className="inline-block bg-primary text-white font-bold px-6 py-2 rounded-lg hover:bg-yellow-400 hover:text-dark transition-colors">
            Subscribe to Deals Newsletter →
          </Link>
        </div>

        <div className="space-y-8">
          {CONFIRMED_EVENTS.map((period) => (
            <div key={period.month}>
              <h2 className="font-heading text-dark text-3xl mb-4 pb-2 border-b-2 border-dark">{period.month}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {period.entries.map((entry) => (
                  <div key={entry.title} className="bg-light-grey rounded-xl p-4 border-2 border-border flex items-center gap-3">
                    <span className="text-3xl">🧱</span>
                    <div>
                      <p className="font-bold text-dark text-sm">{entry.title}</p>
                      <p className="text-xs text-gray-400">{entry.note}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {launchGroups.length > 0 && (
          <div className="space-y-8 mt-8">
            <h2 className="font-heading text-dark text-3xl">India launch tracker</h2>
            {launchGroups.map((g) => (
              <div key={g.month}>
                <h2 className="font-heading text-dark text-3xl mb-4 pb-2 border-b-2 border-dark">{g.label}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {g.entries.map((e) => {
                    const india = indiaLine(e.india);
                    return (
                      <div key={e.set_number} className="bg-light-grey rounded-xl p-4 border-2 border-border">
                        <div className="relative bg-surface aspect-square rounded-lg overflow-hidden mb-3">
                          <SetImage
                            set={{ set_number: e.set_number, name: e.name, image_url: e.image_url, rebrickable_id: e.rebrickable_id }}
                            className="object-contain p-3"
                          />
                        </div>
                        <p className="font-bold text-dark text-sm">{e.name}</p>
                        <p className="text-xs text-gray-400">{e.set_number}</p>
                        {e.us && <p className="text-sm text-dark mt-2">{usLine(e.us)}</p>}
                        {india && <p className="text-sm text-dark">{india}</p>}
                        <p className="text-sm text-dark mt-2">{trackers.get(e.set_number)?.india}</p>
                        {trackers.get(e.set_number)?.verdict && (
                          <p className="text-sm text-dark">{trackers.get(e.set_number)?.verdict}</p>
                        )}
                        {e.setHref && (
                          <Link href={e.setHref} className="inline-block mt-2 text-sm underline">View set</Link>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-12 text-center bg-light-grey rounded-2xl p-8">
          <p className="text-gray-400 font-body text-sm">
            Only confirmed dates are listed here.
            LEGO® is a trademark of The LEGO Group which does not sponsor or endorse this site.
          </p>
        </div>
      </div>
    </div>
  );
}
