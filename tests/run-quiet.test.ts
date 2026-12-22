// ORDER 36 A1d: the quiet-run wrapper keeps source names, scores and keys out of the public output,
// still fails a failing command, and stores a copy with the key value replaced.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const WRAPPER = resolve(__dirname, '../scripts/ci/run-quiet.sh');
const SECRET = 'planted-test-key-9f3a7c21';
let storeDir: string;

function run(body: string, extraEnv: Record<string, string> = {}) {
  const r = spawnSync('bash', [WRAPPER, 'planted step'], {
    input: body,
    encoding: 'utf8',
    env: {
      ...process.env,
      QUIET_STORE_DIR: storeDir,
      PLANTED_API_KEY: SECRET,
      GITHUB_WORKFLOW: '',
      GITHUB_RUN_ID: '',
      QUIET_DETAIL: '',
      ...extraEnv,
    },
  });
  return { code: r.status, out: r.stdout + r.stderr };
}

const BODY_LEAKY = [
  'echo "source Jaiman Toys scored 91 with model gemini-planted"',
  'echo "key is $PLANTED_API_KEY"',
  'echo "::warning title=planted::check ran"',
].join('\n');

beforeEach(() => { storeDir = mkdtempSync(join(tmpdir(), 'quiet-test-')); });
afterEach(() => { rmSync(storeDir, { recursive: true, force: true }); });

describe('run-quiet wrapper (A1d)', () => {
  it('a planted source name, score and key never reach the public output on success', () => {
    const { code, out } = run(BODY_LEAKY);
    expect(code).toBe(0);
    expect(out).toContain('planted step: started');
    expect(out).toContain('planted step: finished');
    expect(out).not.toContain('Jaiman');
    expect(out).not.toContain('scored 91');
    expect(out).not.toContain('gemini-planted');
    expect(out).not.toContain(SECRET);
  });

  it('an annotation line passes through, with the key redacted', () => {
    const { out } = run('echo "::error title=x::key $PLANTED_API_KEY"');
    expect(out).toContain('::error title=x::key [PLANTED_API_KEY replaced]');
    expect(out).not.toContain(SECRET);
  });

  it('a failing command still fails the step with its own exit code', () => {
    const { code, out } = run('echo "source Jaiman Toys failed"\nexit 3');
    expect(code).toBe(3);
    expect(out).toContain('planted step: failed with exit code 3');
    expect(out).not.toContain('Jaiman');
  });

  it('a failure stores a copy with the key value replaced, and keeps the source name privately', () => {
    run(BODY_LEAKY + '\nexit 1');
    const files = readdirSync(storeDir);
    expect(files).toEqual(['planted-step.txt']);
    const stored = readFileSync(join(storeDir, 'planted-step.txt'), 'utf8');
    expect(stored).toContain('[PLANTED_API_KEY replaced]');
    expect(stored).not.toContain(SECRET);
    expect(stored).toContain('Jaiman');
  });

  it('a successful run stores nothing', () => {
    run(BODY_LEAKY);
    expect(readdirSync(storeDir)).toEqual([]);
  });

  it('a run started by hand with detail on stores a copy even when it passes', () => {
    run('echo ok', { QUIET_DETAIL: '1' });
    expect(readdirSync(storeDir)).toEqual(['planted-step.txt']);
  });
});
