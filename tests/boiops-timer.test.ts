// The timer's start of the three operations jobs: no key, a normal start, a failed start (one alert), a late second start,
// the production-only gate, and that the token never reaches a record or an alert.
import { describe, it, expect } from 'vitest';
// @ts-expect-error the Worker module has no type declarations for this test
import { startBoiOpsJob, BOIOPS_JOBS } from '../workers/boi-scheduler/src/boiops.ts';

const TOKEN = 'token-not-a-real-secret';
const REPO = 'example-owner/example-ops';
const SLOT = '2026-12-25T13:17:00.000Z';

function fakeKv() {
  const m = new Map<string, string>();
  return {
    m,
    writes: 0,
    get: async (k: string, _t: 'json') => (m.has(k) ? JSON.parse(m.get(k) as string) : null),
    put: async (k: string, v: string) => { m.set(k, v); (fakeKv as any).last = v; },
  };
}

function envWith(over: Record<string, unknown> = {}) {
  return {
    BOI_SNAPSHOTS: fakeKv(),
    BOI_OPS_DISPATCH_TOKEN: TOKEN,
    BOIOPS_REPO: REPO,
    TARGET: 'production',
    ALERTS_ENABLED: 'true',
    RESEND_API_KEY: 'resend-not-printed',
    BRIEF_EMAIL: 'owner@example.invalid',
    ...over,
  } as any;
}

function counting(status: number) {
  const calls: Array<{ url: string; init: any }> = [];
  const f = (async (url: string, init: any) => {
    calls.push({ url, init });
    return new Response(null, { status });
  }) as unknown as typeof fetch;
  return { f, calls };
}

const DAILY = '17 13 * * *';

describe('operations job start', () => {
  it('the three jobs are the ones in the plan', () => {
    expect(Object.values(BOIOPS_JOBS).map((j: any) => j.file).sort()).toEqual(['cost-guard-daily.yml', 'daily-close.yml', 'db-backup.yml']);
  });

  it('no key: nothing is sent, nothing is written, no alert', async () => {
    const env = envWith({ BOI_OPS_DISPATCH_TOKEN: undefined });
    const { f, calls } = counting(204);
    const sent: string[] = [];
    const out = await startBoiOpsJob(env, DAILY, SLOT, f, async (s) => { sent.push(s); }, [0]);
    expect(out).toBe('none');
    expect(calls.length).toBe(0);
    expect(env.BOI_SNAPSHOTS.m.size).toBe(0);
    expect(sent.length).toBe(0);
  });

  it('no repository name: inert too', async () => {
    const env = envWith({ BOIOPS_REPO: undefined });
    const { f, calls } = counting(204);
    expect(await startBoiOpsJob(env, DAILY, SLOT, f, async () => {}, [0])).toBe('none');
    expect(calls.length).toBe(0);
  });

  it('not the production Worker: inert too', async () => {
    const env = envWith({ TARGET: 'staging' });
    const { f, calls } = counting(204);
    expect(await startBoiOpsJob(env, DAILY, SLOT, f, async () => {}, [0])).toBe('none');
    expect(calls.length).toBe(0);
  });

  it('a normal start: one request to the operations repository, recorded as started', async () => {
    const env = envWith();
    const { f, calls } = counting(204);
    const out = await startBoiOpsJob(env, DAILY, SLOT, f, async () => {}, [0]);
    expect(out).toBe('started');
    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe(`https://api.github.com/repos/${REPO}/actions/workflows/daily-close.yml/dispatches`);
    expect(JSON.parse(calls[0].init.body)).toEqual({ ref: 'main', inputs: { source: 'worker', slot: '2026-12-25' } });
    const rec = JSON.parse(env.BOI_SNAPSHOTS.m.get('meta:boiops:daily-close:2026-12-25') as string);
    expect(rec.state).toBe('started');
    expect(rec.http_status).toBe(204);
  });

  it('the cost guard start sends read_database off, the same as its scheduled start', async () => {
    const env = envWith();
    const { f, calls } = counting(204);
    await startBoiOpsJob(env, '0 5 * * *', '2026-12-25T05:00:00.000Z', f, async () => {}, [0]);
    expect(JSON.parse(calls[0].init.body).inputs).toEqual({ source: 'worker', slot: '2026-12-25', read_database: 'off' });
  });


  it('a failed start: every attempt is made, then exactly one alert; a repeat for the same slot does nothing', async () => {
    const env = envWith();
    const { f, calls } = counting(500);
    const sent: Array<[string, string]> = [];
    const send = async (s: string, t: string) => { sent.push([s, t]); };
    const first = await startBoiOpsJob(env, DAILY, SLOT, f, send, [0, 0, 0]);
    expect(first).toBe('failed');
    expect(calls.length).toBe(3);
    expect(sent.length).toBe(1);
    expect(sent[0][0]).toContain('daily-close');
    const second = await startBoiOpsJob(env, DAILY, SLOT, f, send, [0, 0, 0]);
    expect(second).toBe('skipped');
    expect(calls.length).toBe(3);
    expect(sent.length).toBe(1);
  });

  it('a late second start for the same slot does nothing: one run per slot', async () => {
    const env = envWith();
    const { f, calls } = counting(204);
    await startBoiOpsJob(env, DAILY, SLOT, f, async () => {}, [0]);
    const late = await startBoiOpsJob(env, DAILY, '2026-12-25T13:47:00.000Z', f, async () => {}, [0]);
    expect(late).toBe('skipped');
    expect(calls.length).toBe(1);
  });

  it('the next day is a new slot and starts again', async () => {
    const env = envWith();
    const { f, calls } = counting(204);
    await startBoiOpsJob(env, DAILY, SLOT, f, async () => {}, [0]);
    await startBoiOpsJob(env, DAILY, '2026-12-26T13:17:00.000Z', f, async () => {}, [0]);
    expect(calls.length).toBe(2);
  });

  it('with alerts off a failed start is recorded and not mailed', async () => {
    const env = envWith({ ALERTS_ENABLED: 'false' });
    const { f } = counting(500);
    let mails = 0;
    expect(await startBoiOpsJob(env, DAILY, SLOT, f, async () => { mails++; }, [0])).toBe('failed');
    expect(mails).toBe(0);
  });

  it('the token never reaches a record or an alert', async () => {
    const env = envWith();
    const { f } = counting(500);
    const texts: string[] = [];
    await startBoiOpsJob(env, DAILY, SLOT, f, async (s, t) => { texts.push(s, t); }, [0]);
    const everything = [...env.BOI_SNAPSHOTS.m.values(), ...texts].join('\n');
    expect(everything).not.toContain(TOKEN);
  });

  it('an unknown cron does nothing', async () => {
    const env = envWith();
    const { f, calls } = counting(204);
    expect(await startBoiOpsJob(env, '5 4 * * *', SLOT, f, async () => {}, [0])).toBe('none');
    expect(calls.length).toBe(0);
  });
});
