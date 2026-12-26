import { describe, it, expect } from 'vitest';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, writeFileSync, existsSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = join(process.cwd(), 'scripts', 'private-job', 'start.sh');
const STOP = 'start: private code not readable; stopped';
const TOKEN = 'planted value with spaces';
const GOOD_PIN = 'a'.repeat(40);

function run(env: Record<string, string>, pin = GOOD_PIN, entry = 'scripts/store-age-check.mjs') {
  const runner = mkdtempSync(join(tmpdir(), 'start-test-'));
  const childEnv = { PATH: process.env.PATH ?? '', RUNNER_TEMP: runner, ...env } as unknown as NodeJS.ProcessEnv;
  const res = spawnSync('bash', [SCRIPT, pin, entry], { env: childEnv, encoding: 'utf8' as const });
  return { res, runner };
}

function makeLocalJobRepo(): { dir: string; sha: string } {
  const dir = mkdtempSync(join(tmpdir(), 'job-repo-'));
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  // The entry file records whether the token was visible to it, and writes nothing else.
  writeFileSync(join(dir, 'scripts', 'store-age-check.mjs'),
    "import { writeFileSync } from 'node:fs';\n" +
    "writeFileSync(process.env.MARKER_FILE, process.env.BOI_JOBS_READ_TOKEN ? 'token-visible' : 'token-hidden');\n");
  const git = (args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' });
  git(['init', '-q', '-b', 'main']);
  git(['add', '.']);
  git(['commit', '-q', '-m', 'job']);
  return { dir, sha: git(['rev-parse', 'HEAD']).trim() };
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

  it('refuses a pinned commit that is not a full 40-character id, before any fetch', () => {
    for (const pin of ['main', 'a'.repeat(39), 'a'.repeat(41), 'A'.repeat(40), `${'a'.repeat(39)}g`, '']) {
      const { res, runner } = run({ BOI_JOBS_READ_TOKEN: TOKEN, BOI_JOBS_URL: join(tmpdir(), 'no-such-repo-pin') }, pin);
      expect(res.status).toBe(1);
      expect(res.stdout.trim()).toBe(STOP);
      expect(readdirSync(runner)).toEqual([]);
    }
  });

  it('removes the token from the environment before the entry file runs', () => {
    const job = makeLocalJobRepo();
    const marker = join(mkdtempSync(join(tmpdir(), 'marker-')), 'seen.txt');
    const { res } = run({
      BOI_JOBS_READ_TOKEN: TOKEN,
      BOI_JOBS_URL: job.dir,
      MARKER_FILE: marker,
    }, job.sha);
    expect(res.status).toBe(0);
    expect(readFileSync(marker, 'utf8')).toBe('token-hidden');
  });

  it('success path: fetches the pinned commit from a local repository and runs the entry file', () => {
    const job = makeLocalJobRepo();
    const marker = join(mkdtempSync(join(tmpdir(), 'marker-')), 'ran.txt');
    const { res, runner } = run({
      BOI_JOBS_READ_TOKEN: TOKEN,
      BOI_JOBS_URL: job.dir,
      MARKER_FILE: marker,
    }, job.sha);
    expect(res.status).toBe(0);
    expect(existsSync(marker)).toBe(true);
    // Nothing from the job's output or the token reaches the start file's own output.
    expect(res.stdout + res.stderr).not.toContain(TOKEN);
    // The temporary folder is kept for the run only; the workspace gets nothing.
    expect(readdirSync(runner).length).toBe(1);
  });
});
