import Link from 'next/link';
import { formatDate } from '@/lib/utils';
import { verdictBadge } from '@/lib/verdict-badge';
import type { HomeCopy } from '@/lib/home-copy';

type Item = { href: string; title: string; meta: string };

function Card({ title, sub, bg, picture, width, items, all, allHref }: {
  title: string; sub: string | null; bg: string; picture: string; width: number; items: Item[]; all: string; allHref: string;
}) {
  return (
    <section className="flex flex-col rounded-2xl px-6 pt-5 pb-3 overflow-hidden" style={{ background: bg }}>
      <div className="flex items-end justify-between h-[118px] mb-3">
        <h3 className="font-heading text-boi-navy text-[27px] leading-tight pb-1">{title}</h3>
        {/* eslint-disable-next-line @next/next/no-img-element -- already at the shown size */}
        <img src={picture} alt="" width={width} height={150} loading="lazy" decoding="async" className="h-[150px] w-auto self-start" />
      </div>
      {sub && <p className="font-inter text-[15px] text-boi-navy mb-3 pr-24">{sub}</p>}
      <ul className="flex-1 bg-inherit relative">
        {items.map((i) => (
          <li key={i.href} className="border-t border-[rgba(26,35,50,0.18)]">
            <Link href={i.href} className="block py-3 text-boi-navy hover:underline">
              <strong className="block font-inter font-semibold text-[17px] leading-snug">{i.title}</strong>
              <span className="font-inter text-sm">{i.meta}</span>
            </Link>
          </li>
        ))}
      </ul>
      <Link href={allHref} className="inline-flex items-center min-h-[44px] font-inter font-semibold text-[#005a99] hover:underline">{all}</Link>
    </section>
  );
}

const join = (...p: (string | null | undefined)[]) => p.filter(Boolean).join(' · ');

/** The three newest reviews, news and guides, each with a way to all of them. A section with nothing to show is left out. */
export function HomeReads({ copy }: { copy: HomeCopy }) {
  const reviews: Item[] = copy.reviews.map((r) => ({
    href: `/reviews/${r.slug}`, title: r.title,
    meta: join(r.rating != null ? `${r.rating} out of 5` : null, verdictBadge(r.verdict)?.label, formatDate(r.published_at)),
  }));
  const news: Item[] = copy.news.map((n) => ({ href: `/news/${n.slug}`, title: n.title, meta: join(n.category, n.reading_time, formatDate(n.published_at)) }));
  const guides: Item[] = copy.guides.map((g) => ({ href: `/guides/${g.slug}`, title: g.title, meta: join(g.category, g.reading_time, formatDate(g.published_at)) }));
  return (
    <div className="grid grid-cols-1 min-[960px]:grid-cols-3 gap-4 sm:gap-5">
      {reviews.length > 0 && <Card title="Latest reviews" sub={null} bg="#cfe8f8" picture="/home/red-fig-judging.webp" width={72} items={reviews} all="All reviews →" allHref="/reviews" />}
      {news.length > 0 && <Card title="Latest news" sub={copy.newsCount > 0 ? `${copy.newsCount}+ news articles` : null} bg="#ffe9b0" picture="/home/blue-fig-shocked.webp" width={69} items={news} all="All news →" allHref="/news" />}
      {guides.length > 0 && <Card title="Latest guides" sub="Buying guides, how-tos, and LEGO wisdom." bg="#d9f0d5" picture="/home/red-fig-reading.webp" width={111} items={guides} all="All guides →" allHref="/guides" />}
    </div>
  );
}
