import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(__dirname, '..');
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rules-text-'));

// Loads through the shared loader only (no third-party imports), so the test runs in CI without Python packages.
function loadWith(module: string, env: string, value: string | undefined) {
  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  delete childEnv[env];
  if (value !== undefined) childEnv[env] = value;
  const code = `import sys; sys.path.insert(0, ${JSON.stringify(module)}); from private_values import load_text; print(load_text(${JSON.stringify(env)}), end='')`;
  return spawnSync('python', ['-c', code], { encoding: 'utf8', env: childEnv, cwd: ROOT });
}

describe('shared loader reads a private rule text only from the path that is set; unset stops the job', () => {
  it('reads the private file for the caption scope note path', () => {
    const f = path.join(dir(), 'scope.txt');
    fs.writeFileSync(f, 'PRIVATE SCOPE', 'utf8');
    const r = loadWith('social-automation', 'BOI_SOCIAL_SCOPE_PATH', f);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toBe('PRIVATE SCOPE');
  });

  it('stops when the path is not set (no public text is used)', () => {
    const r = loadWith('social-automation', 'BOI_SOCIAL_DISCLAIMER_PATH', undefined);
    expect(r.status).not.toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toContain('BOI_SOCIAL_DISCLAIMER_PATH is not set; the job stops');
  });

  it('stops when a set path cannot be read', () => {
    const r = loadWith('scripts/video', 'BOI_QUIET_PANIC_PERSONA_PATH', path.join(dir(), 'missing.txt'));
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('BOI_QUIET_PANIC_PERSONA_PATH is set but its file cannot be read; stopped');
  });
});

describe('the rule texts are wired to their private paths, and the public copies are gone', () => {
  const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

  it('caption scope note and disclaimer use their private paths', () => {
    const src = read('social-automation/caption_writer.py');
    expect(src).toContain("CAPTION_SCOPE_NOTE = _load_text_cw('BOI_SOCIAL_SCOPE_PATH')");
    expect(src).toContain("DISCLAIMER = _load_text_cw('BOI_SOCIAL_DISCLAIMER_PATH')");
    expect(src).not.toContain('_PUBLIC');
  });

  it('quiet-panic persona rules use their private path', () => {
    const src = read('scripts/video/quiet_panic_script_gen.py');
    expect(src).toContain("PERSONA_RULES = _load_text_qp('BOI_QUIET_PANIC_PERSONA_PATH')");
    expect(src).not.toContain('_PUBLIC');
    expect(src).not.toContain('BOI_Codex_v2_qp_');
  });

  it('the video prompt has no public copy left in the code', () => {
    const src = read('scripts/video/prompts.py');
    expect(src).toContain("SYSTEM_PROMPT = _load_text_pv('BOI_VIDEO_PROMPT_PATH')");
    expect(src).not.toContain('_PUBLIC');
  });
});
