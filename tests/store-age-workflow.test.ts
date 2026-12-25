/**
 * The daily age workflow must send the alert AND turn the run red (order 0570, PR 894 fix).
 * Parses the real workflow file; no network.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { parse } from 'yaml';

const wf = parse(fs.readFileSync('.github/workflows/store-age-daily.yml', 'utf8'));
const steps: any[] = wf.jobs.age.steps;
const idx = (pred: (s: any) => boolean) => steps.findIndex(pred);

describe('store-age-daily workflow: alert and red run', () => {
  it('the age step continues on error, so the alert step can run', () => {
    const age = steps.find((s) => s.id === 'age');
    expect(age).toBeDefined();
    expect(age['continue-on-error']).toBe(true);
    expect(age.run).toMatch(/store-age-check\.mjs/);
  });

  it('the failure mail step runs only when the age step failed', () => {
    const mail = steps.find((s) => String(s.run).includes('workflow-failure-notify.mjs'));
    expect(mail).toBeDefined();
    expect(mail.if).toBe("steps.age.outcome == 'failure'");
    expect(mail['continue-on-error']).toBe(true);
  });

  it('a last step fails the job when the age step failed', () => {
    const last = steps.filter((x) => !String(x.run).includes('run-quiet-store.sh')).pop()!;
    expect(last.if).toBe("steps.age.outcome == 'failure'");
    expect(last.run).toMatch(/exit 1/);
  });

  it('the failing step comes after the mail step, and the mail step comes after the age step', () => {
    const ageAt = idx((s) => s.id === 'age');
    const mailAt = idx((s) => String(s.run).includes('workflow-failure-notify.mjs'));
    const redAt = steps.map((x) => String(x.run).includes('run-quiet-store.sh') ? -1 : 0).lastIndexOf(0);
    expect(ageAt).toBeLessThan(mailAt);
    expect(mailAt).toBeLessThan(redAt);
  });

  it('the job keeps its timeout and the schedule is daily', () => {
    expect(wf.jobs.age['timeout-minutes']).toBe(5);
    expect(wf.on.schedule[0].cron).toBe('40 3 * * *');
  });
});

// C-N7: the 401 came from the public anon key, which the price table refuses by design. The age read goes through the
// read-only role only (fix merged 9 Nov, PR 934). These pin that, so the anon key cannot come back into the read.
describe('store-age-daily: the read goes through the read-only role (C-N7)', () => {
  const src = fs.readFileSync('scripts/store-age-check.mjs', 'utf8');
  const code = src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');

  it('the age job gives the check the read-only connection secret', () => {
    expect(wf.jobs.age.env.CI_READONLY_DB_URL).toBe('${{ secrets.CI_READONLY_DB_URL }}');
  });

  it('the check reads only through CI_READONLY_DB_URL', () => {
    expect(code).toMatch(/process\.env\.CI_READONLY_DB_URL/);
  });

  it('the check never reads through the public anon key or the public URL', () => {
    expect(code).not.toMatch(/ANON_KEY|NEXT_PUBLIC_SUPABASE|rest\/v1/);
  });
});
