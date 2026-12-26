'use client';

import { useState } from 'react';
import { storeDisplayName } from '@/lib/store-display-names';

const TOYCRA = storeDisplayName('toycra');
import { BRAND } from '@/lib/brand';
import { TrackedLink } from '@/components/analytics/TrackedLink';

// Round 3 (Abhinav, 2 Oct 2026 night): no disclosure beside the code; it lives on the legal pages
// (/legal/affiliate-disclosure, linked from the footer, and the Terms clause). "full-price sets" since 2 Oct.
// The second line (BOI voice) is restored in every variant, without a link (3 Oct).
function SecondLine({ className }: { className?: string }) {
  return (
    <span className={className}>
      ABHINAV12 gets you 12% off full-price sets at {TOYCRA}. It’s not a fortune. But neither is your bank balance. We cannot fix everything!
    </span>
  );
}

interface ToycraDiscountBannerProps {
  variant?: 'full' | 'compact' | 'inline';
  // Deals only: one small "Shop Toycra" link beside the copy button.
  shopLink?: boolean;
}

export function ToycraDiscountBanner({ variant = 'full', shopLink = false }: ToycraDiscountBannerProps) {
  const [copied, setCopied] = useState(false);

  const copyCode = () => {
    navigator.clipboard.writeText(BRAND.toycraCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (variant === 'inline') {
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 bg-amber-50 border border-accent rounded-lg px-3 py-2 text-sm">
        <span className="text-xl">🎉</span>
        <span className="text-dark font-bold">Code </span>
        <button
          onClick={copyCode}
          className="bg-accent text-dark font-bold px-2 py-0.5 rounded font-price text-sm hover:bg-accent-hover transition-colors"
        >
          {BRAND.toycraCode}
        </button>
        <span className="min-w-0 text-dark">takes {BRAND.toycraDiscount} off full-price sets at {TOYCRA}, minimum order {BRAND.toycraMinOrder}.</span>
        {copied && <span className="text-deal-green text-xs font-bold">✓ Copied!</span>}
        <SecondLine className="basis-full text-xs text-gray-500" />
      </div>
    );
  }

  if (variant === 'compact') {
    return (
      <div className="bg-accent text-dark py-2 px-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg">
        <p className="text-sm font-bold">
          🎉 Exclusive deal: code <span className="font-price">{BRAND.toycraCode}</span> takes {BRAND.toycraDiscount} off full-price sets at {TOYCRA}, minimum order {BRAND.toycraMinOrder}.
        </p>
        <button
          onClick={copyCode}
          className="shrink-0 bg-dark text-white text-xs font-bold px-3 py-1 rounded hover:bg-gray-800 transition-colors"
        >
          {copied ? '✓ Copied!' : 'Copy Code'}
        </button>
        <SecondLine className="basis-full text-xs text-dark/70" />
      </div>
    );
  }

  return (
    <div className="bg-accent py-4 px-6">
      <div className="max-w-site mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="text-3xl">🎉</span>
          <div>
            <p className="font-bold text-dark text-lg leading-tight">
              Exclusive Bricks of India Deal at {TOYCRA}
            </p>
            <p className="text-dark text-sm">
              Code <strong className="font-price text-base bg-dark text-accent px-2 py-0.5 rounded mx-1">{BRAND.toycraCode}</strong> takes {BRAND.toycraDiscount} off full-price sets at {TOYCRA}, minimum order {BRAND.toycraMinOrder}. Your wallet can handle it.
            </p>
            <SecondLine className="block text-dark/70 text-xs mt-1" />
          </div>
        </div>
        <div className="shrink-0 flex items-center gap-3">
          <button
            onClick={copyCode}
            className="bg-dark text-white font-bold px-6 py-3 rounded-lg hover:bg-gray-800 transition-colors text-sm tracking-wide"
          >
            {copied ? '✓ Code Copied!' : 'Copy ABHINAV12'}
          </button>
          {shopLink && (
            <TrackedLink
              event="click_store_listing"
              params={{ page_type: 'deals', store: 'toycra', store_name: TOYCRA }}
              href="https://www.toycra.com"
              target="_blank"
              rel="noopener noreferrer sponsored"
              className="text-sm font-bold text-dark underline"
            >
              Shop Toycra
            </TrackedLink>
          )}
        </div>
      </div>
    </div>
  );
}
