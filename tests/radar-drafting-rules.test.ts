import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Loads the loader only. No AI service is called; the rule text is never printed.
const ROOT = path.resolve(__dirname, '..');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'radar-rules-'));

function run(env: Record<string, string | undefined>) {
  const childEnv: Record<string, string | undefined> = { ...process.env };
  delete childEnv.BOI_RADAR_RULES_PATH;
  for (const [k, v] of Object.entries(env)) childEnv[k] = v;
  const code = "const { loadDraftingRules } = require('./scripts/radar/drafting-rules.cjs'); const r = loadDraftingRules(); console.log(Object.keys(r).join(','));";
  return spawnSync(process.execPath, ['-e', code], { cwd: ROOT, encoding: 'utf8', env: childEnv as NodeJS.ProcessEnv });
}

function fileWith(name: string, text: string) {
  const p = path.join(dir, name);
  fs.writeFileSync(p, text, 'utf8');
  return p;
}

const good = { format_addendum: { news: 'A', review: 'B', opinion: 'C' }, india_paragraph_spec: 'D', grounding_rule: 'E', anti_patterns: 'F' };

describe('radar drafting rules are read only from the private file; a missing part stops the job', () => {
  it('unset variable stops the job', () => {
    const r = run({});
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('BOI_RADAR_RULES_PATH is not set; the job stops');
  });

  it('a set path that cannot be read stops the job', () => {
    const r = run({ BOI_RADAR_RULES_PATH: path.join(dir, 'missing.json') });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('its file cannot be read; stopped');
  });

  it('a file that is not valid JSON stops the job', () => {
    const r = run({ BOI_RADAR_RULES_PATH: fileWith('bad.json', '{ not json') });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('not valid JSON; stopped');
  });

  it('a file missing one part stops the job', () => {
    const doc: Record<string, unknown> = { ...good };
    delete doc.anti_patterns;
    const r = run({ BOI_RADAR_RULES_PATH: fileWith('missing-part.json', JSON.stringify(doc)) });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('missing anti_patterns; stopped');
  });

  it('an empty part stops the job', () => {
    const r = run({ BOI_RADAR_RULES_PATH: fileWith('empty-part.json', JSON.stringify({ ...good, grounding_rule: '  ' })) });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain('missing grounding_rule; stopped');
  });

  it('a complete private file is read, and all four parts are returned', () => {
    const r = run({ BOI_RADAR_RULES_PATH: fileWith('good.json', JSON.stringify(good)) });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim()).toBe('FORMAT_ADDENDUM,INDIA_PARAGRAPH_SPEC,GROUNDING_RULE,ANTI_PATTERNS');
  });

  it('the drafter has no rule text of its own', () => {
    const src = fs.readFileSync(path.join(ROOT, 'scripts/radar/generate-drafts.js'), 'utf8');
    expect(src).toContain("require('./drafting-rules.cjs')");
    expect(src).not.toContain('FORMAT RULES');
    expect(src).not.toContain('ANTI-PATTERNS');
  });
});
