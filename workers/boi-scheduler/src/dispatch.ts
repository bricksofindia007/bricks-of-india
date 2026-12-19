// Workflow dispatches from the scheduler Worker (FP5.9 for the scrape; order 0970 for the video publish pollers).
// The Cloudflare cron is reliable; GitHub's own */15 schedule is best-effort and ran 3 to 4 times a day
// (5 and 6 Nov: no run fell inside the evening slot). So the Worker asks GitHub to run the publish poller at
// its slot time, and once more an hour later as a retry.
//
// Failure behaviour (G14): a dispatch that fails is recorded (meta:dispatch:<name> with the HTTP status, and
// meta:dispatch_fail). Nothing is posted by the Worker itself. A poller run that finds nothing approved, or a
// row already published today, does nothing (cadence.py). So a retry can never post a second video on the same day.
//
// Gate: inert unless BOTH the BOI_SCHEDULER_DISPATCH_TOKEN secret exists AND flag:v1.dispatch_enabled is true,
// and only on the production Worker. The same switches the scrape dispatch uses.

import { sendAlertMail, type FreshnessEnv } from './freshness';

export const VERSION_UA = 'boi-scheduler/1';

/** The KV methods the dispatcher uses (structural, so the site's tsconfig needs no Worker types). */
export interface DispatchKv {
  get(key: string, type: 'json'): Promise<unknown>;
  put(key: string, value: string): Promise<void>;
}

// The alert fields are the freshness watchdog's (same mail provider, contact and switch), so a failed dispatch is mailed
// through the same path (C-N73). Mail is sent only when ALERTS_ENABLED is 'true' and both secrets exist.
export interface DispatchEnv {
  BOI_SNAPSHOTS: DispatchKv;
  BOI_SCHEDULER_DISPATCH_TOKEN?: string;
  TARGET: string;
  GITHUB_REPO: string;
  RESEND_API_KEY?: string;
  BRIEF_EMAIL?: string;
  ALERTS_ENABLED?: string;
}

/**
 * The production cron expressions (UTC) and what each one dispatches. Each key is the cron string exactly as it is
 * configured in wrangler.jsonc, because index.ts looks the entry up by the event's cron. Day names are used because
 * Cloudflare numbers the days 1 = Sunday to 7 = Saturday and rejects 0 (cron syntax, Cloudflare Workers docs).
 * Slots are read from scripts/video/cadence.py.
 */
export const VIDEO_DISPATCH: Record<string, { file: string; name: string }> = {
  // VID-P4 slot opens 19:30 IST on Wed, Fri, Sun. Dispatch 19:35 IST (14:05 UTC); retry 20:35 IST (15:05 UTC).
  '5 14 * * SUN,WED,FRI': { file: 'video-publish-poller.yml', name: 'vidp4-slot' },
  '5 15 * * SUN,WED,FRI': { file: 'video-publish-poller.yml', name: 'vidp4-retry' },
};

/**
 * One grid cron for the scheduled workflows below: every listed minute of the listed hours (UTC). The handler does not
 * dispatch for the grid times that are not in the table; it matches the event's time to the table (order 1060).
 */
export const GRID_CRON = '25,30,40 0-3,17 * * *';

/**
 * The workflows the Worker dispatches on the grid (order 1060). generate-drafts and social-automation (C-N73) moved here
 * from their GitHub schedules, which were removed so that each run happens once. Days are day names (ALL = every day).
 * `inputs` must be inputs the workflow declares (GitHub refuses unknown inputs). `source: worker` lets the workflow's
 * same-day guard tell a Worker dispatch from a manual run.
 */
