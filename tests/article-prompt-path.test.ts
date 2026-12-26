import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'article-prompt-'));

function run(env: Record<string, string>) {
  return spawnSync('python', ['-c', 'from article_prompt import load_prompt; print(repr(load_prompt()))'], {
    cwd: join(process.cwd(), 'scripts/video'),
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', BOI_ARTICLE_PROMPT_PATH: '', ...env } as unknown as NodeJS.ProcessEnv,
    encoding: 'utf8',
  });
}

describe('article judge prompt path', () => {
  it('unset stops the job with a fixed line (no built-in text)', () => {
    const res = run({});
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('BOI_ARTICLE_PROMPT_PATH is not set: the private article judge text is needed; stopped');
    expect(res.stdout).toBe('');
  });

  it('a readable file gives its text', () => {
    const p = join(dir, 'prompt.txt');
    writeFileSync(p, 'PRIVATE TEXT', 'utf8');
    const res = run({ BOI_ARTICLE_PROMPT_PATH: p });
    expect(res.stdout.trim()).toBe(`'PRIVATE TEXT'`);
  });

  it('an empty file stops the job with a fixed line', () => {
    const p = join(dir, 'empty.txt');
    writeFileSync(p, '  \n', 'utf8');
    const res = run({ BOI_ARTICLE_PROMPT_PATH: p });
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('BOI_ARTICLE_PROMPT_PATH file is empty; stopped');
    expect(res.stdout).toBe('');
  });
});
