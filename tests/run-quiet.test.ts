// The quiet-run wrapper keeps source names, scores and keys out of the public output, still fails a failing
// command, keeps a redacted copy of failing output for the store step, and never keeps add-mask lines.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const WRAPPER = resolve(__dirname, '../scripts/ci/run-quiet.sh');
const STORE = resolve(__dirname, '../scripts/ci/run-quiet-store.sh');
const SECRET = 'planted value with spaces';
let runnerTemp: string;

function run(body: string, extraEnv: Record<string, string> = {}) {
  const r = spawnSync('bash', [WRAPPER, 'planted step'], {
    input: body,
    encoding: 'utf8',
    env: {
      ...process.env,
      RUNNER_TEMP: runnerTemp,
      PLANTED_API_KEY: SECRET,
      QUIET_DETAIL: '',
      ...extraEnv,
    },
  });
  return { code: r.status, out: r.stdout + r.stderr };
}

const DETAIL = join('run-quiet-detail', 'planted-step.txt');
const BODY_LEAKY = [
  'echo "source Jaiman Toys scored 91 with model gemini-planted"',
  'echo "key is $PLANTED_API_KEY"',
  'echo "::warning title=planted::held Jaiman Toys"',
  'echo "::add-mask::abc-planted-mask"',
].join('\n');

beforeEach(() => { runnerTemp = mkdtempSync(join(tmpdir(), 'quiet-test-')); });
afterEach(() => { rmSync(runnerTemp, { recursive: true, force: true }); });

describe('run-quiet wrapper', () => {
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

  it('an annotation line prints only the step name and "see the private detail"', () => {
    const { out } = run('echo "::error title=x::held Jaiman Toys $PLANTED_API_KEY"');
    expect(out).toContain('planted step: see the private detail');
    expect(out).not.toContain('Jaiman');
    expect(out).not.toContain(SECRET);
  });

  it('an add-mask line passes through unchanged', () => {
    const { out } = run('echo "::add-mask::abc-planted-mask"');
    expect(out).toContain('::add-mask::abc-planted-mask');
  });

  it('a failing command still fails the step with its own exit code', () => {
    const { code, out } = run('echo "source Jaiman Toys failed"\nexit 3');
    expect(code).toBe(3);
    expect(out).toContain('planted step: failed with exit code 3');
    expect(out).not.toContain('Jaiman');
  });

  it('a failure keeps a redacted copy in the detail folder, with the key replaced and the add-mask line removed', () => {
    run(BODY_LEAKY + '\nexit 1');
    expect(existsSync(join(runnerTemp, DETAIL))).toBe(true);
    const stored = readFileSync(join(runnerTemp, DETAIL), 'utf8');
    expect(stored).toContain('[PLANTED_API_KEY replaced]');
    expect(stored).not.toContain(SECRET);
    expect(stored).toContain('Jaiman');
    expect(stored).not.toContain('::add-mask::');
  });

  it('a successful run keeps nothing', () => {
    run(BODY_LEAKY);
    expect(existsSync(join(runnerTemp, 'run-quiet-detail'))).toBe(false);
  });

  it('a run started by hand with detail on keeps a copy even when it passes', () => {
    run('echo ok', { QUIET_DETAIL: '1' });
    expect(readdirSync(join(runnerTemp, 'run-quiet-detail'))).toEqual(['planted-step.txt']);
  });
});

describe('run-quiet store step', () => {
  it('prints nothing when there is no detail', () => {
    const r = spawnSync('bash', [STORE], { encoding: 'utf8', env: { ...process.env, RUNNER_TEMP: runnerTemp, BOI_OPS_TOKEN: '' } });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('no detail to store');
  });

  it('without the token, says nothing is stored and prints no detail', () => {
    run(BODY_LEAKY + '\nexit 1');
    const r = spawnSync('bash', [STORE], { encoding: 'utf8', env: { ...process.env, RUNNER_TEMP: runnerTemp, BOI_OPS_TOKEN: '' } });
    expect(r.status).toBe(0);
    expect(r.stdout + r.stderr).toContain('not set');
    expect(r.stdout + r.stderr).not.toContain('Jaiman');
    expect(r.stdout + r.stderr).not.toContain(SECRET);
  });
});