export interface ScheduledWorkflow { days: string; time: string; file: string; name: string; inputs: Record<string, string> }
export const SCHEDULED_WORKFLOWS: ScheduledWorkflow[] = [
  { days: 'ALL', time: '00:30', file: 'video-generate-daily.yml', name: 'vid-p4-generate', inputs: { source: 'worker' } },
  { days: 'ALL', time: '17:30', file: 'radar.yml', name: 'radar', inputs: {} },
  { days: 'ALL', time: '02:30', file: 'health-check.yml', name: 'health-check', inputs: {} },
  { days: 'ALL', time: '01:30', file: 'brief.yml', name: 'morning-brief', inputs: { source: 'worker' } },
  { days: 'ALL', time: '03:25', file: 'video-pending-approval-digest.yml', name: 'pending-digest', inputs: { source: 'worker' } },
  { days: 'ALL', time: '02:40', file: 'migration-parity.yml', name: 'migration-parity', inputs: {} },
  // C-N73: moved here from its GitHub schedule (removed from the workflow). 17:40 UTC is the grid time after the Gemini
  // quota reset at 07:00 UTC (the grid has no hours 04-16). Limit 30 is the scheduled default the workflow used.
  { days: 'ALL', time: '17:40', file: 'generate-drafts.yml', name: 'generate-drafts', inputs: { limit: '30' } },
  // C-N73: Mondays 03:40 UTC (09:10 IST), the nearest free grid time to the old 06:30 UTC Monday run.
  { days: 'MON', time: '03:40', file: 'social-automation.yml', name: 'social-automation', inputs: {} },
  // T2 17 Dec (D-2026-12-16-07): automatic deal batch, 03:30 UTC daily, after the 03:00 and 03:05 price checks; flag off.
  { days: 'ALL', time: '03:30', file: 'social-deal-batch.yml', name: 'social-deal-batch', inputs: {} },
  // T2 17 Dec (F-N31): January reveal, Mondays 01:40 UTC, flag off.
  { days: 'MON', time: '01:40', file: 'social-reveal.yml', name: 'social-reveal', inputs: {} },
];
const SCHED_KEY_PREFIX = 'sched:';
const SCHED_BY_KEY: Record<string, ScheduledWorkflow> = Object.fromEntries(
  SCHEDULED_WORKFLOWS.map((w, i) => [`${SCHED_KEY_PREFIX}${i}`, w]),
);

/**
 * Asks GitHub to run one workflow on main. Returns the final HTTP status, or 0 when the gate is closed.
 * `waits` are the pauses before each attempt (the scrape uses 0, 30 and 90 seconds). Tests pass zeros.
 */
export async function dispatchWorkflow(
  env: DispatchEnv,
  file: string,
  inputs: Record<string, string>,
  noteName: string,
  slot: string,
  waits: number[] = [0, 30, 90],
): Promise<number> {
  const flags = ((await env.BOI_SNAPSHOTS.get('flag:v1', 'json')) ?? {}) as { dispatch_enabled?: boolean };
  if (!env.BOI_SCHEDULER_DISPATCH_TOKEN || flags.dispatch_enabled !== true || env.TARGET !== 'production') return 0; // inert
  const url = `https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${file}/dispatches`;
  let status = 0;
  let disabled = false;
  let stateChecked = false;
  for (const waitS of waits) {
    if (waitS) await new Promise((r) => setTimeout(r, waitS * 1000));
    const r = await fetch(url, {
      method: 'POST',
      headers: { ...githubHeaders(env), 'content-type': 'application/json' },
      body: JSON.stringify({ ref: 'main', inputs }),
    });
    status = r.status;
    if (r.ok) break;
    // A 4xx may mean the owner has disabled the workflow (D-2026-12-18-08). Ask GitHub for its state once; a
    // disabled workflow is skipped, not retried and not mailed. Server errors (5xx) keep the normal retry.
    if (!stateChecked && status >= 400 && status < 500) {
      stateChecked = true;
      if (await workflowDisabled(env, file)) { disabled = true; break; }
    }
  }
  if (disabled) {
    console.log(`skipped: disabled ${file} (slot ${slot}; GitHub reports the workflow disabled)`);
    const note = { slot, store: inputs.store ?? null, workflow: file, dispatched_at: null, http_status: status, result: 'skipped: disabled' };
    await env.BOI_SNAPSHOTS.put(`meta:dispatch:${noteName}`, JSON.stringify(note));
    return 0;
  }
  const note = { slot, store: inputs.store ?? null, workflow: file, dispatched_at: new Date().toISOString(), http_status: status };
  await env.BOI_SNAPSHOTS.put(`meta:dispatch:${noteName}`, JSON.stringify(note));
  if (status < 200 || status >= 300) {
    await env.BOI_SNAPSHOTS.put('meta:dispatch_fail', JSON.stringify(note));
    await alertDispatchFailure(env, file, slot, status, waits.length, new Date(), sendAlertMail);
  }
  return status;
}

