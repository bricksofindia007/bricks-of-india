// Database side of the short links (B4): finds a video's set and adds to the hit counter.
// The counter goes through the short_link_hit() function (migration 20261129170000), which only the service role can run.

import { createServerClient } from './supabase';
import { SHORT_LINK_KINDS, type ShortLinkKind, type ShortLinkDeps } from './short-links';

export async function findVideoSet(kind: ShortLinkKind, n: number): Promise<{ set_number: string; name: string } | null> {
  const sb = createServerClient();
  const { table, numberColumn } = SHORT_LINK_KINDS[kind];
  const { data: video, error: vErr } = await sb.from(table).select('set_number').eq(numberColumn, n).maybeSingle();
  if (vErr) throw new Error(`video lookup failed: ${vErr.message}`);
  if (!video?.set_number) return null;
  const { data: set, error: sErr } = await sb.from('sets').select('set_number, name').eq('set_number', video.set_number).maybeSingle();
  if (sErr) throw new Error(`set lookup failed: ${sErr.message}`);
  return set ?? null;
}

export async function recordShortLinkHit(code: string, day: string): Promise<void> {
  const { error } = await createServerClient().rpc('short_link_hit', { p_code: code, p_day: day });
  if (error) throw new Error(`short_link_hit failed: ${error.message}`);
}

export const shortLinkDeps: ShortLinkDeps = {
  findSet: findVideoSet,
  recordHit: recordShortLinkHit,
  warn: (msg) => console.warn(`[short-link] ${msg}`),
};
