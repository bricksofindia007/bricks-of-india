// One alert when a guide draft is rejected at the opener gate (Gate 8 or Gate 12), after its one regeneration.
// Returns the email to send, or null when this rejection does not need one (another format, or another gate).
export function guideOpenerAlert(input: {
  format: string | null | undefined;
  title: string | null | undefined;
  draftId: string;
  reasons: string;
}): { subject: string; body: string } | null {
  if (input.format !== 'guide') return null;
  if (!/openerUniqueness|openerPattern/.test(input.reasons)) return null;
  return {
    subject: '⚠️ BOI guide rejected at the opener gate',
    body:
      `Guide draft ${input.draftId} ("${input.title ?? 'untitled'}") was rejected at the opener gate, ` +
      'after one regeneration with the recent openings named as ones to avoid. ' +
      'It is kept as rejected for 30 days, and its text is saved on the draft.\n\n' +
      `Reasons: ${input.reasons}`,
  };
}
