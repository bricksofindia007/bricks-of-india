// Social alerts and the social switch (posting on hold). While SOCIAL_POSTING_ENABLED is not '1' the weekly social run and the
// Instagram and YouTube channels send no social alert. When it is '1', a real failed or cancelled post still emails.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { socialCauses } from '../scripts/lib/social-alerts.mjs';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const healthy = { conclusion: 'success', status: 'completed', ageH: 3, createdAt: '2026-12-14T03:40:00Z' };
const fresh = { neverRan: false, attemptAgeH: 3, successAgeH: 3 };
const failed = { conclusion: 'failure', status: 'completed', ageH: 5, createdAt: '2026-12-15T02:25:18Z' };
const cancelled = { conclusion: 'cancelled', status: 'completed', ageH: 5, createdAt: '2026-12-15T02:25:18Z' };

describe('social switch off (posting on hold): nothing is emailed', () => {
  it('a failed weekly run is not emailed', () => {
    expect(socialCauses({ postingOn: false, ig: fresh, yt: fresh, workflow: failed })).toEqual([]);
  });
  it('a cancelled weekly run is not emailed', () => {
    expect(socialCauses({ postingOn: false, ig: fresh, yt: fresh, workflow: cancelled })).toEqual([]);
  });
  it('a stale weekly run or channels that have never posted are not emailed', () => {
    const stale = { conclusion: 'success', status: 'completed', ageH: 400, createdAt: '2026-11-01T00:00:00Z' };
    expect(socialCauses({ postingOn: false, ig: { neverRan: true, attemptAgeH: null, successAgeH: null }, yt: null, workflow: stale })).toEqual([]);
  });
  it('a quiet channel is not emailed', () => {
    expect(socialCauses({ postingOn: false, ig: { neverRan: false, attemptAgeH: 3, successAgeH: 300 }, yt: fresh, workflow: healthy })).toEqual([]);
  });
});

describe('social switch on: a real failure still emails', () => {
  it('a failed weekly run emails one cause, worded as failed', () => {
    const causes = socialCauses({ postingOn: true, ig: fresh, yt: fresh, workflow: failed });
    expect(causes.map((c) => c.key)).toEqual(['social-weekly-run']);
    expect(causes[0].subject).toContain('failed');
  });
  it('a cancelled weekly run emails one cause, worded as timed out', () => {
    const causes = socialCauses({ postingOn: true, ig: fresh, yt: fresh, workflow: cancelled });
    expect(causes.map((c) => c.key)).toEqual(['social-weekly-run']);
    expect(causes[0].subject).toContain('timed out');
  });
  it('a healthy week emails nothing', () => {
    expect(socialCauses({ postingOn: true, ig: fresh, yt: fresh, workflow: healthy })).toEqual([]);
  });
  it('a channel with no successful post for more than 192 hours emails the stopped cause', () => {
    const causes = socialCauses({ postingOn: true, ig: { neverRan: false, attemptAgeH: 3, successAgeH: 300 }, yt: fresh, workflow: healthy });
    expect(causes.map((c) => c.key)).toEqual(['social-posting-stopped']);
  });
});

describe('facts without the switch field behave as before', () => {
  it('a failed weekly run still emails when postingOn is not given', () => {
    expect(socialCauses({ ig: fresh, yt: fresh, workflow: failed }).map((c) => c.key)).toEqual(['social-weekly-run']);
  });
});

describe('wiring: the health check reads the switch and the workflow passes it', () => {
  it('health-check.mjs sets postingOn from SOCIAL_POSTING_ENABLED, default off', () => {
    const src = read('scripts/health-check.mjs');
    expect(src).toMatch(/const SOCIAL_POSTING_ON = process\.env\.SOCIAL_POSTING_ENABLED === '1';/);
    expect(src).toMatch(/const social = \{ ig: null, yt: null, workflow: null, postingOn: SOCIAL_POSTING_ON \};/);
  });
  it('health-check.yml passes the repo variable to the health check step', () => {
    expect(read('.github/workflows/health-check.yml')).toContain('SOCIAL_POSTING_ENABLED: ${{ vars.SOCIAL_POSTING_ENABLED }}');
  });
});
