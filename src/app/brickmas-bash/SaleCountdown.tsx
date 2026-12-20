'use client';

import { useEffect, useState } from 'react';
import { countdownTargetMs, salePhaseAt, type SalePhase } from '@/lib/brickmas-bash';

/** Whole days, hours, minutes and seconds left until a moment. */
function parts(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
  };
}

/**
 * Client-side so the countdown stays exact on a cached page. The server renders nothing here, so there is no stale time in
 * the HTML. Before the sale: counts to the start. During: counts to the end of 27 December. After: a plain closed line.
 */
export function SaleCountdown() {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (now === null) return null;

  const phase: SalePhase = salePhaseAt(now);
  if (phase === 'after') {
    return <p className="font-heading text-dark text-2xl">The Brick-Mas Bash sale has ended.</p>;
  }

  const target = countdownTargetMs(phase);
  if (target === null) return null;
  const left = parts(target - now);
  const label = phase === 'before' ? 'Sale starts in' : 'Sale ends in';

  return (
    <div>
      <p className="font-body text-gray-300 mb-2">{label}</p>
      <p className="font-heading text-primary text-4xl" aria-live="off">
        {left.days}d {String(left.hours).padStart(2, '0')}h {String(left.minutes).padStart(2, '0')}m {String(left.seconds).padStart(2, '0')}s
      </p>
    </div>
  );
}
