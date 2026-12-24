import { describe, it, expect } from 'vitest';
import { lastRunWithJobs, pausedByGuard, newsStaleMail } from '../scripts/lib/health-runs.mjs';

const runs = [
  { id: 3, conclusion: 'failure', head_branch: 'feature/x' },   // another branch: never counted
  { id: 2, conclusion: 'skipped', head_branch: 'main' },        // main, but every job was skipped
  { id: 1, conclusion: 'failure', head_branch: 'main' },        // main, a job ran and failed
];
const jobsByRun: Record<number, { name: string; conclusion: string | null }[]> = {
  2: [{ name: 'quota-gate / gate', conclusion: 'skipped' }, { name: 'radar', conclusion: 'skipped' }],
  4: [{ name: 'quota-gate / gate', conclusion: 'success' }, { name: 'radar', conclusion: 'skipped' }],
  1: [{ name: 'quota-gate / gate', conclusion: 'success' }, { name: 'radar', conclusion: 'failure' }],
};
const jobsOf = async (id: number) => jobsByRun[id] ?? [];

describe('last run on main with a job that ran', () => {
  it('skips runs on other branches and runs where every job was skipped', async () => {
    const r = await lastRunWithJobs(runs, jobsOf);
    expect(r?.run.id).toBe(1);
    expect(r?.run.conclusion).toBe('failure');
  });

  it('a failed run on another branch alone is not counted', async () => {
    const r = await lastRunWithJobs([{ id: 3, conclusion: 'failure', head_branch: 'feature/x' }], jobsOf);
    expect(r).toBeNull();
  });
});

describe('cost-guard pause detection', () => {
  it('is true when the gate ran and the radar job was skipped', () => {
    expect(pausedByGuard(jobsByRun[4])).toBe(true);
  });
  it('is false when the radar job ran', () => {
    expect(pausedByGuard(jobsByRun[1])).toBe(false);
  });
});

describe('news stale mail', () => {
  it('says the cost guard paused collection in the first line, with the newest item age', () => {
    const m = newsStaleMail({ ageDays: 9.25, paused: true });
    expect(m.body.split('\n')[0]).toBe('News collection is late because the cost guard paused it. The newest item is 9.3 days old.');
  });
  it('without a pause it says it is stale, with the age', () => {
    const m = newsStaleMail({ ageDays: 8, paused: false });
    expect(m.body.split('\n')[0]).toBe('/news is stale: the newest item is 8.0 days old.');
    expect(m.subject).toContain('/news stale');
  });
});
