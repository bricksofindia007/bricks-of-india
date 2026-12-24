// The one line the daily brief carries while the quota guard is closed (24 Dec 2026): since when, and which jobs wait.
// Pure: takes the state the gate saved (scripts/lib/guard-notices.mjs), returns the line or null when the guard is open.

const IST = (iso) => new Date(Date.parse(iso)).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

export function guardClosedLine(state) {
  const g = state?.guard;
  if (!g || !g.closed || !g.closedSince) return null;
  const jobs = Object.keys(g.held ?? {}).sort();
  return `Quota guard closed since ${IST(g.closedSince)}. Jobs waiting: ${jobs.length ? jobs.join(', ') : 'none yet'}.`;
}
