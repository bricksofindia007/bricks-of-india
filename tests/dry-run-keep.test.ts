// a dry run keeps what it wrote (title, text, word count, provider, lint result) on a rejected
// row, with a dry_run reason; it never writes 'draft' and never publishes.
import { describe, it, expect, vi } from 'vitest';
import { dryRunKeep, dryRunReason } from '../src/lib/dry-run-keep';

function fakeSb(error: unknown = null) {
  const calls: { payload: any; id: string | null }[] = [];
  const sb = {
    from: () => ({
      update: (payload: any) => ({
        eq: async (_col: string, id: string) => { calls.push({ payload, id }); return { error }; },
      }),
    }),
  };
  return { sb, calls };
}

const outcome = { title: 'A title', body: 'The body text.', wordCount: 312, provider: 'gemini', lintResult: { overallPass: true } };

describe('dry run keeps the written draft', () => {
  it('would publish: text and facts kept, rejected, reason dry_run: would publish', async () => {
    const { sb, calls } = fakeSb();
    const ok = await dryRunKeep(sb, 'd1', outcome, 'dry_run: would publish');
    expect(ok).toBe(true);
    expect(calls[0].id).toBe('d1');
    expect(calls[0].payload).toMatchObject({ status: 'rejected', discard_reason: 'dry_run: would publish', draft_title: 'A title', draft_body: 'The body text.', word_count: 312, provider: 'gemini', lint_result: { overallPass: true } });
  });

  it('held by a rule: reason names the rules, the text is still kept', async () => {
    const { sb, calls } = fakeSb();
    await dryRunKeep(sb, 'd2', outcome, 'dry_run: held (forecast, gate14)');
    expect(calls[0].payload.discard_reason).toBe('dry_run: held (forecast, gate14)');
    expect(calls[0].payload.draft_body).toBe('The body text.');
  });

  it('a topic with no draft (held before generation) keeps only the state and the reason', async () => {
    const { sb, calls } = fakeSb();
    await dryRunKeep(sb, 'd3', null, 'dry_run: held (same set 10305)');
    expect(calls[0].payload).toMatchObject({ status: 'rejected', discard_reason: 'dry_run: held (same set 10305)' });
    expect(calls[0].payload).not.toHaveProperty('draft_body');
  });

  it('never writes the draft status, whatever the outcome', async () => {
    const { sb, calls } = fakeSb();
    await dryRunKeep(sb, 'd4', outcome, 'dry_run: would publish');
    await dryRunKeep(sb, 'd5', null, 'dry_run: held (x)');
    for (const c of calls) expect(c.payload.status).not.toBe('draft');
  });

  it('a failed save is reported as false (the run counts it), and the reason is cut to 500 characters', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { sb } = fakeSb({ message: 'db down' });
    expect(await dryRunKeep(sb, 'd6', null, 'dry_run: held (y)')).toBe(false);
    spy.mockRestore();
    const { sb: sb2, calls } = fakeSb();
    await dryRunKeep(sb2, 'd7', null, 'x'.repeat(900));
    expect(calls[0].payload.discard_reason.length).toBe(500);
  });
});

describe('the dry-run reason counts only failing gates (order 73, point 3)', () => {
  it('a gate that only warns does not hold a text; a failing gate does and is named', () => {
    const base = { writerFindings: [], hardRules: [] as { id: string; pass: boolean }[] };
    const warnOnly = dryRunReason({ ...base, lintResult: { gates: { wordCount: { pass: false, severity: 'warn' } } } }, true, false);
    expect(warnOnly).toEqual({ wouldPublish: true, reason: 'dry_run: would publish' });
    const failing = dryRunReason({ ...base, lintResult: { gates: { wordCount: { pass: false, severity: 'warn' }, factuality: { pass: false, severity: 'fail' } } } }, true, false);
    expect(failing).toEqual({ wouldPublish: false, reason: 'dry_run: held (factuality)' });
  });
});
