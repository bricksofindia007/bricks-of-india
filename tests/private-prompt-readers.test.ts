import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path, { join } from 'node:path';

const ROOT = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'prompt-readers-'));
// Two reader modules import python-dotenv at load time; the CI runner does not install it. These checks are about the
// prompt paths, so a stand-in module that loads nothing is put first on the path for the Python runs.
const stubDir = join(dir, 'stubs');
mkdirSync(stubDir, { recursive: true });
writeFileSync(join(stubDir, 'dotenv.py'), 'def load_dotenv(*args, **kwargs):\n    return False\n', 'utf8');

function py(cwd: string, code: string, env: Record<string, string>) {
  return spawnSync('python', ['-c', code], {
    cwd: join(ROOT, cwd),
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONPATH: [stubDir, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter), ...env },
    encoding: 'utf8',
  });
}

function fileWith(name: string, text: string): string {
  const p = join(dir, name);
  writeFileSync(p, text, 'utf8');
  return p;
}

const readers = [
  { cwd: 'scripts/video', mod: 'prompts', attr: 'SYSTEM_PROMPT', env: 'BOI_VIDEO_PROMPT_PATH', starts: 'You write video scripts' },
  { cwd: 'scripts/video', mod: 'quiet_panic_script_gen', attr: 'SYSTEM_PROMPT_TEMPLATE', env: 'BOI_QUIET_PANIC_PROMPT_PATH', starts: 'You are the script-writing engine' },
  { cwd: 'social-automation', mod: 'caption_writer', attr: 'SYSTEM_PROMPT', env: 'BOI_SOCIAL_PROMPT_PATH', starts: 'You are the content writer' },
];

// Each check starts Python and imports the video modules; allow for a loaded full-suite run.
describe('prompts read from a private file when the variable is set', { timeout: 120000 }, () => {
  for (const r of readers) {
    it(`${r.mod}: unset uses today's text`, () => {
      const res = py(r.cwd, `import ${r.mod} as m; print(m.${r.attr})`, {});
      expect(res.status).toBe(0);
      expect(res.stdout).toContain(r.starts);
    });
    it(`${r.mod}: set to a readable file uses that file's text`, () => {
      const f = fileWith(`${r.mod}.txt`, 'PRIVATE TEXT {x}\n');
      const res = py(r.cwd, `import ${r.mod} as m; print(m.${r.attr}, end='')`, { [r.env]: f });
      expect(res.status).toBe(0);
      expect(res.stdout.replace(/\r\n/g, '\n')).toBe('PRIVATE TEXT {x}\n');
    });
    it(`${r.mod}: a set path that is missing stops with the fixed line`, () => {
      const res = py(r.cwd, `import ${r.mod}`, { [r.env]: join(dir, 'missing.txt') });
      expect(res.status).not.toBe(0);
      expect(res.stderr).toContain(`${r.env} is set but its file cannot be read; stopped`);
    });
  }
});

describe('thresholds read from a private file when the variable is set', { timeout: 120000 }, () => {
  // gates.py and rework_quiet_panic.py import packages the CI runner does not install, so their own imports are not run here.
  // Instead: each reader must make exactly this call (text check), and the shared reader gives the same result for that call.
  it('gates opener threshold: reader makes the call; unset 0.85; file 0.5 used; out of range stops', () => {
    expect(readFileSync(join(ROOT, 'scripts/video/gates.py'), 'utf8')).toContain("_load_number_gt('BOI_OPENER_THRESHOLD_PATH', 0.85, 0.0, 1.0)");
    const code = "from private_values import load_number as n; print(n('BOI_OPENER_THRESHOLD_PATH', 0.85, 0.0, 1.0))";
    expect(py('scripts/video', code, {}).stdout.trim()).toBe('0.85');
    const ok = fileWith('opener.txt', '0.5');
    expect(py('scripts/video', code, { BOI_OPENER_THRESHOLD_PATH: ok }).stdout.trim()).toBe('0.5');
    const bad = fileWith('opener-bad.txt', '7');
    const res = py('scripts/video', code, { BOI_OPENER_THRESHOLD_PATH: bad });
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('out of range; stopped');
  });

  it('rework escalation threshold: reader makes the call; unset 2; file 3 used; not a whole number stops', () => {
    expect(readFileSync(join(ROOT, 'scripts/video/rework_quiet_panic.py'), 'utf8')).toContain("_load_number_rq('BOI_ESCALATION_THRESHOLD_PATH', 2, 1, 10, kind=int)");
    const code = "from private_values import load_number as n; print(n('BOI_ESCALATION_THRESHOLD_PATH', 2, 1, 10, kind=int))";
    expect(py('scripts/video', code, {}).stdout.trim()).toBe('2');
    const ok = fileWith('esc.txt', '3');
    expect(py('scripts/video', code, { BOI_ESCALATION_THRESHOLD_PATH: ok }).stdout.trim()).toBe('3');
    const bad = fileWith('esc-bad.txt', '2.5');
    const res = py('scripts/video', code, { BOI_ESCALATION_THRESHOLD_PATH: bad });
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('not a readable number; stopped');
  });

  it('deal threshold: unset 0.30; file 0.2 used; missing file stops', () => {
    expect(py('social-automation', 'import social_deals as s; print(s.THRESHOLD)', {}).stdout.trim()).toBe('0.3');
    const ok = fileWith('deal.txt', '0.2');
    expect(py('social-automation', 'import social_deals as s; print(s.THRESHOLD)', { BOI_DEAL_THRESHOLD_PATH: ok }).stdout.trim()).toBe('0.2');
    const res = py('social-automation', 'import social_deals', { BOI_DEAL_THRESHOLD_PATH: join(dir, 'nope.txt') });
    expect(res.status).not.toBe(0);
    expect(res.stderr).toContain('BOI_DEAL_THRESHOLD_PATH is set but');
    expect(res.stderr).toContain('; stopped');
  });
});
