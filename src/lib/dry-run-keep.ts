// Dry run (order 71, point 5f): what was written is kept on the row, rejected, never published, never back to 'draft'.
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
