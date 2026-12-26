// Database side of the short links : finds a video's set. Read only: no click writes a row.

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

export const shortLinkDeps: ShortLinkDeps = {
  findSet: findVideoSet,
};
