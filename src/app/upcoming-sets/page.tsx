import Image from 'next/image';
import Link from 'next/link';
import { connection } from 'next/server';
import type { Metadata } from 'next';
import { buildMetadata } from '@/lib/metadata';
import { MASCOTS } from '@/lib/brand';
import { SetImage } from '@/components/sets/SetImage';
import { loadUpcomingSets } from '@/lib/upcoming-sets-copy';
import { LEGO_COMING_SOON_URL, UPCOMING_WORDS, filterUpcomingGroups, upcomingThemes, type UpcomingCard } from '@/lib/upcoming-sets';
import { SetFilterBar } from '@/components/sets/SetFilterBar';

// No revalidate: the Theme box reads the address (searchParams), so the page renders on each request. Its list still comes
// from the shared copy (one database read per copy clock), so a request makes no database read.

export const metadata: Metadata = buildMetadata({
  title: 'Upcoming LEGO Sets 2027: US Release Dates',
  description: 'LEGO sets announced in the US and not in India yet, with their US release dates. The India price shows up when it lands.',
  path: '/upcoming-sets',
});

function Note() {
  const [before, after] = UPCOMING_WORDS.note.split(UPCOMING_WORDS.noteLink);
  return (
    <>
      {before}
      <a href={LEGO_COMING_SOON_URL} target="_blank" rel="nofollow noopener" className="underline hover:no-underline">{UPCOMING_WORDS.noteLink}</a>
      {after}
    </>
  );
}

function CardBody({ card }: { card: UpcomingCard }) {
  return (
    <>
      <div className="relative bg-white aspect-square rounded-lg overflow-hidden mb-3">
        <SetImage
          set={{ set_number: card.set_number, name: card.name, image_url: card.image_url, rebrickable_id: card.rebrickable_id }}
          className="object-contain p-3"
        />
      </div>
      <p className="font-bold text-dark text-sm">{card.name}</p>
      <p className="text-xs text-gray-400">{card.set_number}</p>
      <p className="text-sm text-dark mt-2">{card.line}</p>
      {card.joke && <p className="text-xs text-gray-600 mt-1">{card.joke}</p>}
    </>
  );
}

export default async function UpcomingSetsPage(props: { searchParams: Promise<{ theme?: string }> }) {
  const { theme: themeChoice = '' } = await props.searchParams;
  const { groups: allGroups, failed } = await loadUpcomingSets();
  // The shared bar's Theme box, applied to the list held in the shared copy (no read per click).
  const themeFilter = themeChoice;
  const groups = filterUpcomingGroups(allGroups, themeFilter);
  const themeNames = upcomingThemes(allGroups);
  if (themeFilter && !themeNames.includes(themeFilter)) themeNames.push(themeFilter);
  themeNames.sort();
 // A failed read must not be kept by the edge for an hour: this render is dynamic, so it is answered with no-store.
  if (failed) await connection();
  return (
    <div className="bg-white min-h-screen">
      <div className="bg-dark py-12 px-4">
        <div className="max-w-site mx-auto flex items-center gap-6">
          <div className="flex-1">
            <h1 className="font-heading text-primary text-6xl mb-2">{UPCOMING_WORDS.heading}</h1>
            <p className="text-gray-300 font-body text-lg">{UPCOMING_WORDS.tagline}</p>
            <p className="text-gray-400 font-body text-sm mt-3">{UPCOMING_WORDS.line}</p>
          </div>
          <Image src={MASCOTS.blue.phone} alt="Upcoming LEGO sets" width={160} height={160} className="object-contain shrink-0 hidden md:block" />
        </div>
      </div>

      <div className="max-w-site mx-auto px-4 py-10">
        <p className="bg-yellow-50 border border-yellow-300 rounded-xl p-4 mb-8 text-gray-700 font-body"><Note /></p>

        {!failed && (
          <div className="mb-8">
            <SetFilterBar
              state={{ theme: themeFilter, sort: 'none', price: '', instock: false }}
              themeOptions={themeNames.map((t) => ({ value: t, label: t }))}
              sortOptions={[]}
              defaultSort="none"
              priceOptions={[]}
              hideSort
              hidePrice
              submitTo="/upcoming-sets"
              clearTo="/upcoming-sets"
            />
          </div>
        )}

        {groups.length === 0 && themeFilter && !failed && (
          <p className="text-sm text-gray-500 mb-8">No sets match your filters.</p>
        )}

        {groups.length > 0 && (
          <div className="space-y-8">
            {groups.map((g) => (
              <div key={g.month}>
                <h2 className="font-heading text-dark text-3xl mb-4 pb-2 border-b-2 border-dark">{g.label}</h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {g.cards.map((c) => (
                    <div key={c.set_number} className="bg-light-grey rounded-xl p-4 border-2 border-border">
                      {c.setHref ? (
                        <Link href={c.setHref} className="block">
                          <CardBody card={c} />
                        </Link>
                      ) : (
                        <CardBody card={c} />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="bg-primary/10 border-2 border-primary rounded-2xl p-6 mt-10 mb-8">
          <h2 className="font-heading text-dark text-2xl mb-2">{UPCOMING_WORDS.newsletterHeading}</h2>
          <p className="text-gray-600 font-body mb-4">{UPCOMING_WORDS.newsletterText}</p>
          <Link href="/#newsletter" className="inline-block bg-primary text-white font-bold px-6 py-2 rounded-lg hover:bg-yellow-400 hover:text-dark transition-colors">
            {UPCOMING_WORDS.newsletterLink}
          </Link>
        </div>

        <div className="mt-12 text-center bg-light-grey rounded-2xl p-8">
          <p className="text-gray-400 font-body text-sm">{UPCOMING_WORDS.foot}</p>
        </div>
      </div>
    </div>
  );
}
