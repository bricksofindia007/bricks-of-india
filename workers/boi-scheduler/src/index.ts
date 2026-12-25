// boi-scheduler (FP1.1 PR 1 + FP5.9, approved P5 Step 5; ADR 0003). A small, separate Worker:
//  - POST /publish: the ONLY writer of the snapshot KV namespace (HMAC-signed, see auth.ts)
//  - GET  /health:  its own heartbeat + the latest snapshot heartbeat (no secrets)
//  - cron: writes its own heartbeat (G13) and, when enabled, dispatches one scrape per retailer (FP5.9)
// The site Worker only ever READS this namespace (PR 2). A site deploy can't break publishing, and
// publishing can't break the site.
//
// Failure behaviour (G14):
//  - an auth/validation failure returns 401 and writes nothing;
//  - a KV write error after validation returns 500. meta:heartbeat is written LAST, so a partly
//    written batch leaves the old heartbeat, and readers treat the snapshot as not fresh and fall back.
//  - The dispatcher is inert unless BOTH the BOI_SCHEDULER_DISPATCH_TOKEN secret exists AND
//    flag:v1.dispatch_enabled is true (set only after Abhinav confirms the token, P5).
import { verifyAndParse } from './auth';
import { BOIOPS_JOBS, startBoiOpsJob } from './boiops';
import { dispatchWorkflow, planScheduled } from './dispatch';
import { FRESHNESS_CRON, runFreshnessWatchdog, sendAlertMail, type FreshnessEnv } from './freshness';
import { KEEPALIVE_CRON, runKeepAlive } from './keepalive';
import { LOADGEN_CRON, loadgenSettings, runMinute, type LoadgenEnv, type Profile, type Samples } from './loadgen';
import profileJson from './load-profile.json';
import samplesJson from './load-samples.json';

export interface Env {
  BOI_SNAPSHOTS: KVNamespace;
  SNAPSHOT_HMAC_KEY?: string;
  BOI_SCHEDULER_DISPATCH_TOKEN?: string;
  BOI_OPS_DISPATCH_TOKEN?: string;  // starts the three operations jobs (secret); absent = inert
  TARGET: string;            // 'production' | 'staging' (from wrangler vars)
  GITHUB_REPO: string;       // 'bricksofindia007/bricks-of-india'
  GITHUB_READ_TOKEN?: string;  // freshness watchdog: read-only token for workflow runs (secret)
  RESEND_API_KEY?: string;     // freshness watchdog alert mail (secret)
  BRIEF_EMAIL?: string;        // freshness watchdog alert contact (secret)
  ALERTS_ENABLED?: string;     // 'true' to send the freshness alert mail
  STAGING_SUPABASE_URL?: string;              // staging only (keep-alive)
  STAGING_SUPABASE_PUBLISHABLE_KEY?: string;  // staging only (keep-alive); a Worker secret
}

const VERSION = 'boi-scheduler/1';
const NONCE_TTL_S = 600;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-robots-tag': 'noindex' } });

async function publish(req: Request, env: Env): Promise<Response> {
  const body = await req.text();
  const v = await verifyAndParse({
    key: env.SNAPSHOT_HMAC_KEY, ts: req.headers.get('x-boi-ts'), nonce: req.headers.get('x-boi-nonce'),
    sig: req.headers.get('x-boi-sig'), body, nowS: Math.floor(Date.now() / 1000),
  });
  if (!v.ok) { console.log(`publish rejected: ${v.reason}`); return json(401, { error: 'unauthorized' }); }
  const nonceKey = `meta:nonce:${req.headers.get('x-boi-nonce')}`;
  if (await env.BOI_SNAPSHOTS.get(nonceKey)) { console.log('publish rejected: reused nonce'); return json(401, { error: 'unauthorized' }); }
  await env.BOI_SNAPSHOTS.put(nonceKey, '1', { expirationTtl: NONCE_TTL_S });
  try {
    for (const w of v.writes) await env.BOI_SNAPSHOTS.put(w.key, JSON.stringify(w.value));
  } catch (e) {
    console.log(`publish write error after validation: ${(e as Error).message}`);
    return json(500, { error: 'write failed; heartbeat not advanced' });
  }
  return json(200, { written: v.writes.length });
}

async function health(env: Env): Promise<Response> {
  const [self, snap] = await Promise.all([env.BOI_SNAPSHOTS.get('meta:scheduler:heartbeat', 'json'), env.BOI_SNAPSHOTS.get('meta:heartbeat', 'json')]);
  return json(200, { version: VERSION, target: env.TARGET, scheduler: self ?? null, snapshot: snap ?? null });
}

// The scrape dispatch: same gate, same token, same retries (FP5.9). The shared code is in dispatch.ts.
function dispatch(env: Env, store: string, slot: string): Promise<number> {
  return dispatchWorkflow(env, 'scrape-prices.yml', { store }, store, slot);
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(req.url);
    if (req.method === 'POST' && pathname === '/publish') return publish(req, env);
    if (req.method === 'GET' && pathname === '/health') return health(env);
    return json(404, { error: 'not found' });
  },
  async scheduled(ev: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const slot = new Date(ev.scheduledTime).toISOString();
    // Order 1000: the cron text is matched first; if it is not a table key, the scheduled time is matched instead.
    // The heartbeat records which way it matched and the cron text received, so a fallback is visible in /health.
    const plan = planScheduled(ev.cron, ev.scheduledTime, [FRESHNESS_CRON, KEEPALIVE_CRON, LOADGEN_CRON]);
    await env.BOI_SNAPSHOTS.put('meta:scheduler:heartbeat', JSON.stringify({
      at: new Date().toISOString(), slot, cron: ev.cron, version: VERSION, target: env.TARGET,
      match: plan.match, resolved_cron: plan.resolved_cron,
    }));
    if (plan.store) ctx.waitUntil(dispatch(env, plan.store, slot));
    // Video publish pollers at their slot times, and once more an hour later (order 0970).
    if (plan.video) ctx.waitUntil(dispatchWorkflow(env, plan.video.file, plan.video.inputs, plan.video.name, slot));
    // Operations jobs (daily close, weekly backup, cost guard): started once per slot; inert without BOI_OPS_DISPATCH_TOKEN.
    if (BOIOPS_JOBS[ev.cron]) {
      ctx.waitUntil(startBoiOpsJob(env, ev.cron, slot, fetch, (subject, text) => sendAlertMail(env as unknown as FreshnessEnv, subject, text)).then(() => undefined));
    }
    // Freshness watchdog (23 Oct 2026): staging first; the Actions copy stays until the Worker run is proven.
    if (ev.cron === FRESHNESS_CRON) {
      const fe = env as unknown as FreshnessEnv;
      ctx.waitUntil(runFreshnessWatchdog(fe, fetch, Date.now(), (s, t) => sendAlertMail(fe, s, t)));
    }
    if (ev.cron === KEEPALIVE_CRON) ctx.waitUntil(runKeepAlive(env));
    // Staging load generator (23 Oct 2026): sends the load profile only inside the window, only on staging.
    if (ev.cron === LOADGEN_CRON) {
      // Site address, window and flag come from the flag store only. Closed unless the flag is exactly true.
      const loadFlags = ((await env.BOI_SNAPSHOTS.get('flag:v1', 'json')) ?? {}) as Record<string, unknown>;
      ctx.waitUntil(runMinute({ ...(env as unknown as LoadgenEnv), ...loadgenSettings(loadFlags) }, profileJson as Profile, samplesJson as Samples, Date.now()));
    }
  },
};
