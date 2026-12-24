import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(__dirname, '..');

function run(code: string, env: Record<string, string>) {
  const childEnv = { ...process.env, ...env };
  for (const k of ['BOI_QUIET_PANIC_PERSONA_PATH', 'BOI_SOCIAL_SCOPE_PATH', 'BOI_SOCIAL_DISCLAIMER_PATH']) {
    if (!(k in env)) delete childEnv[k];
  }
  return spawnSync('python', ['-c', code], { encoding: 'utf8', env: childEnv, cwd: ROOT });
}

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rules-text-'));

describe('private rule texts reach the caption and quiet-panic code', () => {
  it('caption scope note and disclaimer come from their private files when the paths are set', () => {
    const d = dir();
    const scope = path.join(d, 'scope.txt');
    const disc = path.join(d, 'disc.txt');
    fs.writeFileSync(scope, 'PRIVATE SCOPE', 'utf8');
    fs.writeFileSync(disc, 'PRIVATE DISCLAIMER', 'utf8');
    const code = "import sys; sys.path.insert(0,'social-automation'); import caption_writer as c; print(c.CAPTION_SCOPE_NOTE + '|' + c.DISCLAIMER)";
    const r = run(code, { BOI_SOCIAL_SCOPE_PATH: scope, BOI_SOCIAL_DISCLAIMER_PATH: disc });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('PRIVATE SCOPE|PRIVATE DISCLAIMER');
  });

  it('caption rule texts keep the public text when the paths are not set', () => {
    const code = "import sys; sys.path.insert(0,'social-automation'); import caption_writer as c; print('public' if 'Do not' in c.CAPTION_SCOPE_NOTE and 'Please do not ask' in c.DISCLAIMER else 'changed')";
    const r = run(code, {});
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('public');
  });

  it('a set path that is missing stops the caption module', () => {
    const code = "import sys; sys.path.insert(0,'social-automation'); import caption_writer";
    const r = run(code, { BOI_SOCIAL_SCOPE_PATH: path.join(dir(), 'missing.txt') });
    expect(r.status).not.toBe(0);
  });

  it('the quiet-panic persona rules come from the private file when the path is set', () => {
    const d = dir();
    const persona = path.join(d, 'persona.txt');
    fs.writeFileSync(persona, 'PRIVATE PERSONA', 'utf8');
    const code = "import sys; sys.path.insert(0,'scripts/video'); import quiet_panic_script_gen as q; print(q.PERSONA_RULES)";
    const r = run(code, { BOI_QUIET_PANIC_PERSONA_PATH: persona });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('PRIVATE PERSONA');
  });
});
