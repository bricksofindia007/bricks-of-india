// One mail per guard change, not one per job (24 Dec 2026).
//
// The quota guard keeps one state (the small state file the gate already writes). A closed guard sends one mail when it
// closes, naming the jobs it holds then; a job that is held afterwards joins the list silently; the closed mail is repeated at
// most every 3 days while the guard stays closed; one mail when it opens again. Pure: no I/O, so it can be tested.

export const REPEAT_MS = 3 * 24 * 3600 * 1000;

const IST = (iso) => new Date(Date.parse(iso) + 330 * 60 * 1000).toISOString().slice(0, 16).replace('T', ' ') + ' IST';

/**
 * prev: the guard part of the state ({ closed, closedSince, lastClosedMailAt, held }), or {}.
 * opts: { now: Date, job: string, blocked: boolean, detail?: string, video?: boolean }.
 * Returns { next, mail } where mail is null or { kind: 'closed' | 'open', subject, body }.
 */
export function nextGuard(prev, opts) {
  const p = prev ?? {};
  const nowIso = opts.now.toISOString();
  if (opts.blocked) {
    const held = { ...(p.held ?? {}) };
    const old = held[opts.job];
    held[opts.job] = { since: old?.since ?? nowIso, detail: opts.detail ?? old?.detail ?? '', video: !!opts.video || !!old?.video };
    const wasClosed = !!p.closed;
    const closedSince = p.closedSince ?? nowIso;
    const repeatDue = !p.lastClosedMailAt || opts.now.getTime() - Date.parse(p.lastClosedMailAt) >= REPEAT_MS;
    const due = !wasClosed || repeatDue;
    const mail = due ? closedMail(held, closedSince, opts.now) : null;
    return {
      next: { closed: true, closedSince, lastClosedMailAt: due ? nowIso : p.lastClosedMailAt, held },
      mail,
    };
  }
  const mail = p.closed ? openMail(p, opts.now) : null;
  return { next: { closed: false, closedSince: null, lastClosedMailAt: null, held: {} }, mail };
}

function closedMail(held, closedSince, now) {
  const jobs = Object.keys(held).sort();
  const lines = jobs.map((j) => `- ${j}${held[j].video ? ' (video: no video today)' : ''}, held since ${IST(held[j].since)}${held[j].detail ? `: ${held[j].detail}` : ''}`);
  return {
    kind: 'closed',
    subject: `🚨 BOI quota guard closed: ${jobs.length} job${jobs.length === 1 ? '' : 's'} held`,
    body:
      `The Free-plan quota guard is closed since ${IST(closedSince)}. Non-essential jobs pause; essential paths (scrapers, price writes, page renders, health check, retention and storage cleanup) keep running.\n\n` +
      `Held now:\n${lines.join('\n')}\n\n` +
      `Jobs held after this mail are listed in the next repeat (at most every 3 days) or in the mail when the guard opens. Sent ${IST(now.toISOString())}.`,
  };
}

function openMail(p, now) {
  const jobs = Object.keys(p.held ?? {}).sort();
  return {
    kind: 'open',
    subject: '✅ BOI quota guard open again',
    body:
      `The quota guard closed since ${IST(p.closedSince ?? now.toISOString())} and is open again at ${IST(now.toISOString())}.\n` +
      (jobs.length ? `Jobs that were held: ${jobs.join(', ')}.\n` : '') +
      `The held jobs run at their next scheduled time.`,
  };
}
