// The facts copy of a set page (24 Dec 2026): name, theme, pieces, related sets, and the news, guide and review links.
//
// One copy per SET NUMBER for 7 days (the key is the set number alone, so no address fills the store). It holds no price.
// It is read with the set's OWN address (the links depend on it), so an alias address reads the same copy. A set that does not
// exist is returned but never stored: the caller keeps it in memory only.
import { canonicalSetSlugFor } from '@/lib/set-slug';
import { copyName, sharedCopyStampedWith, type CopyKv, type CopyLoad } from '@/lib/shared-copy';
import { siteKv } from '@/lib/kv-list-cache';
import { changeKey, currentFor, CHANGE_UNKNOWN_LIFE_CAP_SECONDS, type ChangeList } from '@/lib/change-list';

export const SET_FACTS_LIFE_SECONDS = 7 * 24 * 3600;

/** The minimal RPC client this reads through (the Supabase client satisfies it). */
export type RpcClient = {
  rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

/** The facts of a set page: everything the RPC returns except its prices. */
export type SetFacts = Record<string, any> & {
  set: { set_number: string; name: string } | null;
  related: any[];
  coverage: { news: any[]; guides: any[]; reviews: any[] };
};

const PRICE_FIELDS = ['store_prices', 'related_prices', 'summary', 'related_summaries'] as const;

export function withoutPrices(data: unknown): SetFacts {
  const facts: Record<string, any> = { ...((data ?? {}) as Record<string, any>) };
  for (const f of PRICE_FIELDS) delete facts[f];
  return facts as SetFacts;
}

/** Loads the facts from the database. Throws on a read error (a thrown read is never stored). */
export async function loadSetFacts(sb: RpcClient, setNumber: string, slug: string): Promise<CopyLoad<SetFacts>> {
  const call = async (s: string): Promise<SetFacts> => {
    const { data, error } = await sb.rpc('set_page_data', { p_set_number: setNumber, p_slug: s });
    if (error) throw new Error(error.message);
    return withoutPrices(data);
  };
  let facts = await call(slug);
  if (facts.set) {
    const own = canonicalSetSlugFor(facts.set);
    if (own !== slug) facts = await call(own); // the links use the set's own address
  }
  return { value: facts, storable: Boolean(facts.set), life: SET_FACTS_LIFE_SECONDS };
}

/**
 * The facts of one set, from the copy store when it is current, else from the database. `changes` is the change list (null
 * when it cannot be read: the copy is then capped at 24 hours). `kv` null means no store: every call reads.
 */
export async function readSetFactsWith(
  kv: CopyKv | null,
  sb: RpcClient,
  setNumber: string,
  slug: string,
  changes: ChangeList | null,
  now: number = Date.now(),
): Promise<SetFacts> {
  const name = await copyName(['set_facts_v2'], [setNumber]);
  const { value } = await sharedCopyStampedWith<SetFacts>(kv, name, SET_FACTS_LIFE_SECONDS, () => loadSetFacts(sb, setNumber, slug), now, {
    isCurrent: currentFor(changes, changeKey.set(setNumber)),
    lifeCap: changes ? undefined : CHANGE_UNKNOWN_LIFE_CAP_SECONDS,
    renewable: changes?.readAt !== undefined,
    renewAt: changes?.readAt,
  });
  return value;
}

/** The same, using the site's KV namespace. */
export async function readSetFacts(sb: RpcClient, setNumber: string, slug: string, changes: ChangeList | null): Promise<SetFacts> {
  return readSetFactsWith(await siteKv() as CopyKv | null, sb, setNumber, slug, changes);
}
