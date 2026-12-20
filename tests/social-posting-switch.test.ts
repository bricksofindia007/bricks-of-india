// Social alerts and the posting hold. Posting is on when the weekly social workflow (social-automation.yml) is 'active' in GitHub.
// Any other state is a hold: no social alert is emailed. A failed read of that state leaves posting on, so the alert still fires.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { socialCauses, postingOnFromWorkflow } from '../scripts/lib/social-alerts.mjs';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const healthy = { conclusion: 'success', status: 'completed', ageH: 3, createdAt: '2026-12-14T03:40:00Z' };
const fresh = { neverRan: false, attemptAgeH: 3, successAgeH: 3 };
const failed = { conclusion: 'failure', status: 'completed', ageH: 5, createdAt: '2026-12-15T02:25:18Z' };
const cancelled = { conclusion: 'cancelled', status: 'completed', ageH: 5, createdAt: '2026-12-15T02:25:18Z' };

const disabled = postingOnFromWorkflow({ ok: true, state: 'disabled_manually' });
const active = postingOnFromWorkflow({ ok: true, state: 'active' });
const readFailed = postingOnFromWorkflow({ ok: false, error: 'HTTP 500' });

describe('the workflow state is the posting switch', () => {
  it('disabled_manually means posting is on hold', () => {
    expect(disabled).toBe(false);
  });
  it('active means posting is on', () => {
    expect(active).toBe(true);
  });
  it('a failed read means posting is on (the alert still fires)', () => {
    expect(readFailed).toBe(true);
  });
  it('a read with no state means posting is on', () => {
    expect(postingOnFromWorkflow({ ok: true })).toBe(true);
    expect(postingOnFromWorkflow(undefined)).toBe(true);
  });
});

describe('state disabled: no social cause is emailed', () => {
  it('a failed weekly run gives no cause', () => {
    expect(socialCauses({ postingOn: disabled, ig: fresh, yt: fresh, workflow: failed })).toEqual([]);
  });
  it('a cancelled weekly run gives no cause', () => {
    expect(socialCauses({ postingOn: disabled, ig: fresh, yt: fresh, workflow: cancelled })).toEqual([]);
  });
  it('a stale weekly run or channels that never posted give no cause', () => {
    const stale = { conclusion: 'success', status: 'completed', ageH: 400, createdAt: '2026-11-01T00:00:00Z' };
    expect(socialCauses({ postingOn: disabled, ig: { neverRan: true, attemptAgeH: null, successAgeH: null }, yt: null, workflow: stale })).toEqual([]);
  });
  it('a quiet channel gives no cause', () => {
    expect(socialCauses({ postingOn: disabled, ig: { neverRan: false, attemptAgeH: 3, successAgeH: 300 }, yt: fresh, workflow: healthy })).toEqual([]);
  });
});

describe('state active: a real failure still gives the alert', () => {
  it('a failed weekly run gives one cause, worded as failed', () => {
    const causes = socialCauses({ postingOn: active, ig: fresh, yt: fresh, workflow: failed });
    expect(causes.map((c) => c.key)).toEqual(['social-weekly-run']);
    expect(causes[0].subject).toContain('failed');
  });
  it('a cancelled weekly run gives one cause, worded as timed out', () => {
    const causes = socialCauses({ postingOn: active, ig: fresh, yt: fresh, workflow: cancelled });
    expect(causes.map((c) => c.key)).toEqual(['social-weekly-run']);
    expect(causes[0].subject).toContain('timed out');
  });
  it('a healthy week gives nothing', () => {
    expect(socialCauses({ postingOn: active, ig: fresh, yt: fresh, workflow: healthy })).toEqual([]);
  });
});

describe('the API read fails: the alert still fires', () => {
  it('a failed weekly run gives the alert when the state read failed', () => {
    const causes = socialCauses({ postingOn: readFailed, ig: fresh, yt: fresh, workflow: failed });
    expect(causes.map((c) => c.key)).toEqual(['social-weekly-run']);
  });
});

describe('facts without the field behave as before', () => {
  it('a failed weekly run still gives the alert when postingOn is not given', () => {
    expect(socialCauses({ ig: fresh, yt: fresh, workflow: failed }).map((c) => c.key)).toEqual(['social-weekly-run']);
  });
});

describe('wiring: the health check reads the workflow state; the repo variable is gone', () => {
  it('health-check.mjs reads the workflow state and sets postingOn from it', () => {
    const src = read('scripts/health-check.mjs');
    expect(src).toContain('async function readSocialPostingOn()');
    expect(src).toContain('/actions/workflows/${SOCIAL_WORKFLOW}');
    expect(src).toContain('social.postingOn = await readSocialPostingOn();');
    expect(src).not.toContain('SOCIAL_POSTING_ENABLED');
  });
  it('health-check.yml no longer passes a repo variable for the switch', () => {
    expect(read('.github/workflows/health-check.yml')).not.toContain('SOCIAL_POSTING_ENABLED');
  });
});
