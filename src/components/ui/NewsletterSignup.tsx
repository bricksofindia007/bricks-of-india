'use client';

import { useState } from 'react';
import { subscribeNewsletter } from '@/app/actions/newsletter';
import { trackEvent } from '@/lib/analytics';

/** The home page's sign-up. It sits directly on the footer and shares its colour. */
export function NewsletterSignup() {
  const [email, setEmail] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [message, setMessage] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setStatus('loading');
    try {
      const result = await subscribeNewsletter(email.trim());
      if (!result.ok) throw new Error('subscribe failed');
      setStatus('success');
      if (!result.duplicate) trackEvent('submit_newsletter_signup', { page_type: 'other' });
      setMessage(result.duplicate ? "Already subscribed — you're ahead of the curve." : "You're in. Your wallet has been warned.");
      setEmail('');
    } catch {
      setStatus('error');
      setMessage("Something went wrong. Try again — your wallet needs this.");
    }
  };

  return (
    <section id="newsletter" className="px-4 pt-10 sm:pt-16 pb-2 scroll-mt-20 text-white" style={{ background: 'var(--boi-footer)' }}>
      <div className="max-w-site mx-auto min-[1100px]:px-5 flex flex-col min-[900px]:flex-row min-[900px]:items-center min-[900px]:justify-between gap-6">
        <div className="min-w-0">
          <h2 className="font-heading text-boi-yellow text-[28px] sm:text-[31px] leading-tight">Get India&apos;s best LEGO deals</h2>
          <p className="font-inter text-base mt-1.5">Delivered before your wallet finds out. No spam. Unsubscribe anytime.</p>
          <p className="font-inter text-sm mt-1.5">
            By subscribing, you agree to our{' '}
            <a href="/legal/privacy" className="underline inline-block py-1">Privacy Policy</a>.
            {' '}We don&apos;t sell data. We barely have time for our own wallets.
          </p>
        </div>
        <div className="w-full min-[900px]:w-[440px] shrink-0">
          {status === 'success' ? (
            <p role="status" className="bg-white text-boi-navy font-inter font-semibold rounded-xl px-5 py-4">{message}</p>
          ) : (
            <form onSubmit={handleSubmit} className="flex gap-2">
              <label htmlFor="newsletter-email" className="sr-only">Email</label>
              <input
                id="newsletter-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="your@email.com"
                autoComplete="email"
                required
                className="flex-1 min-w-0 min-h-[50px] px-4 rounded-xl bg-white text-boi-navy placeholder-gray-500 font-inter text-base focus:outline-none focus-visible:ring-4 focus-visible:ring-boi-sky"
              />
              <button
                type="submit"
                disabled={status === 'loading'}
                className="shrink-0 min-h-[50px] px-5 rounded-xl bg-boi-yellow text-boi-navy font-heading text-[17px] whitespace-nowrap disabled:opacity-60"
                style={{ boxShadow: '0 3px 0 #b98500' }}
              >
                {status === 'loading' ? 'Signing up...' : 'Get deals'}
              </button>
            </form>
          )}
          {status === 'error' && <p role="alert" className="font-inter text-base font-semibold text-boi-yellow mt-2">{message}</p>}
        </div>
      </div>
    </section>
  );
}
