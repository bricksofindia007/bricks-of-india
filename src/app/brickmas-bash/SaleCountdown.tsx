'use client';

import { useEffect, useState } from 'react';

/** Counts down to a fixed instant. Before mount it renders nothing, so the cached page never shows a wrong time. */
export function SaleCountdown({ targetMs, label }: { targetMs: number; label: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (now === null) return null;
  const left = Math.max(0, targetMs - now);
  const days = Math.floor(left / 86_400_000);
  const hours = Math.floor((left % 86_400_000) / 3_600_000);
  const mins = Math.floor((left % 3_600_000) / 60_000);
  return (
    <p className="font-heading text-primary text-3xl" aria-live="polite">
      {label} {days}d {hours}h {mins}m
    </p>
  );
}
