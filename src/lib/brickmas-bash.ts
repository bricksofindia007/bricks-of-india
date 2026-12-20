// The Brick-Mas Bash page (/brickmas-bash): the sale window and the phase a moment falls in. Owner decision
// D-2026-12-20-05: the page goes live on 23 December from lego.in's sale only. Behind FEATURE_FLAGS.brickmasBashEnabled (off).
// IST is fixed at +05:30 (India has no daylight time), so the window does not depend on the server's time zone.

/** The sale starts at 00:00 IST on 23 December 2026. */
export const SALE_START_MS = Date.parse('2026-12-23T00:00:00+05:30');
/** The sale's last day is 27 December; the window closes at the end of that day, 00:00 IST on 28 December. */
export const SALE_END_MS = Date.parse('2026-12-28T00:00:00+05:30');

export type SalePhase = 'before' | 'during' | 'after';

/** Which part of the sale a moment falls in. The window is half open: [start, end). */
export function salePhaseAt(nowMs: number): SalePhase {
  if (nowMs < SALE_START_MS) return 'before';
  if (nowMs < SALE_END_MS) return 'during';
  return 'after';
}

/** The target of the countdown for a phase: the start before the sale, the end during it, none after it. */
export function countdownTargetMs(phase: SalePhase): number | null {
  if (phase === 'before') return SALE_START_MS;
  if (phase === 'during') return SALE_END_MS;
  return null;
}
