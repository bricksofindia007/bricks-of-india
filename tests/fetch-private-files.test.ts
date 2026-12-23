import { describe, it, expect } from 'vitest';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, existsSync, readFileSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = join(process.cwd(), 'scripts', 'private-job', 'start.sh');
const STOP = 'start: private code not readable; stopped';
const TOKEN = 'planted value with spaces';
const GOOD_PIN = 'b'.repeat(40);

function fetch(env: Record<string, string>, args: string[]) {
  const runner = mkdtempSync(join(tmpdir(), 'fetch-test-'));
  const res = spawnSync('bash', [SCRIPT, '--fetch', ...args], {
    env: { PATH: process.env.PATH ?? '', RUNNER_TEMP: runner, ...env } as unknown as NodeJS.ProcessEnv,
    encoding: 'utf8',
  });
  return { res, out: join(runner, 'boi-jobs-files'), runner };
}

function makeLocalJobRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'job-files-'));
  mkdirSync(join(dir, 'config'), { recursive: true });
  writeFileSync(join(dir, 'config', 'sources.json'), '{"tier_1_editorial":[{"name":"Example"}]}');
  writeFileSync(join(dir, 'config', 'other.json'), '{"not":"fetched"}');
  const git = (args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' });
  git(['init', '-q', '-b', 'main']);
  git(['add', '.']);
  git(['commit', '-q', '-m', 'files']);
  return dir;
}

describe('start file, fetch mode', () => {
  it('stops with the fixed line when the token is not set', () => {
    const { res, out } = fetch({}, [GOOD_PIN, 'config/sources.json']);
    expect(res.status).toBe(1);
    expect(res.stdout.trim()).toBe(STOP);
    expect(existsSync(out)).toBe(false);
  });

  it('refuses a missing file list and a bad pin before any fetch', () => {
    const repo = makeLocalJobRepo();
    const env = { BOI_JOBS_READ_TOKEN: TOKEN, BOI_JOBS_URL: repo };
    expect(fetch(env, [GOOD_PIN]).res.stdout.trim()).toBe(STOP);
    expect(fetch(env, ['main', 'config/sources.json']).res.stdout.trim()).toBe(STOP);
    expect(fetch(env, ['A'.repeat(40), 'config/sources.json']).res.status).toBe(1);
  });

  it('refuses absolute paths and paths with .. without reading anything', () => {
    const repo = makeLocalJobRepo();
    const env = { BOI_JOBS_READ_TOKEN: TOKEN, BOI_JOBS_URL: repo };
    for (const bad of ['/etc/passwd', '../x', 'config/../../x']) {
      const { res, out } = fetch(env, [GOOD_PIN, bad]);
      expect(res.status).toBe(1);
      expect(res.stdout.trim()).toBe(STOP);
      expect(existsSync(out)).toBe(false);
    }
  });

  it('fails closed when the repository cannot be read; prints only the fixed line and never the token', () => {
    const { res, out, runner } = fetch(
      { BOI_JOBS_READ_TOKEN: TOKEN, BOI_JOBS_URL: join(tmpdir(), 'no-such-repository-fetch-test') },
      [GOOD_PIN, 'config/sources.json'],
    );
    expect(res.status).toBe(1);
    expect(res.stdout.split('\n').filter(Boolean)).toEqual([STOP]);
    expect(res.stdout + res.stderr).not.toContain(TOKEN);
    expect(existsSync(out)).toBe(false);
    expect(readdirSync(runner)).toEqual([]);
  });

  it('fails closed when a listed file is missing from the pinned commit, and keeps nothing', () => {
    const repo = makeLocalJobRepo();
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim();
    const { res, out } = fetch({ BOI_JOBS_READ_TOKEN: TOKEN, BOI_JOBS_URL: repo }, [sha, 'config/missing.json']);
    expect(res.status).toBe(1);
    expect(res.stdout.trim()).toBe(STOP);
    expect(existsSync(out)).toBe(false);
  });

  it('copies only the listed files, keeps their paths, prints nothing, and leaves no token behind', () => {
    const repo = makeLocalJobRepo();
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim();
    const { res, out, runner } = fetch({ BOI_JOBS_READ_TOKEN: TOKEN, BOI_JOBS_URL: repo }, [sha, 'config/sources.json']);
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('');
    expect(res.stderr).toBe('');
    expect(readFileSync(join(out, 'config', 'sources.json'), 'utf8')).toContain('Example');
    expect(existsSync(join(out, 'config', 'other.json'))).toBe(false);
    expect(readdirSync(runner).filter((n) => n.startsWith('boi-jobs.'))).toEqual([]);
  });
});
