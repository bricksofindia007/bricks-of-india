// Dry run: what was written is kept on the row, rejected, never published, never back to 'draft'.
// The reason is "dry_run: would publish" or "dry_run: held (rule names)". Only the daily writer's dry run calls this.
export type DryRunOutcome = {
  title?: string | null;
  body?: string | null;
  wordCount?: number | null;
  provider?: string | null;
  lintResult?: unknown;
} | null;

export async function dryRunKeep(sb: any, draftId: string, outcome: DryRunOutcome, reason: string): Promise<boolean> {
  const row: Record<string, unknown> = { status: 'rejected', discard_reason: reason.slice(0, 500), updated_at: new Date().toISOString() };
  if (outcome) {
    row.draft_title = outcome.title ?? null;
    row.draft_body = outcome.body ?? null;
    row.word_count = outcome.wordCount ?? null;
    row.provider = outcome.provider ?? null;
    row.lint_result = outcome.lintResult ?? null;
  }
  const { error } = await sb.from('pending_drafts').update(row).eq('id', draftId);
  if (error) console.error('[supabase-write] table=pending_drafts op=update(dryRun) error:', error);
  return !error;
}

// The dry run's reason (order 73, point 3). A gate counts as held only when its severity is "fail", as the real run
// does; a gate that only warns does not hold a text. A text that would be published says "would publish".
export function dryRunReason(o: {
  writerFindings: { rule: string }[];
  lintResult: { gates?: Record<string, { pass?: boolean; severity?: string } | null> } | null;
  hardRules: { id: string; pass: boolean }[];
  requiresManualApproval?: boolean;
}, publishGatesPass: boolean, gate14Hold: boolean): { wouldPublish: boolean; reason: string } {
  const writer = [...new Set(o.writerFindings.map((f) => f.rule))];
  const gates = Object.entries(o.lintResult?.gates ?? {})
    .filter(([, r]) => r && r.pass === false && r.severity === 'fail')
    .map(([name]) => name);
  const hard = o.hardRules.filter((r) => !r.pass).map((r) => r.id);
  const failing = [...writer, ...gates, ...hard, ...(gate14Hold ? ['gate14'] : []), ...(o.requiresManualApproval ? ['manual approval'] : [])];
  const wouldPublish = failing.length === 0 && publishGatesPass;
  return {
    wouldPublish,
    reason: wouldPublish ? 'dry_run: would publish' : `dry_run: held (${failing.length ? failing.join(', ') : 'auto-publish gates'})`,
  };
}
