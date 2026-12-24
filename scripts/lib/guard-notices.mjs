// One mail per guard change, not one per job (24 Dec 2026).
//
// Each quota guard (read, write, upload) keeps its own state in the small state file: { closed, closedSince, held }. A guard
// sends one mail when it closes, naming the jobs it holds then, and one when it opens again. A job held afterwards joins the
// list silently; there is no repeat mail (the daily brief carries the reminder). A guard is open again only when a run that
// checked that same guard finds it open. Pure: no I/O, so it can be tested.

export const GUARDS = ['read', 'write', 'upload'];

const IST = (iso) => new Date(Date.parse(iso) + 330 * 60 * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' IST';

/** The IST calendar date of a moment, as YYYY-MM-DD. Used in the mail's idempotency key. */
export function istDate(now) {
  return new Date(now.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * prev: one guard's state ({ closed, closedSince, held }) or undefined.
 * opts: { now: Date, guard: string, job: string, blocked: boolean, detail?: string, video?: boolean }.
 * Returns { next, mail } where mail is null or { kind: 'closed' | 'open', guard, key, subject, body }.
 * `next` is the state to save once the mail (if any) has gone out; the caller decides when that is.
 */
export function stepGuard(prev, opts) {
  const p = prev ?? { closed: false, closedSince: null, held: {} };
  const nowIso = opts.now.toISOString();
  if (opts.blocked) {
    const held = { ...(p.held ?? {}) };
    const old = held[opts.job];
    held[opts.job] = { since: old?.since ?? nowIso, detail: opts.detail ?? old?.detail ?? '', video: !!opts.video || !!old?.video };
    if (p.closed) return { next: { closed: true, closedSince: p.closedSince, held }, mail: null };
    return {
      next: { closed: true, closedSince: nowIso, held },
      mail: closedMail(opts.guard, held, nowIso, opts.now),
    };
  }
  if (!p.closed) return { next: { closed: false, closedSince: null, held: {} }, mail: null };
  return { next: { closed: false, closedSince: null, held: {} }, mail: openMail(opts.guard, p, opts.now) };
}

/**
 * Steps only the guards a run checked. decisions: { [guard]: { allowed: boolean, detail?: string } }. A guard the run did not
 * check is not in `pending`, so its state (and its mail) is untouched: a read-only job never opens an upload guard.
 * Returns { pending: { [guard]: nextState }, mails: { [guard]: mail } }; the caller saves each pending state once its mail
 * (if any) has gone out.
 */
export function stepGuards(states, { now, job, decisions, video = false }) {
  const pending = {};
  const mails = {};
  for (const [guard, d] of Object.entries(decisions)) {
    const g = stepGuard(states?.[guard], { now, guard, job, blocked: !d.allowed, detail: d.detail, video });
    pending[guard] = g.next;
    if (g.mail) mails[guard] = g.mail;
  }
  return { pending, mails };
}

/** A reading moves the guards only when it is a real, readable reading (not a simulated run, not an unreadable one). */
export function trustedReading(usage, resolved) {
  return !usage?.simulated && !resolved?.liveUnreadable;
}

function keyFor(guard, kind, now) {
  return `quota-guard/${guard}/${kind}/${istDate(now)}`;
}

function closedMail(guard, held, closedIso, now) {
  const jobs = Object.keys(held).sort();
  const lines = jobs.map((j) => `- ${j}${held[j].video ? ' (video: no video today)' : ''}, held since ${IST(held[j].since)}${held[j].detail ? `: ${held[j].detail}` : ''}`);
  return {
    kind: 'closed',
    guard,
    key: keyFor(guard, 'closed', now),
    subject: `🚨 BOI quota guard closed (${guard}): ${jobs.length} job${jobs.length === 1 ? '' : 's'} held`,
    body:
      `The Free-plan ${guard} guard is closed since ${IST(closedIso)}. Non-essential jobs that need it pause.\n` +
      `Held now:\n${lines.join('\n')}\n\n` +
      `The daily brief reminds you while the guard stays closed. One more mail follows when it opens. Sent ${IST(now.toISOString())}.`,
  };
}

function openMail(guard, p, now) {
  const jobs = Object.keys(p.held ?? {}).sort();
  return {
    kind: 'open',
    guard,
    key: keyFor(guard, 'open', now),
    subject: `✅ BOI quota guard open again (${guard})`,
    body:
      `The ${guard} guard closed since ${IST(p.closedSince ?? now.toISOString())} and is open again at ${IST(now.toISOString())}.\n` +
      (jobs.length ? `Jobs that were held: ${jobs.join(', ')}.\n` : '') +
      `The held jobs run at their next scheduled time.`,
  };
}
