// Admin sign-in attempt rows (login_attempts) have no end today. A row is stale when its window started more than
// 30 days ago and it is not blocked at the moment. The filter is kept here so the rule is one place and is tested.
export const LOGIN_ATTEMPT_DAYS = 30;

/** The filter for stale rows, applied to a query builder. Returns the same builder (chained). */
export function staleLoginAttemptsFilter(query, nowMs = Date.now()) {
  const cutoff = new Date(nowMs - LOGIN_ATTEMPT_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const now = new Date(nowMs).toISOString();
  return query.lt('window_start', cutoff).or(`blocked_until.is.null,blocked_until.lt.${now}`);
}

/** Count (dry run) or delete the stale rows. Returns the number found, or deleted. */
export async function purgeLoginAttempts(supabase, { dryRun = false, nowMs = Date.now(), log = console.log } = {}) {
  const counted = await staleLoginAttemptsFilter(supabase.from('login_attempts').select('key', { count: 'exact', head: true }), nowMs);
  if (counted.error) throw new Error(`login attempts count failed: ${counted.error.message}`);
  log(`[login_attempts] ${counted.count ?? 0} stale row(s) older than ${LOGIN_ATTEMPT_DAYS} days${dryRun ? ' (dry run: none deleted)' : ''}`);
  if (dryRun || !counted.count) return counted.count ?? 0;
  const del = await staleLoginAttemptsFilter(supabase.from('login_attempts').delete({ count: 'exact' }), nowMs);
  if (del.error) throw new Error(`login attempts delete failed: ${del.error.message}`);
  log(`[login_attempts] deleted ${del.count ?? 0}`);
  return del.count ?? 0;
}
