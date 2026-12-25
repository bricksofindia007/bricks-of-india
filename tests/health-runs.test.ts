import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as lib from '../scripts/lib/health-runs.mjs';

type Job = { name: string; conclusion: string | null };
const L = lib as unknown as {
  lastRunWithJobs: (runs: unknown[], jobsOf: (id: number) => Promise<Job[]>) => Promise<{ run: { id: number; conclusion: string }; jobs: Job[] } | null>;
  pausedByGuard: (jobs: Job[]) => boolean;
  newsStaleMail: (a: { ageDays: number; paused: boolean | null }) => { subject: string; body: string };
  radarStaleMail: (a: { ageHours: number; paused: boolean | null }) => { subject: string; body: string };
  guardMailDue: (state: { radarGuardMailAt?: string; newsGuardMailAt?: string }, nowMs: number, key?: string) => boolean;
  pauseStateOf: (a: { workflow: string; repo: string; token?: string; fetchFn?: unknown; jobsOf?: (id: number) => Promise<Job[]> }) => Promise<boolean | null>;
  readGuardState: (p: string) => Record<string, unknown>;
  writeGuardState: (p: string, s: Record<string, unknown>) => void;
};

const runs = [
  { id: 3, conclusion: 'failure', head_branch: 'feature/x' },
  { id: 2, conclusion: 'skipped', head_branch: 'main' },
  { id: 1, conclusion: 'failure', head_branch: 'main' },
];
const jobsByRun: Record<number, Job[]> = {
  2: [{ name: 'quota-gate / gate', conclusion: 'skipped' }, { name: 'radar', conclusion: 'skipped' }],
  1: [{ name: 'quota-gate / gate', conclusion: 'success' }, { name: 'radar', conclusion: 'failure' }],
  4: [{ name: 'quota-gate / gate', conclusion: 'success' }, { name: 'radar', conclusion: 'skipped' }],
};
const jobsOf = async (id: number) => jobsByRun[id] ?? [];
const DAY = 24 * 3600 * 1000;
const NOW = Date.parse('2026-12-25T00:00:00Z');

describe('last run on main with a job that ran', () => {
  it('skips runs on other branches and runs where every job was skipped', async () => {
    const r = await L.lastRunWithJobs(runs, jobsOf);
    expect(r?.run.id).toBe(1);
    expect(r?.run.conclusion).toBe('failure');
  });
  it('a failed run on another branch alone is not counted', async () => {
    expect(await L.lastRunWithJobs([{ id: 3, conclusion: 'failure', head_branch: 'feature/x' }], jobsOf)).toBeNull();
  });
});

describe('cost-guard pause detection', () => {
  it('is true when the gate ran and the radar job was skipped', () => expect(L.pausedByGuard(jobsByRun[4])).toBe(true));
  it('is false when the radar job ran', () => expect(L.pausedByGuard(jobsByRun[1])).toBe(false));
});

describe('pause state read from GitHub', () => {
  const ok = (body: unknown) => async () => ({ ok: true, json: async () => body });
  const runsBody = { workflow_runs: [{ id: 4, conclusion: 'skipped', head_branch: 'main' }] };

  it('null when there is no token', async () => {
    expect(await L.pauseStateOf({ workflow: 'radar.yml', repo: 'o/r', token: '', fetchFn: ok(runsBody), jobsOf })).toBeNull();
  });
  it('null when GitHub answers with an error', async () => {
    const bad = async () => ({ ok: false, status: 500, json: async () => ({}) });
    expect(await L.pauseStateOf({ workflow: 'radar.yml', repo: 'o/r', token: 't', fetchFn: bad, jobsOf })).toBeNull();
  });
  it('null when the request throws', async () => {
    const boom = async () => { throw new Error('network'); };
    expect(await L.pauseStateOf({ workflow: 'radar.yml', repo: 'o/r', token: 't', fetchFn: boom, jobsOf })).toBeNull();
  });
  it('true when the guard paused the newest run', async () => {
    expect(await L.pauseStateOf({ workflow: 'radar.yml', repo: 'o/r', token: 't', fetchFn: ok(runsBody), jobsOf })).toBe(true);
  });
  it('false when the radar job ran', async () => {
    const body = { workflow_runs: [{ id: 1, conclusion: 'failure', head_branch: 'main' }] };
    expect(await L.pauseStateOf({ workflow: 'radar.yml', repo: 'o/r', token: 't', fetchFn: ok(body), jobsOf })).toBe(false);
  });
});

describe('news stale mail', () => {
  it('says the cost guard paused collection in the first line, with the newest item age', () => {
    const m = L.newsStaleMail({ ageDays: 9.25, paused: true });
    expect(m.body.split('\n')[0]).toBe('/news is late because the cost guard paused it. The newest item is 9.3 days old.');
  });
  it('says the reason is unknown when GitHub could not be read', () => {
    const m = L.newsStaleMail({ ageDays: 8, paused: null });
    expect(m.body.split('\n')[0]).toContain('The reason /news is late is unknown: GitHub could not be read.');
  });
});

describe('RADAR stale mail (check 3)', () => {
  it('first line names the cost guard with the age of the newest item', () => {
    const m = L.radarStaleMail({ ageHours: 30.46, paused: true });
    expect(m.body.split('\n')[0]).toBe('RADAR is late because the cost guard paused it. The newest item is 30.5 hours old.');
    expect(m.subject).toContain('cost guard');
  });
  it('says the reason is unknown when GitHub could not be read', () => {
    const m = L.radarStaleMail({ ageHours: 26, paused: null });
    expect(m.body.split('\n')[0]).toContain('The reason RADAR is late is unknown: GitHub could not be read.');
  });
  it('without a pause it is the plain stale line', () => {
    const m = L.radarStaleMail({ ageHours: 26, paused: false });
    expect(m.body.split('\n')[0]).toBe('RADAR is stale: the newest item is 26.0 hours old.');
  });
});

describe('the guard mail goes at most every 3 days', () => {
  it('is due when none was sent', () => expect(L.guardMailDue({}, NOW)).toBe(true));
  it('is not due one day after the last one', () => expect(L.guardMailDue({ radarGuardMailAt: new Date(NOW - DAY).toISOString() }, NOW)).toBe(false));
  it('is not due at two days and 23 hours', () => expect(L.guardMailDue({ radarGuardMailAt: new Date(NOW - 3 * DAY + 3600 * 1000).toISOString() }, NOW)).toBe(false));
  it('is due at three days', () => expect(L.guardMailDue({ radarGuardMailAt: new Date(NOW - 3 * DAY).toISOString() }, NOW)).toBe(true));
  it('is due when the stored time cannot be read', () => expect(L.guardMailDue({ radarGuardMailAt: 'not a date' }, NOW)).toBe(true));
  it('the news key is separate: a recent RADAR mail does not hold back the news mail', () => expect(L.guardMailDue({ radarGuardMailAt: new Date(NOW - DAY).toISOString() }, NOW, 'newsGuardMailAt')).toBe(true));
  it('the news key holds the news mail for three days', () => expect(L.guardMailDue({ newsGuardMailAt: new Date(NOW - DAY).toISOString() }, NOW, 'newsGuardMailAt')).toBe(false));
});

describe('state file', () => {
  it('round-trips the last-sent time, and a missing file is an empty state', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-state-'));
    const f = path.join(dir, 'state.json');
    expect(L.readGuardState(f)).toEqual({});
    L.writeGuardState(f, { radarGuardMailAt: '2026-12-25T00:00:00.000Z' });
    expect(L.readGuardState(f)).toEqual({ radarGuardMailAt: '2026-12-25T00:00:00.000Z' });
  });
});