function githubHeaders(env: DispatchEnv): Record<string, string> {
  return { authorization: `Bearer ${env.BOI_SCHEDULER_DISPATCH_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': VERSION_UA };
}

/**
 * True only when GitHub reports the workflow's state as disabled (for example disabled_manually). Any read that
 * fails or does not say so returns false, so an unknown state keeps the normal dispatch and alert path.
 */
export async function workflowDisabled(env: DispatchEnv, file: string): Promise<boolean> {
  try {
    const r = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${file}`, { headers: githubHeaders(env) });
    if (!r.ok) return false;
    const body = (await r.json()) as { state?: unknown } | null;
    return typeof body?.state === 'string' && body.state.startsWith('disabled');
  } catch {
    return false;
  }
}

/**
 * Mails one alert when a dispatch has failed every attempt: at most one per workflow per UTC day (C-N73).
 * The day's key is written BEFORE the send, so a failed send is not retried that day (G14: the failure is logged in
 * meta:dispatch_fail either way). Returns 'sent', 'deduped', or 'off' (alerts disabled or no secret).
 */
export async function alertDispatchFailure(
  env: DispatchEnv,
  file: string,
  slot: string,
  status: number,
  attempts: number,
  now: Date,
  send: (env: FreshnessEnv, subject: string, text: string) => Promise<void>,
): Promise<'sent' | 'failed' | 'deduped' | 'off'> {
  if (env.ALERTS_ENABLED !== 'true' || !env.RESEND_API_KEY || !env.BRIEF_EMAIL) return 'off';
  const day = now.toISOString().slice(0, 10);
  const key = `meta:dispatch_alert:${file}:${day}`;
  if (await env.BOI_SNAPSHOTS.get(key, 'json')) return 'deduped';
  await env.BOI_SNAPSHOTS.put(key, JSON.stringify({ at: now.toISOString(), slot, http_status: status }));
  const subject = `BOI Scheduler: dispatch of ${file} failed (HTTP ${status})`;
  const text = [
    `The scheduler Worker could not start ${file} for the slot ${slot}.`,
    `HTTP status from GitHub after ${attempts} attempts: ${status}.`,
    '',
    'The Worker posts nothing itself. The workflow did not run for this slot; start it from GitHub Actions if it is still needed.',
    `Failure record: meta:dispatch_fail in the BOI_SNAPSHOTS namespace (${env.TARGET}).`,
  ].join('\n');
  try {
    await send(env as unknown as FreshnessEnv, subject, text);
    return 'sent';
  } catch (e) {
    console.log(`dispatch alert send failed for ${file}: ${(e as Error).message}`);
    return 'failed';
  }
}

/** The scrape crons (UTC) and the retailer each one scrapes (FP5.9). */
export const SCRAPE_STORE_BY_CRON: Record<string, string> = { '0 3 * * *': 'mybrickhouse', '5 3 * * *': 'toycra' };

// Cloudflare cron day-of-week: 1 = Sunday to 7 = Saturday, or SUN to SAT (Cloudflare Workers cron triggers docs).
// JavaScript getUTCDay numbering is 0 = Sunday, so a number n maps to n - 1.
const DAY_NAME_JS: Record<string, number> = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };

