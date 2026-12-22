import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = join(process.cwd(), 'scripts', 'private-job', 'start.sh');
const STOP = 'start: private code not readable; stopped';
const TOKEN = 'planted value with spaces';

function run(env: Record<string, string>) {
  const runner = mkdtempSync(join(tmpdir(), 'start-test-'));
  const res = spawnSync('bash', [SCRIPT, 'a'.repeat(40), 'scripts/store-age-check.mjs'], {
    env: { PATH: process.env.PATH ?? '', RUNNER_TEMP: runner, ...env },
    encoding: 'utf8',
  });
  return { res, runner };
}

describe('start file for the private job repository', () => {
  it('stops with the fixed line and no token when the token is not set', () => {
    const { res, runner } = run({});
    expect(res.status).toBe(1);
    expect(res.stdout.trim()).toBe(STOP);
    expect(readdirSync(runner)).toEqual([]);
  });

  it('fails closed when the repository cannot be read, writes nothing, and never prints the token', () => {
    const { res, runner } = run({
      BOI_JOBS_READ_TOKEN: TOKEN,
      BOI_JOBS_URL: join(tmpdir(), 'no-such-repository-start-test'),
    });
    expect(res.status).toBe(1);
    expect(res.stdout.trim()).toBe(STOP);
    expect(res.stdout + res.stderr).not.toContain(TOKEN);
    expect(readdirSync(runner)).toEqual([]);
  });

  it('keeps only the fixed line in its output, so no private text can appear in the public log', () => {
    const { res } = run({
      BOI_JOBS_READ_TOKEN: TOKEN,
      BOI_JOBS_URL: join(tmpdir(), 'no-such-repository-start-test'),
    });
    expect(res.stdout.split('\n').filter(Boolean)).toEqual([STOP]);
    expect(res.stderr).toBe('');
  });
});
