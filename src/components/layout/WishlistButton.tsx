'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CHANGED_EVENT, loadWishlist } from '@/lib/my-collection';

/**
 * The red heart in the header, with the number of saved sets. The number is read from this browser after the page has
 * loaded: no request, no cookie. Zero, or a browser that blocks storage, shows the heart alone.
 */
export function WishlistButton({ wideClass }: { wideClass: string }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const read = () => setCount(loadWishlist().length);
    read();
    window.addEventListener(CHANGED_EVENT, read);
    window.addEventListener('storage', read);
    return () => { window.removeEventListener(CHANGED_EVENT, read); window.removeEventListener('storage', read); };
  }, []);
  return (
    <Link
      href="/wishlist"
      aria-label={count > 0 ? `My Wishlist, ${count} ${count === 1 ? 'set' : 'sets'}` : 'My Wishlist'}
      className="inline-flex items-center justify-center gap-2 min-h-[44px] min-w-[56px] px-3.5 rounded-xl text-white font-inter font-semibold text-base whitespace-nowrap"
      style={{ background: 'var(--boi-red)', boxShadow: '0 3px 0 var(--boi-red-dark)' }}
    >
      <svg className="w-[18px] h-[18px]" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 20.5s-7-4.400-9.300-8.800C1.200 8.700 2.900 5 6.300 5c2.300 0 4.200 1.400 5.700 3.700C13.500 6.400 15.400 5 17.700 5c3.400 0 5.100 3.700 3.600 6.700C19 16.100 12 20.500 12 20.500z" />
      </svg>
      <span className={wideClass}>My Wishlist</span>
      {count > 0 && <span className="tabular-nums">{count > 99 ? '99+' : count}</span>}
    </Link>
  );
}
