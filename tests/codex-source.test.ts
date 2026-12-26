import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const LIB = path.resolve(__dirname, '../scripts/lib');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-source-'));
const write = (name: string, text: string) => { const p = path.join(dir, name); fs.writeFileSync(p, text, 'utf8'); return p; };

function run(env: Record<string, string>) {
  const code = `import sys; sys.path.insert(0, ${JSON.stringify(LIB)}); from codex_source import load_text; print(load_text('BOI_TEST_CODEX'), end='')`;
  const childEnv = { ...process.env, ...env } as unknown as NodeJS.ProcessEnv;
  if (!Object.keys(env).includes('BOI_TEST_CODEX')) delete childEnv.BOI_TEST_CODEX;
  return spawnSync('python', ['-c', code], { encoding: 'utf8', env: childEnv });
}

describe('a drafting file is read only from the path named in the environment; unset stops the job', () => {
  it('an unset variable stops the job; no public file is read', () => {
    const r = run({});
    expect(r.status).not.toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('BOI_TEST_CODEX is not set; the job stops');
  });

  it('reads the file the variable names when it is set', () => {
    const p = write('private.md', 'private text');
    const r = run({ BOI_TEST_CODEX: p });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('private text');
  });

  it('a variable that names a missing file stops the job', () => {
    const r = run({ BOI_TEST_CODEX: path.join(dir, 'nowhere.md') });
    expect(r.status).not.toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('cannot be read; stopped');
  });

  it('a variable that names an empty file stops the job', () => {
    const p = write('empty.md', '  \n');
    const r = run({ BOI_TEST_CODEX: p });
    expect(r.status).not.toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('is empty; stopped');
  });
});
