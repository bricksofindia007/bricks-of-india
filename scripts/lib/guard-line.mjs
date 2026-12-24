// The one line the daily brief carries while a quota guard is closed (24 Dec 2026): since when, which guards, and which jobs wait.
// Pure: takes the state the gate saved (scripts/lib/guard-notices.mjs: one state per guard), returns the line or null when every
// guard is open.

const IST = (iso) => new Date(Date.parse(iso)).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

export function guardClosedLine(state) {
  const closed = Object.entries(state?.guards ?? {}).filter(([, g]) => g?.closed && g.closedSince);
  if (closed.length === 0) return null;
  const since = closed.map(([, g]) => g.closedSince).sort()[0];
  const guards = closed.map(([name]) => name).sort().join(', ');
  const jobs = [...new Set(closed.flatMap(([, g]) => Object.keys(g.held ?? {})))].sort();
  return `Quota guard closed since ${IST(since)} (${guards}). Jobs waiting: ${jobs.length ? jobs.join(', ') : 'none yet'}.`;
}

/** The job names any guard is holding (for the stale-job watchdog): these are not reported as stale. */
export function heldJobs(state) {
  return [...new Set(Object.values(state?.guards ?? {}).flatMap((g) => Object.keys(g?.held ?? {})))].sort();
}
