import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';

export const metadata: Metadata = buildMetadata({
  title: 'LEGO India Release Calendar',
  description: 'Only the LEGO India dates we can prove, with the sale dates from lego.in.',
  path: '/calendar',
});

// Option A (owner, 20 Dec 2026, D-2026-12-20-03): only proved entries. The earlier month lists were
// not verified and are removed. No launch date is shown until it is confirmed from a source.
const PROVED_ENTRIES = [
  {
    title: 'Brick-Mas Bash',
    dates: '23 to 27 December 2026',
    note: "lego.in's sale, from lego.in's banner.",
  },
];

export default function CalendarPage() {
  return (
    <div className="bg-white min-h-screen">
      <div className="bg-dark py-12 px-4">
        <div className="max-w-site mx-auto">
          <h1 className="font-heading text-primary text-6xl mb-2">INDIA RELEASE CALENDAR</h1>
          <p className="text-gray-300 font-body text-lg">
            Only the dates we can prove are listed here. New launch dates are added one at a time, from a confirmed source.
          </p>
        </div>
      </div>

      <div className="max-w-site mx-auto px-4 py-10">
        <p className="bg-yellow-50 border border-yellow-300 rounded-xl p-4 mb-8 text-gray-700 font-body">
          Updated 20 December 2026: this calendar now lists only proved dates. The earlier month lists were removed.
        </p>

        <ul className="space-y-4 mb-8">
          {PROVED_ENTRIES.map((e) => (
            <li key={e.title} className="bg-light-grey rounded-xl p-5 border-2 border-border">
              <p className="font-heading text-dark text-2xl">{e.title}</p>
              <p className="font-body text-gray-700">{e.dates}</p>
              <p className="font-body text-sm text-gray-500">{e.note}</p>
            </li>
          ))}
        </ul>

        <p className="font-body text-gray-700">
          No new-set arrival dates are shown. BOI holds no confirmed India arrival date for any set yet.
        </p>
      </div>
    </div>
  );
}
