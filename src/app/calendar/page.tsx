import Image from 'next/image';
import Link from 'next/link';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { MASCOTS } from '@/lib/brand';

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

export default function CalendarPage() {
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
          Updated 20 December 2026: this calendar now lists only dates we have confirmed. No other launch dates are listed yet.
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
