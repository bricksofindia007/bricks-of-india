import { describe, it, expect, vi, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { alertMayGoOut } from '../scripts/lib/alert-scope.mjs';
import { sendAlert } from '../scripts/lib/alert.mjs';
import { visitorStoreName } from '../scripts/lib/store-display.mjs';
import { approvedPolicy } from '../scripts/lib/approved-policy.mjs';
import { explainHold } from '../scripts/lib/pre-write-stop.mjs';
import fs from 'node:fs';
import path from 'node:path';

const baselines = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'scripts/lib/store-baselines.json'), 'utf8'));
// Today's real case: the held lego.in run 51233405308 (23 Dec), its robots and agents hashes as printed in its log.
const TODAY_ROBOTS = '963b105c559a';
const TODAY_AGENTS = '9ade98c43cda';
const TODAY_HOLD = '494/961 (51.4%) changed price or stock > 25%';

afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('alerts go out only from main', () => {
  it('a run from main may send; a run from a test branch may not; a local run keeps today\'s behaviour', () => {
    expect(alertMayGoOut({ GITHUB_REF: 'refs/heads/main' } as unknown as NodeJS.ProcessEnv)).toBe(true);
    expect(alertMayGoOut({ GITHUB_REF: 'refs/heads/t1/store-age-wrongpin' } as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(alertMayGoOut({} as unknown as NodeJS.ProcessEnv)).toBe(true);
  });

  it('sendAlert sends nothing from the wrong-pin branch run of today', async () => {
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    vi.stubEnv('RESEND_API_KEY', 'test-key');
    vi.stubEnv('BRIEF_EMAIL', 'owner@example.com');
    vi.stubEnv('GITHUB_REF', 'refs/heads/t1/store-age-wrongpin');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await sendAlert('[BOI] test', 'body');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sendAlert still sends from main', async () => {
    vi.stubEnv('GITHUB_ACTIONS', 'true');
    vi.stubEnv('RESEND_API_KEY', 'test-key');
    vi.stubEnv('BRIEF_EMAIL', 'owner@example.com');
    vi.stubEnv('GITHUB_REF', 'refs/heads/main');
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: 'x' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await sendAlert('[BOI] test', 'body');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('the failure-mail script exits without sending from a branch run (the wrong-pin case)', () => {
    const res = spawnSync('node', ['scripts/workflow-failure-notify.mjs'], {
      cwd: process.cwd(),
      env: { ...process.env, RESEND_API_KEY: 'test-key', GITHUB_REF: 'refs/heads/t1/store-age-wrongpin', STEP_OUTCOMES: '{"Newest price per store must be under 36 hours old":"failure"}', WORKFLOW_NAME: 'store-age-daily' } as NodeJS.ProcessEnv,
      encoding: 'utf8',
    });
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('not sent: this run is not from main');
  });
});

describe('the price-pause mail names the shop as visitors know it', () => {
  it('shows LEGO.in for the store id mybrickhouse, and never the id', () => {
    expect(visitorStoreName('mybrickhouse', 'MyBrickHouse')).toBe('LEGO.in');
    const held = explainHold(visitorStoreName('mybrickhouse', 'MyBrickHouse'), [TODAY_HOLD], 'lego.in');
    expect(held.subject + held.cause + held.action).toContain('LEGO.in');
    expect(held.subject + held.cause + held.action).not.toMatch(/mybrickhouse/i);
  });

  it('falls back to the stored name for a store with no visitor name', () => {
    expect(visitorStoreName('unknown-store', 'Some Shop')).toBe('Some Shop');
  });
});

describe('the policy line compares the approved fingerprints', () => {
  it('the approved lego.in hashes are the ones printed in today\'s run', () => {
    const p = approvedPolicy(baselines, 'mybrickhouse');
    expect(p.robots_sha256.startsWith(TODAY_ROBOTS)).toBe(true);
    expect(p.agents_sha256.startsWith(TODAY_AGENTS)).toBe(true);
  });

  it('an unknown store has no approved values, so the line can not say "unchanged" by accident', () => {
    expect(approvedPolicy(baselines, 'no-such-store')).toEqual({ robots_sha256: null, agents_sha256: null });
  });
});
