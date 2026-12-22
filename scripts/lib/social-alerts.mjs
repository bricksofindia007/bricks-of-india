// Social alerts for the health check (order 1580 item 4; alert standard rules 1 to 7, boi-ops docs/specs/alert-standard.md).
// Pure: no network, no email. The health check records facts, then calls socialCauses() once, and sends one email per cause.
//
// Causes (rule 6: one email per root cause):
//   'social-weekly-run'      the weekly social post (social-automation.yml) did not run on time, or its last run failed or timed out
//   'social-posting-stopped' the weekly run happens, but Instagram or YouTube has not posted for more than 192 hours (a week plus a day)
//
// Wording (rule 1 and the alert standard): when a run happened, say "timed out" or "failed", never "not attempting".
// The weekly job is named as the weekly social post; the daily video pipeline posts to both channels too, so it is not named here.

// The job runs weekly: dispatched by the scheduler Worker, cron grid "40 3 * * 1" (Mondays 03:40 UTC = 09:10 IST; C-N73,
// dispatch.ts). One week plus one day of margin.
export const SOCIAL_WORKFLOW = 'social-automation.yml';
export const SOCIAL_WEEKLY_CRON = '40 3 * * 1';
export const SOCIAL_WEEKLY_MAX_HOURS = 7 * 24 + 24; // 192
export const SOCIAL_SUCCESS_MAX_HOURS = SOCIAL_WEEKLY_MAX_HOURS; // 192: a channel with no successful post for a week plus a day

/** Pure: true when a cron expression is weekly (one day of week, fixed time). */
export function isWeeklyCron(cron) {
  const parts = String(cron).trim().split(/\s+/);
  return parts.length === 5 && /^\d+$/.test(parts[4]) && parts[2] === '*' && parts[3] === '*';
}

/** Pure: the human words for how the last weekly run ended. A run that happened is "timed out" or "failed". */
export function runWords(workflow) {
  if (!workflow) return 'has not completed on time';
  if (workflow.conclusion === 'cancelled') return 'timed out';
  if (workflow.conclusion === 'failure') return 'failed';
  return 'has not run on time';
}

/**
 * Pure: the causes to report, from the facts the health check recorded.
 * facts = {
 *   ig: { neverRan, attemptAgeH, successAgeH }, yt: { neverRan, attemptAgeH, successAgeH },   (successAgeH may be null)
 *   workflow: { conclusion, status, ageH, createdAt } | null   (the last run of social-automation.yml)
 * }
 */
/**
 * Pure: whether social posting is on, from one read of the weekly social workflow in GitHub.
 * read = { ok: true, state } from a successful API read, or { ok: false, error } when the read failed.
 * Posting is on only when the workflow state is 'active' (anything else is posting on hold). A failed read, or a read with no
 * state, leaves posting on, so the alert still fires (fail honest, G14).
 */
export function postingOnFromWorkflow(read) {
  if (!read || read.ok !== true || typeof read.state !== 'string') return true;
  return read.state === 'active';
}

export function socialCauses(facts) {
  // The social switch is off (posting on hold): no social cause is emailed, whether the run failed, is late or a channel is quiet.
  // Only an explicit postingOn: false silences them; facts without the field behave as before.
  if (facts.postingOn === false) return [];
  const channels = [['Instagram', facts.ig], ['YouTube', facts.yt]].filter(([, c]) => c);
  const stale = channels.filter(([, c]) => c.neverRan || c.attemptAgeH > SOCIAL_WEEKLY_MAX_HOURS);
  const workflowStale = facts.workflow && facts.workflow.ageH > SOCIAL_WEEKLY_MAX_HOURS;
  const workflowBad = facts.workflow && (facts.workflow.conclusion === 'failure' || facts.workflow.conclusion === 'cancelled');
  const causes = [];

  if (stale.length || workflowStale || workflowBad) {
    const words = runWords(facts.workflow);
    const when = facts.workflow?.createdAt ? ` (last run ${facts.workflow.createdAt} UTC)` : '';
    const lines = [
      `The weekly social post ${words}${when}.`,
      `Threshold: ${SOCIAL_WEEKLY_MAX_HOURS} hours (weekly, Mondays 09:10 IST, with one day of margin).`,
      ...channels.map(([name, c]) => (c.neverRan
        ? `${name}: no heartbeat has ever been written.`
        : `${name}: last attempt ${c.attemptAgeH.toFixed(1)} hours ago.`)),
      'Visitors affected: not known.',
      'Cause not known. Check GitHub Actions for social-automation.yml.',
      'Owner action: yes, check the run.',
    ];
    causes.push({
      key: 'social-weekly-run',
      subject: `⚠️ BOI Health Alert — Weekly social post ${words}`,
      body: lines.join('\n'),
    });
  }

  const quiet = channels.filter(([, c]) => !c.neverRan && c.successAgeH != null && c.successAgeH > SOCIAL_SUCCESS_MAX_HOURS);
  if (quiet.length && !causes.length) {
    const names = quiet.map(([n]) => n).join(' and ');
    causes.push({
      key: 'social-posting-stopped',
      subject: `⚠️ BOI Health Alert — ${names} not posting`,
      body: [
        `The weekly social run is on time, but ${names} has no successful post for more than ${SOCIAL_SUCCESS_MAX_HOURS} hours.`,
        ...quiet.map(([n, c]) => `${n}: last successful post ${c.successAgeH.toFixed(1)} hours ago.`),
        'Visitors affected: not known.',
        'Cause not known. Check GitHub Actions for social-automation.yml logs.',
        'Owner action: yes, check the logs.',
      ].join('\n'),
    });
  }
  return causes;
}

/**
 * Pure: drops causes whose rule keys are covered by an open known issue (alert standard section 2).
 * register = [{ id, state, alertsCovered: [keys] }]. A row that is not open does not suppress anything.
 */
export function suppressKnown(causes, register) {
  const open = (register || []).filter((r) => r.state !== 'closed' && r.state !== 'fix merged');
  return causes.map((c) => {
    const row = open.find((r) => (r.alertsCovered || []).includes(c.key));
    return row ? { ...c, suppressedBy: row.id } : c;
  });
}

/** Pure: the causes that should be emailed now (not suppressed). */
export function emailable(causes) {
  return causes.filter((c) => !c.suppressedBy);
}

/**
 * Pure (order 1600 item 2b): the state-change rule for a cause.
 * A cause that is in the register emails once when it first fires, and again each time its state changes.
 * lastSent = { [causeKey]: state last emailed }. It must come from a store that records alert state; the health check has
 * none today (see the evidence file), so the caller passes an empty object and the rule is not yet persistent.
 * A cause that no open row covers always emails. Real failures are never suppressed.
 */
export function alertDecision(cause, register, lastSent = {}) {
  const row = (register || []).find((r) => r.state !== 'closed' && (r.alertsCovered || []).includes(cause.key));
  if (!row) return { emit: true, reason: 'not in the register' };
  const prev = lastSent[cause.key];
  if (prev === undefined) return { emit: true, reason: `${row.id} first fire` };
  if (prev !== row.state) return { emit: true, reason: `${row.id} state changed from ${prev} to ${row.state}` };
  return { emit: false, reason: `${row.id} already emailed for state ${row.state}` };
}
