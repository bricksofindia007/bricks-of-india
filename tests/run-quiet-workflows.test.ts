// The wrapper sits only inside a step's run text. Everything outside the run text is the same as it was on the
// base the baseline was taken from (tests/fixtures/run-quiet-workflow-baseline.json, one hash per file).
// Baseline note: scrape-prices.yml changed outside its run text on purpose: one new workflow input (approve_products) and its env line, for the exact-count release of the 90% hold. Its hash was updated for that file only.
// Baseline note: generate-drafts.yml changed outside its run text on purpose: one fetch now gets both private texts (drafting text and news writer rules), then two writes. Its hash was updated for that file only.
// Baseline note (26 Dec 2026): three workflows changed outside their run text on purpose: each has one step that fetches the private judge texts (pinned) with the shared action. Their hashes were updated for those files only.
// Baseline note (26 Dec 2026): video-script-gen-test-quiet-panic.yml changed outside its run text on purpose, to read the
// private reference scripts through BOI_QP_REFERENCE_SCRIPTS_PATH (one env line). Its hash was updated for that file only.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parse } from 'yaml';

const ROOT = path.resolve(__dirname, '..');
const baseline: Record<string, string> = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'tests/fixtures/run-quiet-workflow-baseline.json'), 'utf8'),
);
const isStore = (s: any) => typeof s.run === 'string' && s.run.includes('run-quiet-store.sh');
const isWrapped = (s: any) => typeof s.run === 'string' && s.run.includes('run-quiet.sh"');

function stripped(doc: any): string {
  const copy = JSON.parse(JSON.stringify(doc));
  for (const job of Object.values<any>(copy.jobs ?? {})) {
    if (Array.isArray(job.steps)) {
      job.steps = job.steps.filter((s: any) => !isStore(s));
      for (const s of job.steps) if (s.run !== undefined) s.run = null;
    }
  }
  return JSON.stringify(copy);
}

describe('run-quiet in workflows', () => {
  for (const name of Object.keys(baseline)) {
    it(`${name}: wrapper only inside step run text, everything else as on the baseline`, () => {
      const text = fs.readFileSync(path.join(ROOT, '.github/workflows', name), 'utf8');
      const doc = parse(text);
      const hash = createHash('sha256').update(stripped(doc)).digest('hex');
      expect(hash, `${name} differs from the baseline, which records main's workflow structure. If main changed this file after this branch's base, the branch is behind main: merge main into the branch and run the checks again. If main did not change it, a workflow changed outside its run text.`).toBe(baseline[name]);
      // no wrapper text outside a step's run value
      expect(stripped(doc)).not.toContain('run-quiet');
    });
    it(`${name}: every job with a wrapped step ends with the store step`, () => {
      const doc = parse(fs.readFileSync(path.join(ROOT, '.github/workflows', name), 'utf8'));
      for (const [jobName, job] of Object.entries<any>(doc.jobs ?? {})) {
        const steps: any[] = job.steps ?? [];
        if (!steps.some(isWrapped)) continue;
        const last = steps[steps.length - 1];
        expect(isStore(last), `${name} ${jobName}`).toBe(true);
        expect(last.if, `${name} ${jobName}`).toBe('always()');
        expect(last['continue-on-error'], `${name} ${jobName}`).toBe(true);
        expect(last.env?.BOI_OPS_TOKEN, `${name} ${jobName}`).toBe('${{ secrets.BOI_OPS_TOKEN }}');
      }
    });
  }
  it('the branch holds current main when origin/main is known here', () => {
    const { execFileSync } = require('node:child_process');
    let known = true;
    try { execFileSync('git', ['rev-parse', '--verify', '-q', 'origin/main'], { cwd: ROOT, stdio: 'ignore' }); } catch { known = false; }
    if (!known) return;
    let ancestor = true;
    try { execFileSync('git', ['merge-base', '--is-ancestor', 'origin/main', 'HEAD'], { cwd: ROOT, stdio: 'ignore' }); } catch { ancestor = false; }
    expect(ancestor, 'origin/main has moved past this branch: merge main into the branch, then run the checks again').toBe(true);
  });

  it('the two jobs left as on main carry no wrapper', () => {
    for (const name of ['ig-token-refresh.yml', 'youtube-token-check.yml']) {
      expect(fs.readFileSync(path.join(ROOT, '.github/workflows', name), 'utf8')).not.toContain('run-quiet');
    }
  });
});
