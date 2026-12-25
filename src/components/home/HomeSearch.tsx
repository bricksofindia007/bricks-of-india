'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { trackEvent } from '@/lib/analytics';

/** The home page's search box. Works as a plain form too: it opens the compare page with the words typed. */
export function HomeSearch() {
  const [query, setQuery] = useState('');
  const router = useRouter();

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    trackEvent('search_submit', { page_type: 'home', search_length: q.length });
    router.push(`/compare?q=${encodeURIComponent(q)}`);
  };

  return (
    <form action="/compare" method="get" role="search" onSubmit={onSubmit} className="flex flex-wrap gap-1.5 bg-white rounded-2xl p-1.5" style={{ boxShadow: '0 4px 0 #b98500' }}>
      <label htmlFor="home-search" className="sr-only">Search sets</label>
      <input
        id="home-search"
        name="q"
        type="text"
        enterKeyHint="search"
        autoComplete="off"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search by name or set number... go on then."
        className="grow-[99] shrink basis-[330px] min-w-0 min-h-[52px] bg-transparent text-boi-navy placeholder:text-gray-500 placeholder:text-[clamp(11px,3.4vw,14px)] max-[360px]:placeholder:text-[10px] min-[700px]:max-[1259px]:placeholder:text-[12px] placeholder:tracking-tight font-inter text-base px-2.5 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      />
      <button
        type="submit"
        className="grow shrink-0 inline-flex items-center justify-center min-h-[52px] px-5 rounded-xl text-white font-semibold text-lg whitespace-nowrap"
        style={{ background: 'var(--boi-red)' }}
      >
        Compare prices
      </button>
    </form>
  );
}
