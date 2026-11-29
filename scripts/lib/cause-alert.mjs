// One email per cause, then silence until the state changes (owner standard, 8 Nov 2026).
// Each cause keeps 'firing' or 'ok' in public.alert_state under the key cause:<name>. The same table and
// upsert pattern the egress alert uses. Only the change from ok to firing emails; a cause that stays firing
// is silent; a cause that recovers resets to ok, so the next time it fires it emails again.

export function causeDecision(lastState, firing) {
  if (firing) return { emit: lastState !== 'firing', nextState: 'firing' };
  return { emit: false, nextState: 'ok' };
}

// Reads the stored state, decides, stores the new state, and returns whether the caller should email.
// A read or write error throws; the caller's own error handling decides what that means.
export async function causeShouldEmit(sb, name, firing) {
  const key = `cause:${name}`;
  const { data, error: readErr } = await sb.from('alert_state').select('band').eq('key', key).maybeSingle();
  if (readErr) throw readErr;
  const decision = causeDecision(data?.band ?? null, firing);
  const { error: writeErr } = await sb.from('alert_state').upsert({
    key, band: decision.nextState, updated_at: new Date().toISOString(),
  });
  if (writeErr) throw writeErr;
  return decision.emit;
}