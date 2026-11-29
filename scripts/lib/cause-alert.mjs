// One email per cause, then silence until the state changes (owner standard, 8 Nov 2026).
// Each cause keeps 'firing' or 'ok' in public.alert_state under the key cause:<name>, in the same table and upsert
// pattern the egress alert uses. A change ok -> firing sends the alert once; a change firing -> ok sends one
// "cleared" email. A cause that stays in the same state is silent.
// The stored state is written only after the email has been sent, so a failed send is retried on the next run.

/** Pure. emit is 'firing' (send the alert), 'cleared' (send the all-clear), or null (silent). */
export function causeDecision(lastState, firing) {
  if (firing) return { emit: lastState !== 'firing' ? 'firing' : null, nextState: 'firing' };
  return { emit: lastState === 'firing' ? 'cleared' : null, nextState: 'ok' };
}

/** Reads the stored state for a cause (null when none is stored). A read error throws. */
export async function causeRead(sb, name) {
  const { data, error } = await sb.from('alert_state').select('band').eq('key', `cause:${name}`).maybeSingle();
  if (error) throw error;
  return data?.band ?? null;
}

/** Stores the state for a cause. A write error throws. */
export async function causeWrite(sb, name, nextState) {
  const { error } = await sb.from('alert_state').upsert({
    key: `cause:${name}`, band: nextState, updated_at: new Date().toISOString(),
  });
  if (error) throw error;
}

/**
 * Decides, sends, then stores. onFiring and onCleared each send one email (they throw on failure).
 * The stored state changes only after the send has returned, so a send that throws leaves the old state in place.
 * Returns the emit kind that was sent, or null.
 */
export async function causeAlert(sb, name, firing, { onFiring, onCleared }) {
  const last = await causeRead(sb, name);
  const decision = causeDecision(last, firing);
  if (decision.emit === 'firing') await onFiring();
  if (decision.emit === 'cleared') await onCleared();
  if (decision.nextState !== last) await causeWrite(sb, name, decision.nextState);
  return decision.emit;
}
