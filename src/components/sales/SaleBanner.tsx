'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { bannerSale } from '@/lib/sale-hub';

// Sale hub banner (homepage + /deals). Rendered with the server's view, then re-checked in the
// browser so a cached page stops showing it the moment the sale ends.
export function SaleBanner() {
  const [sale, setSale] = useState(() => bannerSale());
  useEffect(() => { setSale(bannerSale()); }, []);
  if (!sale) return null;
  return (
    <div className="bg-accent text-dark">
      <div className="max-w-site mx-auto px-4 py-0.5">
        <Link href={`/${sale.slug}`} className="flex items-center min-h-[44px] font-bold text-sm md:text-base hover:underline">
          🧱 {sale.banner}
        </Link>
      </div>
    </div>
  );
}
