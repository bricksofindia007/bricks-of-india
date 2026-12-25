// Starts three private jobs in the operations repository from this Worker's own timer: daily close, the weekly backup
// and the cost guard. GitHub's own schedules stay in place as the fallback.
//
// Gate: inert unless BOI_OPS_DISPATCH_TOKEN (the only secret) and BOIOPS_REPO (a plain setting in wrangler.jsonc) both exist AND
// this is the production Worker. Without them there is no request, no write and no alert. The token is a separate
// fine-grained GitHub token limited to that one repository.
//
// Once per slot: a slot's record is written before the first request. A second call for the same slot (a retry, or
// the timer firing again) finds the record and does nothing. A failed start is retried in the same call; when every
// attempt fails, one alert is mailed for that slot.
//
// Sent text is neutral: no secret, no token, no address, only the job name, the slot and the HTTP status.

/** The three jobs, keyed by the exact cron text in wrangler.jsonc (the Worker matches the event's cron against this). */
// inputs: the workflow inputs the timer sends besides source and slot. The cost guard gets read_database off, which is what
// its scheduled start reads (its default), so a timer start and a scheduled start read the same things.
export const BOIOPS_JOBS: Record<string, { name: string; file: string; inputs?: Record<string, string> }> = {
  '17 13 * * *': { name: 'daily-close', file: 'daily-close.yml' },        // 13:17 UTC = 18:47 IST
  '37 21 * * SAT': { name: 'weekly-backup', file: 'db-backup.yml' },      // Saturday 21:37 UTC
  '0 5 * * *': { name: 'cost-guard', file: 'cost-guard-daily.yml', inputs: { read_database: 'off' } },      // 05:00 UTC
};

export type BoiOpsOutcome = 'none' | 'skipped' | 'started' | 'failed';

export interface BoiOpsKv {
  get(key: string, type: 'json'): Promise<unknown>;
  put(key: string, value: string): Promise<void>;
}

export interface BoiOpsEnv {
  BOI_SNAPSHOTS: BoiOpsKv;
  BOI_OPS_DISPATCH_TOKEN?: string;
  TARGET: string;
  BOIOPS_REPO?: string;          // owner/name of the operations repository (plain setting, wrangler.jsonc)
  RESEND_API_KEY?: string;
  BRIEF_EMAIL?: string;
  ALERTS_ENABLED?: string;
}

type Send = (subject: string, text: string) => Promise<void>;

interface SlotRecord { state: 'pending' | 'started' | 'failed'; at: string; http_status?: number; attempts?: number }

/** Starts the job for this cron once for the slot. Returns what happened; never throws. */
export async function startBoiOpsJob(
  env: BoiOpsEnv,
  cron: string,
  slotIso: string,
  fetchImpl: typeof fetch,
  send: Send,
  waits: number[] = [0, 30, 90],
): Promise<BoiOpsOutcome> {
  if (!env.BOI_OPS_DISPATCH_TOKEN || !env.BOIOPS_REPO || env.TARGET !== 'production') return 'none';
  const job = BOIOPS_JOBS[cron];
  if (!job) return 'none';
  const day = slotIso.slice(0, 10);
  const key = `meta:boiops:${job.name}:${day}`;
  if (await env.BOI_SNAPSHOTS.get(key, 'json')) return 'skipped';
  const url = `https://api.github.com/repos/${env.BOIOPS_REPO}/actions/workflows/${job.file}/dispatches`;
  await env.BOI_SNAPSHOTS.put(key, JSON.stringify({ state: 'pending', at: new Date().toISOString() } satisfies SlotRecord));

  let status = 0;
  let attempts = 0;
  for (const waitS of waits) {
    if (waitS) await new Promise((r) => setTimeout(r, waitS * 1000));
    attempts++;
    try {
      const r = await fetchImpl(url, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${env.BOI_OPS_DISPATCH_TOKEN}`,
          accept: 'application/vnd.github+json',
          'user-agent': 'boi-scheduler/1',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ ref: 'main', inputs: { source: 'worker', slot: day, ...(job.inputs || {}) } }),
      });
      status = r.status;
      if (r.ok) {
        await env.BOI_SNAPSHOTS.put(key, JSON.stringify({ state: 'started', at: new Date().toISOString(), http_status: status, attempts } satisfies SlotRecord));
        return 'started';
      }
    } catch {
      status = 0;
    }
  }
  await env.BOI_SNAPSHOTS.put(key, JSON.stringify({ state: 'failed', at: new Date().toISOString(), http_status: status, attempts } satisfies SlotRecord));
  if (env.ALERTS_ENABLED === 'true' && env.RESEND_API_KEY && env.BRIEF_EMAIL) {
    await send(
      `BOI timer: ${job.name} did not start (slot ${day})`,
      `The timer could not start ${job.name} for the slot ${day} after ${attempts} attempt(s). Last HTTP status: ${status || 'no answer'}. No further attempts will be made for this slot.`,
    );
  }
  return 'failed';
}
