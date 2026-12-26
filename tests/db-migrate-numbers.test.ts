// Data-file numbers: a number that is neither an issue nor a pull request of this repository is refused before anything
// is applied (test part); a comment that cannot be written is a warning and does not turn the run red.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkNumbers } from '../scripts/ci/issue-numbers.mjs';

const repo = 'bricksofindia007/bricks-of-india';
const fake = (statuses: Record<number, number | Error>) => async (url: RequestInfo | URL) => {
  const n = Number(String(url).split('/').pop());
  const v = statuses[n] ?? 200;
  if (v instanceof Error) throw v;
  return { status: v } as Response;
};

describe('checkNumbers', () => {
  it('accepts an issue or a pull request of this repository', async () => {
    const r = await checkNumbers([1264, 1265], { repo, token: 't', fetchFn: fake({}) });
    expect(r.refused).toEqual([]);
  });
  it('refuses a number that is neither an issue nor a pull request', async () => {
    const r = await checkNumbers([1265, 99999], { repo, token: 't', fetchFn: fake({ 99999: 404 }) });
    expect(r.refused).toEqual([{ number: 99999, reason: 'neither an issue nor a pull request of this repository' }]);
  });
  it('fails closed when the check cannot be made', async () => {
    const r = await checkNumbers([1265], { repo, token: 't', fetchFn: fake({ 1265: new Error('offline') }) });
    expect(r.refused).toEqual([{ number: 1265, reason: 'could not check (offline)' }]);
    const r2 = await checkNumbers([1265], { repo, token: 't', fetchFn: fake({ 1265: 503 }) });
    expect(r2.refused[0].reason).toBe('could not check (HTTP 503)');
  });
  it('reads each number once', async () => {
    let calls = 0;
    await checkNumbers([1, 1, 2], { repo, token: 't', fetchFn: async (_url: RequestInfo | URL) => { calls++; return new Response(null, { status: 200 }); } });
    expect(calls).toBe(2);
  });
});

describe('the workflow', () => {
  const wf = readFileSync('.github/workflows/db-migrate.yml', 'utf8');
  it('passes the job token to the test part only', () => {
    const staging = wf.slice(wf.indexOf('  staging:'), wf.indexOf('  production:'));
    const production = wf.slice(wf.indexOf('  production:'));
    expect(staging).toContain('GH_TOKEN: ${{ github.token }}');
    expect(production).not.toContain('GH_TOKEN');
  });
  it('a failed comment is a warning and the loop goes on to the next number', () => {
    expect(wf).toContain('|| echo "::warning::could not write the evidence comment to #$n');
  });
});
