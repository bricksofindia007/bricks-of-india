'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';

export interface StoryCard {
  slug: string;
  href: string;
  label: string;
  series: string;
  title: string;
  description: string;
  readTime: string;
  picture: { src: string; alt: string };
}

/** The story cards, with series filters once there is more than one series to choose from. */
export function StoryGrid({ cards }: { cards: StoryCard[] }) {
  const [series, setSeries] = useState('');
  const all = [...new Set(cards.map((c) => c.series))];
  const chip = (on: boolean) =>
    `px-4 py-2 rounded-full text-sm font-bold border-2 transition-colors ${on ? 'bg-dark text-white border-dark' : 'bg-white text-dark border-border hover:border-dark'}`;
  return (
    <>
      {all.length > 1 && (
        <div className="flex flex-wrap gap-2 mb-8" role="group" aria-label="Filter stories by series">
          {['', ...all].map((s) => (
            <button key={s || 'all'} type="button" aria-pressed={series === s} onClick={() => setSeries(s)} className={chip(series === s)}>
              {s || 'All'} ({s ? cards.filter((c) => c.series === s).length : cards.length})
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {cards
          .filter((c) => !series || c.series === series)
          .map((c) => (
            <Link
              key={c.slug}
              href={c.href}
              className="group block bg-white rounded-xl border border-border hover:border-primary transition-all duration-200 hover:shadow-lg overflow-hidden"
            >
              <div className="relative bg-surface overflow-hidden" style={{ aspectRatio: '16/9' }}>
                <Image src={c.picture.src} alt={c.picture.alt} fill className="object-cover" sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw" loading="lazy" unoptimized />
              </div>
              <div className="p-4">
                <p className="text-xs font-bold text-primary mb-2">
                  {c.label} · {c.series}
                </p>
                <h2 className="font-semibold text-dark text-lg leading-tight mb-2">{c.title}</h2>
                <p className="text-sm text-text-secondary line-clamp-2 mb-3">{c.description}</p>
                <p className="text-xs text-text-secondary">{c.readTime}</p>
              </div>
            </Link>
          ))}
      </div>
    </>
  );
}
