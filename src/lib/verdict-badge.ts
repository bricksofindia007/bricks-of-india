// Verdict-driven badge — NOT rating-driven. A null rating (IMPORT ONLY: an
// availability call, not a quality score) still needs a badge that reflects
// what the review actually says. WAIT is deliberately neutral (no badge) —
// it's neither a recommendation nor a rejection.
export function verdictBadge(verdict: string | null): { emoji: string; label: string; className: string } | null {
  switch ((verdict || '').trim().toUpperCase()) {
    case 'BUY NOW':      return { emoji: '👍', label: 'Recommended', className: 'bg-deal-green text-white' };
    case 'AVOID':        return { emoji: '👎', label: 'Skip It',     className: 'bg-warning-orange text-white' };
    case 'IMPORT ONLY':  return { emoji: '🌍', label: 'Import Only', className: 'bg-accent text-dark' };
    case 'HUNT IT':      return { emoji: '🔎', label: 'Hunt It',     className: 'bg-primary text-white' };
    case 'SKIP':         return { emoji: '👎', label: 'Skip It',     className: 'bg-warning-orange text-white' };
    default:              return null; // WAIT, or anything unrecognized — neutral, no badge
  }
}
