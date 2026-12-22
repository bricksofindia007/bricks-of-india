// The email-guard workflow's scope step decides whether the review schema check runs on a push to main. A push runs it only
// when the pushed change touches a file that check covers (the same filter a pull request uses). If git cannot list the
// pushed change, the check runs. These tests run the real script from ci.yml in a throwaway git repository.
import { describe, it, expect } from 'vitest';
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

const root = join(__dirname, '..');
const ci = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8');
const BASH = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';

/** The run script of the scope job's step with id `s`, with the 10-space indent removed. */
function scopeScript(): string {
  const start = ci.indexOf('      - id: s\n');
  const runAt = ci.indexOf('        run: |\n', start);
  const end = ci.indexOf('\n  verify-no-email-in-client-bundle:', runAt);
  const body = ci.slice(runAt + '        run: |\n'.length, end);
  return body.split('\n').map((l) => l.replace(/^ {10}/, '')).join('\n');
}

function git(dir: string, args: string[]) {
  const r = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
}

/** Runs the scope script for a push. Returns the schema output. */
function decideSchema(dir: string): string {
  const out = join(dir, 'github_output');
  writeFileSync(out, '');
  const script = join(dir, 'scope.sh');
  writeFileSync(script, scopeScript());
  const r = spawnSync(BASH, ['-e', script], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, EVENT: 'push', HEAD_REF: '', BASE: '', SUBJECT: 'test', GITHUB_OUTPUT: out },
  });
  if (r.status !== 0) throw new Error(`scope script failed: ${r.stderr}\n${r.stdout}`);
  const m = readFileSync(out, 'utf8').match(/^schema=(\w+)$/m);
  if (!m) throw new Error('no schema output');
  return m[1];
}

function repoWithTwoCommits(second: (dir: string) => void): string {
  const dir = mkdtempSync(join(tmpdir(), 'ci-schema-filter-'));
  git(dir, ['init', '-q']);
  git(dir, ['config', 'user.email', 'test@example.invalid']);
  git(dir, ['config', 'user.name', 'test']);
  mkdirSync(join(dir, 'docs'), { recursive: true });
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  writeFileSync(join(dir, 'docs/readme.md'), 'a\n');
  writeFileSync(join(dir, 'scripts/check-review-schema-integrity.ts'), 'a\n');
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'first']);
  second(dir);
  git(dir, ['add', '-A']);
  git(dir, ['commit', '-q', '-m', 'second']);
  return dir;
}

describe('ci.yml scope: review schema check on a push to main', () => {
  it('the scope script is found in ci.yml', () => {
    expect(scopeScript()).toContain('SCHEMA_RE=');
  });

  it('a push that changes only docs skips the schema check', () => {
    const dir = repoWithTwoCommits((d) => writeFileSync(join(d, 'docs/readme.md'), 'b\n'));
    try { expect(decideSchema(dir)).toBe('false'); } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('a push that changes a covered file runs the schema check', () => {
    const dir = repoWithTwoCommits((d) => writeFileSync(join(d, 'scripts/check-review-schema-integrity.ts'), 'b\n'));
    try { expect(decideSchema(dir)).toBe('true'); } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('if git cannot list the pushed change (no previous commit), the schema check runs (G14)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ci-schema-filter-'));
    try {
      git(dir, ['init', '-q']);
      git(dir, ['config', 'user.email', 'test@example.invalid']);
      git(dir, ['config', 'user.name', 'test']);
      writeFileSync(join(dir, 'readme.md'), 'a\n');
      git(dir, ['add', '-A']);
      git(dir, ['commit', '-q', '-m', 'only']);
      expect(decideSchema(dir)).toBe('true');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