function cronDays(field: string): number[] {
  return field.split(',').map((part) => {
    const named = DAY_NAME_JS[part.toUpperCase()];
    if (named !== undefined) return named;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 1 || n > 7) throw new Error(`unsupported day-of-week "${part}"`);
    return n - 1;
  });
}

const has = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/** "weekday hour minute" (UTC, JavaScript numbering) -> the production cron text that fires then. Built from the tables. */
export const TIME_INDEX: Record<string, string> = (() => {
  const index: Record<string, string> = {};
  for (const cron of [...Object.keys(SCRAPE_STORE_BY_CRON), ...Object.keys(VIDEO_DISPATCH)]) {
    const [minute, hour, , , dow] = cron.split(' ');
    const days = dow === '*' ? [0, 1, 2, 3, 4, 5, 6] : cronDays(dow);
    for (const day of days) {
      const k = `${day} ${Number(hour)} ${Number(minute)}`;
      if (has(index, k) && index[k] !== cron) throw new Error(`two crons fire at the same time: ${index[k]} and ${cron}`);
      index[k] = cron;
    }
  }
  SCHEDULED_WORKFLOWS.forEach((w, i) => {
    const [hour, minute] = w.time.split(':').map(Number);
    const days = w.days === 'ALL' ? [0, 1, 2, 3, 4, 5, 6] : cronDays(w.days);
    for (const day of days) {
      const k = `${day} ${hour} ${minute}`;
      if (has(index, k)) throw new Error(`two entries fire at the same time: ${index[k]} and ${SCHED_KEY_PREFIX}${i}`);
      index[k] = `${SCHED_KEY_PREFIX}${i}`;
    }
  });
  return index;
})();

/**
 * Which table entry this event belongs to (order 1000). An exact match on the cron text wins. Otherwise the event's
 * scheduled time is matched against the table. 'none' means nothing is configured for that time: do nothing.
 */
export function resolveCron(
  cron: string,
  scheduledMs: number,
  ownCrons: readonly string[] = [],
): { match: 'exact' | 'fallback' | 'none'; key: string | null } {
  if (has(VIDEO_DISPATCH, cron) || has(SCRAPE_STORE_BY_CRON, cron)) return { match: 'exact', key: cron };
  // The Worker's own non-dispatch crons (freshness, keep-alive, load) never fall back to the time table (order 1010).
  if (ownCrons.includes(cron)) return { match: 'none', key: null };
  const d = new Date(scheduledMs);
  const key = has(TIME_INDEX, `${d.getUTCDay()} ${d.getUTCHours()} ${d.getUTCMinutes()}`)
    ? TIME_INDEX[`${d.getUTCDay()} ${d.getUTCHours()} ${d.getUTCMinutes()}`]
    : null;
  return key ? { match: 'fallback', key } : { match: 'none', key: null };
}

/** What one scheduled event does: which scrape and which video entry to dispatch, and how the match was made. */
export function planScheduled(cron: string, scheduledMs: number, ownCrons: readonly string[] = []): {
  match: 'exact' | 'fallback' | 'none';
  resolved_cron: string | null;
  store: string | null;
  video: { file: string; name: string; inputs: Record<string, string> } | null;
} {
  const r = resolveCron(cron, scheduledMs, ownCrons);
  if (!r.key) return { match: r.match, resolved_cron: null, store: null, video: null };
  if (has(SCHED_BY_KEY, r.key)) {
    const w = SCHED_BY_KEY[r.key];
    return { match: r.match, resolved_cron: `workflow ${w.file} ${w.days} ${w.time} UTC`, store: null,
      video: { file: w.file, name: w.name, inputs: w.inputs } };
  }
  return {
    match: r.match,
    resolved_cron: r.key,
    store: has(SCRAPE_STORE_BY_CRON, r.key) ? SCRAPE_STORE_BY_CRON[r.key] : null,
    video: has(VIDEO_DISPATCH, r.key) ? { ...VIDEO_DISPATCH[r.key], inputs: {} } : null,
  };
}
